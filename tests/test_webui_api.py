import tempfile
import threading
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from src.webui import api


def _make_data_folder(tmp: str) -> Path:
    data_folder = Path(tmp) / "data_folder"
    data_folder.mkdir()
    (data_folder / "secrets.yaml").write_text(
        "llm_api_key: 'sk-test'\n", encoding="utf-8"
    )
    (data_folder / "work_preferences.yaml").write_text(
        "remote: true\n"
        "experience_level:\n"
        "  internship: false\n"
        "  entry: true\n"
        "  associate: true\n"
        "  mid_senior_level: true\n"
        "  director: false\n"
        "  executive: false\n"
        "job_types:\n"
        "  full_time: true\n"
        "  contract: false\n"
        "  part_time: false\n"
        "  temporary: false\n"
        "  internship: false\n"
        "  other: false\n"
        "  volunteer: false\n"
        "date:\n"
        "  all_time: false\n"
        "  month: false\n"
        "  week: false\n"
        "  24_hours: true\n"
        "positions: []\n"
        "locations: []\n"
        "distance: 10\n"
        "\n"
        "headhunter:\n"
        "  auto_apply: false\n"
        "  schedule_enabled: false\n"
        "  interval_hours: 3\n"
        "\n"
        "telegram:\n"
        "  channels: []\n"
        "  intro_message_template: >-\n"
        "    Исходное сообщение для {role}.\n"
        "    Продолжение шаблона.\n",
        encoding="utf-8",
    )
    return data_folder


@pytest.fixture
def client():
    with tempfile.TemporaryDirectory() as tmp:
        data_folder = _make_data_folder(tmp)
        api.set_data_folder(data_folder)
        yield TestClient(api.app)
        api.set_data_folder(Path("data_folder"))


def test_resume_routing_settings_round_trip_and_reject_escape(client):
    data_folder = api._data_folder
    (data_folder / "resume.pdf").write_bytes(b"%PDF-1.4 fake")
    (data_folder / "resume_linkedin.pdf").write_bytes(b"%PDF-1.4 fake")
    (data_folder / "telegram").mkdir()
    (data_folder / "telegram" / "backend_ru.pdf").write_bytes(b"%PDF-1.4 fake")
    (data_folder / "telegram" / "backend_en.pdf").write_bytes(b"%PDF-1.4 fake")

    response = client.put(
        "/api/resumes/routing",
        json={
            "email_ru": "resume.pdf",
            "email_en": "resume_linkedin.pdf",
            "telegram_ru": "telegram/backend_ru.pdf",
            "telegram_en": "telegram/backend_en.pdf",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["routing"] == {
        "email_ru": "resume.pdf",
        "email_en": "resume_linkedin.pdf",
        "telegram_ru": "telegram/backend_ru.pdf",
        "telegram_en": "telegram/backend_en.pdf",
    }
    assert {item["value"] for item in body["available"]} == {
        "resume.pdf",
        "resume_linkedin.pdf",
        "telegram/backend_ru.pdf",
        "telegram/backend_en.pdf",
    }
    persisted = api._data_folder.joinpath("work_preferences.yaml").read_text(
        encoding="utf-8"
    )
    assert "resume_routing:" in persisted
    assert "telegram_ru: 'telegram/backend_ru.pdf'" in persisted

    response = client.put(
        "/api/resumes/routing",
        json={
            "email_ru": "../outside.pdf",
            "email_en": "resume_linkedin.pdf",
            "telegram_ru": "telegram/backend_ru.pdf",
            "telegram_en": "telegram/backend_en.pdf",
        },
    )
    assert response.status_code == 400


def test_resumes_endpoint_exposes_effective_language_routes(client):
    data_folder = api._data_folder
    (data_folder / "resume.pdf").write_bytes(b"%PDF-1.4 fake")
    (data_folder / "resume_linkedin.pdf").write_bytes(b"%PDF-1.4 fake")
    (data_folder / "telegram").mkdir()
    (data_folder / "telegram" / "backend_ru.pdf").write_bytes(b"%PDF-1.4 fake")
    (data_folder / "telegram" / "backend_en.pdf").write_bytes(b"%PDF-1.4 fake")

    body = client.get("/api/resumes").json()

    assert body["routing"] == {
        "email_ru": "resume.pdf",
        "email_en": "resume_linkedin.pdf",
        "telegram_ru": "telegram/backend_ru.pdf",
        "telegram_en": "telegram/backend_en.pdf",
    }


def test_stats_empty_log_returns_zeros(client):
    response = client.get("/api/stats")
    assert response.json() == {
        "day": 0,
        "week": 0,
        "month": 0,
        "prev_day": 0,
        "prev_week": 0,
        "prev_month": 0,
        "daily": [0] * 30,
    }


def test_stats_daily_counts_last_30_days(client):
    import json
    from datetime import datetime, timedelta

    ctx = api.get_ctx()
    now = datetime.now().astimezone()
    base = {"company": "C", "title": "T", "link": "", "source": "hh"}
    ctx.applied_log.path.write_text(
        json.dumps(
            {
                "applications": [
                    {
                        **base,
                        "external_id": "1",
                        "status": "applied",
                        "applied_at": now.isoformat(),
                    },
                    {
                        **base,
                        "external_id": "2",
                        "status": "applied",
                        "applied_at": (now - timedelta(days=2)).isoformat(),
                    },
                    {
                        **base,
                        "external_id": "3",
                        "status": "skipped_low_fit",
                        "applied_at": now.isoformat(),
                    },
                    {
                        **base,
                        "external_id": "4",
                        "status": "applied",
                        "applied_at": (now - timedelta(days=40)).isoformat(),
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    daily = client.get("/api/stats").json()["daily"]
    assert len(daily) == 30
    assert daily[-1] == 1
    assert daily[-3] == 1
    assert sum(daily) == 2


def test_settings_update_rejects_unknown_source(client):
    response = client.post("/api/settings", json={"source": "not_a_real_source"})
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


def test_blacklist_candidates_empty_with_no_history(client):
    response = client.get("/api/analytics/blacklist-candidates")
    assert response.json() == []


def test_logs_endpoint_reports_disabled_file_logging(client):
    # LOG_TO_FILE — True по умолчанию (иначе /api/logs в интерфейсе
    # всегда пуст, файл log/app.log никто не создаёт) — здесь явно
    # патчим на False, чтобы проверить именно ветку "выключено",
    # независимо от глобального дефолта.
    with patch("src.webui.api.LOG_TO_FILE", False):
        response = client.get("/api/logs")
    body = response.json()
    assert body["lines"] == []
    assert body["note"] is not None


def test_daemon_start_and_stop(client):
    start = client.post("/api/daemon/start")
    assert start.json() == {"running": True}

    status = client.get("/api/status").json()
    assert status["daemon_running"] is True

    stop = client.post("/api/daemon/stop")
    assert stop.json() == {"running": False}


def test_generate_styles_returns_style_names(client):
    response = client.get("/api/generate/styles")
    assert response.status_code == 200
    assert "Default" in response.json()


def test_generate_styles_ats_report_flags_known_risky_style(client):
    response = client.get("/api/generate/styles/ats-report")
    assert response.status_code == 200
    body = response.json()
    assert "Clean Blue" in body
    assert body["Clean Blue"]  # известно, что двухколоночный .entry
    assert isinstance(body["Modern Grey"], list)


def test_generate_resume_tailored_requires_job_url(client):
    response = client.post("/api/generate/resume-tailored", json={})
    assert response.status_code == 400


def test_generate_unknown_kind_is_404(client):
    response = client.post("/api/generate/not-a-kind", json={})
    assert response.status_code == 404


def test_generate_resume_runs_and_reports_status(client):
    release = threading.Event()
    calls = []

    def fake_create_resume_pdf(config, llm_api_key, style_name=None):
        calls.append(style_name)
        release.wait(timeout=5)
        return Path("/tmp/resume_base.pdf")

    with patch(
        "src.webui.api._create_resume_pdf",
        side_effect=fake_create_resume_pdf,
    ):
        response = client.post("/api/generate/resume", json={"style_name": "Default"})
        assert response.status_code == 200

        status = client.get("/api/generate/status").json()
        assert status["running"] is True

        conflict = client.post("/api/generate/resume", json={})
        assert conflict.status_code == 409

        release.set()

    for _ in range(50):
        if not client.get("/api/generate/status").json()["running"]:
            break
        time.sleep(0.05)
    assert calls == ["Default"]
    final = client.get("/api/generate/status").json()
    assert final["ready"] is True
    assert final["path"] == "/tmp/resume_base.pdf"


def test_generate_reports_error_from_generator(client):
    def fake_create_resume_pdf(config, llm_api_key, style_name=None):
        raise RuntimeError("Selenium boom")

    with patch(
        "src.webui.api._create_resume_pdf",
        side_effect=fake_create_resume_pdf,
    ):
        client.post("/api/generate/resume", json={})
        for _ in range(50):
            if not client.get("/api/generate/status").json()["running"]:
                break
            time.sleep(0.05)
    final = client.get("/api/generate/status").json()
    assert final["error"] == "Selenium boom"


def test_generate_download_without_result_is_404(client):
    response = client.get("/api/generate/download")
    assert response.status_code == 404


def test_generate_resume_audit_without_job_url_is_general(client):
    """Без ссылки — общая проверка под должности из «Что ищу» (раньше 400);
    резюме и письму под вакансию ссылка по-прежнему нужна."""
    calls = []
    with patch(
        "src.webui.api._create_resume_audit",
        side_effect=lambda config, key, job_url=None: calls.append(job_url)
        or {"audit": "общая"},
    ):
        response = client.post("/api/generate/resume-audit", json={})
        assert response.status_code == 200
        for _ in range(50):
            if not client.get("/api/generate/status").json()["running"]:
                break
            time.sleep(0.05)
    assert calls == [""]
    assert client.get("/api/generate/status").json()["result"] == {"audit": "общая"}
    tailored = client.post("/api/generate/resume-tailored", json={})
    assert tailored.status_code == 400


def test_generate_resume_audit_runs_and_reports_result(client):
    audit_result = {
        "audit": "audit text",
        "ats_hiring_manager": "ats/hm text",
        "rewritten_experience": "rewritten text",
    }

    def fake_create_resume_audit(config, llm_api_key, job_url=None):
        return audit_result

    with patch(
        "src.webui.api._create_resume_audit",
        side_effect=fake_create_resume_audit,
    ):
        response = client.post(
            "/api/generate/resume-audit",
            json={"job_url": "https://example.com/job/1"},
        )
        assert response.status_code == 200

        for _ in range(50):
            if not client.get("/api/generate/status").json()["running"]:
                break
            time.sleep(0.05)

    final = client.get("/api/generate/status").json()
    assert final["ready"] is True
    assert final["result"] == audit_result
    assert "path" not in final


def test_usage_endpoint_reports_zero_when_no_calls_made(client):
    response = client.get("/api/usage")
    assert response.status_code == 200
    assert response.json()["today_tokens"] == 0


def test_refresh_plain_text_resume_endpoint(client):
    with patch(
        "src.webui.api._refresh_plain_text",
        return_value=Path("/tmp/plain_text_resume.yaml"),
    ):
        response = client.post("/api/resume/refresh-plain-text")

    assert response.status_code == 200
    assert response.json()["refreshed"] is True


def test_refresh_plain_text_resume_endpoint_missing_pdf(client):
    with patch(
        "src.webui.api._refresh_plain_text",
        side_effect=FileNotFoundError("no resume.pdf"),
    ):
        response = client.post("/api/resume/refresh-plain-text")

    assert response.status_code == 400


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
    assert client.get("/api/settings/search").json()["apply_once_at_company"] is False
    body = client.post(
        "/api/settings/search", json={"apply_once_at_company": True}
    ).json()
    assert body["apply_once_at_company"] is True
    assert api.get_ctx().config["apply_once_at_company"] is True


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
    assert response.json()["intro_message_template"] == "Новое сообщение для {role}"

    follow_up = client.get("/api/settings/telegram")
    assert follow_up.json()["channels"] == ["chan_one", "chan_two"]
    assert follow_up.json()["intro_message_template"] == "Новое сообщение для {role}"


def test_post_telegram_settings_rejects_invalid_channel_without_saving(client):
    config_file = api._data_folder / "work_preferences.yaml"
    original = config_file.read_text(encoding="utf-8")

    response = client.post(
        "/api/settings/telegram",
        json={"channels": ["not a public channel!"]},
    )

    assert response.status_code == 422
    assert config_file.read_text(encoding="utf-8") == original


def test_post_generate_positions_saves_inferred_list(client):
    with patch(
        "src.webui.api._generate_positions",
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
        "src.webui.api._generate_positions",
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
        api.set_data_folder(data_folder)
        try:
            fresh_client = TestClient(api.app)
            response = fresh_client.get("/api/setup/status")
            assert response.json() == {"needs_setup": True}
        finally:
            api.set_data_folder(Path("data_folder"))


def test_other_endpoints_return_428_when_data_folder_missing():
    with tempfile.TemporaryDirectory() as tmp:
        data_folder = Path(tmp) / "data_folder"
        api.set_data_folder(data_folder)
        try:
            fresh_client = TestClient(api.app)
            response = fresh_client.get("/api/status")
            assert response.status_code == 428
        finally:
            api.set_data_folder(Path("data_folder"))


def test_setup_init_creates_data_folder_and_becomes_ready():
    with tempfile.TemporaryDirectory() as tmp:
        data_folder = Path(tmp) / "data_folder"
        api.set_data_folder(data_folder)
        try:
            fresh_client = TestClient(api.app)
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

            secrets_text = (data_folder / "secrets.yaml").read_text(encoding="utf-8")
            assert "llm_api_key: 'sk-web-wizard'" in secrets_text
        finally:
            api.set_data_folder(Path("data_folder"))


def test_get_limits_settings_defaults_to_config_values(client):
    from config import DAILY_APPLICATION_LIMIT

    response = client.get("/api/settings/limits")
    assert response.status_code == 200
    assert response.json()["daily_application_limit"] == (DAILY_APPLICATION_LIMIT)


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
    response = client.post("/api/settings/limits", json={"job_max_applications": 0})
    assert response.status_code == 400


def test_post_limits_settings_partial_update_leaves_others_unchanged(
    client,
):
    client.post("/api/settings/limits", json={"daily_application_limit": 25})
    response = client.post("/api/settings/limits", json={"job_max_applications": 7})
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
    response = client.post("/api/settings/limits", json={"llm_daily_cost_alert_usd": 0})
    assert response.status_code == 400


def test_hh_schedule_letter_style_is_shared_with_other_platforms(client):
    """Стиль письма выбирается один раз: письма hh не должны расходиться
    с откликами на остальных площадках (limits.cover_letter_style)."""
    response = client.post(
        "/api/hh/schedule", json={"params": {"letter_style": "classic"}}
    )
    assert response.status_code == 200
    assert client.get("/api/settings/limits").json()["cover_letter_style"] == "classic"


def test_invalid_limits_do_not_save_shared_prompt(client):
    assert client.post("/api/settings/limits", json={"cover_letter_prompt": "Исходный"}).status_code == 200
    for invalid in (
        {"cover_letter_style": "invalid"},
        {"job_min_score": 11},
        {"job_min_score": 9, "job_suitability_score": 1},
        {"application_retention_days": -1},
    ):
        response = client.post("/api/settings/limits", json={"cover_letter_prompt": "Новый", **invalid})
        assert response.status_code == 400
        assert client.get("/api/settings/limits").json()["cover_letter_prompt"] == "Исходный"
        assert client.get("/api/hh/schedule").json()["params"]["letter_prompt"] == "Исходный"


def test_shared_cover_letter_prompt_round_trip(client):
    prompt = "Пиши кратко\nУпомяни {Python}"
    response = client.post("/api/settings/limits", json={"cover_letter_prompt": prompt})
    assert response.status_code == 200
    assert client.get("/api/settings/limits").json()["cover_letter_prompt"] == prompt
    schedule = client.get("/api/hh/schedule").json()
    assert schedule["params"]["letter_prompt"] == prompt
    response = client.post("/api/hh/schedule", json={"params": {"letter_prompt": "Другой стиль"}})
    assert response.status_code == 200
    assert client.get("/api/settings/limits").json()["cover_letter_prompt"] == "Другой стиль"


def test_hh_ai_chain_detects_providers_and_orders_them(client, monkeypatch):
    from src.hh_engine import ai_config

    monkeypatch.setattr(ai_config, "_check_key", lambda *a, **k: None)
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

    body = client.post("/api/hh/ai/primary", json={"provider": "groq"}).json()
    assert body["chain"] == ["groq", "gemini"]
    assert body["provider"] == "groq"

    body = client.post(
        "/api/hh/ai/chain", json={"provider": "gemini", "enabled": False}
    ).json()
    assert body["chain"] == ["groq"]
    # последнюю сеть выключить нельзя, а включить сеть без ключа — тоже
    assert (
        client.post(
            "/api/hh/ai/chain", json={"provider": "groq", "enabled": False}
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/hh/ai/chain", json={"provider": "claude", "enabled": True}
        ).status_code
        == 400
    )


def test_hh_schedule_shows_config_style_when_schedule_has_no_choice(client):
    """В schedule.json прошлых версий ключа нет — интерфейс обязан
    показать действующий стиль, а не модель по умолчанию."""
    client.post("/api/settings/limits", json={"cover_letter_style": "memorable"})
    folder = api._data_folder / "hh"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "schedule.json").write_text(
        '{"apply": true, "params": {"per_day": 30}}', encoding="utf-8"
    )
    body = client.get("/api/hh/schedule").json()
    assert body["params"]["letter_style"] == "memorable"


def test_export_applied_log_returns_404_when_no_history(client):
    response = client.get("/api/export/applied-log")
    assert response.status_code == 404


def test_export_applied_log_downloads_json_backup(client):
    ctx = api.get_ctx()
    ctx.applied_log.path.parent.mkdir(parents=True, exist_ok=True)
    ctx.applied_log.path.write_text('{"applications": []}', encoding="utf-8")

    response = client.get("/api/export/applied-log")
    assert response.status_code == 200
    assert response.json() == {"applications": []}
    assert "applied_log_backup_" in response.headers["content-disposition"]


def test_get_llm_settings_defaults_to_config(client):
    response = client.get("/api/settings/llm")
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "openai"
    assert body["model"] == "gpt-4o-mini"
    assert "groq" in body["models"]
    assert body["api_key_previews"]["openai"]
    assert "sk-test" not in body["api_key_previews"]["openai"]


def test_get_llm_provider_status_empty_then_populated(client):
    response = client.get("/api/settings/llm/status")
    assert response.status_code == 200
    assert response.json() == {}

    from src.job_sources.llm_usage import record_provider_status

    output_folder = api.get_ctx().output_folder
    record_provider_status(output_folder, "groq", "openai/gpt-oss-120b", ok=True)
    record_provider_status(
        output_folder,
        "gemini",
        "gemini-3.6-flash",
        ok=False,
        error=Exception("429 rate limit"),
    )

    follow_up = client.get("/api/settings/llm/status")
    body = follow_up.json()
    assert body["groq"]["last_ok_model"] == "openai/gpt-oss-120b"
    assert body["gemini"]["last_error_kind"] == "rate_limit"


def test_post_llm_settings_switches_provider(client):
    response = client.post(
        "/api/settings/llm",
        json={"provider": "groq", "model": "openai/gpt-oss-120b"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "groq"
    assert body["model"] == "openai/gpt-oss-120b"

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


def test_post_llm_key_updates_secrets_and_masks_response(client):
    response = client.post(
        "/api/settings/llm-key",
        json={"provider": "groq", "api_key": "sk-brand-new-key-12345"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "groq"
    assert "sk-brand-new-key-12345" not in body["api_key_preview"]
    assert body["api_key_preview"].startswith("sk-b")

    secrets_text = api.get_ctx().secrets_file.read_text(encoding="utf-8")
    assert "sk-brand-new-key-12345" in secrets_text
    assert "llm_api_keys" in secrets_text

    follow_up = client.get("/api/settings/llm")
    assert follow_up.json()["api_key_previews"]["groq"].startswith("sk-b")


def test_post_llm_key_rejects_empty_key(client):
    response = client.post(
        "/api/settings/llm-key", json={"provider": "groq", "api_key": "   "}
    )
    assert response.status_code == 400


def test_post_llm_key_rejects_unknown_provider(client):
    response = client.post(
        "/api/settings/llm-key",
        json={"provider": "not-a-real-provider", "api_key": "sk-x"},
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


def test_telegram_send_resume_picks_language_by_conversation(
    client, monkeypatch  # noqa: F811
):
    from src.job_sources.telegram_conversations import TelegramConversations

    ctx = api.get_ctx()
    _with_telegram_creds(ctx)
    data_folder = ctx.config["dataFolder"]
    (data_folder / "resume.pdf").write_bytes(b"%PDF-ru")
    (data_folder / "resume_linkedin.pdf").write_bytes(b"%PDF-en")

    conv_path = ctx.output_folder / "telegram_conversations.json"
    TelegramConversations(conv_path).record_outbound(
        "intl_hr", "Hi! Thanks for reaching out about the role."
    )
    TelegramConversations(conv_path).record_outbound(
        "ru_hr", "Здравствуйте! Увидел вакансию, буду рад пообщаться."
    )

    _FakeTelegramClient.sent = []
    monkeypatch.setattr(api, "TelegramSourceClient", _FakeTelegramClient)

    assert (
        client.post("/api/telegram/conversations/intl_hr/send-resume").status_code
        == 200
    )
    assert (
        client.post("/api/telegram/conversations/ru_hr/send-resume").status_code == 200
    )
    assert _FakeTelegramClient.sent == [
        ("intl_hr", "resume_linkedin.pdf"),
        ("ru_hr", "resume.pdf"),
    ]


def test_telegram_send_resume_404s_with_clear_message_when_no_resume(
    client, monkeypatch  # noqa: F811
):
    ctx = api.get_ctx()  # data_folder from the fixture has no resume.pdf
    _with_telegram_creds(ctx)
    _FakeTelegramClient.sent = []
    monkeypatch.setattr(api, "TelegramSourceClient", _FakeTelegramClient)

    res = client.post("/api/telegram/conversations/someone/send-resume")
    assert res.status_code == 400
    assert "резюме" in res.json()["detail"].lower()
    assert _FakeTelegramClient.sent == []


def test_inbox_lists_manual_stage_without_platform_state(client):
    """Этап «интервью», поставленный руками для отклика без статуса
    переговоров с площадки (LinkedIn), раньше ронял /api/inbox."""
    import json
    from datetime import datetime

    ctx = api.get_ctx()
    now = datetime.now().astimezone().isoformat()
    ctx.applied_log.path.write_text(
        json.dumps(
            {
                "applications": [
                    {
                        "source": "linkedin",
                        "external_id": "1",
                        "company": "Acme",
                        "title": "Dev",
                        "link": "https://x/1",
                        "status": "applied",
                        "applied_at": now,
                        "stage": "interview",
                        "stage_at": now,
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    response = client.get("/api/inbox")
    assert response.status_code == 200
    item = response.json()[0]
    assert item["stage"] == "interview"
    assert item["text"] == ""


def test_hh_today_reads_schedule_limit_and_todays_sent(client):
    """Карточка «Сегодня»: остаток = лимит из расписания минус отклики
    на hh со статусом applied за сегодня (остальные площадки и статусы
    не считаются)."""
    import json
    from datetime import datetime, timedelta

    ctx = api.get_ctx()
    hh_dir = api._data_folder / "hh"
    hh_dir.mkdir(parents=True)
    (hh_dir / "schedule.json").write_text(
        json.dumps({"per_day": 30}), encoding="utf-8"
    )
    now = datetime.now().astimezone()
    ctx.applied_log.path.write_text(
        json.dumps(
            {
                "applications": [
                    {"source": "headhunter", "status": "applied", "applied_at": now.isoformat()},
                    {"source": "headhunter", "status": "applied", "applied_at": now.isoformat()},
                    {
                        "source": "headhunter",
                        "status": "applied",
                        "applied_at": (now - timedelta(days=1)).isoformat(),
                    },
                    {"source": "linkedin", "status": "applied", "applied_at": now.isoformat()},
                    {"source": "headhunter", "status": "skipped_low_fit", "applied_at": now.isoformat()},
                ]
            }
        ),
        encoding="utf-8",
    )
    response = client.get("/api/hh/today")
    assert response.status_code == 200
    assert response.json() == {"limit": 30, "sent": 2, "left": 28}
