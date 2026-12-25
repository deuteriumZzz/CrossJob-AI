"""Очередь между поиском и автоответчиком hh: это два разных процесса.

Бот работодателя задаёт вопросы сразу после отклика. Поиск зовёт
автоответчик и ждёт, пока тот ответит на всё, и только потом берёт
следующую вакансию. Общаются процессы двумя файлами в папке hh."""

from __future__ import annotations

import random
import time
from dataclasses import replace
from pathlib import Path
from typing import Any, Callable, Optional

from filelock import FileLock, Timeout

_CALL = "reply_now"  # поиск просит проверить чаты сейчас
_ALIVE = "reply_agent.lock"  # занят, пока автоответчик запущен
_PATIENCE = 300.0  # дольше поиск не ждёт
_FIRST_QUESTION = 4.0  # бот пишет через секунду-две после отклика
_NEXT_QUESTION = 3.0
_NEXT_TRIES = 4
_MAX_QUESTIONS = 30


def _agent_alive(folder: Path) -> bool:
    lock = FileLock(str(folder / _ALIVE))
    try:
        lock.acquire(timeout=0)
    except Timeout:
        return True
    lock.release()
    return False


def wait_for_replies(
    folder: Path, waiting: Callable[[], None] = lambda: None
) -> None:
    """Поиск: отдать ход автоответчику. Не запущен — не ждём."""
    if not _agent_alive(folder):
        return
    waiting()
    call = folder / _CALL
    call.touch()
    deadline = time.monotonic() + _PATIENCE
    while call.exists() and time.monotonic() < deadline:
        time.sleep(1)
        if not _agent_alive(folder):
            break
    call.unlink(missing_ok=True)


def next_question(op: Any, chat: Any) -> Optional[Any]:
    """Следующий вопрос того же бота или None, если вопросы кончились."""
    for _ in range(_NEXT_TRIES):
        time.sleep(_NEXT_QUESTION)
        messages = op.get_open_chat_messages(chat.chat_id)
        if not messages:  # в чат больше нельзя писать
            return None
        last = messages[-1]
        author = str(last.get("participantId") or "")
        if author == chat.current_participant_id:
            continue  # бот ещё не ответил
        if author == str(chat.last_message.get("participantId") or ""):
            display = chat.last_message.get("participantDisplay")
            last = {**last, "participantDisplay": display}
        if last.get("text") == chat.last_message_text:
            return None  # ответ не принят: не спорим с ботом по кругу
        following = replace(
            chat, last_message=last, last_is_mine=False, viewed_by_me=False
        )
        return following if op.is_processable(following) else None
    return None


def answer_all(op: Any, chat: Any, answer: Callable[[Any], bool]) -> None:
    """answer отвечает на один вопрос и говорит, ушло ли сообщение."""
    for _ in range(_MAX_QUESTIONS):
        if not answer(chat) or not chat.last_is_bot:
            return
        chat = next_question(op, chat)
        if chat is None:
            return


def serve(op: Any, one_pass: Callable[[Any], None], folder: Path) -> None:
    """Автоответчик: проверяет чаты раз в 60–90 с или сразу по зову."""
    loop, op.loop = op.loop, False
    call = folder / _CALL
    call.unlink(missing_ok=True)  # остался от прошлого запуска
    with FileLock(str(folder / _ALIVE), timeout=5):
        while True:
            called = call.exists()
            if called:
                time.sleep(_FIRST_QUESTION)
            # За минуту простоя hh закрывает соединение, и первый запрос
            # падал с «Connection aborted» — начинаем с нового.
            op.tool.session.close()
            one_pass(op)
            if called:
                call.unlink(missing_ok=True)
            if not loop:
                return
            op.tool.save_cookies()
            deadline = time.monotonic() + random.uniform(60, 90)
            while not call.exists() and time.monotonic() < deadline:
                time.sleep(1)
