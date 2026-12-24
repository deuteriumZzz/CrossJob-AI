import json

from backend.platforms.common.http_session import (
    load_session,
    save_session_cookies,
)


def cookie(value, name="session"):
    return {
        "name": name,
        "value": value,
        "domain": ".geekjob.ru",
        "path": "/",
        "secure": True,
    }


def test_http_session_persists_rotated_cookies(tmp_path):
    save_session_cookies([cookie("old")], tmp_path, ("geekjob.ru",))
    with load_session(tmp_path, ("geekjob.ru",)) as session:
        session.cookies.set("session", "new", domain=".geekjob.ru", path="/")
    saved = load_session(tmp_path, ("geekjob.ru",))
    try:
        assert saved.cookies.get("session") == "new"
    finally:
        saved.close()


def test_stale_client_does_not_overwrite_newer_session(tmp_path):
    save_session_cookies([cookie("old")], tmp_path, ("geekjob.ru",))
    first = load_session(tmp_path, ("geekjob.ru",))
    second = load_session(tmp_path, ("geekjob.ru",))
    first.cookies.set("session", "new", domain=".geekjob.ru", path="/")
    first.close()
    second.cookies.set("session", "stale", domain=".geekjob.ru", path="/")
    second.close()
    saved = json.loads((tmp_path / ".crossjob_http_cookies.json").read_text())
    assert saved[0]["value"] == "new"
