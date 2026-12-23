"""K1/K2: автоответчик чатов hh не напоминает людям о себе без спроса
и не отказывается от анкет."""
from types import SimpleNamespace

from hh_applicant_tool.operations import reply_chats

from src.hh_engine import ai_config, commands  # noqa: F401 — ai_config подменяет промпт


def test_forms_are_promised_not_refused():
    assert "нет времени" not in reply_chats.DEFAULT_SYSTEM_PROMPT
    assert "заполнишь в ближайшее время" in reply_chats.DEFAULT_SYSTEM_PROMPT


def test_no_reminders_skips_chats_where_i_wrote_last(monkeypatch):
    calls = []
    monkeypatch.setattr(reply_chats.Operation, "is_processable", lambda self, chat: calls.append(chat) or True)
    commands._no_reminders()
    commands._no_reminders()  # второй раз не оборачивает ещё раз
    op = object.__new__(reply_chats.Operation)
    assert reply_chats.Operation.is_processable(op, SimpleNamespace(last_is_mine=True)) is False
    assert reply_chats.Operation.is_processable(op, SimpleNamespace(last_is_mine=False)) is True
    assert len(calls) == 1
