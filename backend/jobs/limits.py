"""Пороги отбора и дневные лимиты откликов с учётом настроек."""

from typing import Optional

from backend.ai.usage import daily_token_limit_reached
from backend.core.config import (
    DAILY_APPLICATION_LIMIT,
    JOB_MAX_APPLICATIONS,
    JOB_MIN_SCORE,
    JOB_SUITABILITY_SCORE,
    LINKEDIN_DAILY_APPLICATION_LIMIT,
)
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog


def job_min_score(parameters: dict) -> float:
    """Порог отсева (score_job_fit ниже — сразу skipped_low_fit, письмо
    не генерируется). Приоритет: limits.job_min_score (дашборд —
    панель "Лимиты") > config.JOB_MIN_SCORE."""
    return float(
        (parameters.get("limits") or {}).get("job_min_score", JOB_MIN_SCORE)
    )


def job_suitability_score(parameters: dict) -> float:
    """Порог "уверенного" фита — между job_min_score и этим значением
    отклик всё равно уходит, но помечается как weak и логируется
    отдельно (см. main.classify_fit). Приоритет: тот же, что
    job_min_score."""
    return float(
        (parameters.get("limits") or {}).get(
            "job_suitability_score", JOB_SUITABILITY_SCORE
        )
    )


def effective_daily_limit(
    parameters: dict, source: Optional[str] = None
) -> int:
    """Дневной лимит откликов. Приоритет: daily_application_limit
    внутри блока конкретной площадки (headhunter:/geekjob:/...,
    дашборд — колонка "Дневной лимит" в таблице настроек) >
    глобальный дефолт (для LinkedIn —
    limits.linkedin_daily_application_limit, для остальных —
    limits.daily_application_limit, дашборд — панель "Лимиты
    откликов") > соответствующая константа в config.py."""
    if source:
        source_config = parameters.get(source) or {}
        if "daily_application_limit" in source_config:
            return int(source_config["daily_application_limit"])
    if source == "linkedin":
        return int(
            (parameters.get("limits") or {}).get(
                "linkedin_daily_application_limit",
                LINKEDIN_DAILY_APPLICATION_LIMIT,
            )
        )
    return int(
        (parameters.get("limits") or {}).get(
            "daily_application_limit", DAILY_APPLICATION_LIMIT
        )
    )


def effective_linkedin_daily_limit(parameters: dict) -> int:
    """Тонкая обёртка над effective_daily_limit(parameters, "linkedin") — для
    мест, которые явно про LinkedIn (дашборд: /api/status)."""
    return effective_daily_limit(parameters, "linkedin")


def effective_total_daily_limit(parameters: dict) -> Optional[int]:
    """Общий лимит откликов в сутки — единый бюджет на ВСЕ площадки
    вместе, а не независимый лимит на каждую (см. effective_daily_limit() —
    тот применяется per-площадка). limits.total_daily_application_
    limit не задан или 0 — функция выключена (обратная
    совместимость: без этого поля в work_preferences.yaml поведение
    не меняется, площадки по-прежнему считают свой лимит
    независимо)."""
    value = (parameters.get("limits") or {}).get(
        "total_daily_application_limit"
    )
    return int(value) if value else None


def total_daily_limit_reached(
    parameters: dict, applied_log: AppliedLog
) -> bool:
    """True — общий (across all площадок) дневной бюджет откликов ИЛИ
    дневной лимит токенов ИИ исчерпан, вызывающий цикл должен
    остановиться немедленно, даже если у своей площадки лимит ещё не
    исчерпан. Вызывается в каждом search_and_apply_*/search_* так же,
    как уже существующая проверка per-площадочного daily_limit — тем
    же местом в цикле.

    Токены, а не $ — потому что $-оценка (estimate_cost_usd) считается
    только для OpenAI; для бесплатных провайдеров (Groq/Gemini/
    OpenRouter/...) $-порог никогда не может сработать, а токены
    считаются для всех одинаково. При исчерпании токенов приложение
    действительно перестаёт откликаться и писать до завтра."""
    total_limit = effective_total_daily_limit(parameters)
    if (
        total_limit is not None
        and applied_log.applied_today_count_all() >= total_limit
    ):
        logger.info(
            f"Reached total daily application limit ({total_limit}) "
            "across all platforms combined."
        )
        return True
    token_limit = (parameters.get("limits") or {}).get("llm_daily_token_limit")
    if token_limit and daily_token_limit_reached(
        applied_log.path.parent, int(token_limit)
    ):
        logger.info(
            f"Reached daily LLM token limit ({token_limit}) — "
            "pausing applications/messages until tomorrow."
        )
        return True
    return False


def job_salary_expectations(parameters: dict) -> str:
    """Зарплатные ожидания для score_job_fit — то же top-level поле
    salary_expectations из work_preferences.yaml, что уже используется
    в reply_answerer.py для авто-ответов на RU-площадках (HH и т.п.).
    LinkedIn использует отдельное поле в job_application_profile.yaml
    (доллары/год, см. search_and_apply_linkedin) — туда этот хелпер не
    подходит, там значение читается из уже загруженного profile."""
    return str(parameters.get("salary_expectations") or "")


def effective_max_applications(
    parameters: dict, source: Optional[str] = None
) -> int:
    """Лимит откликов за один прогон. Приоритет: job_max_applications
    внутри блока конкретной площадки (headhunter:/geekjob:/...,
    дашборд — колонка "Откликов за прогон" в таблице настроек) >
    limits.job_max_applications (общий дефолт, дашборд — панель
    "Лимиты откликов") > config.JOB_MAX_APPLICATIONS."""
    if source:
        source_config = parameters.get(source) or {}
        if "job_max_applications" in source_config:
            return int(source_config["job_max_applications"])
    return int(
        (parameters.get("limits") or {}).get(
            "job_max_applications", JOB_MAX_APPLICATIONS
        )
    )
