"""Локальный сервер приложения: защита запросов, роутеры, интерфейс."""

from __future__ import annotations

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import MutableHeaders

from backend.api.context import agent_on, is_started, user_data_folder
from backend.api.routers import (
    ai_settings,
    analytics,
    applications,
    campaigns,
    chats,
    companies,
    forms,
    headhunter,
    hr_drafts,
    interview,
    limits,
    mail,
    offers,
    platform_auth,
    resumes,
    runs,
    search_settings,
    settings_hub,
    setup,
    source_settings,
    status,
    system,
    telegram_account,
    telegram_posts,
    telegram_settings,
)
from backend.api.services.background import start_mail_ticker
from backend.api.services.headhunter import (
    hh_continuous,
    hh_letter_defaults,
    hh_news,
    hh_reply_session,
    hh_room,
    hh_session,
)
from backend.platforms.headhunter import schedule as hh_schedule
from backend.platforms.telegram.gateway import active_watcher

# Без STATIC_DIR окно приложения было бы пустым и без ошибки в логах: в
# сборке PyInstaller файлы интерфейса лежат в sys._MEIPASS.
_MEIPASS = getattr(sys, "_MEIPASS", None)
STATIC_DIR = (
    Path(_MEIPASS) if _MEIPASS else Path(__file__).resolve().parents[2]
) / "frontend"


@asynccontextmanager
async def _lifespan(_app):
    # CROSSJOB_QUIET=1 — сервер для проверки интерфейса на ваших данных: без фоновой
    # рассылки, поиска и проверок (ничего не отправит и не запустит сам).
    if not os.environ.get("CROSSJOB_QUIET"):
        start_mail_ticker()
        hh_schedule.start(
            user_data_folder() / "hh",
            hh_session,
            hh_news,
            hh_reply_session,
            extra=hh_letter_defaults,
            continuous=hh_continuous,
            room=hh_room,
            started=is_started,
            replying=lambda: agent_on("bot"),
        )
    yield
    if (parser := active_watcher()) is not None:
        parser.stop()
    hh_session.cancel()
    hh_reply_session.cancel()


app = FastAPI(title="CrossJob-AI", lifespan=_lifespan)

# "testserver" — адрес TestClient в тестах; снаружи до него не достучаться.
_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1", "testserver"}
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class _LocalUi:
    """Доступ только с этого компьютера и свежие файлы интерфейса.

    Сервер слушает только 127.0.0.1, но браузер пользователя может
    постучаться к нему с любого открытого сайта. Host не локальный —
    это DNS-rebinding (чужой домен, указывающий на 127.0.0.1): так сайт
    смог бы читать ответы. Origin чужой у изменяющего запроса — CSRF
    (в том числе multipart-загрузка резюме, которую браузер шлёт без
    предварительной проверки).

    Файлы интерфейса браузер обязан сверять при каждой загрузке — иначе
    после обновления он показывал старую копию стилей и скриптов.

    Обычный ASGI-класс, а не @app.middleware: тот заводит на каждый файл
    отдельную задачу с очередью, а файлов у страницы больше сотни."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        if scope["path"].startswith("/api/"):
            refusal = _refusal(Request(scope))
            return await (refusal or self.app)(scope, receive, send)

        async def fresh(message):
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "no-cache"
            await send(message)

        await self.app(scope, receive, fresh)


def _refusal(request: Request) -> JSONResponse | None:
    if request.url.hostname not in _LOCAL_HOSTS:
        return JSONResponse({"detail": "Недоверенный адрес"}, 403)
    origin = request.headers.get("origin")
    if (
        request.method not in _SAFE_METHODS
        and origin is not None
        and urlparse(origin).hostname not in _LOCAL_HOSTS
    ):
        return JSONResponse({"detail": "Запрос с чужого сайта"}, 403)
    return None


app.add_middleware(_LocalUi)

for _module in (
    ai_settings,
    analytics,
    applications,
    campaigns,
    chats,
    companies,
    forms,
    headhunter,
    hr_drafts,
    interview,
    limits,
    mail,
    offers,
    platform_auth,
    resumes,
    runs,
    search_settings,
    settings_hub,
    setup,
    source_settings,
    status,
    system,
    telegram_account,
    telegram_posts,
    telegram_settings,
):
    app.include_router(_module.router)

# После роутеров: статика забирает все остальные пути.
if STATIC_DIR.exists():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
