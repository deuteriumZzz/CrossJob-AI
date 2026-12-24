"""Загрузка резюме."""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from backend.api.context import AppContext, get_ctx
from backend.api.services.resumes import (
    RESUME_SLOTS,
    check_slot,
    put_resume,
    slot_info,
    slot_path,
    telegram_resume_list,
    undo_resume,
)
from backend.outreach.telegram_watcher import TELEGRAM_FOLDER
from backend.resume.plain_text import candidate_name

router = APIRouter()


@router.post("/api/resume/upload")
async def post_resume_upload(
    kind: str,
    file: UploadFile = File(...),
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Русское (primary) или английское (linkedin) резюме — сразу для писем,
    площадок, Telegram и анкет. Прежнее вернёт /api/resume/undo."""
    check_slot(kind)
    content = await file.read()
    if not content.startswith(b"%PDF-"):
        raise HTTPException(400, "Это не PDF — загрузите файл в формате PDF.")
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(
            400, "Файл больше 20 МБ — его не примут ни площадки, ни Telegram."
        )
    put_resume(ctx, kind, content, file.filename or "")
    return {"slot": slot_info(ctx, kind), "can_undo": True}


@router.delete("/api/resume/{kind}")
def delete_resume_slot(kind: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Убрать резюме отовсюду. Вернуть можно через /api/resume/undo."""
    check_slot(kind)
    put_resume(ctx, kind)
    return {"slot": slot_info(ctx, kind), "can_undo": True}


@router.post("/api/resume/undo")
def post_resume_undo(kind: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    check_slot(kind)
    undo_resume(ctx, kind)
    return {"slot": slot_info(ctx, kind)}


@router.get("/api/resume/slots")
def get_resume_slots(ctx: AppContext = Depends(get_ctx)) -> dict:
    routes = set((ctx.config.get("resume_routing") or {}).values())
    extra = [
        r
        for r in telegram_resume_list(ctx)
        if f"{TELEGRAM_FOLDER}/{r['name']}" not in routes
    ]
    return {
        "slots": {k: slot_info(ctx, k) for k in RESUME_SLOTS},
        "extra": extra,
    }


@router.get("/api/resume/preview")
def get_resume_preview(kind: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Что ИИ прочитает из PDF: тот же текст, по которому пишутся письма."""
    check_slot(kind)
    path = slot_path(ctx, kind)
    if not path.is_file():
        raise HTTPException(404, "Резюме не загружено")
    from pdfminer.high_level import extract_text

    from backend.jobs.market_stats import extract_skills

    try:
        text = extract_text(str(path))
    except Exception as e:  # битый PDF — говорим прямо
        raise HTTPException(
            400, "PDF не читается — сохраните его заново и загрузите ещё раз."
        ) from e
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return {
        "name": candidate_name(ctx.config, path),
        "skills": extract_skills(text),
        "chars": len(text),
        "text": text[:20000],
    }
