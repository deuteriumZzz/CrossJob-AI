"""До какого поста прочитан каждый канал."""

from __future__ import annotations

import threading
from pathlib import Path

from backend.platforms.telegram.night_posts import load_json_file

_BACKFILLED_CHANNELS_LOCK = threading.Lock()
BACKFILLED_CHANNELS_FILE = ".telegram_backfilled_channels.json"
LAST_POST_IDS_FILE = ".telegram_last_post_ids.json"


def load_last_post_ids(output_folder: Path) -> dict[str, int]:
    return load_json_file(output_folder / LAST_POST_IDS_FILE, {})


def remember_last_post_id(
    output_folder: Path, channel: str, message_id: int
) -> None:
    import json

    with _BACKFILLED_CHANNELS_LOCK:
        ids = load_last_post_ids(output_folder)
        if message_id <= ids.get(channel, 0):
            return
        ids[channel] = message_id
        (output_folder / LAST_POST_IDS_FILE).write_text(
            json.dumps(ids, ensure_ascii=False), encoding="utf-8"
        )


def load_backfilled_channels(output_folder: Path) -> set[str]:
    import json

    try:
        return set(
            json.loads(
                (output_folder / BACKFILLED_CHANNELS_FILE).read_text(
                    encoding="utf-8"
                )
            )
        )
    except (OSError, ValueError):
        return set()


def _save_backfilled_channels(output_folder: Path, channels: set[str]) -> None:
    import json

    (output_folder / BACKFILLED_CHANNELS_FILE).write_text(
        json.dumps(sorted(channels), ensure_ascii=False), encoding="utf-8"
    )


def mark_channel_backfilled(output_folder: Path, channel: str) -> None:
    """Atomically add a channel only after its history scan has completed."""
    with _BACKFILLED_CHANNELS_LOCK:
        _save_backfilled_channels(
            output_folder,
            load_backfilled_channels(output_folder) | {channel},
        )
