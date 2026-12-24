"""Проверка почты: ответы HR, возвраты, письма-напоминания."""

from datetime import datetime, timedelta
from pathlib import Path

from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.core.config_validator import ConfigValidator
from backend.core.language import looks_russian as _looks_russian
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog
from backend.outreach.campaign import CampaignStore
from backend.outreach.email_channel import (
    bounced_addresses,
    reply_texts,
    senders_replied,
)
from backend.outreach.follow_ups import FOLLOW_UP_TEXT, FOLLOW_UP_TEXT_EN
from backend.outreach.reply_classifier import looks_like_opt_out


def _check_campaign_mail(parameters: dict, credentials: dict) -> None:
    """Ответы и возвраты по письмам из рассылок."""
    output_folder: Path = parameters["outputFileDirectory"]
    store = CampaignStore(output_folder)
    sent = {
        email: (cid, c["name"], item["company"])
        for cid, c in store.all().items()
        for email, item in c["items"].items()
        if item["status"] == "sent"
    }
    if not sent:
        return
    for email in bounced_addresses(credentials, list(sent)):
        store.update_item(
            sent[email][0],
            email,
            status="bounced",
            reason="адрес не существует (возврат)",
            bounced_at=datetime.now().astimezone().isoformat(),
        )
    replied = senders_replied(credentials, [e for e in sent])
    for email in replied:
        cid, name, company = sent[email]
        store.update_item(
            cid,
            email,
            status="replied",
            replied_at=datetime.now().astimezone().isoformat(),
        )
    _draft_campaign_follow_ups(parameters, store, set(replied))


def mark_contact_mail(
    output_folder: Path, draft: dict, message_id: str
) -> None:
    now_iso = datetime.now().astimezone().isoformat()
    fields = (
        {"followed_up_at": now_iso}
        if draft["kind"] == "follow_up"
        else {
            "sent_at": now_iso,
            "message_id": message_id,
            "subject": draft.get("subject", ""),
            "job_link": draft.get("job_link", ""),
        }
    )
    book = ContactBook(output_folder)
    if not book.update_contact(draft["contact"], **fields):
        book.add(
            "",
            [
                {
                    "kind": "email",
                    "value": draft["contact"],
                    "source": "письмо HR",
                    **fields,
                }
            ],
        )


def _check_contact_book_mail(
    parameters: dict, credentials: dict, llm_api_key: str = ""
) -> None:
    """Ответы, возвраты и напоминания по письмам, отмеченным на контактах
    Базы (не из рассылок и не к откликам) — так же, как у рассылок."""
    output_folder: Path = parameters["outputFileDirectory"]
    book = ContactBook(output_folder)
    sent = {
        c["value"].lower(): (card.get("company") or c["value"], c, key)
        for key, card in book.all().items()
        for c in card["contacts"]
        if c["kind"] == "email"
        and c.get("sent_at")
        and not c.get("replied_at")
        and not c.get("bounced_at")
    }
    if not sent:
        return
    now = datetime.now().astimezone()
    bounced = {a.lower() for a in bounced_addresses(credentials, list(sent))}
    for email in bounced:
        book.update_contact(email, bounced_at=now.isoformat())
    replied = {
        a.lower() for a in senders_replied(credentials, list(sent))
    } - bounced
    # "Не пишите нам больше" — компания есть, но текст ответа никогда
    # не читался, только факт "ответили" — do_not_contact выставлялся
    # исключительно вручную чипом в Базе. Смотрим только тех, кто уже
    # найден отвечавшим (не весь sent) и только если есть ключ ИИ —
    # без него просто помечаем "ответили", как раньше.
    opted_out: set[str] = set()
    if replied and llm_api_key:
        try:
            for email, body in reply_texts(credentials, list(replied)).items():
                if body.strip() and looks_like_opt_out(body, llm_api_key):
                    opted_out.add(email)
        except Exception as e:
            logger.warning(f"Не удалось разобрать ответы на 'не писать': {e}")
    for email in replied:
        book.update_contact(email, replied_at=now.isoformat())
        if email in opted_out:
            book.update([sent[email][2]], do_not_contact=True)
    days = int((parameters.get("direct") or {}).get("follow_up_days", 7))
    if days <= 0:
        return
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    for email, (company, c, _key) in sent.items():
        if (
            email in bounced
            or email in replied
            or c.get("follow_up_code")
            or c.get("followed_up_at")
            or now - datetime.fromisoformat(c["sent_at"])
            < timedelta(days=days)
        ):
            continue
        subject = c.get("subject") or ""
        code = drafts.add(
            c["value"],
            FOLLOW_UP_TEXT if _looks_russian(subject) else FOLLOW_UP_TEXT_EN,
            "follow_up",
            c.get("job_link", ""),
            channel="email",
            subject=subject if subject.startswith("Re:") else f"Re: {subject}",
            in_reply_to=c.get("message_id", ""),
        )
        book.update_contact(email, follow_up_code=code)


def _draft_campaign_follow_ups(
    parameters: dict, store: CampaignStore, replied: set
) -> None:
    """Кто молчит direct.follow_up_days (7) дней после письма рассылки —
    одно короткое напоминание в той же ветке, черновиком на просмотр
    (вкладка «Рассылка»). Язык — как у исходного письма."""
    days = int((parameters.get("direct") or {}).get("follow_up_days", 7))
    if days <= 0:
        return
    drafts = DraftStore(parameters["outputFileDirectory"] / HR_DRAFTS_FILE)
    now = datetime.now().astimezone()
    for cid, campaign in store.all().items():
        created = 0
        for email, item in campaign["items"].items():
            if (
                item["status"] != "sent"
                or email in replied
                or item.get("follow_up_code")
                or item.get("followed_up_at")
                or not item.get("sent_at")
                or now - datetime.fromisoformat(item["sent_at"])
                < timedelta(days=days)
            ):
                continue
            subject = item.get("subject") or ""
            code = drafts.add(
                email,
                (
                    FOLLOW_UP_TEXT
                    if _looks_russian(subject)
                    else FOLLOW_UP_TEXT_EN
                ),
                "follow_up",
                "",
                channel="email",
                campaign=cid,
                subject=(
                    subject if subject.startswith("Re:") else f"Re: {subject}"
                ),
                in_reply_to=item.get("message_id", ""),
            )
            store.update_item(cid, email, follow_up_code=code)
            created += 1


def check_email_replies(parameters: dict, llm_api_key: str) -> None:
    """Кто из HR, которым ушло письмо, ответил (IMAP, только чтение) —
    этап "ответили". Кто молчит direct.follow_up_days
    (по умолчанию 7) — одно напоминание в той же ветке черновиком."""
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    credentials = secrets.get("email") or {}
    if not credentials.get("address") or not credentials.get("app_password"):
        return
    output_folder: Path = parameters["outputFileDirectory"]
    try:
        _check_campaign_mail(parameters, credentials)
    except Exception as e:
        logger.warning(f"Не удалось проверить ответы по рассылкам: {e}")
    try:
        _check_contact_book_mail(parameters, credentials, llm_api_key)
    except Exception as e:
        logger.warning(f"Не удалось проверить ответы на письма из Базы: {e}")
    applied_log = AppliedLog(output_folder / "applied_log.json")
    waiting = [
        e
        for e in applied_log.find_by_company("")
        if e.get("outreach_email") and not e.get("email_replied")
    ]
    replied = senders_replied(
        credentials, sorted({e["outreach_email"] for e in waiting})
    )
    days = int((parameters.get("direct") or {}).get("follow_up_days", 7))
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    now = datetime.now().astimezone()
    for entry in waiting:
        if entry["outreach_email"] in replied:
            applied_log.update_fields(
                entry["source"], entry["external_id"], email_replied=True
            )
            if not entry.get("stage"):
                applied_log.set_stage(
                    entry["source"], entry["external_id"], "replied"
                )
        elif (
            days > 0
            and not entry.get("email_followed_up")
            and now - datetime.fromisoformat(entry["outreach_sent_at"])
            >= timedelta(days=days)
        ):
            drafts.add(
                entry["outreach_email"],
                FOLLOW_UP_TEXT,
                "follow_up",
                entry["link"],
                channel="email",
                subject=f"Re: {entry['title']} — отклик",
                in_reply_to=entry.get("outreach_message_id", ""),
            )
            applied_log.update_fields(
                entry["source"], entry["external_id"], email_followed_up=True
            )
