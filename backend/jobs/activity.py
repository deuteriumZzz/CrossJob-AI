"""Что площадка делает прямо сейчас — строка на её карточке на Главной.

Источник задаёт platform_run на время хода, поэтому общие шаги (оценка, письмо,
пауза, запись в журнал) сообщают о себе сами, без правок в каждой площадке."""

from __future__ import annotations

import time
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Iterator, Literal, Optional

from backend.jobs.job import Job

Stage = Literal["search", "look", "read", "letter", "pause", "form", "ask"]
Verdict = Literal["skip", "sent", "ready", "fail"]
_source: ContextVar[str] = ContextVar("activity_source", default="")
_now: dict[str, dict[str, Any]] = {}


@contextmanager
def running(source: str) -> Iterator[None]:
    token = _source.set(source)
    _now[source] = {"stage": "search"}
    try:
        yield
    finally:
        _now.pop(source, None)
        _source.reset(token)


def say(stage: Stage, job: Optional[Job] = None, **more: Any) -> None:
    """Без job — та же вакансия, что и шагом раньше. look — Сыщик
    просматривает место, а не вакансию: what (где ищет), name, n из of."""
    current = _now.get(_source.get())
    if current is None:  # не ход площадки: ручной запрос, Telegram, сайты
        return
    about = (
        {"role": job.role, "company": job.company}
        if job
        else {
            k: current[k]
            for k in ("role", "company")
            if k in current and stage != "look"
        }
    )
    last = {"last": current["last"]} if "last" in current else {}
    _now[_source.get()] = {"stage": stage, **about, **more, **last}


def verdict(stage: Verdict, job: Job, reason: str = "") -> None:
    """Чем кончилось с вакансией: держим отдельно, следующий шаг не затирает."""
    source = _source.get()
    if source in _now:
        last = {
            "stage": stage,
            "role": job.role,
            "company": job.company,
            "reason": reason.replace("**", "").strip(),
            "at": time.time(),
        }
        _now[source] = {**_now[source], "last": last}


def now() -> dict[str, dict[str, Any]]:
    return dict(_now)
