"""Настройки отдельной площадки."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.core.config_editor import (
    set_source_field,
    set_source_list_field,
    unset_source_field,
)
from backend.platforms.common.block_detection import clear_blocked
from backend.scheduling.runner import SCHEDULER_SOURCES
from backend.scheduling.state import record_run_result

router = APIRouter()


class SourceSettingsUpdate(BaseModel):
    source: str
    auto_apply: Optional[bool] = None
    # HH-специфичные флаги (чат-автоответ/бамп резюме на HH) — для
    # остальных площадок set_source_field их просто запишет в
    # неиспользуемый блок конфига, безвредно, тот же паттерн, что уже
    # у resume_id для нерелевантных источников.
    auto_reply: Optional[bool] = None
    auto_bump_resume: Optional[bool] = None
    reminder_follow_up_days: Optional[int] = None
    auto_reminder: Optional[bool] = None
    schedule_enabled: Optional[bool] = None
    interval_hours: Optional[float] = None
    resume_id: Optional[str] = None
    job_max_applications: Optional[int] = None
    daily_application_limit: Optional[int] = None
    # True — снять override для этой площадки, значение выше (если
    # пришло) игнорируется, площадка возвращается к общему дефолту
    # из limits.* (см. override-чекбоксы "своё значение" в таблице
    # настроек дашборда).
    clear_job_max_applications: bool = False
    clear_daily_application_limit: bool = False
    # Свои positions/locations для этой площадки — пусто/не задано
    # означает "используй общие из панели Поиск" (см. effective_list).
    positions: Optional[list[str]] = None
    locations: Optional[list[str]] = None


@router.post("/api/sources/{source}/resume")
def post_source_resume(
    source: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Снять паузу» в шторке площадки: человек прошёл капчу или проверку
    на сайте сам. Включает площадку, снимает кулдаун block_detection и
    ставит её в очередь на ближайший тик планировщика."""
    if source not in dict(SCHEDULER_SOURCES):
        raise HTTPException(404, f"Unknown source: {source}")
    set_source_field(ctx.config_file, source, "schedule_enabled", True)
    clear_blocked(ctx.output_folder, source)
    now = datetime.now()
    record_run_result(ctx.output_folder, source, "ok", now, now)
    ctx.reload_config()
    return {"ok": True}


@router.post("/api/settings")
def post_settings(
    body: SourceSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    # SCHEDULER_SOURCES ⊃ ALL_SOURCES — включает ещё check_hh_replies/
    # check_sj_replies/check_telegram_replies, у
    # которых нет своей карточки в ALL_SOURCES (это не "поиск+отклик"),
    # но schedule_enabled/interval_hours переключаются тем же способом
    # (см. панель "Проверки ответов" в дашборде).
    if body.source not in dict(SCHEDULER_SOURCES):
        raise HTTPException(400, f"Unknown source: {body.source}")
    for field in (
        "auto_apply",
        "auto_reply",
        "auto_bump_resume",
        "reminder_follow_up_days",
        "auto_reminder",
        "schedule_enabled",
    ):
        value = getattr(body, field)
        if value is not None:
            set_source_field(ctx.config_file, body.source, field, value)
    if body.interval_hours is not None:
        # 3 минуты (0.05ч) — минимум, чтобы почти реалтайм не выглядел
        # ботом при агрессивных значениях ниже этого.
        set_source_field(
            ctx.config_file,
            body.source,
            "interval_hours",
            max(0.05, body.interval_hours),
        )

    # daily_application_limit/job_max_applications поддерживают
    # override-чекбокс в дашборде: чекбокс выключен → clear_* — поле
    # реально удаляется из блока площадки, а не просто перестаёт
    # обновляться, иначе старое явное значение продолжало бы
    # действовать в обход общего дефолта (см. unset_source_field).
    for field, clear in (
        ("daily_application_limit", body.clear_daily_application_limit),
        ("job_max_applications", body.clear_job_max_applications),
    ):
        if clear:
            unset_source_field(ctx.config_file, body.source, field)
            continue
        value = getattr(body, field)
        if value is not None:
            if value < 1:
                raise HTTPException(400, f"{field} must be >= 1")
            set_source_field(ctx.config_file, body.source, field, value)
    if body.resume_id is not None:
        # resume_id — ссылка на резюме, уже загруженное вручную на
        # самой площадке (hh.ru/superjob.ru) — бот его не
        # создаёт и не перезаписывает, только передаёт при отклике.
        # quote=True: id может содержать произвольные символы.
        set_source_field(
            ctx.config_file,
            body.source,
            "resume_id",
            body.resume_id,
            quote=True,
        )
    if body.positions is not None:
        set_source_list_field(
            ctx.config_file, body.source, "positions", body.positions
        )
    if body.locations is not None:
        set_source_list_field(
            ctx.config_file, body.source, "locations", body.locations
        )
    ctx.reload_config()
    return {"source": body.source, "updated": True}
