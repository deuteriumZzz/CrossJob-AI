"""Подготовка к собеседованию и ручные стадии откликов."""

from pathlib import Path
from typing import Any

from backend.ai import provider_chain
from backend.platforms.headhunter import resume_review

_PROMPTS = {
    "prep": (
        "Составь на русском справку к собеседованию: что спросят по этой "
        "вакансии, что из опыта кандидата рассказать, слабые места и как их "
        "закрыть, 3 вопроса работодателю. Только факты из резюме и вакансии. "
        "Без markdown-разметки."
    ),
    "quiz": (
        "Составь 8 вопросов, которые реально зададут на этом собеседовании: "
        "5 технических и 3 поведенческих. Каждый с новой строки, без "
        "нумерации и разметки."
    ),
    "check": (
        "Ты интервьюер. Оцени ответ кандидата по-русски, коротко: что "
        "хорошо, чего не хватает и пример ответа сильнее (только на фактах "
        "из резюме). В конце оценка от 1 до 10. Без markdown-разметки."
    ),
}


def run(
    config_dir: Path,
    action: str,
    resume: dict[str, Any],
    vacancy: str,
    text: str = "",
) -> Any:
    user = (
        f"Вакансия:\n{vacancy}\n\nРезюме:\n{resume_review.resume_text(resume)}"
    )
    if text:
        user += f"\n\n{text}"
    answer = provider_chain.ask(config_dir, _PROMPTS[action], user)
    if action != "quiz":
        return answer
    lines = [line.strip("-• ") for line in answer.splitlines()]
    return [line for line in lines if line][:8]
