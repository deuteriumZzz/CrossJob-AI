"""Какое соединение с Telegram сейчас открыто. Сессия Telethon одна на
процесс, поэтому разовые запросы идут через постоянный шлюз, если он жив."""

from __future__ import annotations

from typing import Any, Callable

# Поток TelegramWatcher (backend.outreach.telegram_watcher) на время работы.
_active: Any = None

# Что шлюзу можно отправлять HR: queue — сообщения из очереди, auto —
# автописьмо по новой вакансии. Собирает он всегда. Приложение ставит сюда
# свои кнопки запуска, у бота без окна (--daemon) можно всё.
_send_gate: Callable[[str], bool] = lambda kind: True


def set_send_gate(gate: Callable[[str], bool]) -> None:
    global _send_gate
    _send_gate = gate


def may_send(kind: str) -> bool:
    return _send_gate(kind)


def set_active_watcher(watcher: Any) -> None:
    global _active
    _active = watcher


def clear_active_watcher(watcher: Any) -> None:
    """Снять шлюз, если его ещё не сменил новый."""
    global _active
    if _active is watcher:
        _active = None


def active_watcher() -> Any:
    return _active if _active is not None and _active.connected else None


def gateway_state() -> dict:
    """Состояние постоянного шлюза для дашборда: жив ли поток, есть ли
    соединение, когда пришёл последний пост канала (unix-время)."""
    w = _active
    return {
        "alive": w is not None,
        "connected": bool(w is not None and w.connected),
        "last_post_at": getattr(w, "last_post_at", None) if w else None,
    }
