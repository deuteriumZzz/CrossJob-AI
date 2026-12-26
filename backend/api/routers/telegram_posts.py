"""Посты Telegram-каналов."""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.resumes import telegram_resume_options
from backend.api.services.telegram_account import (
    telegram_secrets,
    telegram_session_path,
)
from backend.api.services.telegram_dialogs import (
    TELEGRAM_INBOX_DAYS,
    telegram_dialog_cache,
)
from backend.api.services.telegram_posts import (
    EmailStateIndex,
    TelegramPostSend,
    assert_email_can_send,
    cancel_post_send,
    draft_view,
    post_draft,
    post_options_done,
    prepare_telegram_starter_draft,
    telegram_post_actionable,
    telegram_post_or_404,
    telegram_post_send_args,
    telegram_recipient_options,
)
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.constants import RESUME_PDF
from backend.core.language import looks_russian as _looks_russian
from backend.core.logging import logger
from backend.outreach.message_writer import generate_first_message
from backend.outreach.telegram_watcher import contact_notes
from backend.platforms.telegram.client import (
    TelegramSourceClient,
    message_receipt,
)
from backend.platforms.telegram.pipeline import (
    TELEGRAM_INTRO_TEMPLATE_DEFAULT,
    render_intro,
)
from backend.platforms.telegram.send_queue import cancel_pending_telegram_send
from backend.platforms.telegram.watch_posts import (
    block_post_contacts,
    list_watch_posts,
    remember_telegram_post_contact,
    update_watch_post,
)
from backend.resume.plain_text import candidate_name
from backend.resume.routing import (
    available_resumes,
    resolve_resume,
    resolve_resume_name,
    resume_relative_name,
)

router = APIRouter()


@router.get("/api/telegram/posts")
def get_telegram_posts(
    limit: int = 50,
    offset: int = 0,
    scope: str = "waiting",
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Вакансии парсера в «Общении». scope=all включает всю сохранённую
    историю, включая старые посты без даты; scope=waiting сохраняет
    прежний короткий список новых вакансий. Ответ постраничный."""

    from backend.platforms.telegram.night_posts import night_posts_count

    if scope not in ("waiting", "all"):
        raise HTTPException(400, "Неизвестный раздел истории Telegram")
    if offset < 0:
        raise HTTPException(400, "Неверная позиция в истории Telegram")
    out = ctx.output_folder
    tg = ctx.config.get("telegram") or {}
    conversations = TelegramConversations(out / "telegram_conversations.json")
    email_index = EmailStateIndex(out)
    now = datetime.now().astimezone()
    cutoff = now - timedelta(days=TELEGRAM_INBOX_DAYS)
    waiting = []
    for index, (post_id, post) in enumerate(list_watch_posts(out).items()):
        status = post.get("status", "new")
        if status in ("source_deleted", "removed"):
            continue
        telegram_contacts = [
            item
            for item in post.get("contacts") or []
            if item.get("kind") == "telegram" and item.get("value")
        ]
        if telegram_contacts and all(
            conversations.is_dismissed(str(item["value"]))
            for item in telegram_contacts
        ):
            continue
        found_at = post.get("found_at") or ""
        try:
            found = datetime.fromisoformat(found_at)
        except ValueError:
            found = None
        if found is not None and found.tzinfo is None:
            found = found.replace(tzinfo=now.tzinfo)
        if scope == "waiting" and (
            found is None or found < cutoff or status not in ("new", "later")
        ):
            continue
        if (
            scope == "waiting"
            and status == "later"
            and post.get("send_after", "") <= now.isoformat()
            and conversations.already_contacted(post.get("contact", ""))
        ):
            continue  # отложенное уже ушло — дальше это обычный диалог
        waiting.append(
            (found_at, index, {**post, "id": post_id, "status": status})
        )
    # Новые сверху; найденные в одну секунду — в порядке появления.
    waiting.sort(key=lambda item: (item[0], item[1]), reverse=True)
    total = len(waiting)
    posts = [
        post
        for _, _, post in waiting[offset : offset + max(1, min(200, limit))]
    ]
    notes = contact_notes(
        out, [c for p in posts for c in p.get("contacts") or []]
    )
    drafts = {
        d.get("post_id"): draft_view(ctx, code, d)
        for code, d in DraftStore(out / HR_DRAFTS_FILE).all().items()
        if d.get("post_id")
    }
    for p in posts:
        if (
            scope == "all"
            and p["status"] == "new"
            and p["id"] not in drafts
            and not p.get("draft_prepared")
        ):
            code, draft = prepare_telegram_starter_draft(ctx, p)
            if code:
                drafts[p["id"]] = draft_view(ctx, code, draft)
        elif (
            scope == "all"
            and p["id"] in drafts
            and not p.get("draft_prepared")
        ):
            update_watch_post(ctx.output_folder, p["id"], draft_prepared=True)
        visible_contacts = [
            c
            for c in p.get("contacts") or []
            if c.get("kind") != "telegram"
            or not conversations.is_dismissed(str(c.get("value", "")))
        ]
        p["notes"] = {
            c["value"]: notes[c["value"].lower()]
            for c in visible_contacts
            if c["value"].lower() in notes
        }
        p["contacts"] = [
            {**c, "note": notes.get(str(c.get("value", "")).lower(), "")}
            for c in visible_contacts
        ]
        options = [
            dict(option)
            for option in telegram_recipient_options(ctx, p, conversations)
        ]
        for option in options:
            if option.get("kind") != "email":
                continue
            state = email_index.state(
                str(option.get("value", "")), post_id=p["id"]
            )
            option["state"] = state["state"]
            option["state_label"] = state["label"]
            option["can_send"] = state["can_send"]
            option["sent_at"] = state["sent_at"]
            option["draft_code"] = state["draft_code"]
        p["recipient_options"] = options
        p["done"] = post_options_done(options, conversations)
        p["russian"] = _looks_russian(p.get("text") or p.get("title", ""))
        p["draft"] = drafts.get(p["id"])
        p["scheduled"] = (
            {
                "id": p.get("send_id", ""),
                "send_after": p.get("send_after", ""),
                "contact": p.get("contact", ""),
            }
            if p["status"] == "later"
            else None
        )
    return {
        "posts": posts,
        "total": total,
        "sent_today": conversations.sent_today_count(),
        "daily_limit": tg.get("daily_message_limit", 15),
        "resumes": available_resumes(ctx.config),
        "resume_options": telegram_resume_options(ctx),
        # Очередь разбирает шлюз, а без него — проверка ответов и окно
        # приложения (main.flush_telegram_scheduled): шлюз не обязателен.
        "can_schedule": True,
        # «Утром, в N:00» — начало рабочих часов парсера, без них — 10:00.
        "morning_hour": int(tg.get("active_hours_start") or 10),
        "night_waiting": night_posts_count(out),
    }


class PostDraftRequest(BaseModel):
    contact: str = ""  # пусто — только если адресат однозначен
    rewrite: bool = False  # явная перегенерация: только результат ИИ
    resume: str = ""  # резюме, которое выбрали в окне: письмо пишется по нему


class PostContactRequest(BaseModel):
    kind: str
    value: str


@router.post("/api/telegram/posts/{post_id}/contacts")
def post_telegram_post_contact(
    post_id: str, body: PostContactRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Добавить проверенный вручную адресат к сохранённой вакансии."""
    from email_validator import EmailNotValidError, validate_email

    post = telegram_post_or_404(ctx, post_id)
    if post.get("status") in ("removed", "source_deleted"):
        raise HTTPException(409, "Эта вакансия удалена")
    kind = body.kind.strip().lower()
    raw = body.value.strip()
    if kind == "telegram":
        value = raw.removeprefix("@")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{4,31}", value):
            raise HTTPException(400, "Укажите Telegram-контакт вида @username")
    elif kind == "email":
        try:
            value = validate_email(raw, check_deliverability=False).normalized
        except EmailNotValidError:
            raise HTTPException(
                400, "Укажите корректный адрес электронной почты"
            )
    else:
        raise HTTPException(400, "Допустимы Telegram или email")
    contacts = post.get("contacts") or []
    if not any(
        c.get("kind") == kind
        and str(c.get("value", "")).lower().lstrip("@")
        == value.lower().lstrip("@")
        for c in contacts
    ):
        contacts = [
            *contacts,
            {"kind": kind, "value": value, "source": "manual"},
        ]
        updated = update_watch_post(
            ctx.output_folder, post_id, contacts=contacts
        )
        if updated is None:
            raise HTTPException(404, "Пост устарел — откройте его по ссылке")
    return {"contacts": contacts}


@router.post("/api/telegram/posts/{post_id}/draft")
def post_telegram_post_draft(
    post_id: str,
    body: Optional[PostDraftRequest] = None,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Создать черновик первого сообщения. Явное «Переписать с ИИ»
    возвращает ошибку при сбое генерации и сохраняет прежний черновик.
    Без rewrite Telegram допускает шаблон из настроек парсера."""
    post = telegram_post_or_404(ctx, post_id)
    telegram_post_actionable(post)
    options = [
        c
        for c in telegram_recipient_options(ctx, post)
        if c.get("kind") in ("telegram", "email")
    ]
    wanted = (body.contact if body else "").strip().lstrip("@").lower()
    if wanted:
        contact = next(
            (
                c
                for c in options
                if str(c.get("value", "")).lower().lstrip("@") == wanted
            ),
            None,
        )
        if contact is None:
            raise HTTPException(
                400, "Этого контакта нет среди адресатов поста"
            )
    else:
        contact = options[0] if len(options) == 1 else None
    if contact is None:
        raise HTTPException(
            409, "Выберите адресата для отклика или добавьте его вручную"
        )
    tg = ctx.config.get("telegram") or {}
    rewrite = bool(body and body.rewrite)
    if rewrite and not ctx.llm_api_key:
        raise HTTPException(400, "Нет ключа ИИ — Настройки → Провайдер ИИ")
    russian = _looks_russian(post.get("text") or post.get("title", ""))
    is_email = contact["kind"] == "email"
    if is_email:
        # Письмо уже ушло (вручную/Почтальоном) или стоит в рассылке —
        # второй раз из Вестника не пишем.
        assert_email_can_send(ctx, contact["value"], post_id=post_id)
    resume = resolve_resume(
        ctx.config, "email" if is_email else "telegram", russian
    )
    if body and body.resume:
        resume = resolve_resume_name(ctx.config, body.resume)
        if resume is None or not resume.exists():
            raise HTTPException(
                400, "Резюме не найдено — загрузите в «Мои резюме»"
            )
    text, subject, source = "", "", "template"
    if not is_email:
        template = (
            tg.get("intro_message_template") or TELEGRAM_INTRO_TEMPLATE_DEFAULT
        )
        text = render_intro(
            template, post.get("title", ""), post.get("link", "")
        )
    if ctx.llm_api_key and (
        rewrite or is_email or tg.get("smart_greeting", True)
    ):
        resume_for_llm = resume or ctx.config["dataFolder"] / RESUME_PDF
        try:
            message = generate_first_message(
                resume_for_llm,
                candidate_name(ctx.config, resume_for_llm),
                "",
                post.get("title", ""),
                post.get("text", ""),
                "email" if is_email else "telegram",
                ctx.llm_api_key,
            )
            if message.get("text", "").strip():
                text, subject, source = (
                    message["text"],
                    message.get("subject", ""),
                    "ai",
                )
        except Exception as e:
            logger.warning(f"Черновик для поста {post_id}: ИИ недоступен: {e}")
            if rewrite:
                raise HTTPException(502, "ИИ не ответил — попробуйте ещё раз")
    if rewrite and source != "ai":
        raise HTTPException(502, "ИИ не создал текст — попробуйте ещё раз")
    if not text:
        raise HTTPException(
            502 if ctx.llm_api_key else 400,
            (
                "ИИ не ответил — попробуйте ещё раз"
                if ctx.llm_api_key
                else "Нет ключа ИИ — Настройки → Провайдер ИИ"
            ),
        )
    extra = {"channel": "email", "subject": subject} if is_email else {}
    store = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    code = store.add(
        contact["value"],
        text,
        "email" if is_email else "first",
        post.get("link", ""),
        russian=russian,
        resume=resume_relative_name(ctx.config, resume),
        post_id=post_id,
        source=source,
        **extra,
    )
    return {
        **draft_view(ctx, code, store.get(code) or {}),
        "source": source,
        "rewritten": rewrite,
    }


@router.post("/api/telegram/posts/{post_id}/send")
def post_telegram_post_send(
    post_id: str, body: TelegramPostSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Отправить сейчас с вашего аккаунта (+ резюме файлом). Текст и
    резюме — раздельно: упало резюме после ушедшего текста — пост всё
    равно «отправлен», иначе повтор задублирует сообщение HR."""
    post = telegram_post_or_404(ctx, post_id)
    telegram_post_actionable(post)
    contact, text, resume = telegram_post_send_args(ctx, post, body)
    creds = telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400, "Сначала подключите Telegram-аккаунт: шаг 1 на этой вкладке."
        )
    session = (int(creds[0]), creds[1], telegram_session_path(ctx))
    warning = ""
    resume_name = resume_relative_name(ctx.config, resume)
    resume_status = "none" if resume is None else "pending"
    try:
        with TelegramSourceClient(*session) as client:
            try:
                sent_message = client.send_message(contact, text)
            except Exception as e:
                raise HTTPException(502, f"Не удалось отправить: {e}")
            conversations = TelegramConversations(
                ctx.output_folder / "telegram_conversations.json"
            )
            message_id, sent_at = message_receipt(sent_message)
            conversations.record_outbound(
                contact,
                text,
                job_link=post.get("link", ""),
                message_id=message_id,
                sent_at=sent_at,
            )
            telegram_dialog_cache.clear()
            remember_telegram_post_contact(
                ctx.output_folder,
                [{"kind": "telegram", "value": contact}],
                post,
            )
            update_watch_post(
                ctx.output_folder,
                post_id,
                status="sent",
                contact=contact,
                sent_at=sent_at.isoformat(),
                remote_message_id=message_id,
                resume_name=resume_name,
                resume_status=resume_status,
            )
            code, _ = post_draft(ctx, post_id)
            if code:  # черновик к этому посту больше не нужен
                DraftStore(ctx.output_folder / HR_DRAFTS_FILE).remove(code)
            if resume is not None:
                try:
                    sent_file = client.send_file(contact, resume)
                    file_id, file_at = message_receipt(sent_file)
                    update_watch_post(
                        ctx.output_folder,
                        post_id,
                        resume_status="sent",
                        resume_message_id=file_id,
                    )
                    conversations.record_outbound(
                        contact,
                        f"Отправлено резюме ({resume.name})",
                        message_id=file_id,
                        sent_at=file_at,
                        counts_toward_limit=False,
                    )
                    resume_status = "sent"
                except Exception as e:
                    resume_status = "failed"
                    warning = f"Текст ушёл, резюме — нет: {e}"
                    update_watch_post(
                        ctx.output_folder,
                        post_id,
                        resume_status="failed",
                    )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, f"Не удалось подключиться к Telegram: {e}")
    return {
        "contact": contact,
        "warning": warning,
        "resume_name": resume_name,
        "resume_status": resume_status,
    }


class TelegramPostStatus(BaseModel):
    status: str


@router.delete("/api/telegram/posts/{post_id}")
def delete_telegram_post_local(
    post_id: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Remove a parsed post locally, leaving its source message intact."""
    post = telegram_post_or_404(ctx, post_id)
    from backend.platforms.telegram.send_queue import cancel_telegram_send

    if post.get("send_id"):
        cancel_telegram_send(ctx.output_folder, post["send_id"])
    elif post.get("status") == "later":
        cancel_pending_telegram_send(
            ctx.output_folder, post.get("contact", ""), post.get("link", "")
        )
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    for code, draft in drafts.all().items():
        if draft.get("post_id") == post_id:
            drafts.remove(code)
    update_watch_post(ctx.output_folder, post_id, status="removed", send_id="")
    return {"removed": post_id}


@router.post("/api/telegram/posts/{post_id}/status")
def post_telegram_post_status(
    post_id: str, body: TelegramPostStatus, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """hidden — скрыть; blocked — «Не писать компании» (как в боте);
    new — вернуть (у «утром» заодно снимает сообщение с очереди)."""
    if body.status not in ("hidden", "blocked", "new"):
        raise HTTPException(400, "Неизвестный статус")
    post = telegram_post_or_404(ctx, post_id)
    if post.get("status") == "removed":
        raise HTTPException(409, "Эта вакансия удалена из приложения")
    if body.status == "new" and post.get("status") in (
        "sent",
        "queued",
        "source_deleted",
    ):
        raise HTTPException(409, "Эту вакансию нельзя вернуть к отправке")
    found = True
    if body.status == "blocked":
        found = block_post_contacts(
            ctx.output_folder, post.get("contacts") or [], post
        )
    if body.status == "new" and post.get("status") == "later":
        cancel_post_send(ctx, post)
    elif body.status in ("hidden", "blocked") and post.get("send_id"):
        from backend.platforms.telegram.send_queue import cancel_telegram_send

        cancel_telegram_send(ctx.output_folder, post["send_id"])
    fields = {"status": body.status}
    if body.status == "new" or (
        body.status in ("hidden", "blocked") and post.get("send_id")
    ):
        fields["send_id"] = ""
    update_watch_post(ctx.output_folder, post_id, **fields)
    return {"status": body.status, "in_base": found}
