"""Открытые доски удалённых вакансий без входа и без оплаты:
We Work Remotely (RSS, кнопка Apply ведёт прямо к работодателю —
проверено 2026-09-23) и ежемесячная ветка Hacker News «Who is hiring»
(в постах часто прямой email основателя/CTO).
RemoteOK/Remotive сюда не входят: отклик у первого за платной
подпиской, у второго страница вакансии за Cloudflare."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from html import unescape

import httpx

from backend.core.logging import logger
from backend.jobs.job import Job
from backend.outreach.ats import _strip_html

TIMEOUT = 20
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; CrossJob-AI)"}

WWR_FEEDS = (
    "https://weworkremotely.com/categories/"
    "remote-back-end-programming-jobs.rss",
    "https://weworkremotely.com/categories/"
    "remote-full-stack-programming-jobs.rss",
)
HN_SEARCH_URL = (
    "https://hn.algolia.com/api/v1/search_by_date"
    "?tags=story,author_whoishiring&query=who%20is%20hiring&hitsPerPage=5"
)
HN_ITEM_URL = "https://hn.algolia.com/api/v1/items/{id}"
# «Работа России» (trudvsem.ru) — открытые данные государственного портала: только
# вакансии в России, почта работодателя прямо в вакансии (проверено 2026-12-24:
# у 95 из 100 вакансий Python). Без входа и без ключа.
TRUDVSEM_URL = "http://opendata.trudvsem.ru/api/v1/vacancies"
TRUDVSEM_PAGE = 100
TRUDVSEM_TIMEOUT = 60
TRUDVSEM_PAGES = (
    5  # ponytail: до 500 вакансий на запрос за заход — больше, если мало
)


def _get(url: str) -> httpx.Response:
    response = httpx.get(
        url, timeout=TIMEOUT, headers=_HEADERS, follow_redirects=True
    )
    response.raise_for_status()
    return response


def parse_wwr_rss(xml_text: str) -> list[Job]:
    jobs = []
    for item in ET.fromstring(xml_text).iter("item"):
        title = item.findtext("title") or ""
        company, _, role = title.partition(": ")
        link = item.findtext("link") or ""
        jobs.append(
            Job(
                role=role or title,
                company=company if role else "",
                location=item.findtext("region") or "",
                link=link,
                description=_strip_html(item.findtext("description") or ""),
                source="direct",
                external_id=f"wwr-{link.rstrip('/').rsplit('/', 1)[-1]}",
            )
        )
    return jobs


def fetch_wwr() -> list[Job]:
    jobs: dict[str, Job] = {}
    for feed in WWR_FEEDS:
        for job in parse_wwr_rss(_get(feed).text):
            jobs[job.external_id] = job
    return list(jobs.values())


def parse_hn_comment(comment: dict) -> Job | None:
    """Первая строка поста по правилам ветки: "Компания | Роль |
    Локация | ...". Посты не по формату пропускаем."""
    html = comment.get("text") or ""
    if not html:
        return None
    first_line = unescape(re.split(r"<p>|\n", html, maxsplit=1)[0])
    parts = [p.strip() for p in _strip_html(first_line).split("|")]
    if len(parts) < 2:
        return None
    return Job(
        company=parts[0][:80],
        role=parts[1][:120],
        location=" | ".join(parts[2:4]),
        link=f"https://news.ycombinator.com/item?id={comment['id']}",
        description=_strip_html(html),
        source="direct",
        external_id=f"hn-{comment['id']}",
    )


def fetch_hn_hiring() -> list[Job]:
    hits = _get(HN_SEARCH_URL).json().get("hits", [])
    story = next(
        (h for h in hits if "who is hiring" in (h.get("title") or "").lower()),
        None,
    )
    if story is None:
        return []
    item = _get(HN_ITEM_URL.format(id=story["objectID"])).json()
    return [
        job
        for job in (parse_hn_comment(c) for c in item.get("children", []))
        if job is not None
    ]


def _text(value) -> str:
    if isinstance(value, list):
        return "\n".join(_text(v) for v in value)
    if isinstance(value, dict):
        return "\n".join(_text(v) for v in value.values())
    return _strip_html(str(value or ""))


def parse_trudvsem(data: dict) -> list[Job]:
    """Ответ /vacancies → Job; почта работодателя — строкой в описании, оттуда её
    берёт «Сайты компаний» (extract_emails), как у любой вакансии с адресом."""
    jobs = []
    for row in (data.get("results") or {}).get("vacancies") or []:
        v = row.get("vacancy") or {}
        company = v.get("company") or {}
        emails = [
            str(c.get("contact_value") or "").strip()
            for c in v.get("contact_list") or []
        ]
        emails += [str(company.get("email") or "").strip()]
        emails = list(dict.fromkeys(e for e in emails if "@" in e))
        experience = (v.get("requirement") or {}).get("experience")
        parts = [
            _text(v.get("duty")),
            _text(v.get("requirements")),
            _text(v.get("skills")),
            f"Опыт от {experience} лет" if experience else "",
            f"Занятость: {v.get('schedule')}" if v.get("schedule") else "",
            f"Почта для откликов: {', '.join(emails)}" if emails else "",
        ]
        jobs.append(
            Job(
                role=v.get("job-name") or "",
                company=company.get("name") or "",
                location=(v.get("region") or {}).get("name") or "",
                link=v.get("vac_url") or "",
                description="\n".join(p for p in parts if p),
                source="direct",
                external_id=f"trudvsem-{v.get('id')}",
                salary=str(v.get("salary") or ""),
            )
        )
    return jobs


def fetch_trudvsem(queries: list[str], days: int = 30) -> list[Job]:
    """Свежие — обновлённые за последние days дней; по каждому запросу (слова
    должностей, «python», «python backend»)."""
    since = (datetime.now(timezone.utc) - timedelta(days=days)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    jobs: dict[str, Job] = {}
    for query in dict.fromkeys(q for q in queries if q):
        for page in range(TRUDVSEM_PAGES):
            try:  # сервис медленный: страница не ответила — оставляем то, что уже есть
                response = httpx.get(
                    TRUDVSEM_URL,
                    params={
                        "text": query,
                        "limit": TRUDVSEM_PAGE,
                        "offset": page,
                        "modifiedFrom": since,
                    },
                    timeout=TRUDVSEM_TIMEOUT,
                    headers=_HEADERS,
                )
                response.raise_for_status()
                found = parse_trudvsem(response.json())
            except (httpx.HTTPError, ValueError) as e:
                logger.warning(
                    f"Работа России: «{query}», страница {page + 1}: {e}"
                )
                break
            for job in found:
                jobs[job.external_id] = job
            if len(found) < TRUDVSEM_PAGE:
                break
    return list(jobs.values())
