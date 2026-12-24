"""Главная: состояние площадок."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from backend.api.context import AppContext, get_ctx
from backend.api.services.applications import last_run_summaries
from backend.api.services.cycle import (
    cycle_next,
    cycle_sources,
    now_running,
)
from backend.api.services.errors import classify_error
from backend.api.services.readiness import readiness
from backend.core.config_validator import ConfigValidator
from backend.core.pause import pause_state
from backend.jobs import activity
from backend.jobs.limits import (
    effective_daily_limit,
    effective_max_applications,
    effective_total_daily_limit,
)
from backend.jobs.preferences import effective_list
from backend.outreach.follow_ups import due_hh_reminders
from backend.platforms.common.block_detection import is_still_blocked
from backend.platforms.telegram.gateway import gateway_state
from backend.platforms.telegram.send_queue import pending_telegram_sends_count
from backend.scheduling.runner import ALL_SOURCES
from backend.scheduling.scheduler import (
    CONTINUOUS_CYCLE_SOURCES,
    DEFAULT_INTERVAL_HOURS,
)
from backend.scheduling.state import load_state

router = APIRouter()


@router.get("/api/status")
def get_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    state = load_state(ctx.output_folder)
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    sources = []
    for name, _ in ALL_SOURCES:
        source_config = ctx.config.get(name) or {}
        entry = state.get(name) or {}
        sources.append(
            {
                "name": name,
                "schedule_enabled": bool(
                    source_config.get("schedule_enabled")
                ),
                "auto_apply": bool(source_config.get("auto_apply")),
                # Только у telegram (auto_message) — остальные площадки
                # ключа не имеют, будет False, безвредно. Фронтенд
                # использует это + auto_apply, чтобы показать "только
                # поиск" вместо счётчика откликов там, где ничего не
                # отправляется.
                "auto_message": bool(source_config.get("auto_message")),
                # auto_reply/auto_bump_resume — HH-специфичные флаги
                # (чат-автоответ/бамп резюме), но приходят для каждого
                # источника: для остальных площадок просто останутся
                # false, фронтенд их там и не показывает.
                "auto_reply": bool(source_config.get("auto_reply")),
                "auto_bump_resume": bool(
                    source_config.get("auto_bump_resume")
                ),
                "reminder_follow_up_days": source_config.get(
                    "reminder_follow_up_days", 7
                ),
                "auto_reminder": bool(source_config.get("auto_reminder")),
                "continuous_cycle_active": name in CONTINUOUS_CYCLE_SOURCES
                and bool(
                    (ctx.config.get("limits") or {}).get(
                        "continuous_cycle_enabled"
                    )
                ),
                "resume_id": source_config.get("resume_id") or "",
                "interval_hours": source_config.get(
                    "interval_hours", DEFAULT_INTERVAL_HOURS
                ),
                # Свои positions/locations площадки (пусто — используется
                # общий список из панели "Поиск") + что реально ищется
                # прямо сейчас с учётом фолбэка — для панели "Фильтры"
                # в дашборде (см. effective_list).
                "positions_override": source_config.get("positions") or [],
                "locations_override": source_config.get("locations") or [],
                "effective_positions": effective_list(
                    ctx.config, name, "positions"
                ),
                "effective_locations": effective_list(
                    ctx.config, name, "locations"
                ),
                "last_run": entry.get("last_run"),
                "last_summary": last_run_summaries(ctx).get(name),
                "duration_seconds": entry.get("duration_seconds"),
                "idle_streak": entry.get("idle_streak") or 0,
                "next_run": entry.get("next_run"),
                "status": entry.get("status", "never_run"),
                "last_error": classify_error(entry.get("last_error")),
                "applied_today": ctx.applied_log.applied_today_count(name),
                "daily_limit": effective_daily_limit(ctx.config, name),
                "job_max_applications": effective_max_applications(
                    ctx.config, name
                ),
                # True — площадка хранит своё явное значение (см.
                # override-чекбоксы в таблице настроек); False —
                # число выше вычислено из общего дефолта
                # (limits.daily_application_limit/job_max_applications)
                # и меняется вместе с ним.
                "daily_limit_override": "daily_application_limit"
                in source_config,
                "job_max_applications_override": "job_max_applications"
                in source_config,
                "readiness": readiness(
                    secrets, ctx.config["dataFolder"], name
                ),
                # На паузе после капчи/блокировки — пока пауза не снята.
                "paused": is_still_blocked(ctx.output_folder, name),
            }
        )
    # Проверки чата/ответов — НЕ "площадка" (нет поиска/отклика), а
    # отдельное расписание поверх уже отправленных откликов/сообщений
    # (см. SCHEDULER_SOURCES в main.py). Раньше не было видно в
    # дашборде вообще — только правкой YAML — из-за чего непонятно,
    # включена ли реально проверка чата HH или нет.
    chat_checks: list[dict[str, Any]] = [
        {
            "name": "check_telegram_replies",
            "label": "Telegram — ответы HR в диалогах",
            "note": (
                "Разбирает ответ (интерес/вопрос/отказ), готовит черновик "
                "ответа в «Общение»."
            ),
        },
        {
            "name": "check_email_replies",
            "label": "Почта — ответы на письма HR",
            "note": "Нужна подключённая почта: Настройки → Почта и письма.",
        },
    ]
    for check in chat_checks:
        source_config = ctx.config.get(check["name"]) or {}
        entry = state.get(check["name"]) or {}
        check["schedule_enabled"] = bool(source_config.get("schedule_enabled"))
        check["interval_hours"] = source_config.get(
            "interval_hours", DEFAULT_INTERVAL_HOURS
        )
        check["last_run"] = entry.get("last_run")
        check["next_run"] = entry.get("next_run")
        check["status"] = entry.get("status", "never_run")
        check["last_error"] = classify_error(entry.get("last_error"))

    daemon_running = (
        ctx.scheduler_thread is not None and ctx.scheduler_thread.is_alive()
    )
    return {
        "daemon_running": daemon_running,
        "daemon_started_at": ctx.daemon_started_at if daemon_running else None,
        "sources": sources,
        # Кто ходит прямо сейчас: ход планировщика (24/7 или по расписанию) или
        # «Запустить сейчас». Главная по нему оживляет сцену и следует за ботом.
        "now": now_running(ctx, daemon_running),
        "cycle_sources": cycle_sources(sources),
        "cycle_next": cycle_next(ctx) if daemon_running else None,
        "pause_all": pause_state(ctx.output_folder),
        "telegram_gateway": gateway_state(),
        "chat_checks": chat_checks,
        "total_applied_today": ctx.applied_log.applied_today_count_all(),
        "total_daily_limit": effective_total_daily_limit(ctx.config),
        # Пока включён (Настройки → Лимиты откликов), свой interval_hours
        # каждой площадки из CONTINUOUS_CYCLE_SOURCES игнорируется
        # планировщиком (см. scheduler.run_once) — фронтенд блокирует
        # это поле в карточке площадки, чтобы не создавать иллюзию, что
        # оно на что-то влияет.
        "continuous_cycle_enabled": bool(
            (ctx.config.get("limits") or {}).get("continuous_cycle_enabled")
        ),
        # Для карточек-счётчиков на Главной — чтобы не заходить в
        # «Общение» и «Входящие» каждый раз, только чтобы узнать, что
        # там скопилось.
        "pending_telegram_sends": pending_telegram_sends_count(
            ctx.output_folder
        ),
        "hh_reminders_due": len(
            due_hh_reminders(
                ctx.applied_log.entries_by_source_and_status(
                    "headhunter", "applied"
                ),
                int(
                    (ctx.config.get("headhunter") or {}).get(
                        "reminder_follow_up_days", 7
                    )
                ),
            )
        ),
    }


@router.get("/api/activity")
def get_activity() -> dict:
    """Что каждая площадка делает прямо сейчас — строка на её карточке."""
    return activity.now()
