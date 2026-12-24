"""Сводка для экрана настроек."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from backend.ai import provider_chain
from backend.api.context import AppContext, get_ctx
from backend.api.routers.mail import get_outreach_settings
from backend.api.routers.search_settings import search_snapshot
from backend.api.routers.telegram_settings import (
    telegram_settings_snapshot,
    telegram_watch_snapshot,
)
from backend.api.schemas.headhunter import HHSchedule, HHSearchRequest
from backend.api.services.ai import llm_snapshot
from backend.api.services.errors import classify_error
from backend.api.services.headhunter import (
    hh_profession_months,
    hh_resumes_public,
    hh_schedule_public,
)
from backend.api.services.limits import limits_snapshot
from backend.api.services.telegram_account import (
    telegram_logged_in,
    telegram_secrets,
)
from backend.core.config_editor import set_source_field
from backend.jobs.filters import hh_general, support_matrix
from backend.jobs.limits import effective_daily_limit
from backend.platforms.common import auth as platform_auth
from backend.platforms.common.settings import platform_settings
from backend.platforms.headhunter import candidate_profile, letters
from backend.platforms.headhunter import schedule as hh_schedule
from backend.scheduling.scheduler import (
    CONTINUOUS_CYCLE_SOURCES,
    DEFAULT_INTERVAL_HOURS,
)
from backend.scheduling.state import load_state

router = APIRouter()


# ── Settings Hub: агрегированный снимок настроек и 24/7-цикл ──
# Новый интерфейс настроек (frontend/js/settings) работает только с
# реальными значениями из work_preferences.yaml / hh/schedule.json / API.
# Здесь один снимок, который фронтенд читает при открытии и после сохранения.

_HUB_SOURCE_LIMIT_FIELDS = ("daily_application_limit", "job_max_applications")
_HUB_PLATFORM_SOURCES = (
    "headhunter",
    "geekjob",
    "getmatch",
    "linkedin",
    "habr_career",
    "avito",
)


def _settings_hub_snapshot(ctx: AppContext) -> dict:

    data_folder = Path(ctx.config["dataFolder"])
    hh_connected, resumes = hh_resumes_public(ctx)
    hh_folder = data_folder / "hh"
    schedule = hh_schedule_public(ctx)
    hh_sched_raw = hh_schedule.load(hh_folder)
    today_sent = ctx.applied_log.count_in_period("day", source="headhunter")
    per_day = max(1, min(200, int(schedule.get("per_day") or 30)))
    sources: dict[str, dict] = {}
    labels = {
        "headhunter": "hh.ru",
        "geekjob": "GeekJob",
        "getmatch": "GetMatch",
        "linkedin": "LinkedIn",
        "habr_career": "Хабр Карьера",
        "avito": "Авито",
        "telegram": "Telegram",
    }
    for name in _HUB_PLATFORM_SOURCES:
        own = ctx.config.get(name) or {}
        entry: dict[str, Any] = {
            "id": name,
            "label": labels[name],
            "schedule_enabled": bool(own.get("schedule_enabled")),
            "auto_apply": bool(own.get("auto_apply")),
            "auto_reply": bool(own.get("auto_reply")),
            "interval_hours": own.get(
                "interval_hours", DEFAULT_INTERVAL_HOURS
            ),
            "effective_daily_limit": effective_daily_limit(ctx.config, name),
            "daily_limit_override": "daily_application_limit" in own,
            "applied_today": ctx.applied_log.applied_today_count(name),
        }
        for field in _HUB_SOURCE_LIMIT_FIELDS:
            if field in own:
                entry[field] = own[field]
        sources[name] = entry

    # Последние состояния площадок (когда ходили, следующий запуск) — для
    # статусных точек в доке и карточки 24/7-цикла.
    state = load_state(ctx.output_folder)
    for name, entry in sources.items():
        run = state.get(name) or {}
        entry["last_run"] = run.get("last_run")
        entry["next_run"] = run.get("next_run")
        entry["status"] = run.get("status", "never_run")
        entry["last_error"] = (
            classify_error(run.get("last_error"))
            if run.get("last_error")
            else None
        )

    limits = limits_snapshot(ctx)
    telegram = telegram_settings_snapshot(ctx)
    telegram.pop("pending_sends", None)
    watch = telegram_watch_snapshot(ctx)
    watch_public = {
        k: watch.get(k)
        for k in (
            "enabled",
            "keywords",
            "default_keywords",
            "target_roles",
            "role_bonus",
            "stop_words",
            "builtin_stop_words",
            "forward_to",
            "running",
            "last_post_at",
            "channels",
            "matched",
            "contacts_collected",
            "daemon_running",
            "greeting",
            "smart_greeting",
            "llm_vacancy_filter",
            "auto_message",
            "daily_message_limit",
            "active_hours_start",
            "active_hours_end",
            "message_delay_min_seconds",
            "message_delay_max_seconds",
            "channel_backfill_days",
            "preview_before_send",
            "night_to_morning",
        )
    }
    # Реальные счётчики вакансий по каналам из истории Telegram-парсера.
    try:
        channel_counts: dict[str, int] = {}
        # только канал поста: без разбора контактов (регулярки по всем постам — ~0,5 с)
        from backend.platforms.telegram.watch_posts import WATCH_POSTS_FILE

        raw = json.loads(
            (ctx.output_folder / WATCH_POSTS_FILE).read_text(encoding="utf-8")
        )
        for post in raw.values() if isinstance(raw, dict) else []:
            if not isinstance(post, dict):
                continue
            ch = str(post.get("channel") or "").strip()
            if ch:
                channel_counts[ch] = channel_counts.get(ch, 0) + 1
    except Exception:  # noqa: BLE001 — счётчики не должны ломать настройки
        channel_counts = {}
    outreach = get_outreach_settings(ctx)
    return {
        "app": {
            "connected": True,
            "theme": "dark",
        },
        "llm": llm_snapshot(ctx),
        "limits": limits,
        "search": search_snapshot(ctx),
        "platform": platform_settings(ctx.config),
        "filter_support": support_matrix(),
        "sources": sources,
        "sources_order": list(_HUB_PLATFORM_SOURCES),
        "continuous_cycle_sources": sorted(CONTINUOUS_CYCLE_SOURCES),
        "hh": {
            "connected": hh_connected,
            "resumes": resumes,
            "schedule": schedule,
            "today": {
                "limit": per_day,
                "sent": today_sent,
                "left": max(0, per_day - today_sent),
            },
            "has_schedule": bool(hh_sched_raw),
            # L17: анкета о себе — ответы ИИ на тесты и вопросы работодателей
            "profile": {
                "fields": candidate_profile.PROFILE,
                "values": candidate_profile.load_profile(hh_folder),
            },
            # очередь категорий опыта (M1.7): что движок ищет первым
            "experience": {
                "profession": candidate_profile.load_profile(hh_folder).get(
                    "years", ""
                ),
                "queue": hh_general(ctx.config, hh_profession_months())[
                    "experiences"
                ],
            },
            "areas": [],
            "letter_styles": {
                key: {
                    "label": letters.LETTER_STYLE_LABELS[key],
                    "hint": letters.LETTER_STYLE_HINTS[key],
                }
                for key in letters.LETTER_STYLES
            },
        },
        "telegram": {
            **telegram,
            "channel_counts": channel_counts,
            "status": {
                "configured": telegram_secrets(ctx) is not None,
                "connected": telegram_logged_in(ctx),
            },
        },
        "telegram_watch": watch_public,
        "outreach": {
            "letter_instructions": outreach.get("letter_instructions", ""),
        },
        "auth": {
            row["id"]: row.get("connected", False)
            for row in platform_auth.status(ctx.output_folder).get(
                "platforms", []
            )
        },
        "daemon_running": ctx.scheduler_thread is not None
        and ctx.scheduler_thread.is_alive(),
    }


@router.get("/api/settings/hub")
def get_settings_hub(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _settings_hub_snapshot(ctx)


class HubHHUpdate(BaseModel):
    notify: Optional[bool] = None
    apply: Optional[bool] = None
    bump: Optional[bool] = None
    reply: Optional[bool] = None
    per_day: Optional[int] = Field(None, ge=1, le=200)
    days: Optional[list[int]] = Field(None, max_length=7)
    hours: Optional[list[int]] = Field(None, min_length=1, max_length=24)
    params: Optional[dict[str, Any]] = None
    chat_farewell: Optional[str] = Field(None, max_length=300)
    chat_bump: Optional[str] = Field(None, max_length=1000)
    remind: Optional[bool] = None

    @field_validator("days", "hours")
    @classmethod
    def _range(cls, v: Optional[list[int]], info) -> Optional[list[int]]:
        if v is None:
            return v
        top = 7 if info.field_name == "days" else 24
        if any(not 0 <= x < top for x in v):
            raise ValueError("вне диапазона")
        return sorted(set(v))


@router.post("/api/settings/hh")
def post_settings_hh(
    body: HubHHUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Частичное обновление расписания hh без затирания остальных params."""
    folder = Path(ctx.config["dataFolder"]) / "hh"
    current = hh_schedule.load(folder)
    public = hh_schedule_public(ctx)
    merged = {**current}
    for field in (
        "notify",
        "apply",
        "bump",
        "reply",
        "remind",
        "per_day",
        "days",
        "hours",
        "chat_farewell",
        "chat_bump",
    ):
        value = getattr(body, field)
        if value is not None:
            merged[field] = value
    if body.params is not None:
        merged["params"] = {**(current.get("params") or {}), **body.params}
    if merged.get("reply") and not provider_chain.load(folder):
        raise HTTPException(400, "Для автоответа подключите нейросеть")
    validated = HHSchedule(
        notify=bool(merged.get("notify")),
        apply=bool(merged.get("apply")),
        bump=bool(merged.get("bump")),
        reply=bool(merged.get("reply")),
        remind=bool(merged.get("remind")),
        per_day=int(merged.get("per_day") or 30),
        days=hh_schedule.days(merged),
        hours=list(merged.get("hours") or hh_schedule.SLOTS),
        params=HHSearchRequest(
            **{**(public.get("params") or {}), **(merged.get("params") or {})}
        ),
        chat_farewell=str(merged.get("chat_farewell") or ""),
        chat_bump=str(merged.get("chat_bump") or ""),
    )
    data = {**current, **validated.model_dump()}
    hh_schedule.save(folder, data)
    if provider_chain.load(folder):
        letters.set_chat_texts(
            folder, validated.chat_farewell, validated.chat_bump
        )
    # Стиль и промт письма — общие с остальными площадками: если
    # поменяли в hh-вкладке, подтягиваем limits, чтобы письма везде
    # были в одной манере (как в /api/hh/schedule).
    limits = ctx.config.get("limits") or {}
    style = (body.params or {}).get("letter_style")
    if style in ("memorable", "neutral", "classic"):
        if limits.get("cover_letter_style") != style:
            set_source_field(
                ctx.config_file,
                "limits",
                "cover_letter_style",
                style,
                quote=True,
            )
    if (
        isinstance(body.params, dict)
        and "letter_prompt" in body.params
        and limits.get("cover_letter_prompt", "")
        != str(body.params.get("letter_prompt") or "").strip()
    ):
        set_source_field(
            ctx.config_file,
            "limits",
            "cover_letter_prompt",
            str(body.params.get("letter_prompt") or "").strip(),
            quote=True,
        )
    ctx.reload_config()
    return {
        "ok": True,
        "hh": {
            "schedule": hh_schedule_public(ctx),
            "today": _settings_hub_snapshot(ctx)["hh"]["today"],
        },
        "limits": limits_snapshot(ctx),
    }
