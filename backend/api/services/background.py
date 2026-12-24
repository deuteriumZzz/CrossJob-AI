"""Фоновые задачи сервера: рассылка, проверка ящика, журнал автоответов."""

from __future__ import annotations

import threading
from datetime import datetime, timedelta

from backend.api.context import AppContext, agent_on, get_ctx, is_started
from backend.api.services.campaigns import absorb_new_companies
from backend.api.services.errors import classify_error
from backend.api.services.forms import fill_chat_forms, fill_site_forms
from backend.api.services.telegram_account import telegram_logged_in
from backend.core import agent_journal
from backend.core.logging import logger
from backend.outreach.campaign_sender import check_campaign_sending
from backend.outreach.telegram_replies import flush_telegram_scheduled
from backend.platforms.telegram import gateway
from backend.scheduling.state import load_state, record_run_result

# Запуск будит тикер: письма не ждут следующей проверки.
WAKE = threading.Event()


def keep_parser(ctx: AppContext) -> None:
    """Парсер каналов Telegram собирает вакансии, пока открыто приложение."""
    if (
        not (ctx.config.get("telegram") or {}).get("watch_enabled")
        or ctx.telegram_login_session is not None  # идёт вход: сессия занята
        or not telegram_logged_in(ctx)
    ):
        return
    from backend.outreach.telegram_watcher import start_telegram_watcher

    start_telegram_watcher(ctx.config, ctx.llm_api_key)


def mail_tick(ctx: AppContext) -> None:
    """Письма уходят, только пока запущен Почтальон, анкеты на сайтах
    заполняются, пока запущен Планшет, отложенные сообщения
    Telegram — пока запущен агент чатов или площадки. Собирает всегда: кто
    ответил на письма, новые компании, каналы Telegram."""
    keep_parser(ctx)
    if agent_on("mail"):
        absorb_new_companies(ctx)
        check_campaign_sending(ctx.config, ctx.llm_api_key)
    if agent_on("bot"):
        fill_chat_forms(ctx)
    if agent_on("form"):
        fill_site_forms(ctx)
    if agent_on("bot") or is_started():
        flush_telegram_scheduled(ctx.config)
    for name in _COLLECT:
        if _bg_due(ctx, name):
            start_collect(ctx, name)


def start_mail_ticker() -> None:
    """Раз в 5 минут продолжаем начатые рассылки, когда снова можно
    отправлять. Один владелец — без двойной отправки."""

    gateway.set_send_gate(
        lambda kind: is_started() or (kind == "queue" and agent_on("bot"))
    )

    def loop() -> None:
        try:
            keep_parser(get_ctx())  # вакансии — сразу, остальное погодя
        except Exception as e:  # noqa: BLE001 — ещё не настроено: позже
            logger.warning(f"Парсер Telegram пока не запущен: {e}")
        WAKE.wait(30)
        while True:
            WAKE.clear()
            try:
                mail_tick(get_ctx())
            except Exception as e:  # noqa: BLE001 — тикер не должен падать
                logger.warning(
                    f"Рассылка: проверка продолжения не удалась: {e}"
                )
            WAKE.wait(300)

    threading.Thread(target=loop, name="mail-ticker", daemon=True).start()


REPLY_CHECK = "check_email_replies"
DIRECT = "direct"
TG_WEB = "telegram_web"
# Сбор без отправки: ответы в ящике, вакансии с сайтов компаний, каналы
# Telegram без подписки. Название → часы между заходами по умолчанию.
_COLLECT = {REPLY_CHECK: 1, DIRECT: 2, TG_WEB: 1}
_threads: dict[str, threading.Thread] = {}


def _bg_due(ctx: AppContext, name: str) -> bool:
    if not (ctx.config.get(name) or {}).get("schedule_enabled"):
        return False
    if is_started():
        return False  # расписанием занимается планировщик
    next_run = (load_state(ctx.output_folder).get(name) or {}).get("next_run")
    return not next_run or datetime.fromisoformat(next_run) <= datetime.now()


def _running(name: str) -> bool:
    return name in _threads and _threads[name].is_alive()


def start_collect(ctx: AppContext, name: str) -> bool:
    """Один сбор в фоне; уже идёт — второй не начинаем. Итог и следующий
    запуск — в состояние расписания, как у планировщика."""
    if _running(name):
        return False
    from backend.scheduling.runner import SCHEDULER_SOURCES

    hours = float(
        (ctx.config.get(name) or {}).get("interval_hours", 0) or _COLLECT[name]
    )

    def work() -> None:
        run_at = datetime.now()
        error = None
        try:
            SCHEDULER_SOURCES[name](ctx.config, ctx.llm_api_key)
        except Exception as e:  # noqa: BLE001 — ошибку показываем в интерфейсе
            logger.warning(f"Фоновое задание {name} не удалось: {e}")
            error = str(e)
        record_run_result(
            ctx.output_folder,
            name,
            "error" if error else "ok",
            run_at + timedelta(hours=hours),
            run_at,
            error=error,
        )

    _threads[name] = threading.Thread(
        target=work, name=f"bg-{name}", daemon=True
    )
    _threads[name].start()
    return True


def start_reply_check(ctx: AppContext) -> bool:
    """Проверка ящика (только чтение: кто ответил, что вернулось;
    напоминания — черновиками)."""
    return start_collect(ctx, REPLY_CHECK)


def reply_check_state(ctx: AppContext) -> dict:
    own = ctx.config.get(REPLY_CHECK) or {}
    entry = load_state(ctx.output_folder).get(REPLY_CHECK) or {}
    return {
        "enabled": bool(own.get("schedule_enabled")),
        "interval_hours": own.get("interval_hours", 1),
        "last_run": entry.get("last_run"),
        "running": _running(REPLY_CHECK),
        "error": (
            classify_error(entry.get("last_error"))
            if entry.get("status") == "error"
            else None
        ),
    }


def reply_journal(event: dict) -> None:
    """Автоответчик hh отправил что-то сам — в журнал агента, с вопросом бота и чатом."""
    kind = event.get("agent")
    if kind not in ("reply", "leave"):
        return
    who = event.get("company") or event.get("vacancy") or "hh"
    asked = " ".join(str(event.get("asked") or "").split())
    if kind == "reply":
        text = f"Ответил чат-боту · {who}"
        why = (
            f"бот спросил «{asked[:140]}» → «{str(event.get('text') or '')[:140]}»"
            if asked
            else f"ответ: «{str(event.get('text') or '')[:200]}»"
        )
    else:
        text, why = (
            f"Вышел из чата · {who}",
            "работодатель отказал — попрощался и вышел",
        )
    try:
        agent_journal.note(
            get_ctx().config["outputFileDirectory"],
            "bot",
            text,
            why=why,
            chat=f"headhunter:{event.get('chat')}",
        )
    except (
        Exception
    ) as e:  # noqa: BLE001 — журнал не должен ронять автоответчик
        logger.warning(f"Журнал агента: {e}")
