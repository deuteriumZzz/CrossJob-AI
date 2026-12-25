"""Сбои для Механика: только свежие, и только у тех, кто до сих пор молчит."""

import json
import time
from datetime import datetime, timedelta, timezone


def test_alerts_list_fresh_failures(client):
    from backend.api import context
    from backend.scheduling import state

    ctx = context.get_ctx()
    now = datetime.now(timezone.utc)
    iso = lambda minutes: (now - timedelta(minutes=minutes)).isoformat()
    (ctx.output_folder / ".llm_provider_status.json").write_text(
        json.dumps(
            {
                "gemini": {
                    "last_error_at": iso(1),
                    "last_error_kind": "rate_limit",
                },
                "groq": {"last_error_at": iso(2), "last_ok_at": iso(1)},
                "mistral": {"last_error_at": iso(60)},
            }
        )
    )
    hh = context.user_data_folder() / "hh"
    hh.mkdir(parents=True, exist_ok=True)
    (hh / ".ai_errors.json").write_text(
        json.dumps(
            {
                "groq": {
                    "text": "Groq: ключ не принят (401)",
                    "at": time.time() - 30,
                }
            }
        )
    )
    state.record_run_result(
        ctx.output_folder,
        "avito",
        run_at=datetime.now(),
        next_run=datetime.now(),
        status="error",
        error="chrome not reachable",
    )
    items = client.get("/api/agent/alerts").json()["items"]
    texts = {x["text"]: x["source"] for x in items}
    assert texts.pop("Gemini: лимит запросов (429)") == ""
    assert texts.pop("Groq: ключ не принят (401)") == ""
    (left,) = texts.items()
    assert "Chrome" in left[0] and left[1] == "avito"
    late = client.get(f"/api/agent/alerts?since={time.time() + 5}").json()
    assert late["items"] == []


def test_routers_never_blink_while_state_is_reread(tmp_path, monkeypatch):
    """Перечитывание ai.json не прячет свою сеть от соседнего запроса."""
    from types import SimpleNamespace

    from backend.ai import provider_chain

    monkeypatch.setattr(provider_chain, "_routers", {})
    provider_chain._state_path(tmp_path).write_text(
        json.dumps(
            {
                "chain": ["my.router"],
                "keys": {"my.router": "k"},
                "routers": {"my.router": {"label": "My", "model": "m"}},
            }
        )
    )
    provider_chain._load_state(tmp_path)
    seen = []

    def loads(text):
        seen.append("my.router" in provider_chain._routers)
        return json.loads(text)

    monkeypatch.setattr(provider_chain, "json", SimpleNamespace(loads=loads))
    assert provider_chain._load_state(tmp_path)["chain"] == ["my.router"]
    assert seen == [True]
