from pathlib import Path
from unittest.mock import patch

import pytest

from backend.platforms.getmatch import pipeline as getmatch_pipeline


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
    with patch(
        "backend.platforms.getmatch.pipeline.is_still_blocked",
        return_value=False,
    ), patch(
        "backend.platforms.getmatch.pipeline.has_saved_session",
        return_value=False,
    ), patch(
        "backend.platforms.getmatch.pipeline.GetMatchSource.search",
        return_value=[],
    ):
        with pytest.raises(getmatch_pipeline.HttpSessionRequired):
            getmatch_pipeline.search_getmatch(parameters, "sk-test")
