from dataclasses import dataclass

from backend.platforms.telegram.mapping import telegram_message_to_job
from backend.platforms.telegram.source import (
    _matches_any,
    passes_telegram_filters,
)


@dataclass
class FakeMessage:
    id: int
    text: str


def test_telegram_message_to_job_maps_fields():
    message = FakeMessage(
        id=42, text="Ищем Python разработчика\nУдалённо, от 200К"
    )
    job = telegram_message_to_job("pythonjobs", message)
    assert job.role == "Ищем Python разработчика"
    assert job.link == "https://t.me/pythonjobs/42"
    assert job.source == "telegram"
    assert job.external_id == "pythonjobs_42"
    assert job.apply_method == "telegram_manual"
    assert "Удалённо" in job.description


def test_matches_any_case_insensitive():
    assert _matches_any("ищем python разработчика", ["Python"]) is True
    assert _matches_any("ищем java разработчика", ["Python"]) is False


def test_passes_telegram_filters_rejects_blacklisted_company_in_text():
    preferences = {"company_blacklist": ["wayfair"]}
    assert (
        passes_telegram_filters("Vacancy at Wayfair, remote", preferences)
        is False
    )


def test_passes_telegram_filters_locations_allowlist_checks_full_text():
    preferences = {"locations": ["Berlin"]}
    assert (
        passes_telegram_filters(
            "Ищем разработчика, Berlin office", preferences
        )
        is True
    )
    assert (
        passes_telegram_filters(
            "Ищем разработчика, Moscow office", preferences
        )
        is False
    )


def test_passes_telegram_filters_applies_stop_words_like_gateway():
    # Поиск по расписанию отсекает то же, что и постоянный шлюз: встроенные
    # маркеры резюме и свои watch_stop_words.
    prefs = {"telegram": {"watch_stop_words": ["офис"]}}
    assert not passes_telegram_filters("#резюме Python developer", prefs)
    assert not passes_telegram_filters("Ищу работу Python-разработчиком", {})
    assert not passes_telegram_filters("Python, офис в Москве", prefs)
    assert passes_telegram_filters("Ищем Python-разработчика, remote", prefs)
