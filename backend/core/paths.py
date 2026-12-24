"""Где приложение держит свои файлы: data_folder и log."""

import os
import sys
from pathlib import Path


def app_home() -> Path:
    """Из исходников — текущая папка (запускают из корня проекта).

    Собранное `.app`/`.exe` Finder запускает из "/", куда писать нельзя:
    относительные пути там либо роняли старт, либо терялись между
    запусками. Поэтому сборка живёт в папке пользователя. Linux не
    собираем — там поведение как из исходников."""
    if getattr(sys, "frozen", False):
        if sys.platform == "darwin":
            return (
                Path.home() / "Library" / "Application Support" / "CrossJob-AI"
            )
        if sys.platform == "win32" and os.environ.get("APPDATA"):
            return Path(os.environ["APPDATA"]) / "CrossJob-AI"
    return Path()
