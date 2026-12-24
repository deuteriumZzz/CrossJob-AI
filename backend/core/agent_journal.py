"""Журнал агента: что он делает, почему и с какой уверенностью — одна
лента для интерфейса (Кейс показывает её везде одинаково)."""

import json
import threading
import time
from pathlib import Path
from typing import Optional

KEEP = 300
_LOCK = threading.Lock()


def _path(output_folder) -> Path:
    return Path(output_folder) / "agent_journal.jsonl"


def note(
    output_folder,
    kind: str,
    text: str,
    why: str = "",
    conf: Optional[int] = None,
    link: str = "",
    chat: str = "",
) -> dict:
    """kind: form | draft | …; text — что сделал, why — почему так решил."""
    event = {
        "id": time.time_ns() // 1000,
        "at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "kind": kind,
        "text": text,
        "why": why,
        "conf": conf,
        "link": link,
        "chat": chat,
    }
    path = _path(output_folder)
    with _LOCK:
        lines = (
            path.read_text(encoding="utf-8").splitlines()
            if path.exists()
            else []
        )
        lines = lines[-(KEEP - 1) :] + [json.dumps(event, ensure_ascii=False)]
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return event


def recent(output_folder, since: int = 0, limit: int = 50) -> list[dict]:
    path = _path(output_folder)
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get("id", 0) > since:
            out.append(e)
    return out[-limit:]
