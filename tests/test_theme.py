"""Выбранная тема переживает перезапуск приложения."""

from types import SimpleNamespace

from fastapi.testclient import TestClient

from backend.api.app import app
from backend.api.context import get_ctx
from backend.core.theme import THEME_FILE, saved_theme


def test_theme_survives_restart(tmp_path):
    ctx = SimpleNamespace(output_folder=tmp_path / "output")
    app.dependency_overrides[get_ctx] = lambda: ctx
    try:
        client = TestClient(app)
        assert saved_theme(tmp_path) == "dark"
        reply = client.post("/api/settings/theme", json={"theme": "light"})
        assert reply.status_code == 200
        assert saved_theme(tmp_path) == "light"
        bad = client.post("/api/settings/theme", json={"theme": "&x=1"})
        assert bad.status_code == 422
        assert saved_theme(tmp_path) == "light"
    finally:
        app.dependency_overrides.pop(get_ctx)


def test_broken_file_means_dark(tmp_path):
    (tmp_path / THEME_FILE).write_text("light&x=1", encoding="utf-8")
    assert saved_theme(tmp_path) == "dark"
