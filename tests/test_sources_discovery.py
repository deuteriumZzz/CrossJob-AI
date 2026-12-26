"""Разведка источников: реестр компаний, JSON-LD, ATS-проба."""

import json
from types import SimpleNamespace

import pytest

from backend.contacts.contact_book import ContactBook
from backend.jobs.job import Job
from backend.outreach import jsonld, source
from backend.outreach.companies import all_companies
from backend.outreach.source import DirectSource
from backend.outreach.source_registry import SourceRegistry
from backend.platforms.telegram.watch_posts import save_watch_post
from backend.sources import discover


def _params(tmp_path, **direct):
    data = tmp_path / "data"
    data.mkdir(exist_ok=True)
    out = tmp_path / "out"
    out.mkdir(exist_ok=True)
    return {
        "dataFolder": data,
        "outputFileDirectory": out,
        "direct": direct,
    }


def test_registry_dedupes_company_and_returns_active(tmp_path):
    registry = SourceRegistry(tmp_path)
    first, _ = registry.add_company_candidate(
        ats="greenhouse", slug="Acme", name="Acme", found_from="пост"
    )
    other, _ = registry.add_company_candidate(ats="lever", slug="ignored")
    # тот же ats+slug в другом регистре — та же запись
    again, entry = registry.add_company_candidate(
        ats="greenhouse", slug="acme", name="Acme"
    )
    assert first == again and first != other
    assert entry["status"] == "new"
    assert registry.find_company(ats="greenhouse", slug="ACME") == first

    registry.update_company(first, status="active")
    active = SourceRegistry(tmp_path).active_companies()
    assert active == [
        {
            "name": "Acme",
            "ats": "greenhouse",
            "slug": "Acme",
            "website": "",
            "parser": "",
            "careers_url": "",
        }
    ]

    site_key, site = registry.add_company_candidate(
        domain="acme.io",
        website="https://acme.io",
        name="Acme",
        found_from="email",
    )
    assert site_key == "acme.io" and site["status"] == "new"
    assert registry.find_company(domain="www.acme.io") == "acme.io"
    registry.update_company(site_key, status="active", parser="jsonld")
    assert len(registry.active_companies()) == 2
    assert registry.stats()["companies"] == {"active": 2, "new": 1}


def test_extract_ats_links_and_websites():
    text = """
    Ищем Python-разработчика.
    Отклик: https://boards.greenhouse.io/acme/jobs/123 и
    https://jobs.lever.co/beta/abc
    Сайт: https://acme.io/careers и www.beta.dev
    Наш канал: https://t.me/job_python
    Резюме: hr@acme.io, https://hh.ru/vacancy/1
    """
    assert discover.extract_ats_links(text) == [
        ("greenhouse", "acme"),
        ("lever", "beta"),
    ]
    assert discover.extract_websites(text) == ["acme.io", "beta.dev"]


def test_jsonld_parse_jobposting_fields():
    html = """
    <script type="application/ld+json">
    {"@context": "https://schema.org", "@graph": [
      {"@type": "Organization", "name": "Acme"},
      {"@type": ["JobPosting"],
       "title": "Python Backend Developer",
       "description": "<p>Ищем <b>Python</b>-разработчика</p>",
       "datePosted": "2026-12-20",
       "url": "/careers/1",
       "hiringOrganization": {"name": "Acme", "sameAs": "https://acme.io"},
       "jobLocation": {"@type": "Place", "address": {
         "addressLocality": "Москва", "addressCountry": "RU"}},
       "baseSalary": {"@type": "MonetaryAmount", "currency": "USD",
         "value": {"minValue": 100000, "maxValue": 150000}}}
    ]}
    </script>
    <script type="application/ld+json">{ broken json</script>
    """
    [job] = jsonld.parse_jsonld_jobs(html, "https://acme.io")
    assert job.role == "Python Backend Developer"
    assert job.company == "Acme"
    assert job.location == "Москва, RU"
    assert job.link == "https://acme.io/careers/1"
    assert "Python" in job.description and "<p>" not in job.description
    assert job.salary == "100000-150000 USD"
    assert job.source == "direct"
    assert job.company_url == "https://acme.io"
    assert job.posted_at == "2026-12-20"
    assert job.external_id.startswith("jsonld-")
    assert jsonld.parse_jsonld_jobs("<html>no ld</html>") == []


def test_discover_jsonld_follows_careers_link(monkeypatch):
    pages = {
        "https://acme.io": (
            '<a href="/jobs">Careers</a>',
            "https://acme.io",
        ),
        "https://acme.io/jobs": (
            '<script type="application/ld+json">'
            '{"@type":"JobPosting","title":"Python Dev",'
            '"url":"https://acme.io/jobs/1"}</script>',
            "https://acme.io/jobs",
        ),
    }
    asked = []

    def fake_get(url):
        asked.append(url)
        html, final = pages[url]
        return SimpleNamespace(
            text=html, url=final, raise_for_status=lambda: None
        )

    monkeypatch.setattr(jsonld, "_get", fake_get)
    result = jsonld.discover_jsonld("acme.io")
    assert result is not None
    url, jobs = result
    assert url == "https://acme.io/jobs" and [j.role for j in jobs] == [
        "Python Dev"
    ]
    assert asked == ["https://acme.io", "https://acme.io/jobs"]


def test_discover_companies_activates_ats_link_and_skips_passed(
    monkeypatch, tmp_path
):
    params = _params(tmp_path)
    save_watch_post(
        params["outputFileDirectory"],
        {
            "channel": "job_python",
            "link": "https://t.me/job_python/1",
            "text": "Python-разработчик. Отклик: "
            "https://boards.greenhouse.io/acme/jobs/123",
            "contacts": [],
        },
    )
    probed = []
    monkeypatch.setattr(
        discover,
        "board_exists",
        lambda ats, slug: probed.append((ats, slug)) or True,
    )
    stats = discover.discover_companies(params)
    assert stats["ats_candidates"] == 1 and stats["ats_active"] == 1
    assert probed == [("greenhouse", "acme")]
    registry = SourceRegistry(params["outputFileDirectory"])
    entry = registry.company("greenhouse:acme")
    assert entry["status"] == "active" and entry["ats"] == "greenhouse"
    companies = all_companies(params)
    assert {
        "name": "acme",
        "ats": "greenhouse",
        "slug": "acme",
        "website": "",
        "parser": "",
        "careers_url": "",
    } in companies

    # во второй заход активную компанию повторно не проверяем
    stats = discover.discover_companies(params)
    assert stats["ats_active"] == 0 and probed == [("greenhouse", "acme")]


def test_discover_companies_probes_websites_jsonld_and_no_ats(
    monkeypatch, tmp_path
):
    params = _params(tmp_path, discovery_batch=10)
    out = params["outputFileDirectory"]
    book = ContactBook(out)
    book.add(
        "Acme",
        [{"kind": "email", "value": "hr@acme.io", "source": "пост"}],
        website="https://acme.io",
    )
    book.add(
        "NoJs",
        [{"kind": "email", "value": "hr@nojs.dev", "source": "пост"}],
        website="https://nojs.dev",
    )
    monkeypatch.setattr(discover, "discover_ats", lambda website: None)
    seen = []

    def fake_jsonld(website):
        seen.append(website)
        if "acme.io" in website:
            return (
                "https://acme.io/jobs",
                [
                    Job(
                        role="Python Dev",
                        company="Acme",
                        link="https://acme.io/jobs/1",
                        source="direct",
                        external_id="j1",
                    )
                ],
            )
        return None

    monkeypatch.setattr(discover, "discover_jsonld", fake_jsonld)
    stats = discover.discover_companies(params)
    assert stats["websites_tried"] == 2
    assert stats["jsonld_active"] == 1 and stats["no_ats"] == 1
    registry = SourceRegistry(out)
    acme = registry.company("acme.io")
    nojs = registry.company("nojs.dev")
    assert acme["status"] == "active" and acme["parser"] == "jsonld"
    assert acme["careers_url"] == "https://acme.io/jobs"
    assert acme["jobs_seen"] == 1
    assert nojs["status"] == "no_ats"
    active = all_companies(params)
    assert any(c.get("parser") == "jsonld" for c in active)
    assert not any(c.get("name") == "nojs" for c in active)

    # no_ats и active больше не пробуем
    stats = discover.discover_companies(params)
    assert stats["websites_tried"] == 0 and len(seen) == 2


def test_discover_companies_website_with_ats(monkeypatch, tmp_path):
    params = _params(tmp_path, discovery_batch=5)
    out = params["outputFileDirectory"]
    ContactBook(out).add(
        "Beta",
        [{"kind": "telegram", "value": "beta_jobs", "source": "пост"}],
        website="https://beta.dev",
    )
    monkeypatch.setattr(
        discover, "discover_ats", lambda website: ("lever", "beta")
    )
    monkeypatch.setattr(discover, "board_exists", lambda ats, slug: True)
    monkeypatch.setattr(
        discover,
        "discover_jsonld",
        lambda website: pytest.fail("JSON-LD не должен вызываться"),
    )
    stats = discover.discover_companies(params)
    assert stats["ats_active"] == 1
    entry = SourceRegistry(out).company("beta.dev")
    assert (entry["status"], entry["ats"], entry["slug"]) == (
        "active",
        "lever",
        "beta",
    )


def test_direct_source_reads_jsonld_and_parser_company(monkeypatch):
    asked = []
    monkeypatch.setattr(source, "discover_ats", lambda website: None)
    monkeypatch.setattr(
        source,
        "fetch_jsonld_jobs",
        lambda url: asked.append(url)
        or [
            Job(
                role="Python Developer",
                company="Acme",
                link="https://acme.io/jobs/1",
                source="direct",
                external_id="j1",
            )
        ],
    )
    jobs = DirectSource().search(
        {
            "direct": {
                "wwr": False,
                "hn": False,
                "trudvsem": False,
                "companies": [{"name": "Acme", "website": "https://acme.io"}],
            }
        }
    )
    assert [j.role for j in jobs] == ["Python Developer"]
    assert asked == ["https://acme.io"]

    asked.clear()
    jobs = DirectSource().search(
        {
            "direct": {
                "wwr": False,
                "hn": False,
                "trudvsem": False,
                "companies": [
                    {
                        "name": "Acme",
                        "website": "https://acme.io",
                        "parser": "jsonld",
                        "careers_url": "https://acme.io/careers",
                    }
                ],
            }
        }
    )
    assert [j.role for j in jobs] == ["Python Developer"]
    assert asked == ["https://acme.io/careers"]


def test_all_companies_merges_manual_and_registry_without_dupes(tmp_path):
    params = _params(tmp_path)
    data = params["dataFolder"]
    (data / "direct_companies.json").write_text(
        json.dumps(
            [
                {
                    "name": "Acme Manual",
                    "ats": "greenhouse",
                    "slug": "acme",
                }
            ]
        ),
        encoding="utf-8",
    )
    registry = SourceRegistry(params["outputFileDirectory"])
    registry.add_company_candidate(ats="greenhouse", slug="acme", name="Acme")
    key = registry.find_company(ats="greenhouse", slug="acme")
    registry.update_company(key, status="active")
    registry.add_company_candidate(ats="lever", slug="beta", name="Beta")
    beta = registry.find_company(ats="lever", slug="beta")
    registry.update_company(beta, status="active")

    companies = all_companies(params)
    assert [c["name"] for c in companies] == ["Acme Manual", "Beta"]


def test_analytics_includes_source_registry(client):
    from backend.api import context

    ctx = context.get_ctx()
    registry = SourceRegistry(ctx.output_folder)
    key, _ = registry.add_company_candidate(
        ats="greenhouse", slug="acme", name="Acme", found_from="пост"
    )
    registry.update_company(key, status="active", jobs_seen=3)
    registry.add_channel_candidate("good_jobs", found_from="пост")
    registry.update_channel("good_jobs", status="active", matches=2)

    body = client.get("/api/analytics?period=week").json()["registry"]

    assert body["companies"]["total"] == 1
    assert body["companies"]["active"] == 1
    assert body["channels"]["total"] == 1
    assert body["channels"]["active"] == 1
    assert body["active_companies"][0]["name"] == "Acme"
    assert body["active_companies"][0]["ats"] == "greenhouse"
    assert body["active_companies"][0]["jobs_seen"] == 3
    assert body["active_channels"][0]["username"] == "good_jobs"
    assert body["active_channels"][0]["matches"] == 2
