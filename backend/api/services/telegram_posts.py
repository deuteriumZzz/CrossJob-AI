"""Посты каналов: получатели, черновики, отложенная отправка."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext
from backend.api.services.campaigns import draft_resume_display
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.language import looks_russian as _looks_russian
from backend.platforms.telegram.pipeline import (
    TELEGRAM_INTRO_TEMPLATE_DEFAULT,
    render_intro,
)
from backend.platforms.telegram.send_queue import cancel_pending_telegram_send
from backend.platforms.telegram.watch_posts import (
    get_watch_post,
    update_watch_post,
)
from backend.resume.routing import (
    resolve_resume,
    resolve_resume_name,
    resume_relative_name,
)


def telegram_post_or_404(ctx: AppContext, post_id: str) -> dict:
    post = get_watch_post(ctx.output_folder, post_id)
    if post is None:
        raise HTTPException(404, "Пост устарел — откройте его по ссылке")
    return post


def telegram_post_actionable(post: dict) -> None:
    if post.get("status", "new") != "new":
        raise HTTPException(
            409, "Эта вакансия уже обработана или удалена в Telegram"
        )


def draft_view(ctx: AppContext, code: str, draft: dict) -> dict:
    resume = draft_resume_display(ctx.config, draft)
    return {
        "code": code,
        **draft,
        "channel": draft.get("channel", "telegram"),
        "resume_file": resume["name"],
    }


def post_draft(ctx: AppContext, post_id: str) -> tuple[str, dict]:
    """Черновик к посту из DraftStore: (код, черновик) или ("", {})."""
    for code, draft in (
        DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all().items()
    ):
        if draft.get("post_id") == post_id:
            return code, draft
    return "", {}


def telegram_recipient_options(
    ctx: AppContext,
    post: dict,
    conversations: Optional[TelegramConversations] = None,
) -> list[dict]:
    conversations = conversations or TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    return [
        option
        for option in post.get("recipient_options") or []
        if option.get("kind") != "telegram"
        or not conversations.is_dismissed(str(option.get("value", "")))
    ]


def prepare_telegram_starter_draft(
    ctx: AppContext, post: dict
) -> tuple[str, dict]:
    """Сохранить первый редактируемый текст без отправки в Telegram."""
    if post.get("status") != "new":
        return "", {}
    options = telegram_recipient_options(ctx, post)
    if len(options) != 1 or options[0].get("kind") != "telegram":
        return "", {}
    contact = options[0]
    tg = ctx.config.get("telegram") or {}
    template = (
        tg.get("intro_message_template") or TELEGRAM_INTRO_TEMPLATE_DEFAULT
    )
    text = render_intro(
        template, post.get("title") or "вакансия", post.get("link") or ""
    )
    russian = _looks_russian(post.get("text") or post.get("title", ""))
    resume = resolve_resume(ctx.config, "telegram", russian)
    DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        contact["value"],
        text,
        "first",
        post.get("link", ""),
        russian=russian,
        resume=resume_relative_name(ctx.config, resume),
        post_id=post["id"],
        source="template",
        starter=True,
    )
    update_watch_post(ctx.output_folder, post["id"], draft_prepared=True)
    return post_draft(ctx, post["id"])


class TelegramPostSend(BaseModel):
    contact: str
    text: str
    resume: str = ""


def telegram_post_send_args(
    ctx: AppContext, post: dict, body: TelegramPostSend
) -> tuple[str, str, Optional[Path]]:
    wanted = body.contact.strip().lstrip("@").lower()
    recipient = next(
        (
            c
            for c in telegram_recipient_options(ctx, post)
            if c.get("kind") == "telegram"
            and str(c.get("value", "")).lower().lstrip("@") == wanted
        ),
        None,
    )
    if recipient is None:
        raise HTTPException(400, "Этого контакта нет среди адресатов поста")
    contact = str(recipient["value"]).lstrip("@")
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "Текст сообщения пустой")
    resume = (
        resolve_resume_name(ctx.config, body.resume) if body.resume else None
    )
    if body.resume and (resume is None or not resume.exists()):
        raise HTTPException(
            400, "Резюме не найдено — загрузите в «Мои резюме»"
        )
    return contact, text, resume


def _restore_scheduled_draft(ctx: AppContext, entry: dict) -> str:
    """Отменённое отложенное сообщение из черновика — черновик обратно,
    с тем текстом, что стоял в очереди. Код нового черновика или ""."""
    draft = entry.get("draft")
    if not draft:
        return ""
    fields = {
        k: v
        for k, v in draft.items()
        if k not in ("contact", "text", "kind", "job_link", "created_at")
    }
    return DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        draft["contact"],
        entry.get("text") or draft.get("text", ""),
        draft.get("kind", "first"),
        draft.get("job_link", ""),
        **fields,
    )


def cancel_post_send(ctx: AppContext, post: dict) -> None:
    """«Отменить» у поста «утром»: снять сообщение с очереди. Записи,
    поставленные прежней версией (без send_id), — по контакту и ссылке."""
    from backend.platforms.telegram.send_queue import cancel_telegram_send

    if post.get("send_id"):
        entry = cancel_telegram_send(ctx.output_folder, post["send_id"])
        if entry is not None:
            _restore_scheduled_draft(ctx, entry)
        return
    cancel_pending_telegram_send(
        ctx.output_folder, post.get("contact", ""), post.get("link", "")
    )
