"""Разведка Telegram-каналов без подписки (t.me/s)."""

from datetime import datetime, timedelta, timezone

import httpx
import yaml

from backend.outreach.source_registry import SourceRegistry
from backend.platforms.telegram.watch_posts import save_watch_post
from backend.scheduling import runner
from backend.sources import channels as cd


def _params(tmp_path, channels=(), **own):
    data = tmp_path / "data"
    data.mkdir(exist_ok=True)
    out = tmp_path / "out"
    out.mkdir(exist_ok=True)
    (data / "work_preferences.yaml").write_text(
        "positions:\n  - Python Developer\n"
        "telegram:\n  watch_keywords:\n    - python\n"
        "telegram_web:\n  channels: []\n",
        encoding="utf-8",
    )
    return {
        "dataFolder": data,
        "outputFileDirectory": out,
        "telegram": {
            "watch_keywords": ["python"],
            "watch_stop_words": [],
        },
        "telegram_web": {"channels": list(channels), **own},
    }


def _iso(days_ago=0):
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).isoformat()


def test_channels_from_text_sees_links_and_channel_lines_not_hr():
    text = (
        "Ищем Python-разработчика. Связь: @anna_hr\n"
        "Больше вакансий в канале @good_jobs\n"
        "https://t.me/link_jobs/123\n"
    )
    assert cd.channels_from_text(text) == ["good_jobs", "link_jobs"]
    assert cd.channels_from_text(text, exclude=("good_jobs",)) == ["link_jobs"]


def test_discover_channels_adds_good_and_pauses_bad(monkeypatch, tmp_path):
    params = _params(tmp_path)
    out = params["outputFileDirectory"]
    save_watch_post(
        out,
        {
            "channel": "source",
            "link": "https://t.me/source/1",
            "text": (
                "Python. Канал: @good_jobs @stale_jobs @empty_jobs "
                "@nohit_jobs @dead_jobs"
            ),
            "contacts": [],
        },
    )
    now = _iso()

    def fake_fetch(client, username):
        if username == "good_jobs":
            return [
                {"id": 1, "text": "Ищем Python-разработчика", "date": now},
                {"id": 2, "text": "Офисная вакансия", "date": now},
            ]
        if username == "stale_jobs":
            return [{"id": 1, "text": "Python Dev", "date": _iso(60)}]
        if username == "empty_jobs":
            return []
        if username == "nohit_jobs":
            return [{"id": 1, "text": "Java developer", "date": now}]
        if username == "dead_jobs":
            request = httpx.Request("GET", "https://t.me/s/dead_jobs")
            raise httpx.HTTPStatusError(
                "404",
                request=request,
                response=httpx.Response(404, request=request),
            )
        raise AssertionError(username)

    monkeypatch.setattr(cd, "fetch_channel", fake_fetch)
    monkeypatch.setattr(cd, "PAUSE_SECONDS", 0)
    stats = cd.discover_channels(params, "key")
    assert stats == {
        "skipped": False,
        "candidates": 5,
        "checked": 5,
        "accepted": 1,
        "paused": 3,
        "dead": 1,
        "errors": 0,
    }
    assert params["telegram_web"]["channels"] == ["good_jobs"]
    assert params["telegram_web"]["schedule_enabled"] is True
    saved = yaml.safe_load(
        (params["dataFolder"] / "work_preferences.yaml").read_text(
            encoding="utf-8"
        )
    )
    assert saved["telegram_web"]["channels"] == ["good_jobs"]
    assert saved["telegram_web"]["schedule_enabled"] is True

    registry = SourceRegistry(out)
    good = registry.channel("good_jobs")
    assert good["status"] == "active" and good["matches"] == 1
    assert registry.channel("stale_jobs")["status"] == "paused"
    assert registry.channel("empty_jobs")["status"] == "paused"
    assert registry.channel("nohit_jobs")["status"] == "paused"
    assert registry.channel("dead_jobs")["status"] == "dead"

    # второй заход: known/paused/dead не проверяем
    stats = cd.discover_channels(params, "key")
    assert stats["checked"] == 0 and stats["accepted"] == 0


def test_discover_channels_skips_known_and_limits_batch(monkeypatch, tmp_path):
    params = _params(tmp_path, channels=["known_chan"], discovery_batch=2)
    save_watch_post(
        params["outputFileDirectory"],
        {
            "channel": "source",
            "link": "https://t.me/source/1",
            "text": ("Канал: @known_chan @alpha_jobs @beta_jobs @gamma_jobs"),
            "contacts": [],
        },
    )
    asked = []

    def fake_fetch(client, username):
        asked.append(username)
        return [{"id": 1, "text": "Python Dev", "date": _iso()}]

    monkeypatch.setattr(cd, "fetch_channel", fake_fetch)
    monkeypatch.setattr(cd, "PAUSE_SECONDS", 0)
    stats = cd.discover_channels(params, "key")
    assert asked == ["alpha_jobs", "beta_jobs"]
    assert stats["checked"] == 2 and stats["accepted"] == 2


def test_scan_telegram_web_discovers_channels_before_scan(monkeypatch):
    calls = []
    monkeypatch.setattr(
        runner,
        "discover_channels",
        lambda *a, **k: calls.append("discover"),
    )
    monkeypatch.setattr(
        runner,
        "scan_web_channels",
        lambda *a, **k: calls.append("scan") or 7,
    )
    monkeypatch.setattr(
        runner,
        "enrich_watch_posts",
        lambda *a, **k: calls.append("enrich"),
    )
    assert runner.scan_telegram_web({}, "key") == 7
    assert calls == ["discover", "scan", "enrich"]

    calls.clear()
    import threading

    stop = threading.Event()
    stop.set()
    assert runner.scan_telegram_web({}, "key", stop_event=stop) == 0
    assert calls == ["discover"]
