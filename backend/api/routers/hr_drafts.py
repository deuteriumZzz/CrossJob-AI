"""Черновики ответов HR."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.campaigns import draft_resume_display
from backend.api.services.resumes import resume_path_or_400
from backend.api.services.telegram_account import (
    telegram_secrets,
    telegram_session_path,
)
from backend.api.services.telegram_posts import assert_email_draft_sendable
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.outreach.campaign import CampaignStore
from backend.outreach.draft_sender import send_hr_draft
from backend.platforms.telegram.client import TelegramSourceClient
from backend.platforms.telegram.watch_posts import update_watch_post

router = APIRouter()


@router.get("/api/hr-drafts")
def get_hr_drafts(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Очередь «Ждут вашего решения»: все черновики (ответы и
    напоминания в Telegram, письма HR) с вакансией, к которой относятся."""
    by_link = {e["link"]: e for e in ctx.applied_log.find_by_company("")}
    drafts = {
        code: d
        for code, d in DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
        .all()
        .items()
        if not d.get("campaign") and not d.get("starter")
    }

    def _entry(code: str, draft: dict) -> dict:
        resume = draft_resume_display(ctx.config, draft)
        return {
            "code": code,
            **draft,
            "channel": draft.get("channel", "telegram"),
            "company": by_link.get(draft["job_link"], {}).get("company", ""),
            "title": by_link.get(draft["job_link"], {}).get("title", ""),
            "resume_file": resume["name"],
            "resume_russian": resume["russian"],
        }

    return sorted(
        (_entry(code, draft) for code, draft in drafts.items()),
        key=lambda d: d["created_at"],
        reverse=True,
    )


class DraftSend(BaseModel):
    text: str = ""
    # Резюме файлом («Резюме: …» под сообщением в «Общении»); None — как
    # раньше: в Telegram без файла, в письме — основное резюме.
    resume: Optional[str] = None


@router.post("/api/hr-drafts/{code}/send")
def post_send_hr_draft(
    code: str, body: DraftSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    draft = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).get(code) or {}
    resume = resume_path_or_400(ctx, body.resume or "")
    is_email = draft.get("channel") == "email"
    if is_email and draft:
        # Защита от второго письма тому же адресату (например, уже
        # отправил Почтальон из рассылки).
        assert_email_draft_sendable(ctx, draft, code)
    result = send_hr_draft(
        ctx.config, code, body.text, attachment=resume if is_email else None
    )
    if not result.startswith("Отправлено"):
        raise HTTPException(status_code=400, detail=result)
    if draft.get("post_id") and is_email:
        # Письмо на email из Telegram-поста не проходит через send_hr_draft
        # для личного Telegram; отметить его здесь после подтверждения.
        update_watch_post(
            ctx.output_folder,
            draft["post_id"],
            status="sent",
            contact=draft.get("contact", ""),
            sent_at=datetime.now().astimezone().isoformat(),
        )
    if resume is not None and not is_email and draft:
        creds = telegram_secrets(ctx)
        try:
            assert creds is not None
            with TelegramSourceClient(
                int(creds[0]), creds[1], telegram_session_path(ctx)
            ) as client:
                client.send_file(draft["contact"], resume)
            TelegramConversations(
                ctx.output_folder / "telegram_conversations.json"
            ).record_outbound(
                draft["contact"],
                f"Отправлено резюме ({resume.name})",
                counts_toward_limit=False,
            )
            result += " + резюме"
        except Exception as e:
            result += f" Резюме не ушло: {e}"
    return {"message": result}


@router.put("/api/hr-drafts/{code}")
def put_hr_draft(
    code: str, body: DraftSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Правка текста черновика до отправки (письмо рассылки)."""
    if not body.text.strip() or not DraftStore(
        ctx.output_folder / HR_DRAFTS_FILE
    ).update_text(code, body.text):
        raise HTTPException(status_code=404, detail="Черновик не найден")
    return {"ok": True}


@router.post("/api/hr-drafts/{code}/skip")
def post_skip_hr_draft(code: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    store = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    draft = store.get(code) or {}
    if draft.get("campaign") and draft["kind"] != "follow_up":
        # Письмо убрали из рассылки — адрес в ней «пропущен», счётчики честные.
        CampaignStore(ctx.output_folder).update_item(
            draft["campaign"], draft["contact"], status="skipped"
        )
    store.remove(code)
    return {"ok": True}
