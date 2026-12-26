"""Стандартная разметка вакансий schema.org JobPosting (JSON-LD).

Её ставят карьерные страницы для Google for Jobs — значит, для сайтов
без ATS часто не нужно парсить вёрстку: достаточно вытащить
<script type="application/ld+json"> и прочитать JobPosting. Только
чтение открытых страниц, один-два запроса на сайт."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any
from urllib.parse import urljoin

import httpx

from backend.jobs.job import Job
from backend.outreach.ats import _strip_html

TIMEOUT = 15
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; CrossJob-AI)"}

_LD_RE = re.compile(
    r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.I | re.S,
)
_CAREERS_LINK_RE = re.compile(
    r'href=["\']([^"\']*(?:career|jobs?|vacanc|openings|hiring|join)'
    r'[^"\']*)["\']',
    re.I,
)
_MAX_CAREERS_PAGES = 3


def _get(url: str) -> httpx.Response:
    if not url.startswith(("http://", "https://")):
        url = f"https://{url}"
    response = httpx.get(
        url, timeout=TIMEOUT, headers=_HEADERS, follow_redirects=True
    )
    response.raise_for_status()
    return response


def _types(obj: dict) -> set[str]:
    value = obj.get("@type")
    values = value if isinstance(value, list) else [value]
    return {str(v).lower() for v in values if v}


def _walk(value: Any):
    if isinstance(value, dict):
        yield value
        if "@graph" in value:
            yield from _walk(value["@graph"])
    elif isinstance(value, list):
        for item in value:
            yield from _walk(item)


def _location(value: Any) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, list):
        parts = [_location(item) for item in value]
        return "; ".join(dict.fromkeys(p for p in parts if p))
    if isinstance(value, dict):
        address = value.get("address")
        if isinstance(address, str):
            return address.strip()
        if isinstance(address, dict):
            fields = [
                address.get("addressLocality"),
                address.get("addressRegion"),
                address.get("addressCountry"),
            ]
            return ", ".join(str(p) for p in fields if p)
        return str(
            value.get("name")
            or value.get("addressLocality")
            or value.get("addressRegion")
            or ""
        ).strip()
    return ""


def _organization(value: Any) -> tuple[str, str]:
    if isinstance(value, str):
        return value.strip(), ""
    if isinstance(value, dict):
        same = value.get("sameAs")
        same_url = same if isinstance(same, str) else ""
        return str(value.get("name") or "").strip(), same_url
    return "", ""


def _salary(value: Any) -> str:
    if not isinstance(value, dict):
        return ""
    currency = str(value.get("currency") or "").strip()
    amount = value.get("value")
    if isinstance(amount, dict):
        low, high = amount.get("minValue"), amount.get("maxValue")
        if low and high and low != high:
            text = f"{low}-{high}"
        else:
            text = str(amount.get("value") or low or high or "")
    else:
        text = str(amount or "")
    return " ".join(p for p in (text.strip(), currency) if p)


def _job_from_ld(obj: dict, base_url: str) -> Job | None:
    title = str(obj.get("title") or "").strip()
    if not title:
        return None
    raw_link = str(obj.get("url") or obj.get("@id") or "").strip()
    link = urljoin(base_url, raw_link) if raw_link else base_url
    if not link:
        return None
    company, organization_url = _organization(obj.get("hiringOrganization"))
    description = _strip_html(str(obj.get("description") or ""))
    posted = str(obj.get("datePosted") or "")
    job_id = hashlib.sha1(
        f"{link}|{company}|{title}".encode("utf-8")
    ).hexdigest()[:16]
    return Job(
        role=title,
        company=company,
        location=_location(obj.get("jobLocation")),
        link=link,
        description=description,
        source="direct",
        external_id=f"jsonld-{job_id}",
        salary=_salary(obj.get("baseSalary")),
        company_url=organization_url or base_url,
        posted_at=posted,
    )


def parse_jsonld_jobs(html: str, base_url: str = "") -> list[Job]:
    """Все JobPosting из JSON-LD блоков страницы; битые блоки пропускаем."""
    jobs: list[Job] = []
    seen: set[str] = set()
    for raw in _LD_RE.findall(html or ""):
        try:
            data = json.loads(raw.strip())
        except (ValueError, TypeError):
            continue
        for obj in _walk(data):
            if "jobposting" not in _types(obj):
                continue
            job = _job_from_ld(obj, base_url)
            if job is None or job.link in seen:
                continue
            seen.add(job.link)
            jobs.append(job)
    return jobs


def careers_links(html: str, base_url: str) -> list[str]:
    links: list[str] = []
    for href in _CAREERS_LINK_RE.findall(html or ""):
        url = urljoin(base_url, href)
        if url.startswith(("http://", "https://")) and url not in links:
            links.append(url)
    return links[:_MAX_CAREERS_PAGES]


def fetch_jsonld_jobs(url: str) -> list[Job]:
    """JobPosting со страницы url; пустой список, если разметки нет."""
    response = _get(url)
    return parse_jsonld_jobs(response.text, str(response.url))


def discover_jsonld(website: str) -> tuple[str, list[Job]] | None:
    """Главная сайта + до трёх ссылок «карьера/вакансии»: первая
    страница с JobPosting → (её URL, вакансии); иначе None."""
    url = (
        website
        if website.startswith(("http://", "https://"))
        else f"https://{website}"
    )
    home = _get(url)
    home_url = str(home.url)
    jobs = parse_jsonld_jobs(home.text, home_url)
    if jobs:
        return home_url, jobs
    for link in careers_links(home.text, home_url):
        try:
            page = _get(link)
        except httpx.HTTPError:
            continue
        page_url = str(page.url)
        jobs = parse_jsonld_jobs(page.text, page_url)
        if jobs:
            return page_url, jobs
    return None
