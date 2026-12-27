import tempfile
from pathlib import Path

from backend.api import context
from backend.api.routers import interview as interview_routes
from backend.interview import service as interview_service
from backend.jobs.applied_log import AppliedLog
from backend.jobs.job import Job
from backend.jobs.offers import compare_with_market


def test_prepare_interview_generates_once_and_stores(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        data, out = Path(tmp) / "d", Path(tmp) / "o"
        data.mkdir()
        out.mkdir()
        log = AppliedLog(out / "applied_log.json")
        log.record(
            Job(
                role="Dev",
                company="Acme",
                link="https://j/1",
                source="headhunter",
                external_id="1",
            ),
            "",
            "",
            "applied",
            8,
            ["K8s"],
        )
        calls = []
        monkeypatch.setattr(
            interview_service,
            "generate_interview_prep",
            lambda *a: calls.append(a) or "1. Вопрос",
        )
        params = {"dataFolder": data, "outputFileDirectory": out}
        entry = log.find_by_source_and_external_id("headhunter", "1")

        assert (
            interview_service.prepare_interview(params, "key", entry)
            == "1. Вопрос"
        )
        assert calls[0][4] == ["K8s"]
        stored = log.find_by_source_and_external_id("headhunter", "1")
        assert stored["interview_prep"] == "1. Вопрос"
        assert (
            interview_service.prepare_interview(params, "key", stored)
            == "1. Вопрос"
        )
        assert len(calls) == 1
        assert (
            interview_service.prepare_interview(
                params, "", {**entry, "interview_prep": ""}
            )
            == ""
        )


def test_compare_with_market():
    offers = [
        {"company": "A", "amount": 330000, "currency": "RUB"},
        {"company": "B", "amount": 5000, "currency": "USD"},
        {"company": "C", "amount": 100, "currency": "GBP"},
    ]
    market = [
        {"currency": "RUB", "median_max": 300000},
        {"currency": "USD", "median_max": 10000},
    ]
    result = compare_with_market(offers, market)
    assert [(o["company"], o["vs_market"]) for o in result] == [
        ("A", 10),
        ("B", -50),
        ("C", None),
    ]


def test_offers_api(client):
    offer = client.post(
        "/api/offers",
        json={
            "company": "Acme",
            "amount": 300000,
            "currency": "RUB",
            "notes": "ДМС",
        },
    ).json()
    assert offer["id"]
    assert [o["company"] for o in client.get("/api/offers").json()] == ["Acme"]
    client.delete(f"/api/offers/{offer['id']}")
    assert client.get("/api/offers").json() == []


def test_prep_endpoint(client, monkeypatch):
    ctx = context.get_ctx()
    ctx.applied_log.record(
        Job(role="Dev", company="Co", source="headhunter", external_id="p1"),
        "",
        "",
        "applied",
        8,
        [],
    )
    monkeypatch.setattr(
        interview_routes, "prepare_interview", lambda p, k, e: "справка"
    )
    assert client.post(
        "/api/applications/prep",
        json={"source": "headhunter", "external_id": "p1"},
    ).json() == {"prep": "справка"}
    assert (
        client.post(
            "/api/applications/prep",
            json={"source": "headhunter", "external_id": "nope"},
        ).status_code
        == 404
    )


def test_build_ics_utc_and_escaping():
    from datetime import datetime, timedelta, timezone

    from backend.interview.calendar import build_ics

    start = datetime(2030, 1, 15, 15, 0, tzinfo=timezone(timedelta(hours=3)))
    ics = build_ics(
        start, "Интервью, Acme; Dev", "line1\nline2", "https://j/1", 45
    )
    assert "DTSTART:20300115T120000Z" in ics
    assert "DTEND:20300115T124500Z" in ics
    assert "SUMMARY:Интервью\\, Acme\; Dev" in ics
    assert "DESCRIPTION:line1\\nline2" in ics
    assert "TRIGGER:-PT30M" in ics
    assert ics.endswith("END:VCALENDAR\r\n")


def test_ics_and_trainer_endpoints(client, monkeypatch):
    ctx = context.get_ctx()
    (ctx.config["dataFolder"] / "resume.pdf").write_bytes(b"%PDF-fake")
    ctx.applied_log.record(
        Job(
            role="Dev",
            company="Co",
            link="https://j/t1",
            source="headhunter",
            external_id="t1",
        ),
        "",
        "",
        "applied",
        8,
        ["K8s"],
    )
    r = client.get(
        "/api/applications/ics",
        params={
            "source": "headhunter",
            "external_id": "t1",
            "start": "2030-01-15T15:00",
        },
    )
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/calendar")
    assert "SUMMARY:Интервью — Co — Dev" in r.text
    assert (
        client.get(
            "/api/applications/ics",
            params={
                "source": "headhunter",
                "external_id": "t1",
                "start": "nope",
            },
        ).status_code
        == 400
    )

    calls = []
    monkeypatch.setattr(
        interview_routes,
        "generate_questions",
        lambda title, company, gaps, key: calls.append(gaps) or ["Q1", "Q2"],
    )
    body = {"source": "headhunter", "external_id": "t1"}
    assert client.post("/api/interview/questions", json=body).json() == {
        "questions": ["Q1", "Q2"]
    }
    assert client.post("/api/interview/questions", json=body).json() == {
        "questions": ["Q1", "Q2"]
    }
    assert calls == [["K8s"]]  # второй раз — из кэша

    monkeypatch.setattr(
        interview_routes, "evaluate_answer", lambda *a: "Хорошо. 8/10"
    )
    res = client.post(
        "/api/interview/feedback",
        json={**body, "question": "Q1", "answer": "Мой ответ"},
    )
    assert res.json() == {"feedback": "Хорошо. 8/10"}
    assert (
        client.post(
            "/api/interview/feedback",
            json={**body, "question": "Q1", "answer": " "},
        ).status_code
        == 400
    )

    # LinkedIn-источник должен читать resume_linkedin.pdf, не общий
    # resume.pdf — раньше было захардкожено на resume.pdf всегда.
    (ctx.config["dataFolder"] / "resume_linkedin.pdf").write_bytes(
        b"%PDF-fake-en"
    )
    resumes_used = []
    monkeypatch.setattr(
        interview_routes,
        "evaluate_answer",
        lambda resume, *a: resumes_used.append(Path(resume).name) or "ok",
    )
    monkeypatch.setattr(
        interview_routes, "generate_questions", lambda *a: ["Q1"]
    )
    ctx.applied_log.record(
        Job(
            role="Dev",
            company="Intl Co",
            link="https://j/t2",
            source="linkedin",
            external_id="t2",
        ),
        "",
        "",
        "applied",
        8,
        [],
    )
    linkedin_body = {"source": "linkedin", "external_id": "t2"}
    client.post("/api/interview/questions", json=linkedin_body)
    res = client.post(
        "/api/interview/feedback",
        json={**linkedin_body, "question": "Q1", "answer": "My answer"},
    )
    assert res.status_code == 200
    assert resumes_used == ["resume_linkedin.pdf"]


def test_interview_feedback_404s_with_clear_message_when_no_resume(
    client, monkeypatch
):
    ctx = context.get_ctx()  # data_folder from the fixture has no resume.pdf
    ctx.applied_log.record(
        Job(
            role="Dev",
            company="Co",
            link="https://j/t1",
            source="headhunter",
            external_id="t1",
        ),
        "",
        "",
        "applied",
        8,
        [],
    )
    monkeypatch.setattr(
        interview_routes, "generate_questions", lambda *a: ["Q1"]
    )
    body = {"source": "headhunter", "external_id": "t1"}
    client.post("/api/interview/questions", json=body)
    res = client.post(
        "/api/interview/feedback",
        json={**body, "question": "Q1", "answer": "My answer"},
    )
    assert res.status_code == 404
    assert "резюме" in res.json()["detail"].lower()


def test_interview_dialogue_start_answer_and_resume(client, monkeypatch):
    ctx = context.get_ctx()
    ctx.applied_log.record(
        Job(
            role="DevOps",
            company="SberTech",
            link="https://j/iv",
            source="headhunter",
            external_id="iv1",
        ),
        "",
        "",
        "applied",
        8,
        ["K8s", "CI/CD"],
    )
    body = {"source": "headhunter", "external_id": "iv1"}
    starts = []
    monkeypatch.setattr(
        interview_routes,
        "start_interview",
        lambda resume, title, company, link, gaps, key: starts.append(
            (title, company, gaps)
        )
        or "Расскажите про CI/CD.",
    )
    first = client.post("/api/interview/start", json=body).json()
    assert first == {
        "question": "Расскажите про CI/CD.",
        "turns": [],
        "done": False,
        "index": 1,
        "total": 8,
    }
    # повторный вход продолжает тот же диалог без нового вызова модели
    assert client.post("/api/interview/start", json=body).json() == first
    assert len(starts) == 1 and starts[0][2] == ["K8s", "CI/CD"]

    calls = []
    monkeypatch.setattr(
        interview_routes,
        "answer_interview",
        lambda resume, title, company, link, gaps, history, question, answer, key: calls.append(
            (list(history), question, answer)
        )
        or {
            "verdict": "unknown",
            "comment": "Ничего страшного.",
            "better_answer": "Настройте пайплайн с линтером и тестами.",
            "next_question": "Что такое Kubernetes?",
            "done": False,
        },
    )
    got = client.post(
        "/api/interview/answer", json={**body, "answer": "Не знаю"}
    ).json()
    assert got["turn"] == {
        "question": "Расскажите про CI/CD.",
        "answer": "Не знаю",
        "verdict": "unknown",
        "comment": "Ничего страшного.",
        "better_answer": "Настройте пайплайн с линтером и тестами.",
    }
    assert got["question"] == "Что такое Kubernetes?"
    assert got["done"] is False and got["index"] == 2
    assert calls[0] == ([], "Расскажите про CI/CD.", "Не знаю")

    seen_history = []
    monkeypatch.setattr(
        interview_routes,
        "answer_interview",
        lambda resume, title, company, link, gaps, history, question, answer, key: seen_history.append(
            list(history)
        )
        or {
            "verdict": "partly",
            "comment": "Верно, но без деталей.",
            "better_answer": "Kubernetes управляет контейнерами.",
            "next_question": "",
            "done": True,
        },
    )
    done = client.post(
        "/api/interview/answer", json={**body, "answer": "Оркестратор"}
    ).json()
    assert done["done"] is True and done["question"] == ""
    assert len(seen_history[0]) == 1
    assert seen_history[0][0]["answer"] == "Не знаю"
    assert (
        client.post(
            "/api/interview/answer", json={**body, "answer": "  "}
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/interview/answer", json={**body, "answer": "ещё"}
        ).status_code
        == 409
    )

    # после завершённого диалога старт начинает заново
    starts.clear()
    restarted = client.post("/api/interview/start", json=body).json()
    assert restarted["question"] == "Расскажите про CI/CD."
    assert restarted["index"] == 1 and restarted["turns"] == []
    assert len(starts) == 1

    assert (
        client.post(
            "/api/interview/start",
            json={"source": "headhunter", "external_id": "nope"},
        ).status_code
        == 404
    )
    ctx.applied_log.record(
        Job(role="Dev", company="Co", source="headhunter", external_id="iv2"),
        "",
        "",
        "applied",
        8,
        [],
    )
    assert (
        client.post(
            "/api/interview/answer",
            json={
                "source": "headhunter",
                "external_id": "iv2",
                "answer": "x",
            },
        ).status_code
        == 400
    )


def test_interview_verdict_normalization():
    from backend.interview.dialogue import normalize_verdict

    assert normalize_verdict("right") == "right"
    assert normalize_verdict("Не знаю") == "unknown"
    assert normalize_verdict("частично верно") == "partly"
    assert normalize_verdict("неверно") == "wrong"
    assert normalize_verdict("что-то непонятное") == "partly"
