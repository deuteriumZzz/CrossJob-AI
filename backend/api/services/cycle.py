"""Какие площадки участвуют в прогоне."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from backend.api.context import AppContext, user_data_folder
from backend.api.services.headhunter import hh_session
from backend.platforms.headhunter import schedule as hh_schedule
from backend.scheduling.scheduler import CYCLE_ORDER, next_in_circle
from backend.scheduling.state import get_next_run


def now_running(ctx: AppContext, daemon_running: bool) -> Optional[dict]:
    current = (
        ctx.scheduler.current
        if daemon_running and ctx.scheduler is not None
        else None
    )
    if current:
        return dict(current)
    if (
        ctx.run_now_thread is not None
        and ctx.run_now_thread.is_alive()
        and ctx.run_now_current_source
    ):
        return {
            "source": ctx.run_now_current_source,
            "since": None,
            "cycle": False,
        }
    # hh ходит своим тикером (headhunter/schedule.py), не через планировщик
    if hh_session.status(user_data_folder() / "hh")["stage"] not in (
        "idle",
        "done",
        "error",
    ):
        return {"source": "headhunter", "since": None, "cycle": False}
    return None


def cycle_sources(sources: list[dict]) -> list[str]:
    """Кто сейчас в круге 24/7: площадки с включённым расписанием
    (hh — флаг «Откликаться» в его расписании)."""
    on = {s["name"] for s in sources if s.get("schedule_enabled")}
    if hh_schedule.load(user_data_folder() / "hh").get("apply"):
        on.add("headhunter")
    return [n for n in CYCLE_ORDER if n in on]


def cycle_next(ctx: AppContext) -> Optional[dict]:
    """Чей ход следующий в круге 24/7. at — когда; None — сразу после
    текущего хода."""
    if (scheduler := ctx.scheduler) is None:
        return None
    now = (scheduler.current or {}).get("source")
    # Пока кто-то ходит, пауза у остальных успеет пройти — смотрим только круг.
    for by_time in (False,) if now else (True, False):
        names = [
            n
            for n in scheduler.due_sources(by_time)
            if n in CYCLE_ORDER and n != now
        ]
        if names and (now or by_time):
            return {
                "source": next_in_circle(names, scheduler.last_turn),
                "at": None,
            }
        if names:
            wait = {n: get_next_run(ctx.output_folder, n) for n in names}
            source = min(names, key=lambda n: wait[n] or datetime.min)
            at = wait[source]
            return {"source": source, "at": at.isoformat() if at else None}
    return None
