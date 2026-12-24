"""Рассылки по компаниям: состав, состояние, черновики."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException

from backend.api.context import AppContext, get_ctx
from backend.api.services.companies import get_contacts, source_group
from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.core.config_validator import ConfigValidator
from backend.core.language import looks_russian as _looks_russian
from backend.outreach import mail_guard
from backend.outreach.campaign import (
    CampaignJob,
    CampaignStore,
    campaign_stats,
)
from backend.outreach.email_channel import is_network_error
from backend.resume.routing import resolve_resume, resolve_resume_name


def draft_resume_display(config: dict, draft: dict) -> dict:
    """Какой PDF реально уйдёт вложением при отправке и для какой аудитории
    (та же логика выбора, что в main._send_email_draft) — только для показа
    в очереди черновиков. Имя файла само по себе не всегда подсказывает
    "русская/зарубежная" (например resume.pdf vs CV.pdf без суффиксов),
    поэтому подпись считаем отдельно и отдаём вместе с именем."""
    if draft.get("channel") != "email" or draft.get("kind") == "follow_up":
        return {"name": "", "russian": None}
    russian = bool(
        draft.get("russian", _looks_russian(draft.get("subject", "")))
    )
    resume_path = resolve_resume_name(config, draft.get("resume"))
    if resume_path is None:
        resume_path = resolve_resume(config, "email", russian)
    return {
        "name": resume_path.name if resume_path else "",
        "russian": russian if resume_path else None,
    }


def drop_lost_drafts(ctx: AppContext) -> None:
    """Письмо рассылки удалили в обход неё (во «Входящих», чисткой
    черновиков) — адрес остался «черновиком» без текста: карточка обещала
    «готово 1 письмо», а показать нечего. Такие — «пропущено».
    И обратно: «письмо удалено», а черновик на месте — пометка ложная
    (файл черновиков читался посреди записи и казался пустым, живьём
    2026-10-31: 11 писем рассылки пропали из «Рассылки», а в Базе висели
    «черновиком», и «Написать письма» отвечал «уже писали»)."""
    store = CampaignStore(ctx.output_folder)
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    for cid, campaign in store.all().items():
        for email, item in campaign["items"].items():
            if item["status"] == "draft" and item.get("code") not in drafts:
                store.update_item(
                    cid, email, status="skipped", reason="письмо удалено"
                )
            elif item.get("code") in drafts and (
                (
                    item["status"] == "skipped"
                    and item.get("reason") == "письмо удалено"
                )
                # Gmail был недоступен (VPN) — письмо не виновато, повторим.
                or (
                    item["status"] == "failed"
                    and is_network_error(item.get("reason", ""))
                )
            ):
                store.update_item(cid, email, status="draft", reason="")


def campaign_view(ctx: AppContext, campaign: Optional[dict]) -> dict:
    if campaign is None:  # удалили, пока шёл запрос
        raise HTTPException(404, "Рассылка не найдена")
    # Текст готовых писем — чтобы прочитать их прямо в рассылке.
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    return {
        "id": campaign["id"],
        "name": campaign["name"],
        "created_at": campaign["created_at"],
        "stats": {
            **campaign_stats(campaign),
            "followed_up": sum(
                1
                for i in campaign["items"].values()
                if i.get("followed_up_at")
            ),
        },
        "progress": CampaignJob.progress(campaign["id"]),
        "sending": bool(campaign.get("sending")),
        "items": [
            {
                "email": email,
                **item,
                "subject": drafts.get(item["code"], {}).get("subject", ""),
                "text": drafts.get(item["code"], {}).get("text", ""),
                # Готовое напоминание (молчат N дней) — если его не убрали.
                "follow_up_text": (
                    drafts.get(item.get("follow_up_code", ""), {}).get(
                        "text", ""
                    )
                    if not item.get("followed_up_at")
                    else ""
                ),
            }
            for email, item in campaign["items"].items()
        ],
    }


def get_campaigns(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Рассылки и сколько адресов из базы ещё можно в них взять."""
    in_campaigns = CampaignStore(ctx.output_folder).emails_taken()
    sources: dict[str, int] = {}
    available = 0
    for card in get_contacts(ctx):
        if card["status"] == "skip":
            continue  # «не писать» — в рассылки не попадает
        email = next(
            (
                c
                for c in card["contacts"]
                if c["kind"] == "email"
                and c["status"] == "new"
                and c["value"].lower() not in in_campaigns
            ),
            None,
        )
        if email:
            available += 1
            label = source_group(email.get("source", ""))
            sources[label] = sources.get(label, 0) + 1
    drop_lost_drafts(ctx)
    campaigns = sorted(
        CampaignStore(ctx.output_folder).all().values(),
        key=lambda c: c["created_at"],
        reverse=True,
    )
    plan = mail_guard.plan(ctx.config, ctx.output_folder)
    return {
        "available": available,
        "sources": sources,
        "campaigns": [campaign_view(ctx, c) for c in campaigns],
        "daily_limit": plan["limit"],
        "mail_plan": plan,
        "mail_status": _mail_status(ctx),
        # Сколько дней отправки займёт всё, что можно написать, — с разогревом.
        "days_needed": mail_guard.days_needed(plan, available),
        "email_connected": bool(
            (
                ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}
            ).get("app_password")
        ),
    }


def campaign_targets(
    ctx: AppContext,
    source: str = "",
    keys: list[str] | None = None,
) -> list[dict]:
    """Кому можно написать: по одному новому email на компанию, которой ещё
    нет ни в одной рассылке и которую не отметили «не писать»."""
    store = CampaignStore(ctx.output_folder)
    in_campaigns = store.emails_taken()
    targets = []
    for card in get_contacts(ctx):
        if card["status"] == "skip":
            continue  # «не писать» — в рассылки не попадает
        email = next(
            (
                c
                for c in card["contacts"]
                if c["kind"] == "email"
                and c["status"] == "new"
                and c["value"].lower() not in in_campaigns
                and (not source or source_group(c.get("source", "")) == source)
            ),
            None,
        )
        if email and (not keys or card["key"] in keys):
            targets.append(
                {
                    "key": card["key"],
                    "email": email["value"],
                    "company": card["company"] or email["value"],
                }
            )
    return targets


def close_orphan_letters(ctx: AppContext) -> int:
    """Письма компаний, удалённых из Базы, закрываются: ни ожидающих адресов,
    ни черновиков в рассылке и во «Входящих» от них не остаётся."""
    cards = ContactBook(ctx.output_folder).all()
    emails = {
        c["value"].lower()
        for card in cards.values()
        for c in card["contacts"]
        if c["kind"] == "email"
    }
    count, codes = CampaignStore(ctx.output_folder).skip_orphans(
        set(cards), emails
    )
    if codes:
        drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
        for code in codes:
            drafts.remove(code)
    return count


def absorb_new_companies(ctx: AppContext) -> int:
    """Новые компании Базы — в очередь идущей рассылки «всем» (не для
    выбранных вручную и не по одному источнику). Письма им пишутся первыми
    — см. сортировку по свежести в start_campaign_job.

    Telegram — наравне с остальными: из постов в Базу попадает только
    email для отклика, который ИИ подтвердил в проверенной вакансии
    (remember_telegram_post_contact). Раньше туда шли все контакты поста,
    и рассылка «всем» однажды написала кандидату из поста «Ищу работу» —
    поэтому Telegram держали за отдельной галочкой; теперь мусор
    отсекается до Базы, и галочка не нужна."""
    store = CampaignStore(ctx.output_folder)
    close_orphan_letters(ctx)
    started = [
        c
        for c in store.all().values()
        if c.get("batch_day") and c.get("scope") == "all"
    ]
    if not started:
        return 0
    latest = max(started, key=lambda c: c["created_at"])
    targets = campaign_targets(ctx)
    return store.add_items(latest["id"], targets) if targets else 0


def get_direct_summary(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Карточка «Сайты компаний» на Главной: сколько компаний канал
    положил в Базу и скольким из них можно разослать письмо."""

    from backend.outreach.companies import all_companies

    direct = ctx.config.get("direct") or {}
    week_ago = (datetime.now().astimezone() - timedelta(days=7)).isoformat()
    cards = [c for c in get_contacts(ctx) if "sites" in c["source_kinds"]]
    return {
        "enabled": bool(direct.get("schedule_enabled")),
        "companies": len(all_companies(ctx.config)),
        "wwr": direct.get("wwr", True) is not False,
        "hn": direct.get("hn", True) is not False,
        "trudvsem": direct.get("trudvsem", True) is not False,
        "in_base": len(cards),
        "added_week": sum(
            1 for c in cards if c.get("created_at", "") >= week_ago
        ),
        "ready": sum(
            1
            for c in cards
            if c["status"] != "skip"
            and any(
                x["kind"] == "email" and x["status"] == "new"
                for x in c["contacts"]
            )
        ),
    }


def _mail_status(ctx: AppContext) -> Optional[dict]:
    """Одно состояние отправки писем для строки «Сейчас» и карточки на
    Главной: active — отправляю, waiting — ждёт (вечер/выходные/лимит),
    stopped — нужны вы (пароль Gmail, волна возвратов). None — рассылка
    не включена."""
    campaigns = CampaignStore(ctx.output_folder).all()
    sending = [
        (cid, c)
        for cid, c in campaigns.items()
        if c.get("sending")
        and any(i["status"] == "draft" for i in c["items"].values())
    ]
    if not sending:
        return None
    plan = mail_guard.plan(ctx.config, ctx.output_folder)
    sent = [
        (i.get("sent_at"), i.get("company") or e)
        for c in campaigns.values()
        for e, i in c["items"].items()
        if i.get("sent_at")
    ]
    last = max(sent) if sent else None
    waiting = sum(
        1
        for _, c in sending
        for i in c["items"].values()
        if i["status"] == "draft"
    )
    base = {
        "campaign": sending[0][0],
        "sent_today": plan["sent_today"],
        "limit": plan["limit"],
        "waiting": waiting,
        "last": {"at": last[0], "company": last[1]} if last else None,
    }
    error = next((c["error"] for _, c in sending if c.get("error")), "")
    if error:
        return {
            **base,
            "state": "stopped",
            "text": f"Отправка остановлена: {error}",
            "goto": "settings-outreach",
        }
    if plan["bounce_stopped"]:
        return {
            **base,
            "state": "stopped",
            "text": f"Отправка остановлена: {plan['reason']}. Проверьте "
            "адреса в Базе",
            "goto": "contacts",
        }
    job = next(
        (
            CampaignJob.RUNNING[cid]
            for cid, _ in sending
            if cid in CampaignJob.RUNNING
        ),
        None,
    )
    if job is not None and job.kind == "send":
        progress = CampaignJob.progress(job.campaign_id) or {}
        minutes = round(progress.get("next_in", 0) / 60)
        return {
            **base,
            "state": "active",
            "goto": "outreach",
            # «из» — сколько реально уйдёт сегодня: лимит, если писем
            # больше, иначе отправленные + оставшиеся (а не «0 из 50» при 8).
            "text": f"Отправляю письма: {plan['sent_today']} из "
            f"{min(plan['limit'], plan['sent_today'] + waiting)} сегодня"
            + (f" · следующее через ~{minutes} мин" if minutes else ""),
        }
    reason = plan["reason"] or "продолжу в ближайшие минуты"
    return {
        **base,
        "state": "waiting",
        "goto": "outreach",
        "text": f"Рассылка ждёт ({waiting}): {reason[0].lower() + reason[1:]}",
    }
