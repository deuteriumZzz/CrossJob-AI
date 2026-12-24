"""Подготовка к собеседованию."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.applications import entry_or_404
from backend.api.services.readiness import RESUME_FILENAME_BY_SOURCE
from backend.core.constants import RESUME_PDF
from backend.interview.calendar import build_ics
from backend.interview.preparation import evaluate_answer, generate_questions
from backend.interview.service import prepare_interview

router = APIRouter()


class PrepRequest(BaseModel):
    source: str
    external_id: str


@router.post("/api/applications/prep")
def post_interview_prep(
    body: PrepRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Справка к интервью: готовая из журнала или новая (~20 с на LLM)."""
    entry = ctx.applied_log.find_by_source_and_external_id(
        body.source, body.external_id
    )
    if entry is None:
        raise HTTPException(404, "Заявка не найдена")
    prep = prepare_interview(ctx.config, ctx.llm_api_key, entry)
    if not prep:
        raise HTTPException(
            502, "Не удалось подготовить справку — ИИ не ответил"
        )
    return {"prep": prep}


@router.get("/api/applications/ics")
def get_interview_ics(
    source: str,
    external_id: str,
    start: str,
    duration: int = 60,
    ctx: AppContext = Depends(get_ctx),
) -> Response:
    """.ics для интервью — время вводится в дашборде (datetime-local,
    локальное время машины)."""
    entry = entry_or_404(ctx, source, external_id)
    try:
        moment = datetime.fromisoformat(start)
    except ValueError:
        raise HTTPException(400, "Неверная дата")
    if moment.tzinfo is None:
        moment = moment.astimezone()
    title = f"Интервью — {entry['company']} — {entry['title']}"
    return Response(
        build_ics(moment, title, entry["link"], entry["link"], duration),
        media_type="text/calendar",
        headers={
            "Content-Disposition": 'attachment; filename="interview.ics"'
        },
    )


@router.post("/api/interview/questions")
def post_interview_questions(
    body: PrepRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Вопросы тренажёра — один раз генерируются и сохраняются."""
    entry = entry_or_404(ctx, body.source, body.external_id)
    questions = entry.get("interview_questions")
    if not questions:
        try:
            questions = generate_questions(
                entry["title"],
                entry["company"],
                entry.get("gaps") or [],
                ctx.llm_api_key,
            )
        except Exception as e:
            raise HTTPException(502, f"ИИ не ответил: {e}")
        ctx.applied_log.update_fields(
            body.source, body.external_id, interview_questions=questions
        )
    return {"questions": questions}


class AnswerCheck(BaseModel):
    source: str
    external_id: str
    question: str
    answer: str


@router.post("/api/interview/feedback")
def post_interview_feedback(
    body: AnswerCheck, ctx: AppContext = Depends(get_ctx)
) -> dict:
    entry = entry_or_404(ctx, body.source, body.external_id)
    if not body.answer.strip():
        raise HTTPException(400, "Пустой ответ")
    data_folder = ctx.config["dataFolder"]
    # Было захардкожено на resume.pdf независимо от площадки — тренажёр
    # оценивал ответы на международную вакансию (LinkedIn и т.п.) по
    # русскому резюме, а если resume.pdf вообще не было загружено (только
    # resume_linkedin.pdf), падало с "ИИ не ответил" — вводящей в
    # заблуждение ошибкой не про ИИ, а про отсутствующий файл. Тот же
    # выбор файла по площадке, что уже в _resume_readiness().
    resume = data_folder / RESUME_FILENAME_BY_SOURCE.get(
        body.source, RESUME_PDF
    )
    if not resume.exists():
        resume = data_folder / RESUME_PDF
    if not resume.exists():
        raise HTTPException(
            404, "Резюме не найдено — загрузите в «Мои резюме»"
        )
    try:
        feedback = evaluate_answer(
            resume, entry["title"], body.question, body.answer, ctx.llm_api_key
        )
    except Exception as e:
        raise HTTPException(502, f"ИИ не ответил: {e}")
    return {"feedback": feedback}
