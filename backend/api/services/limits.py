"""Лимиты откликов и стиль писем: чтение и распределение."""

from __future__ import annotations

import random

from backend.api.context import AppContext, user_data_folder
from backend.api.services.headhunter import LETTER_FIELDS
from backend.core.config import (
    APPLICATION_RETENTION_DAYS,
    DAILY_APPLICATION_LIMIT,
    JOB_MAX_APPLICATIONS,
    JOB_MIN_SCORE,
    JOB_SUITABILITY_SCORE,
    LINKEDIN_DAILY_APPLICATION_LIMIT,
)
from backend.platforms.headhunter import letters
from backend.platforms.headhunter import schedule as hh_schedule
from backend.resume.builder.letter_styles import STYLE_LABELS

_LETTER_DEFAULTS = {
    "cover_letter_style": letters.DEFAULT_LETTER_STYLE,
    "cover_letter_prompt": "",
    "cover_letter_tone": "natural",
    "cover_letter_notes": "",
    "cover_letter_contacts": "",
    "cover_letter_mode": "ai",
    "cover_letter_own": "",
}


def _letter_snapshot(limits: dict) -> dict:
    """Поле письма из «Общих»; пока его там нет — то, что раньше
    сохранили только для hh, иначе значение по умолчанию."""
    hh = hh_schedule.load(user_data_folder() / "hh").get("params") or {}
    snap = {
        field: (
            limits[field]
            if field in limits
            else hh.get(hh_key) or _LETTER_DEFAULTS[field]
        )
        for field, hh_key in LETTER_FIELDS.items()
    }
    snap["cover_letter_contacts"] = hh_schedule.real_contacts(
        snap["cover_letter_contacts"]
    )
    return snap


def limits_snapshot(ctx: AppContext) -> dict:
    limits = ctx.config.get("limits") or {}
    return {
        "daily_application_limit": limits.get(
            "daily_application_limit", DAILY_APPLICATION_LIMIT
        ),
        "linkedin_daily_application_limit": limits.get(
            "linkedin_daily_application_limit",
            LINKEDIN_DAILY_APPLICATION_LIMIT,
        ),
        # None — общий лимит выключен (обратная совместимость, см.
        # main._total_daily_limit()): площадки по-прежнему считают
        # свой дневной лимит независимо, без единого бюджета на всех.
        "total_daily_application_limit": limits.get(
            "total_daily_application_limit"
        ),
        "job_max_applications": limits.get(
            "job_max_applications", JOB_MAX_APPLICATIONS
        ),
        "llm_daily_cost_alert_usd": limits.get("llm_daily_cost_alert_usd"),
        # $-порог выше почти бесполезен на бесплатных провайдерах
        # (estimate_cost_usd умеет считать $ только для OpenAI) — этот
        # лимит на токенах реально останавливает бота, а не только
        # уведомляет, и работает для любого провайдера.
        "llm_daily_token_limit": limits.get("llm_daily_token_limit"),
        # Порог фита вакансии (score_job_fit, 0-10): ниже job_min_score
        # — skipped_low_fit, письмо не генерируется; между
        # job_min_score и job_suitability_score — weak, но отклик всё
        # равно уходит (см. main.classify_fit).
        "job_min_score": limits.get("job_min_score", JOB_MIN_SCORE),
        "job_suitability_score": limits.get(
            "job_suitability_score", JOB_SUITABILITY_SCORE
        ),
        # 0 — хранить историю откликов бессрочно (по умолчанию).
        "application_retention_days": limits.get(
            "application_retention_days", APPLICATION_RETENTION_DAYS
        ),
        # Стиль сопроводительного письма — только для откликов на
        # площадках (HH и т.п.), не затрагивает email/Telegram.
        **_letter_snapshot(limits),
        "selection_rules": limits.get("selection_rules") or "",
        "cover_letter_style_labels": STYLE_LABELS,
        # Постоянный цикл вместо расписания — см. backend/scheduling/scheduler.py,
        # CONTINUOUS_CYCLE_SOURCES: пока включён, у площадок игнорируется
        # их собственный interval_hours, все идут по общему кругу.
        "continuous_cycle_enabled": bool(
            limits.get("continuous_cycle_enabled")
        ),
        "continuous_cycle_gap_minutes": limits.get(
            "continuous_cycle_gap_minutes", 3
        ),
    }


def distribute_total_limit(total: int, sources: list[str]) -> dict[str, int]:
    """Раскидывает total между sources случайными долями. У LinkedIn
    вдвое меньший вес по умолчанию. Сумма
    долей после округления вниз почти всегда меньше total — остаток
    раздаётся по одной штуке в случайном порядке, чтобы сумма сошлась
    ровно."""
    weights = {
        s: (0.5 if s == "linkedin" else 1.0) * random.uniform(0.6, 1.4)
        for s in sources
    }
    weight_sum = sum(weights.values())
    shares = {s: int(total * w / weight_sum) for s, w in weights.items()}
    remainder = total - sum(shares.values())
    order = list(sources)
    random.shuffle(order)
    i = 0
    while remainder > 0:
        shares[order[i % len(order)]] += 1
        remainder -= 1
        i += 1
    return shares
