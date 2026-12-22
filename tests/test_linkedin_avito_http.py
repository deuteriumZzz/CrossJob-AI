from unittest.mock import Mock
from types import SimpleNamespace

import httpx
import pytest

from src.job_sources.block_detection import PlatformBlockedError
from src.job_sources.avito import search as avito_search
from src.job_sources.avito import source as avito_source
from src.job_sources.linkedin import http_search
from src.job_sources.linkedin.http_search import parse_public_cards, request_search_page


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
    monkeypatch.setattr(http_search, "time", SimpleNamespace(monotonic=lambda: 100.0, sleep=lambda _: None))
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    monkeypatch.setattr(http_search, "_last_request", 0.0)
    client = Mock()
    client.get.return_value = httpx.Response(status, request=httpx.Request("GET", "https://www.linkedin.com"))
    with pytest.raises(PlatformBlockedError):
        request_search_page(client, {"keywords": "Python"})
    with pytest.raises(PlatformBlockedError):
        request_search_page(client, {"keywords": "Python"})
    assert client.get.call_count == 1


def test_avito_block_stops_navigation(monkeypatch):
    monkeypatch.setattr(avito_search, "time", SimpleNamespace(monotonic=lambda: 100.0, sleep=lambda _: None))
    monkeypatch.setattr(avito_search, "_blocked_until", 0.0)
    monkeypatch.setattr(avito_search, "_last_navigation", 0.0)
    monkeypatch.setattr(avito_search, "dismiss_vpn_notice", lambda _: None)
    monkeypatch.setattr(
        avito_search, "raise_if_page_blocked",
        Mock(side_effect=PlatformBlockedError("blocked")),
    )
    driver = Mock()
    with pytest.raises(PlatformBlockedError):
        avito_search._navigate_protected(driver, "https://www.avito.ru/all/vakansii")
    with pytest.raises(PlatformBlockedError):
        avito_search._navigate_protected(driver, "https://www.avito.ru/all/vakansii")
    assert driver.get.call_count == 1


@pytest.mark.parametrize("careful, interval", [(True, 12.0), (False, 8.0)])
def test_linkedin_careful_interval(monkeypatch, careful, interval):
    sleep = Mock()
    monkeypatch.setattr(http_search, "time", SimpleNamespace(monotonic=lambda: 100.0, sleep=sleep))
    monkeypatch.setattr(http_search, "_last_request", 100.0)
    monkeypatch.setattr(http_search, "_blocked_until", 0.0)
    client = Mock()
    client.get.return_value = httpx.Response(200, text="<html></html>", request=httpx.Request("GET", "https://www.linkedin.com"))
    request_search_page(client, {}, careful)
    sleep.assert_called_once_with(interval)


@pytest.mark.parametrize("careful, interval", [(True, 12.0), (False, 8.0)])
def test_avito_careful_interval(monkeypatch, careful, interval):
    sleep = Mock()
    monkeypatch.setattr(avito_search, "time", SimpleNamespace(monotonic=lambda: 100.0, sleep=sleep))
    monkeypatch.setattr(avito_search, "_last_navigation", 100.0)
    monkeypatch.setattr(avito_search, "_blocked_until", 0.0)
    monkeypatch.setattr(avito_search, "dismiss_vpn_notice", lambda _: None)
    monkeypatch.setattr(avito_search, "raise_if_page_blocked", lambda _: None)
    avito_search._navigate_protected(Mock(), "https://www.avito.ru/all/vakansii", careful)
    assert sleep.call_args_list[0].args == (interval,)


def test_avito_explicitly_cleared_filters_do_not_use_legacy(monkeypatch):
    search = Mock(return_value=[])
    monkeypatch.setattr(avito_source, "search_jobs", search)
    monkeypatch.setattr(avito_source, "effective_list", lambda *args: ["Python"])
    avito_source.AvitoSource(object()).search({
        "avito": {
            "remote_only": True,
            "employment_type": "full_time",
            "filter_remote": False,
            "filter_hybrid": False,
            "filter_onsite": False,
            "filter_employment_types": [],
        }
    })
    assert search.call_args.args[2] is False
    assert search.call_args.args[4] == ""
