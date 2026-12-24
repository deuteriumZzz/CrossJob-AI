"""Persist changes to an HTTP cookie jar without overwriting newer sessions."""

import logging
from pathlib import Path

import httpx

from backend.core.file_lock import state_file_lock

logger = logging.getLogger(__name__)


def _key(cookie: dict) -> tuple:
    return cookie["domain"], cookie.get("path") or "/", cookie["name"]


def _snapshot(jar, allowed_hosts: tuple[str, ...]) -> dict:
    from backend.platforms.common.http_session import _allowed_domain

    cookies = [
        {
            "name": item.name,
            "value": item.value,
            "domain": item.domain,
            "path": item.path or "/",
            "secure": item.secure,
            "expiry": item.expires,
        }
        for item in jar
        if _allowed_domain(item.domain, allowed_hosts)
    ]
    return {_key(item): item for item in cookies}


class PersistentHttpClient(httpx.Client):
    def __init__(
        self, *, profile_dir: Path, allowed_hosts: tuple[str, ...], cookies
    ):
        super().__init__(cookies=cookies, timeout=30)
        self._profile_dir = profile_dir
        self._allowed_hosts = allowed_hosts
        self._initial = _snapshot(self.cookies.jar, allowed_hosts)

    def _save_changes(self) -> None:
        import json

        from backend.platforms.common.http_session import (
            _COOKIE_FILE,
            _write_session_cookies,
        )

        updated = _snapshot(self.cookies.jar, self._allowed_hosts)
        if updated == self._initial:
            return
        path = self._profile_dir / _COOKIE_FILE
        try:
            with state_file_lock(path):
                if not path.exists():
                    return
                items = json.loads(path.read_text(encoding="utf-8"))
                stored = {_key(item): item for item in items}
                for key in self._initial.keys() | updated.keys():
                    if self._initial.get(key) == updated.get(key):
                        continue
                    if stored.get(key) != self._initial.get(key):
                        continue
                    if key in updated:
                        stored[key] = updated[key]
                    else:
                        stored.pop(key, None)
                if stored:
                    _write_session_cookies(
                        list(stored.values()),
                        self._profile_dir,
                        self._allowed_hosts,
                    )
                else:
                    path.unlink(missing_ok=True)
        except (OSError, ValueError, TypeError, KeyError, TimeoutError):
            # Closing a client must never obscure a submission result.
            logger.warning("Could not persist updated HTTP cookies")

    def close(self) -> None:
        self._save_changes()
        super().close()

    def __exit__(self, exc_type, exc_value, traceback):
        self._save_changes()
        return super().__exit__(exc_type, exc_value, traceback)
