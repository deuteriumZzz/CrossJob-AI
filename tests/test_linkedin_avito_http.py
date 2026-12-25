from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import Mock

import httpx
import pytest

from backend.jobs.job import Job
from backend.platforms.avito import search as avito_search
from backend.platforms.avito import source as avito_source
from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.linkedin import http_search
from backend.platforms.linkedin.http_search import (
    parse_public_cards,
    request_search_page,
)


@pytest.fixture(autouse=True)
def isolate_shared_pacing(monkeypatch):
    for module in (http_search, avito_search):
        monkeypatch.setattr(module, "wait_before_request", lambda _: None)
        monkeypatch.setattr(module, "note_rate_limit", lambda *args: None)


def test_linkedin_public_cards_are_deduplicated():
    html = """
    <div class="base-card" data-entity-urn="urn:li:jobPosting:123">
      <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/123"></a>
      <h3 class="base-search-card__title">Python developer</h3>
      <h4 class="base-search-card__subtitle">Example</h4>
      <span class="job-search-card__location">Remote</span>
    </div>
    """
    jobs = parse_public_cards(html + html)
    assert len(jobs) == 1
    assert jobs[0].external_id == "123"
    assert jobs[0].role == "Python developer"
    assert jobs[0].source == "linkedin"


@pytest.mark.parametrize("status", [403, 429])
def test_linkedin_block_stops_request(status, monkeypatch):
    monkeypatch.setattr(
        http_search,
        "time",
        SimpleNamespace(
            monotonic=lambda: 100.0, time=lambda: 1000.0, sleep=lambda _: None
        ),
    )
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    monkeypatch.setattr(http_search, "_last_request", 0.0)
    client = Mock()
    client.get.return_value = httpx.Response(
        status, request=httpx.Request("GET", "https://www.linkedin.com")
    )
    end = 1000 + (3600 if status == 403 else 900)
    with pytest.raises(PlatformBlockedError, match=f"cooldown until {end}"):
        request_search_page(client, {"keywords": "Python"})
    with pytest.raises(PlatformBlockedError, match=f"cooldown until {end}"):
        request_search_page(client, {"keywords": "Python"})
    assert client.get.call_count == 1


def test_avito_block_stops_navigation(monkeypatch):
    monkeypatch.setattr(
        avito_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=lambda _: None),
    )
    monkeypatch.setattr(avito_search, "_blocked_until", 0.0)
    monkeypatch.setattr(avito_search, "_last_navigation", 0.0)
    monkeypatch.setattr(avito_search, "dismiss_vpn_notice", lambda _: None)
    monkeypatch.setattr(
        avito_search,
        "raise_if_page_blocked",
        Mock(side_effect=PlatformBlockedError("blocked")),
    )
    driver = Mock()
    with pytest.raises(PlatformBlockedError):
        avito_search._navigate_protected(
            driver, "https://www.avito.ru/all/vakansii"
        )
    with pytest.raises(PlatformBlockedError):
        avito_search._navigate_protected(
            driver, "https://www.avito.ru/all/vakansii"
        )
    assert driver.get.call_count == 1


def test_linkedin_careful_interval(monkeypatch):
    sleep = Mock()
    monkeypatch.setattr(
        http_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=sleep),
    )
    monkeypatch.setattr(http_search, "_last_request", 100.0)
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    client = Mock()
    client.get.return_value = httpx.Response(
        200,
        text="<html></html>",
        request=httpx.Request("GET", "https://www.linkedin.com"),
    )
    request_search_page(client, {})
    sleep.assert_called_once_with(12.0)


def test_avito_careful_interval(monkeypatch):
    sleep = Mock()
    monkeypatch.setattr(
        avito_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=sleep),
    )
    monkeypatch.setattr(avito_search, "_last_navigation", 100.0)
    monkeypatch.setattr(avito_search, "_blocked_until", 0.0)
    monkeypatch.setattr(avito_search, "dismiss_vpn_notice", lambda _: None)
    monkeypatch.setattr(avito_search, "raise_if_page_blocked", lambda _: None)
    avito_search._navigate_protected(
        Mock(), "https://www.avito.ru/all/vakansii"
    )
    assert sleep.call_args_list[0].args == (12.0,)


def test_avito_explicitly_cleared_filters_do_not_use_legacy(monkeypatch):
    search = Mock(return_value=[])
    monkeypatch.setattr(avito_source, "search_jobs", search)
    monkeypatch.setattr(
        avito_source, "effective_list", lambda *args: ["Python"]
    )
    avito_source.AvitoSource(object()).search(
        {
            "avito": {
                "remote_only": True,
                "employment_type": "full_time",
                "filter_remote": False,
                "filter_hybrid": False,
                "filter_onsite": False,
                "filter_employment_types": [],
            }
        }
    )
    assert search.call_args.args[2] is False
    assert search.call_args.args[4] == ""


def test_avito_waits_for_results(monkeypatch):
    """Вживую 24.12: недогруженная выдача читалась как «0 вакансий»."""
    monkeypatch.setattr(avito_search, "_navigate_protected", Mock())
    monkeypatch.setattr(avito_search.time, "sleep", lambda _: None)
    monkeypatch.setattr(avito_search, "raise_if_page_blocked", lambda _: None)
    driver = Mock(page_source="<html></html>")
    driver.execute_script.side_effect = [0, 0, 8]
    assert avito_search.search_jobs(driver, "Python") == []
    assert driver.execute_script.call_count == 3

    monkeypatch.setattr(avito_search, "RESULTS_WAIT_SECONDS", -1)
    driver.execute_script.side_effect = [0, "504"]
    assert avito_search.search_jobs(driver, "Python") == []
    driver.execute_script.side_effect = [0, ""]
    with pytest.raises(RuntimeError):
        avito_search.search_jobs(driver, "Python")


def test_avito_opens_fresh_browser_for_each_next_position(monkeypatch):
    """Вживую 24.12: 3–4-я страница в одном браузере замирала на минуты."""
    used = []
    monkeypatch.setattr(
        avito_source,
        "search_jobs",
        lambda driver, *a: used.append(driver) or [],
    )
    monkeypatch.setattr(
        avito_source, "effective_list", lambda *args: ["a", "b", "c"]
    )
    fresh = Mock(side_effect=["second", "third"])
    avito_source.AvitoSource("first", fresh).search({"avito": {}})
    assert used == ["first", "second", "third"]


def test_linkedin_newest_first_is_sorted_by_us(monkeypatch):
    """Выдача без входа не меняет порядок от sortBy=DD."""
    from backend.platforms.linkedin import http_search

    def card(job_id, day):
        return (
            f'<div class="base-card" data-entity-urn="urn:li:jobPosting:{job_id}">'
            f'<h3 class="base-search-card__title">Python</h3>'
            f'<time datetime="2026-12-{day}"></time></div>'
        )

    html = card(1, 10) + card(2, 22) + card(3, 17)
    monkeypatch.setattr(http_search, "request_search_page", lambda *a: html)

    def ids(sort_by):
        jobs = http_search.search_public_jobs(
            None, "Python", "usa", {"linkedin": {"sort_by": sort_by}}
        )
        return [job.external_id for job in jobs]

    assert ids("DD") == ["2", "3", "1"]
    assert ids("") == ["1", "2", "3"]


def _linkedin_card(job_id):
    return (
        f'<div class="base-card" data-entity-urn="urn:li:jobPosting:{job_id}">'
        '<h3 class="base-search-card__title">Python developer</h3>'
        f'<h4 class="base-search-card__subtitle">Co {job_id}</h4></div>'
    )


def test_linkedin_end_of_results_and_single_failures(monkeypatch):
    """Страницы кончились — редирект на первую; снятая вакансия и упавший
    регион не срывают весь заход (вживую 25.12)."""
    from backend.platforms.linkedin.source import LinkedInSource

    monkeypatch.setattr(
        http_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=lambda _: None),
    )
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)

    def answer(request):
        url = request.url
        if "/jobs/view/" in url.path:
            gone = url.path.endswith("/11/")
            return httpx.Response(404 if gone else 200, text="<p></p>")
        if url.params.get("geoId") == "91000000":
            return httpx.Response(500)
        if url.params["start"] != "0":
            first = f"{http_search.SEARCH_URL}?start=0"
            return httpx.Response(303, headers={"Location": first})
        return httpx.Response(
            200, text=_linkedin_card(11) + _linkedin_card(12)
        )

    real = httpx.Client
    monkeypatch.setattr(
        "backend.platforms.linkedin.source.httpx.Client",
        lambda **k: real(transport=httpx.MockTransport(answer), **k),
    )
    preferences = {
        "positions": ["Python"],
        "linkedin": {"locations": ["European Union", "United States"]},
    }
    jobs = LinkedInSource(None).search(preferences)
    assert [job.external_id for job in jobs] == ["12"]

    preferences["linkedin"]["locations"] = ["European Union"]
    with pytest.raises(httpx.HTTPStatusError):  # не вышло нигде — это сбой
        LinkedInSource(None).search(preferences)


def test_linkedin_queue_survives_a_block(monkeypatch, tmp_path):
    """Отказ 429 посреди хода не теряет прочитанное, а поиск не повторяется,
    пока очередь не разобрана (вживую 25.12)."""
    from backend.jobs.applied_log import AppliedLog
    from backend.platforms.linkedin import source

    calls = []
    block_at = [5]

    def search(client, position, location, preferences, page):
        calls.append(location)
        if page:
            return []
        shift = 0 if location == "United States" else 100
        return [
            Job(
                role="Python developer",
                company=f"Co {shift + n}",
                source="linkedin",
                external_id=str(shift + n),
                link=f"https://www.linkedin.com/jobs/view/{shift + n}/",
            )
            for n in range(1, 8)
        ]

    def read(client, job):
        calls.append(job.external_id)
        if len(calls) == block_at[0]:
            raise PlatformBlockedError("HTTP 429")
        return replace(job, description="Python")

    monkeypatch.setattr(source, "search_public_jobs", search)
    monkeypatch.setattr(source, "load_public_description", read)
    preferences = {
        "outputFileDirectory": tmp_path,
        "positions": ["Python"],
        "linkedin": {"locations": ["United States", "European Union"]},
    }

    def turn():
        calls.clear()
        jobs = source.LinkedInSource(None).search(preferences)
        return [job.external_id for job in jobs]

    with pytest.raises(PlatformBlockedError):
        turn()
    assert calls == ["United States", "European Union", "1", "2", "3"]
    block_at[0] = 0
    assert turn() == ["1", "2"] and calls == []  # без запросов

    log = AppliedLog(tmp_path / "applied_log.json")
    for n in (1, 2):
        job = Job(source="linkedin", external_id=str(n), company=f"Co {n}")
        log.record(job, "", "", "skipped_low_fit", 1, [])
    # листаем дальше, обе страны кончились — остаток хода на чтение
    assert turn() == ["3", "4", "5", "6", "7", "101"]
    assert calls[:2] == ["United States", "European Union"]


def test_linkedin_collects_many_and_reads_the_best_first(
    monkeypatch, tmp_path
):
    """Одна страница — 60 вакансий, дальше по 10; повторы, компании с
    откликом и явно чужие отпадают до чтения, лучшие по названию первыми."""
    from backend.jobs.applied_log import AppliedLog
    from backend.platforms.linkedin import source

    def card(n, title, company, place="Spain"):
        return (
            f'<div class="base-card" data-entity-urn="urn:li:jobPosting:{n}">'
            f'<h3 class="base-search-card__title">{title}</h3>'
            f'<h4 class="base-search-card__subtitle">{company}</h4>'
            f'<span class="job-search-card__location">{place}</span></div>'
        )

    pages = {
        "0": card(1, "Software Engineer", "A", "Austin, TX")
        + card(2, "Java Developer", "B")
        + card(3, "Python Engineer - Secret Clearance", "C")
        + card(4, "Développeur Python", "D")
        + card(5, "Python Developer", "Applied")
        + card(6, "Python Developer", "E", "Madrid, Spain")
        + card(7, "Python Developer", "E", "Seville, Spain")
        + card(9, "Django Developer (Remote)", "G"),
        "60": card(8, "Remote Python Developer", "F"),
    }
    urls = []

    def answer(request):
        urls.append(request.url)
        if "/jobs/view/" in request.url.path:
            text = '<div class="description__text">Python</div>'
        else:
            text = pages.get(request.url.params["start"], "")
        return httpx.Response(200, text=text)

    monkeypatch.setattr(
        http_search,
        "time",
        SimpleNamespace(
            monotonic=lambda: 100.0, sleep=lambda _: None, time=lambda: 0.0
        ),
    )
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    monkeypatch.setattr(http_search, "wait_before_request", lambda _: None)
    real = httpx.Client
    monkeypatch.setattr(
        source.httpx,
        "Client",
        lambda **k: real(transport=httpx.MockTransport(answer), **k),
    )
    log = AppliedLog(tmp_path / "applied_log.json")
    done = Job(source="linkedin", external_id="77", company="Applied")
    log.record(done, "", "", "applied", 9, [])
    jobs = source.LinkedInSource(None).search(
        {
            "outputFileDirectory": tmp_path,
            "positions": ["Python Developer"],
            "remote": True,
            "apply_once_at_company": True,
            "linkedin": {"locations": ["Spain"]},
        }
    )
    assert [job.external_id for job in jobs][:3] == ["9", "8", "6"]
    assert {job.external_id for job in jobs} <= {"9", "8", "6", "1", "2"}
    assert [url.path for url in urls[:2]] == [
        "/jobs/search/",
        "/jobs-guest/jobs/api/seeMoreJobPostings/search",
    ]
    assert [url.params["start"] for url in urls[:2]] == ["0", "60"]


def test_linkedin_asks_for_remote_and_level_in_words(monkeypatch, tmp_path):
    """Без входа LinkedIn не учитывает f_WT и f_E: пишем это словами. Страны
    внутри одного запроса идут по порядку из настроек."""
    from backend.platforms.linkedin import source

    asked = []

    def pages(client, params):
        asked.append((params["keywords"], params["geoId"]))
        return ""

    monkeypatch.setattr(http_search, "request_search_page", pages)
    preferences = {
        "outputFileDirectory": tmp_path,
        "positions": ["Python"],
        "levels": ["junior", "middle"],
        "remote": True,
        "linkedin": {"locations": ["United States", "Worldwide"]},
    }
    for _ in range(2):
        source.LinkedInSource(None).search(preferences)
    us, world = "103644278", "92000000"
    queries = ["Python remote", "Junior Python remote"]
    assert asked[:4] == [(q, geo) for q in queries for geo in (us, world)]
