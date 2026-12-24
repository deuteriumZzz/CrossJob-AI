"""Настройки Кейса: режим анкет, резюме по языку анкеты и выученные ответы."""

import json

import pytest
import yaml

from backend.api import context
from backend.outreach import forms_agent, site_forms


@pytest.fixture
def resumes(monkeypatch):
    folder = context.get_ctx().config["dataFolder"]
    texts = {
        "resume.pdf": "Иван Петров\nРусское резюме\nivan@example.com",
        "resume_linkedin.pdf": "Ivan Petrov\nEnglish CV\n+7 900 123-45-67",
    }
    for name in texts:
        (folder / name).write_bytes(b"%PDF-1.4")
    monkeypatch.setattr(
        site_forms, "extract_text", lambda p: texts[p.rsplit("/", 1)[-1]]
    )
    return folder


def test_form_mode_is_saved(client):
    r = client.post(
        "/api/forms/settings", json={"form_mode": "sure", "form_conf": 90}
    )
    assert r.status_code == 200 and r.json()["settings"]["form_mode"] == "sure"
    saved = yaml.safe_load(context.get_ctx().config_file.read_text("utf-8"))
    assert saved["direct"]["form_mode"] == "sure"
    assert saved["direct"]["form_conf"] == 90
    assert (
        client.post(
            "/api/forms/settings", json={"form_mode": "всегда"}
        ).status_code
        == 422
    )


def test_resume_follows_form_language(client, resumes):
    me = site_forms.Applicant(context.get_ctx().config)
    name = {"i": 0, "kind": "text", "label": "Full name"}
    assert me.own([name])[0][0] == "Ivan Petrov"
    assert "English CV" in me.facts()
    me.start()
    me.own([{"i": 0, "kind": "text", "label": "Ваш город"}])
    # следующая страница из одних английских слов — анкета всё ещё русская
    assert me.own([name])[0][0] == "Иван Петров"
    assert me.resume() == "resume.pdf" and "Русское" in me.facts()
    # телефона в русском резюме нет — взяли из второго
    phone = {"i": 0, "kind": "text", "label": "Телефон"}
    assert me.own([phone])[0][0] == "+7 900 123-45-67"


def test_answers_typed_in_chrome_are_learned(client, resumes, monkeypatch):
    config = context.get_ctx().config
    link, came_back = "https://forms.gle/x", []
    store = forms_agent.FormStore(config["outputFileDirectory"])
    store.set(link, state="need", answers={})
    caught = {}
    monkeypatch.setattr(forms_agent, "fill_saved", lambda *a, **k: {})
    monkeypatch.setattr(
        forms_agent,
        "watch_sending",
        lambda store, link, known, on_sent: caught.setdefault("f", on_sent),
    )
    monkeypatch.setattr(
        site_forms.forms_browser, "open_for_person", lambda o, fill, look: None
    )
    site_forms.open_direct_form(
        config, link, on_sent=lambda: came_back.append(1)
    )
    caught["f"]({"Сколько вам лет?": "30"})
    assert came_back == [1]
    learned = client.get("/api/forms/setup").json()["learned"]
    assert learned == [{"question": "Сколько вам лет?", "answer": "30"}]
    path = config["dataFolder"] / "hh" / "learned_answers.json"
    assert json.loads(path.read_text("utf-8")) == {"Сколько вам лет?": "30"}
    forget = {"question": "Сколько вам лет?", "answer": ""}
    assert (
        client.post("/api/forms/learned", json=forget).json()["learned"] == []
    )


def test_send_needs_a_complete_card(client, monkeypatch):
    from backend.api.routers import forms as router

    started = []
    monkeypatch.setattr(
        router, "send_form", lambda ctx, link: started.append(link)
    )
    store = forms_agent.FormStore(
        context.get_ctx().config["outputFileDirectory"]
    )
    body = {"link": "https://forms.gle/x"}
    assert client.post("/api/forms/send", json=body).status_code == 404
    field = {"label": "Возраст", "value": "", "required": True}
    store.set(body["link"], state="need", fields=[field])
    assert client.post("/api/forms/send", json=body).status_code == 409
    client.post(
        "/api/forms/answer",
        json={**body, "label": "Возраст", "value": "30"},
    )
    assert client.post("/api/forms/send", json=body).status_code == 200
    assert started == [body["link"]]
