"""Компании."""

from __future__ import annotations

import time
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import (
    AppContext,
    agent_on,
    get_ctx,
    user_data_folder,
)
from backend.api.routers.forms import get_forms
from backend.api.services.background import reply_check_state
from backend.api.services.campaigns import (
    campaign_targets,
    close_orphan_letters,
    get_campaigns,
    get_direct_summary,
)
from backend.api.services.forms import site_forms_running
from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.core.config_validator import ConfigValidator
from backend.core.constants import RESUME_PDF
from backend.outreach import mail_guard
from backend.outreach.campaign import CampaignJob, CampaignStore
from backend.platforms.headhunter import candidate_profile

router = APIRouter()


class ContactsBulk(BaseModel):
    keys: list[str]
    action: str  # skip / unskip / delete


@router.post("/api/contacts/bulk")
def post_contacts_bulk(
    body: ContactsBulk, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Действия над выбранными компаниями базы. delete возвращает
    удалённые карточки."""
    book = ContactBook(ctx.output_folder)
    if body.action in ("skip", "unskip"):
        book.update(body.keys, do_not_contact=body.action == "skip")
        return {"ok": True}
    if body.action in ("mark_written", "unmark_written"):
        # «Писал сам» — письмо ушло мимо бота; ручная отметка снимается,
        # а настоящая отправка (с message_id) — нет.
        now = datetime.now().astimezone().isoformat()
        cards = book.all()
        for key in body.keys:
            for c in (cards.get(key) or {}).get("contacts", []):
                if body.action == "mark_written" and not c.get("sent_at"):
                    book.update_contact(
                        c["value"], sent_at=now, manual_written=True
                    )
                elif body.action == "unmark_written" and c.get(
                    "manual_written"
                ):
                    book.update_contact(
                        c["value"], sent_at="", manual_written=False
                    )
        return {"ok": True}
    if body.action == "delete":
        removed = book.delete(body.keys)
        close_orphan_letters(ctx)
        return {"removed": removed}
    raise HTTPException(400, "Неизвестное действие")


@router.get("/api/companies/letters")
def get_companies_letters(
    sent: int = 150, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Письма HR для «Компаний» — только чтение: что ушло и что ждёт отправки
    (новые сверху), сколько ушло сегодня из лимита, идёт ли отправка прямо
    сейчас и отправляет ли агент сам (direct.auto_send). Ничего не запускает.
    """
    store = CampaignStore(ctx.output_folder)
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    rows, waiting = [], 0
    working, next_in, done = (
        "",
        0,
        0,
    )  # prepare — пишет письма, send/followups — отправляет
    for campaign in store.all().values():
        job = CampaignJob.RUNNING.get(campaign["id"])
        if job is not None and job.is_alive():
            working, done = job.kind, job.done
            next_in = (
                max(0, int(job.next_at - time.time())) if job.next_at else 0
            )
        for email, item in campaign["items"].items():
            status = item["status"]
            if status == "draft":
                waiting += 1
            if status not in ("sent", "replied", "bounced", "failed", "draft"):
                continue
            draft = drafts.get(item.get("code", ""), {})
            follow = item.get("follow_up_code", "")
            rows.append(
                {
                    "code": item.get("code", "") if status == "draft" else "",
                    # напоминание уже написано (проверка ящика) и ещё не ушло
                    "follow_up": (
                        follow
                        if follow in drafts and not item.get("followed_up_at")
                        else ""
                    ),
                    "at": item.get("sent_at") or "",
                    "email": email,
                    "key": item.get("key", ""),
                    "company": item.get("company", "") or email,
                    "subject": item.get("subject") or draft.get("subject", ""),
                    "text": item.get("text") or draft.get("text", ""),
                    "status": status,
                    "reason": item.get("reason", ""),
                }
            )
    # журнал «что ушло» — по дате, новые сверху; ушедшие без ответа — страницами по sent,
    # черновики и ответы/возвраты — все
    rows.sort(key=lambda r: r["at"], reverse=True)
    counts = {
        k: sum(1 for r in rows if r["status"] == k)
        for k in ("draft", "sent", "replied", "bounced", "failed")
    }
    silent = [r for r in rows if r["status"] == "sent"][: max(0, sent)]
    rows = sorted(
        [r for r in rows if r["status"] != "sent"] + silent,
        key=lambda r: (r["status"] == "draft", r["at"]),
        reverse=True,
    )
    to_write = campaign_targets(ctx)
    counts["to_write"] = len(to_write)
    plan = mail_guard.plan(ctx.config, ctx.output_folder)
    secrets = ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}
    return {
        "items": rows,
        "to_write": to_write[:100],
        "counts": counts,
        "waiting": waiting,
        "working": working,
        "next_in": next_in,  # секунд до следующего письма
        "done": done,  # сколько сделано в этом заходе
        "sending": any(c.get("sending") for c in store.all().values()),
        # рассылка «всем» идёт порциями: новые компании агент дописывает сам
        "started": any(
            c.get("batch_day") and c.get("scope") == "all"
            for c in store.all().values()
        ),
        "auto_send": bool((ctx.config.get("direct") or {}).get("auto_send")),
        "agent_on": agent_on("mail"),
        "mail_ok": bool(
            secrets.get("address") and secrets.get("app_password")
        ),
        "today": {
            "sent": plan["sent_today"],
            "limit": plan["limit"],
            "can_send": plan["can_send"],
            "reason": plan["reason"],
        },
    }


@router.get("/api/companies/overview")
def get_companies_overview(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Раздел «Компании» одним запросом: что готово для агента (почта,
    резюме, анкета о себе, поиск) и что он уже сделал — компании, вакансии
    с сайтов, анкеты по состояниям, письма HR."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    email = secrets.get("email") or {}
    mail_ok = bool(email.get("address") and email.get("app_password"))
    summary = get_direct_summary(ctx)
    profile = (
        candidate_profile.load_profile(user_data_folder() / "hh")
        if user_data_folder()
        else {}
    )
    forms = get_forms(ctx)
    states: dict[str, int] = {}
    for item in forms["items"]:
        if item.get("source") == "chat":
            continue  # анкеты из чатов hh ведутся в «Общении», здесь — только формы на сайтах
        key = "fill" if item["state"] == "queued" else item["state"]
        states[key] = states.get(key, 0) + 1
    letters = {"sent": 0, "replied": 0, "drafts": 0}
    for campaign in get_campaigns(ctx)["campaigns"]:
        for item in campaign["items"]:
            status = item.get("status")
            if status in ("sent", "replied"):
                letters["sent"] += 1
            if status == "replied":
                letters["replied"] += 1
            if status == "draft":
                letters["drafts"] += 1
    found = sum(
        1
        for e in ctx.applied_log.find_by_company("")
        if e.get("source") == "direct"
    )
    return {
        "ready": [
            {
                "key": "mail",
                "ok": mail_ok,
                "label": "Почта Gmail",
                "note": (
                    email.get("address")
                    if mail_ok
                    else "Нужна, чтобы писать HR и получать ответы"
                ),
            },
            {
                "key": "resume",
                "ok": bool(
                    user_data_folder()
                    and (user_data_folder() / RESUME_PDF).exists()
                ),
                "label": "Резюме",
                "note": (
                    "PDF прикладывается к анкетам"
                    if user_data_folder()
                    and (user_data_folder() / RESUME_PDF).exists()
                    else "Загрузите PDF, агент приложит его к анкетам"
                ),
            },
            {
                "key": "profile",
                "ok": any(str(v).strip() for v in profile.values()),
                "label": "Анкета о себе",
                "note": (
                    "Из неё агент отвечает на вопросы форм"
                    if any(str(v).strip() for v in profile.values())
                    else "Заполните: из неё агент отвечает на вопросы"
                ),
            },
            {
                "key": "search",
                "ok": summary["enabled"],
                "label": "Поиск на сайтах",
                "note": (
                    f"Своих компаний: {summary['companies']} · доски WWR и HN"
                    if summary["enabled"]
                    else "Выключен — агент не ищет вакансии на сайтах"
                ),
            },
        ],
        "flow": {
            "companies": summary["companies"] + summary["in_base"],
            "vacancies": found,
            "forms": states,
            "letters": letters,
            "can_write": summary["ready"],
        },
        "running": site_forms_running(),
        "agents": {"mail": agent_on("mail"), "form": agent_on("form")},
        "mode": forms["settings"],
        "replies": reply_check_state(ctx),
    }
