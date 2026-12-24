"""Ограничение частоты публичных запросов к каждой площадке в процессе."""

from __future__ import annotations

import logging
import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import httpx

from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.common.persistent_pacing import (
    HTTP_PLATFORMS,
    SharedRateLimiter,
)

_logger = logging.getLogger(__name__)
_BASE_INTERVAL = 3.0  # «осторожный» темп — единственный
_DEFAULT_COOLDOWN = 900.0
_lock = threading.Lock()
_next_request: dict[str, float] = {}
_blocked_until: dict[str, float] = {}
_state_paths: ContextVar[dict[str, Path]] = ContextVar(
    "request_state_paths", default={}
)
_penalties: dict[str, int] = {}


@contextmanager
def request_policy(platform: str, preferences: dict):
    """Scope pacing and shared state to this platform's current run."""
    output = preferences.get("outputFileDirectory")
    paths = _state_paths.get()
    path = (
        Path(output) / ".http_rate_limits.json"
        if output and platform in HTTP_PLATFORMS
        else None
    )
    path_token = _state_paths.set(
        {**paths, **({platform: path} if path else {})}
    )
    try:
        yield
    finally:
        _state_paths.reset(path_token)


def wait_before_request(platform: str) -> None:
    """Reserve a slot across processes when a shared output directory is available."""
    path = _state_paths.get().get(platform)
    if path:
        limiter = SharedRateLimiter(path)
        base = _BASE_INTERVAL
        while True:
            with _lock:
                if _blocked_until.get(platform, 0) > time.monotonic():
                    raise PlatformBlockedError(
                        f"{platform}: HTTP cooldown, запросы остановлены"
                    )
            delay = limiter.reserve(platform, time.time(), base)
            if delay <= 0:
                return
            # Recheck shared cooldowns while waiting for a slot.
            time.sleep(min(delay, 1.0))
    while True:
        with _lock:
            now = time.monotonic()
            if _blocked_until.get(platform, 0) > now:
                raise PlatformBlockedError(
                    f"{platform}: HTTP cooldown, запросы остановлены"
                )
            delay = _next_request.get(platform, 0) - now
            if delay <= 0:
                base = _BASE_INTERVAL
                interval = min(60.0, base * 2 ** _penalties.get(platform, 0))
                _next_request[platform] = now + interval
                return
        time.sleep(delay)


def _persist_feedback(
    platform: str, path: Path, base: float, *, error: bool, cooldown: float = 0
) -> None:
    try:
        SharedRateLimiter(path).feedback(
            platform, time.time(), base, error=error, cooldown=cooldown
        )
    except (OSError, ValueError, TimeoutError):
        # A response may already confirm a submission. Preserve it and stop further requests.
        with _lock:
            _blocked_until[platform] = max(
                _blocked_until.get(platform, 0),
                time.monotonic() + _DEFAULT_COOLDOWN,
            )
        _logger.warning(
            "%s: cannot persist HTTP pacing state; requests stopped locally",
            platform,
        )


def retry_after_delay(retry_after: str | None = None) -> float:
    """Parse Retry-After in seconds or HTTP-date format."""
    delay = _DEFAULT_COOLDOWN
    if retry_after:
        try:
            delay = max(1.0, float(int(retry_after)))
        except (ValueError, OverflowError):
            try:
                until = parsedate_to_datetime(retry_after)
                if until.tzinfo is None:
                    until = until.replace(tzinfo=timezone.utc)
                delay = max(
                    1.0, (until - datetime.now(timezone.utc)).total_seconds()
                )
            except (ValueError, TypeError, OverflowError):
                pass
    return delay


def note_rate_limit(platform: str, retry_after: str | None = None) -> None:
    delay = retry_after_delay(retry_after)
    path = _state_paths.get().get(platform)
    if path:
        base = _BASE_INTERVAL
        _persist_feedback(platform, path, base, error=True, cooldown=delay)
        return
    with _lock:
        _blocked_until[platform] = max(
            _blocked_until.get(platform, 0), time.monotonic() + delay
        )


def note_request_error(platform: str) -> None:
    """Increase spacing after a transient transport or server failure."""
    if platform not in HTTP_PLATFORMS:
        return
    base = _BASE_INTERVAL
    path = _state_paths.get().get(platform)
    if path:
        _persist_feedback(platform, path, base, error=True)
        return
    with _lock:
        penalty = min(5, _penalties.get(platform, 0) + 1)
        _penalties[platform] = penalty
        _next_request[platform] = max(
            _next_request.get(platform, 0),
            time.monotonic() + min(60, base * 2**penalty),
        )


def note_request_result(
    platform: str, status_code: int, retry_after: str | None = None
) -> None:
    """Adapt HTTP pacing without changing the HH worker."""
    if platform not in HTTP_PLATFORMS:
        return
    if status_code in (403, 429):
        note_rate_limit(
            platform, retry_after or ("3600" if status_code == 403 else None)
        )
    elif status_code in (408, 425) or 500 <= status_code < 600:
        note_request_error(platform)
    elif 200 <= status_code < 300:
        base = _BASE_INTERVAL
        path = _state_paths.get().get(platform)
        if path:
            _persist_feedback(platform, path, base, error=False)
        else:
            with _lock:
                _penalties[platform] = max(0, _penalties.get(platform, 0) - 1)
                interval = min(60, base * 2 ** _penalties[platform])
                _next_request[platform] = min(
                    _next_request.get(platform, 0), time.monotonic() + interval
                )


def perform_reserved_request(platform: str, method, *args, **kwargs):
    """Observe a request whose slot was acquired with wait_before_request."""
    try:
        response = method(*args, **kwargs)
    except httpx.TransportError:
        note_request_error(platform)
        raise
    # LinkedIn handles access failures in its search adapter.
    if response.status_code == 429 or (
        platform == "linkedin" and response.status_code == 403
    ):
        return response
    note_request_result(
        platform,
        response.status_code,
        getattr(response, "headers", {}).get("Retry-After"),
    )
    if response.status_code == 403 and platform in HTTP_PLATFORMS:
        raise PlatformBlockedError(
            f"{platform}: HTTP 403, запросы остановлены"
        )
    return response


def _reset_for_tests() -> None:
    with _lock:
        _next_request.clear()
        _blocked_until.clear()
        _penalties.clear()
