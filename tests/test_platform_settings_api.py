from types import SimpleNamespace

import yaml
from fastapi.testclient import TestClient

from src.webui import api


def test_platform_settings_round_trip_isolated(tmp_path, monkeypatch):
    path = tmp_path / "work_preferences.yaml"
    path.write_text("remote: true\ngeekjob:\n  auto_apply: false\n", encoding="utf-8")
    ctx = SimpleNamespace(config_file=path, config=yaml.safe_load(path.read_text()))

    def reload_config():
        ctx.config = yaml.safe_load(path.read_text())

    ctx.reload_config = reload_config
    monkeypatch.setitem(api.app.dependency_overrides, api.get_ctx, lambda: ctx)
    client = TestClient(api.app)
    response = client.post("/api/settings/platform-search/geekjob", json={"values": {
        "careful": False, "filter_remote": False, "filter_onsite": True,
        "search_positions": ["Python"], "search_tags": "308,299",
    }})
    assert response.status_code == 200
    data = client.get("/api/settings/platform-search").json()
    assert data["geekjob"]["search_positions"] == ["Python"]
    assert data["geekjob"]["careful"] is False
    assert data["getmatch"]["careful"] is True
    assert "getmatch" not in yaml.safe_load(path.read_text())
    assert client.post("/api/settings/platform-search/geekjob", json={
        "values": {"auto_apply": True}
    }).status_code == 422
