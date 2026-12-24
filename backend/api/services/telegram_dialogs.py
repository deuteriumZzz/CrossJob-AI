"""Переписка с HR в Telegram."""

from __future__ import annotations

import time

from fastapi import Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.telegram_account import (
    telegram_secrets,
    telegram_session_path,
)
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.constants import RESUME_PDF
from backend.core.language import looks_russian as _looks_russian
from backend.core.logging import logger
from backend.platforms.telegram.client import (
    TelegramSourceClient,
    message_receipt,
)
from backend.platforms.telegram.watch_posts import list_watch_posts
from backend.resume.routing import resolve_resume

telegram_dialog_cache: dict[tuple, tuple[float, list[dict]]] = {}


def _telegram_relevant_contacts(ctx: AppContext) -> set[str]:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    return {
        str(contact.get("value", "")).lower().lstrip("@")
        for post in list_watch_posts(ctx.output_folder).values()
        for contact in post.get("contacts") or []
        if contact.get("kind") == "telegram"
        and contact.get("value")
        and not conversations.is_dismissed(str(contact["value"]))
    }


# Список диалогов Telegram отдаёт целиком — чаще раза в минуту не просим;
# открытый диалог обновляется отдельно, одним лёгким запросом.
_DIALOGS_TTL = 60


def get_telegram_conversations(ctx: AppContext = Depends(get_ctx)) -> list:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    local = [
        {
            "contact": conv["contact"],
            "last_activity_at": conv["last_activity_at"],
            "last_message": (
                conv["messages"][-1] if conv["messages"] else None
            ),
            "message_count": len(conv["messages"]),
            "unread": conv.get("unread", False),
        }
        for conv in conversations.all()
    ]
    relevant = _telegram_relevant_contacts(ctx) | {
        row["contact"].lower() for row in local
    }
    creds = telegram_secrets(ctx)
    if not relevant or creds is None:
        return local
    if not telegram_session_path(ctx).with_suffix(".session").exists():
        return local
    key = (str(ctx.output_folder), tuple(sorted(relevant)))
    cached = telegram_dialog_cache.get(key)
    if cached is not None and time.monotonic() - cached[0] < _DIALOGS_TTL:
        remote = cached[1]
    else:
        try:
            with TelegramSourceClient(
                int(creds[0]),
                creds[1],
                telegram_session_path(ctx),
                interactive=False,
            ) as telegram:
                remote = telegram.dialog_summaries(relevant)
            telegram_dialog_cache[key] = (time.monotonic(), remote)
        except Exception as exc:
            logger.warning(f"Не удалось получить диалоги Telegram: {exc}")
            return local
    remote = [
        row
        for row in remote
        if not conversations.is_dismissed(row.get("contact", ""))
    ]
    conversations.mark_contacted(
        [row["contact"] for row in remote if row.get("last_message")]
    )
    remote_contacts = {row["contact"].lower() for row in remote}
    for row in local:
        if row["contact"].lower() not in remote_contacts:
            conversations.delete(row["contact"])
    merged = {}
    local_by_contact = {row["contact"].lower(): row for row in local}
    for row in remote:
        key_contact = row["contact"].lower()
        existing = local_by_contact.get(key_contact) or {}
        merged[key_contact] = {
            **existing,
            **row,
            "unread": existing.get("unread", False)
            or row.get("unread", False),
        }
    return sorted(
        merged.values(),
        key=lambda row: row.get("last_activity_at", ""),
        reverse=True,
    )


def get_telegram_conversation(
    contact: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Открытие треда в UI автоматически гасит его "непрочитано" —
    как в любом мессенджере, отдельной кнопки "прочитано" не нужно."""
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    if conversations.is_dismissed(contact):
        raise HTTPException(404, f"No conversation with @{contact}")
    conv = conversations.get(contact)
    if conv is None:
        if contact.lower().lstrip("@") in _telegram_relevant_contacts(ctx):
            return {
                "contact": contact,
                "messages": [],
                "last_activity_at": "",
                "unread": False,
            }
        raise HTTPException(404, f"No conversation with @{contact}")
    if conv.get("unread"):
        conversations.mark_read(contact)
        conv = conversations.get(contact)
        if conv is None:
            raise HTTPException(404, f"No conversation with @{contact}")
    return conv


class TelegramMessageSend(BaseModel):
    text: str


def send_telegram_message(
    contact: str,
    body: TelegramMessageSend,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Ручная отправка из чата в дашборде — в отличие от холодного
    первого сообщения (search_telegram), это осознанное действие
    пользователя прямо сейчас, поэтому без pacing/лимитов: он и так не
    будет печатать сотню сообщений в секунду руками."""
    creds = telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400,
            "Сначала подключите Telegram-аккаунт: Настройки → Подключения "
            "→ «Telegram-аккаунт».",
        )
    if not body.text.strip():
        raise HTTPException(400, "Message text is empty")
    try:
        with TelegramSourceClient(
            int(creds[0]), creds[1], telegram_session_path(ctx)
        ) as client:
            sent_message = client.send_message(contact, body.text)
    except Exception as e:
        raise HTTPException(502, f"Failed to send Telegram message: {e}")

    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    message_id, sent_at = message_receipt(sent_message)
    conversations.record_outbound(
        contact,
        body.text,
        message_id=message_id,
        sent_at=sent_at,
    )
    telegram_dialog_cache.clear()
    conv = conversations.get(contact)
    if conv is None:
        raise HTTPException(500, "Conversation vanished after send")
    return conv


TELEGRAM_INBOX_DAYS = 7


def suggest_telegram_replies(
    contact: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Ответ от ИИ»: до трёх вариантов на последнее сообщение HR. Вариант
    только подставляется в поле ввода — отправляете вы."""
    from backend.outreach.reply_answerer import (
        build_preferences_summary,
        suggest_replies,
    )

    conv = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    ).get(contact)
    if conv is None:
        raise HTTPException(404, f"No conversation with @{contact}")
    if not ctx.llm_api_key:
        raise HTTPException(400, "Нет ключа ИИ — Настройки → Провайдер ИИ")
    messages = conv.get("messages") or []
    sample = " ".join(str(m.get("text") or "") for m in messages)
    resume_pdf = (
        resolve_resume(
            ctx.config, "telegram", _looks_russian(sample) if sample else True
        )
        or ctx.config["dataFolder"] / RESUME_PDF
    )
    job_link = next(
        (m.get("job_link") for m in messages if m.get("job_link")), ""
    )
    job = next(
        (
            e
            for e in ctx.applied_log.find_by_company("")
            if job_link and e.get("link") == job_link
        ),
        {},
    )
    try:
        suggestions = suggest_replies(
            resume_pdf,
            messages,
            " — ".join(filter(None, [job.get("title"), job.get("company")]))
            or job_link,
            build_preferences_summary(ctx.config),
            ctx.llm_api_key,
        )
    except Exception as e:
        raise HTTPException(502, f"ИИ не ответил: {e}")
    return {"suggestions": suggestions}
