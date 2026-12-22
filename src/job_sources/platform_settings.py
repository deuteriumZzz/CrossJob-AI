"""Поддерживаемые настройки поиска отдельных площадок."""

from __future__ import annotations

import re
from functools import wraps

from src.job_sources.request_pacing import request_policy

PLATFORM_FIELDS = {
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
        "search_locations": ("options", [], ("remote", "moscow", "saints_p", "regions_ru", "relocate")),
        "seniority": ("options", [], ("junior", "middle", "senior", "lead")),
    },
    "linkedin": {
        "locations": ("strings", []),
        "work_types": ("options", [], ("1", "2", "3")),
        "experience_codes": ("options", [], ("1", "2", "3", "4", "5", "6")),
        "job_types": ("options", [], ("F", "P", "C", "T", "I", "V", "O")),
        "company_ids": ("ids", []),
        "industry_ids": ("ids", []),
        "function_ids": ("ids", []),
        "sort_by": ("choice", "", ("", "DD")),
    },
    "habr_career": {
        "qualification": ("choice", "", ("", "intern", "junior", "middle", "senior", "lead")),
        "employment_type": ("choice", "", ("", "full_time", "part_time")),
        "specialization_ids": ("ids", []),
        "skill_ids": ("ids", []),
        "location_ids": ("ids", []),
        "company_ids": ("ids", []),
        "salary_min": ("salary", 0),
        "salary_currency": ("choice", "RUR", ("RUR", "EUR", "USD", "UAH", "KZT")),
    },
    "avito": {
        "qualification": ("choice", "", ("", "no_experience", "under_1_year", "over_1_year", "over_3_years", "over_5_years", "over_10_years")),
        "employment_type": ("choice", "", ("", "full_time", "part_time", "temporary")),
        "schedule": ("choice", "", ("", "fixed", "flexible", "shift", "rotation")),
        "tags": ("options", [], ("daily_pay", "until_17", "no_heavy_lifting", "start_tomorrow")),
        "salary_min": ("salary", 0),
        "salary_max": ("salary", 0),
    },
    "headhunter": {},
}

_SEARCH_FIELDS = {
    "remote": ("bool", False),
    "hybrid": ("bool", False),
    "onsite": ("bool", False),
    "only_with_salary": ("bool", False),
    "levels": ("levels", []),
    "employment_types": ("employment", []),
    "posted_within_days": ("choice", 0, (0, 1, 3, 7, 30)),
}
for _site, _fields in PLATFORM_FIELDS.items():
    _fields["careful"] = ("bool", True)
    if _site != "headhunter":
        _fields["search_positions"] = ("strings", [])
        _fields.update({f"filter_{key}": spec for key, spec in _SEARCH_FIELDS.items()})


def platform_search_preferences(preferences: dict, source: str) -> dict:
    """Применяет настройки только выбранной площадки к копии общих настроек."""
    own = preferences.get(source) or {}
    overrides = {
        key: own[f"filter_{key}"]
        for key in _SEARCH_FIELDS
        if f"filter_{key}" in own
    }
    return {**preferences, **overrides}


def platform_search(source: str):
    def decorate(function):
        @wraps(function)
        def wrapped(self, preferences, *args, **kwargs):
            with request_policy(source, preferences):
                return function(self, platform_search_preferences(preferences, source), *args, **kwargs)
        return wrapped
    return decorate


def platform_run(source: str):
    def decorate(function):
        @wraps(function)
        def wrapped(parameters, *args, **kwargs):
            with request_policy(source, parameters):
                return function(platform_search_preferences(parameters, source), *args, **kwargs)
        return wrapped
    return decorate


def platform_settings(config: dict) -> dict:
    result = {}
    for source, fields in PLATFORM_FIELDS.items():
        own = config.get(source) or {}
        result[source] = {
            key: own.get(key, config.get(key[7:], spec[1]) if key.startswith("filter_") else spec[1])
            for key, spec in fields.items()
        }
        for key, spec in fields.items():
            if result[source][key] is None:
                result[source][key] = spec[1]
        if source != "headhunter" and "search_positions" not in own:
            result[source]["search_positions"] = own.get("positions") or config.get("positions") or []
        if source == "getmatch":
            from src.job_sources.filters import getmatch_locations, getmatch_seniority
            if "search_locations" not in own:
                result[source]["search_locations"] = getmatch_locations(config)
            if "seniority" not in own:
                result[source]["seniority"] = getmatch_seniority(config) or [
                    x for x in own.get("experience_level") or [] if x in fields["seniority"][2]
                ]
        if source == "linkedin":
            from src.job_sources.filters import linkedin_search_params
            params = linkedin_search_params(config)
            for key, param in (("work_types", "f_WT"), ("experience_codes", "f_E"), ("job_types", "f_JT")):
                if key not in own:
                    result[source][key] = params.get(param, "").split(",") if params.get(param) else []
        if source == "habr_career":
            if "filter_levels" not in own and not result[source]["filter_levels"]:
                result[source]["filter_levels"] = [own["qualification"]] if own.get("qualification") else []
            if "filter_employment_types" not in own and not result[source]["filter_employment_types"]:
                employment = {"full_time": "full", "part_time": "part"}.get(own.get("employment_type"))
                result[source]["filter_employment_types"] = [employment] if employment else []
    return result


def validate_platform_settings(source: str, values: dict) -> dict:
    if source not in PLATFORM_FIELDS:
        raise ValueError("Неизвестная площадка")
    result = {}
    for key, value in values.items():
        spec = PLATFORM_FIELDS[source].get(key)
        if not spec:
            raise ValueError("Неизвестный фильтр")
        kind = spec[0]
        if kind == "bool" and type(value) is bool:
            result[key] = value
        elif kind == "salary" and type(value) is int and 0 <= value <= 10_000_000:
            result[key] = value
        elif kind == "choice" and value in spec[2] and type(value) is type(spec[1]):
            result[key] = value
        elif kind == "tags" and isinstance(value, str) and len(value) <= 3000:
            tags = [part.strip() for part in value.split(",") if part.strip()]
            if any(not re.fullmatch(r"[0-9]{1,9}", tag) for tag in tags):
                raise ValueError("ID тегов должны быть числами через запятую")
            result[key] = ",".join(dict.fromkeys(tags))
        elif kind in ("slugs", "strings", "ids") and isinstance(value, list) and len(value) <= 500:
            if any(not isinstance(item, str) or not item.strip() or len(item) > 100
                   or "\n" in item or "\r" in item for item in value):
                raise ValueError(f"Недопустимый список {key}")
            if kind == "slugs" and any(not re.fullmatch(r"[a-z0-9_]+", item) for item in value):
                raise ValueError("Недопустимый код специализации")
            if kind == "ids" and any(not re.fullmatch(r"[0-9]{1,15}", item) for item in value):
                raise ValueError("ID должны быть числами")
            result[key] = list(dict.fromkeys(item.strip() for item in value))
        elif kind in ("levels", "employment") and isinstance(value, list):
            allowed = ("intern", "junior", "middle", "senior", "lead") if kind == "levels" else ("full", "part", "project", "internship")
            if any(not isinstance(item, str) or item not in allowed for item in value):
                raise ValueError(f"Недопустимый список {key}")
            result[key] = list(dict.fromkeys(value))
        elif kind == "options" and isinstance(value, list):
            if any(not isinstance(item, str) or item not in spec[2] for item in value):
                raise ValueError(f"Недопустимый список {key}")
            result[key] = list(dict.fromkeys(value))
        else:
            raise ValueError(f"Недопустимое значение фильтра {key}")
    if source == "avito" and result.get("salary_min") and result.get("salary_max") and result["salary_min"] > result["salary_max"]:
        raise ValueError("Минимальная зарплата больше максимальной")
    return result
