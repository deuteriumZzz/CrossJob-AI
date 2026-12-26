"""Пауза, автозапуск, резервные копии."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.core import autostart
from backend.core.pause import set_paused
from backend.core.theme import save_theme

router = APIRouter()


class PauseAllUpdate(BaseModel):
    paused: bool


@router.post("/api/pause-all")
def post_pause_all(
    body: PauseAllUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Пауза на всё»: отклики, рассылка и переписка от вашего имени разом.
    Флаг в файле — его видит и бот в фоне (служба автозапуска)."""
    from backend.outreach.campaign_sender import stop_campaign_sending

    state = set_paused(ctx.output_folder, body.paused)
    if body.paused:
        stop_campaign_sending(ctx.output_folder)
    return state


class ThemeUpdate(BaseModel):
    theme: Literal["dark", "light", "sys"]


@router.post("/api/settings/theme")
def post_theme(body: ThemeUpdate, ctx: AppContext = Depends(get_ctx)) -> dict:
    save_theme(ctx.output_folder.parent, body.theme)
    return {"theme": body.theme}


class AutostartUpdate(BaseModel):
    enabled: bool


@router.get("/api/settings/autostart")
def get_autostart() -> dict:
    supported = autostart.is_supported()
    return {
        "supported": supported,
        "enabled": autostart.is_enabled() if supported else False,
    }


@router.post("/api/settings/autostart")
def post_autostart(body: AutostartUpdate) -> dict:
    if not autostart.is_supported():
        raise HTTPException(
            400, f"Автозапуск не поддерживается на {sys.platform}."
        )
    try:
        autostart.set_enabled(body.enabled)
    except Exception as e:
        raise HTTPException(500, f"Не удалось изменить автозапуск: {e}")
    return {"supported": True, "enabled": autostart.is_enabled()}


@router.get("/api/backups")
def get_backups(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Резервные копии из daily_backup() (backend/core/backup.py) — раньше
    были видны только по одной строке в подсказке "Где хранятся мои
    данные?", восстановить можно было только руками в файлах."""
    root = ctx.output_folder.parent / "backups"
    if not root.exists():
        return {"backups": []}
    backups = []
    for day_dir in sorted(
        (
            p
            for p in root.iterdir()
            if p.is_dir() and p.name != "_before_restore"
        ),
        reverse=True,
    ):
        files = [f for f in day_dir.iterdir() if f.is_file()]
        if not files:
            continue
        backups.append(
            {
                "date": day_dir.name,
                "files": len(files),
                "size_bytes": sum(f.stat().st_size for f in files),
                # Ручная копия («Сделать копию сейчас») — папка с временем.
                "manual": len(day_dir.name) > 10,
            }
        )
    return {"backups": backups}


@router.post("/api/backups/now")
def post_backups_now(ctx: AppContext = Depends(get_ctx)) -> dict:
    from backend.core.backup import backup_now

    try:
        target = backup_now(ctx.output_folder)
    except FileNotFoundError as e:
        raise HTTPException(409, str(e))
    except OSError as e:
        raise HTTPException(500, f"Копия не сделана: {e}")
    return {"date": target.name, **get_backups(ctx)}


class BackupRestoreRequest(BaseModel):
    date: str


@router.post("/api/backups/restore")
def post_backups_restore(
    body: BackupRestoreRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    import shutil

    from backend.core.backup import BACKUP_FILES, is_backup_name

    if not is_backup_name(body.date):
        raise HTTPException(400, "Неизвестная резервная копия")
    root = ctx.output_folder.parent / "backups"
    source = root / body.date
    if not source.is_dir():
        raise HTTPException(404, f"Резервной копии за {body.date} нет")
    # Снимок текущего состояния перед восстановлением — единственный
    # слот "до отката", не через daily_backup() (та привязана к
    # календарной дате и сегодня наверняка уже отработала), чтобы
    # неверно выбранную дату можно было тут же отменить.
    safety = root / "_before_restore"
    shutil.rmtree(safety, ignore_errors=True)
    safety.mkdir(parents=True)
    restored = []
    for name in BACKUP_FILES:
        current = ctx.output_folder / name
        if current.exists():
            shutil.copy2(current, safety / current.name)
        backed_up = source / Path(name).name
        if backed_up.exists():
            current.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(backed_up, current)
            restored.append(name)
    return {"restored": restored}
