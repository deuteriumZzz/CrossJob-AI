"""Подготовка к собеседованию и ручные стадии откликов."""

import json
from pathlib import Path
from typing import Any

from src.hh_engine import ai_config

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
    user = f"Вакансия:\n{vacancy}\n\nРезюме:\n{ai_config.resume_text(resume)}"
    if text:
        user += f"\n\n{text}"
    answer = ai_config.ask(config_dir, _PROMPTS[action], user)
    if action != "quiz":
        return answer
    lines = [line.strip("-• ") for line in answer.splitlines()]
    return [line for line in lines if line][:8]


def stages(config_dir: Path) -> dict[str, Any]:
    path = config_dir / "stages.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def set_stage(config_dir: Path, chat_id: str, stage: str, when: str) -> None:
    data = stages(config_dir)
    if stage or when:
        data[chat_id] = {"stage": stage, "when": when}
    else:
        data.pop(chat_id, None)
    config_dir.mkdir(parents=True, exist_ok=True)
    (config_dir / "stages.json").write_text(json.dumps(data), encoding="utf-8")
