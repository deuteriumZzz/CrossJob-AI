"""Запуск агента анкет: формы на сайтах и формы из чатов."""

from __future__ import annotations

import threading
from typing import Any, Callable

from backend.api.context import AppContext
from backend.contacts.contact_book import ContactBook
from backend.outreach import forms_agent

# kind — чей заход: chat (агент чатов), site (агент анкет), "" — одна анкета
FORMS_RUN: dict[str, Any] = {
    "thread": None,
    "last": {},
    "stop": None,
    "kind": "",
}


def forms_running() -> bool:
    thread = FORMS_RUN["thread"]
    return bool(thread and thread.is_alive())


def site_forms_running() -> bool:
    return FORMS_RUN["kind"] == "site" and forms_running()


def start_forms(ctx: AppContext, only: str = "", chat: bool = False) -> None:
    """В фоне: одна анкета (only), все из чатов (chat) или все на сайтах."""
    from backend.outreach.site_forms import run_direct_forms

    stop = threading.Event()
    _start(
        lambda: run_direct_forms(ctx.config, stop, only=only, chat=chat),
        "chat" if chat else "" if only else "site",
        stop,
    )


def send_form(ctx: AppContext, link: str) -> None:
    """В фоне: отправить анкету с ответами из карточки чата."""
    from backend.outreach.site_forms import send_direct_form

    _start(lambda: send_direct_form(ctx.config, link), "", threading.Event())


def _start(
    job: Callable[[], dict[str, int]], kind: str, stop: threading.Event
) -> None:
    def work() -> None:
        try:
            FORMS_RUN["last"] = job()
        except Exception as e:  # noqa: BLE001 — показываем на доске
            FORMS_RUN["last"] = {"error": str(e)[:200]}

    FORMS_RUN["stop"] = stop
    FORMS_RUN["kind"] = kind
    FORMS_RUN["thread"] = threading.Thread(target=work, daemon=True)
    FORMS_RUN["thread"].start()


def fill_chat_forms(ctx: AppContext) -> None:
    """Агент чатов сам заполняет формы, которые прислали работодатели.
    Отправляет их по режиму анкет, как и кнопка «Заполнить с агентом»."""
    store = forms_agent.FormStore(ctx.config["outputFileDirectory"])
    if not forms_running() and forms_agent.chat_queue(store):
        start_forms(ctx, chat=True)


def fill_site_forms(ctx: AppContext) -> None:
    """Агент анкет берёт новые анкеты на сайтах компаний из Базы."""
    if forms_running():
        return
    output = ctx.config["outputFileDirectory"]
    if forms_agent.queue(
        ContactBook(output).all(), forms_agent.FormStore(output)
    ):
        start_forms(ctx)


def stop_forms(kind: str) -> None:
    """Останавливает заход только этого агента: текущая анкета
    дозаполняется, следующая не начинается."""
    if FORMS_RUN["kind"] == kind and FORMS_RUN["stop"] is not None:
        FORMS_RUN["stop"].set()
