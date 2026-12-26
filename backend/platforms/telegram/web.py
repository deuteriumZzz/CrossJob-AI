"""Каналы Telegram без подписки и без аккаунта: открытая веб-страница
t.me/s/<канал> (последние ~20 постов) — обычным HTTPS-запросом в фоне.

Транспорт только забирает страницу; что делать с постом (фильтр, ИИ,
контакты, Вестник, email в Базу) — общий ingest_post, как у живого шлюза.
Поэтому подписанные и неподписанные каналы дают одинаковый результат:
любой контакт (email, @ник, ссылка) → карточка в Вестнике, email для
отклика → ещё и в Базу («Почтальон» / «Рассылка»)."""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html import unescape
from pathlib import Path

import httpx

from backend.core.logging import logger
from backend.jobs import activity
from backend.jobs.preferences import effective_list
from backend.platforms.telegram.ingest import ingest_post
from backend.platforms.telegram.post_filter import (
    check_post_with_llm,
    default_keywords,
    post_fingerprint,
)
from backend.platforms.telegram.watch_posts import list_watch_posts

WEB_CHANNELS = "telegram_web"
SEEN_FILE = "telegram_web_seen.json"
PAUSE_SECONDS = 2  # ponytail: пауза между каналами; сотни каналов — заход идёт минуты, это фон
AI_CHECKS_PER_PASS = 80  # ponytail: потолок проверок ИИ за заход; остальное — в следующий (посты не помечаем просмотренными)
FETCH_WORKERS = 4  # параллельных запросов t.me/s; пауза — между порциями
_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36"
}
_POST_RE = re.compile(
    r'data-post="([^"/]+)/(\d+)"(.*?)(?=data-post="|\Z)', re.S
)
_TEXT_RE = re.compile(
    r'class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>', re.S
)
_DATE_RE = re.compile(r'<time datetime="([^"]+)"')


class _AiCapReached(Exception):
    """За заход уже сделано AI_CHECKS_PER_PASS проверок ИИ."""


def _plain(html: str) -> str:
    html = re.sub(r"<br\s*/?>", "\n", html)
    return unescape(re.sub(r"<[^>]+>", "", html)).strip()


def parse_channel_page(html: str) -> list[dict]:
    """[{id, date, text}] постов страницы t.me/s/<канал>; у поста-картинки text пустой."""
    posts = []
    for _channel, post_id, body in _POST_RE.findall(html):
        text = _TEXT_RE.search(body)
        date = _DATE_RE.search(body)
        posts.append(
            {
                "id": int(post_id),
                "date": date.group(1) if date else "",
                "text": _plain(text.group(1)) if text else "",
            }
        )
    return posts


def channel_name(value: str) -> str:
    """«@back_rabota», «https://t.me/back_rabota», «t.me/s/back_rabota» → back_rabota."""
    return str(value).strip().rstrip("/").split("/")[-1].lstrip("@")


def fetch_channel(client: httpx.Client, channel: str) -> list[dict]:
    response = client.get(f"https://t.me/s/{channel}")
    response.raise_for_status()
    return parse_channel_page(response.text)


def scan_web_channels(parameters: dict, llm_api_key: str = "") -> int:
    """Один заход по telegram_web.channels. Новые посты (после прошлого
    захода, не старше telegram.max_post_age_days) идут через общий
    ingest_post: фильтр по должностям и стоп-словам, ИИ-проверка,
    контакты; откликабельные посты — в Вестник, email для отклика — в
    Базу. Возвращает, сколько постов попало в Вестник."""

    output_folder: Path = parameters["outputFileDirectory"]
    own = parameters.get(WEB_CHANNELS) or {}
    tg = parameters.get("telegram") or {}
    watched = (
        {channel_name(c).casefold() for c in tg.get("channels") or []}
        if tg.get("watch_enabled")
        else set()
    )
    channels = [
        c
        for c in dict.fromkeys(
            channel_name(c) for c in own.get("channels") or []
        )
        if c and c.casefold() not in watched
    ]
    stop_words = tg.get("watch_stop_words") or []
    keywords = tg.get("watch_keywords") or default_keywords(
        effective_list(parameters, "telegram", "positions")
    )
    oldest = datetime.now(timezone.utc) - timedelta(
        days=int(tg.get("max_post_age_days") or 7)
    )
    seen_path = output_folder / SEEN_FILE
    seen = (
        json.loads(seen_path.read_text(encoding="utf-8"))
        if seen_path.exists()
        else {}
    )
    # Тот же пост, уже сохранённый (шлюзом или прошлым веб-заходом),
    # второй карточкой в Вестнике не появляется.
    fingerprints: set[str] = {
        post_fingerprint(post["text"])
        for post in list_watch_posts(output_folder).values()
        if post.get("text")
    }
    found = checks = 0

    def capped_llm(*args, **kwargs):
        nonlocal checks
        if checks >= AI_CHECKS_PER_PASS:
            raise _AiCapReached()
        checks += 1
        return check_post_with_llm(*args, **kwargs)

    workers = max(1, int(own.get("fetch_workers") or FETCH_WORKERS))

    def fetch_one(client, channel):
        try:
            return fetch_channel(client, channel)
        except httpx.HTTPError as e:
            logger.warning(f"Telegram без подписки: @{channel}: {e}")
            return None

    with httpx.Client(
        headers=_HEADERS, follow_redirects=True, timeout=20
    ) as client, ThreadPoolExecutor(max_workers=workers) as pool:
        for start in range(0, len(channels), workers):
            chunk = channels[start : start + workers]
            if start:
                time.sleep(PAUSE_SECONDS)
            fetched = list(pool.map(lambda ch: fetch_one(client, ch), chunk))
            for place, (channel, posts) in enumerate(zip(chunk, fetched)):
                activity.say(
                    "look",
                    what="channels",
                    name=f"@{channel}",
                    n=start + place + 1,
                    of=len(channels),
                )
                if posts is None:
                    continue
                last = int(seen.get(channel, 0))
                newest = last
                for post in sorted(posts, key=lambda p: p["id"]):
                    if post["id"] <= last:
                        continue
                    if not post["text"] or (
                        post["date"]
                        and datetime.fromisoformat(post["date"]) < oldest
                    ):
                        newest = max(newest, post["id"])
                        continue
                    before, newest = newest, max(newest, post["id"])
                    try:
                        result = ingest_post(
                            parameters,
                            llm_api_key,
                            channel=channel,
                            post_id=post["id"],
                            text=post["text"],
                            keywords=keywords,
                            stop_words=stop_words,
                            check_llm=capped_llm,
                            allow_unverified=False,
                            is_seen=fingerprints.__contains__,
                            mark_seen=fingerprints.add,
                            forget_seen=fingerprints.discard,
                        )
                    except _AiCapReached:
                        fingerprints.discard(post_fingerprint(post["text"]))
                        newest = before
                        break
                    if result["status"] == "retry":
                        # ИИ не ответил: пост не видели, вернёмся к нему в
                        # следующий заход.
                        newest = before
                        break
                    if result["status"] == "published":
                        found += 1
                seen[channel] = newest
    seen_path.write_text(
        json.dumps(seen, ensure_ascii=False), encoding="utf-8"
    )
    return found
