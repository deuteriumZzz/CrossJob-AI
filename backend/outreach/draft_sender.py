"""Отправка черновика HR в Telegram или на почту."""

from datetime import datetime
from pathlib import Path
from typing import Optional

from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.config_validator import ConfigValidator
from backend.core.language import looks_russian as _looks_russian
from backend.jobs.applied_log import AppliedLog
from backend.outreach import mail_guard
from backend.outreach.campaign import CampaignStore
from backend.outreach.email_channel import (
    GMAIL_UNREACHABLE_HINT,
    build_message,
    is_network_error,
    send_email,
)
from backend.outreach.mail_replies import mark_contact_mail
from backend.platforms.telegram.client import (
    TelegramSourceClient,
    message_receipt,
)
from backend.platforms.telegram.watch_posts import (
    get_watch_post,
    remember_telegram_post_contact,
    update_watch_post,
)
from backend.resume.routing import resolve_resume, resolve_resume_name


def send_hr_draft(
    parameters: dict,
    code: str,
    text: str = "",
    attachment: Optional[Path] = None,
) -> str:
    """Отправляет подтверждённый черновик из дашборда; text —
    отредактированный текст, если правили. Возвращает фразу для
    пользователя."""
    output_folder: Path = parameters["outputFileDirectory"]
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    draft = drafts.get(code)
    if draft is None:
        return f"Черновик {code} не найден (уже отправлен или пропущен)."
    if draft.get("post_id"):
        post = get_watch_post(output_folder, draft["post_id"])
        if post is not None and post.get("status", "new") != "new":
            return "Вакансия уже обработана или удалена в Telegram."
    message = text.strip() or draft["text"]
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    if draft.get("channel") == "email":
        return _send_email_draft(
            parameters, secrets, drafts, code, draft, message, attachment
        )
    tg_secrets = secrets.get("telegram") or {}
    if not tg_secrets.get("api_id") or not tg_secrets.get("api_hash"):
        return (
            "Нет telegram.api_id/api_hash в secrets.yaml — не могу отправить."
        )
    try:
        with TelegramSourceClient(
            int(tg_secrets["api_id"]),
            tg_secrets["api_hash"],
            output_folder / ".telegram_session",
        ) as client:
            sent_message = client.send_message(draft["contact"], message)
    except Exception as e:
        return f"Не удалось отправить @{draft['contact']}: {e}"
    message_id, sent_at = message_receipt(sent_message)
    TelegramConversations(
        output_folder / "telegram_conversations.json"
    ).record_outbound(
        draft["contact"],
        message,
        job_link=draft.get("job_link", ""),
        message_id=message_id,
        sent_at=sent_at,
    )
    if draft.get("post_id"):
        update_watch_post(
            output_folder,
            draft["post_id"],
            status="sent",
            contact=draft["contact"],
            sent_at=sent_at.isoformat(),
            remote_message_id=message_id,
        )
    _remember_draft_post(output_folder, draft)
    drafts.remove(code)
    return f"Отправлено @{draft['contact']}."


def _remember_draft_post(output_folder: Path, draft: dict) -> None:
    """Отправлен черновик с кнопки под постом Telegram-парсера — контакт в
    Базу (до отправки его там нет, см. remember_telegram_post_contact)."""
    if not draft.get("post_id"):
        return
    remember_telegram_post_contact(
        output_folder,
        [
            {
                "kind": draft.get("channel", "telegram"),
                "value": draft["contact"],
            }
        ],
        get_watch_post(output_folder, draft["post_id"])
        or {"link": draft.get("job_link", "")},
    )


def _send_email_draft(
    parameters: dict,
    secrets: dict,
    drafts: DraftStore,
    code: str,
    draft: dict,
    message: str,
    attachment: Optional[Path] = None,
) -> str:
    """Письмо HR только через Gmail (SMTP Google, пароль приложения), с
    резюме во вложении: выбранным на кнопке (attachment) или основным."""
    credentials = secrets.get("email") or {}
    if not credentials.get("address") or not credentials.get("app_password"):
        return (
            "Нет email.address/app_password в secrets.yaml — не могу "
            "отправить письмо."
        )
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    entries = applied_log.find_by_company("")
    # Лимит с разогревом и стоп при возвратах — для любых писем HR; время
    # отправки проверяет только рассылка (вручную вы отправляете сами).
    guard = mail_guard.plan(parameters, output_folder)
    if draft["kind"] != "follow_up" and (
        guard["left_today"] <= 0 or guard["bounce_stopped"]
    ):
        return "⏸ " + (
            guard["reason"]
            if guard["bounce_stopped"]
            else f"Дневной лимит писем ({guard['limit']}) исчерпан — "
            "отправлю завтра"
        )
    resume = attachment or resolve_resume_name(parameters, draft.get("resume"))
    if resume is None:
        russian = bool(
            draft.get("russian", _looks_russian(draft.get("subject", "")))
        )
        resume = resolve_resume(parameters, "email", russian)
    if draft["kind"] != "follow_up" and resume is None:
        return "Не найдено резюме для вложения."
    email_message = build_message(
        credentials["address"],
        draft["contact"],
        draft.get("subject", "Отклик на вакансию"),
        message,
        attachment=None if draft["kind"] == "follow_up" else resume,
        in_reply_to=draft.get("in_reply_to", ""),
    )
    try:
        message_id = send_email(credentials, email_message)
    except Exception as e:
        hint = f" {GMAIL_UNREACHABLE_HINT}" if is_network_error(str(e)) else ""
        return f"Не удалось отправить письмо {draft['contact']}: {e}.{hint}"
    _remember_draft_post(output_folder, draft)
    if draft.get("campaign"):
        # Для напоминания в той же ветке письма рассылки.
        now_iso = datetime.now().astimezone().isoformat()
        fields = (
            {"followed_up_at": now_iso}
            if draft["kind"] == "follow_up"
            else {
                "message_id": message_id,
                "subject": draft.get("subject", ""),
                "status": "sent",
                "sent_at": now_iso,
                "reason": "",
            }
        )
        CampaignStore(output_folder).update_item(
            draft["campaign"], draft["contact"], **fields
        )
    entry = next((e for e in entries if e["link"] == draft["job_link"]), None)
    if entry is not None and draft["kind"] != "follow_up":
        applied_log.update_fields(
            entry["source"],
            entry["external_id"],
            outreach_email=draft["contact"],
            outreach_sent_at=datetime.now().astimezone().isoformat(),
            outreach_message_id=message_id,
        )
    elif entry is None and not draft.get("campaign"):
        # Письмо не к рассылке и не к отклику (пост Telegram-парсера,
        # «Входящие») — отмечаем на контакте в Базе: статус «написали»,
        # рассылка ему второй раз не напишет, ответ/возврат ловится.
        mark_contact_mail(output_folder, draft, message_id)
    drafts.remove(code)
    return f"Отправлено {draft['contact']}."
