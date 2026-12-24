"""Process-shared request pacing for HTTP job boards."""

import json
import math
from pathlib import Path
from typing import Callable

from backend.core.file_lock import atomic_write_text, state_file_lock
from backend.platforms.common.block_detection import PlatformBlockedError

HTTP_PLATFORMS = frozenset({"geekjob", "getmatch", "habr_career", "linkedin"})
MAX_INTERVAL = 60.0
MAX_PENALTY = 5


class SharedRateLimiter:
    def __init__(self, path: Path):
        self.path = path

    def _update(self, platform: str, action: Callable[[dict], object]):
        if platform not in HTTP_PLATFORMS:
            raise ValueError("Unsupported HTTP platform")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with state_file_lock(self.path):
            data = (
                json.loads(self.path.read_text(encoding="utf-8"))
                if self.path.exists()
                else {}
            )
            if not isinstance(data, dict):
                raise ValueError("Invalid HTTP rate limit state")
            state = data.setdefault(
                platform, {"next_at": 0, "blocked_until": 0, "penalty": 0}
            )
            if not isinstance(state, dict) or any(
                type(state.get(key)) not in (int, float)
                or not math.isfinite(state[key])
                for key in ("next_at", "blocked_until", "penalty")
            ):
                raise ValueError("Invalid HTTP rate limit state")
            result = action(state)
            atomic_write_text(self.path, json.dumps(data, sort_keys=True))
            return result

    @staticmethod
    def interval(base: float, state: dict) -> float:
        return min(
            MAX_INTERVAL,
            base * 2 ** min(MAX_PENALTY, max(0, int(state["penalty"]))),
        )

    def reserve(self, platform: str, now: float, base: float) -> float:
        def reserve_slot(state):
            if state["blocked_until"] > now:
                raise PlatformBlockedError(
                    f"{platform}: HTTP cooldown until {state['blocked_until']:.0f}"
                )
            delay = state["next_at"] - now
            if delay > 0:
                return delay
            state["next_at"] = now + self.interval(base, state)
            return 0.0

        return self._update(platform, reserve_slot)

    def feedback(
        self,
        platform: str,
        now: float,
        base: float,
        *,
        error: bool,
        cooldown: float = 0,
    ):
        def update(state):
            if error:
                state["penalty"] = min(MAX_PENALTY, int(state["penalty"]) + 1)
                state["next_at"] = max(
                    state["next_at"], now + self.interval(base, state)
                )
                state["blocked_until"] = max(
                    state["blocked_until"], now + cooldown
                )
            else:
                state["penalty"] = max(0, int(state["penalty"]) - 1)
                state["next_at"] = min(
                    state["next_at"], now + self.interval(base, state)
                )

        self._update(platform, update)
