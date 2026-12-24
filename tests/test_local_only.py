from fastapi.testclient import TestClient

from backend.api import app as server


def test_api_rejects_foreign_host_and_origin():
    local = TestClient(server.app, base_url="http://127.0.0.1:8787")
    assert local.get("/api/setup/status").status_code == 200

    rebinding = TestClient(server.app, base_url="http://evil.example:8787")
    assert rebinding.get("/api/setup/status").status_code == 403

    foreign = local.post(
        "/api/pause-all", headers={"Origin": "https://evil.example"}
    )
    assert foreign.status_code == 403
    sandboxed = local.post("/api/pause-all", headers={"Origin": "null"})
    assert sandboxed.status_code == 403
    # Чужой Origin у чтения не мешает: ответ всё равно не отдаст браузер.
    assert (
        local.get(
            "/api/setup/status", headers={"Origin": "https://evil.example"}
        ).status_code
        == 200
    )
