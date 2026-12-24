"""Итоги прогона площадки: воронка отбора и её здоровье."""

import json
from datetime import datetime
from pathlib import Path
from typing import Optional

from backend.core.file_lock import state_file_lock
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog

FUNNEL_HEALTH_FILE = ".funnel_health.json"
# ponytail: пороги подобраны на глаз (не A/B-тестировались) — 5 подряд
# пустых поисков и 3 подряд прогона, где отклики шли (dry_run>0), но
# ни один не подтвердился (applied=0), пока auto_apply включён. Второе
# — сильнее сигнализирует о реальной поломке (не "вакансий сегодня
# нет", а "сайт поменялся, клик перестал находить кнопку"), поэтому
# порог ниже.
FUNNEL_ZERO_FOUND_THRESHOLD = 5
FUNNEL_STUCK_THRESHOLD = 3


def _update_funnel_health(
    parameters: dict, source: str, found: int, applied: int, dry_run: int
) -> None:
    """Самоконтроль: если площадка много прогонов подряд либо вообще
    ничего не находит (сломался поиск/вёрстка), либо пытается
    откликаться и каждый раз проваливается (сломалась кнопка отклика),
    шлём один алерт вместо того, чтобы это тихо копилось в логах,
    которые никто не читает каждый день."""
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        return
    path = Path(output_folder) / FUNNEL_HEALTH_FILE
    with state_file_lock(path):
        try:
            health = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            health = {}
        state = health.get(source) or {
            "zero_found_streak": 0,
            "stuck_streak": 0,
            "found_alerted": False,
            "stuck_alerted": False,
        }

        if found == 0:
            state["zero_found_streak"] += 1
        else:
            state["zero_found_streak"] = 0
            state["found_alerted"] = False

        auto_apply = bool((parameters.get(source) or {}).get("auto_apply"))
        if auto_apply and found > 0 and dry_run > 0 and applied == 0:
            state["stuck_streak"] += 1
        else:
            state["stuck_streak"] = 0
            state["stuck_alerted"] = False

        should_alert_found = (
            state["zero_found_streak"] >= FUNNEL_ZERO_FOUND_THRESHOLD
            and not state["found_alerted"]
        )
        should_alert_stuck = (
            state["stuck_streak"] >= FUNNEL_STUCK_THRESHOLD
            and not state["stuck_alerted"]
        )
        if should_alert_found:
            state["found_alerted"] = True
        if should_alert_stuck:
            state["stuck_alerted"] = True

        health[source] = state
        path.write_text(json.dumps(health, ensure_ascii=False), "utf-8")

    if should_alert_found:
        logger.warning(
            f"{source}: 0 вакансий найдено {state['zero_found_streak']} "
            "прогонов подряд — возможно, площадка поменяла вёрстку или "
            "заблокировала поиск."
        )
    if should_alert_stuck:
        logger.warning(
            f"{source}: {state['stuck_streak']} прогонов подряд вакансии "
            "находятся, но ни один отклик не подтвердился (все — "
            "dry-run) — похоже, кнопка отклика перестала находиться."
        )


def log_funnel_summary(
    source: str,
    applied_log: AppliedLog,
    found: int,
    already_seen: int,
    run_start: datetime,
    parameters: Optional[dict] = None,
) -> None:
    """Сводка воронки отбора за прогон: сколько вакансий вообще нашли,
    сколько из них уже видели раньше (в LLM не пошли), сколько отсеял
    fit score, и сколько дошло до отклика/dry-run — чтобы по логам
    было видно настоящее узкое место (нехватка новых вакансий,
    слишком строгий порог score и т.д.), а не гадать по глубине
    пагинации. parameters — опционален только для обратной
    совместимости старых вызовов без самоконтроля (см.
    _update_funnel_health); без него алерты по этой площадке просто не
    считаются."""
    new_entries = applied_log.entries_since(source, run_start)
    low_fit = sum(1 for e in new_entries if e["status"] == "skipped_low_fit")
    easy_apply_failed = sum(
        1 for e in new_entries if e["status"] == "skipped_easy_apply_failed"
    )
    applied = sum(1 for e in new_entries if e["status"] == "applied")
    dry_run = sum(1 for e in new_entries if e["status"] == "dry_run")
    easy_apply_failed_part = (
        f" easy_apply_failed={easy_apply_failed}" if easy_apply_failed else ""
    )
    logger.info(
        f"[{source}] funnel: found={found} already_seen={already_seen} "
        f"low_fit={low_fit} applied={applied} dry_run={dry_run}"
        f"{easy_apply_failed_part}"
    )
    if parameters is not None:
        _record_last_run_summary(
            parameters, source, found, low_fit, applied, dry_run
        )
        _update_funnel_health(parameters, source, found, applied, dry_run)


LAST_RUNS_FILE = ".last_run_summary.json"


def _record_last_run_summary(
    parameters: dict,
    source: str,
    new: int,
    low_fit: int,
    applied: int,
    dry_run: int,
) -> None:
    """Итог последнего захода площадки — для карточки в интерфейсе: заход
    без новых вакансий ничего не пишет в журнал и выглядит как простой
    («новых 0» — это не поломка, а «всё уже просмотрено»)."""
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        return
    path = Path(output_folder) / LAST_RUNS_FILE
    with state_file_lock(path):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        data[source] = {
            "at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "new": new,
            "low_fit": low_fit,
            "applied": applied,
            "dry_run": dry_run,
        }
        path.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
