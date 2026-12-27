"""Настройки и папки пользователя, общие для всех запросов."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Optional

from fastapi import HTTPException

from backend.ai.configure import apply_llm_provider_override
from backend.ai.provider import get_active_provider, set_fallback_keys
from backend.ai.usage import set_output_folder as set_llm_usage_output_folder
from backend.core.config_validator import (
    ConfigError,
    ConfigValidator,
    FileManager,
)
from backend.core.paths import app_home
from backend.jobs.applied_log import AppliedLog
from backend.platforms.telegram.client import TelegramLoginSession
from backend.scheduling.scheduler import Scheduler


class AppContext:
    """Собирает то же, что cli/app.py делает при старте (валидация
    data_folder, парсинг work_preferences.yaml/secrets.yaml) — один
    раз на процесс, переиспользуется всеми запросами и планировщиком.
    Позиции (positions) НЕ выводятся автоматически из resume.pdf
    здесь, в отличие от main() — это нужно только интерактивным
    Generate/Search-действиям, для дашборда не критично; если
    positions пуст, соответствующий источник просто ничего не найдёт,
    пока их не заполнят вручную в work_preferences.yaml."""

    def __init__(self, data_folder: Path):
        (
            self.secrets_file,
            self.config_file,
            self.plain_text_resume_file,
            self.output_folder,
        ) = FileManager.validate_data_folder(data_folder)
        self.config = ConfigValidator.validate_config(self.config_file)
        self.config["outputFileDirectory"] = self.output_folder
        self.config["dataFolder"] = data_folder
        self.config["secretsFile"] = self.secrets_file
        self.config["plainTextResumeFile"] = self.plain_text_resume_file
        set_llm_usage_output_folder(self.output_folder)
        apply_llm_provider_override(self.config)
        set_fallback_keys(
            ConfigValidator.load_yaml(self.secrets_file).get("llm_api_keys")
        )
        self.llm_api_key = self._resolve_llm_api_key()
        self.applied_log = AppliedLog(self.output_folder / "applied_log.json")
        self.scheduler: Optional[Scheduler] = None
        self.scheduler_thread: Optional[threading.Thread] = None
        self.daemon_started_at: Optional[str] = None
        self.agents: set[str] = set()  # запущены кнопкой: bot, form, mail
        # Агенты, которых включил сам запуск площадок (например, чат-бот hh):
        # остановка 24/7 выключает их, но не тронет запущенных вручную.
        self.agents_auto: set[str] = set()
        self.run_now_thread: Optional[threading.Thread] = None
        # Кто ещё работает: прежняя площадка дописывает отклик, пока новая идёт.
        self.run_now_threads: dict[str, threading.Thread] = {}
        self.run_now_sources: list[str] = []
        self.run_now_dry_run: bool = False
        self.run_now_current_source: Optional[str] = None
        self.run_now_stop_event: Optional[threading.Event] = None
        self.telegram_login_session: Optional[TelegramLoginSession] = None

    def reload_config(self) -> None:
        fresh = ConfigValidator.validate_config(self.config_file)
        self.config.update(fresh)
        apply_llm_provider_override(self.config)
        set_fallback_keys(
            ConfigValidator.load_yaml(self.secrets_file).get("llm_api_keys")
        )
        self.refresh_llm_key()

    def refresh_llm_key(self) -> None:
        """Планировщик и Telegram-парсер получили ключ при старте — новый
        отдаём и им, иначе они работали бы со старым до перезапуска."""
        from backend.platforms.telegram.gateway import active_watcher

        self.llm_api_key = self._resolve_llm_api_key()
        for user in (self.scheduler, active_watcher()):
            if user is not None:
                user.llm_api_key = self.llm_api_key

    def _resolve_llm_api_key(self) -> str:
        from backend.ai.provider import shared_primary_key

        if key := shared_primary_key():
            return key
        """Ключ для активного провайдера (llm_api_keys.<provider> в
        secrets.yaml, с падением назад на общий llm_api_key) —
        отдельная функция, не только validate_secrets(), потому что
        здесь (в отличие от CLI-старта) отсутствие ключа для только
        что выбранного в дашборде провайдера не должно ронять весь
        процесс — пользователь ещё не успел вписать ключ для него."""
        try:
            return ConfigValidator.validate_secrets(
                self.secrets_file, get_active_provider()
            )
        except ConfigError:
            return ""


_data_folder = app_home() / "data_folder"
_ctx: Optional[AppContext] = None


def set_data_folder(path: Path) -> None:
    """Только для тестов — переключает, откуда get_ctx() строит
    AppContext, и сбрасывает кэш."""
    global _data_folder, _ctx
    _data_folder = path
    _ctx = None


def get_ctx() -> AppContext:
    global _ctx
    if _ctx is None:
        try:
            _ctx = AppContext(_data_folder)
            from backend.core.backup import daily_backup

            daily_backup(_ctx.output_folder)  # и без запущенного бота
        except (FileNotFoundError, ConfigError) as e:
            raise HTTPException(
                428,
                f"data_folder ещё не настроен: {e}. Используйте "
                "POST /api/setup/init или настройте data_folder "
                "вручную (см. docs/GUIDE.md).",
            )
    return _ctx


def is_started() -> bool:
    """Нажаты ли «Отклики 24/7»: площадки ищут вакансии и откликаются."""
    thread = _ctx.scheduler_thread if _ctx is not None else None
    return thread is not None and thread.is_alive()


def agent_on(key: str) -> bool:
    """Запущен ли агент своей кнопкой: bot — чаты, mail — письма HR.
    Открытие приложения и «Отклики 24/7» их не запускают."""
    return _ctx is not None and key in _ctx.agents


def user_data_folder() -> Path:
    return _data_folder


def reset_ctx() -> None:
    global _ctx
    _ctx = None


def refresh_llm_key() -> None:
    """Ключ ИИ сменился: обновить его в уже собранном контексте."""
    if _ctx is not None:
        _ctx.refresh_llm_key()
