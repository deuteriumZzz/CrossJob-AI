"""Рассылка писем: отправка по одному, лимиты, остановка."""

from datetime import datetime
from pathlib import Path
from typing import Optional

from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.core.logging import logger
from backend.core.pause import is_paused
from backend.outreach import mail_guard
from backend.outreach.campaign import CampaignJob, CampaignStore
from backend.outreach.draft_sender import send_hr_draft
from backend.outreach.email_channel import (
    GMAIL_UNREACHABLE_HINT,
    is_network_error,
)
from backend.outreach.message_writer import (
    company_uses_russian,
    generate_company_email,
)
from backend.resume.plain_text import candidate_name
from backend.resume.routing import resolve_resume, resume_relative_name

_EMAILED = "уже писали вручную"
_COMPANY_WRITTEN = "этой компании уже писали"


def _live_campaign_item(
    store: "CampaignStore", campaign_id: str, email: str
) -> Optional[dict]:
    """Актуальная запись адреса в кампании. Список адресов и снимок
    кампании берутся в момент старта отправки; если за это время кампанию
    или адрес удалили, письмо уходить не должно (раньше уходило, пока
    жив черновик во «Входящих»)."""
    live = store.get(campaign_id)
    return ((live or {}).get("items") or {}).get(email)


def _emailed_directly(book: ContactBook, email: str) -> bool:
    """Контакту уже написали не из рассылки — кнопкой под постом
    Telegram-парсера или из «Входящих» (mark_contact_mail ставит sent_at).
    Второе письмо рассылка не шлёт: кто отправил первым, тот и отправил."""
    return any(
        c.get("sent_at") and c["value"].lower() == email.lower()
        for card in book.all().values()
        for c in card["contacts"]
    )


def _company_already_written(
    book: ContactBook, store: CampaignStore, email: str
) -> bool:
    """Компании этого адреса уже отправили письмо — рассылкой или вручную,
    на другой её адрес: второе не шлём (одна компания — одно письмо)."""
    email = email.lower()
    card = next(
        (
            c
            for c in book.all().values()
            if any(x["value"].lower() == email for x in c["contacts"])
        ),
        None,
    )
    if card is None:
        return False
    others = {
        x["value"].lower()
        for x in card["contacts"]
        if x["kind"] == "email" and x["value"].lower() != email
    }
    if any(
        x.get("sent_at")
        for x in card["contacts"]
        if x["value"].lower() in others
    ):
        return True
    return any(
        item["status"] in ("sent", "replied")
        for campaign in store.all().values()
        for other, item in campaign["items"].items()
        if other in others
    )


def start_campaign_job(
    parameters: dict,
    llm_api_key: str,
    campaign_id: str,
    kind: str,
    resume_path: Optional[Path] = None,
) -> CampaignJob:
    """kind="prepare" — письмо по промту для каждого адреса «pending»
    (черновик во «Входящих»); kind="send" — отправка черновиков по одному
    через Gmail с паузой 1–2 мин, резюме во вложении, до дневного лимита;
    kind="followups" — отправка готовых напоминаний (в той же ветке)."""
    output_folder: Path = parameters["outputFileDirectory"]
    store = CampaignStore(output_folder)
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    book = ContactBook(output_folder)
    campaign = store.get(campaign_id)
    if campaign is None:
        raise ValueError("Рассылка не найдена")

    if kind == "prepare":
        positions = parameters.get("positions") or []
        # Порциями по дневному лимиту: 3000 писем разом — 3000 запросов к
        # ИИ и письма, которые уйдут через месяцы. Следующую порцию
        # готовит _prepare_campaign_batches на следующий день.
        limit = mail_guard.plan(parameters, output_folder)["limit"]
        ready = sum(
            1
            for item in campaign["items"].values()
            if item["status"] == "draft"
        )

        def freshness(email: str) -> str:
            # Свежие компании Базы — первыми: они актуальнее.
            card = book.get(campaign["items"][email]["key"]) or {}
            found = next(
                (
                    c.get("found_at", "")
                    for c in card.get("contacts", [])
                    if c["value"].lower() == email
                ),
                "",
            )
            return found or card.get("created_at", "")

        pending = [
            e
            for e, item in campaign["items"].items()
            if item["status"] == "pending"
        ]
        emails = sorted(pending, key=freshness, reverse=True)[
            : max(0, limit - ready)
        ]
        # Новая порция ждёт вашего «Отправить все» (Рассылка / Главная) — если
        # только вы не включили «отправлять новые порции сам» и эта
        # рассылка уже отправляла (первую порцию вы смотрите всегда).
        auto_send = bool(
            (parameters.get("direct") or {}).get("auto_send")
        ) and any(
            item["status"] in ("sent", "replied", "bounced")
            for item in campaign["items"].values()
        )
        store.update(
            campaign_id,
            batch_day=datetime.now().astimezone().date().isoformat(),
            sending=auto_send,
        )

        def step(email: str) -> Optional[str]:
            item = campaign["items"][email]
            if _emailed_directly(book, email):
                store.update_item(
                    campaign_id, email, status="skipped", reason=_EMAILED
                )
                return None
            if _company_already_written(book, store, email):
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason=_COMPANY_WRITTEN,
                )
                return None
            card = book.get(item["key"]) or {"company": item["company"]}
            contact: dict = next(
                (
                    c
                    for c in card.get("contacts", [])
                    if c["value"].lower() == email
                ),
                {},
            )
            vacancy = (card.get("vacancies") or [{}])[-1]
            russian = company_uses_russian(card)
            resume_pdf = resolve_resume(parameters, "email", russian)
            if resume_pdf is None:
                store.update_item(
                    campaign_id,
                    email,
                    status="failed",
                    reason="Не найдено резюме для вложения",
                )
                return None
            name = candidate_name(parameters, resume_pdf)
            try:
                letter = generate_company_email(
                    resume_pdf,
                    name,
                    vacancy.get("title")
                    or (positions[0] if positions else "Python Developer"),
                    card,
                    contact.get("name", ""),
                    llm_api_key,
                    parameters,
                )
            except Exception as e:
                store.update_item(
                    campaign_id,
                    email,
                    status="failed",
                    reason=f"LLM: {e}"[:200],
                )
                return None
            code = drafts.add(
                email,
                letter["text"],
                "email",
                vacancy.get("link", ""),
                channel="email",
                subject=letter["subject"],
                campaign=campaign_id,
                russian=russian,
                resume=resume_relative_name(parameters, resume_pdf),
            )
            store.update_item(
                campaign_id, email, status="draft", code=code, reason=""
            )
            return None

        job = CampaignJob(
            campaign_id,
            "prepare",
            emails,
            step,
            pause=False,
        )
    elif kind == "followups":
        emails = [
            e
            for e, item in campaign["items"].items()
            if item.get("follow_up_code")
            and not item.get("followed_up_at")
            and drafts.get(item["follow_up_code"]) is not None
        ]

        def step(email: str) -> Optional[str]:
            live_item = _live_campaign_item(store, campaign_id, email)
            if (
                live_item is None
                or not live_item.get("follow_up_code")
                or book.get(live_item["key"]) is None
            ):
                logger.info(
                    f"Напоминание: {email} удалён из кампании — пропускаю."
                )
                return None
            result = send_hr_draft(parameters, live_item["follow_up_code"])
            if not result.startswith("Отправлено"):
                logger.warning(f"Напоминание {email}: {result}")
            return None

        job = CampaignJob(campaign_id, "followups", emails, step, pause=True)
    else:
        emails = [
            e
            for e, item in campaign["items"].items()
            if item["status"] == "draft"
        ]
        # «Отправлять» — режим рассылки, а не разовый прогон: что не ушло
        # сегодня (лимит, вечер, выходные), check_campaign_sending
        # продолжит в следующее время отправки.
        store.update(
            campaign_id,
            sending=True,
            resume=str(resume_path or ""),
            alerted="",
        )

        def step(email: str) -> Optional[str]:
            guard = mail_guard.plan(parameters, output_folder)
            if not guard["can_send"]:
                return guard["reason"]
            live_item = _live_campaign_item(store, campaign_id, email)
            if live_item is None or live_item["status"] != "draft":
                logger.info(
                    f"Рассылка: {email} удалён из кампании или уже не "
                    "черновик — пропускаю."
                )
                return None
            code = live_item["code"]
            if book.get(live_item["key"]) is None:
                # Контакт удалили из базы, пока шла отправка.
                drafts.remove(code)
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason="контакт удалён из базы",
                )
                return None
            if drafts.get(code) is None:
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason="черновик удалён в «Общении»",
                )
                return None
            if _emailed_directly(book, email):
                drafts.remove(code)
                store.update_item(
                    campaign_id, email, status="skipped", reason=_EMAILED
                )
                return None
            if _company_already_written(book, store, email):
                drafts.remove(code)
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason=_COMPANY_WRITTEN,
                )
                return None
            sent_draft = drafts.get(code) or {}
            result = send_hr_draft(parameters, code, attachment=resume_path)
            if _gmail_auth_failed(result):
                # Пароль приложения отозван/сменён — все письма упадут так же.
                # Стоп и один сигнал; снимется, когда сохраните новый пароль.
                store.update(
                    campaign_id,
                    error="Gmail не принял пароль приложения — создайте "
                    "новый в Настройках → Почта и письма",
                )
                return "Gmail не принял пароль приложения"
            if is_network_error(result):
                # Почта недоступна (VPN, обрыв) — упадут и остальные письма.
                # Стоп до следующей проверки, письмо остаётся черновиком.
                return GMAIL_UNREACHABLE_HINT
            if result.startswith("Отправлено"):
                store.update_item(
                    campaign_id,
                    email,
                    status="sent",
                    sent_at=datetime.now().astimezone().isoformat(),
                    reason="",
                    subject=sent_draft.get("subject", ""),
                    text=sent_draft.get("text", ""),
                )
                return None
            if result.startswith("⏸"):
                return result[2:]  # остальные останутся черновиками до завтра
            store.update_item(
                campaign_id, email, status="failed", reason=result[:200]
            )
            return None

        job = CampaignJob(
            campaign_id,
            "send",
            emails,
            step,
            pause=lambda: mail_guard.human_pause(
                mail_guard.plan(parameters, output_folder)
            ),
        )
    job.start()
    return job


def _gmail_auth_failed(result: str) -> bool:
    return result.startswith("Не удалось отправить") and any(
        m in result
        for m in (
            "535",
            "Username and Password",
            "Authentication",
            "BadCredentials",
        )
    )


def check_campaign_sending(parameters: dict, llm_api_key: str) -> None:
    """Раз в 5 минут, пока запущен Почтальон:
    следующая порция писем (раз в день) и продолжение начатых рассылок,
    когда снова можно — время отправки, лимит, нет волны возвратов."""
    output_folder: Path = parameters["outputFileDirectory"]
    if is_paused(output_folder):
        return  # «Пауза на всё»: ни новых порций, ни отправки
    _prepare_campaign_batches(parameters, llm_api_key)
    if not mail_guard.plan(parameters, output_folder)["can_send"]:
        return
    for cid, campaign in CampaignStore(output_folder).all().items():
        if (
            campaign.get("sending")
            and not campaign.get("error")
            and not CampaignJob.RUNNING.get(cid)
            and any(
                item["status"] == "draft"
                for item in campaign["items"].values()
            )
        ):
            resume = (
                Path(campaign["resume"]) if campaign.get("resume") else None
            )
            start_campaign_job(parameters, llm_api_key, cid, "send", resume)
            return  # по одной рассылке за раз — лимит общий


def stop_campaign_sending(output_folder: Path) -> int:
    """«Пауза на всё»: идущие отправки писем останавливаются после текущего
    письма. Рассылки остаются «в отправке» и продолжат сами, когда пауза
    снята (check_campaign_sending). Возвращает, сколько остановили."""
    stopped = 0
    for job in list(CampaignJob.RUNNING.values()):
        if job.kind in ("send", "followups") and job.is_alive():
            job.stop()
            stopped += 1
    return stopped


def _prepare_campaign_batches(parameters: dict, llm_api_key: str) -> None:
    """Раз в день — следующая порция писем начатой рассылки: когда прошлая
    порция отправлена (черновиков нет), а в очереди ещё есть адреса.
    Готовые письма ждут отправки во вкладке «Рассылка»."""
    store = CampaignStore(parameters["outputFileDirectory"])
    today = datetime.now().astimezone().date().isoformat()
    for cid, campaign in store.all().items():
        statuses = [item["status"] for item in campaign["items"].values()]
        if (
            campaign.get("batch_day")
            and campaign["batch_day"] != today
            and "pending" in statuses
            and "draft" not in statuses
            and not CampaignJob.RUNNING.get(cid)
        ):
            start_campaign_job(parameters, llm_api_key, cid, "prepare")
