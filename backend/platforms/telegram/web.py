"""Каналы Telegram без подписки и без аккаунта: открытая веб-страница
t.me/s/<канал> (последние ~20 постов) — обычным HTTPS-запросом в фоне.
Берём только посты с почтой: проверенная ИИ вакансия по вашей должности →
адрес в Базу, дальше письмо пишет «Почтальон». Платформенный шлюз Telegram
(вступает в каналы, пишет в личку) этим не затрагивается."""

from __future__ import annotations

import json
import re
import time
from datetime import datetime, timedelta, timezone
from html import unescape
from pathlib import Path

import httpx

from backend.contacts.contact_book import contacts_from_text
from backend.core.logging import logger
from backend.jobs.filters import levels, work_formats
from backend.jobs.preferences import effective_list
from backend.platforms.telegram.post_filter import (
    check_post_with_llm,
    match_keywords,
    post_fingerprint,
)
from backend.platforms.telegram.watch_posts import (
    remember_telegram_post_contact,
)

WEB_CHANNELS = "telegram_web"
SEEN_FILE = "telegram_web_seen.json"
PAUSE_SECONDS = 2  # ponytail: пауза между каналами; сотни каналов — заход идёт минуты, это фон
AI_CHECKS_PER_PASS = 80  # ponytail: потолок проверок ИИ за заход; остальное — в следующий (посты не помечаем просмотренными)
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
    """Один заход по telegram_web.channels. Новые посты (после прошлого захода,
    не старше telegram.max_post_age_days) с почтой — ИИ решает, вакансия ли это
    и подходит ли под ваши должности (слово «Python» в посте не обязательно: «Backend-
    разработчик» тоже пройдёт); стоп-слова отсекают сразу. Подтверждённый адрес для
    отклика — в Базу. Сколько адресов."""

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
    oldest = datetime.now(timezone.utc) - timedelta(
        days=int(tg.get("max_post_age_days") or 7)
    )
    seen_path = output_folder / SEEN_FILE
    seen = (
        json.loads(seen_path.read_text(encoding="utf-8"))
        if seen_path.exists()
        else {}
    )
    found = checks = 0
    fingerprints: set[str] = (
        set()
    )  # тот же пост в нескольких каналах — одна проверка
    with httpx.Client(
        headers=_HEADERS, follow_redirects=True, timeout=20
    ) as client:
        for i, channel in enumerate(channels):
            if i:
                time.sleep(PAUSE_SECONDS)
            try:
                posts = fetch_channel(client, channel)
            except httpx.HTTPError as e:
                logger.warning(f"Telegram без подписки: @{channel}: {e}")
                continue
            last = int(seen.get(channel, 0))
            newest = last
            for post in sorted(posts, key=lambda p: p["id"]):
                if post["id"] > last and checks >= AI_CHECKS_PER_PASS:
                    break
                if post["id"] <= last:
                    continue
                if not post["text"] or (
                    post["date"]
                    and datetime.fromisoformat(post["date"]) < oldest
                ):
                    newest = max(newest, post["id"])
                    continue
                emails = [
                    c["value"]
                    for c in contacts_from_text(
                        post["text"], exclude=(channel,)
                    )
                    if c["kind"] == "email"
                ]
                before, newest = newest, max(newest, post["id"])
                if not emails or not match_keywords(
                    post["text"], ["@"], stop_words
                ):
                    continue  # match_keywords с «@» — только проверка стоп-слов: почта в посте есть всегда
                fingerprint = post_fingerprint(post["text"])
                if fingerprint in fingerprints:
                    continue
                fingerprints.add(fingerprint)
                checks += 1
                verdict = check_post_with_llm(
                    post["text"],
                    llm_api_key,
                    emails,
                    effective_list(parameters, "telegram", "positions"),
                    tg.get("role_bonus", ""),
                    work_formats(parameters),
                    levels(parameters),
                )
                if verdict is None:
                    newest = before
                    break  # ИИ не ответил: начнём с этого поста в следующий заход
                if not all(verdict[:-1]) or not verdict[-1]:
                    continue  # не вакансия, не ваша роль или формат
                link = f"https://t.me/{channel}/{post['id']}"
                remember_telegram_post_contact(
                    output_folder,
                    [{"kind": "email", "value": verdict[-1]}],
                    {
                        "channel": channel,
                        "link": link,
                        "title": post["text"].splitlines()[0][:120],
                        "text": post["text"][:4000],
                    },
                    sent=False,
                )
                found += 1
            seen[channel] = newest
    seen_path.write_text(
        json.dumps(seen, ensure_ascii=False), encoding="utf-8"
    )
    return found
