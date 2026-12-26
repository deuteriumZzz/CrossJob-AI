"""Единая обработка поста канала: фильтр, ИИ, контакты, Вестник, База.

Транспорт (TelegramWatcher по событиям Telethon или web.py по открытым
страницам t.me/s) только добывает текст поста и отдаёт его сюда. Дальше
для подписанных и неподписанных каналов поведение одно и то же: тот же
фильтр, та же ИИ-проверка, те же контакты, та же запись в Вестник и тот
же маршрут email в Базу («Почтальон»).

Пост без единого способа отклика (ни email, ни @ника/t.me, ни ссылки) в
Вестник не сохраняется — в ленте только то, куда реально можно написать.
"""

from __future__ import annotations

import re
from typing import Callable, Optional, Sequence

from backend.contacts.contact_book import contacts_from_text
from backend.jobs.filters import levels, work_formats
from backend.jobs.preferences import effective_list
from backend.platforms.telegram.contact import post_recipient_options
from backend.platforms.telegram.post_filter import (
    check_post_with_llm,
    match_keywords,
    post_fingerprint,
)
from backend.platforms.telegram.source import passes_telegram_filters
from backend.platforms.telegram.watch_posts import (
    remember_telegram_post_contact,
    save_watch_post,
)

# Ссылка на сайт/форму/ATS — такой же повод откликнуться, как email или
# @ник; t.me сам разбирается в контактах, но на всякий случай ссылку на
# сам канал (и его веб-превью) откликом не считаем.
_LINK_RE = re.compile(r"(?:https?://|www\.)[^\s<>\"'«»]+", re.I)
_LINK_TAIL = ").,;:!?»\"'"


def post_links(text: str, channel: str = "") -> list[str]:
    """Внешние ссылки из текста поста (без ссылки на сам канал)."""
    channel = str(channel or "").lower().lstrip("@")
    links: list[str] = []
    for raw in _LINK_RE.findall(text or ""):
        url = raw.rstrip(_LINK_TAIL)
        host_path = (
            url.lower().removeprefix("https://").removeprefix("http://")
        )
        if host_path.startswith(("t.me/", "telegram.me/")):
            part = host_path.split("/", 1)[1].split("/")[0].lstrip("@")
            if part in (channel, "s"):
                continue
        if url not in links:
            links.append(url)
    return links


def _split_verdict(verdict) -> tuple[bool, str]:
    """(прошёл ли пост, email для отклика) из ответа check_post_with_llm.

    Классификатор возвращает 2–4 значения: старые вызовы без роли/формата
    (вакансия? + email), с ролью и с форматом. Пустой/битый ответ — не
    прошедший пост (но вызывающий уже отличил None = «ИИ не ответил»).
    """
    values = tuple(verdict or ())
    if not values:
        return False, ""
    apply_email = str(values[-1] or "") if len(values) > 1 else ""
    flags = values[:-1] if len(values) > 1 else values
    passed = bool(values[0]) and all(bool(item) for item in flags)
    return passed, apply_email if passed else ""


def _canonical_email(email: str, contacts: Sequence[dict]) -> str:
    """Только реально найденный в посте email; выдуманный ИИ адрес — ""."""
    wanted = str(email or "").strip().lower()
    if not wanted:
        return ""
    return next(
        (
            str(c["value"]).strip()
            for c in contacts
            if c.get("kind") == "email"
            and str(c.get("value", "")).strip().lower() == wanted
        ),
        "",
    )


def ingest_post(
    parameters: dict,
    llm_api_key: str,
    *,
    channel: str,
    post_id: int | str,
    text: str,
    keywords: Sequence[str],
    stop_words: Sequence[str],
    check_llm: Callable = check_post_with_llm,
    allow_unverified: bool = True,
    is_seen: Optional[Callable[[str], bool]] = None,
    mark_seen: Optional[Callable[[str], None]] = None,
    forget_seen: Optional[Callable[[str], None]] = None,
) -> dict:
    """Обработать пост и опубликовать его в Вестнике (если откликабельный).

    Возвращает словарь:
      status: "published" | "skip" | "retry"
      reason: почему skip/retry (для логов и тестов)
      matched: совпавшие ключевые слова
      post: сохранённый объект поста (channel/link/title/text/contacts/...)
      contacts, recipient_options, links, unverified, apply_email, post_id

    retry — ИИ не ответил, пост надо попробовать позже (вызывающий не
    должен считать его просмотренным). skip — точно не наш пост/некуда
    откликаться. Транспорт сам решает, что делать с retry: шлюз ставит
    повтор, web-обход откатывает last_id канала.
    """

    def result(status: str, **extra) -> dict:
        base = {
            "status": status,
            "reason": "",
            "matched": [],
            "post": {},
            "contacts": [],
            "recipient_options": [],
            "links": [],
            "unverified": False,
            "apply_email": "",
            "post_id": "",
        }
        base.update(extra)
        return base

    matched = (
        match_keywords(text, list(keywords), list(stop_words))
        if keywords
        else []
    )
    if keywords and not matched:
        return result("skip", reason="keywords")
    if not passes_telegram_filters(text, parameters):
        return result("skip", reason="filters")

    fingerprint = post_fingerprint(text)
    if is_seen is not None and is_seen(fingerprint):
        return result("skip", reason="duplicate", matched=matched)
    if mark_seen is not None:
        mark_seen(fingerprint)

    contacts = contacts_from_text(text, exclude=(channel,))
    recipient_options = post_recipient_options(text, channel)
    links = post_links(text, channel)
    title = (text.splitlines()[0] if text else "")[:120]
    post = {
        "channel": channel,
        "link": f"https://t.me/{channel}/{post_id}",
        "title": title,
        "text": text[:4000],
        "contacts": [
            {"kind": c["kind"], "value": c["value"]} for c in contacts
        ],
        "links": links,
        "unverified": False,
    }

    tg_prefs = parameters.get("telegram") or {}
    selected_formats = work_formats(parameters)
    selected_levels = levels(parameters)
    unverified = False
    apply_email = ""
    need_llm = bool(
        tg_prefs.get("llm_vacancy_filter", True)
        or selected_formats
        or selected_levels
    )
    if need_llm:
        verdict = check_llm(
            text,
            llm_api_key,
            [c["value"] for c in contacts if c["kind"] == "email"],
            effective_list(parameters, "telegram", "positions"),
            tg_prefs.get("role_bonus", ""),
            selected_formats,
            selected_levels,
        )
        if verdict is None:
            if selected_formats or not allow_unverified:
                if forget_seen is not None:
                    forget_seen(fingerprint)
                return result(
                    "retry", reason="llm_unavailable", matched=matched
                )
            # Шлюз: ИИ недоступен без обязательного формата — пост не
            # теряем, но помечаем и ничего автоматического не делаем.
            unverified = True
        else:
            passed, apply_email = _split_verdict(verdict)
            if not passed:
                return result("skip", reason="llm_reject", matched=matched)
            apply_email = _canonical_email(apply_email, contacts)
    post["unverified"] = unverified

    actionable = bool(contacts) or bool(links)
    if not actionable:
        return result(
            "skip",
            reason="not_actionable",
            matched=matched,
            post=post,
            contacts=post["contacts"],
            recipient_options=recipient_options,
            links=links,
            unverified=unverified,
            apply_email=apply_email,
        )

    output_folder = parameters["outputFileDirectory"]
    saved_id = save_watch_post(output_folder, post)
    if apply_email:
        # В Базу («Почтальон» / «Рассылка») уходит только настоящий email
        # для отклика. @ник и ссылки туда не попадают.
        remember_telegram_post_contact(
            output_folder,
            [{"kind": "email", "value": apply_email}],
            post,
            sent=False,
        )
    return result(
        "published",
        matched=matched,
        post=post,
        contacts=post["contacts"],
        recipient_options=recipient_options,
        links=links,
        unverified=unverified,
        apply_email=apply_email,
        post_id=saved_id,
    )
