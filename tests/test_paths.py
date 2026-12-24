"""Регрессия: сборка из Finder стартует в "/", и относительная папка log
роняла её до открытия окна."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from backend.core.paths import app_home


def test_frozen_app_does_not_depend_on_cwd(monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "platform", "darwin")
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    assert app_home() == (
        tmp_path / "Library" / "Application Support" / "CrossJob-AI"
    )


def test_source_run_uses_current_folder():
    assert app_home() / "data_folder" == Path("data_folder")


@pytest.mark.skipif(sys.platform != "darwin", reason="запуск из Finder")
def test_server_imports_from_read_only_cwd(tmp_path):
    """Весь сервер, а не только app_home: модули создают логи при импорте."""
    cwd = tmp_path / "readonly"
    cwd.mkdir()
    cwd.chmod(0o555)
    root = Path(__file__).resolve().parents[1]
    done = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys; sys.frozen = True; import backend.api.app",
        ],
        cwd=cwd,
        env={**os.environ, "HOME": str(tmp_path), "PYTHONPATH": str(root)},
        capture_output=True,
        text=True,
    )
    assert done.returncode == 0, done.stderr[-2000:]
    assert not list(cwd.iterdir())
