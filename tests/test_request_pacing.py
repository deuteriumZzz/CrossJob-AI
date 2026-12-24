import pytest

from backend.platforms.common import request_pacing as pacing
from backend.platforms.common.block_detection import PlatformBlockedError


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


def test_pacing_is_per_platform(monkeypatch):
    """Темп один для всех («осторожный», 3 с), но очередь у каждой площадки своя."""
    clock = [100.0]
    monkeypatch.setattr(pacing.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(
        pacing.time,
        "sleep",
        lambda delay: clock.__setitem__(0, clock[0] + delay),
    )
    pacing._reset_for_tests()
    try:
        pacing.wait_before_request("example")
        pacing.wait_before_request("example")
        assert clock[0] == 103
        pacing.wait_before_request("another")
        pacing.wait_before_request("another")
        assert clock[0] == 106
    finally:
        pacing._reset_for_tests()
