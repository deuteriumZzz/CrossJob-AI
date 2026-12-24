import json
import time

import pytest

from backend.platforms.common.http_session import (
    load_session,
    platform_session_dir,
)
from backend.platforms.common.session_import import import_session


def test_import_filters_domains_and_expiry(tmp_path):
    source = tmp_path / "cookies.json"
    source.write_text(
        json.dumps(
            {
                "cookies": [
                    {
                        "name": "ok",
                        "value": "secret",
                        "domain": ".getmatch.ru",
                        "expirationDate": time.time() + 1000,
                    },
                    {
                        "name": "expired",
                        "value": "old",
                        "domain": "getmatch.ru",
                        "expirationDate": 1,
                    },
                    {
                        "name": "other",
                        "value": "private",
                        "domain": "example.org",
                    },
                ]
            }
        )
    )
    target = platform_session_dir(tmp_path, "getmatch")
    assert import_session("getmatch", source, tmp_path) == 1
    with load_session(target, ("getmatch.ru",)) as client:
        assert client.cookies.get("ok") == "secret"
        assert len(client.cookies) == 1
    assert (target / ".crossjob_http_cookies.json").stat().st_mode & 0o077 == 0


def test_invalid_import_preserves_existing_session(tmp_path):
    source = tmp_path / "cookies.json"
    source.write_text(
        json.dumps([{"name": "x", "value": "y", "domain": "evilgetmatch.ru"}])
    )
    target = platform_session_dir(tmp_path, "getmatch")
    target.mkdir(parents=True)
    stored = target / ".crossjob_http_cookies.json"
    stored.write_text("previous")
    with pytest.raises(ValueError):
        import_session("getmatch", source, tmp_path)
    assert stored.read_text() == "previous"


def test_legacy_cookie_jar_remains_usable(tmp_path):
    legacy = tmp_path / ".chrome_profile_geekjob"
    legacy.mkdir()
    (legacy / ".crossjob_http_cookies.json").write_text("[]")
    assert platform_session_dir(tmp_path, "geekjob") == legacy
