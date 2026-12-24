"""Доработки бэкенда под новый интерфейс:
каждая — добавка, старые данные и поведение по умолчанию не меняются."""

from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from backend.api import context
from backend.api.routers import telegram_account as telegram_account_routes
from backend.api.routers import telegram_posts as telegram_posts_routes
from backend.api.services import telegram_account as telegram_account_service
from backend.api.services import telegram_dialogs as telegram_dialogs_service

# --- Резервные копии: «Сделать копию сейчас» -----------------------------


def test_backup_now_creates_manual_copy_and_lists_it(client):
    out = context.get_ctx().output_folder
    (out / "applied_log.json").write_text(
        '{"applications": []}', encoding="utf-8"
    )
    response = client.post("/api/backups/now")
    assert response.status_code == 200
    body = response.json()
    manual = [b for b in body["backups"] if b["manual"]]
    assert [b["date"] for b in manual] == [body["date"]]
    assert (
        out.parent / "backups" / body["date"] / "applied_log.json"
    ).exists()


def test_backup_now_without_data_says_so(client):
    response = client.post("/api/backups/now")
    assert response.status_code == 409


def test_manual_backups_do_not_push_out_daily_ones(tmp_path):
    from datetime import date

    from backend.core.backup import KEEP_MANUAL, backup_now, daily_backup

    out = tmp_path / "output"
    out.mkdir()
    (out / "contact_book.json").write_text("{}", encoding="utf-8")
    daily_backup(out, date(2026, 10, 1))
    for i in range(KEEP_MANUAL + 3):
        backup_now(out, datetime(2026, 10, 2, 10, 0, i))
    daily_backup(out, date(2026, 10, 3))
    names = sorted(p.name for p in (tmp_path / "backups").iterdir())
    assert "2026-10-01" in names and "2026-10-03" in names
    assert len([n for n in names if len(n) > 10]) == KEEP_MANUAL


def test_named_folders_do_not_push_out_daily_backups(tmp_path):
    from datetime import date

    from backend.core.backup import KEEP_DAYS, daily_backup

    output = tmp_path / "output"
    output.mkdir()
    (output / "applied_log.json").write_text("{}", encoding="utf-8")
    named = {"2026-12-01-before-cleanup", "before-telegram-titles"}
    for name in named:
        (tmp_path / "backups" / name).mkdir(parents=True)
    for day in range(1, KEEP_DAYS + 4):
        daily_backup(output, today=date(2026, 12, day))
    names = {p.name for p in (tmp_path / "backups").iterdir()}
    assert names - named == {f"2026-12-{d:02}" for d in range(4, 11)}
    assert named <= names


def test_restore_rejects_paths_outside_backups(client):
    response = client.post("/api/backups/restore", json={"date": "../output"})
    assert response.status_code == 400


# --- ИИ: порядок запасных провайдеров ------------------------------------


def test_fallback_order_puts_named_providers_first():
    from backend.ai import provider as llm_provider

    keys = {"openai": "a", "groq": "b", "gemini": "c", "deepseek": "d"}
    built: list[str] = []

    def fake_build(provider, *args, **kwargs):
        built.append(provider)
        raise RuntimeError("не нужно строить")

    llm_provider.set_fallback_keys(keys)
    llm_provider.set_fallback_order(["deepseek", "groq"])
    try:
        with patch.object(llm_provider, "_build_llm", side_effect=fake_build):
            llm_provider._build_fallback_llms("openai", 0)
    finally:
        llm_provider.set_fallback_keys({})
        llm_provider.set_fallback_order([])
    order = list(dict.fromkeys(built))
    assert order[:2] == ["deepseek", "groq"]
    assert set(order) == {"deepseek", "groq", "gemini"}


# --- Почта: свои правила письма ------------------------------------------


def test_letter_instructions_round_trip(client):
    text = "Пиши на «ты».\nУпомяни: готов к релокации"
    response = client.post(
        "/api/settings/outreach", json={"letter_instructions": text}
    )
    assert response.status_code == 200
    assert response.json()["letter_instructions"] == text
    assert context.get_ctx().config["direct"]["letter_instructions"] == text


# --- «Пауза на всё» -------------------------------------------------------


def test_pause_all_keeps_only_incoming_checks(tmp_path):
    from backend.core.pause import set_paused
    from backend.scheduling.scheduler import Scheduler

    noop = lambda p, k: None  # noqa: E731
    scheduler = Scheduler(
        source_map={
            "headhunter": noop,
            "check_hh_replies": noop,
            "check_email_replies": noop,
        },
        parameters={"headhunter": {"schedule_enabled": True}},
        llm_api_key="key",
        output_folder=tmp_path,
        now_fn=lambda: datetime(2026, 10, 8, 10, 0),
    )
    assert "headhunter" in scheduler.due_sources()
    set_paused(tmp_path, True)
    assert sorted(scheduler.due_sources()) == [
        "check_email_replies",
    ]
    set_paused(tmp_path, False)
    assert "headhunter" in scheduler.due_sources()


def test_pause_all_api_round_trip(client):
    assert client.get("/api/status").json()["pause_all"]["paused"] is False
    response = client.post("/api/pause-all", json={"paused": True})
    assert response.status_code == 200
    assert response.json()["paused"] is True and response.json()["since"]
    assert client.get("/api/status").json()["pause_all"]["paused"] is True
    client.post("/api/pause-all", json={"paused": False})
    assert client.get("/api/status").json()["pause_all"]["paused"] is False


def test_pause_all_holds_telegram_send_queue(tmp_path):
    from backend.core.pause import set_paused
    from backend.outreach.telegram_watcher import TelegramWatcher
    from backend.platforms.telegram.send_queue import (
        PENDING_SENDS_FILE,
        queue_telegram_send,
    )

    queue_telegram_send(tmp_path, "anna_hr", "Здравствуйте", "link", 0, 0)
    watcher = TelegramWatcher.__new__(TelegramWatcher)
    watcher.output_folder = tmp_path
    watcher.parameters = {}
    set_paused(tmp_path, True)
    with patch(
        "backend.outreach.telegram_watcher.flush_pending_telegram_sends"
    ) as flush:
        watcher._flush_pending_sends()
    flush.assert_not_called()
    assert (tmp_path / PENDING_SENDS_FILE).exists()


# --- «Это была ошибка» и «Откликнуться всё равно» --------------------------


def _log_with_skip(out: Path):
    from backend.jobs.applied_log import AppliedLog
    from backend.jobs.job import Job

    log = AppliedLog(out / "applied_log.json")
    job = Job(
        role="Python Developer",
        company="Nova Tech",
        link="https://hh.ru/vacancy/1",
        source="headhunter",
        external_id="1",
    )
    log.record(job, "", "", "skipped_low_fit", 3, ["Нет Kubernetes"])
    return log, job


def test_feedback_mark_round_trip_and_reaches_scoring(client):
    from backend.ai.usage import set_output_folder
    from backend.jobs import fit_scoring as job_fit

    out = context.get_ctx().output_folder
    _, job = _log_with_skip(out)
    response = client.post(
        "/api/applications/feedback",
        json={
            "source": "headhunter",
            "external_id": "1",
            "verdict": "should_apply",
            "reason": "Kubernetes не обязателен",
        },
    )
    assert response.status_code == 200
    assert response.json()["feedback"]["verdict"] == "should_apply"
    (entry,) = client.get("/api/applications").json()
    assert entry["feedback"]["reason"] == "Kubernetes не обязателен"

    set_output_folder(out)
    try:
        lines, forced = job_fit._decision_feedback(job)
    finally:
        set_output_folder(None)
    assert "Nova Tech" in lines and "стоило откликнуться" in lines
    assert "Kubernetes не обязателен" in lines and forced is False

    client.post(
        "/api/applications/feedback",
        json={"source": "headhunter", "external_id": "1", "verdict": ""},
    )
    (entry,) = client.get("/api/applications").json()
    assert "feedback" not in entry


def test_feedback_rejects_unknown_verdict_and_missing_entry(
    client,
):
    bad = client.post(
        "/api/applications/feedback",
        json={"source": "hh", "external_id": "x", "verdict": "maybe"},
    )
    assert bad.status_code == 400
    missing = client.post(
        "/api/applications/feedback",
        json={"source": "hh", "external_id": "x", "verdict": "should_skip"},
    )
    assert missing.status_code == 404


def test_apply_anyway_skips_scoring_and_replaces_skip(tmp_path):
    from backend.ai.usage import set_output_folder
    from backend.jobs import fit_scoring as job_fit

    log, job = _log_with_skip(tmp_path)
    assert log.already_applied(job) is True
    log.set_feedback("headhunter", "1", "should_apply", "подходит")
    log.set_apply_anyway("headhunter", "1", True)
    # Площадка снова видит вакансию — и не отбрасывает её как виденную.
    assert log.already_applied(job) is False

    set_output_folder(tmp_path)
    try:
        with patch.object(job_fit, "get_chat_llm") as llm:
            fit = job_fit.score_job_fit(Path("нет.pdf"), job, "key")
    finally:
        set_output_folder(None)
    llm.assert_not_called()
    assert fit.score == 10

    log.record(job, "письмо", "", "applied", 10, [])
    entries = log.find_by_company("")
    assert [e["status"] for e in entries] == ["applied"]
    assert entries[0]["apply_anyway"] is True
    assert entries[0]["feedback"]["verdict"] == "should_apply"
    assert log.already_applied(job) is True


def test_apply_anyway_api(client):
    out = context.get_ctx().output_folder
    log, job = _log_with_skip(out)
    response = client.post(
        "/api/applications/apply-anyway",
        json={"source": "headhunter", "external_id": "1"},
    )
    assert response.status_code == 200
    assert response.json()["apply_anyway"] is True
    log.record(job, "письмо", "", "applied", 10, [])
    again = client.post(
        "/api/applications/apply-anyway",
        json={"source": "headhunter", "external_id": "1"},
    )
    assert again.status_code == 409


# --- Telegram в «Общении» ---------------------------------------------------


def _watcher(tmp: Path, **telegram):
    from backend.outreach import telegram_watcher

    watcher = telegram_watcher.TelegramWatcher(
        1,
        "h",
        tmp / "s",
        [],
        ["python"],
        [],
        "me",
        {
            "outputFileDirectory": tmp,
            "dataFolder": tmp,
            "telegram": telegram,
        },
    )
    return watcher


def _post_event(text, msg_id=5, channel="geekjobs"):
    from types import SimpleNamespace

    async def get_chat():
        return SimpleNamespace(username=channel)

    return SimpleNamespace(
        message=SimpleNamespace(message=text, id=msg_id),
        chat_id=1,
        get_chat=get_chat,
    )


class _Client:
    def __init__(self):
        self.forwarded, self.sent = [], []

    async def forward_messages(self, target, message):
        from types import SimpleNamespace

        self.forwarded.append(message.id)
        return SimpleNamespace(id=9)

    async def send_message(self, target, text, **kw):
        self.sent.append((target, text))


def test_posts_without_bot_are_saved_for_talk_view(client):
    import asyncio

    out = context.get_ctx().output_folder
    watcher = _watcher(out)
    watcher.client = _Client()
    asyncio.run(
        watcher._on_channel_post(
            _post_event("Python Dev в Acme, пишите @anna_hr", msg_id=5)
        )
    )
    asyncio.run(
        watcher._on_channel_post(
            _post_event("Ищем Python backend, @bob_hr", msg_id=6)
        )
    )
    body = client.get("/api/telegram/posts").json()
    assert [p["link"] for p in body["posts"]] == [
        "https://t.me/geekjobs/6",
        "https://t.me/geekjobs/5",
    ]
    first = body["posts"][0]
    assert first["found_at"] and first["contacts"][0]["value"] == "bob_hr"
    assert first["draft"] is None and first["scheduled"] is None
    assert body["daily_limit"] == 15

    client.post(
        f"/api/telegram/posts/{first['id']}/status", json={"status": "hidden"}
    )
    links = [
        p["link"] for p in client.get("/api/telegram/posts").json()["posts"]
    ]
    assert links == ["https://t.me/geekjobs/5"]


def _saved_post(out: Path) -> str:
    from backend.platforms.telegram.watch_posts import save_watch_post

    return save_watch_post(
        out,
        {
            "channel": "geekjobs",
            "link": "https://t.me/geekjobs/7",
            "title": "Python Dev в Acme",
            "text": "Python Dev в Acme, пишите @anna_hr",
            "contacts": [{"kind": "telegram", "value": "anna_hr"}],
        },
    )


def test_post_draft_then_rewrite_replaces_it(client):
    out = context.get_ctx().output_folder
    post_id = _saved_post(out)
    texts = iter(["Первый вариант", "Второй вариант"])
    with patch.object(
        telegram_posts_routes,
        "generate_first_message",
        side_effect=lambda *a, **k: {"subject": "", "text": next(texts)},
    ), patch.object(
        telegram_posts_routes, "candidate_name", return_value="Иван"
    ):
        first = client.post(f"/api/telegram/posts/{post_id}/draft", json={})
        second = client.post(f"/api/telegram/posts/{post_id}/draft", json={})
    assert first.status_code == 200, first.text
    assert first.json()["text"] == "Первый вариант"
    assert first.json()["contact"] == "anna_hr"
    assert first.json()["post_id"] == post_id
    (post,) = client.get("/api/telegram/posts").json()["posts"]
    assert post["draft"]["text"] == "Второй вариант"
    assert post["draft"]["code"] == second.json()["code"]


def test_flush_claims_due_entries_once(tmp_path):
    from backend.platforms.telegram.send_queue import (
        flush_pending_telegram_sends,
        queue_telegram_send,
    )

    queue_telegram_send(tmp_path, "anna_hr", "Привет", "link", 0, 0)
    sent = []
    for _ in range(2):
        flush_pending_telegram_sends(
            lambda contact, text: sent.append((contact, text)),
            tmp_path,
            None,
        )
    assert sent == [("anna_hr", "Привет")]


def test_night_hold():
    from backend.platforms.telegram.night_posts import night_hold

    night = datetime(2026, 10, 8, 2, 0).astimezone()
    day = datetime(2026, 10, 8, 14, 0).astimezone()
    assert night_hold({"night_to_morning": True}, night) is True
    assert night_hold({"night_to_morning": True}, day) is False
    assert night_hold({}, night) is False
    custom = {
        "night_to_morning": True,
        "active_hours_start": 10,
        "active_hours_end": 20,
    }
    assert night_hold(custom, datetime(2026, 10, 8, 9).astimezone()) is True


def test_night_posts_wait_for_morning_then_forwarded(tmp_path, monkeypatch):
    import asyncio

    from backend.outreach import telegram_watcher
    from backend.platforms.telegram import night_posts

    watcher = _watcher(tmp_path, night_to_morning=True)
    watcher.client = _Client()
    watcher.loop = object()
    monkeypatch.setattr(
        watcher, "call", lambda factory: asyncio.run(factory(watcher.client))
    )
    monkeypatch.setattr(
        telegram_watcher, "night_hold", lambda prefs, now=None: True
    )
    asyncio.run(
        watcher._on_channel_post(_post_event("Python Dev, пишите @anna_hr"))
    )
    assert (
        watcher.client.sent == []
        and night_posts.night_posts_count(tmp_path) == 1
    )
    monkeypatch.setattr(
        telegram_watcher, "night_hold", lambda prefs, now=None: False
    )
    watcher._deliver_night_posts()
    assert (
        len(watcher.client.sent) == 1
        and "Python Dev" in watcher.client.sent[0][1]
    )
    assert night_posts.night_posts_count(tmp_path) == 0


def test_preview_before_send_makes_draft_instead_of_queue(
    tmp_path, monkeypatch
):
    import asyncio

    from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
    from backend.outreach import telegram_watcher
    from backend.platforms.telegram import send_queue

    monkeypatch.setattr(
        telegram_watcher,
        "check_post_with_llm",
        lambda *args: (True, True, True, ""),
    )
    watcher = _watcher(tmp_path, auto_message=True, preview_before_send=True)
    watcher.client = _Client()
    monkeypatch.setattr(
        watcher,
        "_auto_message_text",
        lambda title, text, link: ("Текст от ИИ", ""),
    )
    asyncio.run(
        watcher._on_channel_post(_post_event("Python Dev, пишите @anna_hr"))
    )
    assert send_queue.pending_telegram_sends(tmp_path) == {}
    ((code, draft),) = DraftStore(tmp_path / HR_DRAFTS_FILE).all().items()
    assert draft["text"] == "Текст от ИИ" and draft["contact"] == "anna_hr"
    assert watcher.client.forwarded == [] and watcher.client.sent == []


def test_preview_settings_round_trip(client):
    response = client.post(
        "/api/settings/telegram-watch",
        json={"preview_before_send": True, "night_to_morning": True},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["preview_before_send"] is True
    assert body["night_to_morning"] is True


def test_suggest_replies_endpoint(client):
    from backend.contacts.telegram_conversations import TelegramConversations

    out = context.get_ctx().output_folder
    conv = TelegramConversations(out / "telegram_conversations.json")
    conv.record_outbound("anna_hr", "Здравствуйте! Интересна вакансия")
    conv.record_inbound(
        "anna_hr", "Когда удобно созвониться?", 2, datetime.now()
    )
    fake = [
        {
            "label": "Завтра в 11",
            "text": "Завтра в 11 удобно",
            "attach_resume": False,
        }
    ]
    with patch(
        "backend.outreach.reply_answerer.suggest_replies", return_value=fake
    ) as suggest:
        response = telegram_dialogs_service.suggest_telegram_replies(
            "anna_hr", context.get_ctx()
        )
    assert response["suggestions"] == fake
    messages = suggest.call_args.args[1]
    assert messages[-1]["text"] == "Когда удобно созвониться?"


# --- Мои резюме: проверка без вакансии, Telegram: «Отключить» ---------------


def test_telegram_logout_keeps_keys_and_moves_session(client):
    ctx = context.get_ctx()
    client.post(
        "/api/telegram/keys",
        json={"api_id": "123", "api_hash": "a" * 32},
    )
    session_file = ctx.output_folder / ".telegram_session.session"
    session_file.write_text("x", encoding="utf-8")
    with patch.object(
        telegram_account_routes, "TelegramStatusClient"
    ) as status_client:
        session = status_client.return_value.__enter__.return_value
        session.is_authorized.return_value = True
        session.log_out.return_value = True
        response = client.post("/api/telegram/logout")
    assert response.status_code == 200
    assert response.json() == {"connected": False, "logged_out": True}
    assert not session_file.exists()
    assert (
        ctx.output_folder / ".telegram_session.session.disconnected"
    ).exists()
    assert telegram_account_service.telegram_secrets(ctx) is not None


# --- Единый словарь: площадки и четыре статуса -----------------------------


def test_status_marks_login_errors(client):
    from backend.scheduling.state import record_run_result

    record_run_result(
        context.get_ctx().output_folder,
        "linkedin",
        "error",
        datetime.now(),
        datetime.now(),
        error="Timed out waiting for LinkedIn login.",
    )
    sources = client.get("/api/status").json()["sources"]
    linkedin = next(s for s in sources if s["name"] == "linkedin")
    assert linkedin["last_error"]["kind"] == "login"
    assert linkedin["last_error"]["summary"].startswith("Нужен вход")


def test_settings_that_used_to_be_dropped_are_saved(client):
    """Каждый переключатель, который шлёт интерфейс, переживает
    перечитывание настроек."""
    client.post("/api/settings/hh", json={"remind": True})
    hours = {"active_hours_start": 9, "active_hours_end": 21}
    client.post("/api/settings/telegram", json=hours)
    hub = client.get("/api/settings/hub").json()
    assert hub["hh"]["schedule"]["remind"] is True
    assert hub["telegram"]["active_hours_start"] == 9
    client.post("/api/settings/telegram", json=dict.fromkeys(hours))
    hub = client.get("/api/settings/hub").json()
    assert hub["telegram"]["active_hours_start"] is None
    assert hub["telegram"]["active_hours_end"] is None


def test_distribute_covers_hh_and_total_limit_stops_it(client):
    from backend.api import context
    from backend.api.services.headhunter import hh_common_lists, hh_room

    client.post("/api/settings/hh", json={"apply": True})
    for source in ("getmatch", "telegram"):
        client.post(
            "/api/settings", json={"source": source, "schedule_enabled": True}
        )
    client.post(
        "/api/settings/limits",
        json={
            "total_daily_application_limit": 20,
            "job_min_score": 6,
            "job_suitability_score": 8,
        },
    )
    shares = client.post("/api/settings/limits/distribute", json={}).json()[
        "shares"
    ]
    assert set(shares) == {"headhunter", "getmatch"}
    assert sum(shares.values()) == 20
    hub = client.get("/api/settings/hub").json()
    assert hub["hh"]["schedule"]["per_day"] == shares["headhunter"]
    assert hh_room(5) == 5
    assert hh_room(50) == 20
    client.post("/api/pause-all", json={"paused": True})
    assert hh_room(50) == 0
    # строгость из «Общих» доходит до hh в процентах
    assert hh_common_lists()["common_min_fit"] == 60
    context.reset_ctx()


def test_new_ai_key_reaches_running_scheduler(client, monkeypatch):
    from types import SimpleNamespace

    from backend.api import context

    ctx = context.get_ctx()
    ctx.scheduler = SimpleNamespace(llm_api_key="old")
    monkeypatch.setattr(ctx, "_resolve_llm_api_key", lambda: "new")
    ctx.reload_config()
    assert ctx.scheduler.llm_api_key == "new"
