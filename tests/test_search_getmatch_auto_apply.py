import tempfile
from pathlib import Path

import pytest

import main


def test_auto_apply_requires_http_session_without_starting_browser(tmp_path, monkeypatch):
    (tmp_path / "resume.pdf").write_bytes(b"%PDF-fake")
    monkeypatch.setattr(main.GetMatchSource, "search", lambda self, config: [])
    monkeypatch.setattr(main, "has_saved_session", lambda *args: False)
    monkeypatch.setattr(main.GetMatchSession, "ensure_logged_in", lambda *args: pytest.fail("browser login"))
    parameters = {
        "dataFolder": tmp_path,
        "outputFileDirectory": tmp_path,
        "getmatch": {"auto_apply": True},
    }
    with pytest.raises(main.HttpSessionRequired, match="HTTP"):
        main.search_getmatch(parameters, "sk-test")
