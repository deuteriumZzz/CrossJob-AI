import pytest
from pydantic import ValidationError

from backend.api.schemas.headhunter import HHSearchRequest
from backend.platforms.headhunter.worker import (
    _native_query_filters,
    _search_argv,
    _watched,
)


def test_night_shift_label_reaches_cli_and_model():
    params = HHSearchRequest(
        labels=["night_shifts", "internship"]
    ).model_dump()
    argv = _search_argv(params, "python")
    i = argv.index("--label")
    assert argv[i + 1 : i + 3] == ["night_shifts", "internship"]


def test_day_schedule_and_zero_coordinates_reach_search():
    class Base:
        def _get_search_params(self, page):
            return {"page": page}

    operation = _watched(
        Base,
        lambda **kwargs: None,
        set(),
        {
            "work_schedule_by_days": ["FIVE_ON_TWO_OFF", "WEEKEND"],
            "sort_point_lng": 0.0,
        },
    )()
    query = operation._get_search_params(0)
    # через запятую hh отвечает 400 — нужен повторяемый параметр
    assert query["work_schedule_by_days"] == ["FIVE_ON_TWO_OFF", "WEEKEND"]
    assert query["sort_point_lng"] == 0.0
    assert _native_query_filters(
        {"work_schedule_by_days": ["FIVE_ON_TWO_OFF", "WEEKEND"]}
    )["work_schedule_by_days"] == ["FIVE_ON_TWO_OFF", "WEEKEND"]


@pytest.mark.parametrize(
    "values",
    [
        {"date_from": "2026-02-30"},
        {"date_from": "2026-02-02", "date_to": "2026-01-01"},
        {"top_lat": 20.0},
        {"sort_point_lat": 10.0},
        {
            "top_lat": 10.0,
            "bottom_lat": 20.0,
            "left_lng": 1.0,
            "right_lng": 2.0,
        },
    ],
)
def test_invalid_native_filters_are_rejected(values):
    with pytest.raises(ValidationError):
        HHSearchRequest(**values)


def test_date_range_takes_precedence_over_period():
    argv = _search_argv({"period": 7, "date_from": "2026-01-01"}, "python")
    assert "--period=7" not in argv


def test_geographic_filters_reach_cli_and_counts():
    params = {
        "top_lat": 56.0,
        "bottom_lat": 55.0,
        "left_lng": 36.0,
        "right_lng": 38.0,
        "sort_point_lat": 55.7,
        "sort_point_lng": 0.0,
    }
    argv = _search_argv(params, "python")
    query = _native_query_filters(params)
    for key, value in params.items():
        flag = "--" + key.replace("_", "-")
        assert argv[argv.index(flag) + 1] == str(value)
        assert query[key] == value


def test_native_filters_in_apply_argv():
    params = {
        "fmt": ["travel"],
        "schedule": "flyInFlyOut",
        "employment_values": ["full", "project"],
        "search_fields": ["name", "description"],
        "currency": "USD",
        "professional_role_ids": ["96"],
        "employer_ids": ["123"],
        "excluded_employer_ids": ["456"],
        "date_from": "2026-01-01",
        "date_to": "2026-02-01",
        "no_magic": True,
        "order_by": "salary_asc",
    }
    argv = _search_argv(params, "python")
    for flag, values in {
        "--work-format": ["FIELD_WORK"],
        "--schedule": ["flyInFlyOut"],
        "--employment": ["full", "project"],
        "--search-field": ["name", "description"],
        "--currency": ["USD"],
        "--professional-role": ["96"],
        "--employer-id": ["123"],
        "--excluded-employer-id": ["456"],
        "--date-from": ["2026-01-01"],
        "--date-to": ["2026-02-01"],
        "--order-by": ["salary_asc"],
    }.items():
        if flag == "--order-by":
            assert "--order-by=salary_asc" in argv
        else:
            i = argv.index(flag)
            assert argv[i + 1 : i + 1 + len(values)] == values
    assert "--no-magic" in argv


def test_native_filters_match_count_query():
    query = _native_query_filters(
        {
            "schedule": "shift",
            "employment_values": ["part", "project"],
            "search_fields": ["company_name"],
            "currency": "EUR",
            "professional_role_ids": ["1"],
            "employer_ids": ["2"],
            "excluded_employer_ids": ["3"],
            "date_from": "2026-01-01",
            "date_to": "2026-02-01",
            "no_magic": True,
        }
    )
    assert query == {
        "schedule": "shift",
        "employment": ["part", "project"],
        "search_field": ["company_name"],
        "currency": "EUR",
        "professional_role": ["1"],
        "employer_id": ["2"],
        "excluded_employer_id": ["3"],
        "date_from": "2026-01-01",
        "date_to": "2026-02-01",
        "no_magic": "true",
    }
