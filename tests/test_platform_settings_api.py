from types import SimpleNamespace

import yaml
from fastapi.testclient import TestClient

from backend.api import app as server
from backend.api import context


def test_platform_settings_round_trip_isolated(tmp_path, monkeypatch):
    path = tmp_path / "work_preferences.yaml"
    path.write_text(
        "remote: true\ngeekjob:\n  auto_apply: false\n", encoding="utf-8"
    )
    ctx = SimpleNamespace(
        config_file=path, config=yaml.safe_load(path.read_text())
    )

    def reload_config():
        ctx.config = yaml.safe_load(path.read_text())

    ctx.reload_config = reload_config
    monkeypatch.setitem(
        server.app.dependency_overrides, context.get_ctx, lambda: ctx
    )
    client = TestClient(server.app)
    response = client.post(
        "/api/settings/platform-search/geekjob",
        json={
            "values": {
                "search_positions": ["Python"],
                "search_tags": "308,299",
            }
        },
    )
    assert response.status_code == 200
    data = client.get("/api/settings/platform-search").json()
    assert data["geekjob"]["search_positions"] == ["Python"]
    assert "getmatch" not in yaml.safe_load(path.read_text())
    assert (
        client.post(
            "/api/settings/platform-search/geekjob",
            json={"values": {"auto_apply": True}},
        ).status_code
        == 422
    )


def test_score_sample_skips_unscored_and_ai_failures(monkeypatch):
    """Подсказка к ползунку строгости берёт только настоящие оценки ИИ."""
    from backend.jobs.fit_scoring import SCORING_UNAVAILABLE_GAP

    entries = [
        {"score": 7, "gaps": []},
        {"score": None, "gaps": []},  # hh: без оценки
        {"score": 0, "gaps": [SCORING_UNAVAILABLE_GAP]},  # ИИ не ответил
        {"score": 3.5, "gaps": []},
    ]
    log = SimpleNamespace(find_by_company=lambda q: entries)
    monkeypatch.setitem(
        server.app.dependency_overrides,
        context.get_ctx,
        lambda: SimpleNamespace(applied_log=log),
    )
    client = TestClient(server.app, headers={"host": "127.0.0.1:8787"})
    assert client.get("/api/settings/score-sample").json() == {
        "scores": [7.0, 3.5]
    }


def test_selection_rules_become_prompt_lines():
    from backend.jobs import fit_scoring as job_fit

    job_fit.set_selection_rules("без агентств\n  \nне банки ")
    try:
        assert job_fit._rules == "- без агентств\n- не банки"
    finally:
        job_fit.set_selection_rules("")
