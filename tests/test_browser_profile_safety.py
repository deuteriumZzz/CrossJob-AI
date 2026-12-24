import time
from unittest.mock import Mock

from backend.browser import chrome as chrome_utils
from backend.platforms.common import auth as platform_auth


def test_browser_profile_requires_verified_login(tmp_path, monkeypatch):
    profile = platform_auth._profile(tmp_path, "linkedin")
    cookies = profile / "Default" / "Network" / "Cookies"
    cookies.parent.mkdir(parents=True)
    cookies.touch()

    def connected():
        return next(
            p["connected"]
            for p in platform_auth.status(tmp_path)["platforms"]
            if p["id"] == "linkedin"
        )

    assert not connected()
    monkeypatch.setattr(platform_auth, "_verified", lambda *_: True)
    key = platform_auth._key(tmp_path, "linkedin")
    platform_auth._sessions[key] = (Mock(), time.monotonic())
    try:
        assert platform_auth.finish(tmp_path, "linkedin")["connected"]
        assert connected()
    finally:
        platform_auth.cancel(tmp_path, "linkedin")


def test_retry_does_not_force_kill_another_browser(tmp_path, monkeypatch):
    clear = Mock()
    monkeypatch.setattr(chrome_utils, "clear_stale_chrome_lock", clear)
    monkeypatch.setattr(
        chrome_utils, "_clear_stale_webdriver_manager_cache", Mock()
    )
    monkeypatch.setattr(chrome_utils, "_log_chrome_crash_diagnostics", Mock())
    monkeypatch.setattr(chrome_utils.time, "sleep", lambda _: None)
    monkeypatch.setattr(
        chrome_utils, "_with_resilient_get", lambda driver: driver
    )
    driver = Mock()
    build = Mock(side_effect=[RuntimeError("busy"), driver])
    assert (
        chrome_utils.launch_chrome_with_retry(
            build, tmp_path, force_cleanup=False
        )
        is driver
    )
    assert [call.kwargs["force"] for call in clear.call_args_list] == [
        False,
        False,
    ]
