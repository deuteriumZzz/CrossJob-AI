import pytest

from src.job_sources.avito.source import AvitoSource
from src.job_sources.avito.apply import apply_to_job


def test_search_without_browser_explains_limitation():
    with pytest.raises(RuntimeError, match="Avito.*HTTP"):
        AvitoSource(None).search({})


def test_apply_without_browser_explains_limitation():
    with pytest.raises(RuntimeError, match="Avito.*HTTP"):
        apply_to_job(None, "https://www.avito.ru/example")
