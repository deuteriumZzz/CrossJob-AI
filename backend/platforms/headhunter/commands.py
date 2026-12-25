"""Запуск команд hh-applicant-tool из интерфейса (выход, очистка откликов).

Параметры сверяются с argparse самого модуля: чужие ключи отбрасываются.
"""

from __future__ import annotations

import argparse
import builtins
import contextlib
import io
import re
from pathlib import Path
from typing import Any, Callable, cast

from hh_applicant_tool.tool import HHApplicantTool

from backend.ai import provider_chain
from backend.platforms.headhunter import (
    candidate_profile,
    own_data,
    reply_turn,
)
from backend.platforms.headhunter.chat_prompt import reply_chats

_HIDDEN = {"help", "version", "config_dir", "manual_captcha"}
_ANSI = re.compile(r"\x1b\[[0-9;]*m")


def _kind(action: argparse.Action) -> str:
    if isinstance(action, argparse.BooleanOptionalAction):
        return "bool"
    if action.nargs == 0:
        return "flag"
    if action.nargs in ("+", "*") or type(action).__name__ == "_AppendAction":
        return "list"
    return "choice" if action.choices else "text"


def _parsers() -> tuple[list[argparse.Action], dict[str, Any]]:
    """(общие параметры, {имя команды: её парсер})."""
    parser = HHApplicantTool()._create_parser()
    actions = parser._actions
    sub = next(a for a in actions if isinstance(a, argparse._SubParsersAction))
    commands: dict[str, Any] = {}
    seen: set[int] = set()
    for name, command in cast(dict[str, Any], sub.choices).items():
        if id(command) not in seen:  # псевдонимы команд идут следом
            seen.add(id(command))
            commands[name] = command
    common = [a for a in actions if a is not sub and a.dest not in _HIDDEN]
    return common, commands


def _argv(
    actions: list[argparse.Action], values: dict[str, Any]
) -> tuple[list[str], list[str]]:
    """Значения формы -> (флаги, позиционные). Чужие ключи отбрасываются."""
    flags: list[str] = []
    positional: list[str] = []
    for action in actions:
        value = values.get(action.dest)
        if action.dest in _HIDDEN or value in (None, "", []):
            continue
        kind, flag = _kind(action), next(iter(action.option_strings), "")
        if kind == "flag":
            if value is True:
                flags.append(flag)
        elif kind == "bool":
            no = next(
                f for f in action.option_strings if f.startswith("--no-")
            )
            flags.append(flag if value is True else no)
        elif kind == "list":
            sep = r"\n+" if not flag else r"[\s,]+"
            items = [i for i in re.split(sep, str(value).strip()) if i]
            if any(i.startswith("-") for i in items):
                raise ValueError(f"{action.dest}: значение начинается с «-»")
            if flag:
                flags += [flag, *items]
            else:
                positional += items
        elif not flag:
            positional.append(str(value))
        elif flag.startswith("--"):
            flags.append(f"{flag}={value}")
        else:
            flags.append(f"{flag}{value}")
    return flags, positional


class _Lines(io.TextIOBase):
    """Всё, что модуль печатает, построчно уходит в интерфейс."""

    def __init__(self, emit: Callable[..., None]) -> None:
        self.emit, self.rest = emit, ""

    def write(self, text: str) -> int:
        *lines, self.rest = (self.rest + text).split("\n")
        for line in lines:
            self.emit(event={"line": _ANSI.sub("", line)})
        return len(text)


def _no_reminders() -> None:
    """Модуль напоминает о себе раньше проверки «только боты», и
    напоминание получают живые рекрутеры. Без «Напоминать о себе» чаты,
    где последнее сообщение моё, не трогаем. Процесс воркера — отдельный
    на каждый запуск, поэтому подмена класса никуда не протекает."""
    original = reply_chats.Operation.is_processable
    if getattr(original, "_no_reminders", False):
        return

    def is_processable(self, chat) -> bool:
        return not chat.last_is_mine and original(self, chat)

    setattr(is_processable, "_no_reminders", True)
    reply_chats.Operation.is_processable = is_processable


def _report_replies(emit: Callable[..., None]) -> None:
    """Каждый автоответ и выход из чата — событием: сервер пишет их в журнал агента."""
    from backend.platforms.headhunter.chat_prompt import reply_chats

    op = reply_chats.Operation
    process, send, leave = op.process_chat, op.send_chat_message, op.leave_chat

    def process_chat(self: Any, chat: Any) -> None:
        def answer(current: Any) -> bool:
            # о каком чате и вопросе речь — для журнала
            self._cj_chat, self._cj_sent = current, False
            try:
                process(self, current)
            finally:
                self._cj_chat = None
            return self._cj_sent

        reply_turn.answer_all(self, chat, answer)

    def about(self: Any, chat_id: int) -> dict[str, str]:
        chat = getattr(self, "_cj_chat", None)
        vacancy = getattr(chat, "vacancy", None) or {}
        company = (
            vacancy.get("employer") or vacancy.get("company") or {}
        ).get("name") or ""
        asked = getattr(chat, "last_message_text", "") or ""
        return {
            "chat": str(chat_id),
            "company": company,
            "vacancy": vacancy.get("name") or "",
            "asked": asked[:300],
        }

    def send_chat_message(
        self: Any, chat_id: int, text: str, refer_url: Any = None
    ) -> dict:
        result = send(self, chat_id, text, refer_url)
        self._cj_sent = True
        emit(
            event={
                "agent": "reply",
                "text": text[:500],
                **about(self, chat_id),
            }
        )
        return result

    def leave_chat(self: Any, chat_id: int, refer_url: Any = None) -> dict:
        result = leave(self, chat_id, refer_url)
        emit(event={"agent": "leave", **about(self, chat_id)})
        return result

    op.process_chat, op.send_chat_message, op.leave_chat = (
        process_chat,
        send_chat_message,
        leave_chat,
    )


def _serve_calls(folder: Path) -> None:
    """Вместо цикла модуля — свой: поиск может позвать раньше срока."""
    op = reply_chats.Operation
    original = op.reply_chats

    def one_pass(self: Any) -> None:
        own_data.refresh(self, folder)
        original(self)

    setattr(
        op,
        "reply_chats",
        lambda self: reply_turn.serve(self, one_pass, folder),
    )


def run(
    config_dir: str,
    request: dict[str, Any],
    emit: Callable[..., None],
    ask: Callable[..., str],
    run_tool: Callable[..., tuple[Any, str]],
    tool_cls: type = HHApplicantTool,
) -> None:
    name = request["name"]
    values = request.get("args") or {}
    common, commands = _parsers()
    command = commands[name]
    common_flags, _ = _argv(common, request.get("common") or {})
    flags, positional = _argv(command._actions, values)
    argv = ["--config-dir", config_dir, "--manual-captcha", *common_flags]
    if provider_chain.load(Path(config_dir)):
        argv.append("--use-ai")
    argv += [name, *flags]
    if positional:
        argv += ["--", *positional]

    if name == "log" and not values.get("clear"):  # вместо консольного less
        path = Path(config_dir) / "log.txt"
        text = path.read_text("utf-8", "replace") if path.exists() else ""
        for line in text.splitlines()[-500:]:
            emit(event={"line": _ANSI.sub("", line)})
        emit(done=True)
        return

    if name == "reply-chats":
        # промпт чата пересобираем: в старом конфиге могло остаться «нет времени»
        candidate_profile.save_profile(
            Path(config_dir), candidate_profile.load_profile(Path(config_dir))
        )
        own_data.use(Path(config_dir))
        if not request.get("remind"):
            _no_reminders()
        _report_replies(emit)
        _serve_calls(Path(config_dir))
    console_input = builtins.input
    builtins.input = lambda prompt="": ask("input", prompt=str(prompt))
    out = _Lines(emit)
    error = ""
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            try:
                _, error = run_tool(argv, ask, tool_cls)
            except SystemExit:  # argparse уже напечатал причину
                error = "Проверьте параметры команды"
    finally:
        builtins.input = console_input
    if out.rest:  # последняя строка без перевода
        out.write("\n")
    if error:
        emit(error=error)
        return
    if name == "logout":
        (Path(config_dir) / "resumes.json").unlink(missing_ok=True)
    emit(done=True)
