"""Черновики писем и сообщений HR, которые ждут решения пользователя."""

from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path

from backend.core.file_lock import atomic_write_text, state_file_lock

HR_DRAFTS_FILE = ".hr_reply_drafts.json"


class DraftStore:
    """Черновики сообщений HR, ждущие подтверждения: код из 4 символов →
    {contact, text, kind ("reply"|"follow_up"), job_link, created_at}.
    Подтверждают в дашборде («Входящие»)."""

    def __init__(self, path: Path):
        self.path = path

    def _load(self) -> dict:
        if not self.path.exists():
            return {}
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return {}

    def _save(self, data: dict) -> None:
        # Атомарно: _load() без блокировки посреди write_text видел пустой
        # файл → {} → _drop_lost_drafts помечал все письма «письмо удалено».
        atomic_write_text(
            self.path, json.dumps(data, ensure_ascii=False, indent=2)
        )

    def add(
        self, contact: str, text: str, kind: str, job_link: str, **extra
    ) -> str:
        """extra — для писем: channel="email", subject, in_reply_to."""
        with state_file_lock(self.path):
            data = self._load()
            # Ответ в диалоге заменяет прежний ответ, но первые письма
            # по разным вакансиям одному HR должны жить отдельно.
            post_id = extra.get("post_id")
            data = {
                k: v
                for k, v in data.items()
                if not (
                    v["contact"] == contact
                    and (v.get("post_id") or None) == post_id
                )
            }
            code = secrets.token_hex(2)
            while code in data:
                code = secrets.token_hex(2)
            data[code] = {
                "contact": contact,
                "text": text,
                "kind": kind,
                "job_link": job_link,
                "created_at": datetime.now().astimezone().isoformat(),
                **extra,
            }
            self._save(data)
        return code

    def all(self) -> dict:
        return self._load()

    def get(self, code: str) -> dict | None:
        return self._load().get(code.lower())

    def update_text(self, code: str, text: str) -> bool:
        with state_file_lock(self.path):
            data = self._load()
            if code not in data:
                return False
            data[code]["text"] = text
            self._save(data)
        return True

    def remove(self, code: str) -> None:
        with state_file_lock(self.path):
            data = self._load()
            data.pop(code.lower(), None)
            self._save(data)
