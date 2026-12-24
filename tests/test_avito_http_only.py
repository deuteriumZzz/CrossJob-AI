import pytest

from backend.platforms.avito.apply import apply_to_job
from backend.platforms.avito.source import AvitoSource


def test_search_without_browser_explains_limitation():
    with pytest.raises(RuntimeError, match="Avito.*HTTP"):
        AvitoSource(None).search({})


def test_apply_without_browser_explains_limitation():
    with pytest.raises(RuntimeError, match="Avito.*HTTP"):
        apply_to_job(None, "https://www.avito.ru/example")
