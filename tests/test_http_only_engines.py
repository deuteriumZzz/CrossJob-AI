from pathlib import Path
from unittest.mock import Mock

import pytest

import main
from src.job_sources.geekjob.client import GeekjobClient
from src.job_sources.getmatch.client import GetMatchClient
from src.job_sources.habr_career.client import HabrCareerClient


@pytest.mark.parametrize("client_class", [GeekjobClient, GetMatchClient, HabrCareerClient])
@pytest.mark.parametrize("fallback", [None, "false"])
def test_missing_http_session_never_launches_browser(monkeypatch, tmp_path, client_class, fallback):
    browser = Mock(side_effect=AssertionError("Browser must not start"))
    monkeypatch.setattr(client_class, "_acquire_driver", browser, raising=False)
    for module in ("geekjob", "getmatch", "habr_career"):
        monkeypatch.setattr(f"src.job_sources.{module}.client.init_browser", browser)
    monkeypatch.setattr("src.job_sources.geekjob.http_apply.apply_http", lambda *a: None)
    monkeypatch.setattr("src.job_sources.getmatch.http_apply.apply_with_profile", lambda *a: None)
    monkeypatch.setattr("src.job_sources.http_session.load_session", lambda *a: None)
    client = client_class.__new__(client_class)
    client.profile_dir = Path(tmp_path)
    if fallback is not None:
        client.allow_browser_fallback = fallback
    args = ("https://example.org/vacancy", tmp_path, "letter") if client_class is GeekjobClient else ("https://example.org/vacancy", "letter")
    with pytest.raises(RuntimeError, match="HTTP"):
        client.apply(*args)
    browser.assert_not_called()


def test_linkedin_search_does_not_start_browser(monkeypatch, tmp_path):
    (tmp_path / "resume.pdf").write_bytes(b"%PDF")
    (tmp_path / "job_application_profile.yaml").write_text("{}")
    monkeypatch.setattr(main, "JobApplicationProfile", lambda *args: None)
    monkeypatch.setattr(main.LinkedInSource, "search", lambda *args: [])
    monkeypatch.setattr(main, "LinkedInSession", Mock(side_effect=AssertionError("browser")))
    config = {"dataFolder": tmp_path, "outputFileDirectory": tmp_path, "linkedin": {"auto_apply": True, "allow_browser_fallback": "false"}}
    from src.job_sources.linkedin.http_apply import LinkedInHTTPApplyUnavailable

    with pytest.raises(LinkedInHTTPApplyUnavailable):
        main.search_and_apply_linkedin(config, "test")


def test_avito_does_not_start_browser_by_default(monkeypatch, tmp_path):
    (tmp_path / "resume.pdf").write_bytes(b"%PDF")
    monkeypatch.setattr(main, "is_still_blocked", lambda *args: False)
    monkeypatch.setattr(main, "AvitoSession", Mock(side_effect=AssertionError("browser")))
    config = {"dataFolder": tmp_path, "outputFileDirectory": tmp_path, "avito": {"auto_apply": True, "allow_browser_fallback": "false"}}
    with pytest.raises(RuntimeError, match="HTTP"):
        main.search_and_apply_avito(config, "test")
