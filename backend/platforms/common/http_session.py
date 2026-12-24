"""Persist a signed-in browser's cookies for a site's HTTP client."""

from __future__ import annotations

import json
import os
import tempfile
import time
from http.cookiejar import Cookie, CookieJar
from pathlib import Path

import httpx

_COOKIE_FILE = ".crossjob_http_cookies.json"


class SubmissionUncertain(RuntimeError):
    """A submission may have reached the site. Check its history before retrying."""


class HttpSessionRequired(RuntimeError):
    """An HTTP application needs an authenticated session or supported flow."""


class SessionExpired(RuntimeError):
    """The site confirmed that the session is logged out before submission."""


PLATFORM_HOSTS = {
    "geekjob": ("geekjob.ru",),
    "getmatch": ("getmatch.ru",),
    "habr_career": ("career.habr.com", "habr.com"),
}


def platform_session_dir(output: Path, platform: str) -> Path:
    if platform not in PLATFORM_HOSTS:
        raise ValueError("Unknown platform")
    legacy = output / f".chrome_profile_{platform}"
    current = output / ".http_sessions" / platform
    if (
        not (current / _COOKIE_FILE).exists()
        and (legacy / _COOKIE_FILE).exists()
    ):
        return legacy
    return current


def has_saved_session(
    profile_dir: Path, allowed_hosts: tuple[str, ...]
) -> bool:
    """Check for a locally usable cookie jar. The site still validates the session."""
    client = load_session(profile_dir, allowed_hosts)
    if client is None:
        return False
    client.close()
    return True


def _allowed_domain(domain: str, allowed_hosts: tuple[str, ...]) -> bool:
    domain = domain.lstrip(".").lower()
    return bool(domain) and any(
        domain == host.lower() or domain.endswith("." + host.lower())
        for host in allowed_hosts
    )


def save_browser_session(
    driver, profile_dir: Path, allowed_hosts: tuple[str, ...]
) -> None:
    """Save only cookies belonging to the configured site after login."""
    save_session_cookies(driver.get_cookies(), profile_dir, allowed_hosts)


def save_session_cookies(
    items: list[dict], profile_dir: Path, allowed_hosts: tuple[str, ...]
) -> None:
    from backend.core.file_lock import state_file_lock

    profile_dir.mkdir(parents=True, exist_ok=True)
    with state_file_lock(profile_dir / _COOKIE_FILE):
        _write_session_cookies(items, profile_dir, allowed_hosts)


def save_client_session(
    client: httpx.Client, profile_dir: Path, allowed_hosts: tuple[str, ...]
) -> int:
    """Persist cookies from a successful httpx login for later HTTP calls."""
    items = [
        {
            "name": cookie.name,
            "value": cookie.value,
            "domain": cookie.domain,
            "path": cookie.path or "/",
            "secure": bool(cookie.secure),
            "expiry": cookie.expires,
        }
        for cookie in client.cookies.jar
        if getattr(cookie, "name", None)
        and isinstance(getattr(cookie, "value", None), str)
    ]
    if not items:
        raise ValueError("No cookies found for this site")
    save_session_cookies(items, profile_dir, allowed_hosts)
    return len(items)


def _write_session_cookies(
    items: list[dict], profile_dir: Path, allowed_hosts: tuple[str, ...]
) -> None:
    """Store a private cookie jar atomically."""
    cookies = [
        {
            "name": item["name"],
            "value": item["value"],
            "domain": item["domain"],
            "path": item.get("path") or "/",
            "secure": bool(item.get("secure")),
            "expiry": item.get("expiry"),
        }
        for item in items
        if item.get("name")
        and isinstance(item.get("value"), str)
        and _allowed_domain(item.get("domain") or "", allowed_hosts)
    ]
    if not cookies:
        raise ValueError("No cookies found for this site")
    profile_dir.mkdir(parents=True, exist_ok=True)
    fd, filename = tempfile.mkstemp(
        dir=profile_dir, prefix=".crossjob-cookie-"
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(cookies, file)
        os.replace(filename, profile_dir / _COOKIE_FILE)
    finally:
        Path(filename).unlink(missing_ok=True)


def load_session(
    profile_dir: Path, allowed_hosts: tuple[str, ...]
) -> httpx.Client | None:
    """Load a private cookie jar, returning None when it is absent or unusable."""
    try:
        items = json.loads(
            (profile_dir / _COOKIE_FILE).read_text(encoding="utf-8")
        )
        if not isinstance(items, list):
            return None
        jar = CookieJar()
        for item in items:
            if not isinstance(item, dict):
                continue
            domain = item.get("domain")
            name, value = item.get("name"), item.get("value")
            expiry = item.get("expiry")
            if not (
                isinstance(domain, str)
                and _allowed_domain(domain, allowed_hosts)
                and isinstance(name, str)
                and name
                and isinstance(value, str)
            ):
                continue
            if expiry is not None and (
                not isinstance(expiry, (int, float)) or expiry <= time.time()
            ):
                continue
            path = item.get("path") or "/"
            if not isinstance(path, str) or not path.startswith("/"):
                continue
            jar.set_cookie(
                Cookie(
                    version=0,
                    name=name,
                    value=value,
                    port=None,
                    port_specified=False,
                    domain=domain,
                    domain_specified=domain.startswith("."),
                    domain_initial_dot=domain.startswith("."),
                    path=path,
                    path_specified=True,
                    secure=bool(item.get("secure")),
                    expires=int(expiry) if expiry is not None else None,
                    discard=expiry is None,
                    comment=None,
                    comment_url=None,
                    rest={},
                    rfc2109=False,
                )
            )
        from backend.platforms.common.http_cookie_store import (
            PersistentHttpClient,
        )

        return (
            PersistentHttpClient(
                profile_dir=profile_dir,
                allowed_hosts=allowed_hosts,
                cookies=jar,
            )
            if len(jar)
            else None
        )
    except (OSError, ValueError, TypeError):
        return None
