"""Что отсеяно, подозрительные вакансии и новости от работодателей."""

import json
import re
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

# типичные признаки развода; совпадение — только пометка, не отсев
_SUSPICIOUS = re.compile(
    r"вступительн\w* взнос|страхов\w* взнос|оплат\w* (обучени|оформлени)"
    r"|обучени\w* за (ваш|свой) сч[её]т|внести депозит"
    r"|whats ?app|ватсап|инвестиц\w* не требу"
    r"|доход без опыта|арбитраж\w* крипт",
    re.IGNORECASE,
)


def suspicious(text: str) -> str:
    """Найденный признак или пустая строка."""
    found = _SUSPICIOUS.search(text or "")
    return found.group(0) if found else ""


def add_skipped(config_dir: Path, card: dict[str, Any]) -> None:
    config_dir.mkdir(parents=True, exist_ok=True)
    row = {**card, "at": datetime.now().isoformat(timespec="seconds")}
    with (config_dir / "skipped.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def skipped(config_dir: Path, days: int) -> list[dict[str, Any]]:
    """Свежие первыми, одна вакансия — один раз."""
    path = config_dir / "skipped.jsonl"
    if not path.exists():
        return []
    since = (datetime.now() - timedelta(days=days)).isoformat()
    rows = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if row["at"] >= since:
            rows[(row["t"], row["c"])] = row
    return sorted(rows.values(), key=lambda r: r["at"], reverse=True)


def news(items: list[dict], seen: str) -> tuple[list[str], str]:
    """Сообщения работодателей новее отметки seen и новая отметка."""
    fresh = [
        i
        for i in items
        if not i["mine"] and i["state"] != "DISCARD" and i["time"] > seen
    ]
    newest = max([i["time"] for i in items], default=seen)
    texts = [
        f"{i['company']} · {i['title']}\n{i['last'][:200]}" for i in fresh
    ]
    # первый раз только запоминаем, чтобы не вывалить всю историю
    return (texts if seen else []), max(seen, newest)


def desktop_notify(title: str, text: str) -> None:
    if sys.platform != "darwin":
        return
    script = (
        "on run argv\n"
        "display notification (item 2 of argv) "
        "with title (item 1 of argv)\n"
        "end run"
    )
    # текст письма уходит аргументом, а не внутри скрипта
    subprocess.run(
        ["osascript", "-e", script, title, text], timeout=10, check=False
    )
