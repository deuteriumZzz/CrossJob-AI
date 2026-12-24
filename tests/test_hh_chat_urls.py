"""Адрес чатов hh запоминается: лишние загрузки страниц ведут к капче."""

import pytest

from backend.platforms.headhunter import chats


class Op:
    loads = 0

    def __getattr__(self, name):
        if name not in ("chat_url", "chat_page_url"):
            raise AttributeError(name)
        Op.loads += 1
        value = f"https://chat.test/{name}"
        setattr(self, name, value)
        return value


def test_pages_are_loaded_once_and_again_after_failure(tmp_path, monkeypatch):
    monkeypatch.setattr(chats, "_bare", lambda tool: Op())
    Op.loads = 0

    def ask(op):
        return op.chat_url, op.chat_page_url

    first = chats._read(None, str(tmp_path), ask)
    assert Op.loads == 2
    assert chats._read(None, str(tmp_path), ask) == first
    assert Op.loads == 2  # адрес взят из файла

    tries = []

    def stale(op):
        tries.append(1)
        if len(tries) == 1:
            raise ValueError("404")
        return ask(op)

    assert chats._read(None, str(tmp_path), stale) == first
    assert Op.loads == 4  # узнали заново

    def broken(op):
        raise ValueError("капча")

    with pytest.raises(ValueError):
        chats._read(None, str(tmp_path), broken)
