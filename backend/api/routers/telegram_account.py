"""Вход в Telegram."""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.background import WAKE
from backend.api.services.telegram_account import (
    telegram_logged_in,
    telegram_secrets,
    telegram_session_path,
)
from backend.core.config_editor import set_source_field
from backend.core.logging import logger
from backend.platforms.telegram.client import (
    TelegramLoginSession,
    TelegramStatusClient,
)

router = APIRouter()


@router.get("/api/telegram/status")
def get_telegram_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Подключён ли Telegram — по сохранённому сеансу, без соединения:
    открытое приложение само никуда не ходит. Сеанс, закрытый из самого
    Telegram, обнаружится при первом обращении."""
    configured = telegram_secrets(ctx) is not None
    return {
        "configured": configured,
        "connected": configured and telegram_logged_in(ctx),
    }


@router.post("/api/telegram/logout")
def post_telegram_logout(ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Отключить» Telegram-аккаунт (Настройки → Подключения): парсер
    останавливается, сеанс закрывается в Telegram. Ключи api_id/api_hash,
    переписка и База остаются — подключить снова можно по номеру и коду.
    Не вышло закрыть сеанс на сервере (нет сети) — файл сессии убирается
    в сторону, а не удаляется: сеанс можно завершить в самом Telegram."""
    from backend.platforms.telegram.gateway import active_watcher

    watcher = active_watcher()
    if watcher is not None:
        watcher.stop()
        watcher.join(timeout=10)
    creds = telegram_secrets(ctx)
    session = telegram_session_path(ctx)
    session_file = session.with_name(session.name + ".session")
    logged_out = False
    if creds is not None and session_file.exists():
        try:
            with TelegramStatusClient(int(creds[0]), creds[1], session) as c:
                logged_out = c.is_authorized() and c.log_out()
        except Exception as e:
            logger.warning(f"Telegram: выход из аккаунта не удался: {e}")
    if session_file.exists():
        session_file.replace(
            session_file.with_name(session_file.name + ".disconnected")
        )
    return {"connected": False, "logged_out": logged_out}


class TelegramLoginPhone(BaseModel):
    phone: str


class TelegramLoginCode(BaseModel):
    code: str


class TelegramLoginPassword(BaseModel):
    password: str


class TelegramKeys(BaseModel):
    api_id: str
    api_hash: str


@router.post("/api/telegram/keys")
def post_telegram_keys(
    body: TelegramKeys, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """api_id/api_hash с my.telegram.org — из дашборда, без правки
    secrets.yaml руками. Нужны один раз, дальше — вход по коду."""
    api_id, api_hash = body.api_id.strip(), body.api_hash.strip()
    if not api_id.isdigit() or not re.fullmatch(r"[0-9a-f]{32}", api_hash):
        raise HTTPException(
            400,
            "api_id — это число, api_hash — 32 символа (буквы a–f и цифры). "
            "Скопируйте их с my.telegram.org → API development tools.",
        )
    set_source_field(ctx.secrets_file, "telegram", "api_id", int(api_id))
    set_source_field(
        ctx.secrets_file, "telegram", "api_hash", api_hash, quote=True
    )
    return {"ok": True}


@router.post("/api/telegram/login/start")
def post_telegram_login_start(
    body: TelegramLoginPhone, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 1 веб-визарда входа (вместо консольного): подключается,
    просит Telegram выслать код на указанный номер. Держит живой
    TelegramLoginSession в ctx между запросами — code/password должны
    прийти на ТОТ ЖЕ клиент, Telethon хранит phone_code_hash на нём."""
    creds = telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400,
            "Сначала подключите Telegram-аккаунт: Настройки → Подключения "
            "→ «Telegram-аккаунт».",
        )
    if ctx.telegram_login_session is not None:
        ctx.telegram_login_session.close()
        ctx.telegram_login_session = None
    session = TelegramLoginSession(
        int(creds[0]), creds[1], telegram_session_path(ctx)
    )
    try:
        session.send_code(body.phone.strip())
    except Exception as e:
        session.close()
        raise HTTPException(400, f"Не удалось отправить код: {e}")
    ctx.telegram_login_session = session
    return {"sent": True}


@router.post("/api/telegram/login/code")
def post_telegram_login_code(
    body: TelegramLoginCode, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 2: код, присланный Telegram. True — сразу вошли; иначе
    needs_password (включена 2FA) — фронт показывает третье поле."""
    session = ctx.telegram_login_session
    if session is None:
        raise HTTPException(400, "Сначала запросите код (шаг 1).")
    try:
        signed_in = session.submit_code(body.code.strip())
    except Exception as e:
        raise HTTPException(400, f"Неверный код: {e}")
    if signed_in:
        session.close()
        ctx.telegram_login_session = None
        WAKE.set()  # парсер начнёт сбор
        return {"connected": True, "needs_password": False}
    return {"connected": False, "needs_password": True}


@router.post("/api/telegram/login/password")
def post_telegram_login_password(
    body: TelegramLoginPassword, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 3 (только если включена 2FA)."""
    session = ctx.telegram_login_session
    if session is None:
        raise HTTPException(400, "Сначала пройдите шаги 1 и 2.")
    try:
        session.submit_password(body.password)
    except Exception as e:
        raise HTTPException(400, f"Неверный пароль: {e}")
    session.close()
    ctx.telegram_login_session = None
    WAKE.set()  # парсер начнёт сбор
    return {"connected": True}


@router.post("/api/telegram/login/cancel")
def post_telegram_login_cancel(ctx: AppContext = Depends(get_ctx)) -> dict:
    if ctx.telegram_login_session is not None:
        ctx.telegram_login_session.close()
        ctx.telegram_login_session = None
    return {"cancelled": True}
