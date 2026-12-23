from types import SimpleNamespace

import yaml
from fastapi.testclient import TestClient

from src.webui import api

PDF = b"%PDF-1.4 test"


def _client(tmp_path, monkeypatch):
    path = tmp_path / "work_preferences.yaml"
    path.write_text("remote: true\n", encoding="utf-8")
    ctx = SimpleNamespace(config_file=path)

    def reload_config():
        ctx.config = {**(yaml.safe_load(path.read_text()) or {}), "dataFolder": tmp_path}

    reload_config()
    ctx.reload_config = reload_config
    monkeypatch.setitem(api.app.dependency_overrides, api.get_ctx, lambda: ctx)
    api._resume_undo.clear()
    return TestClient(api.app), ctx


def _upload(client, kind, name="cv.pdf", body=PDF):
    return client.post(f"/api/resume/upload?kind={kind}", files={"file": (name, body, "application/pdf")})


def test_replace_and_undo_bring_back_the_old_file(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    (tmp_path / "resume.pdf").write_bytes(b"%PDF-old")
    assert _upload(client, "primary").json()["slot"]["exists"]
    assert (tmp_path / "resume.pdf").read_bytes() == PDF
    assert client.post("/api/resume/undo?kind=primary").status_code == 200
    assert (tmp_path / "resume.pdf").read_bytes() == b"%PDF-old"
    assert not (tmp_path / "resume.pdf.prev").exists()
    assert client.post("/api/resume/undo?kind=primary").status_code == 409


def test_telegram_slot_keeps_file_name_and_sets_route(tmp_path, monkeypatch):
    client, ctx = _client(tmp_path, monkeypatch)
    slot = _upload(client, "telegram_ru", "CV Иван (RU).pdf").json()["slot"]
    assert slot["name"] == "CV Иван (RU).pdf" and slot["default"] is False
    assert ctx.config["resume_routing"]["telegram_ru"] == "telegram/CV Иван (RU).pdf"
    deleted = client.delete("/api/resume/telegram_ru").json()["slot"]
    assert deleted["exists"] is False
    assert client.post("/api/resume/undo?kind=telegram_ru").json()["slot"]["name"] == "CV Иван (RU).pdf"


def test_rejects_non_pdf_and_keeps_primary(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    assert _upload(client, "linkedin", body=b"hello").status_code == 400
    assert client.delete("/api/resume/primary").status_code == 400
    assert client.delete("/api/resume/nope").status_code == 400
