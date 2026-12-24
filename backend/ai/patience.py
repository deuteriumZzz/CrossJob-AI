"""Ждать ИИ, а не терять вакансию: у бесплатных сетей есть лимит запросов
в минуту, и иногда они молчат. hh ждёт так же — см. provider_chain."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import TypeVar

from backend.core.logging import logger

T = TypeVar("T")

# Минутный лимит за эти паузы точно сбрасывается.
WAITS: tuple[float, ...] = (5, 20, 40, 60)
# Сеть может молчать по минуте на попытку: дольше одну вакансию не ждём.
WAIT_LIMIT_SECONDS = 300
# Два отказа подряд — ИИ лежит: дальше отвечаем сразу. Иначе список из 244
# вакансий занимал демон 3+ часа (2026-11-01). Один отказ не в счёт:
# сломаться могла одна странная вакансия.
# ponytail: один счётчик на процесс, без учёта провайдера
DOWN_AFTER = 2
DOWN_SECONDS = 600
_failed = 0
_down_until = 0.0


class AiUnavailable(RuntimeError):
    """ИИ так и не ответил: решение отложить, а не считать отказом."""


def reset() -> None:
    global _failed, _down_until
    _failed, _down_until = 0, 0.0


def patiently(call: Callable[[], T | None], what: str) -> T:
    """Ответ ИИ; на сбой или пустой ответ ждём и повторяем (WAITS)."""
    global _failed, _down_until
    if time.monotonic() < _down_until:
        raise AiUnavailable("ИИ не отвечает, попробую позже")
    started = time.monotonic()
    error: Exception | None = None
    for pause in (*WAITS, None):
        try:
            result = call()
            if result is not None:
                reset()
                return result
        except Exception as e:  # у каждого провайдера свои ошибки
            error = e
        if pause is None or (
            time.monotonic() - started + pause > WAIT_LIMIT_SECONDS
        ):
            break
        logger.info(
            f"{what}: ИИ не ответил ({error or 'пустой ответ'}), "
            f"жду {pause:.0f} с и пробую снова"
        )
        time.sleep(pause)
    _failed += 1
    if _failed >= DOWN_AFTER:
        _down_until = time.monotonic() + DOWN_SECONDS
    raise AiUnavailable(f"ИИ не ответил: {error or 'пустой ответ'}") from error
