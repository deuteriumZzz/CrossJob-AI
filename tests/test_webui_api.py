from datetime import datetime, timedelta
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


def test_generate_download_without_result_is_404(client):
    response = client.get("/api/generate/download")
    assert response.status_code == 404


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


def test_letter_settings_are_shared_with_hh(client):
    """Контакты, сохранённые раньше только для hh, видны в «Общих», а
    сохранение в «Общих» доходит до hh."""
    client.post("/api/hh/schedule", json={"params": {"letter_contacts": "Телеграм: @old"}})
    assert client.get("/api/settings/limits").json()["cover_letter_contacts"] == "Телеграм: @old"
    response = client.post("/api/settings/limits", json={"cover_letter_tone": "lively", "cover_letter_mode": "own", "cover_letter_own": "Мой текст"})
    assert response.status_code == 200
    params = client.get("/api/hh/schedule").json()["params"]
    assert (params["letter_tone"], params["letter_mode"], params["letter_own"]) == ("lively", "own", "Мой текст")


def test_analytics_counts_funnel_platforms_and_screened(client):
    import json
    from datetime import datetime, timedelta

    ctx = api.get_ctx()
    now = datetime.now().astimezone()
    row = lambda i, **kw: {"company": "C", "title": "T", "link": "", "source": "headhunter", "external_id": str(i),
                           "status": "applied", "applied_at": now.isoformat(), "score": 8, **kw}
    apps = [
        row(1, last_known_state="Приглашение на интервью"),
        row(2, last_known_state="Отказ"),
        row(3, last_known_state="Просмотрен"),
        row(4, source="linkedin"),
        row(5, status="skipped_low_fit"),
        row(6, applied_at=(now - timedelta(days=10)).isoformat()),  # прошлая неделя
        row(7, source="retired_board"),  # снятая площадка — в цифры не идёт
    ]
    ctx.applied_log.path.write_text(json.dumps({"applications": apps}), encoding="utf-8")

    week = client.get("/api/analytics?period=week").json()
    assert week["kpi"] == {"sent": 4, "prev_sent": 1, "replied": 2, "invited": 1, "rejected": 1, "screened": 1}
    assert [f["n"] for f in week["funnel"]] == [4, 3, 2, 1, 0]
    assert [(p["id"], p["sent"], p["replied"]) for p in week["platforms"]] == [("headhunter", 3, 2), ("linkedin", 1, 0)]
    assert week["screened"] == [{"reason": "Не подошло по смыслу", "count": 1}]
    assert len(week["timeline"]) == 7 and week["timeline"][-1]["sent"] == 4
    assert client.get("/api/analytics?period=all").json()["kpi"]["sent"] == 5


def test_companies_overview_shows_readiness_and_agent_work(client):
    body = client.get("/api/companies/overview").json()
    assert [r["key"] for r in body["ready"]] == ["mail", "resume", "profile", "search"]
    assert body["ready"][0]["ok"] is False  # почты в чистой папке нет — агент просит подключить
    assert body["flow"]["forms"] == {} and body["flow"]["letters"] == {"sent": 0, "replied": 0, "drafts": 0}
    assert body["running"] is False and body["mode"]["form_mode"] in ("me", "sure", "agent")


def test_companies_overview_counts_only_site_forms(client):
    from src.direct.forms_agent import FormStore
    from src.webui import api

    store = FormStore(api.get_ctx().output_folder)
    store.add_chat("https://forms.yandex.ru/u/1", "A", "Python", "123")  # из чата hh — ведётся в «Общении»
    store.set("https://acme.com/jobs/apply", company="Acme", state="gone", answers={"Имя": "Я"})
    assert client.get("/api/companies/overview").json()["flow"]["forms"] == {"gone": 1}


def test_mail_check_saves_only_after_both_logins_pass(client, monkeypatch):
    from src.direct import email_channel

    monkeypatch.setattr(email_channel, "check_login", lambda c: {"smtp": "", "imap": "auth" if c["app_password"] == "bad" else ""})
    bad = client.post("/api/mail/check", json={"address": "me@gmail.com", "app_password": "bad"}).json()
    assert bad["ok"] is False and bad["steps"][1]["error"].startswith("Gmail не принял пароль")
    assert client.get("/api/settings/outreach").json()["email_connected"] is False  # неверный — не сохранён

    good = client.post("/api/mail/check", json={"address": "me@gmail.com", "app_password": "abcd efgh ijkl mnop"}).json()
    assert good["ok"] is True and [s["key"] for s in good["steps"]] == ["smtp", "imap"]
    assert client.get("/api/settings/outreach").json()["email_connected"] is True
    assert client.post("/api/mail/check", json={}).json()["ok"] is True  # повторная проверка — по сохранённым
    assert client.post("/api/mail/check", json={"address": "нет"}).status_code == 400


def test_reply_check_runs_once_on_demand_and_hourly_from_the_mail_ticker(client, monkeypatch):
    from src.webui import api
    from src.direct import email_channel

    assert client.post("/api/mail/replies/check").status_code == 400  # без почты проверять нечего
    monkeypatch.setattr(email_channel, "check_login", lambda c: {"smtp": "", "imap": ""})
    client.post("/api/mail/check", json={"address": "me@gmail.com", "app_password": "abcd efgh ijkl mnop"})
    calls = []
    monkeypatch.setattr(api, "_check_email_replies", lambda params, key: calls.append(1))
    ctx = api.get_ctx()
    assert api._reply_check_due(ctx) is False  # раз в час не включено — тикер молчит
    started = client.post("/api/mail/replies/check").json()
    api._REPLY_CHECK["thread"].join(5)
    assert started["started"] is True and calls == [1]
    state = client.get("/api/companies/overview").json()["replies"]
    assert state["last_run"] and state["running"] is False and state["error"] is None

    client.post("/api/settings", json={"source": "check_email_replies", "schedule_enabled": True, "interval_hours": 1})
    ctx.reload_config()
    assert api._reply_check_due(ctx) is False  # только что проверили — следующая через час
    api.record_run_result(ctx.output_folder, "check_email_replies", "ok", datetime.now() - timedelta(minutes=1), datetime.now())
    assert api._reply_check_due(ctx) is True


def test_agent_tree_branches_come_from_real_state(client):
    branches = client.get("/api/agent/journal").json()["branches"]
    assert [b["key"] for b in branches] == ["bot", "search", "form", "mail"]
    # в чистой папке ничего не запущено и не включено — ни одного огонька
    assert {b["state"] for b in branches} == {"off"}
    assert branches[3]["text"] == "Почта не подключена"


def test_companies_letters_feed_reads_campaigns_without_sending(client, tmp_path):
    from src.direct.campaign import CampaignStore
    from src.webui import api

    out = api.get_ctx().output_folder
    store = CampaignStore(out)
    cid = store.create("Тест", [{"key": "k1", "email": "hr@a.com", "company": "A"}, {"key": "k2", "email": "hr@b.com", "company": "B"}])
    store.update_item(cid, "hr@a.com", status="sent", sent_at="2026-12-23T10:00:00+03:00")
    store.update_item(cid, "hr@b.com", status="draft")
    d = client.get("/api/companies/letters").json()
    assert [(r["company"], r["status"]) for r in d["items"]] == [("B", "draft"), ("A", "sent")]
    assert d["items"][0]["code"] == "" and d["counts"]["draft"] == 1
    assert d["waiting"] == 1 and d["working"] == "" and d["mail_ok"] is False and d["started"] is False
    assert set(d["today"]) == {"sent", "limit", "can_send", "reason"}


def test_companies_letters_come_by_stage_newest_first(client):
    from src.direct.campaign import CampaignStore
    from src.job_sources.hr_replies import DraftStore
    from src.webui import api

    out = api.get_ctx().output_folder
    store = CampaignStore(out)
    people = [{"key": f"k{i}", "email": f"hr@{i}.com", "company": f"C{i}"} for i in range(4)]
    cid = store.create("Тест", people)
    store.update_item(cid, "hr@0.com", status="sent", sent_at="2026-12-01T10:00:00+03:00")
    store.update_item(cid, "hr@1.com", status="sent", sent_at="2026-11-01T10:00:00+03:00")
    follow = DraftStore(out / api.HR_DRAFTS_FILE).add("hr@2.com", "Напоминаю", "follow_up", "", channel="email")
    store.update_item(cid, "hr@2.com", status="sent", sent_at="2026-12-10T10:00:00+03:00", follow_up_code=follow)
    store.update_item(cid, "hr@3.com", status="bounced", sent_at="2026-12-05T10:00:00+03:00")
    d = client.get("/api/companies/letters").json()
    # журнал — по дате, новые сверху, возвраты среди ушедших на свой день
    assert [(r["company"], r["status"]) for r in d["items"]] == [("C2", "sent"), ("C3", "bounced"), ("C0", "sent"), ("C1", "sent")]
    assert d["items"][0]["follow_up"] == follow and d["items"][2]["follow_up"] == ""
    assert d["counts"]["sent"] == 3 and d["counts"]["bounced"] == 1 and d["counts"]["to_write"] == 0 and d["to_write"] == []
    assert [r["company"] for r in client.get("/api/companies/letters?sent=1").json()["items"]] == ["C2", "C3"]  # страница: самые свежие


def test_site_search_runs_every_two_hours_from_the_mail_ticker_without_scheduler(client, monkeypatch):
    import main
    from src.webui import api

    ctx = api.get_ctx()
    client.post("/api/settings", json={"source": "direct", "schedule_enabled": True, "interval_hours": 2})
    ctx.reload_config()
    calls = []
    monkeypatch.setattr(main, "search_direct", lambda params, key: calls.append("search"))
    monkeypatch.setattr(main, "fill_missing_emails", lambda params: calls.append("emails"))
    assert api._bg_due(ctx, api.DIRECT) is True  # ни разу не искали
    assert api._start_direct(ctx) is True
    api._BG[api.DIRECT]["thread"].join(5)
    assert calls == ["search", "emails"] and api._bg_due(ctx, api.DIRECT) is False  # следующий — через 2 часа
    api.record_run_result(ctx.output_folder, "direct", "ok", datetime.now() - timedelta(minutes=1), datetime.now())
    assert api._bg_due(ctx, api.DIRECT) is True


def test_web_channels_save_into_their_own_block_and_switch_the_scan_on(client):
    from src.webui import api

    res = client.post("/api/settings/telegram", json={"web_channels": ["@back_rabota", "https://t.me/ai_rabota", "back_rabota"]}).json()
    assert res["web_channels"] == ["back_rabota", "ai_rabota"]
    ctx = api.get_ctx()
    assert ctx.config["telegram_web"]["schedule_enabled"] is True and api._bg_due(ctx, api.TG_WEB) is True
    assert client.post("/api/settings/telegram", json={"web_channels": []}).json()["web_channels"] == []
    assert api._bg_due(api.get_ctx(), api.TG_WEB) is False  # пустой список — не читаем


def test_status_tells_which_platform_is_on_turn(client):
    from types import SimpleNamespace

    from src.webui import api

    ctx = api.get_ctx()
    assert client.get("/api/status").json()["now"] is None
    alive = SimpleNamespace(is_alive=lambda: True)
    old = ctx.scheduler_thread, ctx.scheduler
    try:
        ctx.scheduler_thread = alive
        ctx.scheduler = SimpleNamespace(current={"source": "linkedin", "since": "2026-12-24T10:00:00", "cycle": True}, paused=False)
        assert client.get("/api/status").json()["now"] == {"source": "linkedin", "since": "2026-12-24T10:00:00", "cycle": True}
    finally:
        ctx.scheduler_thread, ctx.scheduler = old


def test_status_shows_hh_turn_and_who_is_in_the_circle(client, monkeypatch):
    from src.webui import api

    folder = api._data_folder / "hh"
    api.hh_schedule.save(folder, {**api.hh_schedule.load(folder), "apply": True})
    body = client.get("/api/status").json()
    assert body["cycle_sources"][0] == "headhunter"  # hh — по флагу своего расписания
    assert set(body["cycle_sources"]) <= set(api.CYCLE_ORDER)

    monkeypatch.setattr(api._hh, "status", lambda _d, since=0: {"stage": "search"})
    assert client.get("/api/status").json()["now"] == {"source": "headhunter", "since": None, "cycle": False}
