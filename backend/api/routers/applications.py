"""Отклики и их этапы."""

from __future__ import annotations

from datetime import datetime
from typing import Optional, cast

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.applications import (
    APPLIED_STATUSES,
    HUB_SOURCE_LABELS,
    hub_public_entry,
    hub_totals,
    same_vacancy,
)
from backend.jobs.applied_log import STAGES, Stage, effective_stage

router = APIRouter()


@router.get("/api/applications")
def get_applications(
    source: Optional[str] = None,
    status: Optional[str] = None,
    q: str = "",
    link: str = "",
    ctx: AppContext = Depends(get_ctx),
) -> list[dict]:
    entries = ctx.applied_log.find_by_company(q)
    if link:
        entries = [e for e in entries if same_vacancy(e, link)]
    if source:
        entries = [e for e in entries if e["source"] == source]
    if status:
        entries = [e for e in entries if e["status"] == status]
    return [{**e, "effective_stage": effective_stage(e)} for e in entries]


class StageUpdate(BaseModel):
    source: str
    external_id: str
    stage: str = ""  # "" — снять ручную отметку


@router.post("/api/applications/stage")
def post_application_stage(
    body: StageUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    if body.stage and body.stage not in STAGES:
        raise HTTPException(status_code=400, detail="Неизвестный этап")
    found = ctx.applied_log.set_stage(
        body.source,
        body.external_id,
        cast(Optional[Stage], body.stage or None),
    )
    if not found:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    return {"ok": True}


class FeedbackUpdate(BaseModel):
    source: str
    external_id: str
    # should_apply — бот пропустил зря, should_skip — откликнулся зря;
    # пусто — снять пометку.
    verdict: str = ""
    reason: str = ""


@router.post("/api/applications/feedback")
def post_application_feedback(
    body: FeedbackUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Это была ошибка» с причиной: пометка хранится в записи журнала и
    уходит в оценку следующих вакансий (job_fit.score_job_fit)."""
    if body.verdict and body.verdict not in ("should_apply", "should_skip"):
        raise HTTPException(400, "Неизвестная пометка")
    entry = ctx.applied_log.set_feedback(
        body.source, body.external_id, body.verdict or None, body.reason
    )
    if entry is None:
        raise HTTPException(404, "Заявка не найдена")
    return {**entry, "effective_stage": effective_stage(entry)}


class ApplyAnywayUpdate(BaseModel):
    source: str
    external_id: str
    on: bool = True


@router.post("/api/applications/apply-anyway")
def post_application_apply_anyway(
    body: ApplyAnywayUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Откликнуться всё равно» на пропущенную вакансию: площадка
    откликнется, когда снова её увидит, — без оценки ИИ, с обычным
    письмом и в пределах лимитов."""
    current = next(
        (
            e
            for e in reversed(ctx.applied_log.find_by_company(""))
            if e["source"] == body.source
            and e["external_id"] == body.external_id
        ),
        None,
    )
    if current is None:
        raise HTTPException(404, "Заявка не найдена")
    if body.on and current["status"] in ("applied", "dry_run"):
        raise HTTPException(409, "На эту вакансию уже откликнулись")
    entry = ctx.applied_log.set_apply_anyway(
        body.source, body.external_id, body.on
    )
    assert entry is not None
    return {**entry, "effective_stage": effective_stage(entry)}


@router.get("/api/applications/hub")
def get_applications_hub(
    feed: int = 400, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Отклики для «Общения» (этап, оценка, собеседование в чате) и счётчики
    для главной. Цифры аналитики — в /api/analytics."""
    now = datetime.now().astimezone()
    entries = ctx.applied_log.find_by_company("")
    sent_entries = [
        e for e in entries if (e.get("status") or "") in APPLIED_STATUSES
    ]
    sent_entries.sort(key=lambda e: e.get("applied_at") or "", reverse=True)
    skipped_entries = [
        e for e in entries if (e.get("status") or "").startswith("skipped_")
    ]
    skipped_entries.sort(key=lambda e: e.get("applied_at") or "", reverse=True)
    seen = {e.get("source") or "other" for e in entries}
    return {
        "generated_at": now.isoformat(),
        "totals": hub_totals(entries, now.date()),
        "sources": [
            {"id": sid, "label": HUB_SOURCE_LABELS.get(sid, sid)}
            for sid in sorted(seen)
        ],
        "applications": [
            hub_public_entry(e)
            for e in sent_entries[: min(max(int(feed), 1), 5000)]
        ],
        "skipped_recent": [hub_public_entry(e) for e in skipped_entries[:120]],
    }
