import pytest

from src.job_sources import request_pacing as pacing
from src.job_sources.block_detection import PlatformBlockedError


def test_rate_limit_blocks_only_affected_platform(monkeypatch):
    monkeypatch.setattr(pacing.time, "monotonic", lambda: 100.0)
    pacing.note_rate_limit("example", "60")
    try:
        with pytest.raises(PlatformBlockedError):
            pacing.wait_before_request("example")
        pacing.wait_before_request("another")
    finally:
        pacing._reset_for_tests()


def test_invalid_retry_after_uses_cooldown(monkeypatch):
    monkeypatch.setattr(pacing.time, "monotonic", lambda: 100.0)
    pacing.note_rate_limit("example", "invalid")
    try:
        with pytest.raises(PlatformBlockedError):
            pacing.wait_before_request("example")
    finally:
        pacing._reset_for_tests()


def test_policy_is_scoped_to_platform_and_run(monkeypatch):
    clock = [100.0]
    monkeypatch.setattr(pacing.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(pacing.time, "sleep", lambda delay: clock.__setitem__(0, clock[0] + delay))
    pacing._reset_for_tests()
    try:
        with pacing.request_policy("example", {"example": {"careful": False}}):
            pacing.wait_before_request("example")
            pacing.wait_before_request("example")
            assert clock[0] == 101
            pacing.wait_before_request("another")
            pacing.wait_before_request("another")
            assert clock[0] == 104
        pacing.wait_before_request("example")
        pacing.wait_before_request("example")
        assert clock[0] == 107
    finally:
        pacing._reset_for_tests()
