import httpx
import pytest

from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.common.http_session import SubmissionUncertain
from backend.platforms.habr_career.http_apply import apply_http

URL = "https://career.habr.com/vacancies/123"
PAGE = '<meta name="csrf-token" content="token"><script>{"userLogin":"tester"}</script>'


@pytest.fixture(autouse=True)
def no_pacing(monkeypatch):
    monkeypatch.setattr(
        "backend.platforms.common.request_pacing.wait_before_request",
        lambda _: None,
    )


def test_confirmed_application_survives_block_before_letter(monkeypatch):
    calls = []

    def pacing(_):
        if len(calls) == 2:
            raise PlatformBlockedError("cooldown")

    def handle(request):
        calls.append(request.method)
        if request.method == "GET":
            return httpx.Response(200, text=PAGE)
        return httpx.Response(201, json={"response": {"id": 42}})

    monkeypatch.setattr(
        "backend.platforms.common.request_pacing.wait_before_request", pacing
    )
    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        assert apply_http(client, URL, "letter") == (True, False)
    assert calls == ["GET", "POST"]


@pytest.mark.parametrize("status", [408, 500, 503, 302])
def test_ambiguous_post_is_never_reported_as_failed(status):
    def handle(request):
        if request.method == "GET":
            return httpx.Response(200, text=PAGE)
        return httpx.Response(status)

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(SubmissionUncertain):
            apply_http(client, URL, "letter")


def test_success_without_receipt_is_uncertain():
    def handle(request):
        if request.method == "GET":
            return httpx.Response(200, text=PAGE)
        return httpx.Response(200, json={"response": {}})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(SubmissionUncertain):
            apply_http(client, URL, "letter")


def test_rate_limited_post_is_never_retried(monkeypatch):
    limits = []
    monkeypatch.setattr(
        "backend.platforms.common.request_pacing.note_rate_limit",
        lambda *args: limits.append(args),
    )

    def handle(request):
        if request.method == "GET":
            return httpx.Response(200, text=PAGE)
        return httpx.Response(429, headers={"Retry-After": "60"})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(SubmissionUncertain):
            apply_http(client, URL, "letter")
    assert limits == [("habr_career", "60")]


def test_existing_application_is_not_sent_again():
    calls = []

    def handle(request):
        calls.append(request.method)
        return httpx.Response(
            200, text=PAGE + "<button><span>Посмотреть отклик</span></button>"
        )

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        assert apply_http(client, URL, "letter") == (False, False)
    assert calls == ["GET"]


@pytest.mark.parametrize("receipt", ["../other", {}, False])
def test_invalid_receipt_never_patches(receipt):
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.method == "GET":
            return httpx.Response(200, text=PAGE)
        return httpx.Response(200, json={"response": {"id": receipt}})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(SubmissionUncertain):
            apply_http(client, URL, "letter")
    assert calls == ["GET", "POST"]
