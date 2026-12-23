"""Работа по расписанию, пока приложение открыто.

Отклики идут в дни и часы из календаря (по умолчанию семь заходов
с 9 до 21 каждый день), остальное время тишина.
Резюме поднимается каждые 4 часа. Чат-ботам отвечает reply-chats модуля
своим циклом (раз в 60–90 с) в отдельном процессе — очередь откликов он
не занимает; упал или ждёт капчу — перезапускаем не чаще раза в 30 минут.
"""

import json
import logging
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Optional

from src.hh_engine import journal as notes
from src.hh_engine.session import query_worker

logger = logging.getLogger(__name__)

SLOTS = (9, 11, 13, 15, 17, 19, 21)
_EVERY = {"bump": timedelta(hours=4)}
_COMMANDS = {"bump": {"name": "update-resumes", "args": {}}}
_REPLY = {"name": "reply-chats", "args": {"reply_chat_bots_only": True}}
_REPLY_RETRY = timedelta(minutes=30)


def load(config_dir: Path) -> dict[str, Any]:
    path = config_dir / "schedule.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def save(config_dir: Path, data: dict[str, Any]) -> None:
    config_dir.mkdir(parents=True, exist_ok=True)
    (config_dir / "schedule.json").write_text(
        json.dumps(data, ensure_ascii=False), encoding="utf-8"
    )


def batch(per_day: int, slot: int, n: int = len(SLOTS)) -> int:
    """Сколько откликов в этом заходе; за день выходит ровно per_day."""
    return per_day * (slot + 1) // n - per_day * slot // n


def hours(data: dict[str, Any]) -> tuple[int, ...]:
    """Часы заходов из календаря (по умолчанию семь с 9 до 21)."""
    return tuple(sorted({h for h in data.get("hours") or SLOTS if 0 <= h < 24}))


def _slot(data: dict[str, Any], now: datetime) -> Optional[int]:
    """Номер захода, который идёт сейчас; опоздание до двух часов догоняем."""
    days = data.get("days")
    if days is not None and now.weekday() not in days:
        return None
    at = hours(data)
    passed = [i for i, h in enumerate(at) if now.hour >= h]
    if not passed or now.hour - at[passed[-1]] >= 2:
        return None
    return passed[-1]


def _continuous_slot(now: datetime, gap_minutes: int) -> int:
    gap = max(1, int(gap_minutes or 3))
    return min((now.hour * 60 + now.minute) // gap, max(0, (24 * 60) // gap - 1))


def due(
    data: dict[str, Any],
    now: datetime,
    continuous: bool = False,
    gap_minutes: int = 3,
) -> Optional[tuple[str, int]]:
    """Что пора делать: (задача, число откликов) или None."""
    for name, period in _EVERY.items():
        last = data.get(f"last_{name}")
        if data.get(name) and (
            not last or now - datetime.fromisoformat(last) >= period
        ):
            return name, 0
    if continuous:
        # 24/7-цикл: дни и часы не важны, но дневной лимит per_day
        # раскладываем на весь день шагом gap_minutes — ночью тоже идут
        # отклики, просто реже, если лимит небольшой.
        if not data.get("apply"):
            return None
        gap = max(1, int(gap_minutes or 3))
        slot = _continuous_slot(now, gap)
        if data.get("last_slot") == f"{now:%Y-%m-%d}/{slot}":
            return None
        per_day = int(data.get("per_day") or 0)
        turns = max(1, (24 * 60) // gap)
        limit = batch(per_day, slot, turns)
        return ("apply", limit) if limit else None
    slot = _slot(data, now)
    if not data.get("apply") or slot is None:
        return None
    if data.get("last_slot") == f"{now:%Y-%m-%d}/{slot}":
        return None
    per_day = int(data.get("per_day") or 0)
    limit = batch(per_day, slot, len(hours(data)))
    return ("apply", limit) if limit else None


def watch(config_dir: Path, data: dict[str, Any], now: datetime, send) -> None:
    """Раз в полчаса смотрит чаты и сообщает о новом от работодателей."""
    last = data.get("last_watch")
    if not data.get("notify") or not (config_dir / "resumes.json").exists():
        return
    if last and now - datetime.fromisoformat(last) < timedelta(minutes=30):
        return
    data["last_watch"] = now.isoformat()
    save(config_dir, data)
    request = json.dumps({"action": "list"})
    try:
        items = query_worker(config_dir, "chat", request)["items"]
    except Exception as ex:
        if "captcha" in str(ex).lower() or "капч" in str(ex).lower():
            send("hh просит капчу: откройте приложение и нажмите «Откликаться»")
        raise
    texts, data["seen"] = notes.news(items, data.get("seen", ""))
    save(config_dir, data)
    for text in texts[:5]:
        send(text)


def tick(
    config_dir: Path,
    session: Any,
    now: datetime,
    extra: Optional[dict] = None,
    continuous: Optional[Callable[[], tuple[bool, int]]] = None,
) -> Optional[str]:
    data = load(config_dir)
    continuous_on, gap_minutes = continuous() if continuous else (False, 3)
    task = due(data, now, bool(continuous_on), int(gap_minutes or 3))
    if not task or not (config_dir / "resumes.json").exists():
        return None
    # не перебиваем то, что пользователь запустил сам
    if session.status(config_dir)["stage"] not in ("idle", "done", "error"):
        return None
    name, limit = task
    if name == "apply":
        slot = (
            _continuous_slot(now, int(gap_minutes or 3))
            if continuous_on
            else _slot(data, now)
        )
        data["last_slot"] = f"{now:%Y-%m-%d}/{slot}"
        save(config_dir, data)  # до запуска: дважды не отправим
        # extra — значения из общего конфига, которых ещё нет в сохранённых
        # параметрах (стиль письма до первого сохранения в интерфейсе).
        # Сохранённые параметры главнее: они и есть выбор пользователя.
        session.search(
            config_dir,
            {**(extra or {}), **data.get("params", {}), "send": True, "limit": limit},
        )
    else:
        data[f"last_{name}"] = now.isoformat()
        save(config_dir, data)
        session.run(config_dir, {**_COMMANDS[name], "confirm": True})
    return name


def replies(config_dir: Path, replier: Any, now: datetime) -> None:
    """Держит запущенным reply-chats модуля, пока включено «Отвечать ботам»."""
    data = load(config_dir)
    stage = replier.status(config_dir)["stage"]
    if not data.get("reply") or not (config_dir / "resumes.json").exists():
        if stage != "idle":
            replier.cancel()
        return
    if stage == "wait":  # цикл модуля работает
        return
    last = data.get("reply_started")
    # пауза — только после сбоя в этом запуске приложения; после перезапуска стартуем сразу
    if getattr(replier, "_cj_started", False) and last and now - datetime.fromisoformat(last) < _REPLY_RETRY:
        if stage != "idle":
            replier.cancel()  # капча или сбой: ждать ответа некому
        return
    data["reply_started"] = now.isoformat()
    save(config_dir, data)
    replier._cj_started = True
    replier.run(config_dir, {**_REPLY, "remind": bool(data.get("remind"))})


def start(
    config_dir: Path,
    session: Any,
    send,
    replier: Any = None,
    extra: Optional[Callable[[], dict]] = None,
    continuous: Optional[Callable[[], tuple[bool, int]]] = None,
) -> None:
    def loop() -> None:
        while True:
            time.sleep(60)
            try:
                if replier is not None:
                    replies(config_dir, replier, datetime.now())
                tick(
                    config_dir,
                    session,
                    datetime.now(),
                    extra() if extra else None,
                    continuous,
                )
                watch(config_dir, load(config_dir), datetime.now(), send)
            except Exception as e:  # noqa: BLE001 — тикер не должен падать
                logger.warning(f"Расписание hh: {e}")

    threading.Thread(target=loop, name="hh-schedule", daemon=True).start()
