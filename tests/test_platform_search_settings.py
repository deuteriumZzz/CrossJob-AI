from src.job_sources.filters import geekjob_search_params
from src.job_sources.filters import getmatch_locations, linkedin_search_params
from src.job_sources.platform_settings import (
    platform_search_preferences,
    platform_settings,
    validate_platform_settings,
)
import pytest


def test_geekjob_site_filters_are_validated():
    params = geekjob_search_params({
        "geekjob": {
            "search_tags": "12,34,invalid,12",
            "relocate": True,
            "exclude_agencies": True,
            "min_salary": 200000,
        }
    })
    assert params == {
        "t": "12,34", "rl": "1", "na": "1", "s": "1", "money": "200000",
    }


def test_geekjob_invalid_salary_does_not_change_default_search():
    assert geekjob_search_params({"geekjob": {"min_salary": -1}}) == {}


def test_platform_filters_are_isolated():
    config = {
        "remote": True,
        "levels": ["senior"],
        "geekjob": {"filter_remote": False, "filter_onsite": True},
        "getmatch": {"filter_levels": ["junior"], "search_locations": ["moscow"]},
    }
    geekjob = platform_search_preferences(config, "geekjob")
    getmatch = platform_search_preferences(config, "getmatch")
    assert geekjob["remote"] is False and geekjob["onsite"] is True
    assert getmatch["remote"] is True and getmatch["levels"] == ["junior"]
    assert config["levels"] == ["senior"]
    assert getmatch_locations(getmatch) == ["moscow"]


def test_native_filters_can_be_cleared():
    config = {"remote": True, "linkedin": {"work_types": [], "experience_codes": ["6"]}}
    params = linkedin_search_params(platform_search_preferences(config, "linkedin"))
    assert "f_WT" not in params
    assert params["f_E"] == "6"
    assert platform_settings(config)["headhunter"]["careful"] is True


def test_rejects_invalid_or_foreign_settings():
    with pytest.raises(ValueError):
        validate_platform_settings("avito", {"qualification": "senior"})
    with pytest.raises(ValueError):
        validate_platform_settings("linkedin", {"job_types": ["invalid"]})
    with pytest.raises(ValueError):
        validate_platform_settings("geekjob", {"auto_apply": True})
