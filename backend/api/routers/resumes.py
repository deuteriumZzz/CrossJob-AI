"""Загрузка резюме."""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from backend.api.context import AppContext, get_ctx
from backend.api.services import resume_studio
from backend.api.services.resumes import (
    RESUME_SLOTS,
    check_slot,
    put_resume,
    slot_info,
    undo_resume,
)

router = APIRouter()


async def _pdf(file: UploadFile) -> bytes:
    content = await file.read()
    if not content.startswith(b"%PDF-"):
        raise HTTPException(400, "Это не PDF — загрузите файл в формате PDF.")
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(
            400, "Файл больше 20 МБ — его не примут ни площадки, ни Telegram."
        )
    return content


@router.post("/api/resume/add")
async def post_resume_add(
    file: UploadFile = File(...), ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Новый лист в веер: место по языку выбирает приложение."""
    content = await _pdf(file)
    return {
        "kind": resume_studio.add_resume(ctx, content, file.filename or "")
    }


@router.get("/api/resume/cards")
def get_resume_cards(ctx: AppContext = Depends(get_ctx)) -> dict:
    return resume_studio.cards(ctx)


@router.post("/api/resume/upload")
async def post_resume_upload(
    kind: str,
    file: UploadFile = File(...),
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Русское (primary) или английское (linkedin) резюме — сразу для писем,
    площадок, Telegram и анкет. Прежнее вернёт /api/resume/undo."""
    check_slot(kind)
    content = await _pdf(file)
    put_resume(ctx, kind, content, file.filename or "")
    return {"slot": slot_info(ctx, kind), "can_undo": True}


@router.delete("/api/resume/{kind}")
def delete_resume_slot(kind: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Убрать резюме отовсюду. Вернуть можно через /api/resume/undo."""
    if kind.startswith(resume_studio.EXTRA):
        resume_studio.delete_extra(ctx, kind)
        return {"slot": None, "can_undo": False}
    check_slot(kind)
    put_resume(ctx, kind)
    return {"slot": slot_info(ctx, kind), "can_undo": True}


@router.post("/api/resume/undo")
def post_resume_undo(kind: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    check_slot(kind)
    undo_resume(ctx, kind)
    return {"slot": slot_info(ctx, kind)}


@router.get("/api/resume/studio")
def get_resume_studio(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Экран «Резюме»: слоты, файлы, куда что уходит и резюме hh."""
    return resume_studio.studio_snapshot(ctx)


class ResumeKindBody(BaseModel):
    kind: str = "primary"


class ResumeRewriteBody(BaseModel):
    kind: str = "primary"
    answers: Any = ""
    vacancy: str = ""


class ResumeInventBody(BaseModel):
    kind: str = "primary"
    mode: str = "auto"
    answers: Any = ""
    vacancy: str = ""
    keywords: Any = ""
    issues: Any = ""
    quick_wins: Any = ""
    verdict: str = ""


class ResumeRebuildBody(BaseModel):
    kind: str = "primary"
    doc: Optional[dict] = None
    text: str = ""
    mode: str = "replace"
    filename: str = ""


class ResumeVersionBody(BaseModel):
    kind: str = "primary"
    role: str = Field(min_length=1, max_length=60)
    focus: str = Field("", max_length=400)


@router.get("/api/resume/file")
def get_resume_file(
    kind: str, ctx: AppContext = Depends(get_ctx)
) -> FileResponse:
    """Скачать лист под тем именем, под которым его видит HR."""
    path = resume_studio.resume_file(ctx, kind)
    if not path.is_file():
        raise HTTPException(404, "Резюме не загружено")
    slot = kind in RESUME_SLOTS
    name = slot_info(ctx, kind)["name"] if slot else path.name
    return FileResponse(path, media_type="application/pdf", filename=name)


@router.post("/api/resume/main")
def post_resume_main(
    body: ResumeKindBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """С этим листом откликаемся дальше; прежний остаётся в веере."""
    return {"kind": resume_studio.make_main(ctx, body.kind)}


@router.post("/api/resume/versions/roles")
def post_resume_roles(
    body: ResumeKindBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    return {"roles": resume_studio.adjacent_roles(ctx, body.kind)}


@router.post("/api/resume/versions")
def post_resume_version(
    body: ResumeVersionBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    return resume_studio.build_version(ctx, body.kind, body.role, body.focus)


@router.post("/api/resume/roast")
def post_resume_roast(
    body: ResumeKindBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Разбор локального PDF: метрики + структурированный вердикт ИИ."""
    return resume_studio.roast(ctx, body.kind)


@router.post("/api/resume/questions")
def post_resume_questions(
    body: ResumeKindBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Вопросы кандидату, ответы на которые усилят резюме."""
    return resume_studio.questions(ctx, body.kind)


@router.post("/api/resume/rewrite")
def post_resume_rewrite(
    body: ResumeRewriteBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Переписать резюме по ответам (только факты из источника)."""
    return resume_studio.rewrite(ctx, body.kind, body.answers, body.vacancy)


@router.post("/api/resume/invent")
def post_resume_invent(
    body: ResumeInventBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Режим агента: дополнить резюме правдоподобными фактами —
    автоматически по пробелам аналитики или вручную по ответам."""
    return resume_studio.invent(
        ctx,
        body.kind,
        body.mode,
        body.answers,
        body.vacancy,
        body.keywords,
        body.issues,
        body.quick_wins,
        body.verdict,
    )


@router.post("/api/resume/rebuild")
def post_resume_rebuild(
    body: ResumeRebuildBody, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Собрать PDF из переписанного резюме: заменить слот или сохранить
    новым файлом (в Telegram-вложения)."""
    return resume_studio.rebuild(
        ctx,
        body.kind,
        doc=body.doc,
        text=body.text,
        mode=body.mode,
        filename=body.filename,
    )
