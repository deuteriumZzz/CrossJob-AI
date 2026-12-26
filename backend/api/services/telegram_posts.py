"""Посты каналов: получатели, черновики, отложенная отправка."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext
from backend.api.services.campaigns import draft_resume_display
from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.language import looks_russian as _looks_russian
from backend.outreach.campaign import CampaignStore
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

# Статус email в Вестнике: одна и та же База и те же рассылки, что у
# «Компаний», поэтому ручная отправка из Вестника видит, что уже ушло
# через Почтальона, и не дублирует письмо.
EMAIL_STATE_LABELS = {
    "in_base": "в базе",
    "queued": "в рассылке",
    "draft": "готов к отправке",
    "sent": "отправлено",
    "replied": "ответили",
    "bounced": "возврат",
    "failed": "не ушло",
    "blocked": "не писать",
}
_TERMINAL_EMAIL_STATES = ("sent", "replied", "bounced", "queued", "blocked")
# Что считается закрытым действием по email (не требует ручной отправки).
_EMAIL_DONE_STATES = ("queued", "sent", "replied", "bounced", "blocked")


class EmailStateIndex:
    """Снимок Базы, рассылок и черновиков — статусы email для Вестника.

    Собирается один раз на запрос (не читает файлы на каждый пост).
    """

    def __init__(self, output_folder: Path):
        self.output_folder = output_folder
        self.contacts: dict[str, dict] = {}
        self.blocked: set[str] = set()
        for card in ContactBook(output_folder).all().values():
            blocked = bool(card.get("do_not_contact"))
            for contact in card.get("contacts") or []:
                if contact.get("kind") != "email" or not contact.get("value"):
                    continue
                email = str(contact["value"]).lower()
                info = self.contacts.setdefault(email, {})
                for field in ("sent_at", "replied_at", "bounced_at"):
                    if contact.get(field) and not info.get(field):
                        info[field] = contact[field]
                if blocked:
                    self.blocked.add(email)
        self.campaign_items: dict[str, tuple[str, dict]] = {}
        rank = {
            "replied": 6,
            "bounced": 5,
            "sent": 4,
            "draft": 3,
            "pending": 2,
            "failed": 1,
            "skipped": 0,
        }
        for cid, campaign in CampaignStore(output_folder).all().items():
            for email, item in (campaign.get("items") or {}).items():
                key = email.lower()
                prev = self.campaign_items.get(key)
                if prev is None or rank.get(
                    item.get("status", ""), -1
                ) >= rank.get(prev[1].get("status", ""), -1):
                    self.campaign_items[key] = (cid, item)
        self.email_drafts: dict[str, list[tuple[str, dict]]] = {}
        for code, draft in (
            DraftStore(output_folder / HR_DRAFTS_FILE).all().items()
        ):
            if draft.get("channel") == "email":
                key = str(draft.get("contact", "")).lower()
                self.email_drafts.setdefault(key, []).append((code, draft))

    def state(self, email: str, post_id: str = "") -> dict:
        """{state, label, can_send, sent_at, draft_code} для адреса.

        can_send=True только когда письма ещё нет в работе (в базе /
        не ушло) или это собственный черновик этого поста. Чужой черновик
        (рассылки/другого поста), очередь рассылки и отправленное —
        can_send=False: повторно из Вестника не отправляем.
        """
        key = str(email or "").strip().lower()
        contact = self.contacts.get(key) or {}
        item_info = self.campaign_items.get(key)
        item = item_info[1] if item_info else {}
        status = item.get("status", "")

        def out(name: str, **extra) -> dict:
            info = {
                "state": name,
                "label": EMAIL_STATE_LABELS.get(name, ""),
                "can_send": name in ("", "in_base", "failed"),
                "sent_at": "",
                "draft_code": "",
            }
            info.update(extra)
            return info

        sent_at = contact.get("sent_at") or item.get("sent_at", "")
        if (
            contact.get("replied_at")
            or status == "replied"
            or item.get("replied_at")
        ):
            return out("replied", sent_at=sent_at)
        if (
            contact.get("bounced_at")
            or status == "bounced"
            or item.get("bounced_at")
        ):
            return out("bounced", sent_at=sent_at)
        if contact.get("sent_at") or status == "sent":
            return out("sent", sent_at=sent_at)
        if key in self.blocked:
            return out("blocked")
        if status == "pending":
            return out("queued")
        drafts = self.email_drafts.get(key) or []
        if post_id:
            own = [
                (code, draft)
                for code, draft in drafts
                if draft.get("post_id") == post_id
            ]
            if own:
                return out("draft", can_send=True, draft_code=own[0][0])
        if status == "draft" or drafts:
            code = drafts[0][0] if drafts else str(item.get("code", ""))
            return out("draft", draft_code=code)
        if status == "failed":
            return out("failed")
        if key in self.contacts:
            return out("in_base")
        return out("")


def email_blocked_message(state: dict) -> str:
    return {
        "sent": "Письмо уже отправлено — второй раз не пишем",
        "replied": "На письмо уже ответили — повторно не отправляем",
        "bounced": "Адрес вернулся: письмо не дошло",
        "queued": "Письмо уже в рассылке — Почтальон готовит его",
        "draft": "Черновик письма уже готовится в рассылке",
        "blocked": "Компания помечена «не писать»",
    }.get(state.get("state", ""), "Письмо уже отправлено")


def assert_email_can_send(
    ctx: AppContext, email: str, post_id: str = ""
) -> None:
    """Ручной черновик из Вестника: 409, если письмо уже в работе."""
    state = EmailStateIndex(ctx.output_folder).state(email, post_id=post_id)
    if not state["can_send"]:
        raise HTTPException(409, email_blocked_message(state))


def assert_email_draft_sendable(
    ctx: AppContext, draft: dict, code: str
) -> None:
    """Отправка email-черновика (Вестник, Рассылка, Входящие): не даём
    отправить второе письмо, если адрес уже отправлен/в очереди. Свой
    черновик (в т.ч. рассылки) и напоминания отправлять можно."""
    if draft.get("channel") != "email" or draft.get("kind") == "follow_up":
        return
    state = EmailStateIndex(ctx.output_folder).state(
        draft.get("contact", ""), post_id=str(draft.get("post_id") or "")
    )
    if state["state"] in _TERMINAL_EMAIL_STATES:
        raise HTTPException(409, email_blocked_message(state))


def post_options_done(options: list[dict], conversations) -> bool:
    """По посту больше нечего делать руками: все адресаты уже обработаны
    (email отправлен/в рассылке, Telegram-переписка начата)."""
    if not options:
        return False
    for option in options:
        kind = option.get("kind")
        if kind == "telegram":
            if not conversations.already_contacted(str(option.get("value"))):
                return False
        elif kind == "email":
            state = option.get("state", "")
            if state in _EMAIL_DONE_STATES:
                continue
            if state == "draft" and not option.get("can_send"):
                continue  # черновик рассылки/другого поста — не наша забота
            return False
        else:
            return False
    return True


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
