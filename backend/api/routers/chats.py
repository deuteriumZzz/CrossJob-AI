"""Чаты."""

from __future__ import annotations

import re
import time

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.routers.headhunter import HHChatRequest
from backend.api.services.chats import (
    chat_application,
    chat_platform,
    chat_platforms,
    hh_dialog,
    hide_chat,
    telegram_history,
    tg_dialog,
    visible_chats,
)
from backend.api.services.headhunter import human_error, query_hh
from backend.api.services.telegram_account import (
    telegram_logged_in,
    telegram_secrets,
    telegram_session_path,
)
from backend.api.services.telegram_dialogs import (
    TelegramMessageSend,
    get_telegram_conversation,
    get_telegram_conversations,
    send_telegram_message,
    suggest_telegram_replies,
)
from backend.core import agent_journal
from backend.core.logging import logger
from backend.platforms.telegram.client import TelegramSourceClient

router = APIRouter()


@router.get("/api/chats")
def get_chats(cursor: str = "", ctx: AppContext = Depends(get_ctx)) -> dict:
    """Все диалоги площадок в одном формате. cursor — следующая страница hh
    (Telegram приходит целиком с первой страницей). Ошибка одной площадки
    не прячет остальные — она уходит в errors."""
    items: list[dict] = []
    errors: dict[str, str] = {}
    nxt = ""
    tg = None
    if not cursor:  # Telegram — параллельно с hh, а не после него
        from concurrent.futures import ThreadPoolExecutor

        pool = ThreadPoolExecutor(1)
        tg = pool.submit(get_telegram_conversations, ctx)
        pool.shutdown(wait=False)
    if (user_data_folder() / "hh" / "resumes.json").exists():
        try:
            page = query_hh(
                "chat",
                HHChatRequest(action="list", cursor=cursor).model_dump_json(),
            )
            items += [hh_dialog(i) for i in page.get("items") or []]
            nxt = page.get("next") or ""
            from backend.outreach import (
                forms_agent,  # формы из чатов — на доску «Анкеты»
            )

            forms_agent.collect_chat_forms(
                page.get("items") or [],
                forms_agent.FormStore(ctx.config["outputFileDirectory"]),
            )
        except HTTPException as e:
            errors["headhunter"] = str(e.detail)
    if tg is not None:
        try:
            items += [tg_dialog(r) for r in tg.result()]
        except (
            Exception
        ) as e:  # noqa: BLE001 — Telegram не подключён или не отвечает
            errors["telegram"] = human_error(
                "Telegram", getattr(e, "detail", e)
            )
        return {
            "items": visible_chats(ctx, items),
            "next": nxt,
            "errors": errors,
            "platforms": chat_platforms(ctx),
        }
    return {
        "items": visible_chats(ctx, items),
        "next": nxt,
        "errors": errors,
    }


_TG_AVATAR_DAYS = 7


@router.get("/api/chats/telegram/{contact}/avatar")
def get_telegram_avatar(
    contact: str, ctx: AppContext = Depends(get_ctx)
) -> Response:
    """Аватарка контакта Telegram, кэш на неделю; нет фото — 404, и
    интерфейс показывает букву."""
    if not re.fullmatch(r"[A-Za-z]\w{3,31}", contact):
        raise HTTPException(400, "Неверное имя")
    folder = ctx.output_folder / ".tg_avatars"
    path, none = (
        folder / f"{contact.lower()}.jpg",
        folder / f"{contact.lower()}.none",
    )
    fresh = (
        lambda p: p.exists()
        and time.time() - p.stat().st_mtime < _TG_AVATAR_DAYS * 86400
    )  # noqa: E731
    if not fresh(path) and not fresh(none):
        creds = telegram_secrets(ctx)
        if creds is None or not telegram_logged_in(ctx):
            raise HTTPException(404, "Telegram не подключён")
        folder.mkdir(exist_ok=True)
        try:
            with TelegramSourceClient(
                int(creds[0]),
                creds[1],
                telegram_session_path(ctx),
                interactive=False,
            ) as tg:
                got = tg.profile_photo(contact, path)
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"Аватарка Telegram @{contact}: {exc}")
            raise HTTPException(404, "Нет фото")
        if not got:
            none.touch()
    if not path.exists() or fresh(none):
        raise HTTPException(404, "Нет фото")
    return FileResponse(
        path,
        media_type="image/jpeg",
        headers={"Cache-Control": "max-age=86400"},
    )


@router.get("/api/chats/{platform}/{chat_id}")
def get_chat(
    platform: str,
    chat_id: str,
    external_id: str = "",
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Сообщения диалога: {messages: [{mine, text, time, who}], options,
    writable, application} — application — отклик из журнала, если нашёлся."""
    if chat_platform(platform) == "headhunter":
        d = query_hh(
            "chat",
            HHChatRequest(
                action="open", chat_id=int(chat_id)
            ).model_dump_json(),
        )
        return {
            **d,
            "application": chat_application(
                ctx, "headhunter", external_id=external_id
            ),
        }
    conv = get_telegram_conversation(chat_id, ctx)
    local = conv.get("messages") or []
    link = next((m.get("job_link") for m in local if m.get("job_link")), "")
    # Список диалогов приходит из самого Telegram, а журнал знает только
    # отправленное ботом — сообщения тоже берём из Telegram (чтение не
    # отмечает их прочитанными), журнал — если Telegram недоступен.
    messages = telegram_history(ctx, chat_id) or local
    return {
        "messages": [
            {
                "mine": m.get("direction") == "out",
                "text": m.get("text") or "",
                "time": m.get("at") or "",
                "who": "@" + chat_id,
            }
            for m in messages
            if m.get("text")
        ],
        "options": [],
        "writable": telegram_secrets(ctx) is not None,
        "application": chat_application(ctx, "telegram", link=link),
    }


class ChatSend(BaseModel):
    text: str


@router.post("/api/chats/{platform}/{chat_id}/send")
def post_chat_send(
    platform: str,
    chat_id: str,
    body: ChatSend,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    if not body.text.strip():
        raise HTTPException(400, "Пустое сообщение")
    if chat_platform(platform) == "headhunter":
        query_hh(
            "chat",
            HHChatRequest(
                action="send", chat_id=int(chat_id), text=body.text
            ).model_dump_json(),
        )
    else:
        send_telegram_message(
            chat_id, TelegramMessageSend(text=body.text), ctx
        )
    return {"ok": True}


@router.post("/api/chats/{platform}/{chat_id}/draft")
def post_chat_draft(
    platform: str, chat_id: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Черновик ответа агента: только текст, отправляете вы."""
    if chat_platform(platform) == "headhunter":
        text = query_hh(
            "chat",
            HHChatRequest(
                action="draft", chat_id=int(chat_id)
            ).model_dump_json(),
        )
        drafts = [text] if text else []
    else:
        out = suggest_telegram_replies(chat_id, ctx)
        drafts = [
            s.get("text")
            for s in out.get("suggestions") or []
            if s.get("text")
        ]
    if drafts:
        where = "Telegram" if platform == "telegram" else "hh"
        agent_journal.note(
            ctx.output_folder,
            "draft",
            f"Написал ответ · {where}",
            "черновик в поле — отправляете вы",
            chat=f"{platform}:{chat_id}",
        )
    return {"drafts": drafts}


@router.post("/api/chats/{platform}/{chat_id}/leave")
def post_chat_leave(platform: str, chat_id: str) -> dict:
    if chat_platform(platform) != "headhunter":
        raise HTTPException(400, "Выйти из чата можно только на hh")
    query_hh(
        "chat",
        HHChatRequest(action="leave", chat_id=int(chat_id)).model_dump_json(),
    )
    return {"ok": True}


@router.delete("/api/chats/{platform}/{chat_id}")
def delete_chat(
    platform: str,
    chat_id: str,
    time: str = "",
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Удалить чат из приложения (на hh сам диалог не покидаем — только
    скрываем у себя; новый ответ работодателя вернёт его в список)."""
    chat_platform(platform)
    hide_chat(ctx, platform, chat_id, time)
    return {"ok": True}
