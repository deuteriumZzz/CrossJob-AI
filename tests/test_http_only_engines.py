from pathlib import Path
from unittest.mock import Mock

import pytest

from backend.platforms.avito import pipeline as avito_pipeline
from backend.platforms.geekjob.client import GeekjobClient
from backend.platforms.getmatch.client import GetMatchClient
from backend.platforms.habr_career.client import HabrCareerClient
from backend.platforms.linkedin import pipeline as linkedin_pipeline


@pytest.mark.parametrize(
    "client_class", [GeekjobClient, GetMatchClient, HabrCareerClient]
)
@pytest.mark.parametrize("fallback", [None, "false"])
def test_missing_http_session_never_launches_browser(
    monkeypatch, tmp_path, client_class, fallback
):
    browser = Mock(side_effect=AssertionError("Browser must not start"))
    monkeypatch.setattr(
        client_class, "_acquire_driver", browser, raising=False
    )
    for module in ("geekjob", "getmatch", "habr_career"):
        monkeypatch.setattr(
            f"backend.platforms.{module}.client.init_browser", browser
        )
    monkeypatch.setattr(
        "backend.platforms.geekjob.http_apply.apply_http", lambda *a: None
    )
    monkeypatch.setattr(
        "backend.platforms.getmatch.http_apply.apply_with_profile",
        lambda *a: None,
    )
    monkeypatch.setattr(
        "backend.platforms.common.http_session.load_session", lambda *a: None
    )
    client = client_class.__new__(client_class)
    client.profile_dir = Path(tmp_path)
    if fallback is not None:
        client.allow_browser_fallback = fallback
    args = (
        ("https://example.org/vacancy", tmp_path, "letter")
        if client_class is GeekjobClient
        else ("https://example.org/vacancy", "letter")
    )
    with pytest.raises(RuntimeError, match="HTTP"):
        client.apply(*args)
    browser.assert_not_called()


def test_linkedin_search_does_not_start_browser(monkeypatch, tmp_path):
    (tmp_path / "resume.pdf").write_bytes(b"%PDF")
    (tmp_path / "job_application_profile.yaml").write_text("{}")
    monkeypatch.setattr(
        linkedin_pipeline, "JobApplicationProfile", lambda *args: None
    )
    monkeypatch.setattr(
        linkedin_pipeline.LinkedInSource, "search", lambda *args: []
    )
    monkeypatch.setattr(
        linkedin_pipeline,
        "LinkedInSession",
        Mock(side_effect=AssertionError("browser")),
    )
    config = {
        "dataFolder": tmp_path,
        "outputFileDirectory": tmp_path,
        "linkedin": {"auto_apply": True, "allow_browser_fallback": "false"},
    }
    from backend.platforms.linkedin.http_apply import (
        LinkedInHTTPApplyUnavailable,
    )

    with pytest.raises(LinkedInHTTPApplyUnavailable):
        linkedin_pipeline.search_and_apply_linkedin(config, "test")


def test_avito_does_not_start_browser_by_default(monkeypatch, tmp_path):
    (tmp_path / "resume.pdf").write_bytes(b"%PDF")
    monkeypatch.setattr(
        avito_pipeline, "is_still_blocked", lambda *args: False
    )
    monkeypatch.setattr(
        avito_pipeline,
        "AvitoSession",
        Mock(side_effect=AssertionError("browser")),
    )
    config = {
        "dataFolder": tmp_path,
        "outputFileDirectory": tmp_path,
        "avito": {"auto_apply": True, "allow_browser_fallback": "false"},
    }
    with pytest.raises(RuntimeError, match="HTTP"):
        avito_pipeline.search_and_apply_avito(config, "test")
