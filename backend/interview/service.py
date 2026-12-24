"""Подготовка к собеседованию по отклику."""

from pathlib import Path

from backend.core.constants import RESUME_PDF
from backend.core.logging import logger
from backend.interview.preparation import generate_interview_prep
from backend.jobs.applied_log import AppliedLog


def prepare_interview(parameters: dict, llm_api_key: str, entry: dict) -> str:
    """Справка к интервью по заявке: генерирует (или берёт уже готовую)
    и сохраняет в applied_log (interview_prep). Сбой LLM не мешает
    остальной обработке ответа — пустая строка."""
    if entry.get("interview_prep"):
        return entry["interview_prep"]
    if not llm_api_key:
        return ""
    data_folder: Path = parameters["dataFolder"]
    resume = data_folder / RESUME_PDF
    try:
        prep = generate_interview_prep(
            resume,
            entry.get("title", ""),
            entry.get("company", ""),
            entry.get("link", ""),
            entry.get("gaps") or [],
            llm_api_key,
        )
    except Exception as e:
        logger.warning(f"Не удалось подготовить справку к интервью: {e}")
        return ""
    output_folder: Path = parameters["outputFileDirectory"]
    AppliedLog(output_folder / "applied_log.json").update_fields(
        entry["source"], entry["external_id"], interview_prep=prep
    )
    return prep
