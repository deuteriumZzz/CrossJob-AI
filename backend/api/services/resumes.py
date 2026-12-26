"""Файлы резюме и выбор резюме для площадки."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Optional, get_args

from fastapi import HTTPException

from backend.api.context import AppContext
from backend.core.config_editor import set_source_field
from backend.core.constants import RESUME_PDF, RESUME_PDF_LINKEDIN
from backend.outreach.telegram_watcher import TELEGRAM_FOLDER
from backend.resume.routing import (
    ResumeChannel,
    resolve_resume,
    resolve_resume_name,
    resume_relative_name,
)

CHANNELS = get_args(ResumeChannel)


def telegram_resume_list(ctx: AppContext) -> list[dict]:
    folder = ctx.config["dataFolder"] / TELEGRAM_FOLDER
    own = sorted(folder.glob("*.pdf")) if folder.exists() else []
    return [{"name": p.name, "size": p.stat().st_size} for p in own]


def telegram_resume_options(ctx: AppContext) -> list[dict]:
    """Резюме для выбора под сообщением: по маршруту Telegram (рус./англ.)
    из «Мои резюме». Один файл на оба языка — одна кнопка."""
    options: list[dict] = []
    for russian, lang in ((True, "рус."), (False, "англ.")):
        path = resolve_resume(ctx.config, "telegram", russian)
        name = resume_relative_name(ctx.config, path)
        if not name:
            continue
        same = next((o for o in options if o["name"] == name), None)
        if same is not None:
            same["label"] = path.stem if path else name
            same["russian"] = None
            continue
        options.append(
            {
                "name": name,
                "label": f"{path.stem if path else name} · {lang}",
                "russian": russian,
            }
        )
    return options


def resume_path_or_400(ctx: AppContext, name: str) -> Optional[Path]:
    if not name:
        return None
    path = resolve_resume_name(ctx.config, name)
    if path is None or not path.exists():
        raise HTTPException(
            400, "Резюме не найдено — загрузите в «Мои резюме»"
        )
    return path


# «Мои резюме»: русское и английское — одни на всё приложение. Каждое лежит
# дважды: под постоянным именем (его читают площадки) и в data_folder/telegram
# под своим (это имя видит HR в письме, Telegram и анкете).
RESUME_SLOTS = {
    "primary": (RESUME_PDF, "ru"),
    "linkedin": (RESUME_PDF_LINKEDIN, "en"),
}
# последняя замена или удаление — для «Отменить»
resume_undo: dict[str, dict] = {}


def check_slot(kind: str) -> None:
    if kind not in RESUME_SLOTS:
        raise HTTPException(400, "Неизвестное место для резюме")


def slot_path(ctx: AppContext, kind: str) -> Path:
    data_folder: Path = ctx.config["dataFolder"]
    return data_folder / RESUME_SLOTS[kind][0]


def _routes(kind: str) -> list[str]:
    return [f"{channel}_{RESUME_SLOTS[kind][1]}" for channel in CHANNELS]


def _named_copies(ctx: AppContext, kind: str) -> list[Path]:
    """Файлы, которые на этом языке уходят в письма и Telegram."""
    routing = ctx.config.get("resume_routing") or {}
    found = [
        resolve_resume_name(ctx.config, routing.get(r)) for r in _routes(kind)
    ]
    main = [slot_path(ctx, k).resolve() for k in RESUME_SLOTS]
    return [p for p in dict.fromkeys(found) if p and p not in main]


def slot_info(ctx: AppContext, kind: str) -> dict:
    path = slot_path(ctx, kind)
    if not path.is_file():
        return {"kind": kind, "exists": False}
    stat = path.stat()
    content = path.read_bytes()
    name = next(
        (
            p.name
            for p in _named_copies(ctx, kind)
            if p.read_bytes() == content
        ),
        path.name,
    )
    return {
        "kind": kind,
        "exists": True,
        "name": name,
        "size": stat.st_size,
        "updated_at": datetime.fromtimestamp(stat.st_mtime)
        .astimezone()
        .isoformat(),
    }


def _set_routes(ctx: AppContext, routes: dict[str, str]) -> None:
    for key, value in routes.items():
        set_source_field(
            ctx.config_file, "resume_routing", key, value, quote=True
        )
    ctx.reload_config()


def _stash(path: Path) -> Optional[Path]:
    """Прежний файл уезжает в .prev — его вернёт «Отменить»."""
    if not path.is_file():
        return None
    backup = path.with_name(path.name + ".prev")
    path.replace(backup)
    return backup


def put_resume(
    ctx: AppContext, kind: str, content: bytes = b"", filename: str = ""
) -> None:
    """Заменяет резюме везде сразу; пустое содержимое — убирает."""
    routing = ctx.config.get("resume_routing") or {}
    others = {
        p for k in RESUME_SLOTS if k != kind for p in _named_copies(ctx, k)
    }
    touched = [slot_path(ctx, kind)]
    touched += [p for p in _named_copies(ctx, kind) if p not in others]
    named = None
    if content:
        stem = re.sub(r"[^\w\-—() ]+", "_", Path(filename or "resume").stem)
        stem = stem.strip("_ ")[:60] or "resume"
        folder = (ctx.config["dataFolder"] / TELEGRAM_FOLDER).resolve()
        folder.mkdir(parents=True, exist_ok=True)
        named = folder / f"{stem}.pdf"
        if named in others:  # оба файла зовут одинаково
            named = folder / f"{stem} ({RESUME_SLOTS[kind][1].upper()}).pdf"
        if named not in touched:
            touched.append(named)
    resume_undo[kind] = {
        "files": [(path, _stash(path)) for path in touched],
        "routes": {r: routing.get(r) or "" for r in _routes(kind)},
    }
    if named is not None:
        for path in (touched[0], named):
            path.write_bytes(content)
    value = resume_relative_name(ctx.config, named)
    _set_routes(ctx, {r: value for r in _routes(kind)})


def undo_resume(ctx: AppContext, kind: str) -> None:
    state = resume_undo.pop(kind, None)
    if state is None:
        raise HTTPException(409, "Отменять нечего")
    for path, backup in state["files"]:
        path.unlink(missing_ok=True)
        if backup is not None and backup.is_file():
            backup.replace(path)
    _set_routes(ctx, state["routes"])
