"""Общий вид переписки hh.ru и Telegram."""

from __future__ import annotations

from typing import Optional

from fastapi import HTTPException

from backend.api.context import AppContext, user_data_folder
from backend.api.services.applications import hub_public_entry
from backend.api.services.telegram_account import (
    telegram_logged_in,
    telegram_secrets,
    telegram_session_path,
)
from backend.core.logging import logger
from backend.platforms.common import auth as platform_auth
from backend.platforms.telegram.client import TelegramSourceClient

# ── M3.1: одна переписка на все площадки ─────────────────────────────
# Один формат диалога и у каждой площадки адаптер: список, сообщения,
# отправить, черновик ИИ. Новая площадка с чатом = ещё один адаптер, экран
# и эндпоинты не меняются. Площадки без чата в списке просто не появляются.

_HH_CHAT_STATE = {
    "INVITATION": ("invited", "приглашение"),
    "INTERVIEW": ("invited", "собеседование"),
    "DISCARD": ("rejected", "отказ"),
    "HIRED": ("hired", "приняли"),
    "RESPONSE": ("", "отклик"),
}


def chat_application(
    ctx: AppContext, source: str, external_id: str = "", link: str = ""
) -> Optional[dict]:
    """Отклик из журнала, к которому относится чат: его письмо идёт первым
    сообщением, а этап и оценка правятся прямо в чате (L3)."""
    if not (external_id or link):
        return None
    for entry in reversed(ctx.applied_log.find_by_company("")):
        if entry.get("source") != source:
            continue
        if (external_id and str(entry.get("external_id")) == external_id) or (
            link and entry.get("link") == link
        ):
            return hub_public_entry(entry)
    return None


def hh_dialog(item: dict) -> dict:
    state, label = _HH_CHAT_STATE.get(item.get("state") or "", ("", ""))
    return {
        "platform": "headhunter",
        "id": str(item.get("id")),
        "title": item.get("title") or "Чат",
        "company": item.get("company") or "",
        "logo": item.get("logo") or "",
        "salary": item.get("salary") or "",
        "link": (
            f"https://hh.ru/vacancy/{item['vacancy']}"
            if item.get("vacancy")
            else ""
        ),
        "external_id": item.get("vacancy") or "",
        "state": state,
        "state_label": label,
        "unread": int(item.get("unread") or 0),
        "last": item.get("last") or "",
        "time": item.get("time") or "",
        "mine": bool(item.get("mine")),
        "raw": item,  # для «Напомнить» и задач из чата hh
    }


def tg_dialog(row: dict) -> dict:
    last = row.get("last_message") or {}
    if not isinstance(last, dict):
        last = {"text": str(last)}
    contact = str(row.get("contact") or "")
    return {
        "platform": "telegram",
        "id": contact,
        "title": "@" + contact,
        "company": "Telegram",
        "logo": f"/api/chats/telegram/{contact}/avatar",
        "salary": "",
        "link": f"https://t.me/{contact}",
        "external_id": "",
        "state": "",
        "state_label": "",
        "unread": 1 if row.get("unread") else 0,
        "last": str(last.get("text") or ""),
        "time": row.get("last_activity_at") or last.get("at") or "",
        "mine": last.get("direction") == "out",
    }


# Площадки, чью переписку читаем. Остальные — в списке, но с пометкой
# «чтение переписки ещё не подключено» (M3.3) или «площадка не подключена».
_CHAT_ADAPTERS = ("headhunter", "telegram")


def chat_platforms(ctx: AppContext) -> list[dict]:
    """Все площадки для Переписки: подключена ли и читаем ли её чаты."""
    rows = [
        {
            "id": "headhunter",
            "label": "hh.ru",
            "connected": (user_data_folder() / "hh" / "resumes.json").exists(),
        },
        {
            "id": "telegram",
            "label": "Telegram",
            "connected": telegram_logged_in(ctx),
        },
    ]
    rows += [
        {
            "id": row["id"],
            "label": row["label"],
            "connected": bool(row.get("connected")),
        }
        for row in platform_auth.status(ctx.output_folder).get("platforms", [])
    ]
    return [{**row, "chats": row["id"] in _CHAT_ADAPTERS} for row in rows]


def telegram_history(ctx: AppContext, contact: str) -> list[dict]:
    creds = telegram_secrets(ctx)
    if creds is None or not telegram_logged_in(ctx):
        return []
    try:
        with TelegramSourceClient(
            int(creds[0]),
            creds[1],
            telegram_session_path(ctx),
            interactive=False,
        ) as tg:
            return tg.dialog_history(contact, limit=80)
    except Exception as exc:  # noqa: BLE001 — журнал остаётся запасным
        logger.warning(f"История Telegram @{contact}: {exc}")
        return []


def chat_platform(platform: str) -> str:
    if platform not in _CHAT_ADAPTERS:
        raise HTTPException(404, "У этой площадки пока нет переписки")
    return platform
