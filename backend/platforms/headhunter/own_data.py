"""Контакты и зарплата кандидата для промптов модуля hh.

Если в config.toml их нет, модуль подставляет Telegram и GitHub своего
автора, и они уходят работодателю как контакты кандидата. Поэтому сразу
при импорте чужие значения убраны, а use() ставит настоящие.
Зарплату, которой нет в резюме, модуль пишет нулём, и работодатель
получает «0» — вместо неё берём «Анкету о себе».
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import yaml
from hh_applicant_tool.operations import apply_vacancies
from hh_applicant_tool.tool import HHApplicantTool

from backend.browser.form_fields import applicant
from backend.contacts.contact_book import contacts_from_text
from backend.core.constants import RESUME_PDF, WORK_PREFERENCES_YAML
from backend.platforms.headhunter.candidate_profile import (
    load_profile,
    money_abroad,
    profile_text,
)
from backend.platforms.headhunter.chat_prompt import reply_chats

UNKNOWN = "не указан, не придумывай его"
NO_SALARY = "не указана, готов обсуждать"


def _put(telegram: str, github: str) -> None:
    for module in (reply_chats, apply_vacancies):
        setattr(module, "TELEGRAM_PERSONAL_ACCOUNT", telegram or UNKNOWN)
        setattr(module, "GITHUB_PROFILE_URL", github or UNKNOWN)


_put("", "")
# при заходе на сайт компании модуль называет источником свой репозиторий;
# None — requests не отправит заголовок вовсе
setattr(apply_vacancies, "GITHUB_REPO_URL", None)

_resume_placeholders = HHApplicantTool.get_resume_placeholders


def _with_salary(self: Any, resume_id: str) -> Any:
    found = _resume_placeholders(self, resume_id)
    resume = found.get("resume_salary") or ""
    found["resume_salary"] = load_profile(self.config_dir_path).get(
        "salary"
    ) or (NO_SALARY if resume.split()[:1] in ([], ["0"]) else resume)
    return found


setattr(HHApplicantTool, "get_resume_placeholders", _with_salary)
# зарплата — только для ответов: на отбор вакансий нейросетью не влияет
setattr(
    apply_vacancies,
    "DEFAULT_AI_FILTER_PROMPT",
    apply_vacancies.DEFAULT_AI_FILTER_PROMPT.replace(
        "Зарплата, указанная в резюме: %(resume_salary)s\n", ""
    ),
)


def refresh(op: Any, config_dir: Path) -> None:
    """Автоответчик живёт часами: перед каждым проходом перечитываем
    анкету, чтобы правка из настроек Кейса работала без перезапуска."""
    vars(op).pop("_resume_placeholders", None)
    extra = profile_text(config_dir) + money_abroad(config_dir)
    for chat, base in (
        (op.reply_chat_ai, reply_chats.DEFAULT_SYSTEM_PROMPT),
        (op.reply_chat_options_ai, reply_chats.DEFAULT_OPTIONS_SYSTEM_PROMPT),
    ):
        if chat:
            chat.system_prompt = base + extra


def use(config_dir: Path) -> None:
    """Telegram из настроек почты («Мои контакты»), иначе из резюме PDF;
    GitHub из резюме. Чего нет — честно «не указан»."""
    from pdfminer.high_level import extract_text

    data_folder, text, telegram = config_dir.parent, "", ""
    try:
        text = extract_text(str(data_folder / RESUME_PDF))
    except Exception as ex:  # noqa: BLE001 — без резюме контакты «не указаны»
        logging.getLogger(__name__).warning("Контакты из резюме: %s", ex)
    try:
        preferences = yaml.safe_load(
            (data_folder / WORK_PREFERENCES_YAML).read_text(encoding="utf-8")
        )
        telegram = (preferences.get("direct") or {}).get(
            "candidate_telegram"
        ) or ""
    except (OSError, AttributeError, yaml.YAMLError):
        pass
    if not telegram:
        telegram = next(
            (
                c["value"]
                for c in contacts_from_text(text)
                if c["kind"] == "telegram"
            ),
            "",
        )
    name = telegram.strip().rstrip("/").rsplit("/", 1)[-1].lstrip("@")
    _put(
        f"@{name}" if name else "",
        applicant(text).get("github", "").rstrip("/"),
    )
