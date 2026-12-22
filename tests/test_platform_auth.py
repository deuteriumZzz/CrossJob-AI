from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from src.job_sources import platform_auth as auth
from src.webui import api


@pytest.mark.parametrize("url", [
    "https://evil.example/", "http://geekjob.ru/", "https://geekjob.ru.evil.example/",
    "https://geekjob.ru@evil.example/", "file:///etc/passwd",
])
def test_rejects_unknown_navigation(url):
    assert not auth._allowed(url, "geekjob")


def test_platform_profiles_are_separate(tmp_path):
    paths = {auth._profile(tmp_path, platform) for platform in auth.PLATFORMS}
    assert len(paths) == len(auth.PLATFORMS)


@pytest.mark.parametrize("platform", ["linkedin", "avito"])
def test_submit_never_accepts_passwords_for_browser_platforms(tmp_path, platform):
    with pytest.raises(ValueError, match="вручную"):
        auth.submit(tmp_path, platform, {"identifier": "test@example.com", "password": "x"})


def test_browser_start_status_finish_isolation(tmp_path, monkeypatch):
    driver = Mock()
    driver.window_handles = ["window"]
    driver.current_url = "https://www.linkedin.com/feed/"
    monkeypatch.setattr(auth, "_browser", lambda *_: driver)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    monkeypatch.setattr(auth, "_looks_verified", lambda *_: False)
    monkeypatch.setattr(auth, "_verified", lambda *_: True)
    profile = auth._profile(tmp_path, "linkedin")
    cookie_db = profile / "Default" / "Network" / "Cookies"
    cookie_db.parent.mkdir(parents=True)
    cookie_db.touch()
    try:
        state = auth.start(tmp_path, "linkedin")
        assert state["active"] is True and state["step"] == "browser"
        assert state["mode"] == "browser"
        assert auth.status(tmp_path, "linkedin")["active"] is True
        assert auth.finish(tmp_path, "linkedin")["connected"]
        driver.quit.assert_called_once()
        assert auth.status(tmp_path, "linkedin")["active"] is False
        assert auth.status(tmp_path, "linkedin")["connected"] is True
    finally:
        auth.cancel(tmp_path, "linkedin")


def test_habr_browser_fallback_saves_http_compatible_cookies(tmp_path, monkeypatch):
    driver = Mock()
    driver.window_handles = ["window"]
    driver.current_url = "https://career.habr.com/"
    monkeypatch.setattr(auth, "_browser", lambda *_: driver)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    monkeypatch.setattr(auth, "_looks_verified", lambda *_: False)
    monkeypatch.setattr(auth, "_verified", lambda *_: True)
    save = Mock()
    monkeypatch.setattr(auth, "save_browser_session", save)
    try:
        state = auth.start_browser(tmp_path, "habr_career")
        assert state["active"] is True and state["mode"] == "browser"
        assert auth.finish(tmp_path, "habr_career")["connected"]
        save.assert_called_once_with(
            driver, auth._profile(tmp_path, "habr_career"), ("career.habr.com", "habr.com")
        )
    finally:
        auth.cancel(tmp_path, "habr_career")


@pytest.mark.parametrize("platform,expected_step", [
    ("geekjob", "email"),
    ("getmatch", "username"),
    ("habr_career", "credentials"),
])
def test_http_platforms_start_without_browser(tmp_path, monkeypatch, platform, expected_step):
    monkeypatch.setattr(auth, "_browser", lambda *_: pytest.fail("browser must not start"))
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        state = auth.start(tmp_path, platform)
        assert state["active"] is True
        assert state["mode"] == "http"
        assert state["step"] == expected_step
        assert state["fields"]
        assert auth.status(tmp_path, platform)["active"] is True
    finally:
        auth.cancel(tmp_path, platform)


@pytest.mark.parametrize("platform", ["geekjob", "getmatch"])
def test_http_only_platforms_reject_browser_fallback(tmp_path, platform):
    with pytest.raises(ValueError, match="без окна браузера"):
        auth.start_browser(tmp_path, platform)


def test_status_endpoint_is_local_and_works(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "get_ctx", lambda: SimpleNamespace(output_folder=tmp_path))
    status = Mock(return_value={"active": True, "connected": False, "step": "browser", "fields": [], "message": ""})
    monkeypatch.setattr(auth, "status", status)

    async def loopback_app(scope, receive, send):
        if scope["type"] == "http":
            scope = {**scope, "client": ("127.0.0.1", 12345)}
        await api.app(scope, receive, send)

    with TestClient(loopback_app, base_url="http://127.0.0.1:8000") as client:
        assert client.get("/api/platform-auth/getmatch/status").status_code == 200
        assert client.get(
            "/api/platform-auth/getmatch/status", headers={"Host": "evil.example"}
        ).status_code == 403
    status.assert_called_once_with(tmp_path, "getmatch")


def test_finish_does_not_save_unverified_session(tmp_path, monkeypatch):
    driver = Mock()
    driver.window_handles = ["window"]
    driver.current_url = "https://career.habr.com/"
    key = auth._key(tmp_path, "habr_career")
    auth._sessions[key] = (driver, auth.time.monotonic())
    monkeypatch.setattr(auth, "_verified", lambda *_: False)
    monkeypatch.setattr(auth, "_looks_verified", lambda *_: False)
    save = Mock()
    monkeypatch.setattr(auth, "save_browser_session", save)
    try:
        assert not auth.finish(tmp_path, "habr_career")["connected"]
        save.assert_not_called()
        assert "не подтверждён" in auth.finish(tmp_path, "habr_career")["message"]
    finally:
        auth.cancel(tmp_path, "habr_career")


def test_api_local_origin_and_csrf(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "get_ctx", lambda: SimpleNamespace(output_folder=tmp_path))
    start = Mock(return_value={"active": True})
    monkeypatch.setattr(auth, "start", start)
    browser = Mock(return_value={"active": True, "mode": "browser"})
    monkeypatch.setattr(auth, "start_browser", browser)

    async def loopback_app(scope, receive, send):
        if scope["type"] == "http":
            scope = {**scope, "client": ("127.0.0.1", 12345)}
        await api.app(scope, receive, send)

    with TestClient(loopback_app, base_url="http://127.0.0.1:8000") as client:
        path = "/api/platform-auth/getmatch/start"
        assert client.post(path).status_code == 403
        assert client.post(path, headers={"X-CrossJob-Auth": "1", "Origin": "https://evil.example"}).status_code == 403
        assert client.post(path, headers={"X-CrossJob-Auth": "1", "Host": "evil.example"}).status_code == 403
        assert client.get("/api/platform-auth", headers={"Host": "evil.example"}).status_code == 403
        assert client.post(path, headers={"X-CrossJob-Auth": "1", "Origin": "http://127.0.0.1:8000"}).status_code == 200
        browser_path = "/api/platform-auth/habr_career/browser"
        assert client.post(browser_path, headers={"X-CrossJob-Auth": "1", "Origin": "http://127.0.0.1:8000"}).status_code == 200
    start.assert_called_once_with(tmp_path, "getmatch")
    browser.assert_called_once_with(tmp_path, "habr_career")
