from __future__ import annotations

import inspect
import shutil
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Mapping, Optional

from backend.core.config import (
    APPLICATION_RETENTION_DAYS,
    COVER_LETTER_RETENTION_DAYS,
)
from backend.core.logging import logger
from backend.core.pause import ALWAYS_ON as PAUSE_ALWAYS_ON
from backend.core.pause import is_paused
from backend.jobs.applied_log import AppliedLog
from backend.scheduling.state import (
    get_idle_streak,
    get_next_run,
    load_state,
    record_run_result,
)

DEFAULT_INTERVAL_HOURS = 3
MIN_FREE_DISK_BYTES = 2 * 1024**3
DEFER_TO_NEXT_TURN = object()

# Площадки, участвующие в "постоянном цикле" (limits.continuous_cycle_enabled)
# — реальный поиск+отклик на job-бордах. telegram — свой живой шлюз
# (посты приходят в момент публикации, ему это не нужно), direct —
# email-рассылка со своим тёмпом (mail_guard), не годится под общий
# 3-минутный круг.
CONTINUOUS_CYCLE_SOURCES = {
    "headhunter",
    "geekjob",
    "getmatch",
    "linkedin",
    "habr_career",
    "avito",
    # Чат HH (автоответ, досылка письма, напоминания) — свой ход в том
    # же круге, после площадок, а не прицеп к каждому ходу HH и не
    # отдельный часовой таймер.
    "check_hh_replies",
}


# Порядок площадок в круге 24/7: он же — номера в интерфейсе.
CYCLE_ORDER = (
    "headhunter",
    "habr_career",
    "linkedin",
    "avito",
    "geekjob",
    "getmatch",
)
_RING = (*CYCLE_ORDER, "check_hh_replies")


def next_in_circle(names: list[str], last: Optional[str]) -> Optional[str]:
    """Чей ход: ближайший по кругу после того, кто ходил последним. Никто не
    ждёт дольше одного круга, даже если первый в списке готов всегда."""
    start = _RING.index(last) + 1 if last in _RING else 0
    ring = [n for n in names if n in _RING]
    return min(
        ring, key=lambda n: (_RING.index(n) - start) % len(_RING), default=None
    )


# Предохранитель от зависания: ход площадки в постоянном цикле мягко
# останавливается (через stop_event) по истечении этого времени.
TURN_TIME_LIMIT_SECONDS: Optional[int] = (
    None  # без лимита: первый заход долгий
)


def _idle_interval_hours(gap_hours: float, idle_streak: int) -> float:
    # Замедление «пусто → реже заглядываем» отключено: бот должен идти
    # дальше и сканировать, а не ждать (вместе с неглубокой выдачей это
    # давало часы простоя 8–9.10). Таблица IDLE_BACKOFF_* оставлена на случай
    # возврата.
    return gap_hours


# Как часто проверять ответы, если в настройках не задано: ответы HR —
# чаще, чем поиск вакансий.
CHECK_INTERVAL_HOURS = {
    "check_telegram_replies": 0.5,
    "check_email_replies": 1,
    "check_hh_replies": 1,
}


class Scheduler:
    """Встроенный планировщик вместо внешнего cron — сам решает,
    когда запускать каждый источник, по schedule_enabled/
    interval_hours в его блоке work_preferences.yaml. Источники сами
    себе ловят PlatformBlockedError через block_detection.py и просто
    молча return'ятся при кулдауне — сюда долетают только реальные
    сбои (сеть, авторизация, баги)."""

    def __init__(
        self,
        source_map: Mapping[str, Callable[..., Any]],
        parameters: dict,
        llm_api_key: str,
        output_folder: Path,
        now_fn: Callable[[], datetime] = datetime.now,
        stop_event: Optional[threading.Event] = None,
        ready: Callable[[str], Optional[bool]] = lambda name: None,
    ):
        self.source_map: Mapping[str, Callable[..., Any]] = source_map
        self.parameters = parameters
        self.llm_api_key = llm_api_key
        self.output_folder = output_folder
        self.now_fn = now_fn
        self.stop_event = stop_event or threading.Event()
        self._turn_stop: Optional[threading.Event] = None
        # Какой источник ходит прямо сейчас — для Главной (сцена площадки, 24/7)
        self.current: Optional[dict] = None
        # Может ли источник идти сейчас; None — решают настройки площадки.
        self.ready = ready
        ran = {
            n: str(e.get("last_run"))
            for n, e in load_state(output_folder).items()
            if n in _RING and e.get("last_run")
        }
        self.last_turn = max(ran, key=lambda n: ran[n], default=None)
        self._telegram_watcher: Optional[threading.Thread] = None
        self._gateway_failures = 0
        self._gateway_last_try = 0.0
        self._gateway_alerted = 0.0
        self._disk_checked = 0.0
        self._disk_alerted = 0.0
        self._error_alerted: dict[str, float] = {}

    def due_sources(self, by_time: bool = True) -> list[str]:
        # «Пауза на всё»: от вашего имени ничего не уходит, но ответы HR
        # читаются (см. backend/core/pause.py).
        paused_all = is_paused(self.output_folder)
        due = []
        for name in self.source_map:
            if paused_all and name not in PAUSE_ALWAYS_ON:
                continue
            source_config = self.parameters.get(name) or {}
            # Постоянный Telegram-шлюз сам получает каждый новый пост.
            # Пока его поток жив, плановый search_telegram открыл бы
            # второй Telethon-клиент к той же SQLite-сессии. Если шлюз
            # не смог стартовать или уже остановился, поиск остаётся
            # fallback-ом и не пропадает молча.
            if (
                name == "telegram"
                and self._telegram_watcher is not None
                and self._telegram_watcher.is_alive()
            ):
                continue
            # Проверки ответов (check_*) — не площадки, а часть своих каналов:
            # включены по умолчанию и сами ничего не делают, пока канал
            # (Gmail, Telegram, бот) не подключён. Выключить — явным false.
            # hh открывает браузер — только если сама площадка в расписании.
            enabled_by_default = name.startswith("check_") and (
                name != "check_hh_replies"
                or bool(
                    (self.parameters.get("headhunter") or {}).get(
                        "schedule_enabled"
                    )
                )
            )
            enabled = source_config.get("schedule_enabled", enabled_by_default)
            # В постоянном цикле чат HH — часть хода HH по кругу и следует
            # галочке самого HH (как раньше прицеп к его ходу), а не своей.
            if name == "check_hh_replies" and self._continuous():
                enabled = bool(
                    (self.parameters.get("headhunter") or {}).get(
                        "schedule_enabled"
                    )
                )
            ready = self.ready(name)
            if not (enabled if ready is None else ready):
                continue
            if not by_time:
                due.append(name)
                continue
            next_run = get_next_run(self.output_folder, name)
            if next_run is None or next_run <= self.now_fn():
                due.append(name)
        return due

    def _seen_count(self, name: str) -> int:
        return len(
            AppliedLog(self.output_folder / "applied_log.json").seen_ids(name)
        )

    def _call_source(self, name: str, platform_turn: bool) -> Any:
        """Запуск источника; источник со stop_event получает его, и он сам
        срабатывает через TURN_TIME_LIMIT_SECONDS."""
        fn = self.source_map[name]
        # Настройки писем — глобальные для модуля откликов (cover_letter.py),
        # выставляем перед каждым ходом из limits.
        from backend.resume.cover_letter import set_cover_letter_options

        set_cover_letter_options(self.parameters.get("limits") or {})
        from backend.jobs.fit_scoring import set_selection_rules

        set_selection_rules(
            (self.parameters.get("limits") or {}).get("selection_rules", "")
        )
        # Предохранитель на 40 минут — у каждого источника, который умеет
        # останавливаться (stop_event): и у площадок круга, и у сборщиков
        # Базы, которым раньше он не включался.
        if "stop_event" not in inspect.signature(fn).parameters:
            return fn(self.parameters, self.llm_api_key)
        stop = (
            self.stop_event
            if TURN_TIME_LIMIT_SECONDS is None
            else threading.Event()
        )
        self._turn_stop = stop
        if self.stop_event.is_set():  # остановили, пока ход готовился
            stop.set()
        timer = None
        if TURN_TIME_LIMIT_SECONDS:
            timer = threading.Timer(TURN_TIME_LIMIT_SECONDS, stop.set)
            timer.daemon = True
            timer.start()
        try:
            return fn(self.parameters, self.llm_api_key, stop_event=stop)
        finally:
            if timer is not None:
                timer.cancel()

    def _supervise_gateway(self) -> None:
        """Шлюз Telegram сам поднимается, если поток умер (раньше он жил и
        гас только вместе с планировщиком). Не чаще раза в 30 секунд; после
        3 неудач подряд предупреждение в лог (не чаще раза в час)."""
        from backend.outreach.telegram_watcher import start_telegram_watcher
        from backend.platforms.telegram.gateway import active_watcher

        if not (self.parameters.get("telegram") or {}).get("watch_enabled"):
            return
        w = self._telegram_watcher
        if (w is not None and w.is_alive()) or active_watcher() is not None:
            self._gateway_failures = 0
            return
        now = self.now_fn().timestamp()
        if now - self._gateway_last_try < 30:
            return
        self._gateway_last_try = now
        try:
            started = start_telegram_watcher(self.parameters, self.llm_api_key)
            if started is not None:  # None — уже работает, подключается
                self._telegram_watcher = started
                logger.info("Telegram-шлюз перезапущен надзором.")
        except Exception as e:
            self._gateway_failures += 1
            logger.warning(f"Telegram-шлюз не поднялся: {e}")
            if (
                self._gateway_failures >= 3
                and now - self._gateway_alerted > 3600
            ):
                self._gateway_alerted = now
                logger.error(
                    f"Telegram-шлюз не поднимается: {self._gateway_failures} "
                    "неудачных попыток подряд."
                )

    def _check_disk_space(self) -> None:
        """Раз в час проверяет свободное место: при <2 ГБ — предупреждение
        в лог не чаще раза в сутки (на 2.10 нехватка места молча роняла
        Telegram-шлюз)."""
        now = self.now_fn().timestamp()
        if now - self._disk_checked < 3600:
            return
        self._disk_checked = now
        try:
            free = shutil.disk_usage(self.output_folder).free
        except OSError:
            return
        if free < MIN_FREE_DISK_BYTES and now - self._disk_alerted > 86400:
            self._disk_alerted = now
            logger.warning(
                f"Мало свободного места: {free // (1024 ** 3)} ГБ — "
                "рекомендуется освободить диск."
            )

    def _check_shared_errors(self) -> None:
        """Одна и та же ошибка у трёх и более площадок за последние 3 часа —
        значит, ломается общее (ключ ИИ, браузер, сеть), а не одна площадка:
        предупреждение в лог не чаще раза в сутки на такую ошибку."""
        now = self.now_fn()
        since = now - timedelta(hours=3)
        by_error: dict[str, list[str]] = {}
        for name, entry in load_state(self.output_folder).items():
            if entry.get("status") != "error" or not entry.get("last_error"):
                continue
            try:
                last = datetime.fromisoformat(entry.get("last_run") or "")
            except ValueError:
                continue
            if last.tzinfo is None and since.tzinfo is not None:
                last = last.astimezone()
            if last < since:
                continue
            key = " ".join(str(entry["last_error"]).split())[:80]
            by_error.setdefault(key, []).append(name)
        for key, names in by_error.items():
            stamp = now.timestamp()
            if (
                len(names) >= 3
                and stamp - self._error_alerted.get(key, 0.0) > 86400
            ):
                self._error_alerted[key] = stamp
                logger.warning(
                    f"Одна и та же ошибка у {len(names)} площадок за 3 часа "
                    f"({', '.join(names)}): {key}"
                )

    def _continuous(self) -> bool:
        limits = self.parameters.get("limits") or {}
        return bool(limits.get("continuous_cycle_enabled"))

    def run_once(self) -> None:
        from backend.core.backup import daily_backup

        daily_backup(self.output_folder)
        limits = self.parameters.get("limits") or {}
        continuous = self._continuous()
        gap_hours = (
            max(1, int(limits.get("continuous_cycle_gap_minutes", 3))) / 60
        )

        due = self.due_sources()
        if continuous:
            # За один тик ходит одна площадка: следующая по кругу после
            # прошлой (не первая в списке: прогон HH длиннее gap, и к его
            # концу HH снова готов — getmatch/linkedin/habr так не
            # запускались 4 дня). Остальные check_*-задачи (ответы HR в
            # почте/Telegram и т.п.) в круг не входят — идут своим чередом.
            turn = next_in_circle(due, self.last_turn)
            due_rest = [n for n in due if n not in CONTINUOUS_CYCLE_SOURCES]
            # Сначала быстрые check_*, затем ход площадки (отклики — главное),
            # и только потом сборщики контактов (сайты\n            # компаний): их полный проход долгий (9.10: источник без лимита
            # занял очередь, и ни одна площадка не стартовала 13 минут).
            checks = [n for n in due_rest if n.startswith("check_")]
            collectors = [n for n in due_rest if not n.startswith("check_")]
            due = checks + ([turn] if turn else []) + collectors

        try:
            self._run_due(due, continuous, gap_hours)
        finally:
            self.current = None

        self._purge_old_cover_letters()
        self._purge_old_applications()

    def _run_due(self, due: list, continuous: bool, gap_hours: float) -> None:
        for name in due:
            if self.stop_event.is_set():
                return
            self.current = None
            run_at = self.now_fn()
            interval_hours = (
                gap_hours
                if continuous and name in CONTINUOUS_CYCLE_SOURCES
                else (self.parameters.get(name) or {}).get(
                    "interval_hours",
                    CHECK_INTERVAL_HOURS.get(name, DEFAULT_INTERVAL_HOURS),
                )
            )
            next_run = run_at + timedelta(hours=interval_hours)
            platform_turn = (
                continuous
                and name in CONTINUOUS_CYCLE_SOURCES
                and name != "check_hh_replies"
            )
            seen_before = self._seen_count(name) if platform_turn else 0
            if name in _RING:
                self.last_turn = name
            logger.info(f"[scheduler] ход: {name}")
            self.current = {
                "source": name,
                "since": run_at.isoformat(),
                "cycle": platform_turn,
            }
            try:
                result = self._call_source(name, platform_turn)
            except Exception as e:
                logger.exception(f"[scheduler] {name} failed: {e}")
                record_run_result(
                    self.output_folder,
                    name,
                    "error",
                    next_run,
                    run_at,
                    error=str(e),
                )
                continue
            if result is DEFER_TO_NEXT_TURN:
                # The manual captcha window has ended. Requeue from the
                # end of this turn so older due platforms go first.
                next_run = self.now_fn() + timedelta(hours=interval_hours)
                record_run_result(
                    self.output_folder, name, "blocked", next_run, run_at
                )
                continue
            idle_streak: Optional[int] = None
            if platform_turn:
                idle_streak = (
                    get_idle_streak(self.output_folder, name) + 1
                    if self._seen_count(name) == seen_before
                    else 0
                )
                interval_hours = _idle_interval_hours(gap_hours, idle_streak)
            next_run = run_at + timedelta(hours=interval_hours)
            record_run_result(
                self.output_folder,
                name,
                "ok",
                next_run,
                run_at,
                idle_streak=idle_streak,
            )

    def _purge_old_cover_letters(self) -> None:
        retention_days = int(
            (self.parameters.get("limits") or {}).get(
                "cover_letter_retention_days", COVER_LETTER_RETENTION_DAYS
            )
        )
        applied_log = AppliedLog(self.output_folder / "applied_log.json")
        purged = applied_log.purge_old_cover_letters(retention_days)
        if purged:
            logger.info(
                f"Cover letter cleanup: cleared {purged} letter(s) older "
                f"than {retention_days}d."
            )

    def _purge_old_applications(self) -> None:
        retention_days = int(
            (self.parameters.get("limits") or {}).get(
                "application_retention_days", APPLICATION_RETENTION_DAYS
            )
        )
        applied_log = AppliedLog(self.output_folder / "applied_log.json")
        removed = applied_log.purge_old_applications(retention_days)
        if removed:
            logger.info(
                f"Application history cleanup: removed {removed} "
                f"record(s) older than {retention_days}d."
            )

    def stop(self) -> None:
        """Останавливает и идущий ход: площадка закончит текущий отклик и
        следующий не начнёт."""
        self.stop_event.set()
        if self._turn_stop is not None:
            self._turn_stop.set()

    def run_forever(self, tick_seconds: int = 30) -> None:
        from backend.outreach.telegram_watcher import start_telegram_watcher

        logger.info("Scheduler started.")
        # Постоянный шлюз Telegram (telegram.watch_enabled) живёт, пока
        # живёт демон: новые посты каналов приходят сразу, без расписания.
        try:
            watcher = start_telegram_watcher(self.parameters, self.llm_api_key)
        except Exception as e:
            logger.warning(f"Telegram-шлюз не запустился: {e}")
            watcher = None
        self._telegram_watcher = watcher
        try:
            while not self.stop_event.is_set():
                # Неожиданная ошибка одного тика не должна останавливать
                # демон: вместе с ним гасло и постоянное соединение с
                # Telegram (живьём 3–7 октября шлюз «обрывался» именно так).
                try:
                    self.run_once()
                except Exception as e:
                    logger.exception(f"[scheduler] тик упал, продолжаю: {e}")
                self._supervise_gateway()
                self._check_disk_space()
                self._check_shared_errors()
                self.stop_event.wait(tick_seconds)
        finally:
            # Только запущенный здесь: парсер приложения собирает и дальше.
            if self._telegram_watcher is not None:
                self._telegram_watcher.stop()
            self._telegram_watcher = None
            logger.info("Scheduler stopped.")
