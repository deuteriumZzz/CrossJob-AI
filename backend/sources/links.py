"""Добор контактов по ссылке из поста: пост без email/@ника, но со
ссылкой на страницу вакансии/карьеры. Один заход по каждой ссылке
(не больше двух на пост, не больше порции за раз): ищем email на
странице → контакт в Вестник и в Базу (Почтальон), попутно замечаем
ссылку на ATS для реестра компаний."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import httpx

from backend.contacts.address_extraction import extract_emails
from backend.core.logging import logger
from backend.jobs import activity
from backend.outreach.ats import _strip_html, find_ats_in_html
from backend.outreach.source_registry import SourceRegistry, normalize_domain
from backend.platforms.telegram.watch_posts import (
    list_watch_posts,
    remember_telegram_post_contact,
    update_watch_post,
)

TIMEOUT = 15
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; CrossJob-AI)"}
MAX_LINKS_PER_POST = 2


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def fetch_page(url: str) -> tuple[str, str]:
    """(итоговый URL после редиректов, HTML). Ошибки — httpx.HTTPError."""
    response = httpx.get(
        url,
        timeout=TIMEOUT,
        headers=_HEADERS,
        follow_redirects=True,
    )
    response.raise_for_status()
    return str(response.url), response.text


def _page_emails(html: str) -> list[str]:
    """Email из видимого текста; если там пусто — из mailto/разметки."""
    found = extract_emails(_strip_html(html))
    if found:
        return found
    return extract_emails(html)


def enrich_watch_posts(
    parameters: dict, limit: int | None = None, stop_event=None
) -> dict:
    """Проверить ссылки у постов без контактов. Возвращает счётчики."""
    own = parameters.get("telegram_web") or {}
    stats = {
        "skipped": False,
        "checked": 0,
        "emails_found": 0,
        "ats_found": 0,
        "errors": 0,
    }
    if own.get("enrich_links", True) is False:
        stats["skipped"] = True
        return stats
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        stats["skipped"] = True
        return stats
    out = Path(output_folder)
    batch = limit if limit is not None else own.get("enrich_batch", 10)
    batch = int(batch or 10)

    todo: list[tuple[str, dict, list[str]]] = []
    for post_id, post in list_watch_posts(out).items():
        if post.get("status", "new") not in ("new", "later"):
            continue
        if post.get("link_checked_at") or post.get("contacts"):
            continue
        links = [
            str(link)
            for link in post.get("links") or []
            if str(link).startswith(("http://", "https://"))
        ]
        if links:
            todo.append((post_id, post, links))
    todo.sort(key=lambda item: item[1].get("found_at", ""), reverse=True)
    todo = todo[:batch]
    registry = SourceRegistry(out)

    for post_id, post, links in todo:
        if stop_event is not None and stop_event.is_set():
            break
        stats["checked"] += 1
        activity.say(
            "look",
            what="links",
            name=normalize_domain(links[0]),
            n=stats["checked"],
            of=len(todo),
        )
        now = _now()
        email = ""
        ats_link: tuple[str, str] | None = None
        checked_url = ""
        errors: list[str] = []
        for url in links[:MAX_LINKS_PER_POST]:
            checked_url = url
            try:
                _final_url, html = fetch_page(url)
            except Exception as e:  # noqa: BLE001 — сайт не ответил
                errors.append(str(e)[:160])
                continue
            if ats_link is None:
                ats_link = find_ats_in_html(html)
            emails = _page_emails(html)
            if emails:
                email = emails[0]
                break

        updates: dict = {
            "link_checked_at": now,
            "link_checked_url": checked_url,
        }
        if email:
            contacts = list(post.get("contacts") or [])
            known = {
                (c.get("kind"), str(c.get("value", "")).lower())
                for c in contacts
            }
            if ("email", email.lower()) not in known:
                contacts.append(
                    {"kind": "email", "value": email, "source": "link"}
                )
            update_watch_post(out, post_id, contacts=contacts, **updates)
            # Email для отклика — сразу в Базу («Почтальон» / «Рассылка»).
            remember_telegram_post_contact(
                out,
                [{"kind": "email", "value": email}],
                post,
                sent=False,
            )
            stats["emails_found"] += 1
        else:
            if errors:
                updates["link_error"] = errors[-1]
                stats["errors"] += 1
            update_watch_post(out, post_id, **updates)

        if ats_link is not None:
            ats, slug = ats_link
            if registry.find_company(ats=ats, slug=slug) is None:
                channel = str(post.get("channel") or "").lstrip("@")
                registry.add_company_candidate(
                    ats=ats,
                    slug=slug,
                    name=slug,
                    found_from=f"ссылка в посте @{channel}".strip(),
                )
            stats["ats_found"] += 1

    if stats["checked"]:
        logger.info(
            "Ссылки из постов: проверено %s, email найдено %s, ATS %s, "
            "ошибок %s",
            stats["checked"],
            stats["emails_found"],
            stats["ats_found"],
            stats["errors"],
        )
    return stats
