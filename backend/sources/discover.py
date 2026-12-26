"""Разведка сайтов компаний по уже собираемым данным.

Кандидаты берутся из наших же постов и Базы (без чужих каталогов):
- ссылки на ATS (Greenhouse/Lever/Ashby/Workable) — сразу ats+slug;
- домены/ссылки сайтов компаний из текстов вакансий и email;
- для домена без ATS пробуем JSON-LD JobPosting (стандарт Google for
  Jobs), совсем без разметки — no_ats.

Новые домены пробуются порциями за заход (direct.discovery_batch), а не
все сразу; найденные активные компании подмешиваются в «Прямой поиск»
(companies.all_companies). Результат — output/source_registry.json."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path

from backend.contacts.address_extraction import extract_emails
from backend.contacts.contact_book import ContactBook
from backend.core.logging import logger
from backend.jobs import activity
from backend.outreach.ats import (
    ATS_URL_PATTERNS,
    board_exists,
    discover_ats,
)
from backend.outreach.jsonld import discover_jsonld
from backend.outreach.source_registry import SourceRegistry, normalize_domain
from backend.platforms.telegram.watch_posts import list_watch_posts

_URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>\"'«»]+", re.I)
_URL_TAIL = ").,;:!?»\"'"

_FREE_MAIL = {
    "gmail.com",
    "googlemail.com",
    "yandex.ru",
    "ya.ru",
    "mail.ru",
    "bk.ru",
    "list.ru",
    "inbox.ru",
    "outlook.com",
    "hotmail.com",
    "yahoo.com",
    "icloud.com",
    "proton.me",
    "protonmail.com",
    "rambler.ru",
}
# Не сайт компании: соцсети, job-борды, ATS и формы — их не «разведуем».
_IGNORED_HOST_PARTS = (
    "t.me",
    "telegram.me",
    "telegram",
    "hh.ru",
    "linkedin.com",
    "habr.com",
    "getmatch",
    "google.",
    "docs.google",
    "forms.",
    "notion.",
    "instagram",
    "facebook",
    "vk.com",
    "youtube",
    "twitter",
    "x.com",
    "github.com",
    "gitlab.com",
    "greenhouse.io",
    "lever.co",
    "ashbyhq.com",
    "workable.com",
    "smartrecruiters.com",
    "recruitee.com",
    "teamtailor.com",
    "bamboohr.com",
    "breezy.hr",
    "personio",
    "huntflow",
    "workday",
    "weworkremotely.com",
    "news.ycombinator.com",
    "trudvsem.ru",
    "avito.ru",
    "geekjob",
    "yandex.",
    "mail.ru",
    "intercom",
    "calendly",
    "zoom.us",
    "meet.google",
    "tally.so",
)


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def extract_ats_links(text: str) -> list[tuple[str, str]]:
    """[(ats, slug)] из ссылок на ATS в тексте; дубли схлопываются."""
    found: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for ats, pattern in ATS_URL_PATTERNS.items():
        for match in pattern.finditer(text or ""):
            slug = match.group(1)
            key = (ats, slug.lower())
            if key not in seen:
                seen.add(key)
                found.append((ats, slug))
    return found


def _ignored_host(host: str) -> bool:
    if not host or "." not in host or host in _FREE_MAIL:
        return True
    if host.replace(".", "").isdigit():
        return True
    return any(part in host for part in _IGNORED_HOST_PARTS)


def extract_websites(text: str) -> list[str]:
    """Домены компаний из ссылок текста (без ATS/соцсетей/бордов)."""
    found: list[str] = []
    for raw in _URL_RE.findall(text or ""):
        url = raw.rstrip(_URL_TAIL)
        domain = normalize_domain(url)
        if not domain or _ignored_host(domain):
            continue
        if domain not in found:
            found.append(domain)
    return found


def collect_candidates(
    parameters: dict,
) -> tuple[list[tuple[str, str, str]], dict[str, str]]:
    """(ATS-кандидаты [(ats, slug, откуда)], сайты {домен: откуда})
    из сохранённых постов Telegram и Базы компаний."""
    output_folder = Path(parameters["outputFileDirectory"])
    ats: dict[tuple[str, str], tuple[str, str, str]] = {}
    sites: dict[str, str] = {}

    def scan(text: str, origin: str) -> None:
        if not text:
            return
        for ats_name, slug in extract_ats_links(text):
            ats.setdefault((ats_name, slug.lower()), (ats_name, slug, origin))
        for domain in extract_websites(text):
            sites.setdefault(domain, origin)
        for email in extract_emails(text):
            domain = normalize_domain(email)
            if domain and not _ignored_host(domain):
                sites.setdefault(domain, origin)

    for post in list_watch_posts(output_folder).values():
        if post.get("text"):
            scan(post["text"], f"пост @{post.get('channel', '')}".strip())
        for link in post.get("links") or []:
            scan(str(link), "ссылка в посте")

    for card in ContactBook(output_folder).all().values():
        if card.get("website"):
            scan(str(card["website"]), "сайт из Базы")
        for vacancy in card.get("vacancies") or []:
            if vacancy.get("text"):
                scan(str(vacancy["text"]), "вакансия в Базе")
        for contact in card.get("contacts") or []:
            if contact.get("kind") != "email":
                continue
            domain = normalize_domain(contact.get("value", ""))
            if domain and not _ignored_host(domain):
                sites.setdefault(domain, "email в Базе")
    return list(ats.values()), sites


def _probe_website(
    registry: SourceRegistry,
    key: str,
    entry: dict,
    website: str,
    now: str,
    stats: dict,
) -> None:
    found = discover_ats(website)
    if found is not None:
        ats, slug = found
        if board_exists(ats, slug):
            registry.update_company(
                key,
                status="active",
                ats=ats,
                slug=slug,
                parser="",
                last_checked=now,
                last_error="",
                attempts=0,
            )
            stats["ats_active"] += 1
            return
    result = discover_jsonld(website)
    if result is not None:
        careers_url, jobs = result
        registry.update_company(
            key,
            status="active",
            parser="jsonld",
            careers_url=careers_url,
            jobs_seen=len(jobs),
            last_checked=now,
            last_error="",
            attempts=0,
        )
        stats["jsonld_active"] += 1
        return
    registry.update_company(
        key,
        status="no_ats",
        parser="",
        last_checked=now,
        last_error="",
        attempts=0,
    )
    stats["no_ats"] += 1


def discover_companies(parameters: dict, stop_event=None) -> dict:
    """Один заход разведки компаний: собрать кандидатов из наших данных,
    проверить новые ATS-доски и порцию новых сайтов. Возвращает счётчики."""
    config = parameters.get("direct") or {}
    stats = {
        "skipped": False,
        "ats_candidates": 0,
        "ats_active": 0,
        "ats_dead": 0,
        "websites_new": 0,
        "websites_tried": 0,
        "jsonld_active": 0,
        "no_ats": 0,
        "errors": 0,
    }
    if config.get("discovery", True) is False:
        stats["skipped"] = True
        return stats
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        stats["skipped"] = True
        return stats
    registry = SourceRegistry(Path(output_folder))
    ats_candidates, sites = collect_candidates(parameters)
    stats["ats_candidates"] = len(ats_candidates)

    existing = registry.companies()
    seen_ats = {
        (str(c.get("ats", "")).lower(), str(c.get("slug", "")).lower())
        for c in existing.values()
        if c.get("ats") and c.get("slug")
    }
    for ats, slug, origin in ats_candidates:
        if (ats.lower(), slug.lower()) in seen_ats:
            continue
        seen_ats.add((ats.lower(), slug.lower()))
        registry.add_company_candidate(
            ats=ats, slug=slug, name=slug, found_from=origin
        )
    seen_sites = {
        c.get("domain") for c in existing.values() if c.get("domain")
    } | {c.get("website") for c in existing.values() if c.get("website")}
    for domain, origin in sites.items():
        website = f"https://{domain}"
        if domain in seen_sites or website in seen_sites:
            continue
        seen_sites.add(domain)
        seen_sites.add(website)
        registry.add_company_candidate(
            domain=domain,
            website=website,
            name=domain.split(".")[0],
            found_from=origin,
        )
        stats["websites_new"] += 1

    # 1) ATS-ссылки известны точно — проверяем доску одним запросом.
    limit_ats = int(config.get("discovery_ats_batch") or 50)
    checked = 0
    for key, entry in list(registry.companies().items()):
        if stop_event is not None and stop_event.is_set():
            break
        if checked >= limit_ats:
            break
        if entry.get("status") != "new" or not entry.get("ats"):
            continue
        if not entry.get("slug"):
            continue
        checked += 1
        activity.say("look", what="sites", name=entry.get("name") or key)
        now = _now()
        try:
            exists = board_exists(entry["ats"], entry["slug"])
        except Exception as e:  # noqa: BLE001 — сеть/парсер: попробуем позже
            attempts = int(entry.get("attempts") or 0) + 1
            fields = {
                "last_checked": now,
                "last_error": str(e)[:200],
                "attempts": attempts,
            }
            if attempts >= 3:
                fields["status"] = "dead"
            registry.update_company(key, **fields)
            stats["errors"] += 1
            continue
        if exists:
            registry.update_company(
                key,
                status="active",
                last_checked=now,
                last_error="",
                attempts=0,
            )
            stats["ats_active"] += 1
        else:
            registry.update_company(
                key,
                status="dead",
                last_checked=now,
                last_error="доска ATS не найдена",
                attempts=0,
            )
            stats["ats_dead"] += 1

    # 2) Сайты без ATS: discover_ats → JSON-LD JobPosting, порцией за заход.
    limit = int(config.get("discovery_batch") or 10)
    new_sites = [
        (key, entry)
        for key, entry in registry.companies().items()
        if entry.get("status") == "new"
        and entry.get("website")
        and not entry.get("ats")
    ]
    new_sites.sort(key=lambda item: item[1].get("last_checked") or "")
    for key, entry in new_sites:
        if stop_event is not None and stop_event.is_set():
            break
        if stats["websites_tried"] >= limit:
            break
        stats["websites_tried"] += 1
        activity.say("look", what="sites", name=entry.get("domain") or key)
        now = _now()
        try:
            _probe_website(registry, key, entry, entry["website"], now, stats)
        except Exception as e:  # noqa: BLE001 — сайт не ответил: позже
            attempts = int(entry.get("attempts") or 0) + 1
            fields = {
                "last_checked": now,
                "last_error": str(e)[:200],
                "attempts": attempts,
            }
            if attempts >= 3:
                fields["status"] = "no_ats"
            registry.update_company(key, **fields)
            stats["errors"] += 1

    logger.info(
        "Разведка компаний: ATS-кандидатов %s (активных +%s, мёртвых %s), "
        "сайтов проверено %s (JSON-LD +%s, без ATS %s, ошибок %s)",
        stats["ats_candidates"],
        stats["ats_active"],
        stats["ats_dead"],
        stats["websites_tried"],
        stats["jsonld_active"],
        stats["no_ats"],
        stats["errors"],
    )
    return stats
