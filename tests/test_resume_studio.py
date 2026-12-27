import base64
import json
from types import SimpleNamespace

import pytest
import yaml
from fastapi.testclient import TestClient

from backend.api import app as server
from backend.api import context
from backend.api.services import resume_studio
from backend.api.services import resumes as resumes_service
from backend.resume import studio
from backend.resume.routing import resolve_resume

PDF = b"%PDF-1.4 old"


def _client(tmp_path, monkeypatch):
    path = tmp_path / "work_preferences.yaml"
    path.write_text("remote: true\n", encoding="utf-8")
    ctx = SimpleNamespace(config_file=path, llm_api_key="test-key")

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
    resume_studio._TEXT_CACHE.clear()
    return TestClient(server.app), ctx


def _upload(client, kind="primary", name="cv.pdf", body=b"%PDF-old"):
    return client.post(
        f"/api/resume/upload?kind={kind}",
        files={"file": (name, body, "application/pdf")},
    )


def test_studio_snapshot_shows_slots_routes_extra_and_hh(
    tmp_path, monkeypatch
):
    client, _ = _client(tmp_path, monkeypatch)
    assert _upload(client).status_code == 200
    telegram = tmp_path / "telegram"
    telegram.mkdir(exist_ok=True)
    (telegram / "old.pdf").write_bytes(b"%PDF-old-extra")
    hh = tmp_path / "hh"
    hh.mkdir()
    (hh / "resumes.json").write_text(
        json.dumps(
            [
                {
                    "id": "r1",
                    "title": "Python-разработчик",
                    "status": "active",
                },
                {"id": "r2", "title": "ML-инженер"},
            ]
        ),
        encoding="utf-8",
    )
    (hh / "schedule.json").write_text(
        json.dumps({"bump": True, "params": {"resume_id": "r2"}}),
        encoding="utf-8",
    )

    data = client.get("/api/resume/studio").json()
    assert data["slots"]["primary"]["exists"] is True
    assert data["slots"]["linkedin"]["exists"] is False
    assert [f["name"] for f in data["extra"]] == ["old.pdf"]
    for route in ("email_ru", "telegram_ru"):
        assert data["routes"][route]["exists"] is True
        assert data["routes"][route]["slot"] == "primary"
    assert data["hh"] == {
        "connected": True,
        "resumes": [
            {
                "id": "r1",
                "title": "Python-разработчик",
                "status": "active",
            },
            {"id": "r2", "title": "ML-инженер", "status": ""},
        ],
        "selected": "r2",
        "bump": True,
    }


def test_roast_questions_and_rewrite_use_local_pdf_text(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    _upload(client)
    monkeypatch.setattr(
        studio,
        "pdf_text",
        lambda path: (
            "Иван\nPython-разработчик\nivan@example.com\n"
            "Опыт работы\nНавыки: Python, FastAPI"
        ),
    )
    monkeypatch.setattr(
        studio,
        "roast_resume",
        lambda key, text: {
            "score": 7,
            "verdict": "Крепкий середняк",
            "summary": "Есть база.",
            "strengths": ["стек"],
            "issues": [
                {
                    "title": "Нет цифр",
                    "quote": "Python",
                    "why": "не видно масштаба",
                    "fix": "добавьте метрики",
                }
            ],
            "quick_wins": ["добавить цифры"],
            "keywords": ["Docker"],
        },
    )
    monkeypatch.setattr(
        studio,
        "questions_for_resume",
        lambda key, text: ["Сколько сервисов?"],
    )
    monkeypatch.setattr(
        studio,
        "rewrite_resume",
        lambda key, text, answers, vacancy="": {
            "doc": {"name": "Иван", "skills": ["Python"]},
            "text": "Иван\nPython",
            "check": [],
        },
    )

    roast = client.post("/api/resume/roast", json={"kind": "primary"}).json()
    assert roast["metrics"]["words"] > 0
    assert "Python" in roast["metrics"]["skills"]
    assert roast["analysis"]["score"] == 7
    assert roast["metrics"]["sections_found"] >= 3

    questions = client.post(
        "/api/resume/questions", json={"kind": "primary"}
    ).json()
    assert questions["questions"] == ["Сколько сервисов?"]

    rewrite = client.post(
        "/api/resume/rewrite",
        json={
            "kind": "primary",
            "answers": [{"question": "Сколько?", "answer": "5"}],
            "vacancy": "Python",
        },
    ).json()
    assert rewrite["doc"]["name"] == "Иван"
    assert rewrite["check"] == []


def test_roast_without_resume_is_404(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    assert (
        client.post("/api/resume/roast", json={"kind": "primary"}).status_code
        == 404
    )


def test_rebuild_replace_save_download_and_undo(tmp_path, monkeypatch):
    client, ctx = _client(tmp_path, monkeypatch)
    (tmp_path / "resume.pdf").write_bytes(PDF)
    created = []
    html_seen = []

    def fake_render(html):
        html_seen.append(html)
        created.append(html)
        return b"%PDF-new"

    monkeypatch.setattr(studio, "render_pdf_bytes", fake_render)
    doc = {
        "name": "Иван",
        "role": "Python-разработчик",
        "skills": ["Python", "FastAPI"],
        "experience": [
            {
                "company": "ООО Ромашка",
                "role": "Backend",
                "period": "2024 — сейчас",
                "bullets": ["Ускорил API на 40%"],
            }
        ],
    }

    # скачать: PDF отдаётся base64, слот не меняется и файл не создаётся
    downloaded = client.post(
        "/api/resume/rebuild",
        json={
            "kind": "primary",
            "doc": doc,
            "mode": "download",
            "filename": "cv_download",
        },
    ).json()
    assert base64.b64decode(downloaded["pdf_base64"]) == b"%PDF-new"
    assert downloaded["filename"] == "cv_download.pdf"
    assert (tmp_path / "resume.pdf").read_bytes() == PDF
    assert "Иван" in html_seen[-1] and "Ускорил API на 40%" in html_seen[-1]
    assert "Дополнительно" not in html_seen[-1]

    # сохранить новым файлом: слот цел, файл появился в Telegram-вложениях
    saved = client.post(
        "/api/resume/rebuild",
        json={
            "kind": "primary",
            "doc": doc,
            "mode": "save",
            "filename": "cv_revised",
        },
    ).json()
    assert saved["filename"] == "cv_revised.pdf"
    assert (tmp_path / "resume.pdf").read_bytes() == PDF
    extra = client.get("/api/resume/studio").json()["extra"]
    assert [f["name"] for f in extra] == ["cv_revised.pdf"]

    # заменить слот: файл уходит во все маршруты, старый можно вернуть
    replaced = client.post(
        "/api/resume/rebuild",
        json={
            "kind": "primary",
            "doc": doc,
            "mode": "replace",
            "filename": "cv_new",
        },
    ).json()
    assert replaced["can_undo"] is True
    assert replaced["slot"]["name"] == "cv_new.pdf"
    assert (tmp_path / "resume.pdf").read_bytes() == b"%PDF-new"
    assert resolve_resume(ctx.config, "email", True).name == "cv_new.pdf"
    assert client.post("/api/resume/undo?kind=primary").status_code == 200
    assert (tmp_path / "resume.pdf").read_bytes() == PDF
    assert resolve_resume(ctx.config, "email", True).name == "resume.pdf"

    assert (
        client.post(
            "/api/resume/rebuild",
            json={"kind": "primary", "doc": doc, "mode": "weird"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/resume/rebuild",
            json={"kind": "primary", "doc": {}, "text": "", "mode": "save"},
        ).status_code
        == 400
    )


def test_rebuild_uses_text_fallback_and_reports_render_failure(
    tmp_path, monkeypatch
):
    client, _ = _client(tmp_path, monkeypatch)
    monkeypatch.setattr(
        studio,
        "render_pdf_bytes",
        lambda html: (_ for _ in ()).throw(RuntimeError("Chrome не найден")),
    )
    response = client.post(
        "/api/resume/rebuild",
        json={
            "kind": "primary",
            "text": "Иван\nPython-разработчик",
            "mode": "download",
        },
    )
    assert response.status_code == 502
    assert "Chrome" in response.json()["detail"]


RU_PDF_TEXT = """Дмитрий Иванов
Python-разработчик | FastAPI

О СЕБЕ

Пишу сервисы на FastAPI и

PostgreSQL, люблю тесты.

ОПЫТ РАБОТЫ

Backend-разработчик
ООО Ромашка | Удалённо

Дек 2024 — настоящее время

• Собрал платёжный контур
"""


def test_card_reads_name_role_sections_and_jobs():
    card = studio.resume_card(
        RU_PDF_TEXT.replace("и\n\nPost", "и\n\nпотом Post")
    )
    assert (card["name"], card["role"]) == (
        "Дмитрий Иванов",
        "Python-разработчик",
    )
    assert "FastAPI" in card["skills"]
    assert [b["kind"] for b in card["blocks"]] == [
        "title", "text", "title", "job", "period", "text",
    ]  # fmt: skip
    # абзац, разорванный вёрсткой PDF посреди фразы, снова один
    assert card["blocks"][1]["text"].startswith("Пишу сервисы на FastAPI и по")
    assert card["blocks"][3]["head"] == "Backend-разработчик"
    assert card["blocks"][5]["text"] == "Собрал платёжный контур"
    assert studio.resume_card("")["blocks"] == []


def test_new_file_finds_its_place_and_fan_holds_six(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    monkeypatch.setattr(studio, "pdf_text", lambda path: RU_PDF_TEXT)
    monkeypatch.setattr(
        studio,
        "pdf_bytes_text",
        lambda body: "Senior developer" if b"en" in body else RU_PDF_TEXT,
    )

    def add(name, body):
        return client.post(
            "/api/resume/add",
            files={"file": (name, body, "application/pdf")},
        )

    assert add("ru.pdf", b"%PDF-ru").json() == {"kind": "primary"}
    assert add("en.pdf", b"%PDF-en").json() == {"kind": "linkedin"}
    # русское место занято — новый файл его не затирает, а ложится рядом
    assert add("ru.pdf", b"%PDF-2").json() == {"kind": "extra:ru (2).pdf"}
    assert (tmp_path / "resume.pdf").read_bytes() == b"%PDF-ru"
    assert add("c.pdf", b"%PDF-3").status_code == 200
    assert add("d.pdf", b"%PDF-4").status_code == 200
    assert add("e.pdf", b"%PDF-5").status_code == 200
    assert add("f.pdf", b"%PDF-6").status_code == 409
    assert add("x.pdf", b"hello").status_code == 400

    data = client.get("/api/resume/cards").json()
    assert data["max"] == len(data["cards"]) == 6
    assert data["cards"]["extra:c.pdf"]["name"] == "Дмитрий Иванов"
    # путь наружу из папки по имени листа не открыть
    for kind in ("extra:../resume.pdf", "extra:nope.pdf"):
        r = client.post("/api/resume/roast", json={"kind": kind})
        assert r.status_code == 404


def test_every_prompt_reaches_the_model(monkeypatch):
    # фигурные скобки примера JSON ломали format(): до ИИ запрос не доходил
    seen = []
    monkeypatch.setattr(
        studio,
        "ask_llm",
        lambda key, prompt, *a: seen.append(prompt) or '{"score": 7}',
    )
    studio.roast_resume("k", "ТЕКСТ РЕЗЮМЕ")
    studio.questions_for_resume("k", "ТЕКСТ РЕЗЮМЕ")
    studio.rewrite_resume("k", "ТЕКСТ РЕЗЮМЕ", "ответ", "")
    studio.invent_resume("k", "ТЕКСТ РЕЗЮМЕ", ["пробел"], "ответ", "")
    assert len(seen) == 4
    assert all("ТЕКСТ РЕЗЮМЕ" in p and "{{" not in p for p in seen)


def test_doc_to_text_prints_sections_once():
    text = studio.doc_to_text(
        {
            "name": "Иван",
            "role": "Backend",
            "experience": [
                {"company": "A", "role": "Dev", "bullets": ["1"]},
                {"company": "B", "role": "Dev", "bullets": ["2"]},
            ],
            "education": [
                {"institution": "Вуз", "degree": "ИТ"},
                {"institution": "Курсы", "degree": "Python"},
            ],
        }
    )
    assert text.count("ОПЫТ РАБОТЫ") == 1
    assert text.count("ОБРАЗОВАНИЕ") == 1


def test_resume_prompts_keep_facts_plausible_and_focused(monkeypatch):
    seen = []
    monkeypatch.setattr(
        studio,
        "ask_llm",
        lambda key, prompt, *a: seen.append(prompt) or "{}",
    )
    studio.rewrite_resume("k", "Резюме", "ответ", "")
    studio.invent_resume("k", "Резюме", ["ClickHouse"], "ответ", "")
    rewrite, invent = seen
    assert "ТОЛЬКО факты" in rewrite
    assert "свалку ключевых слов" in rewrite
    assert "8-12" in rewrite
    assert "2-3 года" in invent
    assert "точечная редактура" in invent
    assert "2 новых технологий" in invent
    assert "не чек-лист" in invent
    assert "2 самых важных" in invent


def test_invent_auto_gaps_prefer_rejections_and_skip_known_skills(
    tmp_path, monkeypatch
):
    client, ctx = _client(tmp_path, monkeypatch)
    ctx.applied_log = SimpleNamespace(
        find_by_company=lambda q: [
            {
                "last_known_state": "Отказ",
                "gaps": ["Нет опыта с ClickHouse", "Python"],
            },
            {
                "last_known_state": "Просмотрен",
                "gaps": ["Нет опыта с AWS", "Python"],
            },
        ],
        most_common_gaps=lambda limit=5: [("нет Kubernetes", 5)],
    )
    monkeypatch.setattr(studio, "pdf_text", lambda path: "Python FastAPI")
    assert _upload(client).status_code == 200
    prompts: list[str] = []
    monkeypatch.setattr(
        studio,
        "ask_llm",
        lambda key, prompt, *a: prompts.append(prompt)
        or json.dumps(
            {"name": "Иван", "skills": ["FastAPI"]}, ensure_ascii=False
        ),
    )
    res = client.post(
        "/api/resume/invent",
        json={
            "kind": "primary",
            "mode": "auto",
            "keywords": "highload, code review",
        },
    ).json()
    assert res["gaps"] == ["ClickHouse", "AWS"]
    assert "ClickHouse" in prompts[0] and "AWS" in prompts[0]
    assert "highload" in prompts[0] and "code review" in prompts[0]


def test_invent_mode_keeps_plausible_facts_and_lists_them(
    tmp_path, monkeypatch
):
    client, ctx = _client(tmp_path, monkeypatch)
    ctx.applied_log = SimpleNamespace(
        most_common_gaps=lambda limit=5: [
            ("нет Kubernetes и микросервисов", 4)
        ]
    )
    monkeypatch.setattr(studio, "pdf_text", lambda path: RU_PDF_TEXT)
    assert _upload(client).status_code == 200
    prompts: list[str] = []
    payload = {
        "name": "Дмитрий Иванов",
        "role": "Python-разработчик",
        "skills": ["FastAPI", "Kubernetes"],
        "experience": [
            {
                "company": "ООО Ромашка",
                "role": "Backend",
                "bullets": ["Ускорил API на 40%"],
            }
        ],
        "invented": ["добавлен Kubernetes — закрывает пробел аналитики"],
    }
    monkeypatch.setattr(
        studio,
        "ask_llm",
        lambda key, prompt, *a: prompts.append(prompt)
        or json.dumps(payload, ensure_ascii=False),
    )

    res = client.post(
        "/api/resume/invent", json={"kind": "primary", "mode": "auto"}
    ).json()
    assert res["mode"] == "auto"
    assert res["gaps"] == ["нет Kubernetes и микросервисов"]
    # придуманный навык не отфильтрован, а попал в список на проверку
    assert "Kubernetes" in res["doc"]["skills"]
    assert "40" in res["check"]
    items = " ".join(res["invented"]).lower()
    assert "kubernetes" in items and "40" in items
    # пробелы аналитики и их навыки дошли до модели
    assert "Kubernetes" in prompts[0] and "Дмитрий Иванов" in prompts[0]

    # вручную без ответов нельзя, с ответами — вопросы и ответы у модели
    bad = client.post(
        "/api/resume/invent",
        json={"kind": "primary", "mode": "manual", "answers": []},
    )
    assert bad.status_code == 400
    manual = client.post(
        "/api/resume/invent",
        json={
            "kind": "primary",
            "mode": "manual",
            "answers": [
                {"question": "Сколько сервисов?", "answer": "5 сервисов"}
            ],
        },
    ).json()
    assert manual["gaps"] == []
    assert any(
        "Сколько сервисов?" in prompt and "5 сервисов" in prompt
        for prompt in prompts
    )
    assert (
        client.post(
            "/api/resume/invent", json={"kind": "primary", "mode": "weird"}
        ).status_code
        == 400
    )


def test_three_from_one_adds_two_sheets_and_any_can_become_main(
    tmp_path, monkeypatch
):
    client, ctx = _client(tmp_path, monkeypatch)
    monkeypatch.setattr(studio, "pdf_text", lambda path: RU_PDF_TEXT)
    assert _upload(client, name="Мой CV.pdf").status_code == 200
    roles = [
        {"role": "Инженер API/интеграций", "focus": "API"},
        {"role": "Разработчик ботов", "focus": "Telegram"},
        {"role": "Лишняя", "focus": ""},
    ]
    doc = {
        "name": "Дмитрий Иванов",
        "role": "не та",
        "skills": ["FastAPI", "Kubernetes"],
        "summary": "Ускорил сервис на 40%",
    }
    monkeypatch.setattr(
        studio,
        "ask_llm",
        lambda key, prompt, *a: json.dumps(
            {"roles": roles} if "смежные" in prompt else doc,
            ensure_ascii=False,
        ),
    )
    printed = []
    monkeypatch.setattr(
        studio,
        "render_pdf_bytes",
        lambda html: printed.append(html) or b"%PDF-version",
    )
    got = client.post("/api/resume/versions/roles", json={"kind": "primary"})
    assert [r["role"] for r in got.json()["roles"]] == [
        "Инженер API/интеграций",
        "Разработчик ботов",
    ]
    made = client.post(
        "/api/resume/versions", json={"kind": "primary", **roles[0]}
    ).json()
    assert made["kind"] == "extra:Дмитрий Иванов — Инженер API-интеграций.pdf"
    # придуманный навык не попал в лист, придуманная цифра — на проверку
    assert "Kubernetes" not in printed[0] and "FastAPI" in printed[0]
    assert made["check"] == ["40"]
    cards = client.get("/api/resume/cards").json()["cards"]
    assert cards[made["kind"]]["ai"]["role"] == "Инженер API/интеграций"
    assert cards["primary"]["ai"] is None

    file = client.get("/api/resume/file", params={"kind": made["kind"]})
    assert file.content == b"%PDF-version"
    assert "attachment" in file.headers["content-disposition"]

    # лист становится рабочим, прежний остаётся запасным, пометка едет следом
    main = client.post("/api/resume/main", json={"kind": made["kind"]})
    assert main.json() == {"kind": "primary"}
    for channel in ("email", "telegram"):
        sent = resolve_resume(ctx.config, channel, True)
        assert sent.read_bytes() == b"%PDF-version"
    cards = client.get("/api/resume/cards").json()["cards"]
    assert set(cards) == {"primary", "extra:Мой CV.pdf"}
    assert cards["primary"]["ai"]["role"] == "Инженер API/интеграций"

    assert client.delete("/api/resume/extra:Мой CV.pdf").status_code == 200
    assert set(client.get("/api/resume/cards").json()["cards"]) == {"primary"}


def test_english_resume_is_printed_with_english_headings():
    html = studio.render_resume_html(
        {"name": "Ann Lee", "summary": "Builds APIs", "skills": ["Python"]}
    )
    assert ">Skills</h2>" in html and "Навыки" not in html


def test_blank_print_is_repeated_and_never_saved(monkeypatch):
    from backend.browser import chrome

    class Driver:
        def quit(self):
            pass

    prints = [b"blank", b"good"]
    monkeypatch.setattr(chrome, "init_browser", Driver)
    monkeypatch.setattr(
        chrome,
        "HTML_to_PDF",
        lambda html, driver: base64.b64encode(prints.pop(0)),
    )
    monkeypatch.setattr(
        studio,
        "pdf_bytes_text",
        lambda pdf: "" if pdf == b"blank" else "текст",
    )
    assert studio.render_pdf_bytes("<p>текст</p>") == b"good"
    prints[:] = [b"blank"] * 3
    with pytest.raises(RuntimeError, match="пустой лист"):
        studio.render_pdf_bytes("<p>текст</p>")
