import os
import sys
import tempfile
from pathlib import Path

import httpx
import pytest

from backend.core.logging import logger
from backend.jobs import pay

# Тесты не должны поднимать фоновый тикер приложения (он бы взял реальный
# data_folder и мог запустить настоящий Telegram-шлюз) — TestClient с
# lifespan в тестах платформенной авторизации иначе делает именно это.
os.environ.setdefault("CROSSJOB_QUIET", "1")

# Тесты не должны писать в рабочий log/app.log бота — иначе в нём
# вперемешку с настоящими прогонами оказываются тысячи строк от
# фейковых вакансий, и по логу уже не разобрать реальное падение.
logger.remove()
logger.add(sys.stderr, level="WARNING")
# Курсы валют в тестах — запасные, в сеть не ходим.
pay.ECB_URL = "http://127.0.0.1:9/"
# И вообще никуда: забытая заглушка 25.12 дошла до настоящего LinkedIn.
_real_request = httpx.HTTPTransport.handle_request


def _local_only(self, request):
    if request.url.host not in ("127.0.0.1", "localhost"):
        raise AssertionError(f"Тест пошёл в сеть: {request.url}")
    return _real_request(self, request)


httpx.HTTPTransport.handle_request = _local_only


def _make_data_folder(tmp: str) -> Path:
    data_folder = Path(tmp) / "data_folder"
    data_folder.mkdir()
    (data_folder / "secrets.yaml").write_text(
        "llm_api_key: 'sk-test'\n", encoding="utf-8"
    )
    (data_folder / "work_preferences.yaml").write_text(
        "remote: true\n"
        "positions: []\n"
        "locations: []\n"
        "distance: 10\n"
        "\n"
        "headhunter:\n"
        "  auto_apply: false\n"
        "  schedule_enabled: false\n"
        "  interval_hours: 3\n"
        "\n"
        "telegram:\n"
        "  channels: []\n"
        "  intro_message_template: >-\n"
        "    Исходное сообщение для {role}.\n"
        "    Продолжение шаблона.\n",
        encoding="utf-8",
    )
    return data_folder


@pytest.fixture(autouse=True)
def _no_ai_waiting(monkeypatch):
    """Тесты не ждут минутный лимит ИИ и не мешают друг другу."""
    from backend.ai import patience

    monkeypatch.setattr(patience, "WAITS", (0, 0))
    patience.reset()
    yield
    patience.reset()


@pytest.fixture(autouse=True)
def _telegram_may_send(monkeypatch):
    """Приложение, поднятое в одном тесте, закрывает отправку в Telegram
    на весь процесс. Каждый тест начинает с открытой."""
    from backend.platforms.telegram import gateway

    monkeypatch.setattr(gateway, "_send_gate", lambda kind: True)


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from backend.api import app as server
    from backend.api import context

    with tempfile.TemporaryDirectory() as tmp:
        data_folder = _make_data_folder(tmp)
        context.set_data_folder(data_folder)
        yield TestClient(server.app)
        context.set_data_folder(Path("data_folder"))
