from types import SimpleNamespace

import yaml
from fastapi.testclient import TestClient

from backend.api import app as server
from backend.api import context
from backend.api.services import resumes as resumes_service
from backend.resume.routing import resolve_resume

PDF = b"%PDF-1.4 test"


def _client(tmp_path, monkeypatch):
    path = tmp_path / "work_preferences.yaml"
    path.write_text("remote: true\n", encoding="utf-8")
    ctx = SimpleNamespace(config_file=path)

    def reload_config():
        ctx.config = {
            **(yaml.safe_load(path.read_text()) or {}),
            "dataFolder": tmp_path,
        }

    reload_config()
    ctx.reload_config = reload_config
    monkeypatch.setitem(
        server.app.dependency_overrides, context.get_ctx, lambda: ctx
    )
    resumes_service.resume_undo.clear()
    return TestClient(server.app), ctx


def _upload(client, kind, name="cv.pdf", body=PDF):
    return client.post(
        f"/api/resume/upload?kind={kind}",
        files={"file": (name, body, "application/pdf")},
    )


def test_replace_and_undo_bring_back_the_old_file(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    (tmp_path / "resume.pdf").write_bytes(b"%PDF-old")
    assert _upload(client, "primary").json()["slot"]["exists"]
    assert (tmp_path / "resume.pdf").read_bytes() == PDF
    assert client.post("/api/resume/undo?kind=primary").status_code == 200
    assert (tmp_path / "resume.pdf").read_bytes() == b"%PDF-old"
    assert not (tmp_path / "resume.pdf.prev").exists()
    assert client.post("/api/resume/undo?kind=primary").status_code == 409


def test_one_upload_reaches_letters_telegram_and_forms(tmp_path, monkeypatch):
    client, ctx = _client(tmp_path, monkeypatch)
    folder = tmp_path / "telegram"
    folder.mkdir()
    (folder / "old.pdf").write_bytes(b"%PDF-old")
    (tmp_path / "resume.pdf").write_bytes(b"%PDF-old")
    ctx.config_file.write_text(
        "resume_routing:\n  telegram_ru: telegram/old.pdf\n"
        "  email_ru: telegram/old.pdf\n",
        encoding="utf-8",
    )
    ctx.reload_config()
    slots = client.get("/api/resume/studio").json()
    assert slots["slots"]["primary"]["name"] == "old.pdf"

    slot = _upload(client, "primary", "CV Иван (RU).pdf").json()["slot"]
    assert slot["name"] == "CV Иван (RU).pdf"
    for channel in ("telegram", "email"):
        sent = resolve_resume(ctx.config, channel, True)
        assert sent.name == "CV Иван (RU).pdf" and sent.read_bytes() == PDF
    assert (tmp_path / "resume.pdf").read_bytes() == PDF
    # прежний файл не остаётся лишним в списке
    assert client.get("/api/resume/studio").json()["extra"] == []

    client.post("/api/resume/undo?kind=primary")
    assert resolve_resume(ctx.config, "email", True).name == "old.pdf"
    assert (tmp_path / "resume.pdf").read_bytes() == b"%PDF-old"
    assert not (folder / "CV Иван (RU).pdf").exists()


def test_delete_clears_everywhere_and_can_be_undone(tmp_path, monkeypatch):
    client, ctx = _client(tmp_path, monkeypatch)
    _upload(client, "primary", "cv.pdf", b"%PDF-ru")
    # второй файл с тем же именем не затирает первый
    en = _upload(client, "linkedin", "cv.pdf", b"%PDF-en").json()["slot"]
    assert en["name"] == "cv (EN).pdf"
    assert client.delete("/api/resume/primary").json()["slot"] == {
        "kind": "primary",
        "exists": False,
    }
    assert not (tmp_path / "resume.pdf").exists()
    # русского нет — русским вакансиям и анкетам уходит английское
    assert resolve_resume(ctx.config, "email", True).read_bytes() == b"%PDF-en"
    back = client.post("/api/resume/undo?kind=primary").json()["slot"]
    assert back["name"] == "cv.pdf"
    assert resolve_resume(ctx.config, "email", True).read_bytes() == b"%PDF-ru"


def test_rejects_non_pdf_and_unknown_place(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    assert _upload(client, "linkedin", body=b"hello").status_code == 400
    assert client.delete("/api/resume/telegram_ru").status_code == 400
