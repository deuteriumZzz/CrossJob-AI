"""Настройки Telegram и слежения за каналами."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.background import TG_WEB, WAKE
from backend.api.services.resumes import telegram_resume_list
from backend.contacts.contact_book import ContactBook
from backend.core.config_editor import (
    ConfigWriteError,
    set_source_field,
    set_source_list_field,
    stage_config_updates,
    unset_source_field,
)
from backend.jobs.preferences import effective_list
from backend.outreach.telegram_watcher import TELEGRAM_FOLDER
from backend.platforms.common.apply_pacing import (
    MAX_TELEGRAM_MESSAGE_DELAY_SECONDS,
    MIN_TELEGRAM_MESSAGE_DELAY_SECONDS,
)
from backend.platforms.telegram.client import normalize_channel
from backend.platforms.telegram.gateway import gateway_state
from backend.platforms.telegram.pipeline import TELEGRAM_INTRO_TEMPLATE_DEFAULT
from backend.platforms.telegram.send_queue import pending_telegram_sends_count
from backend.resume.routing import resolve_resume

router = APIRouter()


class TelegramSettingsUpdate(BaseModel):
    # Каналы живут отдельно от общих positions/locations (см.
    # search_snapshot выше) — это не площадка поиска, а свой раздел в
    # UI, см. обсуждение "площадки это одно, а телеграм канал уже
    # другое". channels принимает как @username/username, так и полные
    # ссылки https://t.me/username — нормализуется в
    # telegram.client.normalize_channel при поиске.
    channels: Optional[list[str]] = None
    # каналы, которые читаются без подписки через t.me/s/… (telegram_web.channels)
    web_channels: Optional[list[str]] = None
    max_post_age_days: Optional[int] = None
    auto_message: Optional[bool] = None
    daily_message_limit: Optional[int] = None
    active_hours_start: Optional[int] = None
    active_hours_end: Optional[int] = None
    intro_message_template: Optional[str] = None
    smart_greeting: Optional[bool] = None
    llm_vacancy_filter: Optional[bool] = None
    message_delay_min_seconds: Optional[int] = None
    message_delay_max_seconds: Optional[int] = None


# «—» в интерфейсе приходит как null и снимает ограничение по часам.
_CLEARABLE = ("active_hours_start", "active_hours_end")


def _normalize_telegram_channels(channels: list[str]) -> list[str]:
    """Принимает username, @username и t.me-ссылки из интерфейса.

    Пустые строки и повторы не должны попадать в конфиг: иначе один и тот
    же канал обрабатывается несколько раз, а сохранённые варианты ссылок
    выглядят как разные значения в UI.
    """
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in channels:
        channel = normalize_channel(raw)
        if not channel:
            continue
        if not re.fullmatch(r"[A-Za-z0-9_]{5,32}", channel):
            raise HTTPException(
                422,
                "Канал должен быть публичным username Telegram "
                "(5–32 символа).",
            )
        key = channel.casefold()
        if key not in seen:
            normalized.append(channel)
            seen.add(key)
    return normalized


def telegram_settings_snapshot(ctx: AppContext) -> dict:
    tg = ctx.config.get("telegram") or {}
    return {
        "channels": tg.get("channels") or [],
        "web_channels": (ctx.config.get(TG_WEB) or {}).get("channels") or [],
        "max_post_age_days": tg.get("max_post_age_days", 7),
        "auto_message": tg.get("auto_message", False),
        "daily_message_limit": tg.get("daily_message_limit", 15),
        "active_hours_start": tg.get("active_hours_start"),
        "active_hours_end": tg.get("active_hours_end"),
        "intro_message_template": tg.get(
            "intro_message_template", TELEGRAM_INTRO_TEMPLATE_DEFAULT
        ),
        # По умолчанию включено — кнопка "👋" раньше была единственным
        # из трёх способов написать HR (она сама, "✍️ письмо",
        # автоотправка), который не использовал LLM вообще.
        "smart_greeting": tg.get("smart_greeting", True),
        # Один запрос после быстрого keyword/stop-word фильтра независимо
        # проверяет вакансию и соответствие целевой должности.
        "llm_vacancy_filter": bool(tg.get("llm_vacancy_filter", True)),
        "message_delay_min_seconds": tg.get(
            "message_delay_min_seconds", MIN_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "message_delay_max_seconds": tg.get(
            "message_delay_max_seconds", MAX_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "pending_sends": pending_telegram_sends_count(ctx.output_folder),
    }


@router.get("/api/settings/telegram")
def get_telegram_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return telegram_settings_snapshot(ctx)


@router.post("/api/settings/telegram")
def post_telegram_settings(
    body: TelegramSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    try:
        with stage_config_updates(ctx.config_file) as staged:
            if body.channels is not None:
                set_source_list_field(
                    staged,
                    "telegram",
                    "channels",
                    _normalize_telegram_channels(body.channels),
                )
            if body.web_channels is not None:
                web = _normalize_telegram_channels(body.web_channels)
                set_source_list_field(staged, TG_WEB, "channels", web)
                set_source_field(
                    staged, TG_WEB, "schedule_enabled", bool(web)
                )  # есть каналы — читаем раз в час
            for field in (
                "max_post_age_days",
                "auto_message",
                "smart_greeting",
                "llm_vacancy_filter",
                "daily_message_limit",
                "active_hours_start",
                "active_hours_end",
                "message_delay_min_seconds",
                "message_delay_max_seconds",
            ):
                value = getattr(body, field)
                if value is not None:
                    set_source_field(staged, "telegram", field, value)
                elif field in _CLEARABLE and field in body.model_fields_set:
                    unset_source_field(staged, "telegram", field)
            if body.intro_message_template is not None:
                set_source_field(
                    staged,
                    "telegram",
                    "intro_message_template",
                    body.intro_message_template,
                    quote=True,
                )
    except ConfigWriteError as exc:
        raise HTTPException(422, str(exc)) from exc
    ctx.reload_config()
    return telegram_settings_snapshot(ctx)


class TelegramWatchUpdate(BaseModel):
    greeting: Optional[str] = None
    enabled: Optional[bool] = None
    keywords: Optional[list[str]] = None
    stop_words: Optional[list[str]] = None
    forward_to: Optional[str] = None
    auto_message: Optional[bool] = None
    smart_greeting: Optional[bool] = None
    llm_vacancy_filter: Optional[bool] = None
    role_bonus: Optional[str] = None
    daily_message_limit: Optional[int] = None
    active_hours_start: Optional[int] = None
    active_hours_end: Optional[int] = None
    message_delay_min_seconds: Optional[int] = None
    message_delay_max_seconds: Optional[int] = None
    channel_backfill_days: Optional[int] = None
    # «Показывать текст перед отправкой» — автоотправка готовит черновик
    # вместо отправки; «Ночные вакансии — утром» — пересылка в начале дня.
    preview_before_send: Optional[bool] = None
    night_to_morning: Optional[bool] = None


def telegram_watch_snapshot(ctx: AppContext) -> dict:
    from backend.platforms.telegram.gateway import active_watcher
    from backend.platforms.telegram.post_filter import (
        CANDIDATE_SELF_POST_MARKERS,
        default_keywords,
    )

    telegram = ctx.config.get("telegram") or {}
    watcher = active_watcher()
    return {
        "enabled": bool(telegram.get("watch_enabled")),
        "keywords": telegram.get("watch_keywords") or [],
        "default_keywords": default_keywords(
            telegram.get("positions") or ctx.config.get("positions") or []
        ),
        "target_roles": effective_list(ctx.config, "telegram", "positions"),
        "role_bonus": telegram.get("role_bonus") or "",
        "stop_words": telegram.get("watch_stop_words") or [],
        "builtin_stop_words": list(CANDIDATE_SELF_POST_MARKERS),
        "forward_to": telegram.get("watch_forward_to") or "me",
        "running": watcher is not None,
        "last_post_at": gateway_state()["last_post_at"],
        "channels": len(telegram.get("channels") or []),
        "matched": watcher.matched_count if watcher else 0,
        # Сколько контактов HR парсер уже положил в «Базу компаний».
        "contacts_collected": sum(
            1
            for card in ContactBook(ctx.output_folder).all().values()
            for c in card.get("contacts") or []
            if (c.get("source") or "").startswith("пост в @")
        ),
        "daemon_running": ctx.scheduler_thread is not None
        and ctx.scheduler_thread.is_alive(),
        "greeting": telegram.get("intro_message_template") or "",
        "smart_greeting": bool(telegram.get("smart_greeting", True)),
        "llm_vacancy_filter": bool(telegram.get("llm_vacancy_filter", True)),
        "resumes": telegram_resume_list(ctx),
        "resume_route_ru": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "telegram", True)
        ),
        "resume_route_en": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "telegram", False)
        ),
        "channel_backfill_days": telegram.get("channel_backfill_days", 14),
        "auto_message": bool(telegram.get("auto_message")),
        "daily_message_limit": telegram.get("daily_message_limit", 15),
        "active_hours_start": telegram.get("active_hours_start"),
        "active_hours_end": telegram.get("active_hours_end"),
        "message_delay_min_seconds": telegram.get(
            "message_delay_min_seconds", MIN_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "message_delay_max_seconds": telegram.get(
            "message_delay_max_seconds", MAX_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "pending_sends": pending_telegram_sends_count(ctx.output_folder),
        "preview_before_send": bool(telegram.get("preview_before_send")),
        "night_to_morning": bool(telegram.get("night_to_morning")),
    }


@router.post("/api/telegram/resumes")
async def post_telegram_resume(
    file: UploadFile = File(...), ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Резюме для кнопки «👋 + 📎» — сохраняется в data_folder/telegram/
    под своим именем (оно же подпись на кнопке)."""
    content = await file.read()
    if not content.startswith(b"%PDF-"):
        raise HTTPException(400, "Файл не похож на PDF.")
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(
            400, "Файл больше 20 МБ — Telegram такой не примет."
        )
    stem = (
        re.sub(r"[^\w\-]+", "_", Path(file.filename or "resume").stem).strip(
            "_"
        )
        or "resume"
    )
    folder = ctx.config["dataFolder"] / TELEGRAM_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{stem[:60]}.pdf").write_bytes(content)
    return {"resumes": telegram_resume_list(ctx)}


@router.delete("/api/telegram/resumes/{name}")
def delete_telegram_resume(
    name: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    folder = ctx.config["dataFolder"] / TELEGRAM_FOLDER
    target = (folder / name).resolve()
    if target.parent != folder.resolve() or target.suffix != ".pdf":
        raise HTTPException(400, "Неверное имя файла")
    target.unlink(missing_ok=True)
    return {"resumes": telegram_resume_list(ctx)}


@router.get("/api/settings/telegram-watch")
def get_telegram_watch(ctx: AppContext = Depends(get_ctx)) -> dict:
    return telegram_watch_snapshot(ctx)


@router.post("/api/settings/telegram-watch")
def post_telegram_watch(
    body: TelegramWatchUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Telegram-парсер. Слова применяются на ходу; включение и выключение —
    сразу."""
    prefs = ctx.config_file
    if body.enabled is not None:
        set_source_field(prefs, "telegram", "watch_enabled", body.enabled)
    if body.keywords is not None:
        set_source_list_field(
            prefs,
            "telegram",
            "watch_keywords",
            [k.strip() for k in body.keywords if k.strip()],
        )
    if body.stop_words is not None:
        set_source_list_field(
            prefs,
            "telegram",
            "watch_stop_words",
            [k.strip() for k in body.stop_words if k.strip()],
        )
    if body.forward_to is not None:
        set_source_field(
            prefs,
            "telegram",
            "watch_forward_to",
            body.forward_to.strip().lstrip("@") or "me",
            quote=True,
        )
    if body.greeting is not None and body.greeting.strip():
        set_source_field(
            prefs,
            "telegram",
            "intro_message_template",
            body.greeting.strip(),
            quote=True,
        )
    if body.auto_message is not None:
        set_source_field(prefs, "telegram", "auto_message", body.auto_message)
    if body.smart_greeting is not None:
        set_source_field(
            prefs, "telegram", "smart_greeting", body.smart_greeting
        )
    if body.llm_vacancy_filter is not None:
        set_source_field(
            prefs, "telegram", "llm_vacancy_filter", body.llm_vacancy_filter
        )
    if body.role_bonus is not None:
        set_source_field(
            prefs,
            "telegram",
            "role_bonus",
            body.role_bonus.strip()[:500],
            quote=True,
        )
    for flag in ("preview_before_send", "night_to_morning"):
        if getattr(body, flag) is not None:
            set_source_field(prefs, "telegram", flag, getattr(body, flag))
    for field in (
        "daily_message_limit",
        "active_hours_start",
        "active_hours_end",
        "message_delay_min_seconds",
        "message_delay_max_seconds",
        "channel_backfill_days",
    ):
        value = getattr(body, field)
        if value is not None:
            set_source_field(prefs, "telegram", field, value)
        elif field in _CLEARABLE and field in body.model_fields_set:
            unset_source_field(prefs, "telegram", field)
    ctx.reload_config()
    if body.llm_vacancy_filter is not None:
        from backend.platforms.telegram.gateway import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.update_llm_vacancy_filter(body.llm_vacancy_filter)
    if body.role_bonus is not None:
        from backend.platforms.telegram.gateway import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.update_role_filter(
                role_bonus=body.role_bonus.strip()[:500]
            )
    if body.enabled:
        WAKE.set()  # тикер запустит парсер
    elif body.enabled is not None:
        from backend.platforms.telegram.gateway import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.stop()
    return telegram_watch_snapshot(ctx)
