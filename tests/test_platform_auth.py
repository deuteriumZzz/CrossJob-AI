from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from backend.api import app as server
from backend.api.routers import platform_auth as platform_auth_routes
from backend.platforms.common import auth as auth


def test_platform_profiles_are_separate(tmp_path):
    sites = [p for p in auth.PLATFORMS if p not in auth.FORM_ACCOUNTS]
    paths = {auth._profile(tmp_path, platform) for platform in sites}
    assert len(paths) == len(sites)
    # Google и Яндекс нужны одному агенту — профиль общий, но не с площадками
    forms = {auth._profile(tmp_path, p) for p in auth.FORM_ACCOUNTS}
    assert len(forms) == 1 and not forms & paths


def test_form_account_login_is_remembered(tmp_path, monkeypatch):
    """Вход в Google: пока человек вводит пароль, страницу не трогаем;
    вошёл — окно закрывается, а вход помнится отдельно от Яндекса."""
    window = Mock(
        current_url="https://accounts.google.com/v3/signin",
        window_handles=["1"],
    )
    monkeypatch.setattr(auth.forms_browser, "LoginWindow", lambda _: window)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    monkeypatch.setattr(auth, "_watch_browser", lambda *_: None)
    try:
        assert auth.start(tmp_path, "google")["step"] == "browser"
        assert not auth.finish(tmp_path, "google")["connected"]
        window.get.assert_called_once()  # только открытие самого входа
        cookies = auth._profile(tmp_path, "google") / "Default" / "Cookies"
        cookies.parent.mkdir(parents=True)
        cookies.touch()
        window.current_url = "https://docs.google.com/forms/u/0/"
        assert auth.finish(tmp_path, "google")["connected"]
        window.quit.assert_called_once()
        accounts = {
            a["id"]: a["connected"] for a in auth.status(tmp_path)["accounts"]
        }
        assert accounts == {"google": True, "yandex": False}
    finally:
        auth.cancel(tmp_path, "google")


def test_forms_chrome_has_one_master_at_a_time(tmp_path, monkeypatch):
    from backend.browser import forms_browser

    driver = Mock(window_handles=["1"])
    monkeypatch.setattr(forms_browser, "_driver", None)
    monkeypatch.setattr(
        forms_browser, "open_personal_browser", lambda _, hidden: driver
    )
    agent = forms_browser.AgentWindow(tmp_path)
    with pytest.raises(forms_browser.Busy):
        forms_browser.LoginWindow(tmp_path)
    agent.quit()
    driver.quit.assert_called_once()
    window = forms_browser.LoginWindow(tmp_path)
    assert forms_browser.busy()
    window.quit()
    window.quit()  # второй раз замок не отпускает
    assert not forms_browser.busy()


def test_personal_chrome_keeps_web_protection(tmp_path):
    from backend.browser.chrome import chrome_browser_options

    flags = chrome_browser_options(tmp_path, personal=True).arguments
    assert "--disable-web-security" not in flags
    assert "--ignore-certificate-errors" not in flags


@pytest.mark.parametrize("platform", ["linkedin", "avito"])
def test_submit_never_accepts_passwords_for_browser_platforms(
    tmp_path, platform
):
    with pytest.raises(ValueError, match="вручную"):
        auth.submit(
            tmp_path,
            platform,
            {"identifier": "test@example.com", "password": "x"},
        )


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


def test_habr_browser_fallback_saves_http_compatible_cookies(
    tmp_path, monkeypatch
):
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
            driver,
            auth._profile(tmp_path, "habr_career"),
            ("career.habr.com", "habr.com"),
        )
    finally:
        auth.cancel(tmp_path, "habr_career")


@pytest.mark.parametrize(
    "platform,expected_step",
    [
        ("geekjob", "email"),
        ("getmatch", "username"),
        ("habr_career", "credentials"),
    ],
)
def test_http_platforms_start_without_browser(
    tmp_path, monkeypatch, platform, expected_step
):
    monkeypatch.setattr(
        auth, "_browser", lambda *_: pytest.fail("browser must not start")
    )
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
    monkeypatch.setattr(
        platform_auth_routes,
        "get_ctx",
        lambda: SimpleNamespace(output_folder=tmp_path),
    )
    status = Mock(
        return_value={
            "active": True,
            "connected": False,
            "step": "browser",
            "fields": [],
            "message": "",
        }
    )
    monkeypatch.setattr(auth, "status", status)

    async def loopback_app(scope, receive, send):
        if scope["type"] == "http":
            scope = {**scope, "client": ("127.0.0.1", 12345)}
        await server.app(scope, receive, send)

    with TestClient(loopback_app, base_url="http://127.0.0.1:8000") as client:
        assert (
            client.get("/api/platform-auth/getmatch/status").status_code == 200
        )
        assert (
            client.get(
                "/api/platform-auth/getmatch/status",
                headers={"Host": "evil.example"},
            ).status_code
            == 403
        )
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
        assert (
            "не подтверждён" in auth.finish(tmp_path, "habr_career")["message"]
        )
    finally:
        auth.cancel(tmp_path, "habr_career")


def test_api_local_origin_and_csrf(tmp_path, monkeypatch):
    monkeypatch.setattr(
        platform_auth_routes,
        "get_ctx",
        lambda: SimpleNamespace(output_folder=tmp_path),
    )
    start = Mock(return_value={"active": True})
    monkeypatch.setattr(auth, "start", start)
    browser = Mock(return_value={"active": True, "mode": "browser"})
    monkeypatch.setattr(auth, "start_browser", browser)

    async def loopback_app(scope, receive, send):
        if scope["type"] == "http":
            scope = {**scope, "client": ("127.0.0.1", 12345)}
        await server.app(scope, receive, send)

    with TestClient(loopback_app, base_url="http://127.0.0.1:8000") as client:
        path = "/api/platform-auth/getmatch/start"
        assert client.post(path).status_code == 403
        assert (
            client.post(
                path,
                headers={
                    "X-CrossJob-Auth": "1",
                    "Origin": "https://evil.example",
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                path, headers={"X-CrossJob-Auth": "1", "Host": "evil.example"}
            ).status_code
            == 403
        )
        assert (
            client.get(
                "/api/platform-auth", headers={"Host": "evil.example"}
            ).status_code
            == 403
        )
        assert (
            client.post(
                path,
                headers={
                    "X-CrossJob-Auth": "1",
                    "Origin": "http://127.0.0.1:8000",
                },
            ).status_code
            == 200
        )
        browser_path = "/api/platform-auth/habr_career/browser"
        assert (
            client.post(
                browser_path,
                headers={
                    "X-CrossJob-Auth": "1",
                    "Origin": "http://127.0.0.1:8000",
                },
            ).status_code
            == 200
        )
    start.assert_called_once_with(tmp_path, "getmatch")
    browser.assert_called_once_with(tmp_path, "habr_career")


def _open_login(tmp_path, monkeypatch, verified):
    driver = Mock()
    driver.window_handles = ["window"]
    back = Mock()
    monkeypatch.setattr(auth, "_browser", lambda *_: driver)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    monkeypatch.setattr(auth, "_looks_verified", lambda *_: verified)
    monkeypatch.setattr(auth, "_WATCH_SECONDS", 0.01)
    monkeypatch.setattr(auth, "return_to_app", back)
    auth.start(tmp_path, "linkedin")
    return driver, back


def _wait(condition):
    deadline = auth.time.monotonic() + 5
    while not condition() and auth.time.monotonic() < deadline:
        auth.time.sleep(0.01)
    assert condition()


def test_login_closes_browser_and_returns_to_app(tmp_path, monkeypatch):
    """После входа Chrome закрывается сам, без кнопки в приложении."""
    driver, back = _open_login(tmp_path, monkeypatch, True)
    _wait(lambda: back.called)
    driver.quit.assert_called_once()
    marker = auth._profile(tmp_path, "linkedin") / ".crossjob_login_verified"
    assert marker.exists()


def test_closed_login_window_returns_without_login(tmp_path, monkeypatch):
    driver, back = _open_login(tmp_path, monkeypatch, False)
    auth.time.sleep(0.1)
    assert not back.called and not driver.quit.called
    driver.window_handles = []
    _wait(lambda: back.called)
    assert not auth.status(tmp_path, "linkedin")["connected"]


@pytest.mark.parametrize(
    "path,cookie,expected",
    [
        ("/feed/", {"value": "x"}, True),
        ("/feed/", None, False),
        ("/login/", {"value": "x"}, False),
        ("/checkpoint/challenge/1", {"value": "x"}, False),
    ],
)
def test_linkedin_login_signs(path, cookie, expected):
    driver = Mock()
    driver.current_url = "https://www.linkedin.com" + path
    driver.get_cookie.return_value = cookie
    assert auth._looks_verified(driver, "linkedin") is expected


def test_avito_guest_page_is_not_a_login():
    driver = Mock()
    driver.current_url = "https://www.avito.ru/"
    driver.find_elements.return_value = [object()]
    assert not auth._looks_verified(driver, "avito")
