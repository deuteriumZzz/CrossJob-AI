"""Лимиты откликов."""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.services.headhunter import LETTER_FIELDS
from backend.api.services.limits import distribute_total_limit, limits_snapshot
from backend.core.config_editor import set_source_field, unset_source_field
from backend.platforms.headhunter import schedule as hh_schedule
from backend.scheduling.scheduler import CYCLE_ORDER

router = APIRouter()


class LimitsSettingsUpdate(BaseModel):
    daily_application_limit: Optional[int] = None
    linkedin_daily_application_limit: Optional[int] = None
    total_daily_application_limit: Optional[int] = None
    job_max_applications: Optional[int] = None
    llm_daily_cost_alert_usd: Optional[float] = None
    llm_daily_token_limit: Optional[int] = None
    job_min_score: Optional[float] = None
    job_suitability_score: Optional[float] = None
    application_retention_days: Optional[int] = None
    cover_letter_style: Optional[str] = None
    cover_letter_prompt: Optional[str] = Field(None, max_length=8000)
    cover_letter_tone: Optional[Literal["business", "natural", "lively"]] = (
        None
    )
    cover_letter_notes: Optional[str] = Field(None, max_length=1000)
    cover_letter_contacts: Optional[str] = Field(None, max_length=300)
    cover_letter_mode: Optional[Literal["ai", "own"]] = None
    cover_letter_own: Optional[str] = Field(None, max_length=3000)
    selection_rules: Optional[str] = Field(None, max_length=2000)
    continuous_cycle_enabled: Optional[bool] = None
    continuous_cycle_gap_minutes: Optional[int] = None


@router.get("/api/settings/limits")
def get_limits_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return limits_snapshot(ctx)


@router.post("/api/settings/limits")
def post_limits_settings(
    body: LimitsSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """limits — такой же плоский top-level блок в
    work_preferences.yaml, как headhunter:/superjob:, поэтому пишется
    той же текстовой правкой (set_source_field), не yaml.safe_dump
    всего файла — чтобы не терять комментарии пользователя."""
    for field in (
        "daily_application_limit",
        "linkedin_daily_application_limit",
        "total_daily_application_limit",
        "job_max_applications",
    ):
        value = getattr(body, field)
        if value is not None:
            if field == "total_daily_application_limit" and value == 0:
                # 0 — выключить общий лимит (вернуть независимые лимиты площадок).
                unset_source_field(ctx.config_file, "limits", field)
                continue
            if value < 1:
                raise HTTPException(400, f"{field} must be >= 1")
            set_source_field(ctx.config_file, "limits", field, value)

    if body.llm_daily_cost_alert_usd is not None:
        if body.llm_daily_cost_alert_usd <= 0:
            raise HTTPException(400, "llm_daily_cost_alert_usd must be > 0")
        set_source_field(
            ctx.config_file,
            "limits",
            "llm_daily_cost_alert_usd",
            body.llm_daily_cost_alert_usd,
        )

    if body.llm_daily_token_limit is not None:
        if body.llm_daily_token_limit <= 0:
            raise HTTPException(400, "llm_daily_token_limit must be > 0")
        set_source_field(
            ctx.config_file,
            "limits",
            "llm_daily_token_limit",
            body.llm_daily_token_limit,
        )

    if (
        body.cover_letter_style is not None
        and body.cover_letter_style not in ("memorable", "neutral", "classic")
    ):
        raise HTTPException(400, "Неизвестный стиль письма")

    if body.continuous_cycle_enabled is not None:
        set_source_field(
            ctx.config_file,
            "limits",
            "continuous_cycle_enabled",
            body.continuous_cycle_enabled,
        )
    if body.continuous_cycle_gap_minutes is not None:
        set_source_field(
            ctx.config_file,
            "limits",
            "continuous_cycle_gap_minutes",
            max(1, body.continuous_cycle_gap_minutes),
        )

    if body.application_retention_days is not None:
        if body.application_retention_days < 0:
            raise HTTPException(400, "application_retention_days must be >= 0")
        set_source_field(
            ctx.config_file,
            "limits",
            "application_retention_days",
            body.application_retention_days,
        )

    if (
        body.job_min_score is not None
        or body.job_suitability_score is not None
    ):
        for field in ("job_min_score", "job_suitability_score"):
            value = getattr(body, field)
            if value is not None and not (0 <= value <= 10):
                raise HTTPException(400, f"{field} must be between 0 and 10")
        # Валидация ДО записи на диск — иначе при невалидном сочетании
        # (min > suitability) одно из полей уже сохранится раньше, чем
        # долетит ошибка. current — то, что уже эффективно действует
        # (ctx.config ещё не тронут set_source_field ниже), подставляем
        # его как дефолт для поля, не переданного в этом запросе.
        current = limits_snapshot(ctx)
        min_score = (
            body.job_min_score
            if body.job_min_score is not None
            else current["job_min_score"]
        )
        suitability = (
            body.job_suitability_score
            if body.job_suitability_score is not None
            else current["job_suitability_score"]
        )
        if min_score > suitability:
            raise HTTPException(
                400, "job_min_score must not exceed job_suitability_score"
            )
        for field in ("job_min_score", "job_suitability_score"):
            value = getattr(body, field)
            if value is not None:
                set_source_field(ctx.config_file, "limits", field, value)

    if body.selection_rules is not None:
        set_source_field(
            ctx.config_file,
            "limits",
            "selection_rules",
            body.selection_rules.strip(),
            quote=True,
        )
    # Одни настройки писем на всё приложение: hh-тикер читает свои
    # schedule.params.letter_*, поэтому пишем и туда.
    letter = {}
    for field, hh_key in LETTER_FIELDS.items():
        value = getattr(body, field)
        if value is None:
            continue
        value = value.strip() if isinstance(value, str) else value
        set_source_field(ctx.config_file, "limits", field, value, quote=True)
        letter[hh_key] = value
    if letter:
        folder = user_data_folder() / "hh"
        schedule = hh_schedule.load(folder)
        params = schedule.get("params") or {}
        if any(params.get(k) != v for k, v in letter.items()):
            hh_schedule.save(
                folder, {**schedule, "params": {**params, **letter}}
            )

    ctx.reload_config()
    return limits_snapshot(ctx)


@router.post("/api/settings/limits/distribute")
def post_distribute_limits(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Кнопка "Распределить" — то же самое, что раньше приходилось
    делать руками (вписать число в каждую строку таблицы площадок),
    одним кликом: берёт уже заданный общий дневной лимит и раскидывает
    его по площадкам в расписании (schedule_enabled), с уклоном против
    LinkedIn."""
    total = limits_snapshot(ctx)["total_daily_application_limit"]
    if not total:
        raise HTTPException(
            400, "Сначала задайте общий дневной лимит (поле выше)."
        )
    hh_folder = user_data_folder() / "hh"
    schedule = hh_schedule.load(hh_folder)
    sources = [
        name
        for name in CYCLE_ORDER
        if (
            schedule.get("apply")
            if name == "headhunter"
            else (ctx.config.get(name) or {}).get("schedule_enabled")
        )
    ] or list(CYCLE_ORDER)
    shares = distribute_total_limit(total, sources)
    for source, value in shares.items():
        if source == "headhunter":
            # У hh свой счётчик — «Откликов в день» в его расписании (1–200).
            shares[source] = min(200, max(1, value))
            hh_schedule.save(
                hh_folder, {**schedule, "per_day": shares[source]}
            )
            continue
        set_source_field(
            ctx.config_file, source, "daily_application_limit", value
        )
    ctx.reload_config()
    return {"shares": shares}
