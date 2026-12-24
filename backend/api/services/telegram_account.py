"""Состояние входа в Telegram."""

from __future__ import annotations

from pathlib import Path

from backend.api.context import AppContext
from backend.core.config_validator import ConfigValidator


def telegram_session_path(ctx: AppContext) -> Path:
    return ctx.output_folder / ".telegram_session"


def telegram_logged_in(ctx: AppContext) -> bool:
    """Вход в Telegram есть: Telethon дописывает к имени сессии «.session»."""
    session = telegram_session_path(ctx)
    return session.with_name(session.name + ".session").exists()


def telegram_secrets(ctx: AppContext) -> tuple[str, str] | None:
    tg_secrets = (
        ConfigValidator.load_yaml(ctx.secrets_file).get("telegram") or {}
    )
    api_id, api_hash = tg_secrets.get("api_id"), tg_secrets.get("api_hash")
    return (api_id, api_hash) if api_id and api_hash else None
