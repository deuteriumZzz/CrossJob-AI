"""Разведка Telegram-каналов без подписки и без аккаунта.

Кандидаты берутся из ссылок t.me/... и упоминаний каналов в уже
сохранённых постах и вакансиях. Каждый проверяется через открытую
страницу t.me/s/<канал>: есть посты, свежий последний, есть посты по
нашим ключевым словам. Хороший канал дописывается в
telegram_web.channels (его подхватит обычный веб-обход), мёртвый или
нерелевантный остаётся в реестре paused/dead и больше не дёргается.

Никакого Telethon и вступления в каналы — только HTTPS."""

from __future__ import annotations

import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

from backend.contacts.contact_book import ContactBook
from backend.core.config_editor import (
    set_source_field,
    set_source_list_field,
    stage_config_updates,
)
from backend.core.logging import logger
from backend.jobs import activity
from backend.jobs.preferences import effective_list
from backend.outreach.source_registry import SourceRegistry
from backend.platforms.telegram.post_filter import (
    default_keywords,
    match_keywords,
)
from backend.platforms.telegram.watch_posts import list_watch_posts
from backend.platforms.telegram.web import channel_name, fetch_channel

TG_WEB = "telegram_web"
PAUSE_SECONDS = 1
MAX_CANDIDATES_PER_PASS = 20

_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 Chrome/131 Safari/537.36"
}
_TG_LINK_RE = re.compile(
    r"(?:https?://)?t\.me/(?:s/)?([A-Za-z][A-Za-z0-9_]{4,31})", re.I
)
_MENTION_RE = re.compile(r"(?<![\w.])@([A-Za-z][A-Za-z0-9_]{4,31})\b")
_CHANNEL_CUE_RE = re.compile(
    r"канал|источник|публикац|размещ|подпис|чат|вакансии\s+в|"
    r"jobs?\s+channel|channel",
    re.I,
)
_VACANCY_MARKERS = (
    "вакансия",
    "вакансии",
    "ищем",
    "требуется",
    "developer",
    "разработчик",
    "engineer",
    "remote",
    "удалённ",
    "удаленн",
    "отклик",
    "hiring",
    "vacancy",
)


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def channels_from_text(text: str, exclude: tuple[str, ...] = ()) -> list[str]:
    """@{ник} из t.me-ссылок и строк про канал/источник; личные @ники
    HR из обычных строк сюда не попадают (их проверит и отсеет t.me/s)."""
    skip = {str(item).lower().lstrip("@") for item in exclude}
    names: dict[str, str] = {}
    for match in _TG_LINK_RE.finditer(text or ""):
        username = match.group(1)
        if username.lower() not in skip:
            names.setdefault(username.lower(), username)
    for line in (text or "").splitlines():
        if not _CHANNEL_CUE_RE.search(line):
            continue
        for username in _MENTION_RE.findall(line):
            if username.lower() not in skip:
                names.setdefault(username.lower(), username)
    return sorted(names.values(), key=str.lower)


def collect_channel_candidates(parameters: dict) -> dict[str, tuple[str, str]]:
    """{lower_username: (username, откуда)} из постов и вакансий Базы."""
    output_folder = Path(parameters["outputFileDirectory"])
    candidates: dict[str, tuple[str, str]] = {}
    for post in list_watch_posts(output_folder).values():
        channel = str(post.get("channel") or "").lstrip("@")
        texts = [str(post.get("text") or "")]
        texts += [str(link) for link in post.get("links") or []]
        for text in texts:
            for username in channels_from_text(text, exclude=(channel,)):
                candidates.setdefault(
                    username.lower(), (username, f"пост @{channel}".strip())
                )
    book = ContactBook(output_folder)
    for card in book.all().values():
        for vacancy in card.get("vacancies") or []:
            for username in channels_from_text(str(vacancy.get("text") or "")):
                candidates.setdefault(
                    username.lower(), (username, "вакансия в Базе")
                )
    return candidates


def _last_post_at(posts: list[dict]) -> datetime | None:
    dates: list[datetime] = []
    for post in posts:
        raw = str(post.get("date") or "").strip()
        if not raw:
            continue
        try:
            parsed = datetime.fromisoformat(raw)
        except ValueError:
            continue
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        dates.append(parsed)
    return max(dates) if dates else None


def _add_to_web_channels(parameters: dict, username: str) -> list[str]:
    """Дописать канал в telegram_web.channels (в памяти и в YAML)."""
    own = parameters.setdefault(TG_WEB, {})
    channels = [
        channel_name(c) for c in (own.get("channels") or []) if str(c).strip()
    ]
    if username.lower() not in {c.lower() for c in channels}:
        channels.append(username)
    data_folder = parameters.get("dataFolder")
    config_file = (
        Path(data_folder) / "work_preferences.yaml" if data_folder else None
    )
    if config_file is not None and config_file.exists():
        try:
            with stage_config_updates(config_file) as staged:
                set_source_list_field(staged, TG_WEB, "channels", channels)
                set_source_field(staged, TG_WEB, "schedule_enabled", True)
        except (
            Exception
        ) as e:  # noqa: BLE001 — канал всё равно читаем до перезапуска
            logger.warning(
                f"Разведка каналов: не сохранить @{username} в настройки: {e}"
            )
    own["channels"] = channels
    own["schedule_enabled"] = True
    parameters[TG_WEB] = own
    return channels


def discover_channels(
    parameters: dict, llm_api_key: str = "", stop_event=None
) -> dict:
    """Один заход разведки каналов. Возвращает счётчики."""
    own = parameters.get(TG_WEB) or {}
    stats = {
        "skipped": False,
        "candidates": 0,
        "checked": 0,
        "accepted": 0,
        "paused": 0,
        "dead": 0,
        "errors": 0,
    }
    if own.get("discovery", True) is False:
        stats["skipped"] = True
        return stats
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        stats["skipped"] = True
        return stats
    registry = SourceRegistry(Path(output_folder))
    telegram = parameters.get("telegram") or {}
    known = {
        channel_name(c).lower()
        for c in list(telegram.get("channels") or [])
        + list(own.get("channels") or [])
        if str(c).strip()
    }
    candidates = collect_channel_candidates(parameters)
    stats["candidates"] = len(candidates)
    keywords = telegram.get("watch_keywords") or default_keywords(
        effective_list(parameters, "telegram", "positions")
    )
    if not keywords:
        keywords = list(_VACANCY_MARKERS)
    stop_words = telegram.get("watch_stop_words") or []
    batch = int(
        own.get("discovery_batch", MAX_CANDIDATES_PER_PASS)
        or MAX_CANDIDATES_PER_PASS
    )
    min_hits = int(own.get("discovery_min_hits", 1) or 1)
    max_idle_days = int(own.get("discovery_max_idle_days", 30) or 30)

    to_check: list[str] = []
    for lower, (username, origin) in sorted(candidates.items()):
        if lower in known:
            continue
        existing = registry.channel(username) or {}
        if existing.get("status") in ("active", "paused", "dead"):
            continue
        registry.add_channel_candidate(username, found_from=origin)
        to_check.append(username)
    to_check = to_check[:batch]

    with httpx.Client(
        headers=_HEADERS, follow_redirects=True, timeout=20
    ) as client:
        for index, username in enumerate(to_check):
            if stop_event is not None and stop_event.is_set():
                break
            if index:
                time.sleep(PAUSE_SECONDS)
            stats["checked"] += 1
            activity.say(
                "look",
                what="new_channels",
                name=f"@{username}",
                n=index + 1,
                of=len(to_check),
            )
            now = _now()
            try:
                posts = fetch_channel(client, username)
            except httpx.HTTPStatusError as e:
                status = getattr(e.response, "status_code", 0)
                dead = status in (403, 404, 410)
                registry.update_channel(
                    username,
                    status="dead" if dead else "candidate",
                    last_checked=now,
                    last_error=f"t.me/s: HTTP {status}",
                )
                stats["dead" if dead else "errors"] += 1
                continue
            except httpx.HTTPError as e:
                registry.update_channel(
                    username,
                    status="candidate",
                    last_checked=now,
                    last_error=str(e)[:200],
                )
                stats["errors"] += 1
                continue
            if not posts:
                registry.update_channel(
                    username,
                    status="paused",
                    last_checked=now,
                    last_error="нет постов",
                    posts_seen=0,
                    matches=0,
                )
                stats["paused"] += 1
                continue
            last_at = _last_post_at(posts)
            if last_at is not None and datetime.now(
                timezone.utc
            ) - last_at > timedelta(days=max_idle_days):
                registry.update_channel(
                    username,
                    status="paused",
                    last_checked=now,
                    last_post_at=last_at.isoformat(),
                    last_error=f"последний пост старше {max_idle_days} дн.",
                    posts_seen=len(posts),
                    matches=0,
                )
                stats["paused"] += 1
                continue
            hits = sum(
                1
                for post in posts
                if post.get("text")
                and match_keywords(str(post["text"]), keywords, stop_words)
            )
            if hits < min_hits:
                registry.update_channel(
                    username,
                    status="paused",
                    last_checked=now,
                    last_post_at=last_at.isoformat() if last_at else "",
                    last_error="нет постов по нашим ключевым словам",
                    posts_seen=len(posts),
                    matches=hits,
                )
                stats["paused"] += 1
                continue
            _add_to_web_channels(parameters, username)
            registry.update_channel(
                username,
                status="active",
                last_checked=now,
                last_post_at=last_at.isoformat() if last_at else "",
                last_error="",
                posts_seen=len(posts),
                matches=hits,
            )
            known.add(username.lower())
            stats["accepted"] += 1

    logger.info(
        "Разведка каналов: кандидатов %s, проверено %s, добавлено %s, "
        "пауза %s, мёртвых %s, ошибок %s",
        stats["candidates"],
        stats["checked"],
        stats["accepted"],
        stats["paused"],
        stats["dead"],
        stats["errors"],
    )
    return stats
