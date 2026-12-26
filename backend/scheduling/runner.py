"""Запуск выбранных площадок по очереди."""

import threading
from datetime import datetime, timedelta
from typing import Any, Callable, Optional, Tuple

from backend.core.logging import logger
from backend.jobs import activity
from backend.jobs.fit_scoring import set_selection_rules
from backend.outreach.company_search import (
    fill_missing_emails,
    search_direct,
)
from backend.outreach.mail_replies import check_email_replies
from backend.outreach.telegram_replies import check_telegram_replies
from backend.platforms.avito.pipeline import search_and_apply_avito
from backend.platforms.common.apply_pacing import wait_between_sources
from backend.platforms.geekjob.pipeline import search_geekjob
from backend.platforms.getmatch.pipeline import search_getmatch
from backend.platforms.habr_career.pipeline import search_and_apply_habr_career
from backend.platforms.linkedin.pipeline import search_and_apply_linkedin
from backend.platforms.telegram.pipeline import search_telegram
from backend.platforms.telegram.web import scan_web_channels
from backend.resume.cover_letter import set_cover_letter_options
from backend.scheduling.scheduler import DEFAULT_INTERVAL_HOURS
from backend.scheduling.state import record_run_result
from backend.sources.channels import discover_channels
from backend.sources.discover import discover_companies
from backend.sources.links import enrich_watch_posts


@activity.running("direct")
def search_sites(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
) -> None:
    """«Сайты компаний»: сначала разведка новых сайтов/ATS из наших же
    данных, потом вакансии — в Базу, потом почта с сайтов для компаний
    без адреса. Письма им пишет рассылка."""
    try:
        discover_companies(parameters, stop_event=stop_event)
    except Exception as e:  # noqa: BLE001 — разведка не должна ронять поиск
        logger.warning(f"Разведка компаний не удалась: {e}")
    activity.say("look", what="boards")
    search_direct(parameters, llm_api_key, stop_event=stop_event)
    if stop_event is None or not stop_event.is_set():
        activity.say("look", what="emails")
        fill_missing_emails(parameters)


@activity.running("telegram_web")
def scan_telegram_web(
    parameters: dict,
    llm_api_key: str = "",
    stop_event: Optional[threading.Event] = None,
) -> int:
    """Каналы без подписки: сначала разведка новых каналов по ссылкам из
    постов/вакансий, потом обычный веб-обход t.me/s."""
    try:
        discover_channels(parameters, llm_api_key, stop_event=stop_event)
    except Exception as e:  # noqa: BLE001 — разведка не должна ронять обход
        logger.warning(f"Разведка каналов не удалась: {e}")
    if stop_event is not None and stop_event.is_set():
        return 0
    found = scan_web_channels(parameters, llm_api_key)
    if stop_event is None or not stop_event.is_set():
        try:
            enrich_watch_posts(parameters, stop_event=stop_event)
        except (
            Exception
        ) as e:  # noqa: BLE001 — добор по ссылкам не роняет обход
            logger.warning(f"Добор контактов по ссылкам не удался: {e}")
    return found


ALL_SOURCES: list[Tuple[str, Callable[..., Any]]] = [
    ("geekjob", search_geekjob),
    ("telegram", activity.running("telegram")(search_telegram)),
    ("getmatch", search_getmatch),
    ("linkedin", search_and_apply_linkedin),
    ("habr_career", search_and_apply_habr_career),
    ("avito", search_and_apply_avito),
    ("direct", search_sites),
]


def run_selected_sources(
    names: list[str],
    parameters: dict,
    llm_api_key: str,
    dry_run: bool = False,
    on_source_start: Optional[Callable[[str], None]] = None,
    stop_event: Optional[threading.Event] = None,
) -> None:
    """Прогоняет выбранные источники подряд, изолированно друг от
    друга (падение одного не останавливает остальные), с небольшой
    паузой между источниками — чтобы переключение между
    площадками подряд не выглядело скриптованным. dry_run=True
    (дашборд — кнопка "Тестовый прогон") временно гасит auto_apply
    каждого выбранного источника в переданном parameters, не трогая
    сам файл work_preferences.yaml — каждый search_and_apply_* и так
    уже умеет работать без реальной отправки (см. "status = dry_run"
    в каждом из них), просто раньше это можно было включить только
    вручную сняв галочку "Автоотклик" в настройках самой площадки."""
    source_map = dict(ALL_SOURCES)
    selected = [
        (name, source_map[name]) for name in names if name in source_map
    ]
    if dry_run:
        parameters = dict(parameters)
        for name, _ in selected:
            override = {**(parameters.get(name) or {}), "auto_apply": False}
            if name == "telegram":
                # telegram не читает auto_apply вообще — реальную
                # отправку сообщений контактам гасит auto_message (см.
                # search_telegram), это его аналог auto_apply.
                override["auto_message"] = False
            parameters[name] = override
    set_cover_letter_options(parameters.get("limits") or {})
    set_selection_rules(
        (parameters.get("limits") or {}).get("selection_rules", "")
    )
    output_folder = parameters.get("outputFileDirectory")
    for index, (name, search_fn) in enumerate(selected):
        if stop_event is not None and stop_event.is_set():
            logger.info(f"Stop requested — прерываю перед {name}.")
            break
        logger.info(f"=== {name} ===")
        if on_source_start:
            on_source_start(name)
        run_at = datetime.now()
        interval_hours = (parameters.get(name) or {}).get(
            "interval_hours", DEFAULT_INTERVAL_HOURS
        )
        next_run = run_at + timedelta(hours=interval_hours)
        try:
            search_fn(parameters, llm_api_key, stop_event=stop_event)
        except Exception as e:
            logger.exception(f"{name} failed, continuing with the rest: {e}")
            if output_folder:
                record_run_result(
                    output_folder,
                    name,
                    "error",
                    next_run,
                    run_at,
                    error=str(e),
                )
        else:
            # ponytail: без этого "Последний запуск"/статус на дашборде
            # обновлял только фоновый демон (Scheduler.run_once) — ручной
            # запуск ("Запустить выбранные") молча уходил мимо
            # .scheduler_state.json, и карточка площадки годами показывала
            # устаревший результат последнего planового тика, даже когда
            # ручные прогоны реально шли один за другим.
            if output_folder:
                record_run_result(output_folder, name, "ok", next_run, run_at)

        if index < len(selected) - 1:
            wait_between_sources()


def run_all_sources(parameters: dict, llm_api_key: str) -> None:
    run_selected_sources(
        [name for name, _ in ALL_SOURCES], parameters, llm_api_key
    )


# ponytail: check_*_replies не входят в ALL_SOURCES (это не
# "поиск+отклик", а отдельные проверки чата/переговоров) — но
# демону/веб-планировщику нужно их видеть, иначе headhunter.auto_reply
# (и сама возможность увидеть новые ответы Telegram) никогда не
# срабатывает сам по себе, только вручную через --auto check_*_replies.
# У каждого свой schedule_enabled/interval_hours блок в
# work_preferences.yaml (toplevel, не внутри headhunter:/telegram:),
# т.к. Scheduler матчит по имени ключа словаря.
SCHEDULER_SOURCES: dict[str, Callable[..., Any]] = {
    **dict(ALL_SOURCES),
    "check_telegram_replies": check_telegram_replies,
    "check_email_replies": check_email_replies,
    "telegram_web": scan_telegram_web,
}
