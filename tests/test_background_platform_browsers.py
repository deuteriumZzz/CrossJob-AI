import io
import zipfile
from unittest.mock import Mock

import pytest
import undetected_chromedriver

from backend.browser import chrome as chrome_module
from backend.browser.login import BrowserLoginRequired
from backend.platforms.avito import auth as avito_auth
from backend.platforms.avito import browser as avito
from backend.platforms.linkedin import auth as linkedin_auth
from backend.platforms.linkedin import browser as linkedin


@pytest.mark.parametrize(
    ("module", "launcher"),
    [(avito, "init_avito_browser"), (linkedin, "init_linkedin_browser")],
)
def test_automated_browser_is_headless(
    module, launcher, tmp_path, monkeypatch
):
    driver = Mock()
    chrome = Mock(return_value=driver)
    monkeypatch.setattr(undetected_chromedriver, "Chrome", chrome)
    monkeypatch.setattr(module, "clear_profile_cache", Mock())
    monkeypatch.setattr(module, "installed_chrome_major_version", lambda: 123)
    monkeypatch.setattr(module, "stealth_driver_path", lambda major: "driver")
    monkeypatch.setattr(
        module,
        "launch_chrome_with_retry",
        lambda build, profile, **kwargs: build(),
    )
    assert getattr(module, launcher)(tmp_path) is driver
    assert chrome.call_args.kwargs["headless"] is True


@pytest.mark.parametrize(
    ("module", "launcher"),
    [(avito, "init_avito_browser"), (linkedin, "init_linkedin_browser")],
)
def test_visible_browser_requires_explicit_choice(
    module, launcher, tmp_path, monkeypatch
):
    chrome = Mock(return_value=Mock())
    monkeypatch.setattr(undetected_chromedriver, "Chrome", chrome)
    monkeypatch.setattr(module, "clear_profile_cache", Mock())
    monkeypatch.setattr(module, "installed_chrome_major_version", lambda: 123)
    monkeypatch.setattr(module, "stealth_driver_path", lambda major: "driver")
    monkeypatch.setattr(
        module,
        "launch_chrome_with_retry",
        lambda build, profile, **kwargs: build(),
    )
    getattr(module, launcher)(tmp_path, headless=False)
    assert chrome.call_args.kwargs["headless"] is False


def test_linkedin_expired_session_never_opens_login(monkeypatch, tmp_path):
    driver = Mock(current_url="https://www.linkedin.com/login")
    monkeypatch.setattr(
        linkedin_auth, "init_linkedin_browser", lambda path: driver
    )
    navigate = Mock()
    monkeypatch.setattr(linkedin_auth, "get_with_retry", navigate)
    monkeypatch.setattr(linkedin_auth.time, "sleep", lambda seconds: None)
    session = linkedin_auth.LinkedInSession(tmp_path / ".linkedin_profile")
    with pytest.raises(BrowserLoginRequired, match="scripts.browser_login"):
        session.ensure_logged_in({})
    navigate.assert_called_once_with(driver, "https://www.linkedin.com/feed/")


def test_avito_expired_session_never_reveals_window(monkeypatch, tmp_path):
    monkeypatch.setattr(avito_auth, "init_avito_browser", lambda path: Mock())
    session = avito_auth.AvitoSession(tmp_path / ".chrome_profile_avito")
    monkeypatch.setattr(session, "warm_up", Mock())
    monkeypatch.setattr(session, "_is_logged_in", lambda: False)
    with pytest.raises(BrowserLoginRequired, match="scripts.browser_login"):
        session.ensure_logged_in({})


def test_stealth_driver_is_downloaded_once(tmp_path, monkeypatch):
    """Вживую 24.12: драйвер качался при каждом запуске, и обрыв сети
    подвешивал запуск навсегда."""
    from undetected_chromedriver.patcher import Patcher

    monkeypatch.setattr(Patcher, "data_path", str(tmp_path))
    source = Patcher(version_main=123)
    exe = source.exe_name
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr(
            f"chromedriver-{source.platform_name}/{exe}",
            b"head {window.cdc_adoQpoasnfa76pfcZLmcfl_Array = window.Array;"
            b" window.cdc_adoQpoasnfa76pfcZLmcfl_Object;} tail",
        )
    versions = Mock(json=lambda: {"milestones": {"123": {"version": "123.0"}}})
    get = Mock(side_effect=[versions, Mock(content=archive.getvalue())])
    monkeypatch.setattr(chrome_module.httpx, "get", get)

    first = chrome_module.stealth_driver_path(123)
    assert chrome_module.stealth_driver_path(123) == first
    assert get.call_count == 2
    assert all(c.kwargs["timeout"] for c in get.call_args_list)
    assert Patcher(executable_path=first).is_binary_patched()
    assert [p.name for p in tmp_path.iterdir()] == [first.rsplit("/", 1)[-1]]
    assert chrome_module.stealth_driver_path(None) is None


def test_windows_chrome_version_comes_from_its_folder(monkeypatch, tmp_path):
    import undetected_chromedriver as uc

    from backend.browser import chrome

    for name in ("150.0.7800.10", "151.0.7922.34", "SetupMetrics"):
        (tmp_path / name).mkdir()
    monkeypatch.setattr(chrome.sys, "platform", "win32")
    monkeypatch.setattr(
        uc, "find_chrome_executable", lambda: str(tmp_path / "chrome.exe")
    )
    assert chrome.installed_chrome_major_version() == 151
