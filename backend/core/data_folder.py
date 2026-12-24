"""Где лежит проект и как создаётся папка с данными пользователя."""

import shutil
import sys
from pathlib import Path
from typing import Optional

from backend.core.config_editor import set_top_level_field
from backend.core.config_validator import FileManager
from backend.core.constants import SECRETS_YAML


def project_root() -> Path:
    """Корень проекта. В PyInstaller-сборке данные распакованы в
    sys._MEIPASS, а __file__ на них не указывает."""
    meipass = getattr(sys, "_MEIPASS", None)
    return Path(meipass) if meipass else Path(__file__).resolve().parents[2]


def bootstrap_data_folder(
    data_folder: Path, api_key: Optional[str] = None
) -> dict:
    """Чистая (без inquirer/print) логика создания data_folder из
    шаблона + запись llm_api_key — общая для CLI-визарда
    (run_setup_wizard) и веб-визарда (POST /api/setup/init в
    backend/api/app.py), чтобы не дублировать копирование шаблона в
    двух местах. Возвращает, что реально было сделано.

    Путь к шаблону — через project_root(), а не текущую рабочую
    директорию: у веб-дашборда/десктоп-приложения (в т.ч. собранного
    PyInstaller-exe) CWD может быть чем угодно, в отличие от CLI,
    который всегда запускают из корня."""
    example = project_root() / "data_folder_example"
    created_folder = not data_folder.exists()
    if created_folder:
        shutil.copytree(example, data_folder)
    else:
        for name in FileManager.REQUIRED_FILES:
            target = data_folder / name
            if not target.exists():
                shutil.copy(example / name, target)

    api_key_written = False
    if api_key:
        set_top_level_field(data_folder / SECRETS_YAML, "llm_api_key", api_key)
        api_key_written = True

    return {
        "created_folder": created_folder,
        "api_key_written": api_key_written,
    }
