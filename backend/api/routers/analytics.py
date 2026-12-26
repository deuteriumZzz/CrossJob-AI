"""Аналитика и журнал агента."""

from __future__ import annotations

import time
from datetime import datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends

from backend.ai import provider_chain, usage
from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.services.applications import (
    APPLIED_STATUSES,
    HUB_SOURCE_LABELS,
    agent_branches,
    hub_entry_outcome,
    parse_journal_at,
)
from backend.api.services.errors import classify_error
from backend.api.services.forms import FORMS_RUN
from backend.core import agent_journal
from backend.outreach import finds
from backend.outreach.source_registry import SourceRegistry
from backend.platforms.headhunter import candidate_profile
from backend.scheduling.runner import ALL_SOURCES
from backend.scheduling.state import load_state

router = APIRouter()


ALERT_MINUTES = 10


@router.get("/api/agent/alerts")
def get_agent_alerts(
    since: float = 0, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Свежие сбои для Механика: нейросети не ответили, ход площадки упал."""
    items = provider_chain.recent_errors(user_data_folder() / "hh")
    items += usage.recent_errors(ctx.output_folder)
    for name, entry in load_state(ctx.output_folder).items():
        error = classify_error(entry.get("last_error"))
        if entry.get("status") == "error" and error and entry.get("last_run"):
            at = datetime.fromisoformat(entry["last_run"]).timestamp()
            at += entry.get("duration_seconds") or 0
            items.append({"text": error["summary"], "at": at, "source": name})
    since = max(since, time.time() - ALERT_MINUTES * 60)
    return {
        "items": sorted(
            (x for x in items if x["at"] > since), key=lambda x: x["at"]
        )
    }


@router.get("/api/agent/journal")
def get_agent_journal(
    since: int = 0, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Лента агента для Кейса: события (что, почему, уверенность) и что он
    делает прямо сейчас."""
    thread = FORMS_RUN["thread"]
    now = None
    if thread and thread.is_alive():
        from backend.outreach import forms_agent

        busy = [
            {"link": k, **v}
            for k, v in forms_agent.FormStore(
                ctx.config["outputFileDirectory"]
            )
            .all()
            .items()
            if v.get("state") == "fill"
        ]
        if busy:
            now = {
                "kind": "form",
                "text": "Заполняет анкету · "
                + (
                    busy[0].get("company")
                    or forms_agent.site_of(busy[0]["link"])
                ),
                "step": busy[0].get("note", ""),
                "link": busy[0]["link"],
                "chat": busy[0].get("chat_id", ""),
            }
    return {
        "events": agent_journal.recent(ctx.output_folder, since),
        "now": now,
        "branches": agent_branches(ctx, now),
    }


@router.get("/api/scout")
def get_scout(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Что нашёл Сыщик: компании, каналы, вакансии из каналов."""
    return finds.recent(ctx.output_folder)


_SKIP_REASONS = {
    "skipped_low_fit": "Не подошло по смыслу",
    "skipped_requirements": "Не прошло ваши требования",
    "skipped_easy_apply_failed": "Форма отклика не открылась",
    "skipped_closed_posting": "Вакансию закрыли",
}
_SCORE_BANDS = (
    ("0–4", 0, 4.99),
    ("5–6", 5, 6.99),
    ("7–8", 7, 8.99),
    ("9–10", 9, 10),
)


def _registry_analytics(output_folder) -> dict:
    """Что нашла разведка источников: сайты компаний и Telegram-каналы."""
    data = SourceRegistry(output_folder).all()
    companies = data.get("companies") or {}
    channels = data.get("channels") or {}

    def _counts(items: dict) -> dict:
        out: dict[str, int] = {}
        for item in items.values():
            status = str(item.get("status") or "unknown")
            out[status] = out.get(status, 0) + 1
        return out

    def _recent(items, status, limit=10):
        rows = [
            item for item in items.values() if item.get("status") == status
        ]
        rows.sort(
            key=lambda item: str(item.get("updated_at") or ""), reverse=True
        )
        return rows[:limit]

    active_companies = [
        {
            "name": item.get("name")
            or item.get("slug")
            or item.get("domain")
            or "",
            "ats": item.get("ats") or "",
            "slug": item.get("slug") or "",
            "parser": item.get("parser") or "",
            "jobs_seen": item.get("jobs_seen") or 0,
            "matches": item.get("matches") or 0,
        }
        for item in _recent(companies, "active")
    ]
    active_channels = [
        {
            "username": item.get("username") or "",
            "matches": item.get("matches") or 0,
            "posts_seen": item.get("posts_seen") or 0,
        }
        for item in _recent(channels, "active")
    ]
    return {
        "companies": {"total": len(companies), **_counts(companies)},
        "channels": {"total": len(channels), **_counts(channels)},
        "active_companies": active_companies,
        "active_channels": active_channels,
    }


@router.get("/api/analytics")
def get_analytics(
    period: str = "week", ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Аналитика» — только цифры, без карточек (карточки живут в «Общении»):
    воронка, ход по дням, площадки, что даёт оценка ИИ, что отсеял агент и
    что агент сделал сам. Период: week | month | all; рядом — прошлый такой же.
    """

    from backend.outreach.forms_agent import FormStore

    now = datetime.now().astimezone()
    today = now.date()
    # только площадки, которые приложение поддерживает сейчас: старая история
    # снятых площадок остаётся в журнале, но в цифры не попадает
    live = set(HUB_SOURCE_LABELS) | {name for name, _ in ALL_SOURCES}
    entries = [
        e
        for e in ctx.applied_log.find_by_company("")
        if (e.get("source") or "") in live
    ]

    def day_of(entry: dict):
        try:
            moment = datetime.fromisoformat(entry.get("applied_at") or "")
        except ValueError:
            return None
        return (
            (moment if moment.tzinfo else moment.astimezone())
            .astimezone()
            .date()
        )

    dated = [(e, d) for e in entries if (d := day_of(e))]
    span = {"week": 7, "month": 30}.get(period)
    if span:
        start = today - timedelta(days=span - 1)
        prev_start = start - timedelta(days=span)
    else:
        period = "all"
        start = min((d for _, d in dated), default=today)
        prev_start = None
    cur = [(e, d) for e, d in dated if d >= start]
    sent = [
        (e, d) for e, d in cur if (e.get("status") or "") in APPLIED_STATUSES
    ]
    skipped = [
        e for e, _ in cur if (e.get("status") or "").startswith("skipped_")
    ]
    outcome = {id(e): hub_entry_outcome(e)[0] for e, _ in sent}
    replied = lambda e: outcome[id(e)] in (
        "replied",
        "test",
        "invitation",
        "offer",
        "rejected",
    )
    invited = lambda e: outcome[id(e)] in ("test", "invitation", "offer")
    viewed = lambda e: replied(e) or (
        e.get("last_known_state") or ""
    ).casefold().startswith("просмотрен")

    n_sent = len(sent)
    n_replied = sum(replied(e) for e, _ in sent)
    n_invited = sum(invited(e) for e, _ in sent)
    prev_sent = None
    if prev_start:
        prev_sent = sum(
            1
            for e, d in dated
            if prev_start <= d < start
            and (e.get("status") or "") in APPLIED_STATUSES
        )

    # ход: по дням за неделю/месяц, по неделям за всё время
    if span:
        keys = [start + timedelta(days=i) for i in range(span)]
        bucket = lambda d: d
    else:
        first = start - timedelta(days=start.weekday())
        keys = [
            first + timedelta(weeks=i)
            for i in range((today - first).days // 7 + 1)
        ][-52:]
        bucket = lambda d: d - timedelta(days=d.weekday())
    months = (
        "янв",
        "фев",
        "мар",
        "апр",
        "мая",
        "июн",
        "июл",
        "авг",
        "сен",
        "окт",
        "ноя",
        "дек",
    )
    timeline: dict[Any, dict[str, Any]] = {
        k: {
            "date": k.isoformat(),
            "label": f"{k.day} {months[k.month - 1]}",
            "sent": 0,
            "replied": 0,
        }
        for k in keys
    }
    for e, d in sent:
        row = timeline.get(bucket(d))
        if row:
            row["sent"] += 1
            row["replied"] += replied(e)

    platforms: dict[str, dict] = {}
    for e, _ in sent:
        sid = e.get("source") or "other"
        row = platforms.setdefault(
            sid,
            {
                "id": sid,
                "label": HUB_SOURCE_LABELS.get(sid, sid),
                "sent": 0,
                "replied": 0,
                "invited": 0,
            },
        )
        row["sent"] += 1
        row["replied"] += replied(e)
        row["invited"] += invited(e)

    scores = []
    for band, lo, hi in _SCORE_BANDS:
        rows = [
            e
            for e, _ in sent
            if isinstance(e.get("score"), (int, float))
            and lo <= e["score"] <= hi
        ]
        scores.append(
            {
                "band": band,
                "sent": len(rows),
                "replied": sum(map(replied, rows)),
                "invited": sum(map(invited, rows)),
            }
        )

    reasons: dict[str, int] = {}
    for e in skipped:
        label = _SKIP_REASONS.get(e.get("status") or "", "Другое")
        reasons[label] = reasons.get(label, 0) + 1

    since = datetime.combine(start, datetime.min.time()).astimezone()
    events = [
        e
        for e in agent_journal.recent(ctx.output_folder, limit=10_000)
        if (lambda at: at and at >= since)(parse_journal_at(e.get("at")))
    ]
    forms = [
        f
        for f in FormStore(ctx.output_folder).all().values()
        if (lambda at: at and at >= since)(parse_journal_at(f.get("at")))
    ]
    agent = {
        "bot_replies": sum(
            1
            for e in events
            if e.get("kind") == "bot"
            and str(e.get("text", "")).startswith("Ответил")
        ),
        "drafts": sum(1 for e in events if e.get("kind") == "draft"),
        "forms_sent": sum(1 for f in forms if f.get("state") == "gone"),
        "forms_ready": sum(1 for f in forms if f.get("state") == "check"),
        "learned": (
            len(candidate_profile.load_learned(user_data_folder() / "hh"))
            if user_data_folder()
            else 0
        ),
    }

    return {
        "period": period,
        "generated_at": now.isoformat(),
        "since": start.isoformat(),
        "kpi": {
            "sent": n_sent,
            "prev_sent": prev_sent,
            "replied": n_replied,
            "invited": n_invited,
            "rejected": sum(outcome[id(e)] == "rejected" for e, _ in sent),
            "screened": len(skipped),
        },
        "funnel": [
            {"key": "sent", "label": "Отклики", "n": n_sent},
            {
                "key": "viewed",
                "label": "Просмотрели",
                "n": sum(viewed(e) for e, _ in sent),
            },
            {"key": "replied", "label": "Ответили", "n": n_replied},
            {"key": "invited", "label": "Позвали дальше", "n": n_invited},
            {
                "key": "offer",
                "label": "Оффер",
                "n": sum(outcome[id(e)] == "offer" for e, _ in sent),
            },
        ],
        "timeline": list(timeline.values()),
        "platforms": sorted(platforms.values(), key=lambda r: -r["sent"]),
        "scores": scores,
        "screened": sorted(
            ({"reason": k, "count": v} for k, v in reasons.items()),
            key=lambda r: -r["count"],
        ),
        "agent": agent,
        "registry": _registry_analytics(ctx.output_folder),
    }
