"""После отклика агент чатов отвечает на все вопросы бота подряд, а поиск
ждёт его и только потом берёт следующую вакансию."""

import subprocess
import sys
import threading
import time
from types import SimpleNamespace

import pytest
from filelock import FileLock

from backend.platforms.headhunter import commands, reply_turn
from backend.platforms.headhunter.chat_prompt import reply_chats

BOT = {"name": "hh.ru", "isBot": True}


def _message(number, text, who="bot"):
    return {
        "id": number,
        "text": text,
        "participantId": who,
        "participantDisplay": BOT if who == "bot" else {"name": "Я"},
        "creationTime": "2026-12-25T02:30:52+03:00",
    }


def _chat(message):
    return reply_chats.ProcessingChat(
        chat_id=7,
        resume_id="r",
        current_participant_id="me",
        vacancy={"name": "Python"},
        applicant_state="",
        last_message=message,
        last_is_mine=False,
        viewed_by_me=False,
    )


def _dialog(monkeypatch, questions):
    """Бот задаёт вопросы по одному; возвращает (операция, наши ответы)."""
    monkeypatch.setattr(reply_turn.time, "sleep", lambda s: None)
    op = reply_chats.Operation
    log, answers = [_message(1, questions[0])], []

    def send(self, chat_id, text, refer_url=None):
        answers.append(text)
        log.append(_message(len(log) + 1, text, "me"))
        if len(answers) < len(questions):
            log.append(_message(len(log) + 1, questions[len(answers)]))
        return {}

    monkeypatch.setattr(op, "send_chat_message", send)
    monkeypatch.setattr(
        op,
        "process_chat",
        lambda self, chat: self.send_chat_message(
            chat.chat_id, "на: " + chat.last_message_text
        ),
    )
    monkeypatch.setattr(op, "leave_chat", lambda self, chat_id: {})
    monkeypatch.setattr(
        op, "get_open_chat_messages", lambda self, chat_id: list(log)
    )
    commands._report_replies(lambda **m: None)
    me = object.__new__(op)
    me.reply_chat_bots_only = True
    return me, log, answers


def test_all_questions_are_answered_in_one_go(monkeypatch):
    end = reply_chats.BOT_RECRUITER_ANSWER
    me, log, answers = _dialog(
        monkeypatch, ["Готовы к РФ?", "Зарплата?", "Город?", end]
    )
    me.process_chat(_chat(log[0]))
    # на прощальный автоответ hh не отвечаем
    assert answers == ["на: Готовы к РФ?", "на: Зарплата?", "на: Город?"]


def test_repeated_question_is_not_answered_in_a_loop(monkeypatch):
    me, log, answers = _dialog(monkeypatch, ["Введите число"] * 9)
    me.process_chat(_chat(log[0]))
    assert answers == ["на: Введите число"]


def test_search_does_not_wait_without_the_agent(tmp_path):
    started, said = time.monotonic(), []
    reply_turn.wait_for_replies(tmp_path, lambda: said.append(1))
    assert time.monotonic() - started < 1 and said == []
    assert not (tmp_path / "reply_now").exists()


def test_search_waits_until_the_agent_has_answered(tmp_path, monkeypatch):
    monkeypatch.setattr(reply_turn, "_FIRST_QUESTION", 0)
    passes, saved, stop = [], [], threading.Event()

    def one_pass(op):
        if stop.is_set():
            raise SystemExit
        time.sleep(0.5)  # отвечает на вопросы
        passes.append((tmp_path / "reply_now").exists())

    op = SimpleNamespace(
        loop=True,
        tool=SimpleNamespace(
            session=SimpleNamespace(close=lambda: None),
            save_cookies=lambda: saved.append(1),
        ),
    )
    agent = threading.Thread(
        target=lambda: pytest.raises(
            SystemExit, reply_turn.serve, op, one_pass, tmp_path
        )
    )
    agent.start()
    while not saved:  # первый проход окончен, агент ждёт свою минуту
        time.sleep(0.05)
    said, started = [], time.monotonic()
    reply_turn.wait_for_replies(tmp_path, lambda: said.append(1))
    assert passes == [False, True]  # проход по зову прошёл, поиск дождался
    assert said == [1] and time.monotonic() - started < 10

    stop.set()
    (tmp_path / "reply_now").touch()
    agent.join(10)
    assert not agent.is_alive()


def test_search_goes_on_when_the_agent_hangs_or_dies(tmp_path, monkeypatch):
    monkeypatch.setattr(reply_turn, "_PATIENCE", 1)
    with FileLock(str(tmp_path / "reply_agent.lock")):  # завис
        reply_turn.wait_for_replies(tmp_path)
    assert not (tmp_path / "reply_now").exists()

    # как в приложении: агент — другой процесс, и его закрыли
    monkeypatch.setattr(reply_turn, "_PATIENCE", 20)
    agent = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "import sys, time; from filelock import FileLock\n"
            "lock = FileLock(sys.argv[1]); lock.acquire(); print('ok', flush=True)\n"
            "time.sleep(30)",
            str(tmp_path / "reply_agent.lock"),
        ],
        stdout=subprocess.PIPE,
    )
    assert agent.stdout and agent.stdout.readline().strip() == b"ok"
    said = []
    threading.Timer(1, agent.kill).start()
    started = time.monotonic()
    reply_turn.wait_for_replies(tmp_path, lambda: said.append(1))
    assert said == [1] and time.monotonic() - started < 10
    agent.communicate()
