from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

from src.job_sources.block_detection import PlatformBlockedError
from src.job_sources.geekjob import http_apply as geek
from src.job_sources.getmatch import http_apply as match
from src.job_sources.http_session import SubmissionUncertain


LETTER = "Здравствуйте! Мне интересна эта вакансия и опыт вашей команды."
GEEK_ID = "a" * 24


def test_getmatch_reads_vacancy_from_next_data():
    import json

    payload = '{"initialVacancy":{"id":123,"is_active":true}}'
    page = "<script>self.__next_f.push(" + json.dumps([1, payload]) + ")</script>"
    assert match._vacancy_data(page) == {"id": 123, "is_active": True}
    assert match._vacancy_data("<script>self.__next_f.push([0])</script>") == {}


def _session(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.mark.parametrize("platform", [geek, match])
def test_post_rate_limit_is_uncertain_and_never_retried(platform):
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.method == "POST":
            return httpx.Response(429, headers={"Retry-After": "60"})
        if platform is geek:
            if request.url.path.endswith("mycvlist"):
                return httpx.Response(200, json={"responded": False, "data": [{"id": "cv"}]})
            import json

            vacancy = json.dumps({"id": GEEK_ID, "ic": "x", "ci": "y"})
            return httpx.Response(200, text=f"window.Vacancy = {vacancy};")
        return httpx.Response(200, json={"already_applied": False, "verified": True})

    with (
        patch.object(platform, "load_session", return_value=_session(handle)),
        patch.object(platform, "wait_before_request") as wait,
        patch.object(platform, "note_rate_limit") as note,
        patch.object(match, "_vacancy_data", return_value={"id": "123", "offer_type": "vacancy", "is_active": True}),
        pytest.raises(SubmissionUncertain),
    ):
        if platform is geek:
            geek.apply_http(f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER)
        else:
            match.apply_with_profile(Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER)

    assert calls == ["GET", "GET", "POST"]
    assert wait.call_count == len(calls)
    assert note.call_args.args[1] == "60"


def test_getmatch_existing_application_does_not_submit_or_fall_back():
    calls = []

    def handle(request):
        calls.append(request.method)
        return httpx.Response(200, json={"already_applied": True})

    with (
        patch.object(match, "load_session", return_value=_session(handle)),
        patch.object(match, "wait_before_request"),
        patch.object(match, "_vacancy_data", return_value={"id": "123", "offer_type": "vacancy", "is_active": True}),
    ):
        assert match.apply_with_profile(Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER) is False
    assert calls == ["GET", "GET"]


@pytest.mark.parametrize("platform", [geek, match])
def test_success_requires_confirmation(platform):
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.method == "POST":
            return httpx.Response(200, json={"application_id": "456"})
        if platform is geek:
            if request.url.path.endswith("mycvlist"):
                return httpx.Response(200, json={
                    "responded": "POST" in calls, "data": [{"id": "cv"}],
                })
            import json

            vacancy = json.dumps({"id": GEEK_ID, "ic": "x", "ci": "y"})
            return httpx.Response(200, text=f"window.Vacancy = {vacancy};")
        return httpx.Response(200, json={"already_applied": False, "verified": True})

    with (
        patch.object(platform, "load_session", return_value=_session(handle)),
        patch.object(platform, "wait_before_request"),
        patch.object(match, "_vacancy_data", return_value={"id": "123", "offer_type": "vacancy", "is_active": True}),
    ):
        if platform is geek:
            assert geek.apply_http(f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER)
            assert calls == ["GET", "GET", "POST", "GET"]
        else:
            assert match.apply_with_profile(Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER)
            assert calls == ["GET", "GET", "POST"]


@pytest.mark.parametrize("platform", [geek, match])
def test_preflight_block_stops_before_post(platform):
    calls = []

    def handle(request):
        calls.append(request.method)
        return httpx.Response(429, headers={"Retry-After": "120"})

    with (
        patch.object(platform, "load_session", return_value=_session(handle)),
        patch.object(platform, "wait_before_request"),
        patch.object(platform, "note_rate_limit") as note,
        pytest.raises(PlatformBlockedError),
    ):
        if platform is geek:
            geek.apply_http(f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER)
        else:
            match.apply_with_profile(Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER)
    assert calls == ["GET"]
    assert note.call_args.args[1] == "120"
