from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from backend.jobs.filters import linkedin_search_params
from backend.platforms.avito import native_filters
from backend.platforms.avito.native_filters import (
    _CONTROL_SCRIPT,
    _SALARY_SCRIPT,
    AvitoFilterError,
    apply_native_filters,
)
from backend.platforms.common.settings import validate_platform_settings


def test_linkedin_native_filters_are_validated_and_sent():
    values = {
        "company_ids": ["123", "456"],
        "sort_by": "DD",
    }
    clean = validate_platform_settings("linkedin", values)
    params = linkedin_search_params({"linkedin": clean})
    assert params["f_C"] == "123,456"
    assert "f_I" not in params and "f_F" not in params
    assert params["sortBy"] == "DD"


def test_linkedin_native_filters_are_isolated_and_relevance_omitted():
    clean = validate_platform_settings(
        "linkedin", {"sort_by": "", "company_ids": ["123"]}
    )
    assert "sortBy" not in linkedin_search_params({"linkedin": clean})
    assert "f_C" not in linkedin_search_params({"getmatch": clean})
    with pytest.raises(ValueError):
        validate_platform_settings("getmatch", {"company_ids": ["123"]})
    with pytest.raises(ValueError):
        validate_platform_settings(
            "linkedin", {"company_ids": ["bad&f_AL=false"]}
        )


def test_linkedin_job_types_come_from_general_employment():
    assert (
        linkedin_search_params({"employment_types": ["internship", "part"]})[
            "f_JT"
        ]
        == "I,P"
    )


def test_avito_native_filters_validate_ranges_and_options():
    values = {
        "schedule": "shift",
        "feature": "daily_pay",
        "salary_min": 50000,
        "salary_max": 90000,
    }
    assert validate_platform_settings("avito", values) == values
    with pytest.raises(ValueError):
        validate_platform_settings("avito", {"schedule": "unknown"})
    with pytest.raises(ValueError):
        validate_platform_settings(
            "avito", {"salary_min": 90000, "salary_max": 50000}
        )


class FakeAvitoPage:
    def __init__(self, available=True):
        self.current_url = "https://www.avito.ru/search?q=test"
        self.available = available
        self.calls = []

    def find_elements(self, *_):
        return ["submit"]

    def execute_script(self, script, *args):
        self.calls.append((script, args))
        if script in (_CONTROL_SCRIPT, _SALARY_SCRIPT):
            return self.available
        self.current_url += "&f=selected"
        return None


def test_avito_native_controls_are_verified_after_submit():
    page = FakeAvitoPage()
    apply_native_filters(
        page,
        {"schedule": "shift", "feature": "daily_pay", "salary_min": 50000},
    )
    assert (_CONTROL_SCRIPT, ("Сменный", "read")) in page.calls
    assert (_CONTROL_SCRIPT, ("Ежедневные выплаты", "read")) in page.calls
    assert (_SALARY_SCRIPT, ("От", "50000", "read")) in page.calls


def test_avito_missing_native_control_stops_before_submit(monkeypatch):
    monkeypatch.setattr(native_filters, "CONFIRM_SECONDS", 0)
    page = FakeAvitoPage(available=False)
    with pytest.raises(AvitoFilterError):
        apply_native_filters(page, {"schedule": "shift"})
    assert page.current_url == "https://www.avito.ru/search?q=test"


def test_avito_shows_the_chosen_value_late(monkeypatch):
    """Вживую 24.12: зарплата появлялась в поле через секунду."""
    monkeypatch.setattr(native_filters.time, "sleep", lambda _: None)
    driver = SimpleNamespace(
        execute_script=Mock(side_effect=[False, False, True])
    )
    assert native_filters._confirmed(driver, "script", "От", "150000")
