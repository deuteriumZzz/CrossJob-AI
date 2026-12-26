"""Тема окна между запусками.

Окно приватное и каждый раз на новом порту, поэтому память страницы
(localStorage) закрытие приложения не переживает."""

from __future__ import annotations

from pathlib import Path

from backend.core.file_lock import atomic_write_text

THEMES = ("dark", "light", "sys")
THEME_FILE = "theme.txt"


def saved_theme(data_folder: Path) -> str:
    try:
        theme = (data_folder / THEME_FILE).read_text(encoding="utf-8").strip()
    except (OSError, ValueError):
        return "dark"
    return theme if theme in THEMES else "dark"


def save_theme(data_folder: Path, theme: str) -> None:
    atomic_write_text(data_folder / THEME_FILE, theme)
