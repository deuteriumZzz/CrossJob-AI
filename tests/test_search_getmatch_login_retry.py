import tempfile
from pathlib import Path
from unittest.mock import patch

import pytest

import main


def _parameters(data_folder: Path) -> dict:
    (data_folder / "resume.pdf").write_bytes(b"%PDF-fake")
    secrets_file = data_folder / "secrets.yaml"
    secrets_file.write_text(
        "llm_api_key: 'sk-test'\ngetmatch:\n  email: 'test@example.com'\n",
        encoding="utf-8",
    )
    return {
        "dataFolder": data_folder,
        "secretsFile": secrets_file,
        "outputFileDirectory": data_folder,
        "getmatch": {"auto_apply": True},
    }


def test_search_getmatch_does_not_open_browser_for_missing_session(tmp_path):
    parameters = _parameters(tmp_path)
    with patch("main.is_still_blocked", return_value=False), patch(
        "main.has_saved_session", return_value=False
    ), patch("main.GetMatchSource.search", return_value=[]), patch(
        "main.GetMatchSession"
    ) as session_cls:
        with pytest.raises(main.HttpSessionRequired):
            main.search_getmatch(parameters, "sk-test")
        session_cls.assert_not_called()
