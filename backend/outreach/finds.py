"""Находки Сыщика: компании, каналы и вакансии из каналов. Своего журнала
нет — всё уже лежит в реестре источников, Базе и Вестнике."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from backend.contacts.contact_book import ContactBook
from backend.outreach.source_registry import SourceRegistry
from backend.platforms.telegram.watch_posts import list_watch_posts

DAYS = 7


def recent(output_folder: Path, limit: int = 40) -> dict[str, Any]:
    """Находки за неделю, свежие первыми, и сколько их за сегодня."""
    registry = SourceRegistry(output_folder).all()
    rows: list[dict[str, str]] = []

    def add(kind: str, name: str, about: str, link: str, at: str) -> None:
        rows.append(
            {"kind": kind, "name": name, "about": about, "link": link}
            | {"at": at}
        )

    for c in registry["companies"].values():
        if c.get("status") == "active" and c.get("last_checked"):
            add(
                "company",
                c.get("name") or c.get("domain") or c.get("slug", ""),
                c.get("found_from", ""),
                c.get("careers_url") or c.get("website", ""),
                c["last_checked"],
            )
    names = {r["name"].casefold() for r in rows}
    for card in ContactBook(output_folder).all().values():
        jobs = card.get("vacancies") or []
        if (
            jobs
            and jobs[0].get("source") == "direct"
            and card.get("company")
            and card["company"].casefold() not in names
        ):
            add(
                "company",
                card["company"],
                jobs[0].get("title", ""),
                jobs[0].get("link", ""),
                card.get("created_at", ""),
            )
    for c in registry["channels"].values():
        if c.get("status") == "active" and c.get("last_checked"):
            add(
                "channel",
                f"@{c['username']}",
                c.get("found_from", ""),
                f"https://t.me/{c['username']}",
                c["last_checked"],
            )
    for post in list_watch_posts(output_folder).values():
        add(
            "post",
            post.get("title", ""),
            f"@{post.get('channel', '')}",
            post.get("link", ""),
            post.get("found_at", ""),
        )

    now = datetime.now().astimezone()
    when = {id(r): datetime.fromisoformat(r["at"]) for r in rows if r["at"]}
    fresh = [
        r
        for r in rows
        if id(r) in when
        and when[id(r)].astimezone() > now - timedelta(days=DAYS)
    ]
    fresh.sort(key=lambda r: when[id(r)].astimezone(), reverse=True)
    today = {"company": 0, "channel": 0, "post": 0}
    for r in fresh:
        if when[id(r)].astimezone().date() == now.date():
            today[r["kind"]] += 1
    return {"items": fresh[:limit], "today": today}
