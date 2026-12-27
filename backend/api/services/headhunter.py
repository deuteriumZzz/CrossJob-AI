"""Сеансы hh.ru и данные, которые нужны нескольким экранам."""

from __future__ import annotations

import json
import subprocess
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from fastapi import HTTPException

from backend.ai import provider_chain
from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.services.background import WAKE, reply_journal
from backend.core.pause import is_paused
from backend.jobs.applied_log import AppliedLog
from backend.jobs.filters import hh_general
from backend.jobs.limits import effective_total_daily_limit, job_min_score
from backend.platforms.headhunter import candidate_profile
from backend.platforms.headhunter import journal as hh_journal
from backend.platforms.headhunter import letters
from backend.platforms.headhunter import schedule as hh_schedule
from backend.platforms.headhunter.session import HHSession, query_worker

# limits.cover_letter_* → schedule.params.letter_* движка hh
LETTER_FIELDS = {
    "cover_letter_style": "letter_style",
    "cover_letter_prompt": "letter_prompt",
    "cover_letter_tone": "letter_tone",
    "cover_letter_notes": "letter_notes",
    "cover_letter_contacts": "letter_contacts",
    "cover_letter_mode": "letter_mode",
    "cover_letter_own": "letter_own",
}


def hh_letter_defaults() -> dict:
    """Стиль письма, уже выбранный для остальных площадок
    (limits.cover_letter_style). Плановые отклики hh подставляют его, пока
    пользователь не сохранил свой выбор в hh-интерфейсе: одна настройка
    должна давать одну манеру писем везде."""
    try:
        style = (get_ctx().config.get("limits") or {}).get(
            "cover_letter_style"
        )
    except Exception:  # noqa: BLE001 — до настройки data_folder конфига нет
        style = None
    return {
        "letter_style": style or letters.DEFAULT_LETTER_STYLE,
        **hh_common_lists(),
    }


def hh_common_lists() -> dict:
    """Стоп-слова и компании-исключения из «Общих» — для hh тоже. Ключи
    свои, а не stop/excl: сохранённые параметры hh их не перекрывают, а
    воркер объединяет оба списка."""
    try:
        config = get_ctx().config
    except Exception:  # noqa: BLE001 — до настройки data_folder конфига нет
        return {}
    return {
        "common_stop": list(config.get("title_blacklist") or []),
        "common_excl": list(config.get("company_blacklist") or []),
        "common_rules": (config.get("limits") or {}).get("selection_rules")
        or "",
        # Строгость отбора 0–10 из «Общих»; ИИ hh оценивает в процентах.
        "common_min_fit": round(job_min_score(config) * 10),
        "common_once": bool(config.get("apply_once_at_company")),
        "general": hh_general(config, hh_profession_months()),
    }


def hh_profession_months() -> Optional[int]:
    """Стаж в профессии из анкеты hh («1 год 10 мес.») — по нему движок
    ставит первой подходящую категорию опыта."""
    try:
        return candidate_profile.parse_months(
            candidate_profile.load_profile(user_data_folder() / "hh").get(
                "years", ""
            )
        )
    except (
        OSError,
        TypeError,
        ValueError,
    ):  # до настройки data_folder анкеты нет
        return None


def hh_room(per_day: Optional[int] = None) -> Optional[int]:
    """Сколько откликов hh ещё может отправить сегодня: свой дневной лимит
    и общий на все площадки. None — ограничений нет."""
    try:
        ctx = get_ctx()
    except Exception:  # noqa: BLE001 — до настройки data_folder конфига нет
        return per_day
    if is_paused(ctx.output_folder):
        return 0
    log = AppliedLog(ctx.output_folder / "applied_log.json")
    left = []
    if per_day is not None:
        left.append(per_day - log.applied_today_count("headhunter"))
    total = effective_total_daily_limit(ctx.config)
    if total is not None:
        left.append(total - log.applied_today_count_all())
    return max(0, min(left)) if left else None


def hh_continuous() -> tuple[bool, int]:
    """Режим 24/7 из общих лимитов: hh-тикер тоже идёт по кругу без
    привязки к дням/часам, раскладывая per_day на сутки."""
    try:
        limits = get_ctx().config.get("limits") or {}
    except Exception:  # noqa: BLE001 — до настройки data_folder конфига нет
        return False, 3
    return (
        bool(limits.get("continuous_cycle_enabled")),
        int(limits.get("continuous_cycle_gap_minutes", 3) or 3),
    )


def hh_turn_ready() -> bool:
    """Есть ли hh что отправить в свой ход 24/7: расписание, лимит, сессия."""
    return bool(
        hh_schedule.planned(
            user_data_folder() / "hh",
            hh_session,
            datetime.now(),
            hh_continuous,
            hh_room,
            turn=True,
        )
    )


def hh_turn(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
) -> None:
    """Ход hh в круге 24/7: следующая площадка ждёт, пока hh закончит."""
    folder = user_data_folder() / "hh"
    stop = stop_event or threading.Event()
    if stop.is_set():
        return
    if not hh_schedule.tick(
        folder,
        hh_session,
        datetime.now(),
        hh_letter_defaults(),
        hh_continuous,
        hh_room,
        turn=True,
    ):
        return
    # Капча и ручной запуск ход заканчивают: круг из-за них не стоит.
    while (
        hh_session.scheduled and hh_session.status(folder)["stage"] == "wait"
    ):
        if stop.wait(1):
            break
    if stop.is_set():
        hh_schedule.stop(hh_session)
        return
    state = hh_session.status(folder)
    if hh_session.scheduled and state["stage"] == "error":
        raise RuntimeError(state["error"])


hh_reply_session = HHSession(
    log="reply.log", on_event=reply_journal
)  # автоответчик чатов hh
hh_session = HHSession()


def start_replies_with_hh(ctx: AppContext) -> None:
    """Боты спрашивают сразу после отклика, поэтому запуск hh включает и
    агента чатов, если в настройках стоит «Только с чат-ботами». Только в
    момент запуска: остановленный своей кнопкой агент сам не вернётся."""
    folder = user_data_folder() / "hh"
    if (
        not hh_schedule.load(folder).get("reply")
        or not (folder / "resumes.json").exists()
        or not provider_chain.load(folder)
    ):
        return
    if "bot" not in ctx.agents:
        ctx.agents.add("bot")
        auto = getattr(ctx, "agents_auto", None)
        if auto is not None:
            auto.add("bot")
    hh_schedule.replies(folder, hh_reply_session, datetime.now())
    WAKE.set()


def hh_news(text: str) -> None:
    """Новость от работодателя: локальное уведомление на рабочем столе."""
    hh_journal.desktop_notify("CrossJob: ответ работодателя", text)


_NET_ERRORS = (
    # (признак в тексте ошибки, что сказать человеку)
    (
        ("captcha", "капч"),
        "{w} просит пройти капчу — откройте окно площадки, решите её и нажмите «Повторить»",
    ),
    # «401» только как HTTP-статус: голые цифры бывают в адресах стека (см. _ERROR_PATTERNS)
    (
        (
            "error code: 401",
            "status code 401",
            "401 unauthorized",
            "403 forbidden",
            "status code 403",
            "войдите",
        ),
        "Вход в {w} истёк — войдите заново в Настройках",
    ),
    (
        ("timed out", "timeout", "timeoutexpired"),
        "{w} отвечает слишком долго — попробуйте через минуту",
    ),
    (
        (
            "connection aborted",
            "remotedisconnected",
            "connection reset",
            "connectionerror",
            "max retries",
            "name or service not known",
            "nodename nor servname",
            "network is unreachable",
            "server closed the connection",
        ),
        "Связь с {w} оборвалась — обычно это ненадолго, нажмите «Повторить» через минуту",
    ),
)


def human_error(where: str, error: Any) -> str:
    """Техническая ошибка сети → одна понятная фраза; незнакомую оставляем как есть."""
    text = str(error)
    low = text.lower()
    for marks, say in _NET_ERRORS:
        if any(m in low for m in marks):
            return say.format(w=where)
    return text


def query_hh(command: str, value: str = "") -> Any:
    if not (user_data_folder() / "hh" / "resumes.json").exists():
        raise HTTPException(400, "Сначала подключите hh")
    try:
        return query_worker(user_data_folder() / "hh", command, value)
    except subprocess.TimeoutExpired as e:
        raise HTTPException(502, human_error("hh", "timeout")) from e
    except ValueError as e:
        raise HTTPException(502, human_error("hh", e)) from e


def hh_schedule_public(ctx: AppContext) -> dict:
    folder = Path(ctx.config["dataFolder"]) / "hh"
    data = hh_schedule.load(folder)
    return {
        "notify": bool(data.get("notify")),
        "apply": bool(data.get("apply")),
        "bump": bool(data.get("bump")),
        "reply": bool(data.get("reply")),
        "per_day": int(data.get("per_day") or 30),
        "days": hh_schedule.days(data),
        "hours": list(data.get("hours") or hh_schedule.SLOTS),
        "params": data.get("params") or {},
        "chat_farewell": data.get("chat_farewell") or "",
        "chat_bump": data.get("chat_bump") or "",
        "remind": bool(data.get("remind")),
        "replier": _replier_state(data),
    }


def _replier_state(data: dict) -> dict:
    """K4: работает ли автоответчик чатов — без чтения логов."""
    stage = hh_reply_session.status(user_data_folder() / "hh")["stage"]
    return {"stage": stage, "started": data.get("reply_started") or ""}


def hh_resumes_public(ctx: AppContext) -> tuple[bool, list[dict]]:
    path = Path(ctx.config["dataFolder"]) / "hh" / "resumes.json"
    if not path.exists():
        return False, []
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
        return True, rows if isinstance(rows, list) else []
    except (OSError, ValueError):
        return False, []
