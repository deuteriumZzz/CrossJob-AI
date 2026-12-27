"""Общий вид переписки hh.ru и Telegram."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Optional

from fastapi import HTTPException

from backend.api.context import AppContext, user_data_folder
from backend.api.services.applications import hub_public_entry
from backend.api.services.telegram_account import (
    telegram_logged_in,
    telegram_secrets,
    telegram_session_path,
)
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.file_lock import state_file_lock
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


# ── удалённые из приложения чаты ──────────────────────────────────────
# Площадки отдают чаты заново при каждом запросе, поэтому удаление
# храним локально: ключ «площадка:id» → время последнего сообщения на
# момент удаления. Чат скрыт, пока новых сообщений (время новее) нет —
# если работодатель напишет снова, чат вернётся в список.
_HIDDEN_CHATS = "hidden_chats.json"


def _hidden_path(ctx: AppContext):
    return ctx.output_folder / _HIDDEN_CHATS


def _read_hidden(ctx: AppContext) -> dict:
    try:
        data = json.loads(_hidden_path(ctx).read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _timestamp(value: object) -> float:
    try:
        return datetime.fromisoformat(
            str(value or "").replace("Z", "+00:00")
        ).timestamp()
    except ValueError:
        return 0.0


def hide_chat(
    ctx: AppContext, platform: str, chat_id: str, time: str = ""
) -> None:
    """Убрать чат из приложения; time — его последнее сообщение."""
    path = _hidden_path(ctx)
    key = f"{platform}:{chat_id}"
    with state_file_lock(path):
        data = _read_hidden(ctx)
        data[key] = time or datetime.now().astimezone().isoformat(
            timespec="seconds"
        )
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8"
        )
    if platform == "telegram":
        # локальную историю тоже чистим; из Telegram сам диалог не удаляем
        TelegramConversations(
            ctx.output_folder / "telegram_conversations.json"
        ).delete(chat_id)


def visible_chats(ctx: AppContext, items: list[dict]) -> list[dict]:
    """Убирает удалённые чаты, но возвращает их при новом сообщении."""
    hidden = _read_hidden(ctx)
    if not hidden:
        return items
    out: list[dict] = []
    for item in items:
        key = f"{item.get('platform', '')}:{item.get('id', '')}"
        stamp = hidden.get(key)
        if stamp is None or _timestamp(item.get("time")) > _timestamp(stamp):
            out.append(item)
    return out
