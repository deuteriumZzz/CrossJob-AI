import json
from urllib.parse import parse_qs

import httpx
import pytest

from backend.platforms.common import auth as auth


def _mock_client(handler):
    return httpx.Client(
        transport=httpx.MockTransport(handler), follow_redirects=True
    )


def _geekjob_handler(calls, *, bad_code=False):
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.host, request.url.path))
        if request.method == "GET" and request.url.path == "/signin/geek":
            return httpx.Response(
                200,
                text="<html>signin</html>",
                headers={
                    "Set-Cookie": "sid=first; Path=/; Domain=.geekjob.ru"
                },
                request=request,
            )
        if request.method == "POST" and request.url.path == "/json/signin":
            payload = json.loads(request.content)
            assert payload["email"] == "user@example.com"
            assert payload["device"]["cookie"] == "sid=first"
            return httpx.Response(
                200,
                json={"message": "ok"},
                headers={
                    "Set-Cookie": "sid=login; Path=/; Domain=.geekjob.ru"
                },
                request=request,
            )
        if request.method == "POST" and request.url.path == "/cgi/auth":
            form = parse_qs(request.content.decode())
            assert form == {
                "email": ["user@example.com"],
                "type": ["geek"],
                "code": ["123456"],
            }
            if bad_code:
                return httpx.Response(
                    200,
                    text="<div class='ui message error'>Не смогли авторизировать</div>",
                    request=request,
                )
            return httpx.Response(
                200,
                text="<html>ok</html>",
                headers={"Set-Cookie": "sid=auth; Path=/; Domain=.geekjob.ru"},
                request=request,
            )
        if request.method == "GET" and request.url.path == "/json/mycvlist":
            if bad_code:
                return httpx.Response(
                    200,
                    json={
                        "error": True,
                        "message": "Вы не авторизованы. Вам нужно войти",
                    },
                    request=request,
                )
            return httpx.Response(
                200, json={"data": [{"id": "cv"}]}, request=request
            )
        return httpx.Response(404, request=request)

    return handler


def test_geekjob_email_code_login_persists_session(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_geekjob_handler(calls))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        state = auth.start(tmp_path, "geekjob")
        assert state["mode"] == "http" and state["step"] == "email"
        state = auth.submit(tmp_path, "geekjob", {"email": "user@example.com"})
        assert state["step"] == "code"
        assert state["fields"][0]["name"] == "code"
        assert "user@example.com" in state["message"]
        state = auth.submit(tmp_path, "geekjob", {"action": "resend"})
        assert state["step"] == "code"
        assert "повторно" in state["message"]
        assert "maxlength" not in state["fields"][0]
        state = auth.submit(tmp_path, "geekjob", {"code": " 123 456 "})
        assert state["connected"] is True and state["step"] == "done"
    finally:
        auth.cancel(tmp_path, "geekjob")
    assert calls.count(("POST", "geekjob.ru", "/json/signin")) == 2
    assert ("POST", "geekjob.ru", "/cgi/auth") in calls
    cookie_file = (
        tmp_path / ".http_sessions" / "geekjob" / ".crossjob_http_cookies.json"
    )
    cookies = json.loads(cookie_file.read_text(encoding="utf-8"))
    assert any(
        item["name"] == "sid" and item["value"] == "auth" for item in cookies
    )
    connected = {
        row["id"]: row["connected"]
        for row in auth.status(tmp_path)["platforms"]
    }
    assert connected["geekjob"] is True


def test_geekjob_wrong_code_keeps_form_active(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_geekjob_handler(calls, bad_code=True))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        auth.start(tmp_path, "geekjob")
        auth.submit(tmp_path, "geekjob", {"email": "user@example.com"})
        with pytest.raises(ValueError, match="не принял код"):
            auth.submit(tmp_path, "geekjob", {"code": "123456"})
        state = auth.status(tmp_path, "geekjob")
        assert state["active"] is True and state["step"] == "code"
    finally:
        auth.cancel(tmp_path, "geekjob")


def _getmatch_handler(calls, *, password=False, wrong_code=False):
    otp_count = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.host, request.url.path))
        if request.method == "GET" and request.url.path == "/":
            return httpx.Response(
                200, text="<html>home</html>", request=request
            )
        if request.method == "POST" and request.url.path == "/api/auth/otp":
            payload = json.loads(request.content)
            assert payload == {
                "username": "user@example.com",
                "role": "candidate",
            }
            otp_count["n"] += 1
            return httpx.Response(
                200,
                json={
                    "sent_email": True,
                    "sent_tg": False,
                    "registered": True,
                    "password": password,
                },
                request=request,
            )
        if request.method == "POST" and request.url.path == "/api/auth/login":
            payload = json.loads(request.content)
            assert payload == {
                "login_username": "user@example.com",
                "password": "secret",
                "role": "candidate",
            }
            return httpx.Response(
                200,
                json={"authorized": True},
                headers={
                    "Set-Cookie": "session=gm; Path=/; Domain=.getmatch.ru"
                },
                request=request,
            )
        if (
            request.method == "POST"
            and request.url.path == "/api/auth/authorize"
        ):
            payload = json.loads(request.content)
            assert payload == {
                "login_username": "user@example.com",
                "code": "1234",
                "role": "candidate",
            }
            if wrong_code:
                return httpx.Response(
                    404, json={"detail": "Not Found"}, request=request
                )
            return httpx.Response(
                200,
                json={"authorized": True, "redirect_to": "/"},
                headers={
                    "Set-Cookie": "session=gm; Path=/; Domain=.getmatch.ru"
                },
                request=request,
            )
        if request.method == "GET" and request.url.path == "/api/auth/me":
            if "session=gm" in request.headers.get("cookie", ""):
                return httpx.Response(200, json={"id": 1}, request=request)
            return httpx.Response(
                401, json={"detail": "Login required"}, request=request
            )
        return httpx.Response(404, request=request)

    return handler


def test_getmatch_code_login_and_session(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_getmatch_handler(calls))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        state = auth.start(tmp_path, "getmatch")
        assert state["step"] == "username"
        state = auth.submit(
            tmp_path, "getmatch", {"username": "user@example.com"}
        )
        assert state["step"] == "code"
        state = auth.submit(tmp_path, "getmatch", {"action": "resend"})
        assert state["step"] == "code"
        state = auth.submit(tmp_path, "getmatch", {"code": "1234"})
        assert state["connected"] is True
    finally:
        auth.cancel(tmp_path, "getmatch")
    assert calls.count(("POST", "getmatch.ru", "/api/auth/otp")) == 2
    cookie_file = (
        tmp_path
        / ".http_sessions"
        / "getmatch"
        / ".crossjob_http_cookies.json"
    )
    cookies = json.loads(cookie_file.read_text(encoding="utf-8"))
    assert any(
        item["name"] == "session" and item["value"] == "gm" for item in cookies
    )


def test_getmatch_password_branch_when_site_requires_it(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_getmatch_handler(calls, password=True))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        auth.start(tmp_path, "getmatch")
        state = auth.submit(
            tmp_path, "getmatch", {"username": "user@example.com"}
        )
        assert state["step"] == "password"
        assert state["fields"][0]["name"] == "password"
        state = auth.submit(tmp_path, "getmatch", {"password": "secret"})
        assert state["connected"] is True
    finally:
        auth.cancel(tmp_path, "getmatch")


def test_getmatch_wrong_code_hides_raw_not_found(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_getmatch_handler(calls, wrong_code=True))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        auth.start(tmp_path, "getmatch")
        auth.submit(tmp_path, "getmatch", {"username": "user@example.com"})
        with pytest.raises(
            ValueError, match="Неверный код или аккаунт не найден"
        ):
            auth.submit(tmp_path, "getmatch", {"code": "1234"})
    finally:
        auth.cancel(tmp_path, "getmatch")


HABR_FORM = """
<form action="https://account.habr.com/ru/ident/in/form-token" method="post" id="ident-form">
  <input type="email" name="email">
  <input type="password" name="password">
  <input type="hidden" name="token" value="hidden-token">
  <div data-captcha="yandex" data-sitekey="sitekey"></div>
</form>
"""


def _habr_handler(calls, *, captcha=False, mfa=False, bad_password=False):
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.host, request.url.path))
        if request.method == "GET" and request.url.path == "/users/auth/tmid":
            return httpx.Response(
                200,
                text=HABR_FORM,
                headers={
                    "Set-Cookie": "mid=career; Path=/; Domain=career.habr.com"
                },
                request=request,
            )
        if request.method == "POST" and request.url.host == "account.habr.com":
            form = parse_qs(request.content.decode())
            assert form["token"] == ["hidden-token"]
            assert form["email"] == ["user@example.com"]
            assert form["password"] == ["secret"]
            assert request.headers.get("x-requested-with") == "XMLHttpRequest"
            if captcha:
                return httpx.Response(
                    200,
                    json={
                        "success": False,
                        "errors": {"smart-token": "Необходимо пройти капчу"},
                    },
                    request=request,
                )
            if bad_password:
                return httpx.Response(
                    200,
                    json={
                        "success": False,
                        "errors": {"password": "Неверный пароль"},
                    },
                    request=request,
                )
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "rurl": (
                        "https://account.habr.com/ru/mfa/check"
                        if mfa
                        else "https://career.habr.com/users/auth/tmid/callback_oauth?code=xyz"
                    ),
                },
                headers={
                    "Set-Cookie": "oas=sso; Domain=.habr.com; Path=/; Secure"
                },
                request=request,
            )
        if request.method == "GET" and request.url.path == "/ru/mfa/check":
            return httpx.Response(
                200, text='<form id="mfa-form-totp"></form>', request=request
            )
        if (
            request.method == "GET"
            and request.url.path == "/users/auth/tmid/callback_oauth"
        ):
            return httpx.Response(
                200,
                text="ok",
                headers={
                    "Set-Cookie": "auth=habr; Domain=.habr.com; Path=/; Secure"
                },
                request=request,
            )
        if request.method == "GET" and request.url.path == "/":
            return httpx.Response(
                200,
                text='<a href="/profile/notifications">notifications</a><script>{"userLogin":"tester"}</script>',
                request=request,
            )
        return httpx.Response(404, request=request)

    return handler


def test_habr_http_login_completes_oauth_and_saves_habr_cookies(
    tmp_path, monkeypatch
):
    calls = []
    client = _mock_client(_habr_handler(calls))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        state = auth.start(tmp_path, "habr_career")
        assert state["step"] == "credentials"
        names = [field["name"] for field in state["fields"]]
        assert names == ["email", "password"]
        state = auth.submit(
            tmp_path,
            "habr_career",
            {"email": "user@example.com", "password": "secret"},
        )
        assert state["connected"] is True
    finally:
        auth.cancel(tmp_path, "habr_career")
    assert ("POST", "account.habr.com", "/ru/ident/in/form-token") in calls
    assert (
        "GET",
        "career.habr.com",
        "/users/auth/tmid/callback_oauth",
    ) in calls
    cookie_file = (
        tmp_path
        / ".http_sessions"
        / "habr_career"
        / ".crossjob_http_cookies.json"
    )
    cookies = json.loads(cookie_file.read_text(encoding="utf-8"))
    assert any(
        item["name"] == "auth" and item["domain"] == ".habr.com"
        for item in cookies
    )
    assert any(
        item["domain"].lstrip(".") == "career.habr.com" for item in cookies
    )


def test_habr_captcha_returns_browser_fallback_state(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_habr_handler(calls, captcha=True))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        auth.start(tmp_path, "habr_career")
        state = auth.submit(
            tmp_path,
            "habr_career",
            {"email": "user@example.com", "password": "secret"},
        )
        assert state["active"] is True
        assert state["connected"] is False
        assert state["step"] == "captcha"
        assert state["browser_fallback"] is True
        assert "окно Chrome" in state["message"]
    finally:
        auth.cancel(tmp_path, "habr_career")


def test_habr_mfa_returns_browser_fallback_state(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_habr_handler(calls, mfa=True))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        auth.start(tmp_path, "habr_career")
        state = auth.submit(
            tmp_path,
            "habr_career",
            {"email": "user@example.com", "password": "secret"},
        )
        assert state["step"] == "browser_required"
        assert state["browser_fallback"] is True
    finally:
        auth.cancel(tmp_path, "habr_career")


def test_habr_wrong_password_keeps_form_for_retry(tmp_path, monkeypatch):
    calls = []
    client = _mock_client(_habr_handler(calls, bad_password=True))
    monkeypatch.setattr(auth, "_new_http_client", lambda platform: client)
    monkeypatch.setattr(auth, "_schedule_expiry", lambda *_: None)
    try:
        auth.start(tmp_path, "habr_career")
        with pytest.raises(ValueError, match="Неверный пароль"):
            auth.submit(
                tmp_path,
                "habr_career",
                {"email": "user@example.com", "password": "secret"},
            )
        state = auth.status(tmp_path, "habr_career")
        assert state["active"] is True and state["step"] == "credentials"
        assert [f["name"] for f in state["fields"]] == ["email", "password"]
    finally:
        auth.cancel(tmp_path, "habr_career")


def test_http_submit_requires_active_session(tmp_path):
    with pytest.raises(ValueError, match="не активен"):
        auth.submit(tmp_path, "geekjob", {"email": "user@example.com"})


@pytest.mark.parametrize(
    "answer, signed_in",
    [
        ({"error": True, "message": "Вы не авторизованы. Войдите"}, False),
        ({"error": True}, False),
        ({"error": True, "message": "Добавьте резюме"}, True),
        ({"data": []}, True),
    ],
)
def test_geekjob_valid_code_survives_other_complaints(answer, signed_in):
    """Код верный, а на странице плашка про другое или в профиле нет резюме."""
    from backend.platforms.geekjob import auth as geekjob

    def handler(request):
        if request.url.path == "/cgi/auth":
            return httpx.Response(
                200, text="<div class='ui message error'>Подтвердите</div>"
            )
        return httpx.Response(200, json=answer)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    if signed_in:
        geekjob.submit_login_code(client, "user@example.com", "1234567")
    else:
        with pytest.raises(ValueError, match="не принял код"):
            geekjob.submit_login_code(client, "user@example.com", "1234567")
