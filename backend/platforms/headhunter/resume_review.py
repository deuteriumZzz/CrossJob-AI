"""Разбор и переписывание резюме."""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path
from typing import Any

from backend.ai.provider_chain import ask

_ROAST_PROMPT = """Ты жёсткий, но полезный рекрутер. Разбери резюме на русском: без оскорблений и лести.
1. Приговор в одной фразе.
2. До 6 слабых мест: цитата из резюме, почему это плохо, как переписать.
3. Что сделать в первую очередь.
Не выдумывай фактов и цифр: где цифры нет, попроси кандидата её назвать. Без markdown-разметки."""


def resume_text(resume: dict[str, Any]) -> str:
    """Имя, контакты и фото в модель не уходят."""
    # без даты модель принимает свежий опыт за «будущее»
    lines = [f"Сегодня {date.today():%d.%m.%Y}"]
    lines.append(f"Должность: {resume.get('title') or ''}")
    lines.append("Навыки: " + ", ".join(resume.get("skill_set") or []))
    lines.append(f"О себе: {resume.get('skills') or ''}")
    for job in resume.get("experience") or []:
        lines.append(
            f"{job.get('position')} в {job.get('company')} "
            f"({job.get('start')} - {job.get('end') or 'сейчас'}): "
            f"{job.get('description') or ''}"
        )
    return "\n".join(lines)


def roast(config_dir: Path, resume: dict[str, Any]) -> str:
    return ask(config_dir, _ROAST_PROMPT, resume_text(resume))


_QUESTIONS_PROMPT = (
    "Ты карьерный консультант. Задай кандидату вопросы по каждому месту "
    "работы, ответы на которые усилят резюме: цифры, результаты, стек, личная "
    "роль. От 8 до 20 вопросов. Каждый вопрос с новой строки, без нумерации "
    "и разметки."
)
_REWRITE_PROMPT = (
    "Перепиши резюме на русском: раздел «О себе» и описание каждого места "
    "работы. Используй только факты из резюме и ответов кандидата, ничего "
    "не выдумывай. Без markdown-разметки."
)
_CHECK_PROMPT = (
    "Ты проверяешь переписанное резюме по источнику. Убери всё, чего нет в "
    "источнике: технологии, роли, результаты, цифры. Верни только "
    "исправленный текст без пояснений."
)


def questions(config_dir: Path, resume: dict[str, Any]) -> list[str]:
    text = ask(config_dir, _QUESTIONS_PROMPT, resume_text(resume))
    lines = [line.strip("-• ") for line in text.splitlines()]
    return [line for line in lines if line][:20]


def invented(text: str, source: str) -> list[str]:
    """Числа, которых нет ни в резюме, ни в ответах."""
    known = set(re.findall(r"\d+", source))
    return [
        n for n in dict.fromkeys(re.findall(r"\d+", text)) if n not in known
    ]


def rewrite(
    config_dir: Path,
    resume: dict[str, Any],
    answers: str,
    vacancy: str = "",
) -> dict[str, Any]:
    """Переписывает и отдельным проходом сверяет факты с источником."""
    source = f"{resume_text(resume)}\n\nОтветы кандидата:\n{answers}"
    prompt = _REWRITE_PROMPT
    if vacancy:
        prompt += (
            " Подними наверх то, что нужно этой вакансии, но не приписывай "
            "кандидату её требования.\nВакансия:\n" + vacancy[:3000]
        )
    draft = ask(config_dir, prompt, source)
    text = ask(
        config_dir, _CHECK_PROMPT, f"Источник:\n{source}\n\nТекст:\n{draft}"
    )
    return {"text": text, "check": invented(text, source)}
