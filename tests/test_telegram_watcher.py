import asyncio
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest

from backend.api import context
from backend.contacts.contact_book import ContactBook
from backend.contacts.telegram_conversations import TelegramConversations
from backend.outreach import telegram_watcher
from backend.platforms.telegram import (
    channel_progress,
    gateway,
    post_filter,
    send_queue,
    watch_posts,
)
from backend.platforms.telegram.client import (
    _SESSION_LOCK,
    TelegramSourceClient,
)
from backend.platforms.telegram.contact import post_recipient_options


def test_match_keywords_and_defaults():
    assert post_filter.match_keywords(
        "Ищем Python backend-разработчика", ["python", "go"], []
    ) == ["python"]
    assert (
        post_filter.match_keywords(
            "Python, офис в Москве", ["python"], ["офис"]
        )
        == []
    )
    assert post_filter.match_keywords("Java developer", ["python"], []) == []
    assert post_filter.default_keywords(
        ["Python разработчик", "Backend developer"]
    ) == [
        "python",
        "backend",
    ]


def test_legacy_post_recovers_explicit_recipient_without_changing_file(
    tmp_path,
):
    post = {
        "link": "https://t.me/prog_itjobs/42",
        "channel": "prog_itjobs",
        "text": "Python developer\nКанал @prog_itjobs\nСвязь: @nextbit_hr",
        "contacts": [],
    }
    post_id = watch_posts.save_watch_post(tmp_path, post)
    recovered = watch_posts.get_watch_post(tmp_path, post_id)
    assert recovered["contacts"] == [
        {"kind": "telegram", "value": "nextbit_hr"}
    ]
    assert recovered["recipient_options"] == [
        {"kind": "telegram", "value": "nextbit_hr", "source": "explicit"}
    ]
    assert post["contacts"] == []
    assert "recipient_options" not in (
        tmp_path / watch_posts.WATCH_POSTS_FILE
    ).read_text(encoding="utf-8")


def test_recipient_options_keep_multiple_explicit_addresses_and_ambiguity():
    explicit = (
        "Python developer\nКанал @prog_itjobs\n"
        "Связь: @nextbit_hr или hr@acme.io\n"
        "Публикации: @other_jobs"
    )
    assert post_recipient_options(explicit, "prog_itjobs") == [
        {"kind": "email", "value": "hr@acme.io", "source": "explicit"},
        {"kind": "telegram", "value": "nextbit_hr", "source": "explicit"},
    ]
    ambiguous = "Python developer, @first_hr и @second_hr"
    assert post_recipient_options(ambiguous, "prog_itjobs") == []
    assert post_recipient_options(
        "Python developer, @only_hr", "prog_itjobs"
    ) == [{"kind": "telegram", "value": "only_hr", "source": "single"}]


def test_contact_line_excludes_handle_labeled_as_source_channel():
    text = (
        "Python developer\nКонтакты: @dinara_yusss, @itvacancykz\n"
        "Вакансия опубликована в @itvacancykz"
    )
    assert post_recipient_options(text, "wntddev") == [
        {"kind": "telegram", "value": "dinara_yusss", "source": "explicit"}
    ]


def test_resaving_post_preserves_manual_contact_and_removed_status(tmp_path):
    post = {
        "link": "https://t.me/geekjobs/64",
        "channel": "geekjobs",
        "text": "Python developer без адреса для отклика",
        "contacts": [],
    }
    post_id = watch_posts.save_watch_post(tmp_path, post)
    watch_posts.update_watch_post(
        tmp_path,
        post_id,
        contacts=[
            {"kind": "telegram", "value": "hr_anna", "source": "manual"}
        ],
        status="removed",
    )
    watch_posts.save_watch_post(tmp_path, {**post, "contacts": []})
    saved = watch_posts.get_watch_post(tmp_path, post_id)
    assert saved["status"] == "removed"
    assert saved["contacts"] == [
        {"kind": "telegram", "value": "hr_anna", "source": "manual"}
    ]
    assert saved["recipient_options"] == [
        {"kind": "telegram", "value": "hr_anna", "source": "manual"}
    ]


def test_stored_hidden_contact_is_available_even_when_absent_from_post_text(
    tmp_path,
):
    post_id = watch_posts.save_watch_post(
        tmp_path,
        {
            "link": "https://t.me/jobs_feed/8",
            "source": "manual",
            "channel": "jobs_feed",
            "text": "Python developer, source @jobs_feed",
            "contacts": [
                {
                    "kind": "telegram",
                    "value": "private_hr",
                    "source": "manual",
                }
            ],
        },
    )
    saved = watch_posts.get_watch_post(tmp_path, post_id)
    assert saved["recipient_options"] == [
        {"kind": "telegram", "value": "private_hr", "source": "manual"}
    ]


def test_llm_check_post_is_unavailable_without_key():
    assert post_filter.check_post_with_llm("любой текст", "") is None


def test_llm_check_post_is_unavailable_on_error(monkeypatch):
    def _boom(*args, **kwargs):
        raise RuntimeError("no llm configured")

    monkeypatch.setattr("backend.ai.provider.get_chat_llm", _boom)
    assert post_filter.check_post_with_llm("любой текст", "key") is None


def test_llm_check_post_retries_on_rate_limit_then_succeeds(monkeypatch):
    """Всплеск запросов (много каналов разом) не должен превращаться в
    мгновенный «ИИ недоступен» — ждём сброса лимита и пробуем снова."""
    sleeps: list[float] = []
    monkeypatch.setattr("backend.ai.patience.time.sleep", sleeps.append)

    calls = {"n": 0}

    class _FakeLLM:
        def invoke(self, prompt):
            calls["n"] += 1
            if calls["n"] < 3:
                raise RuntimeError("Error 429: rate limit exceeded")
            return SimpleNamespace(content="ДА")

    monkeypatch.setattr(
        "backend.ai.provider.get_chat_llm",
        lambda *a, **kw: _FakeLLM(),
    )
    assert post_filter.check_post_with_llm(
        "Ищем Python-разработчика", "key"
    ) == (True, "")
    assert calls["n"] == 3
    assert sleeps == [0, 0]


def test_llm_check_post_is_unavailable_after_exhausting_retries(monkeypatch):
    def _always_rate_limited(*args, **kwargs):
        raise RuntimeError("429 Too Many Requests")

    monkeypatch.setattr(
        "backend.ai.provider.get_chat_llm", _always_rate_limited
    )
    assert post_filter.check_post_with_llm("текст", "key") is None


def test_llm_check_post_parses_short_answer(monkeypatch):
    class _FakeLLM:
        def invoke(self, prompt):
            assert "Пост:" in prompt
            return SimpleNamespace(content="НЕТ, это резюме кандидата")

    monkeypatch.setattr(
        "backend.ai.provider.get_chat_llm",
        lambda *a, **kw: _FakeLLM(),
    )
    assert post_filter.check_post_with_llm("Ищу работу", "key") == (False, "")


def test_handle_post_skips_llm_call_when_flag_disabled(monkeypatch):
    called = []
    monkeypatch.setattr(
        telegram_watcher,
        "check_post_with_llm",
        lambda *a, **kw: called.append(1) or (True, ""),
    )
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"llm_vacancy_filter": False},
            },
        )
        watcher.client = _FakeClient()
        asyncio.run(
            watcher._on_channel_post(_event("Ищем Python-разработчика"))
        )
    assert called == []


def test_enabled_llm_checks_every_keyword_match_including_structured_post(
    monkeypatch,
):
    """The safety switch must not bypass a post merely because it has
    salary and remote-work markers."""
    called = []
    monkeypatch.setattr(
        telegram_watcher,
        "check_post_with_llm",
        lambda *a, **kw: called.append(1) or (True, ""),
    )
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"llm_vacancy_filter": True},
            },
        )
        watcher.client = _FakeClient()
        asyncio.run(
            watcher._on_channel_post(
                _event("Ищем Python-разработчика, 250000 ₽, удалённо")
            )
        )
    assert called == [1]


def test_match_keywords_rejects_candidate_self_posts():
    """Инцидент: пост "Ищу работу Python-разработчиком" совпал по
    ключевому слову "python" (законно — кандидат написал свою
    специализацию), но это не вакансия — контакт из такого поста не
    должен уходить в Базу компаний."""
    assert (
        post_filter.match_keywords(
            "Ищу работу Python-разработчиком, вот мой контакт: ...",
            ["python"],
            [],
        )
        == []
    )
    assert (
        post_filter.match_keywords(
            "Резюме: Python developer, 3 года опыта", ["python"], []
        )
        == []
    )
    assert post_filter.match_keywords(
        "Ищем Python backend-разработчика в команду", ["python"], []
    ) == ["python"]


def test_match_keywords_rejects_resume_hashtags_but_keeps_vacancies():
    """Резюме в каналах помечают хэштегами; слово «резюме»/CV в самой
    вакансии («присылайте резюме») пост не отсекает."""
    for resume in (
        "#резюме #python #backend Обо мне: 4 года",
        "#cv #ищуработу Python Developer",
        "#Python #FastAPI #OpenToWork Junior Python",
    ):
        assert post_filter.match_keywords(resume, ["python"], []) == []
    for vacancy in (
        "#вакансия Python-разработчик. Присылайте резюме на hr@acme.io",
        "#vacancy Python Developer, send your CV to jobs@acme.io",
    ):
        assert post_filter.match_keywords(vacancy, ["python"], []) == [
            "python"
        ]


class _FakeClient:
    def __init__(self, history=None):
        self.forwarded, self.sent = [], []
        self._history = history or []

    async def forward_messages(self, target, message):
        self.forwarded.append((target, message.id))
        return SimpleNamespace(id=999)

    async def send_message(self, target, text, **kw):
        self.sent.append((target, text, kw.get("reply_to")))
        return SimpleNamespace(id=1000)

    async def iter_messages(self, entity, limit=300):
        for message in self._history:
            yield message


def _event(text, msg_id=5, channel="geekjobs"):
    async def get_chat():
        return SimpleNamespace(username=channel)

    return SimpleNamespace(
        message=SimpleNamespace(message=text, id=msg_id),
        chat_id=1,
        get_chat=get_chat,
    )


class _FakeConnectingClient:
    """Клиент, который проверяет, что _SESSION_LOCK реально держится
    на всём connect()+_subscribe() — воспроизводит гонку из бага
    "database is locked" (search_telegram открывал вторую сессию,
    пока шлюз ещё подключался, потому что active_watcher() отдавал
    его только после self.connected=True)."""

    def __init__(self, lock_states: list):
        self.lock_states = lock_states

    async def connect(self):
        self.lock_states.append(("connect", _SESSION_LOCK.locked()))

    def remove_event_handler(self, *a, **k):
        pass

    async def is_user_authorized(self):
        return True

    def is_connected(self):
        return False

    def add_event_handler(self, *a, **k):
        pass

    async def run_until_disconnected(self):
        pass


def test_serve_holds_session_lock_through_connect_and_subscribe():
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {"outputFileDirectory": Path(tmp), "dataFolder": Path(tmp)},
        )
        lock_states = []
        watcher.client = _FakeConnectingClient(lock_states)

        async def fake_subscribe():
            lock_states.append(("subscribe", _SESSION_LOCK.locked()))

        watcher._subscribe = fake_subscribe

        assert not _SESSION_LOCK.locked()
        asyncio.run(watcher._serve())
        assert not _SESSION_LOCK.locked()  # освобождён после подключения
        assert lock_states == [("connect", True), ("subscribe", True)]
        assert watcher.connected is True


def test_channel_post_forwarded_with_header_once():
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            ["1с"],
            "me",
            {"outputFileDirectory": Path(tmp), "dataFolder": Path(tmp)},
        )
        watcher.client = _FakeClient()
        post = (
            "Acme ищет Python-разработчика. Пишите @anna_hr или jobs@acme.io"
        )
        asyncio.run(watcher._on_channel_post(_event(post)))
        asyncio.run(
            watcher._on_channel_post(_event(post, msg_id=6, channel="other"))
        )  # репост
        asyncio.run(watcher._on_channel_post(_event("Java 1С developer")))

        assert watcher.client.forwarded == [("me", 5)]
        [(target, header, reply_to)] = watcher.client.sent
        assert target == "me" and reply_to == 999
        assert header.startswith("🎯 python · @geekjobs")
        assert "@anna_hr" in header and "jobs@acme.io" in header
        assert watcher.matched_count == 1
        # Найденный в посте контакт — ещё не история обращения. В базу
        # он попадёт лишь после успешной отправки через кнопку/авторежим.
        assert ContactBook(Path(tmp)).all() == {}


def test_backfilled_channels_persist_roundtrip():
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        assert channel_progress.load_backfilled_channels(out) == set()
        channel_progress._save_backfilled_channels(
            out, {"geekjobs", "acme_jobs"}
        )
        assert channel_progress.load_backfilled_channels(out) == {
            "geekjobs",
            "acme_jobs",
        }


def test_backfill_channel_only_forwards_recent_matches():
    """Досмотр истории нового канала: старее channel_backfill_days —
    пропускаем; новее и по ключевым словам — идёт через тот же путь,
    что и живой пост (форвард), включая дедуп по _seen."""
    from datetime import datetime, timedelta, timezone

    now = datetime.now(timezone.utc)
    history = [
        SimpleNamespace(
            message="Ищем Python-разработчика, пишите @anna_hr",
            id=10,
            date=now,
        ),
        SimpleNamespace(
            message="Java 1С developer", id=11, date=now
        ),  # стоп-слово — не совпадает
        SimpleNamespace(
            message="Ищем Python-разработчика (старый)",
            id=12,
            date=now - timedelta(days=30),
        ),  # старше окна — до него цикл вообще не доходит (break)
    ]
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            ["1с"],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"channel_backfill_days": 14},
            },
        )
        watcher.client = _FakeClient(history=history)
        asyncio.run(watcher._backfill_channel(object(), "geekjobs"))
        assert watcher.client.forwarded == [("me", 10)]
        assert channel_progress.load_backfilled_channels(Path(tmp)) == {
            "geekjobs"
        }


def test_backfill_channel_is_not_marked_when_history_scan_fails():
    """Interrupted history scans must retry on the next watcher start."""
    from datetime import datetime, timezone

    history = [
        SimpleNamespace(
            message="Ищем Python-разработчика",
            id=10,
            date=datetime.now(timezone.utc),
        )
    ]
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"channel_backfill_days": 14},
            },
        )
        watcher.client = _FakeClient(history=history)

        async def interrupted(*args):
            raise ConnectionError("connection lost")

        watcher._handle_post = interrupted
        asyncio.run(watcher._backfill_channel(object(), "geekjobs"))

        assert channel_progress.load_backfilled_channels(Path(tmp)) == set()


def test_disabled_backfill_clears_in_progress_channel():
    """Setting the history window to zero must not block a later retry."""
    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"channel_backfill_days": 0},
            },
        )
        watcher._backfills_in_progress.add("geekjobs")

        asyncio.run(watcher._backfill_channel(object(), "geekjobs"))

        assert watcher._backfills_in_progress == set()


def test_subscribe_does_not_start_duplicate_backfill_while_one_is_running():
    class SubscribeClient:
        async def get_entity(self, channel):
            return SimpleNamespace(left=False)

        def remove_event_handler(self, *args):
            pass

        def add_event_handler(self, *args):
            pass

    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"channel_backfill_days": 7},
            },
        )
        watcher.client = SubscribeClient()
        calls = []
        release = [None]

        async def slow_backfill(entity, channel):
            calls.append(channel)
            await release[0].wait()
            watcher._backfills_in_progress.discard(channel)

        watcher._backfill_channel = slow_backfill

        async def subscribe_twice():
            release[0] = asyncio.Event()
            await watcher._subscribe()
            await watcher._subscribe()
            await asyncio.sleep(0)
            assert calls == ["geekjobs"]
            release[0].set()
            await asyncio.sleep(0)

        asyncio.run(subscribe_twice())


def test_source_client_routes_through_active_watcher(monkeypatch):
    calls = []

    class _Watcher:
        connected = True

        def call(self, factory, timeout=60):
            calls.append(factory)
            return "sent"

    monkeypatch.setattr(gateway, "_active", _Watcher())
    with tempfile.TemporaryDirectory() as tmp:
        with TelegramSourceClient(1, "h", Path(tmp) / "session") as tg:
            assert tg.send_message("hr_anna", "Привет") == "sent"
    assert len(calls) == 1


def test_source_client_rechecks_watcher_after_waiting_for_session_lock(
    monkeypatch,
):
    """Пока клиент ждал сессионный замок, watcher мог подключиться.
    Тогда нельзя открывать второй Telethon-клиент."""
    watcher = SimpleNamespace(connected=True)
    checks = iter([None, watcher])
    starts = []
    source_client = object.__new__(TelegramSourceClient)
    source_client._watcher = None
    source_client._client = SimpleNamespace(start=lambda: starts.append(True))
    monkeypatch.setattr(gateway, "active_watcher", lambda: next(checks))

    assert source_client.__enter__() is source_client
    assert source_client._watcher is watcher
    assert starts == []
    assert not _SESSION_LOCK.locked()


def test_watch_settings_api(client):
    snap = client.get("/api/settings/telegram-watch").json()
    assert snap["enabled"] is False and snap["running"] is False
    # Встроенные стоп-слова видны в UI полным списком, не «и похожие».
    assert "ищу работу" in snap["builtin_stop_words"]
    snap = client.post(
        "/api/settings/telegram-watch",
        json={
            "enabled": True,
            "keywords": ["python", " django "],
            "stop_words": ["офис"],
            "forward_to": "@my_jobs",
        },
    ).json()
    assert snap["enabled"] is True
    assert snap["keywords"] == ["python", "django"]
    assert snap["stop_words"] == ["офис"]
    assert snap["forward_to"] == "my_jobs"
    tg = context.get_ctx().config["telegram"]
    assert tg["watch_enabled"] is True


def test_watch_settings_api_updates_active_llm_filter(client, monkeypatch):
    updates = []

    class _Watcher:
        connected = True
        matched_count = 0

        def update_llm_vacancy_filter(self, enabled):
            updates.append(enabled)

    monkeypatch.setattr(gateway, "_active", _Watcher())

    response = client.post(
        "/api/settings/telegram-watch",
        json={"llm_vacancy_filter": True},
    )

    assert response.status_code == 200
    assert response.json()["llm_vacancy_filter"] is True
    assert updates == [True]


def test_new_channels_picked_up_without_restart(tmp_path, monkeypatch):
    (tmp_path / "work_preferences.yaml").write_text(
        "telegram:\n  channels:\n    - 'old'\n    - "
        "'https://t.me/new_one'\n  watch_keywords: ['go']\n"
        "resume_routing:\n  telegram_en: telegram/new.pdf\n",
        encoding="utf-8",
    )
    tw = telegram_watcher.TelegramWatcher(
        1,
        "h",
        tmp_path / "s",
        ["old"],
        ["python"],
        [],
        "me",
        {
            "outputFileDirectory": tmp_path,
            "dataFolder": tmp_path,
            "secretsFile": tmp_path / "x",
        },
    )
    connected = iter([True, False])
    tw.client = SimpleNamespace(is_connected=lambda: next(connected))
    subscribed = []

    async def fake_subscribe():
        subscribed.append(list(tw.channels))

    async def no_sleep(_):
        pass

    monkeypatch.setattr(tw, "_subscribe", fake_subscribe)
    monkeypatch.setattr(telegram_watcher.asyncio, "sleep", no_sleep)
    asyncio.run(tw._watch_settings())
    assert subscribed == [["old", "new_one"]] and tw.keywords == ["go"]
    assert tw.parameters["resume_routing"] == {
        "telegram_en": "telegram/new.pdf"
    }


def test_watch_settings_refreshes_llm_vacancy_filter_without_restart(
    tmp_path, monkeypatch
):
    (tmp_path / "work_preferences.yaml").write_text(
        "telegram:\n  llm_vacancy_filter: true\n",
        encoding="utf-8",
    )
    watcher = telegram_watcher.TelegramWatcher(
        1,
        "h",
        tmp_path / "s",
        [],
        [],
        [],
        "me",
        {
            "outputFileDirectory": tmp_path,
            "dataFolder": tmp_path,
            "secretsFile": tmp_path / "x",
            "telegram": {"llm_vacancy_filter": False},
        },
    )
    connected = iter([True, False])
    watcher.client = SimpleNamespace(is_connected=lambda: next(connected))

    async def no_sleep(_):
        pass

    monkeypatch.setattr(telegram_watcher.asyncio, "sleep", no_sleep)
    asyncio.run(watcher._watch_settings())

    assert watcher.parameters["telegram"]["llm_vacancy_filter"] is True


def test_watch_settings_keeps_llm_filter_when_preference_is_missing(
    tmp_path, monkeypatch
):
    (tmp_path / "work_preferences.yaml").write_text(
        "telegram: {}\n",
        encoding="utf-8",
    )
    watcher = telegram_watcher.TelegramWatcher(
        1,
        "h",
        tmp_path / "s",
        [],
        [],
        [],
        "me",
        {
            "outputFileDirectory": tmp_path,
            "dataFolder": tmp_path,
            "secretsFile": tmp_path / "x",
            "telegram": {"llm_vacancy_filter": True},
        },
    )
    connected = iter([True, False])
    watcher.client = SimpleNamespace(is_connected=lambda: next(connected))

    async def no_sleep(_):
        pass

    monkeypatch.setattr(telegram_watcher.asyncio, "sleep", no_sleep)
    asyncio.run(watcher._watch_settings())

    assert watcher.parameters["telegram"]["llm_vacancy_filter"] is True


def test_llm_check_post_picks_apply_email_by_rule(monkeypatch):
    """ИИ отвечает только «вакансия?»; адрес — правилом из поста: подпись
    канала «Размещение вакансий: ads@…» не адрес для отклика, даже если
    стоит первой; адреса, которого нет в посте, не бывает."""
    prompts, answers = [], iter(["ДА", "**ДА**", "НЕТ"])

    class _FakeLLM:
        def invoke(self, prompt):
            prompts.append(prompt)
            return SimpleNamespace(content=next(answers))

    monkeypatch.setattr(
        "backend.ai.provider.get_chat_llm",
        lambda *a, **kw: _FakeLLM(),
    )
    text = "Python Dev. Контакты: hr@acme.io\nРазмещение вакансий: ads@ch.ru"
    emails = ["ads@ch.ru", "hr@acme.io"]
    assert post_filter.check_post_with_llm(text, "key", emails) == (
        True,
        "hr@acme.io",
    )
    footer_only = "Python Dev\nРазмещение вакансий: ads@ch.ru"
    assert post_filter.check_post_with_llm(
        footer_only, "key", ["ads@ch.ru"]
    ) == (True, "")
    assert post_filter.check_post_with_llm(text, "key", emails) == (False, "")
    assert "ДА или НЕТ" in prompts[0]


def _llm_watcher(tmp, telegram):
    watcher = telegram_watcher.TelegramWatcher(
        1,
        "h",
        Path(tmp) / "s",
        ["geekjobs"],
        ["python"],
        [],
        "me",
        {
            "outputFileDirectory": Path(tmp),
            "dataFolder": Path(tmp),
            "telegram": {"llm_vacancy_filter": True, **telegram},
        },
    )
    watcher.client = _FakeClient()
    return watcher


def test_verified_post_saves_only_apply_email_to_base(monkeypatch):
    """Проверенная вакансия: email для отклика — сразу в Базу (как адреса
    с сайтов компаний), @username — только после отправки из приложения."""
    monkeypatch.setattr(
        telegram_watcher,
        "check_post_with_llm",
        lambda *args: (True, True, True, "hr@acme.io"),
    )
    with tempfile.TemporaryDirectory() as tmp:
        watcher = _llm_watcher(tmp, {})
        asyncio.run(
            watcher._on_channel_post(
                _event("Python Dev в Acme: hr@acme.io, вопросы @anna_hr")
            )
        )
        [card] = ContactBook(Path(tmp)).all().values()
    assert [(c["value"], c["source"]) for c in card["contacts"]] == [
        ("hr@acme.io", "пост в @geekjobs")
    ]


def test_unverified_post_is_forwarded_without_auto_send_or_base(monkeypatch):
    """ИИ недоступен: пост не теряется (пересылается с пометкой), но
    ничего автоматического — ни автоотправки, ни Базы, ни вердикта каналу."""
    monkeypatch.setattr(
        telegram_watcher, "check_post_with_llm", lambda *a: None
    )
    with tempfile.TemporaryDirectory() as tmp:
        watcher = _llm_watcher(tmp, {"auto_message": True})
        asyncio.run(
            watcher._on_channel_post(
                _event("Python Dev в Acme: hr@acme.io, пишите @anna_hr")
            )
        )
        assert send_queue.pending_telegram_sends_count(Path(tmp)) == 0
        assert ContactBook(Path(tmp)).all() == {}
        assert watcher.client.forwarded == [("me", 5)]
        assert "⚠️ не проверено ИИ" in watcher.client.sent[0][1]


def test_automatic_send_is_visible_as_queued_then_sent(monkeypatch, tmp_path):
    monkeypatch.setattr(
        telegram_watcher, "check_post_with_llm", lambda *args: (True, "")
    )
    watcher = _llm_watcher(
        str(tmp_path),
        {
            "auto_message": True,
            "message_delay_min_seconds": 0,
            "message_delay_max_seconds": 0,
        },
    )
    monkeypatch.setattr(
        watcher, "_auto_message_text", lambda *args: ("Hello HR", "")
    )
    asyncio.run(watcher._on_channel_post(_event("Python Dev, @anna_hr")))

    posts = watch_posts.list_watch_posts(tmp_path)
    assert len(posts) == 1
    post_id, queued = next(iter(posts.items()))
    assert queued["status"] == "queued"
    assert queued["contacts"] == [{"kind": "telegram", "value": "anna_hr"}]
    assert queued["send_id"] in send_queue.pending_telegram_sends(tmp_path)

    sent = []
    send_queue.flush_pending_telegram_sends(
        lambda contact, text: sent.append((contact, text)), tmp_path, None
    )
    assert sent == [("anna_hr", "Hello HR")]
    done = watch_posts.get_watch_post(tmp_path, post_id)
    assert done["status"] == "sent"
    assert done["sent_at"]


def test_automatic_send_uses_explicit_recipient_among_other_mentions(
    monkeypatch, tmp_path
):
    monkeypatch.setattr(
        telegram_watcher, "check_post_with_llm", lambda *args: (True, "")
    )
    watcher = _llm_watcher(str(tmp_path), {"auto_message": True})
    monkeypatch.setattr(
        watcher, "_auto_message_text", lambda *args: ("Hello HR", "")
    )
    asyncio.run(
        watcher._on_channel_post(
            _event(
                "Python developer\nПубликация @other_jobs\nСвязь: @nextbit_hr"
            )
        )
    )
    [post] = watch_posts.list_watch_posts(tmp_path).values()
    assert post["status"] == "queued"
    assert post["contact"] == "nextbit_hr"
    assert post["recipient_options"] == [
        {"kind": "telegram", "value": "nextbit_hr", "source": "explicit"}
    ]


def test_automatic_send_does_not_guess_between_two_unnamed_contacts(
    monkeypatch, tmp_path
):
    monkeypatch.setattr(
        telegram_watcher, "check_post_with_llm", lambda *args: (True, "")
    )
    watcher = _llm_watcher(str(tmp_path), {"auto_message": True})
    asyncio.run(
        watcher._on_channel_post(
            _event("Python developer, @first_hr, @second_hr")
        )
    )
    [post] = watch_posts.list_watch_posts(tmp_path).values()
    assert post.get("status", "new") == "new"
    assert post["recipient_options"] == []
    assert send_queue.pending_telegram_sends_count(tmp_path) == 0


def test_failed_auto_send_needs_review_instead_of_false_sent(tmp_path):
    post = {
        "channel": "geekjobs",
        "link": "https://t.me/geekjobs/12",
        "title": "Python",
        "text": "Python",
        "contacts": [{"kind": "telegram", "value": "anna_hr"}],
        "status": "queued",
    }
    post_id = watch_posts.save_watch_post(tmp_path, post)
    send_queue.queue_telegram_send(
        tmp_path, "anna_hr", "Hello", post["link"], 0, 0, post=post
    )

    def fail_send(contact, text):
        raise TimeoutError("No acknowledgement")

    send_queue.flush_pending_telegram_sends(fail_send, tmp_path, None)
    assert (
        watch_posts.get_watch_post(tmp_path, post_id)["status"]
        == "send_unknown"
    )
    assert (
        TelegramConversations(tmp_path / "telegram_conversations.json").all()
        == []
    )


def test_channel_deletion_removes_matching_parser_post_only(tmp_path):
    watcher = _llm_watcher(str(tmp_path), {})
    watcher._channel_names_by_chat_id = {-1001: "geekjobs"}
    removed = watch_posts.save_watch_post(
        tmp_path,
        {
            "channel": "geekjobs",
            "link": "https://t.me/geekjobs/5",
            "text": "Python",
        },
    )
    kept = watch_posts.save_watch_post(
        tmp_path,
        {
            "channel": "geekjobs",
            "link": "https://t.me/geekjobs/6",
            "text": "Python",
        },
    )

    asyncio.run(
        watcher._on_channel_deleted(
            SimpleNamespace(chat_id=-1001, deleted_ids=[5])
        )
    )

    assert (
        watch_posts.get_watch_post(tmp_path, removed)["status"]
        == "source_deleted"
    )
    assert (
        watch_posts.get_watch_post(tmp_path, kept).get("status", "new")
        == "new"
    )


@pytest.mark.parametrize(
    "stored_channel", ["@geekjobs", "https://t.me/geekjobs"]
)
def test_channel_deletion_matches_legacy_channel_formats(
    tmp_path, stored_channel
):
    watcher = _llm_watcher(str(tmp_path), {})
    watcher._channel_names_by_chat_id = {-1001: "geekjobs"}
    post_id = watch_posts.save_watch_post(
        tmp_path,
        {
            "channel": stored_channel,
            "link": "https://t.me/geekjobs/5",
            "text": "Python",
        },
    )

    asyncio.run(
        watcher._on_channel_deleted(
            SimpleNamespace(chat_id=-1001, deleted_ids=[5])
        )
    )
    assert (
        watch_posts.get_watch_post(tmp_path, post_id)["status"]
        == "source_deleted"
    )


def test_reconnect_deletion_matches_legacy_url_channel(tmp_path):
    watcher = _llm_watcher(str(tmp_path), {})
    post_id = watch_posts.save_watch_post(
        tmp_path,
        {
            "channel": "https://t.me/geekjobs",
            "link": "https://t.me/geekjobs/5",
            "text": "Python",
        },
    )

    class OnlineClient:
        async def get_messages(self, entity, ids):
            return [None for _ in ids]

    watcher.client = OnlineClient()
    asyncio.run(watcher._reconcile_channel_deletions("entity", "geekjobs"))
    assert (
        watch_posts.get_watch_post(tmp_path, post_id)["status"]
        == "source_deleted"
    )


def test_reconnect_reconciles_deletions_without_erasing_on_network_error(
    tmp_path,
):
    watcher = _llm_watcher(str(tmp_path), {})
    removed = watch_posts.save_watch_post(
        tmp_path,
        {
            "channel": "geekjobs",
            "link": "https://t.me/geekjobs/5",
            "text": "Python",
        },
    )
    kept = watch_posts.save_watch_post(
        tmp_path,
        {
            "channel": "geekjobs",
            "link": "https://t.me/geekjobs/6",
            "text": "Python",
        },
    )

    class OfflineClient:
        async def get_messages(self, entity, ids):
            raise OSError("offline")

    watcher.client = OfflineClient()
    asyncio.run(watcher._reconcile_channel_deletions("entity", "geekjobs"))
    assert (
        watch_posts.get_watch_post(tmp_path, removed).get("status", "new")
        == "new"
    )

    class OnlineClient:
        async def get_messages(self, entity, ids):
            return [SimpleNamespace(id=i) if i == 6 else None for i in ids]

    watcher.client = OnlineClient()
    asyncio.run(watcher._reconcile_channel_deletions("entity", "geekjobs"))
    assert (
        watch_posts.get_watch_post(tmp_path, removed)["status"]
        == "source_deleted"
    )
    assert (
        watch_posts.get_watch_post(tmp_path, kept).get("status", "new")
        == "new"
    )


def test_buttons_mark_contacts_already_written_or_queued():
    from datetime import datetime

    from backend.outreach.campaign import CampaignStore

    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        TelegramConversations(
            out / "telegram_conversations.json"
        ).record_outbound("anna_hr", "Здравствуйте")
        CampaignStore(out).create(
            "all", [{"key": "acme", "email": "hr@acme.io", "company": "Acme"}]
        )
        contacts = [
            {"kind": "telegram", "value": "Anna_HR"},
            {"kind": "email", "value": "HR@acme.io"},
        ]
        notes = telegram_watcher.contact_notes(out, contacts)
    written = f"писали {datetime.now().astimezone():%d.%m}"
    assert notes == {"anna_hr": written, "hr@acme.io": "в очереди рассылки"}


def test_pending_telegram_sends_queue_and_flush():
    """queue_telegram_send не блокирует (никакого sleep) — просто пишет
    запись с send_after; flush отправляет только то, чему пришло время
    и мы в рабочих часах, остальное остаётся в очереди."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        send_queue.queue_telegram_send(
            out, "hr_user", "текст письма", "https://t.me/c/1", 0, 0
        )
        assert send_queue.pending_telegram_sends_count(out) == 1

        sent = []
        # Заведомо не текущий час — ничего не уходит, запись остаётся.
        from datetime import datetime

        off_hour = (datetime.now().astimezone().hour + 12) % 24
        send_queue.flush_pending_telegram_sends(
            lambda contact, text: sent.append((contact, text)),
            out,
            (off_hour, off_hour + 1),
        )
        assert sent == []
        assert send_queue.pending_telegram_sends_count(out) == 1

        # Без ограничения часов и с нулевой задержкой — отправляется и
        # удаляется из очереди.
        remembered = []
        send_queue.flush_pending_telegram_sends(
            lambda contact, text: sent.append((contact, text)),
            out,
            None,
            on_sent=lambda entry: remembered.append(entry["contact"]),
        )
        assert sent == [("hr_user", "текст письма")]
        assert remembered == ["hr_user"]


def test_pending_telegram_send_attaches_resume_file_after_text():
    """resume_path в очереди — файл резюме уходит send_file_fn сразу
    после текста, без ссылки в самом сообщении; без send_file_fn или
    без resume_path файл не отправляется."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        send_queue.queue_telegram_send(
            out,
            "hr_user",
            "текст письма",
            "https://t.me/c/1",
            0,
            0,
            resume_path="/tmp/resume.pdf",
        )
        sent_files = []
        send_queue.flush_pending_telegram_sends(
            lambda contact, text: None,
            out,
            None,
            send_file_fn=lambda contact, path: sent_files.append(
                (contact, path)
            ),
        )
        assert sent_files == [("hr_user", "/tmp/resume.pdf")]

        # Без resume_path (обычное сообщение) — файл не пытаемся слать.
        send_queue.queue_telegram_send(
            out, "other_user", "другой текст", "https://t.me/c/2", 0, 0
        )
        send_queue.flush_pending_telegram_sends(
            lambda contact, text: None,
            out,
            None,
            send_file_fn=lambda contact, path: sent_files.append(
                (contact, path)
            ),
        )
        assert sent_files == [("hr_user", "/tmp/resume.pdf")]
        assert send_queue.pending_telegram_sends_count(out) == 0


def test_auto_queue_skips_contact_already_messaged_before_flush(tmp_path):
    post = {
        "channel": "geekjobs",
        "link": "https://t.me/geekjobs/18",
        "title": "Developer",
        "text": "Developer @anna_hr",
        "contacts": [{"kind": "telegram", "value": "anna_hr"}],
    }
    post_id = watch_posts.save_watch_post(tmp_path, post)
    send_queue.queue_telegram_send(
        tmp_path, "anna_hr", "Hello", post["link"], 0, 0
    )
    TelegramConversations(
        tmp_path / "telegram_conversations.json"
    ).record_outbound("anna_hr", "Already sent")
    sent = []
    send_queue.flush_pending_telegram_sends(
        lambda contact, text: sent.append((contact, text)), tmp_path, None
    )
    assert sent == []
    assert (
        watch_posts.get_watch_post(tmp_path, post_id)["status"]
        == "skipped_contacted"
    )


def test_call_runs_sync_style_client_method_inside_gateway_loop():
    """8.10: telethon.sync делает методы клиента синхронными вне
    запущенного loop — вызванный в потоке вызывающего, c.get_entity()
    шёл в чужой loop («event loop must not change after connection»).
    call() должен вызывать его уже внутри loop шлюза."""
    import asyncio
    import threading

    from telethon import helpers

    from backend.outreach.telegram_watcher import TelegramWatcher

    class FakeClient:
        async def _get(self, name):
            return name, asyncio.get_running_loop()

        def get_entity(self, name):  # как у telethon.sync
            coro = self._get(name)
            loop = helpers.get_running_loop()
            return coro if loop.is_running() else loop.run_until_complete(coro)

    loop = asyncio.new_event_loop()
    threading.Thread(target=loop.run_forever, daemon=True).start()
    try:
        watcher = TelegramWatcher.__new__(TelegramWatcher)
        watcher.loop, watcher.client = loop, FakeClient()
        name, used_loop = watcher.call(lambda c: c.get_entity("chan"))
        assert name == "chan" and used_loop is loop
    finally:
        loop.call_soon_threadsafe(loop.stop)


def test_poll_missed_posts_picks_up_posts_live_updates_lost():
    """Telegram терял NewMessage из спокойных каналов (@p_rabota):
    обход дочитывает посты новее последнего обработанного id, по порядку,
    и не повторяет уже обработанные."""

    class _HistoryClient(_FakeClient):
        async def get_messages(self, entity, limit=1):
            return sorted(self._history, key=lambda m: -m.id)[:limit]

        async def iter_messages(self, entity, min_id=0, limit=300):
            for message in sorted(self._history, key=lambda m: -m.id):
                if message.id > min_id:
                    yield message

    with tempfile.TemporaryDirectory() as tmp:
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            Path(tmp) / "s",
            ["p_rabota"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": Path(tmp),
                "dataFolder": Path(tmp),
                "telegram": {"llm_vacancy_filter": False},
            },
        )
        history = [SimpleNamespace(message="старый пост", id=1853)]
        watcher.client = _HistoryClient(history=history)
        # Первый обход только ставит отметку — историю досматривает backfill.
        asyncio.run(watcher._poll_missed_posts(object(), "p_rabota"))
        assert channel_progress.load_last_post_ids(Path(tmp)) == {
            "p_rabota": 1853
        }

        history += [
            SimpleNamespace(
                message="KVINT: Python Backend Developer, @anna_hr", id=1854
            ),
            SimpleNamespace(
                message="QSOFT: Python-разработчик, @other_hr", id=1856
            ),
        ]
        asyncio.run(watcher._poll_missed_posts(object(), "p_rabota"))
        assert watcher.client.forwarded == [("me", 1854), ("me", 1856)]
        assert channel_progress.load_last_post_ids(Path(tmp)) == {
            "p_rabota": 1856
        }

        asyncio.run(watcher._poll_missed_posts(object(), "p_rabota"))
        assert watcher.client.forwarded == [("me", 1854), ("me", 1856)]


def test_reposted_vacancy_is_not_delivered_again_after_restart():
    """Виденное переживает перезапуск: тот же текст из другого канала не
    приходит в бот повторно (13 повторов p_rabota/job_python/rabotapython)."""
    post = "Python-разработчик, удалённо. hr@acme.ru\n" + "описание " * 20
    with tempfile.TemporaryDirectory() as tmp:
        params = {
            "outputFileDirectory": Path(tmp),
            "dataFolder": Path(tmp),
            "telegram": {"llm_vacancy_filter": False},
        }
        make = lambda: telegram_watcher.TelegramWatcher(  # noqa: E731
            1,
            "h",
            Path(tmp) / "s",
            ["job_python"],
            ["python"],
            [],
            "me",
            params,
        )
        first = make()
        first.client = _FakeClient()
        asyncio.run(
            first._handle_post("p_rabota", SimpleNamespace(message=post, id=1))
        )
        assert first.client.forwarded == [("me", 1)]

        restarted = make()  # новый процесс: память пуста
        restarted.client = _FakeClient()
        restarted._seed_seen()
        asyncio.run(
            restarted._handle_post(
                "job_python", SimpleNamespace(message=post, id=7)
            )
        )
        assert restarted.client.forwarded == []
        other = (
            "Python-разработчик, другая компания. hr@acme.ru\n" + "иное " * 20
        )
        asyncio.run(
            restarted._handle_post(
                "job_python", SimpleNamespace(message=other, id=8)
            )
        )
        assert restarted.client.forwarded == [
            ("me", 8)
        ]  # та же почта, другая вакансия


def test_llm_check_post_accepts_format_without_label(monkeypatch):
    """Gemini отвечает «vacancy: да / role: да / remote» без слова FORMAT:."""
    from unittest.mock import MagicMock

    llm = MagicMock()
    llm.invoke.return_value = SimpleNamespace(
        content="VACANCY: ДА\nROLE: ДА\nremote"
    )
    monkeypatch.setattr(
        "backend.ai.provider.get_chat_llm", lambda *a, **k: llm
    )
    verdict = post_filter.check_post_with_llm(
        "Python разработчик, hr@acme.ru",
        "key",
        ["hr@acme.ru"],
        ["Python"],
        "",
        ["remote"],
    )
    assert verdict == (True, True, True, "hr@acme.ru")


def test_watcher_follows_settings_changed_on_the_fly(tmp_path, monkeypatch):
    """Очищенные часы и слова, уровни и чёрный список доходят до
    работающего парсера без перезапуска."""
    (tmp_path / "work_preferences.yaml").write_text(
        "positions: ['Django developer']\nlevels: ['junior']\n"
        "company_blacklist: ['Acme']\ntelegram:\n  watch_keywords: []\n",
        encoding="utf-8",
    )
    watcher = _llm_watcher(
        str(tmp_path), {"active_hours_start": 9, "active_hours_end": 21}
    )
    watcher.parameters["dataFolder"] = tmp_path
    connected = iter([True, False])
    watcher.client = SimpleNamespace(is_connected=lambda: next(connected))
    watcher.channels = []

    async def no_sleep(_):
        pass

    monkeypatch.setattr(telegram_watcher.asyncio, "sleep", no_sleep)
    asyncio.run(watcher._watch_settings())
    assert watcher.keywords == ["django"]
    assert watcher.parameters["levels"] == ["junior"]
    assert watcher.parameters["company_blacklist"] == ["Acme"]
    assert watcher.parameters["telegram"]["active_hours_start"] is None


def test_watcher_respects_company_blacklist(tmp_path, monkeypatch):
    monkeypatch.setattr(
        telegram_watcher, "check_post_with_llm", lambda *args: (True, "")
    )
    watcher = _llm_watcher(str(tmp_path), {"auto_message": True})
    watcher.parameters["company_blacklist"] = ["Acme"]
    asyncio.run(watcher._on_channel_post(_event("Python в Acme, @anna_hr")))
    assert watch_posts.list_watch_posts(tmp_path) == {}


def test_auto_message_uses_template_when_ai_greeting_is_off(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(
        telegram_watcher,
        "generate_first_message",
        lambda *args: pytest.fail("ИИ-приветствие выключено"),
    )
    monkeypatch.setattr(
        telegram_watcher, "resolve_resume", lambda *args: tmp_path / "r.pdf"
    )
    watcher = _llm_watcher(
        str(tmp_path),
        {
            "smart_greeting": False,
            "intro_message_template": "{role}: {link} {лишняя}",
        },
    )
    assert watcher._auto_message_text("Dev", "Python", "t.me/1") == (
        "Dev: t.me/1 {лишняя}",
        str(tmp_path / "r.pdf"),
    )


def test_hours_window_may_cross_midnight():
    from backend.platforms.common.apply_pacing import in_hours

    assert [h for h in range(24) if in_hours(h, 22, 2)] == [0, 1, 22, 23]
    assert [h for h in range(24) if in_hours(h, 9, 11)] == [9, 10]


def test_hours_hold_auto_messages_but_not_ones_scheduled_by_hand(tmp_path):
    from datetime import datetime, timedelta

    now = datetime.now().astimezone()
    asleep = ((now.hour + 2) % 24, (now.hour + 3) % 24)
    send_queue.queue_telegram_send(tmp_path, "auto_hr", "a", "l1", 0, 0)
    send_queue.queue_telegram_send(
        tmp_path,
        "manual_hr",
        "m",
        "l2",
        0,
        0,
        send_at=now - timedelta(minutes=1),
    )
    sent = []
    send_queue.flush_pending_telegram_sends(
        lambda contact, text: sent.append(contact), tmp_path, asleep
    )
    assert sent == ["manual_hr"]
    send_queue.flush_pending_telegram_sends(
        lambda contact, text: sent.append(contact), tmp_path, None
    )
    assert sent == ["manual_hr", "auto_hr"]


def test_post_waits_for_the_ai_when_a_format_is_chosen(monkeypatch):
    """Формат выбран, ИИ молчит: раньше пост терялся навсегда."""
    answers = [None, None, (True, True, True, "hr@acme.io")]
    monkeypatch.setattr(
        telegram_watcher, "check_post_with_llm", lambda *a: answers.pop(0)
    )
    monkeypatch.setattr(telegram_watcher, "RECHECK_SECONDS", 0)
    with tempfile.TemporaryDirectory() as tmp:
        watcher = _llm_watcher(tmp, {})
        from backend.platforms.telegram import ingest

        monkeypatch.setattr(ingest, "work_formats", lambda p: ["remote"])

        async def run():
            await watcher._on_channel_post(_event("Python Dev: hr@acme.io"))
            while watcher._rechecks:
                await asyncio.sleep(0.01)

        asyncio.run(run())
        assert not answers and len(ContactBook(Path(tmp)).all()) == 1


def test_watcher_skips_post_without_contact_or_link(tmp_path):
    watcher = _llm_watcher(str(tmp_path), {"llm_vacancy_filter": False})
    asyncio.run(watcher._on_channel_post(_event("Ищем Python-разработчика")))
    assert watch_posts.list_watch_posts(tmp_path) == {}
    assert watcher.client.forwarded == []


def test_fake_apply_email_from_ai_is_never_put_into_base(
    monkeypatch, tmp_path
):
    monkeypatch.setattr(
        telegram_watcher,
        "check_post_with_llm",
        lambda *a: (True, True, True, "fake@evil.io"),
    )
    watcher = _llm_watcher(str(tmp_path), {})
    asyncio.run(
        watcher._on_channel_post(_event("Python Dev, пишите @anna_hr"))
    )
    assert ContactBook(tmp_path).all() == {}
    [post] = watch_posts.list_watch_posts(tmp_path).values()
    assert post["contacts"] == [{"kind": "telegram", "value": "anna_hr"}]


def test_subscribe_joins_channels_only_when_explicitly_enabled(tmp_path):
    import time as _time

    class SubscribeClient:
        def __init__(self):
            self.calls = []

        async def get_entity(self, channel):
            return SimpleNamespace(left=True)

        async def __call__(self, request):
            self.calls.append(request)

        def remove_event_handler(self, *args):
            pass

        def add_event_handler(self, *args):
            pass

    def make(telegram):
        watcher = telegram_watcher.TelegramWatcher(
            1,
            "h",
            tmp_path / "s",
            ["geekjobs"],
            ["python"],
            [],
            "me",
            {
                "outputFileDirectory": tmp_path,
                "dataFolder": tmp_path,
                "telegram": telegram,
            },
        )
        watcher.client = SubscribeClient()
        # не трогаем сверку удалений и досмотр истории — проверяем вступление
        watcher._last_deleted_reconcile_at = _time.monotonic()
        watcher._backfills_in_progress.add("geekjobs")
        return watcher

    watcher = make({})
    asyncio.run(watcher._subscribe())
    assert watcher.client.calls == []  # по умолчанию аккаунт не вступает

    joining = make({"join_channels": True})
    asyncio.run(joining._subscribe())
    assert len(joining.client.calls) == 1
