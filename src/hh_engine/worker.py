"""Мост к hh-applicant-tool: отдельный процесс, сообщения — JSON по строкам.

Файлы пакета не изменяются (условие его лицензии): в нашем процессе мы
заменяем консольный ввод на вопросы интерфейсу и наблюдаем за разбором
вакансий.

Автор hh-applicant-tool — s3rgeym,
https://github.com/s3rgeym/hh-applicant-tool
"""

from __future__ import annotations

import base64
import builtins
import json
import smtplib
import logging
import os
import re
import sys
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Callable

import yaml
from hh_applicant_tool.ai.base import AIError
from hh_applicant_tool.operations import apply_vacancies
from hh_applicant_tool.tool import HHApplicantTool
from hh_applicant_tool.utils.logging import logger

from src.job import Job
from src.job_sources.applied_log import AppliedLog
from src.hh_engine import ai_config, chats, commands, journal as notes


class _LastError(logging.Handler):
    """Инструмент не бросает исключения наружу, а пишет их в лог."""

    text = ""

    def emit(self, record: logging.LogRecord) -> None:
        self.text = record.getMessage()


def _run(argv: list[str], ask: Callable[..., str], tool_cls: type) -> tuple[Any, str]:
    """Одна команда инструмента. Возвращает (tool, текст ошибки или "")."""

    class Tool(tool_cls):  # type: ignore[misc, valid-type]
        def _solve_captcha(self, image_data: bytes) -> str:
            image = base64.b64encode(image_data).decode()
            return ask("captcha", image=image).strip()

    errors = _LastError(logging.ERROR)
    logger.addHandler(errors)
    try:
        tool = Tool()
        if tool.run(argv):
            return tool, errors.text or "hh не выполнил запрос"
        return tool, ""
    finally:
        logger.removeHandler(errors)


def login(
    config_dir: str,
    username: str,
    emit: Callable[..., None],
    ask: Callable[..., str],
    tool_cls: type = HHApplicantTool,
) -> None:
    console_input = builtins.input
    # Единственный input() при входе с готовым номером — код подтверждения.
    builtins.input = lambda *_: ask("code")
    try:
        tool, error = _run(
            ["--config-dir", config_dir, "--manual-captcha"] + ["authorize", username],
            ask,
            tool_cls,
        )
    finally:
        builtins.input = console_input
    if error:
        emit(error=error)
        return
    resumes: list[Any] = [
        {"id": r["id"], "title": r["title"], "status": r["status"]["name"]}
        for r in tool.get_resumes()
    ]
    emit(done=True, resumes=resumes)


_WORK_FORMATS = {"remote": "REMOTE", "office": "ON_SITE", "hybrid": "HYBRID"}


def _open(config_dir: str, ask: Callable[..., str], tool_cls: type) -> Any:
    """Клиент API без запуска операции — для городов и счётчиков."""

    class Tool(tool_cls):  # type: ignore[misc, valid-type]
        def _solve_captcha(self, image_data: bytes) -> str:
            image = base64.b64encode(image_data).decode()
            return ask("captcha", image=image).strip()

    tool = Tool()
    args = tool._create_parser().parse_args(
        ["--config-dir", config_dir, "--manual-captcha", "whoami"]
    )
    tool._assign_args(args)
    tool.setup()
    return tool


def _area_ids(tree: list[dict[str, Any]]) -> dict[str, str]:
    """Название страны, региона или города -> код hh."""
    ids: dict[str, str] = {}
    queue = list(tree)
    for area in queue:  # в ширину: страна главнее одноимённого посёлка
        ids.setdefault(area["name"].lower(), area["id"])
        queue.extend(area.get("areas") or [])
    return ids


def _passes(
    params: dict[str, Any],
    ask: Callable[..., str],
    emit: Callable[..., None],
    config_dir: str,
    tool_cls: type,
) -> list[tuple[list[str], list[str]]]:
    """Поиски на каждый запрос: (коды регионов, форматы работы)."""
    fmt = params.get("fmt") or []
    city = params.get("city") or []
    if not city:  # все города: переезд и так внутри
        return [([], fmt)]
    names = city + (params.get("reloc") or [])
    ids = _area_ids(_open(config_dir, ask, tool_cls).api_client.get("/areas"))
    found = [ids[n.lower()] for n in names if n.lower() in ids]
    missing = [n for n in names if n.lower() not in ids]
    if missing:
        emit(event={"notice": "hh не знает: " + ", ".join(missing)})
    if not found:
        raise ValueError("Не нашёл выбранные города в справочнике hh")
    passes = [(found, fmt)]
    any_remote = not fmt or "any" in fmt or "remote" in fmt
    if params.get("city_any") and any_remote:
        passes.append(([], ["remote"]))
    return passes


def _search_argv(params: dict[str, Any], query: str) -> list[str]:
    argv = ["apply-vacancies", "--total-pages=1"]
    if params.get("send") is True:  # всё остальное — пробный режим
        argv.append(f"--max-responses={int(params['limit'])}")
    else:
        argv.append("--dry-run")
    if params.get("experience"):
        argv += ["--experience", params["experience"]]
    if params.get("period"):
        argv.append(f"--period={int(params['period'])}")
    if params.get("letter_always"):
        argv.append("--force-cover-letter")
    if params.get("resume_id"):
        argv.append(f"--resume-id={params['resume_id']}")
    if query:
        argv.append(f"--search={query}")
    if params.get("salary"):
        argv.append(f"--salary={int(params['salary'])}")
    if params.get("only_with_salary"):
        argv.append("--only-with-salary")
    formats = [_WORK_FORMATS[f] for f in params.get("fmt", []) if f in _WORK_FORMATS]
    if formats and "any" not in params.get("fmt", []):
        argv += ["--work-format", *formats]
    if params.get("emp") in ("full", "part"):
        argv += ["--employment", params["emp"]]
    stop = [re.escape(w) for w in params.get("stop", []) if w.strip()]
    if stop:
        argv.append(f"--excluded-filter={'|'.join(stop)}")
    if params.get("area"):
        argv += ["--area", *params["area"]]
    if params.get("industry_ids"):
        argv += ["--industry", *params["industry_ids"]]
    if params.get("metro_ids"):
        argv += ["--metro", *params["metro_ids"]]
    if params.get("title_only"):
        argv += ["--search-field", "name"]
    if params.get("skip_tests"):
        argv.append("--skip-tests")
    if params.get("labels"):
        argv += ["--label", *params["labels"]]
    if params.get("order_by"):
        argv.append(f"--order-by={params['order_by']}")
    return argv


def _mailbox(config_dir: str, params: dict[str, Any]) -> tuple[str, str]:
    """Gmail из «Напрямую компаниям» — для письма на почту работодателя."""
    if not params.get("email_employer"):
        return "", ""
    path = Path(config_dir).parent / "secrets.yaml"
    data = yaml.safe_load(path.read_text("utf-8")) if path.exists() else None
    email = (data or {}).get("email") or {}
    if not email.get("address") or not email.get("app_password"):
        raise ValueError("Подключите почту в «Напрямую компаниям»")
    return email["address"], email["app_password"]


def _get_negotiations(tool: Any, status: str = "active"):
    """Замена методу модуля 2.6.9: он передаёт параметры не тем аргументом,
    и очистка отказов падает сразу."""
    page = 0
    while True:
        query = {"page": page, "per_page": 100, "status": status}
        batch = tool.api_client.get("/negotiations", query)
        yield from batch.get("items") or []
        page += 1
        if not batch.get("items") or page >= (batch.get("pages") or 0):
            return


def _get_blacklisted(tool: Any) -> list[str]:
    found, page = [], 0
    while True:
        batch = tool.api_client.get("/employers/blacklisted", {"page": page})
        found += [item["id"] for item in batch.get("items") or []]
        page += 1
        if page >= (batch.get("pages") or 0):
            return found


HHApplicantTool.get_negotiations = _get_negotiations
HHApplicantTool.get_blacklisted = _get_blacklisted


def _named_ids(api: Any, params: dict[str, Any]) -> dict[str, list[str]]:
    """Отрасли и станции метро по названиям через запятую → id hh."""
    result = {}
    for key, path in (("industry", "/industries"), ("metro", "/metro")):
        # в названиях отраслей есть запятые, поэтому их разделяет ";"
        separator = ";" if key == "industry" else ","
        names = [n.strip().lower() for n in (params.get(key) or "").split(separator)]
        names = [n for n in names if n]
        if not names:
            continue
        data = api.get(path)
        if key == "industry":
            rows = [r for top in data for r in [top, *top["industries"]]]
        else:
            rows = [
                station
                for city in data
                for line in city["lines"]
                for station in line["stations"]
            ]
        ids = []
        for name in names:
            found = [r["id"] for r in rows if r["name"].lower() == name]
            if not found:
                word = "отрасль" if key == "industry" else "станцию метро"
                raise ValueError(f"Не нашли {word} «{name}»")
            ids += found
        result[f"{key}_ids"] = ids
    return result


def _card(vacancy: dict[str, Any], reason: str) -> dict[str, str]:
    salary = vacancy.get("salary") or {}
    parts = [
        f"{word} {salary[key]:,}".replace(",", " ")
        for word, key in (("от", "from"), ("до", "to"))
        if salary.get(key)
    ]
    if parts:
        currency = salary.get("currency", "")
        parts.append("₽" if currency == "RUR" else currency)
    return {
        "t": vacancy.get("name") or "",
        "c": (vacancy.get("employer") or {}).get("name") or "",
        "sal": " ".join(parts),
        "reason": reason,
    }


def _journal(
    config_dir: str,
    params: dict[str, Any],
    vacancy: dict[str, Any],
    letter: str,
) -> None:
    """Отправленный отклик — в общий журнал, по нему считается аналитика."""
    card = _card(vacancy, "")
    snippet = vacancy.get("snippet") or {}
    job = Job(
        source="headhunter",
        external_id=str(vacancy["id"]),
        role=card["t"],
        company=card["c"],
        salary=card["sal"],
        link=vacancy.get("alternate_url") or "",
        location=(vacancy.get("area") or {}).get("name") or "",
        description=" ".join(str(v) for v in snippet.values() if v),
    )
    path = Path(config_dir).parent / "output" / "applied_log.json"
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        AppliedLog(path).record(
            job, letter, params.get("resume_id") or "", "applied", None, []
        )
    except (OSError, ValueError) as ex:  # отклик уже ушёл — не падаем
        logger.warning(f"Журнал откликов не записан: {ex}")


def _watched(
    base: type,
    emit: Callable[..., None],
    seen: set,
    params: dict[str, Any],
    journal: Callable[[dict, str], None] = lambda vacancy, letter: None,
) -> type:
    """Операция отклика, которая рассказывает о каждой вакансии."""

    banned = [w.lower() for w in params.get("excl", []) if w.strip()]

    class Watched(base):  # type: ignore[misc, valid-type]
        reason = letter = why = ""
        sent = False

        def _send_email(self, to, subject, body):
            user, password = params["smtp"]
            message = EmailMessage()
            message["Subject"], message["From"], message["To"] = (
                subject,
                user,
                to,
            )
            message.set_content(body, subtype="html")
            with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as smtp:
                smtp.login(user, password)
                smtp.send_message(message)

        def _process_vacancy(self, vacancy, *args):
            if vacancy["id"] in seen:  # та же вакансия по другому запросу
                return
            seen.add(vacancy["id"])
            self.reason = self.letter = self.why = ""
            self.sent = False
            try:
                super()._process_vacancy(vacancy, *args)
            except AIError:
                emit(event=_card(vacancy, "ИИ не ответил"))
                raise
            except Exception:
                emit(event=_card(vacancy, "hh не отдал вакансию"))
                raise
            reason = self.reason
            if not reason and not self.sent and params.get("send") is True:
                reason = "отклик не отправлен"
            card = _card(vacancy, reason)
            why = self.why if reason == "ИИ-фильтр" else ""
            extra = {"letter": self.letter, "sent": self.sent, "why": why}
            snippet = (vacancy.get("snippet") or {}).values()
            warn = notes.suspicious(
                " ".join([card["t"], *(str(v) for v in snippet if v)])
            )
            if warn:
                extra["warn"] = warn
            emit(event={**card, **extra})
            if reason and params.get("folder"):
                url = vacancy.get("alternate_url") or ""
                notes.add_skipped(
                    Path(params["folder"]),
                    {**card, "why": why, "url": url},
                )
            if self.sent:
                journal(vacancy, self.letter)

        def _parse_is_suitable_response(self, response):
            answer = r"(?i)^\W*(нет|не|no|false)\b\W*"
            self.why = re.sub(answer, "", response)
            return base._parse_is_suitable_response(response)

        def _build_cover_letter(self, vacancy, placeholders):
            base = self.cover_letter_prompt
            wanted = self.force_cover_letter or vacancy.get("response_letter_required")
            if self.cover_letter_ai and wanted:
                full = self.api_client.get(f"/vacancies/{vacancy['id']}")
                resume = self.api_client.get(f"/resumes/{placeholders['resume_hash']}")
                self.cover_letter_prompt = base + ai_config.letter_context(
                    apply_vacancies.strip_tags(full.get("description") or ""),
                    resume,
                )
            try:
                letter = super()._build_cover_letter(vacancy, placeholders)
            finally:
                self.cover_letter_prompt = base
            contacts = (params.get("letter_contacts") or "").strip()
            snippet = (vacancy.get("snippet") or {}).values()
            links = ai_config.links_for(
                params.get("letter_links", ""),
                " ".join([vacancy.get("name") or "", *(str(v) for v in snippet if v)]),
            )
            contacts = "\n".join(x for x in (contacts, links) if x)
            if letter and contacts:
                letter = f"{letter}\n\n{contacts}"
            self.letter = letter
            return self.letter

        def _send_negotiation(self, *args):
            super()._send_negotiation(*args)
            self.sent = True

        def _apply_with_test(self, *args):
            super()._apply_with_test(*args)
            self.sent = True

        def _should_skip_vacancy(self, vacancy):
            skip = super()._should_skip_vacancy(vacancy)
            if skip:
                if vacancy.get("relations"):
                    self.reason = "уже откликались"
                elif vacancy.get("archived"):
                    self.reason = "в архиве"
                elif vacancy.get("response_url"):
                    self.reason = "отклик на сайте компании"
                else:
                    self.reason = "есть тест"
                return True
            employer = vacancy.get("employer") or {}
            name = (employer.get("name") or "").lower()
            if any(word in name for word in banned):
                self.reason = "компания в исключениях"
            elif params.get("accr") and not employer.get("accredited_it_employer"):
                self.reason = "не аккредитованная IT-компания"
            return bool(self.reason)

        def _is_excluded(self, vacancy):
            excluded = super()._is_excluded(vacancy)
            if excluded:
                self.reason = "стоп-слово"
            return excluded

        def _is_vacancy_suitable(self, vacancy, placeholders):
            suitable = super()._is_vacancy_suitable(vacancy, placeholders)
            if not suitable:
                self.reason = "ИИ-фильтр"
            return suitable

    return Watched


def search(
    config_dir: str,
    params: dict[str, Any],
    emit: Callable[..., None],
    ask: Callable[..., str],
    tool_cls: type = HHApplicantTool,
) -> None:
    """Отбор вакансий; отклики уходят, только если params["send"] is True."""
    send = params.get("send") is True
    left = int(params.get("limit") or 10) if send else 0
    passes = _passes(params, ask, emit, config_dir, tool_cls)
    ai_config.set_letters(Path(config_dir), params)
    has_ai = ai_config.set_rules(
        Path(config_dir),
        apply_vacancies.DEFAULT_AI_FILTER_SYSTEM_PROMPT,
        params,
    )
    if not has_ai:
        emit(event={"notice": "ИИ не настроен: без отбора, письма шаблонные"})

    def report(**message: Any) -> None:
        nonlocal left
        if message.get("event", {}).get("sent"):
            left -= 1
        emit(**message)

    original = apply_vacancies.Operation
    apply_vacancies.Operation = _watched(
        original,
        report,
        set(),
        {**params, "folder": config_dir, "smtp": _mailbox(config_dir, params)},
        lambda vacancy, letter: _journal(config_dir, params, vacancy, letter),
    )
    flags = ["--config-dir", config_dir, "--manual-captcha"]
    if has_ai:
        flags.append("--use-ai")
    if params.get("careful"):  # пауза между запросами к hh, сек
        flags.append("--api-delay=3")
    if params.get("industry") or params.get("metro"):
        api = _open(config_dir, ask, tool_cls).api_client
        params = {**params, **_named_ids(api, params)}
    if send and params.get("email_employer"):
        flags_email = ["--send-email"]
    else:
        flags_email = []
    try:
        for query in params.get("queries") or [""]:  # "" — рекомендованные
            for area, fmt in passes:
                if send and left <= 0:
                    break
                one = {**params, "area": area, "fmt": fmt, "limit": left}
                argv = _search_argv(one, query) + flags_email
                _, error = _run(flags + argv, ask, tool_cls)
                if error:
                    emit(error=error)
                    return
        emit(done=True)
    finally:
        apply_vacancies.Operation = original


def counts(
    config_dir: str,
    params: dict[str, Any],
    emit: Callable[..., None],
    ask: Callable[..., str],
    tool_cls: type = HHApplicantTool,
) -> None:
    """Сколько вакансий сейчас находит каждый запрос с этими фильтрами."""
    passes = _passes(params, ask, lambda **_: None, config_dir, tool_cls)
    area, fmt = passes[0]
    api = _open(config_dir, ask, tool_cls).api_client
    query_params: dict[str, Any] = {"per_page": 0}
    formats = [_WORK_FORMATS[f] for f in fmt if f in _WORK_FORMATS]
    if formats and "any" not in fmt:
        query_params["work_format"] = formats
    if area:
        query_params["area"] = area
    if params.get("salary"):
        query_params["salary"] = int(params["salary"])
    if params.get("only_with_salary"):
        query_params["only_with_salary"] = "true"
    if params.get("emp") in ("full", "part"):
        query_params["employment"] = params["emp"]
    emit(
        done=True,
        result={
            q: api.get("/vacancies", {**query_params, "text": q})["found"]
            for q in params.get("queries") or []
        },
    )


def areas(
    config_dir: str,
    emit: Callable[..., None],
    ask: Callable[..., str],
    tool_cls: type = HHApplicantTool,
) -> None:
    """Названия регионов и городов для подсказок в настройках."""
    queue = list(_open(config_dir, ask, tool_cls).api_client.get("/areas"))
    for area in queue:
        queue.extend(area.get("areas") or [])
    emit(done=True, result=sorted({a["name"] for a in queue}))


def main(argv: list[str]) -> None:
    config_dir, command, value = argv
    # stdout — только протокол: всё, что печатает инструмент, уходит в stderr.
    out = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)

    def emit(**message: Any) -> None:
        out.write(json.dumps(message, ensure_ascii=False) + "\n")
        out.flush()

    def ask(kind: str, **extra: Any) -> str:
        emit(ask=kind, **extra)
        line = sys.stdin.readline()
        if not line:
            raise EOFError
        return line.rstrip("\n")

    try:
        if command == "login":
            login(config_dir, value, emit, ask)
        elif command == "areas":
            areas(config_dir, emit, ask)
        elif command == "schema":
            emit(done=True, result=commands.schema())
        elif command == "chat":
            tool = _open(config_dir, ask, HHApplicantTool)
            chats.run(config_dir, json.loads(value), emit, tool)
        elif command == "run":
            commands.run(config_dir, json.loads(value), emit, ask, _run)
        elif command == "counts":
            counts(config_dir, json.loads(value), emit, ask)
        else:
            search(config_dir, json.loads(value), emit, ask)
    except Exception as ex:
        emit(error=str(ex) or type(ex).__name__)


if __name__ == "__main__":
    main(sys.argv[1:])
