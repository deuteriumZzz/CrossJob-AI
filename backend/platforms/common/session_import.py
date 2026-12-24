"""Import a user-supplied cookie export for HTTP-only platform sessions."""

import json
import math
import time
from pathlib import Path

from backend.platforms.common.http_session import (
    PLATFORM_HOSTS,
    _allowed_domain,
    platform_session_dir,
    save_session_cookies,
)


def import_session(platform: str, source: Path, output: Path) -> int:
    """Store only live cookies belonging to the selected platform."""
    if platform not in PLATFORM_HOSTS:
        raise ValueError("Неизвестная площадка")
    if source.stat().st_size > 2_000_000:
        raise ValueError("Файл cookies слишком большой")
    payload = json.loads(source.read_text(encoding="utf-8"))
    items = payload.get("cookies") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise ValueError("Ожидается JSON со списком cookies")
    hosts = PLATFORM_HOSTS[platform]
    cookies = []
    for item in items:
        if not isinstance(item, dict):
            continue
        name, value, domain = (
            item.get("name"),
            item.get("value"),
            item.get("domain"),
        )
        path = item.get("path") or "/"
        expiry = item.get("expiry", item.get("expirationDate"))
        if not (
            isinstance(name, str)
            and name
            and isinstance(value, str)
            and isinstance(domain, str)
            and _allowed_domain(domain, hosts)
            and isinstance(path, str)
            and path.startswith("/")
        ):
            continue
        if expiry is not None and (
            type(expiry) not in (int, float)
            or not math.isfinite(expiry)
            or expiry <= time.time()
        ):
            continue
        cookies.append(
            {
                "name": name,
                "value": value,
                "domain": domain,
                "path": path,
                "secure": bool(item.get("secure")),
                "expiry": expiry,
            }
        )
    if not cookies:
        raise ValueError("Нет действующих cookies выбранной площадки")
    save_session_cookies(
        cookies, platform_session_dir(output, platform), hosts
    )
    return len(cookies)
