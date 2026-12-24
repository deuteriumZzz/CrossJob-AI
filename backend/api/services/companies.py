"""База компаний: статусы, события, список контактов."""

from __future__ import annotations

from fastapi import Depends

from backend.api.context import AppContext, get_ctx
from backend.contacts.contact_book import ContactBook, company_key
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.outreach.campaign import CAMPAIGNS_FILE, CampaignStore
from backend.outreach.message_writer import company_uses_russian
from backend.resume.routing import resolve_resume


def _backfill_contact_book(ctx: AppContext, book: ContactBook) -> None:
    """Один раз при первом открытии вкладки: контакты, найденные раньше
    (email из вакансий «Прямого поиска»), переносятся в книгу."""
    for e in ctx.applied_log.find_by_company(""):
        if e.get("contacts"):
            book.add(
                e["company"],
                [
                    {
                        "kind": "email",
                        "value": c,
                        "source": "текст вакансии",
                        "source_url": e["link"],
                    }
                    for c in e["contacts"]
                ],
                vacancy={
                    "title": e["title"],
                    "link": e["link"],
                    "source": e["source"],
                },
            )
    if not book.path.exists():
        book._save({"companies": {}})


def _contact_status(
    contact: dict,
    conversations,
    sent_by_email: dict,
    draft_contacts: set,
    campaign=None,
) -> str:
    """sent_by_email: email → отклики, где ему писали; draft_contacts —
    кому есть черновик (оба — заранее, иначе на тысячах компаний это
    перебор всех откликов для каждого контакта)."""
    value = contact["value"].lower()
    # Отметки на самом контакте — письма из Telegram-парсера и «Входящих».
    if contact.get("replied_at"):
        return "replied"
    if contact.get("bounced_at"):
        return "bounced"
    if campaign and value in campaign.get("replied", ()):
        return "replied"
    if campaign and value in campaign.get("bounced", ()):
        return "bounced"
    if value in draft_contacts:
        return "draft"
    if contact.get("sent_at") or (
        campaign and value in campaign.get("sent", ())
    ):
        return "written"
    if contact["kind"] == "telegram":
        conv = conversations.get(contact["value"])
        if conv:
            if any(m["direction"] == "in" for m in conv["messages"]):
                return "replied"
            return "written"
    if contact["kind"] == "email":
        sent = sent_by_email.get(value, [])
        if any(e.get("email_replied") for e in sent):
            return "replied"
        if sent:
            return "written"
    return "new"


_STATUS_ORDER = ["new", "bounced", "draft", "written", "replied"]


def _contact_events(
    ctx: AppContext, conversations, entries, drafts
) -> dict[str, list[dict]]:
    """История по каждому контакту (email/@ник → [{at, text}]) — для
    «последнего действия» и истории в карточке компании."""
    events: dict[str, list[dict]] = {}

    def add(value: str, at: str, text: str) -> None:
        if value and at:
            events.setdefault(value.lower(), []).append(
                {"at": at, "text": text}
            )

    for campaign in CampaignStore(ctx.output_folder).all().values():
        for email, item in campaign["items"].items():
            add(email, item.get("sent_at", ""), "письмо отправлено")
            add(
                email, item.get("followed_up_at", ""), "напоминание отправлено"
            )
            add(email, item.get("replied_at", ""), "ответили на письмо")
            if item["status"] == "bounced":
                add(
                    email, item.get("sent_at", ""), "письмо не дошло (возврат)"
                )
    for draft in drafts.values():
        add(
            draft["contact"],
            draft.get("created_at", ""),
            "черновик ждёт отправки",
        )
    for conv in conversations.all():
        for m in conv["messages"]:
            add(
                conv["contact"],
                m["at"],
                (
                    "ответ в Telegram"
                    if m["direction"] == "in"
                    else "написали в Telegram"
                ),
            )
    for e in entries:
        add(
            e.get("outreach_email", ""),
            e.get("outreach_sent_at", ""),
            "письмо HR по вакансии",
        )
    for history in events.values():
        history.sort(key=lambda ev: ev["at"])
    return events


def _source_kind(source: str) -> str:
    """Для фильтра и значка в базе: file / telegram / sites / dossier / vacancy."""
    group = source_group(source)
    return {
        "Telegram-каналы": "telegram",
        "Сайты компаний": "sites",
        "Досье компаний": "dossier",
        "Тексты вакансий": "vacancy",
    }.get(group, "file")


def get_contacts(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Вкладка «Контакты»: компании и люди, которым можно написать, со
    статусом по каждому контакту (не писали / черновик / написали /
    ответили) — статус считается из переписки и черновиков."""
    book = ContactBook(ctx.output_folder)
    if not book.path.exists():
        _backfill_contact_book(ctx, book)
    # Пересчёт базы (статусы, история) дорогой на тысячах компаний, а
    # Главная спрашивает часто — считаем заново, только если изменился
    # какой-то из файлов, из которых она складывается, или чёрный список.
    sources = [
        book.path,
        ctx.output_folder / CAMPAIGNS_FILE,
        ctx.output_folder / HR_DRAFTS_FILE,
        ctx.output_folder / "telegram_conversations.json",
        ctx.applied_log.path,
    ]
    cache_key = (
        str(ctx.output_folder),
        tuple(p.stat().st_mtime_ns if p.exists() else 0 for p in sources),
        tuple(ctx.config.get("company_blacklist") or []),
    )
    if _CONTACTS_CACHE.get("key") == cache_key:
        return _CONTACTS_CACHE["value"]
    result = _build_contacts(ctx, book)
    _CONTACTS_CACHE.update(key=cache_key, value=result)
    return result


_CONTACTS_CACHE: dict = {}


def _build_contacts(ctx: AppContext, book: ContactBook) -> list[dict]:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    entries = ctx.applied_log.find_by_company("")
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    campaigns = CampaignStore(ctx.output_folder)
    campaign = {
        "sent": campaigns.emails_with_status("sent", "failed"),
        "bounced": campaigns.emails_with_status("bounced"),
        "replied": campaigns.emails_with_status("replied"),
    }
    events = _contact_events(ctx, conversations, entries, drafts)
    sent_by_email: dict[str, list[dict]] = {}
    for e in entries:
        if e.get("outreach_email"):
            sent_by_email.setdefault(e["outreach_email"].lower(), []).append(e)
    draft_contacts = {d["contact"].lower() for d in drafts.values()}
    # Общий чёрный список из «Что ищу» действует и на рассылку.
    blacklist = {
        company_key(c)
        for c in ctx.config.get("company_blacklist") or []
        if company_key(c)
    }
    cards = []
    for key, card in book.all().items():
        contacts = [
            {
                **c,
                "status": _contact_status(
                    c, conversations, sent_by_email, draft_contacts, campaign
                ),
                "source_kind": _source_kind(c.get("source", "")),
            }
            for c in card["contacts"]
        ]
        status = max(
            (c["status"] for c in contacts),
            key=_STATUS_ORDER.index,
            default="new",
        )
        if (
            card.get("do_not_contact")
            or company_key(card.get("company") or "") in blacklist
        ):
            status = "skip"
        history = sorted(
            [
                {
                    "at": c.get("found_at", ""),
                    "text": f"добавлен {c['value']} — "
                    f"{c.get('source') or 'источник не указан'}",
                }
                for c in card["contacts"]
            ]
            + [
                ev
                for c in card["contacts"]
                for ev in events.get(c["value"].lower(), [])
            ]
            + [
                {"at": c[f], "text": f"{text} {c['value']}"}
                for c in card["contacts"]
                for f, text in (
                    ("sent_at", "письмо отправлено"),
                    ("followed_up_at", "напоминание отправлено"),
                    ("replied_at", "ответили"),
                    ("bounced_at", "возврат письма"),
                )
                if c.get(f)
            ],
            key=lambda ev: ev["at"],
        )
        primary = next(
            (c for c in contacts if c["kind"] == "email"),
            contacts[0] if contacts else None,
        )
        cards.append(
            {
                "key": key,
                **card,
                "contacts": contacts,
                "status": status,
                # Текст вакансии (до 4000 символов) интерфейсу не нужен — на
                # тысячах компаний это мегабайты на каждое открытие Базы.
                "vacancies": [
                    {k: v for k, v in vac.items() if k != "text"}
                    for vac in card["vacancies"]
                ],
                "primary": primary,
                "hr": next((c["name"] for c in contacts if c.get("name")), ""),
                # Компания из «Сайтов компаний» без найденного email — тоже
                # «sites».
                "files": sorted(
                    {
                        source_group(c.get("source", ""))[len("файл ") :]
                        for c in card["contacts"]
                        if c.get("source", "").startswith("файл ")
                    }
                ),
                "source_kinds": sorted(
                    {c["source_kind"] for c in contacts}
                    | (
                        {"sites"}
                        if any(
                            v.get("source") == "direct"
                            for v in card["vacancies"]
                        )
                        else set()
                    )
                ),
                "history": history,
                "last": history[-1] if history else None,
                # Какое резюме уйдёт вложением, если написать этой
                # компании (см. Настройки → Почта и письма → маршруты
                # резюме) — видно прямо на карточке, не только в
                # отдельной вкладке настроек.
                "resume_hint": (lambda resume: resume.name if resume else "")(
                    resolve_resume(
                        ctx.config, "email", company_uses_russian(card)
                    )
                ),
            }
        )
    return sorted(cards, key=lambda c: c.get("updated_at", ""), reverse=True)


def source_group(source: str) -> str:
    """Группа источника для фильтра рассылки."""
    if source.startswith("Сайты компаний"):
        return "Сайты компаний"
    if source.startswith("файл "):
        return source.split(",")[0]
    # «пост в @канал» — найден в посте (email для отклика, «не писать»),
    # «отклик на пост в @канал» — мы ему написали
    # (remember_telegram_post_contact).
    if source.startswith(("пост в ", "отклик на пост в ")):
        return "Telegram-каналы"
    if source.startswith("сайт") or source.startswith("Hunter"):
        return "Досье компаний"
    return "Тексты вакансий"
