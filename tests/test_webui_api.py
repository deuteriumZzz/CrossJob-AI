import tempfile
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.api import app as server
from backend.api import context
from backend.api.services import cycle as cycle_service
from backend.api.services import headhunter as headhunter_service
from backend.contacts import drafts
from backend.platforms.headhunter import schedule as schedule_module


def test_settings_update_rejects_unknown_source(client):
    response = client.post(
        "/api/settings", json={"source": "not_a_real_source"}
    )
    assert response.status_code == 400


def test_settings_update_rejects_job_max_applications_below_one(client):
    response = client.post(
        "/api/settings",
        json={"source": "headhunter", "job_max_applications": 0},
    )
    assert response.status_code == 400


def test_run_now_rejects_empty_and_unknown_sources(client):
    empty = client.post("/api/run-now", json={"sources": []})
    assert empty.status_code == 400

    unknown = client.post("/api/run-now", json={"sources": ["not_real"]})
    assert unknown.status_code == 400


def test_daemon_start_and_stop(client):
    start = client.post("/api/daemon/start")
    assert start.json() == {"running": True}

    status = client.get("/api/status").json()
    assert status["daemon_running"] is True

    stop = client.post("/api/daemon/stop")
    assert stop.json() == {"running": False}


def test_daemon_stop_cancels_running_hh_turn(client):
    """Стоп 24/7 прерывает идущий ход hh, а не ждёт его конца."""
    import sys
    import time

    folder = context.user_data_folder() / "hh"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "resumes.json").write_text("[]")
    ctx = context.get_ctx()
    ctx.config.setdefault("limits", {})["continuous_cycle_enabled"] = True
    ctx.config.setdefault("headhunter", {})["schedule_enabled"] = True
    schedule_module.save(folder, {"apply": True, "per_day": 30, "params": {}})
    session = headhunter_service.hh_session
    old_command = session._command
    session._command = [
        sys.executable,
        "-c",
        (
            "import json, time\n"
            "print(json.dumps({'event': {'t': 'started'}}), flush=True)\n"
            "time.sleep(60)\n"
        ),
    ]
    try:
        assert client.post("/api/daemon/start").json() == {"running": True}
        process = None
        for _ in range(300):
            if session.status(folder)["stage"] == "wait" and session._process:
                process = session._process
                break
            time.sleep(0.02)
        assert process is not None, session.status(folder)
        assert client.post("/api/daemon/stop").json() == {"running": False}
        assert process.poll() is not None
        assert session.status(folder)["stage"] == "idle"
        assert session.scheduled is False
        assert client.get("/api/status").json()["now"] is None
    finally:
        session._command = old_command
        session.cancel()
        session.scheduled = False
        session._events = []
        client.post("/api/daemon/stop")


def test_generate_download_without_result_is_404(client):
    response = client.get("/api/generate/download")
    assert response.status_code == 404


def test_get_search_settings_defaults_to_empty(client):
    response = client.get("/api/settings/search")
    assert response.status_code == 200
    body = response.json()
    assert body["positions"] == []
    assert body["locations"] == []
    assert body["company_blacklist"] == []
    assert body["title_blacklist"] == []
    assert body["location_blacklist"] == []


def test_post_search_settings_updates_lists(client):
    response = client.post(
        "/api/settings/search",
        json={
            "positions": ["Python разработчик", "Backend developer"],
            "locations": ["Москва"],
            "company_blacklist": ["ООО Ромашка"],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["positions"] == ["Python разработчик", "Backend developer"]
    assert body["locations"] == ["Москва"]
    assert body["company_blacklist"] == ["ООО Ромашка"]
    # title/location_blacklist не переданы — остались пустыми, не тронуты
    assert body["title_blacklist"] == []

    follow_up = client.get("/api/settings/search")
    assert follow_up.json()["positions"] == [
        "Python разработчик",
        "Backend developer",
    ]


def test_post_search_settings_partial_update_leaves_others(client):
    client.post("/api/settings/search", json={"locations": ["Berlin"]})
    response = client.post("/api/settings/search", json={"positions": ["QA"]})
    assert response.status_code == 200
    body = response.json()
    assert body["positions"] == ["QA"]
    assert body["locations"] == ["Berlin"]


def test_search_settings_apply_once_at_company_round_trip(client):
    assert (
        client.get("/api/settings/search").json()["apply_once_at_company"]
        is False
    )
    body = client.post(
        "/api/settings/search", json={"apply_once_at_company": True}
    ).json()
    assert body["apply_once_at_company"] is True
    assert context.get_ctx().config["apply_once_at_company"] is True


def test_post_telegram_settings_updates_channels(client):
    unset = client.get("/api/settings/telegram").json()
    assert unset["channels"] == []

    response = client.post(
        "/api/settings/telegram",
        json={
            "channels": [
                " @chan_one ",
                "https://t.me/chan_two/",
                "chan_one",
            ],
            "intro_message_template": "Новое сообщение для {role}",
        },
    )
    assert response.status_code == 200
    assert response.json()["channels"] == ["chan_one", "chan_two"]
    assert (
        response.json()["intro_message_template"]
        == "Новое сообщение для {role}"
    )

    follow_up = client.get("/api/settings/telegram")
    assert follow_up.json()["channels"] == ["chan_one", "chan_two"]
    assert (
        follow_up.json()["intro_message_template"]
        == "Новое сообщение для {role}"
    )


def test_post_telegram_settings_rejects_invalid_channel_without_saving(client):
    config_file = context.user_data_folder() / "work_preferences.yaml"
    original = config_file.read_text(encoding="utf-8")

    response = client.post(
        "/api/settings/telegram",
        json={"channels": ["not a public channel!"]},
    )

    assert response.status_code == 422
    assert config_file.read_text(encoding="utf-8") == original


def test_post_generate_positions_saves_inferred_list(client):
    with patch(
        "backend.api.routers.search_settings.generate_positions_from_resume",
        return_value=["Python разработчик", "Backend developer"],
    ):
        response = client.post("/api/settings/generate-positions")

    assert response.status_code == 200
    assert response.json()["positions"] == [
        "Python разработчик",
        "Backend developer",
    ]
    follow_up = client.get("/api/settings/search")
    assert follow_up.json()["positions"] == [
        "Python разработчик",
        "Backend developer",
    ]


def test_post_generate_positions_missing_resume_returns_400(client):
    with patch(
        "backend.api.routers.search_settings.generate_positions_from_resume",
        side_effect=FileNotFoundError("no resume.pdf"),
    ):
        response = client.post("/api/settings/generate-positions")

    assert response.status_code == 400


def test_setup_status_not_needed_when_data_folder_valid(client):
    response = client.get("/api/setup/status")
    assert response.status_code == 200
    assert response.json() == {"needs_setup": False}


def test_setup_status_needed_when_data_folder_missing():
    with tempfile.TemporaryDirectory() as tmp:
        data_folder = Path(tmp) / "data_folder"
        context.set_data_folder(data_folder)
        try:
            fresh_client = TestClient(server.app)
            response = fresh_client.get("/api/setup/status")
            assert response.json() == {"needs_setup": True}
        finally:
            context.set_data_folder(Path("data_folder"))


def test_other_endpoints_return_428_when_data_folder_missing():
    with tempfile.TemporaryDirectory() as tmp:
        data_folder = Path(tmp) / "data_folder"
        context.set_data_folder(data_folder)
        try:
            fresh_client = TestClient(server.app)
            response = fresh_client.get("/api/status")
            assert response.status_code == 428
        finally:
            context.set_data_folder(Path("data_folder"))


def test_setup_init_creates_data_folder_and_becomes_ready():
    with tempfile.TemporaryDirectory() as tmp:
        data_folder = Path(tmp) / "data_folder"
        context.set_data_folder(data_folder)
        try:
            fresh_client = TestClient(server.app)
            response = fresh_client.post(
                "/api/setup/init", json={"api_key": "sk-web-wizard"}
            )
            assert response.status_code == 200
            body = response.json()
            assert body["created_folder"] is True
            assert body["api_key_written"] is True
            assert body["ready"] is True

            status = fresh_client.get("/api/setup/status")
            assert status.json() == {"needs_setup": False}

            secrets_text = (data_folder / "secrets.yaml").read_text(
                encoding="utf-8"
            )
            assert "llm_api_key: 'sk-web-wizard'" in secrets_text
        finally:
            context.set_data_folder(Path("data_folder"))


def test_get_limits_settings_defaults_to_config_values(client):
    from backend.core.config import DAILY_APPLICATION_LIMIT

    response = client.get("/api/settings/limits")
    assert response.status_code == 200
    assert response.json()["daily_application_limit"] == (
        DAILY_APPLICATION_LIMIT
    )


def test_post_limits_settings_updates_and_persists(client):
    response = client.post(
        "/api/settings/limits",
        json={
            "daily_application_limit": 30,
            "linkedin_daily_application_limit": 10,
            "job_max_applications": 9,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["daily_application_limit"] == 30
    assert body["linkedin_daily_application_limit"] == 10
    assert body["job_max_applications"] == 9

    follow_up = client.get("/api/settings/limits")
    assert follow_up.json() == body


def test_post_limits_settings_rejects_values_below_one(client):
    response = client.post(
        "/api/settings/limits", json={"job_max_applications": 0}
    )
    assert response.status_code == 400


def test_post_limits_settings_partial_update_leaves_others_unchanged(
    client,
):
    client.post("/api/settings/limits", json={"daily_application_limit": 25})
    response = client.post(
        "/api/settings/limits", json={"job_max_applications": 7}
    )
    body = response.json()
    assert body["daily_application_limit"] == 25
    assert body["job_max_applications"] == 7


def test_post_limits_settings_llm_cost_alert(client):
    response = client.post(
        "/api/settings/limits", json={"llm_daily_cost_alert_usd": 2.5}
    )
    assert response.status_code == 200
    assert response.json()["llm_daily_cost_alert_usd"] == 2.5


def test_post_limits_settings_rejects_zero_llm_cost_alert(client):
    response = client.post(
        "/api/settings/limits", json={"llm_daily_cost_alert_usd": 0}
    )
    assert response.status_code == 400


def test_hh_schedule_letter_style_is_shared_with_other_platforms(client):
    """Стиль письма выбирается один раз: письма hh не должны расходиться
    с откликами на остальных площадках (limits.cover_letter_style)."""
    response = client.post(
        "/api/hh/schedule", json={"params": {"letter_style": "classic"}}
    )
    assert response.status_code == 200
    assert (
        client.get("/api/settings/limits").json()["cover_letter_style"]
        == "classic"
    )


def test_invalid_limits_do_not_save_shared_prompt(client):
    assert (
        client.post(
            "/api/settings/limits", json={"cover_letter_prompt": "Исходный"}
        ).status_code
        == 200
    )
    for invalid in (
        {"cover_letter_style": "invalid"},
        {"job_min_score": 11},
        {"job_min_score": 9, "job_suitability_score": 1},
        {"application_retention_days": -1},
    ):
        response = client.post(
            "/api/settings/limits",
            json={"cover_letter_prompt": "Новый", **invalid},
        )
        assert response.status_code == 400
        assert (
            client.get("/api/settings/limits").json()["cover_letter_prompt"]
            == "Исходный"
        )
        assert (
            client.get("/api/hh/schedule").json()["params"]["letter_prompt"]
            == "Исходный"
        )


def test_shared_cover_letter_prompt_round_trip(client):
    prompt = "Пиши кратко\nУпомяни {Python}"
    response = client.post(
        "/api/settings/limits", json={"cover_letter_prompt": prompt}
    )
    assert response.status_code == 200
    assert (
        client.get("/api/settings/limits").json()["cover_letter_prompt"]
        == prompt
    )
    schedule = client.get("/api/hh/schedule").json()
    assert schedule["params"]["letter_prompt"] == prompt
    response = client.post(
        "/api/hh/schedule", json={"params": {"letter_prompt": "Другой стиль"}}
    )
    assert response.status_code == 200
    assert (
        client.get("/api/settings/limits").json()["cover_letter_prompt"]
        == "Другой стиль"
    )


def test_hh_ai_chain_detects_providers_and_orders_them(client, monkeypatch):
    from backend.ai import provider_chain

    monkeypatch.setattr(provider_chain, "_check_key", lambda *a, **k: None)
    response = client.post("/api/hh/ai", json={"api_key": "AQ.test-gemini"})
    assert response.status_code == 200
    body = response.json()
    assert body["detected"] == "gemini"
    assert body["configured"] is True
    assert body["provider"] == "gemini"
    assert body["chain"] == ["gemini"]
    assert [p["key"] for p in body["providers"]] == [
        "claude",
        "openai",
        "gemini",
        "deepseek",
        "groq",
    ]
    gemini = next(p for p in body["providers"] if p["key"] == "gemini")
    assert gemini["has_key"] and gemini["enabled"] and gemini["primary"]

    # ключ gsk_ — это Groq; вторая сеть встаёт в цепочку запасной
    body = client.post("/api/hh/ai", json={"api_key": "gsk_test-groq"}).json()
    assert body["detected"] == "groq"
    assert body["chain"] == ["gemini", "groq"]
    groq = next(p for p in body["providers"] if p["key"] == "groq")
    assert groq["has_key"] and groq["enabled"] and not groq["primary"]


def test_hh_schedule_shows_config_style_when_schedule_has_no_choice(client):
    """В schedule.json прошлых версий ключа нет — интерфейс обязан
    показать действующий стиль, а не модель по умолчанию."""
    client.post(
        "/api/settings/limits", json={"cover_letter_style": "memorable"}
    )
    folder = context.user_data_folder() / "hh"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "schedule.json").write_text(
        '{"apply": true, "params": {"per_day": 30}}', encoding="utf-8"
    )
    body = client.get("/api/hh/schedule").json()
    assert body["params"]["letter_style"] == "memorable"


def test_get_llm_settings_defaults_to_config(client):
    response = client.get("/api/settings/llm")
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "openai"
    assert all(n["model"] for n in body["networks"])
    assert body["api_key_previews"]["openai"]
    assert "sk-test" not in body["api_key_previews"]["openai"]


def test_post_llm_settings_switches_provider(client):
    response = client.post(
        "/api/settings/llm",
        json={"provider": "groq"},
    )
    assert response.status_code == 200
    assert response.json()["provider"] == "groq"

    follow_up = client.get("/api/settings/llm")
    assert follow_up.json()["provider"] == "groq"
    # Легаси llm_api_key (secrets.yaml fixture, "sk-test") заведён для
    # openai — переключение на groq без своего сохранённого ключа не
    # должно тихо показывать/использовать чужой ключ.
    assert "groq" not in follow_up.json()["api_key_previews"]


def test_post_llm_settings_rejects_unknown_provider(client):
    response = client.post(
        "/api/settings/llm", json={"provider": "not-a-real-provider"}
    )
    assert response.status_code == 400


def _with_telegram_creds(ctx) -> None:
    ctx.secrets_file.write_text(
        ctx.secrets_file.read_text(encoding="utf-8")
        + "telegram:\n  api_id: '123'\n  api_hash: 'abc'\n",
        encoding="utf-8",
    )


class _FakeTelegramClient:
    """Captures send_file calls instead of touching a real Telegram
    session — used to verify which resume file /send-resume picks."""

    sent: list = []

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def send_file(self, contact, path):
        _FakeTelegramClient.sent.append((contact, Path(path).name))


def test_hh_today_reads_schedule_limit_and_todays_sent(client):
    """Карточка «Сегодня»: остаток = лимит из расписания минус отклики
    на hh со статусом applied за сегодня (остальные площадки и статусы
    не считаются)."""
    import json
    from datetime import datetime, timedelta

    ctx = context.get_ctx()
    hh_dir = context.user_data_folder() / "hh"
    hh_dir.mkdir(parents=True)
    (hh_dir / "schedule.json").write_text(
        json.dumps({"per_day": 30}), encoding="utf-8"
    )
    now = datetime.now().astimezone()
    ctx.applied_log.path.write_text(
        json.dumps(
            {
                "applications": [
                    {
                        "source": "headhunter",
                        "status": "applied",
                        "applied_at": now.isoformat(),
                    },
                    {
                        "source": "headhunter",
                        "status": "applied",
                        "applied_at": now.isoformat(),
                    },
                    {
                        "source": "headhunter",
                        "status": "applied",
                        "applied_at": (now - timedelta(days=1)).isoformat(),
                    },
                    {
                        "source": "linkedin",
                        "status": "applied",
                        "applied_at": now.isoformat(),
                    },
                    {
                        "source": "headhunter",
                        "status": "skipped_low_fit",
                        "applied_at": now.isoformat(),
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    response = client.get("/api/hh/today")
    assert response.status_code == 200
    assert response.json() == {"limit": 30, "sent": 2, "left": 28}


def test_letter_settings_are_shared_with_hh(client):
    """Контакты, сохранённые раньше только для hh, видны в «Общих», а
    сохранение в «Общих» доходит до hh."""
    client.post(
        "/api/hh/schedule",
        json={"params": {"letter_contacts": "Телеграм: @old"}},
    )
    assert (
        client.get("/api/settings/limits").json()["cover_letter_contacts"]
        == "Телеграм: @old"
    )
    response = client.post(
        "/api/settings/limits",
        json={
            "cover_letter_tone": "lively",
            "cover_letter_mode": "own",
            "cover_letter_own": "Мой текст",
        },
    )
    assert response.status_code == 200
    params = client.get("/api/hh/schedule").json()["params"]
    assert (
        params["letter_tone"],
        params["letter_mode"],
        params["letter_own"],
    ) == ("lively", "own", "Мой текст")


def test_analytics_counts_funnel_platforms_and_screened(client):
    import json
    from datetime import datetime, timedelta

    ctx = context.get_ctx()
    now = datetime.now().astimezone()
    row = lambda i, **kw: {
        "company": "C",
        "title": "T",
        "link": "",
        "source": "headhunter",
        "external_id": str(i),
        "status": "applied",
        "applied_at": now.isoformat(),
        "score": 8,
        **kw,
    }
    apps = [
        row(1, last_known_state="Приглашение на интервью"),
        row(2, last_known_state="Отказ"),
        row(3, last_known_state="Просмотрен"),
        row(4, source="linkedin"),
        row(5, status="skipped_low_fit"),
        row(
            6, applied_at=(now - timedelta(days=10)).isoformat()
        ),  # прошлая неделя
        row(7, source="retired_board"),  # снятая площадка — в цифры не идёт
    ]
    ctx.applied_log.path.write_text(
        json.dumps({"applications": apps}), encoding="utf-8"
    )

    week = client.get("/api/analytics?period=week").json()
    assert week["kpi"] == {
        "sent": 4,
        "prev_sent": 1,
        "replied": 2,
        "invited": 1,
        "rejected": 1,
        "screened": 1,
    }
    assert [f["n"] for f in week["funnel"]] == [4, 3, 2, 1, 0]
    assert [(p["id"], p["sent"], p["replied"]) for p in week["platforms"]] == [
        ("headhunter", 3, 2),
        ("linkedin", 1, 0),
    ]
    assert week["screened"] == [{"reason": "Не подошло по смыслу", "count": 1}]
    assert len(week["timeline"]) == 7 and week["timeline"][-1]["sent"] == 4
    assert client.get("/api/analytics?period=all").json()["kpi"]["sent"] == 5


def test_companies_overview_shows_readiness_and_agent_work(client):
    body = client.get("/api/companies/overview").json()
    assert [r["key"] for r in body["ready"]] == [
        "mail",
        "resume",
        "profile",
        "search",
    ]
    assert (
        body["ready"][0]["ok"] is False
    )  # почты в чистой папке нет — агент просит подключить
    assert body["flow"]["forms"] == {} and body["flow"]["letters"] == {
        "sent": 0,
        "replied": 0,
        "drafts": 0,
    }
    assert body["running"] is False and body["mode"]["form_mode"] in (
        "me",
        "sure",
        "agent",
    )


def test_companies_overview_counts_only_site_forms(client):
    from backend.api import context
    from backend.outreach.forms_agent import FormStore

    store = FormStore(context.get_ctx().output_folder)
    store.add_chat(
        "https://forms.yandex.ru/u/1", "A", "Python", "123"
    )  # из чата hh — ведётся в «Общении»
    store.set(
        "https://acme.com/jobs/apply",
        company="Acme",
        state="gone",
        answers={"Имя": "Я"},
    )
    assert client.get("/api/companies/overview").json()["flow"]["forms"] == {
        "gone": 1
    }


def test_mail_check_saves_only_after_both_logins_pass(client, monkeypatch):
    from backend.outreach import email_channel

    monkeypatch.setattr(
        email_channel,
        "check_login",
        lambda c: {
            "smtp": "",
            "imap": "auth" if c["app_password"] == "bad" else "",
        },
    )
    bad = client.post(
        "/api/mail/check",
        json={"address": "me@gmail.com", "app_password": "bad"},
    ).json()
    assert bad["ok"] is False and bad["steps"][1]["error"].startswith(
        "Gmail не принял пароль"
    )
    assert (
        client.get("/api/settings/outreach").json()["email_connected"] is False
    )  # неверный — не сохранён

    good = client.post(
        "/api/mail/check",
        json={
            "address": "me@gmail.com",
            "app_password": "abcd efgh ijkl mnop",
        },
    ).json()
    assert good["ok"] is True and [s["key"] for s in good["steps"]] == [
        "smtp",
        "imap",
    ]
    assert (
        client.get("/api/settings/outreach").json()["email_connected"] is True
    )
    assert (
        client.post("/api/mail/check", json={}).json()["ok"] is True
    )  # повторная проверка — по сохранённым
    assert (
        client.post("/api/mail/check", json={"address": "нет"}).status_code
        == 400
    )


def test_agent_tree_branches_come_from_real_state(client):
    branches = client.get("/api/agent/journal").json()["branches"]
    assert [b["key"] for b in branches] == [
        "bot",
        "search",
        "form",
        "mail",
        "linkedin",
    ]
    # в чистой папке ничего не запущено и не включено — ни одного огонька
    assert {b["state"] for b in branches} == {"off"}
    assert branches[3]["text"] == "Почта не подключена"


def test_scout_and_link_wake_up_only_while_they_really_work(client):
    from backend.jobs import activity
    from backend.jobs.job import Job

    def branch(key):
        d = client.get("/api/agent/journal").json()["branches"]
        return next(b for b in d if b["key"] == key)

    with activity.running("telegram_web"):
        activity.say("look", what="channels", name="@py", n=2, of=9)
        assert branch("search")["state"] == "on"
        assert branch("search")["now"]["name"] == "@py"
    with activity.running("linkedin"):
        activity.say("form", Job(role="Dev", company="Acme"), step=1)
        assert branch("linkedin")["now"]["company"] == "Acme"
        assert branch("search")["state"] == "off"  # это не поиск Сыщика
    assert branch("linkedin")["state"] == "off"


def test_scout_finds_come_from_registry_and_posts(client):
    from datetime import datetime, timedelta

    from backend.api import context
    from backend.outreach.source_registry import SourceRegistry
    from backend.platforms.telegram.watch_posts import save_watch_post

    out = context.get_ctx().output_folder
    now = datetime.now().astimezone()
    registry = SourceRegistry(out)
    key, _ = registry.add_company_candidate(domain="acme.io", name="Acme")
    registry.add_company_candidate(domain="new.io", name="Ещё не проверена")
    registry.update_company(key, status="active", last_checked=now.isoformat())
    registry.add_channel_candidate("old_jobs")
    registry.update_channel(
        "old_jobs",
        status="active",
        last_checked=(now - timedelta(days=30)).isoformat(),
    )
    save_watch_post(
        out,
        {"channel": "py", "link": "https://t.me/py/1", "title": "Python dev"},
    )
    d = client.get("/api/scout").json()
    assert {(x["kind"], x["name"]) for x in d["items"]} == {
        ("company", "Acme"),
        ("post", "Python dev"),
    }
    assert d["today"] == {"company": 1, "channel": 0, "post": 1}


def test_link_menu_shows_last_form_with_answers_and_older_outcomes(client):
    from backend.api import context
    from backend.jobs.job import Job
    from backend.platforms.linkedin.form_memory import FormMemory, save_form

    ctx = context.get_ctx()
    old = Job(role="Go", company="Old", link="https://l/1", source="linkedin")
    old.external_id = "1"
    ctx.applied_log.record(old, "", "", "applied", 8, [])
    new = Job(role="Python", company="Acme", link="https://l/2")
    save_form(
        ctx.output_folder, new, "need_answer", {"City": "Oslo"}, ["Visa"]
    )
    save_form(ctx.output_folder, old, "no_button", {}, [])  # до вопросов нет
    FormMemory(ctx.output_folder).unknown(
        {"label": "Visa", "kind": "text", "options": []}, "Acme"
    )
    d = client.get("/api/linkedin/agent").json()
    assert [(f["company"], f["state"]) for f in d["forms"]] == [
        ("Acme", "need_answer"),
        ("Old", "sent"),
    ]
    assert d["forms"][0]["answers"] == {"City": "Oslo"}
    assert d["questions"][0]["question"] == "Visa"


def test_companies_letters_feed_reads_campaigns_without_sending(
    client, tmp_path
):
    from backend.api import context
    from backend.outreach.campaign import CampaignStore

    out = context.get_ctx().output_folder
    store = CampaignStore(out)
    cid = store.create(
        "Тест",
        [
            {"key": "k1", "email": "hr@a.com", "company": "A"},
            {"key": "k2", "email": "hr@b.com", "company": "B"},
        ],
    )
    store.update_item(
        cid, "hr@a.com", status="sent", sent_at="2026-12-23T10:00:00+03:00"
    )
    store.update_item(cid, "hr@b.com", status="draft")
    d = client.get("/api/companies/letters").json()
    assert [(r["company"], r["status"]) for r in d["items"]] == [
        ("B", "draft"),
        ("A", "sent"),
    ]
    assert d["items"][0]["code"] == "" and d["counts"]["draft"] == 1
    assert (
        d["waiting"] == 1
        and d["working"] == ""
        and d["mail_ok"] is False
        and d["started"] is False
    )
    assert set(d["today"]) == {"sent", "limit", "can_send", "reason"}


def test_companies_letters_come_by_stage_newest_first(client):
    from backend.api import context
    from backend.contacts.drafts import DraftStore
    from backend.outreach.campaign import CampaignStore

    out = context.get_ctx().output_folder
    store = CampaignStore(out)
    people = [
        {"key": f"k{i}", "email": f"hr@{i}.com", "company": f"C{i}"}
        for i in range(4)
    ]
    cid = store.create("Тест", people)
    store.update_item(
        cid, "hr@0.com", status="sent", sent_at="2026-12-01T10:00:00+03:00"
    )
    store.update_item(
        cid, "hr@1.com", status="sent", sent_at="2026-11-01T10:00:00+03:00"
    )
    follow = DraftStore(out / drafts.HR_DRAFTS_FILE).add(
        "hr@2.com", "Напоминаю", "follow_up", "", channel="email"
    )
    store.update_item(
        cid,
        "hr@2.com",
        status="sent",
        sent_at="2026-12-10T10:00:00+03:00",
        follow_up_code=follow,
    )
    store.update_item(
        cid, "hr@3.com", status="bounced", sent_at="2026-12-05T10:00:00+03:00"
    )
    d = client.get("/api/companies/letters").json()
    # журнал — по дате, новые сверху, возвраты среди ушедших на свой день
    assert [(r["company"], r["status"]) for r in d["items"]] == [
        ("C2", "sent"),
        ("C3", "bounced"),
        ("C0", "sent"),
        ("C1", "sent"),
    ]
    assert (
        d["items"][0]["follow_up"] == follow
        and d["items"][2]["follow_up"] == ""
    )
    assert (
        d["counts"]["sent"] == 3
        and d["counts"]["bounced"] == 1
        and d["counts"]["to_write"] == 0
        and d["to_write"] == []
    )
    assert [
        r["company"]
        for r in client.get("/api/companies/letters?sent=1").json()["items"]
    ] == [
        "C2",
        "C3",
    ]  # страница: самые свежие


def test_site_search_also_fills_missing_emails(monkeypatch):
    import threading

    from backend.scheduling import runner

    calls = []
    monkeypatch.setattr(
        runner, "discover_companies", lambda *a, **k: calls.append("discover")
    )
    monkeypatch.setattr(
        runner, "search_direct", lambda *a, **k: calls.append("search")
    )
    monkeypatch.setattr(
        runner, "fill_missing_emails", lambda params: calls.append("emails")
    )
    source = dict(runner.ALL_SOURCES)["direct"]
    source({}, "key")
    assert calls == ["discover", "search", "emails"]
    stopped = threading.Event()
    stopped.set()
    source({}, "key", stop_event=stopped)
    assert calls == ["discover", "search", "emails", "discover", "search"]


def test_web_channels_save_into_their_own_block_and_switch_the_scan_on(client):
    from backend.api import context

    res = client.post(
        "/api/settings/telegram",
        json={
            "web_channels": [
                "@back_rabota",
                "https://t.me/ai_rabota",
                "back_rabota",
            ]
        },
    ).json()
    assert res["web_channels"] == ["back_rabota", "ai_rabota"]
    ctx = context.get_ctx()
    assert ctx.config["telegram_web"]["schedule_enabled"] is True
    assert (
        client.post(
            "/api/settings/telegram", json={"web_channels": []}
        ).json()["web_channels"]
        == []
    )
    assert (
        context.get_ctx().config["telegram_web"]["schedule_enabled"] is False
    )  # пустой список — не читаем


def test_status_tells_which_platform_is_on_turn(client):
    from types import SimpleNamespace

    from backend.api import context

    ctx = context.get_ctx()
    assert client.get("/api/status").json()["now"] is None
    alive = SimpleNamespace(is_alive=lambda: True)
    old = ctx.scheduler_thread, ctx.scheduler
    try:
        ctx.scheduler_thread = alive
        ctx.scheduler = SimpleNamespace(
            current={
                "source": "linkedin",
                "since": "2026-12-24T10:00:00",
                "cycle": True,
            },
            paused=False,
            last_turn="linkedin",
            due_sources=lambda by_time: ["getmatch", "linkedin", "avito"],
        )
        assert client.get("/api/status").json()["now"] == {
            "source": "linkedin",
            "since": "2026-12-24T10:00:00",
            "cycle": True,
        }
        assert client.get("/api/status").json()["cycle_next"] == {
            "source": "avito",  # следующая по кругу, а не первая в списке
            "at": None,
        }
    finally:
        ctx.scheduler_thread, ctx.scheduler = old


def test_starting_another_platform_stops_the_current_one(client, monkeypatch):
    import threading

    from backend.api.routers import runs

    log, finish = [], threading.Event()

    def run(names, *args, on_source_start, stop_event, **kwargs):
        on_source_start(names[0])
        log.append(("start", names[0]))
        stop_event.wait(5)
        finish.wait(5)  # начатый отклик дописывается
        log.append(("end", names[0]))

    monkeypatch.setattr(runs, "run_selected_sources", run)
    ctx = context.get_ctx()
    start = lambda n: client.post("/api/run-now", json={"sources": [n]}).json()
    assert start("avito")["stopped"] == []
    first = ctx.run_now_thread
    assert start("geekjob")["stopped"] == ["avito"]
    # новая уже идёт, хотя прежняя ещё дописывает отклик
    assert (
        client.get("/api/run-now/status").json()["current_source"] == "geekjob"
    )
    assert runs._ready(ctx, "avito") is False
    start("avito")  # назад на первую: ждёт, пока та освободит браузер
    again = ctx.run_now_thread
    assert ("start", "avito") not in log[1:]
    finish.set()
    first.join(5)
    status = client.get("/api/run-now/status").json()
    assert status["running"] and status["current_source"] == "avito"
    client.post("/api/run-now/stop")
    again.join(5)
    assert log.count(("start", "avito")) == 2
    assert runs._ready(ctx, "avito") is None


def test_status_shows_hh_turn_and_who_is_in_the_circle(client, monkeypatch):
    from backend.api import context

    folder = context.user_data_folder() / "hh"
    schedule_module.save(
        folder, {**schedule_module.load(folder), "apply": True}
    )
    body = client.get("/api/status").json()
    assert (
        body["cycle_sources"][0] == "headhunter"
    )  # hh — по флагу своего расписания
    assert set(body["cycle_sources"]) <= set(cycle_service.CYCLE_ORDER)

    monkeypatch.setattr(
        headhunter_service.hh_session,
        "status",
        lambda _d, since=0: {"stage": "search"},
    )
    assert client.get("/api/status").json()["now"] == {
        "source": "headhunter",
        "since": None,
        "cycle": False,
    }
