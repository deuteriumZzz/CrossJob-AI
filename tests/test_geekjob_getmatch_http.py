from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.common.http_session import (
    HttpSessionRequired,
    SubmissionUncertain,
)
from backend.platforms.geekjob import http_apply as geek
from backend.platforms.getmatch import http_apply as match

LETTER = "Здравствуйте! Мне интересна эта вакансия и опыт вашей команды."
GEEK_ID = "a" * 24


def test_getmatch_reads_vacancy_from_next_data():
    import json

    payload = '{"initialVacancy":{"id":123,"is_active":true}}'
    page = (
        "<script>self.__next_f.push(" + json.dumps([1, payload]) + ")</script>"
    )
    assert match._vacancy_data(page) == {"id": 123, "is_active": True}
    assert (
        match._vacancy_data("<script>self.__next_f.push([0])</script>") == {}
    )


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
                return httpx.Response(
                    200, json={"responded": False, "data": [{"id": "cv"}]}
                )
            import json

            vacancy = json.dumps({"id": GEEK_ID, "ic": "x", "ci": "y"})
            return httpx.Response(200, text=f"window.Vacancy = {vacancy};")
        return httpx.Response(
            200,
            json={
                "already_applied": False,
                "verified": True,
                "location_id": "moscow",
            },
        )

    with (
        patch.object(platform, "load_session", return_value=_session(handle)),
        patch.object(platform, "wait_before_request") as wait,
        patch.object(platform, "note_rate_limit") as note,
        patch.object(
            match,
            "_vacancy_data",
            return_value={
                "id": "123",
                "offer_type": "vacancy",
                "is_active": True,
            },
        ),
        pytest.raises(SubmissionUncertain),
    ):
        if platform is geek:
            geek.apply_http(
                f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER
            )
        else:
            match.apply_with_profile(
                Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER
            )

    assert calls == ["GET"] * (2 if platform is geek else 3) + ["POST"]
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
        patch.object(
            match,
            "_vacancy_data",
            return_value={
                "id": "123",
                "offer_type": "vacancy",
                "is_active": True,
            },
        ),
    ):
        assert (
            match.apply_with_profile(
                Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER
            )
            is False
        )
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
                return httpx.Response(
                    200,
                    json={
                        "data": [{"id": "cv"}],
                        # вживую поле есть, только если отклик уже был
                        **({"responded": True} if "POST" in calls else {}),
                    },
                )
            import json

            vacancy = json.dumps({"id": GEEK_ID, "ic": "x", "ci": "y"})
            return httpx.Response(200, text=f"window.Vacancy = {vacancy};")
        return httpx.Response(
            200,
            json={
                "already_applied": False,
                "verified": True,
                "location_id": "moscow",
            },
        )

    with (
        patch.object(platform, "load_session", return_value=_session(handle)),
        patch.object(platform, "wait_before_request"),
        patch.object(
            match,
            "_vacancy_data",
            return_value={
                "id": "123",
                "offer_type": "vacancy",
                "is_active": True,
            },
        ),
    ):
        if platform is geek:
            assert geek.apply_http(
                f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER
            )
            assert calls == ["GET", "GET", "POST", "GET"]
        else:
            assert match.apply_with_profile(
                Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER
            )
            assert calls == ["GET", "GET", "GET", "POST"]


def test_geekjob_old_application_is_not_repeated():
    """О давнем отклике сайт говорит только счётчиком oldresponds."""
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.url.path.endswith("mycvlist"):
            return httpx.Response(
                200, json={"data": [{"id": "cv"}], "oldresponds": 1}
            )
        return httpx.Response(
            200,
            text='window.Vacancy = {"id": "%s", "ic": "x", "ci": "y"};'
            % GEEK_ID,
        )

    with (
        patch.object(geek, "load_session", return_value=_session(handle)),
        patch.object(geek, "wait_before_request"),
    ):
        assert (
            geek.apply_http(
                f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER
            )
            is False
        )
    assert calls == ["GET", "GET"]


def test_geekjob_without_resume_explains_and_does_not_submit():
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.url.path.endswith("mycvlist"):
            return httpx.Response(200, json={"user": {}, "data": []})
        return httpx.Response(
            200,
            text='window.Vacancy = {"id": "%s", "ic": "x", "ci": "y"};'
            % GEEK_ID,
        )

    with (
        patch.object(geek, "load_session", return_value=_session(handle)),
        patch.object(geek, "wait_before_request"),
        pytest.raises(HttpSessionRequired, match="нет резюме"),
    ):
        geek.apply_http(
            f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER
        )
    assert calls == ["GET", "GET"]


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
            geek.apply_http(
                f"https://geekjob.ru/vacancy/{GEEK_ID}", Path("/tmp"), LETTER
            )
        else:
            match.apply_with_profile(
                Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER
            )
    assert calls == ["GET"]
    assert note.call_args.args[1] == "120"


def test_getmatch_sends_profile_and_rejected_form_is_not_uncertain():
    """24.12: сайт стал требовать имя и город, форма без них — 422."""
    sent = []

    def handle(request):
        if request.method == "POST":
            sent.append(request.read().decode())
            detail = [{"loc": ["body", "location_id"], "msg": "required"}]
            return httpx.Response(422, json={"detail": detail})
        return httpx.Response(
            200,
            json={
                "already_applied": False,
                "verified": True,
                "first_name": "Ivan",
                "location_id": "murmansk",
                "citizenships": [{"location_id": "russia"}],
            },
        )

    vacancy = {"id": "123", "offer_type": "vacancy", "is_active": True}
    with (
        patch.object(match, "load_session", return_value=_session(handle)),
        patch.object(match, "wait_before_request"),
        patch.object(match, "_vacancy_data", return_value=vacancy),
        pytest.raises(RuntimeError, match="location_id") as error,
    ):
        match.apply_with_profile(
            Path("/tmp"), "https://getmatch.ru/vacancies/123", LETTER
        )
    assert not isinstance(error.value, SubmissionUncertain)
    assert len(sent) == 1
    for value in ("Ivan", "murmansk", "citizenships", LETTER):
        assert value in sent[0]


def test_getmatch_without_city_does_not_submit():
    with pytest.raises(RuntimeError, match="город"):
        match._form_fields({"first_name": "Ivan"}, LETTER)
