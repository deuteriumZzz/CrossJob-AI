"""Поддерживаемые настройки поиска отдельных площадок."""

from __future__ import annotations

import re
from functools import wraps
from typing import Any

from backend.jobs import activity
from backend.platforms.common.request_pacing import request_policy

PLATFORM_FIELDS: dict[str, dict[str, tuple]] = {
    "geekjob": {
        "search_tags": ("tags", ""),
        "relocate": ("bool", False),
        "exclude_agencies": ("bool", False),
        "min_salary": ("salary", 0),
        "sort": ("choice", 0, (0, 1, 2)),
    },
    "getmatch": {
        "salary": ("choice", 0, (0, 150000, 200000, 250000, 350000)),
        "specializations": ("slugs", []),
    },
    "linkedin": {
        "locations": ("strings", []),
        "company_ids": ("ids", []),
        "sort_by": ("choice", "", ("", "DD")),
    },
    "habr_career": {
        "specialization_ids": ("ids", []),
        "skill_ids": ("ids", []),
        "location_ids": ("ids", []),
        "company_ids": ("ids", []),
        "salary_min": ("salary", 0),
        "salary_currency": (
            "choice",
            "RUR",
            ("RUR", "EUR", "USD", "UAH", "KZT"),
        ),
    },
    "avito": {
        "qualification": (
            "choice",
            "",
            (
                "",
                "no_experience",
                "under_1_year",
                "over_1_year",
                "over_3_years",
                "over_5_years",
                "over_10_years",
            ),
        ),
        # полная/частичная — из «Общих»; временной работы в общих нет
        "employment_type": ("choice", "", ("", "temporary")),
        "schedule": (
            "choice",
            "",
            ("", "fixed", "flexible", "shift", "rotation"),
        ),
        # На самом Avito это радиокнопки: выбирается только одна
        "feature": (
            "choice",
            "",
            (
                "",
                "daily_pay",
                "until_17",
                "no_heavy_lifting",
                "start_tomorrow",
            ),
        ),
        "salary_min": ("salary", 0),
        "salary_max": ("salary", 0),
    },
    "headhunter": {},
}

# Формат, уровень, занятость, свежесть и «только с зарплатой» — только в
# «Общих» (filters.py переводит их для каждой площадки); своих копий у
# площадок нет.
for _site, _fields in PLATFORM_FIELDS.items():
    if _site != "headhunter":
        _fields["search_positions"] = ("strings", [])


def platform_search(source: str):
    def decorate(function):
        @wraps(function)
        def wrapped(self, preferences, *args, **kwargs):
            with request_policy(source, preferences):
                return function(self, preferences, *args, **kwargs)

        return wrapped

    return decorate


def platform_run(source: str):
    def decorate(function):
        @wraps(function)
        def wrapped(parameters, *args, **kwargs):
            with request_policy(source, parameters), activity.running(source):
                return function(parameters, *args, **kwargs)

        return wrapped

    return decorate


def platform_settings(config: dict) -> dict:
    result: dict[str, dict[str, Any]] = {}
    for source, fields in PLATFORM_FIELDS.items():
        own = config.get(source) or {}
        result[source] = {
            key: own.get(key, spec[1]) for key, spec in fields.items()
        }
        for key, spec in fields.items():
            if result[source][key] is None:
                result[source][key] = spec[1]
        if source != "headhunter" and "search_positions" not in own:
            result[source]["search_positions"] = (
                own.get("positions") or config.get("positions") or []
            )
    return result


def validate_platform_settings(source: str, values: dict) -> dict:
    if source not in PLATFORM_FIELDS:
        raise ValueError("Неизвестная площадка")
    result: dict[str, Any] = {}
    for key, value in values.items():
        spec = PLATFORM_FIELDS[source].get(key)
        if not spec:
            raise ValueError("Неизвестный фильтр")
        kind = spec[0]
        if kind == "bool" and type(value) is bool:
            result[key] = value
        elif (
            kind == "salary"
            and type(value) is int
            and 0 <= value <= 10_000_000
        ):
            result[key] = value
        elif (
            kind == "choice"
            and value in spec[2]
            and type(value) is type(spec[1])
        ):
            result[key] = value
        elif kind == "tags" and isinstance(value, str) and len(value) <= 3000:
            tags = [part.strip() for part in value.split(",") if part.strip()]
            if any(not re.fullmatch(r"[0-9]{1,9}", tag) for tag in tags):
                raise ValueError("ID тегов должны быть числами через запятую")
            result[key] = ",".join(dict.fromkeys(tags))
        elif (
            kind in ("slugs", "strings", "ids")
            and isinstance(value, list)
            and len(value) <= 500
        ):
            if any(
                not isinstance(item, str)
                or not item.strip()
                or len(item) > 100
                or "\n" in item
                or "\r" in item
                for item in value
            ):
                raise ValueError(f"Недопустимый список {key}")
            if kind == "slugs" and any(
                not re.fullmatch(r"[a-z0-9_]+", item) for item in value
            ):
                raise ValueError("Недопустимый код специализации")
            if kind == "ids" and any(
                not re.fullmatch(r"[0-9]{1,15}", item) for item in value
            ):
                raise ValueError("ID должны быть числами")
            result[key] = list(dict.fromkeys(item.strip() for item in value))
        elif kind in ("levels", "employment") and isinstance(value, list):
            allowed = (
                ("intern", "junior", "middle", "senior", "lead")
                if kind == "levels"
                else ("full", "part", "project", "internship")
            )
            if any(
                not isinstance(item, str) or item not in allowed
                for item in value
            ):
                raise ValueError(f"Недопустимый список {key}")
            result[key] = list(dict.fromkeys(value))
        else:
            raise ValueError(f"Недопустимое значение фильтра {key}")
    if (
        source == "avito"
        and result.get("salary_min")
        and result.get("salary_max")
        and result["salary_min"] > result["salary_max"]
    ):
        raise ValueError("Минимальная зарплата больше максимальной")
    return result
