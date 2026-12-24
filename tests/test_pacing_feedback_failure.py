from datetime import datetime, timedelta, timezone
from email.utils import format_datetime

import httpx
import pytest

from backend.platforms.common import request_pacing as pacing
from backend.platforms.common.block_detection import PlatformBlockedError


@pytest.mark.parametrize("status", [200, 429])
def test_feedback_failure_preserves_response_and_stops_requests(
    tmp_path, monkeypatch, status
):
    pacing._reset_for_tests()

    def fail_feedback(*args, **kwargs):
        raise OSError("state unavailable")

    monkeypatch.setattr(pacing.SharedRateLimiter, "feedback", fail_feedback)
    response = httpx.Response(status)
    try:
        with pacing.request_policy(
            "habr_career", {"outputFileDirectory": str(tmp_path)}
        ):
            pacing.wait_before_request("habr_career")
            result = pacing.perform_reserved_request(
                "habr_career", lambda: response
            )
            assert result is response
            if status == 429:
                pacing.note_rate_limit("habr_career")
            with pytest.raises(PlatformBlockedError):
                pacing.wait_before_request("habr_career")
    finally:
        pacing._reset_for_tests()


def test_forbidden_stops_immediately(tmp_path):
    with pacing.request_policy("getmatch", {"outputFileDirectory": tmp_path}):
        with pytest.raises(PlatformBlockedError):
            pacing.perform_reserved_request(
                "getmatch", lambda: httpx.Response(403)
            )
        with pytest.raises(PlatformBlockedError):
            pacing.wait_before_request("getmatch")


@pytest.mark.parametrize("retry_after", ["60", "invalid", "date"])
def test_retry_after_stops_requests(tmp_path, retry_after):
    if retry_after == "date":
        retry_after = format_datetime(
            datetime.now(timezone.utc) + timedelta(seconds=60), usegmt=True
        )
    with pacing.request_policy("getmatch", {"outputFileDirectory": tmp_path}):
        pacing.note_rate_limit("getmatch", retry_after)
        with pytest.raises(PlatformBlockedError):
            pacing.wait_before_request("getmatch")
