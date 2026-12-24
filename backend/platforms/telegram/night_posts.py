"""Посты, пришедшие ночью, до утра."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Optional

from backend.core.file_lock import state_file_lock
from backend.platforms.common.apply_pacing import in_hours

# --- Посты в «Общении», ночные вакансии -------------------------------------

NIGHT_POSTS_FILE = ".night_posts.json"
# Без своих рабочих часов (Настройки → Telegram-парсер) ночь — 23:00–8:00.
DEFAULT_NIGHT = (23, 8)


def night_hold(tg_prefs: dict, now: Optional[datetime] = None) -> bool:
    """«Ночные вакансии — утром» включено и сейчас ночь: вне рабочих часов
    Telegram-парсера, а без них — с 23:00 до 8:00."""
    from datetime import datetime

    if not tg_prefs.get("night_to_morning"):
        return False
    hour = (now or datetime.now().astimezone()).hour
    start, end = tg_prefs.get("active_hours_start"), tg_prefs.get(
        "active_hours_end"
    )
    if start is not None and end is not None:
        return not in_hours(hour, int(start), int(end))
    return hour >= DEFAULT_NIGHT[0] or hour < DEFAULT_NIGHT[1]


def load_json_file(path: Path, default):
    import json

    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default
    return data if isinstance(data, type(default)) else default


def queue_night_post(
    output_folder: Path, post_id: str, matched: list[str]
) -> None:
    import json

    path = output_folder / NIGHT_POSTS_FILE
    with state_file_lock(path):
        items = load_json_file(path, [])
        if all(i.get("post_id") != post_id for i in items):
            items.append({"post_id": post_id, "matched": matched})
        path.write_text(json.dumps(items[-200:]), encoding="utf-8")


def take_night_posts(output_folder: Path) -> list[dict]:
    path = output_folder / NIGHT_POSTS_FILE
    if not path.exists():
        return []
    with state_file_lock(path):
        items = load_json_file(path, [])
        path.write_text("[]", encoding="utf-8")
    return items


def night_posts_count(output_folder: Path) -> int:
    return len(load_json_file(output_folder / NIGHT_POSTS_FILE, []))
