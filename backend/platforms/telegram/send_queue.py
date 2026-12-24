"""Очередь отложенных сообщений в Telegram."""

from __future__ import annotations

import hashlib
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional

from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.file_lock import state_file_lock
from backend.core.logging import logger
from backend.platforms.common.apply_pacing import in_hours
from backend.platforms.telegram.client import message_receipt
from backend.platforms.telegram.watch_posts import (
    get_watch_post,
    update_watch_post,
)

# --- Автоотправка (telegram.auto_message): очередь вместо time.sleep() --
# Пауза перед холодным сообщением — минуты (см. apply_pacing.py), а шлюз
# и тикер окна не должны блокироваться. Поэтому пишем "отправить не
# раньше X" и разгребаем очередь в фоновом потоке парсера
# (_periodic_forever) или при проверке ответов/тикере окна.
PENDING_SENDS_FILE = ".pending_telegram_sends.json"


def queue_telegram_send(
    output_folder: Path,
    contact: str,
    text: str,
    job_link: str,
    delay_min_seconds: float,
    delay_max_seconds: float,
    resume_path: str = "",
    post: Optional[dict] = None,
    send_at: Optional[datetime] = None,
    draft: Optional[dict] = None,
) -> str:
    """В очередь отправки. send_at — точное время («Утром, в 10:00» в
    «Общении»), иначе — через случайную паузу. draft — черновик, из
    которого пришёл текст: при отмене он возвращается в «Общение»."""
    import json
    import random
    from datetime import datetime, timedelta

    path = output_folder / PENDING_SENDS_FILE
    send_after = send_at or datetime.now().astimezone() + timedelta(
        seconds=random.uniform(delay_min_seconds, delay_max_seconds)
    )
    seed = f"{contact}:{job_link}" + (
        f":{send_after.isoformat()}" if send_at else ""
    )
    entry_id = hashlib.sha1(seed.encode("utf-8")).hexdigest()[:10]
    entry: dict[str, Any] = {
        "contact": contact,
        "text": text,
        "job_link": job_link,
        "send_after": send_after.isoformat(),
        "resume_path": resume_path,
        "post": post or {},
    }
    if send_at:
        entry["scheduled"] = True
    if draft:
        entry["draft"] = draft
    with state_file_lock(path):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        data[entry_id] = entry
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return entry_id


def pending_telegram_sends(output_folder: Path) -> dict:
    import json

    try:
        data = json.loads(
            (output_folder / PENDING_SENDS_FILE).read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def cancel_telegram_send(output_folder: Path, entry_id: str) -> Optional[dict]:
    """Отменить отложенное сообщение до отправки; возвращает его."""
    import json

    path = output_folder / PENDING_SENDS_FILE
    with state_file_lock(path):
        data = pending_telegram_sends(output_folder)
        entry = data.pop(entry_id, None)
        if entry is not None:
            path.write_text(
                json.dumps(data, ensure_ascii=False), encoding="utf-8"
            )
    return entry


def pending_telegram_sends_count(output_folder: Path) -> int:
    import json

    try:
        data = json.loads(
            (output_folder / PENDING_SENDS_FILE).read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        return 0
    return len(data)


def flush_pending_telegram_sends(
    send_fn: Callable[[str, str], Any],
    output_folder: Path,
    active_hours: tuple[int, int] | None,
    send_file_fn: Optional[Callable[[str, Any], Any]] = None,
    on_sent: Optional[Callable[[dict], None]] = None,
) -> None:
    """Отправляет то, чему пришло время (автоотправка — в рабочих часах); остальное
    остаётся в очереди до следующего тика. send_fn(contact, text) уже
    должен быть синхронным и привязанным к живому подключению — сюда
    приходят из потока _periodic_forever, а сессия Telethon живёт на
    asyncio-луп шлюза (see TelegramWatcher.call — мост поток → луп).
    send_file_fn(contact, path) — резюме отдельным файлом сразу после
    текста, если оно было привязано при постановке в очередь (см.
    queue_telegram_send: ссылку в тексте больше не даём, только файл)."""
    import json
    from datetime import datetime

    path = output_folder / PENDING_SENDS_FILE
    now = datetime.now().astimezone()
    # Часы активности — для автоотправки. Сообщение, которому человек сам
    # назначил время, уходит в это время.
    awake = active_hours is None or in_hours(now.hour, *active_hours)
    # Забираем подошедшие под замком и сразу убираем из файла, отправляем
    # уже без него: две очереди (шлюз и проверка ответов/окно) не
    # отправят одно сообщение дважды.
    with state_file_lock(path):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not data:
            return
        due_entries = {}
        remaining = {}
        for entry_id, entry in data.items():
            try:
                due = datetime.fromisoformat(entry["send_after"])
            except (KeyError, ValueError):
                continue
            if now < due or not (awake or entry.get("scheduled")):
                remaining[entry_id] = entry
            else:
                due_entries[entry_id] = entry
        if not due_entries:
            return
        path.write_text(
            json.dumps(remaining, ensure_ascii=False), encoding="utf-8"
        )
    conversations = TelegramConversations(
        output_folder / "telegram_conversations.json"
    )
    for entry_id, entry in due_entries.items():
        post_id = hashlib.sha1(entry["job_link"].encode("utf-8")).hexdigest()[
            :10
        ]
        if not entry.get("scheduled") and conversations.already_contacted(
            entry["contact"]
        ):
            post = get_watch_post(output_folder, post_id) or {}
            if post.get("status") != "sent":
                update_watch_post(
                    output_folder,
                    post_id,
                    status="skipped_contacted",
                    send_id="",
                )
            continue
        try:
            sent_message = send_fn(entry["contact"], entry["text"])
            message_id, sent_at = message_receipt(sent_message)
            conversations.record_outbound(
                entry["contact"],
                entry["text"],
                job_link=entry["job_link"],
                message_id=message_id,
                sent_at=sent_at,
            )
            update_watch_post(
                output_folder,
                post_id,
                status="sent",
                contact=entry["contact"],
                sent_at=sent_at.isoformat(),
                remote_message_id=message_id,
                send_id="",
            )
            if on_sent is not None:
                try:
                    on_sent(entry)
                except Exception as exc:
                    logger.warning(
                        f"Сообщение Telegram отправлено, но уведомление "
                        f"не ушло: {exc}"
                    )
            logger.info(f"Автоотправка Telegram: @{entry['contact']}")
            resume_path = entry.get("resume_path")
            if resume_path and send_file_fn is not None:
                try:
                    send_file_fn(entry["contact"], resume_path)
                except Exception as e:
                    logger.warning(
                        f"Текст ушёл, но резюме не отправилось "
                        f"@{entry['contact']}: {e}"
                    )
        except Exception as e:
            update_watch_post(
                output_folder, post_id, status="send_unknown", send_id=""
            )
            logger.warning(
                f"Не удалось отправить отложенное сообщение "
                f"@{entry['contact']}: {e}"
            )


def cancel_pending_telegram_send(
    output_folder: Path, contact: str, job_link: str
) -> bool:
    """Убрать из очереди отложенное сообщение (кнопка «Отменить» у
    «Утром»). Ключ тот же, что в queue_telegram_send."""
    import json

    path = output_folder / PENDING_SENDS_FILE
    entry_id = hashlib.sha1(
        f"{contact}:{job_link}".encode("utf-8")
    ).hexdigest()[:10]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if data.pop(entry_id, None) is None:
        return False
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return True
