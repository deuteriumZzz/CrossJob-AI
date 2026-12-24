import json
import time
from unittest.mock import Mock

from backend.platforms.common.http_session import (
    has_saved_session,
    load_session,
    save_browser_session,
)


def test_cookie_round_trip_only_keeps_site_cookies(tmp_path):
    driver = Mock()
    driver.get_cookies.return_value = [
        {
            "name": "session",
            "value": "secret",
            "domain": ".getmatch.ru",
            "secure": True,
        },
        {"name": "other", "value": "private", "domain": ".example.org"},
    ]
    save_browser_session(driver, tmp_path, ("getmatch.ru",))
    cookie_file = tmp_path / ".crossjob_http_cookies.json"
    assert [item["name"] for item in json.loads(cookie_file.read_text())] == [
        "session"
    ]
    assert cookie_file.stat().st_mode & 0o077 == 0
    assert has_saved_session(tmp_path, ("getmatch.ru",))
    with load_session(tmp_path, ("getmatch.ru",)) as session:
        assert session.cookies.get("session") == "secret"
    assert load_session(tmp_path, ("geekjob.ru",)) is None


def test_expired_or_invalid_cookies_are_ignored(tmp_path):
    cookie_file = tmp_path / ".crossjob_http_cookies.json"
    cookie_file.write_text(
        json.dumps(
            [
                {
                    "name": "expired",
                    "value": "x",
                    "domain": "getmatch.ru",
                    "expiry": time.time() - 10,
                },
                {
                    "name": "bad",
                    "value": "x",
                    "domain": "getmatch.ru",
                    "path": "relative",
                },
                {"name": "bad", "value": "x", "domain": "evilgetmatch.ru"},
                None,
            ]
        )
    )
    assert load_session(tmp_path, ("getmatch.ru",)) is None
    cookie_file.write_text("invalid JSON")
    assert load_session(tmp_path, ("getmatch.ru",)) is None


def test_no_site_cookies_does_not_overwrite_existing_file(tmp_path):
    driver = Mock()
    driver.get_cookies.return_value = []
    cookie_file = tmp_path / ".crossjob_http_cookies.json"
    cookie_file.write_text("previous")
    try:
        save_browser_session(driver, tmp_path, ("getmatch.ru",))
    except ValueError:
        pass
    else:
        raise AssertionError("Expected missing cookies to be rejected")
    assert cookie_file.read_text() == "previous"
