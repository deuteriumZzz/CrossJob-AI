from types import SimpleNamespace
from unittest.mock import Mock

import httpx
import pytest

from backend.platforms.avito import search as avito_search
from backend.platforms.avito import source as avito_source
from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.linkedin import http_search
from backend.platforms.linkedin.http_search import (
    parse_public_cards,
    request_search_page,
)


@pytest.fixture(autouse=True)
def isolate_shared_pacing(monkeypatch):
    for module in (http_search, avito_search):
        monkeypatch.setattr(module, "wait_before_request", lambda _: None)
        monkeypatch.setattr(module, "note_rate_limit", lambda *args: None)


def test_linkedin_public_cards_are_deduplicated():
    html = """
    <div class="base-card" data-entity-urn="urn:li:jobPosting:123">
      <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/123"></a>
      <h3 class="base-search-card__title">Python developer</h3>
      <h4 class="base-search-card__subtitle">Example</h4>
      <span class="job-search-card__location">Remote</span>
    </div>
    """
    jobs = parse_public_cards(html + html)
    assert len(jobs) == 1
    assert jobs[0].external_id == "123"
    assert jobs[0].role == "Python developer"
    assert jobs[0].source == "linkedin"


@pytest.mark.parametrize("status", [403, 429])
def test_linkedin_block_stops_request(status, monkeypatch):
    monkeypatch.setattr(
        http_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=lambda _: None),
    )
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    monkeypatch.setattr(http_search, "_last_request", 0.0)
    client = Mock()
    client.get.return_value = httpx.Response(
        status, request=httpx.Request("GET", "https://www.linkedin.com")
    )
    with pytest.raises(PlatformBlockedError):
        request_search_page(client, {"keywords": "Python"})
    with pytest.raises(PlatformBlockedError):
        request_search_page(client, {"keywords": "Python"})
    assert client.get.call_count == 1


def test_avito_block_stops_navigation(monkeypatch):
    monkeypatch.setattr(
        avito_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=lambda _: None),
    )
    monkeypatch.setattr(avito_search, "_blocked_until", 0.0)
    monkeypatch.setattr(avito_search, "_last_navigation", 0.0)
    monkeypatch.setattr(avito_search, "dismiss_vpn_notice", lambda _: None)
    monkeypatch.setattr(
        avito_search,
        "raise_if_page_blocked",
        Mock(side_effect=PlatformBlockedError("blocked")),
    )
    driver = Mock()
    with pytest.raises(PlatformBlockedError):
        avito_search._navigate_protected(
            driver, "https://www.avito.ru/all/vakansii"
        )
    with pytest.raises(PlatformBlockedError):
        avito_search._navigate_protected(
            driver, "https://www.avito.ru/all/vakansii"
        )
    assert driver.get.call_count == 1


def test_linkedin_careful_interval(monkeypatch):
    sleep = Mock()
    monkeypatch.setattr(
        http_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=sleep),
    )
    monkeypatch.setattr(http_search, "_last_request", 100.0)
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    client = Mock()
    client.get.return_value = httpx.Response(
        200,
        text="<html></html>",
        request=httpx.Request("GET", "https://www.linkedin.com"),
    )
    request_search_page(client, {})
    sleep.assert_called_once_with(12.0)


def test_avito_careful_interval(monkeypatch):
    sleep = Mock()
    monkeypatch.setattr(
        avito_search,
        "time",
        SimpleNamespace(monotonic=lambda: 100.0, sleep=sleep),
    )
    monkeypatch.setattr(avito_search, "_last_navigation", 100.0)
    monkeypatch.setattr(avito_search, "_blocked_until", 0.0)
    monkeypatch.setattr(avito_search, "dismiss_vpn_notice", lambda _: None)
    monkeypatch.setattr(avito_search, "raise_if_page_blocked", lambda _: None)
    avito_search._navigate_protected(
        Mock(), "https://www.avito.ru/all/vakansii"
    )
    assert sleep.call_args_list[0].args == (12.0,)


def test_avito_explicitly_cleared_filters_do_not_use_legacy(monkeypatch):
    search = Mock(return_value=[])
    monkeypatch.setattr(avito_source, "search_jobs", search)
    monkeypatch.setattr(
        avito_source, "effective_list", lambda *args: ["Python"]
    )
    avito_source.AvitoSource(object()).search(
        {
            "avito": {
                "remote_only": True,
                "employment_type": "full_time",
                "filter_remote": False,
                "filter_hybrid": False,
                "filter_onsite": False,
                "filter_employment_types": [],
            }
        }
    )
    assert search.call_args.args[2] is False
    assert search.call_args.args[4] == ""


def test_avito_waits_for_results(monkeypatch):
    """Вживую 24.12: недогруженная выдача читалась как «0 вакансий»."""
    monkeypatch.setattr(avito_search, "_navigate_protected", Mock())
    monkeypatch.setattr(avito_search.time, "sleep", lambda _: None)
    monkeypatch.setattr(avito_search, "raise_if_page_blocked", lambda _: None)
    driver = Mock(page_source="<html></html>")
    driver.execute_script.side_effect = [0, 0, 8]
    assert avito_search.search_jobs(driver, "Python") == []
    assert driver.execute_script.call_count == 3

    monkeypatch.setattr(avito_search, "RESULTS_WAIT_SECONDS", -1)
    driver.execute_script.side_effect = [0, "504"]
    assert avito_search.search_jobs(driver, "Python") == []
    driver.execute_script.side_effect = [0, ""]
    with pytest.raises(RuntimeError):
        avito_search.search_jobs(driver, "Python")


def test_avito_opens_fresh_browser_for_each_next_position(monkeypatch):
    """Вживую 24.12: 3–4-я страница в одном браузере замирала на минуты."""
    used = []
    monkeypatch.setattr(
        avito_source,
        "search_jobs",
        lambda driver, *a: used.append(driver) or [],
    )
    monkeypatch.setattr(
        avito_source, "effective_list", lambda *args: ["a", "b", "c"]
    )
    fresh = Mock(side_effect=["second", "third"])
    avito_source.AvitoSource("first", fresh).search({"avito": {}})
    assert used == ["first", "second", "third"]


def test_linkedin_newest_first_is_sorted_by_us(monkeypatch):
    """Выдача без входа не меняет порядок от sortBy=DD."""
    from backend.platforms.linkedin import http_search

    def card(job_id, day):
        return (
            f'<div class="base-card" data-entity-urn="urn:li:jobPosting:{job_id}">'
            f'<h3 class="base-search-card__title">Python</h3>'
            f'<time datetime="2026-12-{day}"></time></div>'
        )

    html = card(1, 10) + card(2, 22) + card(3, 17)
    monkeypatch.setattr(http_search, "request_search_page", lambda *a: html)

    def ids(sort_by):
        jobs = http_search.search_public_jobs(
            None, "Python", "usa", {"linkedin": {"sort_by": sort_by}}
        )
        return [job.external_id for job in jobs]

    assert ids("DD") == ["2", "3", "1"]
    assert ids("") == ["1", "2", "3"]
