"""Вход на площадки."""

from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend.api.context import AppContext, get_ctx
from backend.platforms.common import auth as platform_auth

router = APIRouter()


class PlatformAuthSubmit(BaseModel):
    fields: dict[str, str] = Field(default_factory=dict, max_length=4)


def _check_platform_auth_local(request: Request) -> None:
    from ipaddress import ip_address

    try:
        client = request.client
        host = urlsplit("//" + request.headers.get("host", ""))
        origin = request.headers.get("origin")
        valid = (
            client is not None
            and ip_address(client.host).is_loopback
            and host.hostname in ("localhost", "127.0.0.1", "::1")
            and not host.username
            and not host.password
            and (
                origin is None
                or (
                    urlsplit(origin).scheme == request.url.scheme
                    and urlsplit(origin).netloc.lower() == host.netloc.lower()
                )
            )
            and request.headers.get("sec-fetch-site", "none")
            in ("none", "same-origin")
        )
    except ValueError:
        valid = False
    if not valid:
        raise HTTPException(
            403, "Доступ разрешён только из локального интерфейса"
        )


def _platform_auth_call(request: Request, operation, *args):
    _check_platform_auth_local(request)
    if request.headers.get("X-CrossJob-Auth") != "1":
        raise HTTPException(403, "Требуется заголовок X-CrossJob-Auth")
    try:
        return operation(get_ctx().output_folder, *args)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            503, "Не удалось выполнить действие входа"
        ) from exc


@router.get("/api/platform-auth")
def get_platform_auth(
    request: Request, ctx: AppContext = Depends(get_ctx)
) -> dict:
    _check_platform_auth_local(request)
    return platform_auth.status(ctx.output_folder)


@router.get("/api/platform-auth/{platform}/status")
def platform_auth_status(platform: str, request: Request) -> dict:
    _check_platform_auth_local(request)
    try:
        return platform_auth.status(get_ctx().output_folder, platform)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.post("/api/platform-auth/{platform}/start")
def start_platform_auth(platform: str, request: Request) -> dict:
    return _platform_auth_call(request, platform_auth.start, platform)


@router.post("/api/platform-auth/{platform}/browser")
def browser_platform_auth(platform: str, request: Request) -> dict:
    return _platform_auth_call(request, platform_auth.start_browser, platform)


@router.post("/api/platform-auth/{platform}/submit")
def submit_platform_auth(
    platform: str, body: PlatformAuthSubmit, request: Request
) -> dict:
    return _platform_auth_call(
        request, platform_auth.submit, platform, body.fields
    )


@router.post("/api/platform-auth/{platform}/finish")
def finish_platform_auth(platform: str, request: Request) -> dict:
    return _platform_auth_call(request, platform_auth.finish, platform)


@router.post("/api/platform-auth/{platform}/cancel")
def cancel_platform_auth(platform: str, request: Request) -> dict:
    return _platform_auth_call(request, platform_auth.cancel, platform)


@router.post("/api/platform-auth/{platform}/logout")
def logout_platform_auth(platform: str, request: Request) -> dict:
    return _platform_auth_call(request, platform_auth.logout, platform)
