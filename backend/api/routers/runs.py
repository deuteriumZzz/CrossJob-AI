"""Запуск и остановка поиска."""

from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.ai import provider_chain
from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.services.background import WAKE, keep_parser
from backend.api.services.forms import stop_forms
from backend.api.services.headhunter import (
    hh_reply_session,
    hh_session,
    hh_turn,
    hh_turn_ready,
    start_replies_with_hh,
)
from backend.core.config_validator import ConfigValidator
from backend.core.constants import RESUME_PDF
from backend.outreach.campaign_sender import stop_campaign_sending
from backend.platforms.headhunter import schedule as hh_schedule
from backend.scheduling.runner import (
    ALL_SOURCES,
    SCHEDULER_SOURCES,
    run_selected_sources,
)
from backend.scheduling.scheduler import Scheduler

router = APIRouter()


def _ready(ctx: AppContext, name: str) -> Optional[bool]:
    """hh в круге ходит по своему расписанию; площадку, которую сейчас ведёт
    ручной запуск, планировщик не трогает: профиль браузера один."""
    if name == "headhunter":
        return hh_turn_ready()
    manual = ctx.run_now_threads.get(name)
    return False if manual is not None and manual.is_alive() else None


@router.post("/api/daemon/start")
def start_daemon(ctx: AppContext = Depends(get_ctx)) -> dict:
    if ctx.scheduler_thread is not None and ctx.scheduler_thread.is_alive():
        return {"running": True}
    keep_parser(ctx)  # до планировщика: его остановка парсер не погасит
    stop_event = threading.Event()
    ctx.scheduler = Scheduler(
        {"headhunter": hh_turn, **SCHEDULER_SOURCES},
        ctx.config,
        ctx.llm_api_key,
        ctx.output_folder,
        stop_event=stop_event,
        ready=lambda name: _ready(ctx, name),
    )
    ctx.scheduler_thread = threading.Thread(
        target=ctx.scheduler.run_forever, daemon=True
    )
    ctx.scheduler_thread.start()
    ctx.daemon_started_at = datetime.now(timezone.utc).isoformat()
    if hh_schedule.load(user_data_folder() / "hh").get("apply"):
        start_replies_with_hh(ctx)  # hh участвует в круге
    WAKE.set()
    return {"running": True}


def _stop_auto_chat_agent(ctx: AppContext) -> None:
    """Гасит агента чатов, если его включил сам запуск 24/7. Запущенного
    вручную кнопкой в «Общении» не трогаем."""
    auto = getattr(ctx, "agents_auto", None)
    if auto is None or "bot" not in auto:
        return
    auto.discard("bot")
    ctx.agents.discard("bot")
    folder = user_data_folder() / "hh"
    hh_schedule.replies(folder, hh_reply_session, datetime.now(), False)
    stop_forms("chat")


@router.post("/api/daemon/stop")
def stop_daemon(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Останавливает площадки и текущий ход hh. Агенты чатов и писем,
    запущенные своими кнопками, остаются; включённого вместе с 24/7
    чат-агента тоже выключаем, чтобы hh не продолжал работу."""
    scheduler = ctx.scheduler
    thread = ctx.scheduler_thread
    was_running = scheduler is not None or (
        thread is not None and thread.is_alive()
    )
    if scheduler is not None:
        scheduler.stop()
    # Сразу снимаем признаки запущенного 24/7: пока старый поток выходит,
    # hh-тикер не должен успеть начать новый ход.
    ctx.scheduler = None
    ctx.scheduler_thread = None
    ctx.daemon_started_at = None
    if was_running:
        hh_schedule.cancel(hh_session)
    else:
        hh_schedule.stop(hh_session)
    if thread is not None:
        thread.join(timeout=5)
    # Ещё раз: ход мог начаться в момент остановки.
    hh_schedule.stop(hh_session)
    if was_running:
        folder = user_data_folder() / "hh"
        if hh_session.status(folder)["stage"] not in (
            "idle",
            "done",
            "error",
        ):
            hh_schedule.cancel(hh_session)
    _stop_auto_chat_agent(ctx)
    return {"running": False}


@router.post("/api/agents/{key}/{action}")
def post_agent(
    key: Literal["bot", "form", "mail"],
    action: Literal["start", "stop"],
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Запуск и остановка одного агента: bot отвечает ботам в чатах hh
    и заполняет формы из чатов, form заполняет анкеты на сайтах компаний,
    mail пишет и отправляет письма HR. bot запускается ещё и вместе с hh
    (start_replies_with_hh), остальные от «Откликов 24/7» не зависят.
    """
    on = action == "start"
    folder = user_data_folder() / "hh"
    if on and key == "bot":
        if not (folder / "resumes.json").exists():
            raise HTTPException(400, "Сначала войдите в hh")
        if not provider_chain.load(folder):
            raise HTTPException(400, "Для автоответа подключите нейросеть")
        plan = hh_schedule.load(folder)
        if not plan.get("reply"):
            hh_schedule.save(folder, {**plan, "reply": True})
    if on and key == "form":
        if not (user_data_folder() / RESUME_PDF).exists():
            raise HTTPException(400, "Сначала загрузите резюме")
    if on and key == "mail":
        secrets = ConfigValidator.load_yaml(ctx.secrets_file)
        if not (secrets.get("email") or {}).get("app_password"):
            raise HTTPException(400, "Сначала подключите почту")
    (ctx.agents.add if on else ctx.agents.discard)(key)
    auto = getattr(ctx, "agents_auto", None)
    if auto is not None:
        auto.discard(key)  # нажатие своей кнопки — уже ручной запуск
    if key == "bot":
        hh_schedule.replies(folder, hh_reply_session, datetime.now(), on)
        if not on:
            stop_forms("chat")
    elif not on:
        if key == "form":
            stop_forms("site")
        else:
            stop_campaign_sending(ctx.output_folder)
    if on:
        WAKE.set()
    return {"running": on}


class RunNowRequest(BaseModel):
    sources: list[str]
    # Дашборд — кнопка "Тестовый прогон": форсирует dry-run для всех
    # выбранных площадок независимо от их auto_apply/auto_message в
    # work_preferences.yaml, ничего в самом файле не меняя (см.
    # run_selected_sources в main.py).
    dry_run: bool = False


@router.post("/api/run-now")
def post_run_now(
    body: RunNowRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Мультивыбор источников, как уже есть в CLI (меню "Search
    selected sources") — запускает выбранные источники один раз,
    сейчас, а не по расписанию демона. Переиспользует
    run_selected_sources() из main.py как есть. Идёт другой ручной
    запуск — он мягко останавливается (начатый отклик дописывается), и
    сразу стартует новый."""
    if not body.sources:
        raise HTTPException(400, "No sources selected.")
    unknown = [s for s in body.sources if s not in dict(ALL_SOURCES)]
    if unknown:
        raise HTTPException(400, f"Unknown source(s): {', '.join(unknown)}")

    stopped = post_run_now_stop(ctx)["stopping"] and [
        s for s in ctx.run_now_sources if s not in body.sources
    ]
    stop_event = threading.Event()
    before = [ctx.run_now_threads.get(s) for s in body.sources]

    def _run() -> None:
        for thread in before:  # та же площадка: ждём, пока освободит браузер
            if thread is not None:
                thread.join()
        try:
            run_selected_sources(
                body.sources,
                ctx.config,
                ctx.llm_api_key,
                dry_run=body.dry_run,
                on_source_start=_started,
                stop_event=stop_event,
            )
        finally:
            if ctx.run_now_stop_event is stop_event:
                ctx.run_now_sources = []
                ctx.run_now_current_source = None
                ctx.run_now_stop_event = None

    def _started(name: str) -> None:
        if ctx.run_now_stop_event is stop_event:
            ctx.run_now_current_source = name

    ctx.run_now_sources = body.sources
    ctx.run_now_dry_run = body.dry_run
    ctx.run_now_stop_event = stop_event
    ctx.run_now_current_source = body.sources[0]
    ctx.run_now_thread = threading.Thread(target=_run, daemon=True)
    ctx.run_now_threads.update(dict.fromkeys(body.sources, ctx.run_now_thread))
    ctx.run_now_thread.start()
    return {
        "started": True,
        "sources": body.sources,
        "dry_run": body.dry_run,
        "stopped": stopped or [],
    }


@router.post("/api/run-now/stop")
def post_run_now_stop(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Мягкий стоп: помечает stop_event, который search_and_apply_*
    проверяет между вакансиями (main.py), а run_selected_sources — между
    источниками. Текущая уже начатая заявка досылается, следующая не
    начинается — жёсткого прерывания посреди клика "Откликнуться" нет,
    чтобы не оставлять форму в неопределённом состоянии на площадке."""
    running = ctx.run_now_thread is not None and ctx.run_now_thread.is_alive()
    if running and ctx.run_now_stop_event is not None:
        ctx.run_now_stop_event.set()
    return {"stopping": running}


@router.get("/api/run-now/status")
def get_run_now_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    running = ctx.run_now_thread is not None and ctx.run_now_thread.is_alive()
    stopping = running and bool(
        ctx.run_now_stop_event is not None and ctx.run_now_stop_event.is_set()
    )
    return {
        "running": running,
        "sources": ctx.run_now_sources if running else [],
        "dry_run": ctx.run_now_dry_run if running else False,
        "current_source": ctx.run_now_current_source if running else None,
        "stopping": stopping,
    }
