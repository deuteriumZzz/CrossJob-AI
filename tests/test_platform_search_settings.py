import pytest

from backend.jobs.filters import (
    geekjob_search_params,
    getmatch_locations,
    linkedin_search_params,
)
from backend.platforms.common.settings import (
    platform_settings,
    validate_platform_settings,
)


def test_geekjob_site_filters_are_validated():
    params = geekjob_search_params(
        {
            "geekjob": {
                "search_tags": "12,34,invalid,12",
                "relocate": True,
                "exclude_agencies": True,
                "min_salary": 200000,
            }
        }
    )
    assert params == {
        "t": "12,34",
        "rl": "1",
        "na": "1",
        "s": "1",
        "money": "200000",
    }


def test_geekjob_invalid_salary_does_not_change_default_search():
    assert geekjob_search_params({"geekjob": {"min_salary": -1}}) == {}


def test_old_platform_copies_no_longer_override_general():
    config = {
        "remote": True,
        "levels": ["senior"],
        "getmatch": {
            "filter_levels": ["junior"],
            "search_locations": ["moscow"],
        },
        "linkedin": {"work_types": [], "experience_codes": ["6"]},
    }
    assert getmatch_locations(config) == ["remote"]
    params = linkedin_search_params(config)
    assert params["f_WT"] == "2" and params["f_E"] == "4"
    assert "filter_remote" not in platform_settings(config)["geekjob"]


def test_rejects_invalid_or_foreign_settings():
    with pytest.raises(ValueError):
        validate_platform_settings("avito", {"qualification": "senior"})
    with pytest.raises(ValueError):
        validate_platform_settings("linkedin", {"job_types": ["F"]})
    with pytest.raises(ValueError):
        validate_platform_settings("habr_career", {"filter_remote": True})
    with pytest.raises(ValueError):
        validate_platform_settings("geekjob", {"auto_apply": True})
