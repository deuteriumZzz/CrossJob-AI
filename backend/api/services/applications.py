"""Отклики: итоги, исходы, сводка по периодам."""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any, Optional
from urllib.parse import urlsplit

from fastapi import HTTPException

from backend.api.context import (
    AppContext,
    agent_on,
    is_started,
    user_data_folder,
)
from backend.api.services.headhunter import hh_reply_session, hh_session
from backend.core import agent_journal
from backend.core.config_validator import ConfigValidator
from backend.jobs import activity
from backend.jobs.applied_log import effective_stage
from backend.outreach.campaign import CampaignJob, CampaignStore
from backend.platforms.headhunter import candidate_profile
from backend.platforms.linkedin.form_memory import FormMemory


def last_run_summaries(ctx: AppContext) -> dict:
    """Итог последнего захода каждой площадки
    (main._record_last_run_summary)."""

    try:
        return json.loads(
            (ctx.output_folder / ".last_run_summary.json").read_text(
                encoding="utf-8"
            )
        )
    except (OSError, ValueError):
        return {}


def same_vacancy(entry: dict, link: str) -> bool:
    """Ссылка человека ведёт на вакансию из журнала: тот же сайт и номер
    (хвосты ?query и региональный поддомен hh не мешают)."""
    host = lambda u: ".".join(
        (urlsplit(u if "://" in u else "https://" + u).hostname or "").split(
            "."
        )[-2:]
    )  # noqa: E731
    clean = lambda u: u.split("?")[0].split("#")[0].rstrip("/")  # noqa: E731
    own = entry.get("link") or ""
    if not own or host(own) != host(link):
        return False
    number = str(entry.get("external_id") or "")
    return clean(own) == clean(link) or bool(
        len(number) >= 5
        and re.search(
            rf"(?<![0-9a-zA-Z]){re.escape(number)}(?![0-9a-zA-Z])", clean(link)
        )
    )


def entry_or_404(ctx: AppContext, source: str, external_id: str) -> dict:
    entry = ctx.applied_log.find_by_source_and_external_id(source, external_id)
    if entry is None:
        raise HTTPException(404, "Заявка не найдена")
    return entry


# где ищет Сыщик: каналы и сайты компаний, а не ленты площадок (про них
# рассказывают карточки на Главной)
SCOUT_SOURCES = ("telegram_web", "telegram", "direct")

# ветка дерева Кейса ← какие события журнала про неё
_BRANCH_KINDS = {"bot": ("bot", "draft"), "form": ("form", "learn")}


def agent_branches(ctx: AppContext, now: Optional[dict]) -> list[dict]:
    """Дерево Кейса: что делает каждый агент. on — работает прямо сейчас,
    armed — включён и ждёт своего часа, off — выключен. Только настоящие
    признаки: живой процесс или поток, расписание, журнал; at — когда
    на ветке последний раз что-то случилось."""
    from backend.outreach import forms_agent

    hh_dir = user_data_folder() / "hh"
    hh_on = (hh_dir / "resumes.json").exists()
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    last: dict[str, Any] = {}
    for event in agent_journal.recent(ctx.output_folder, 0, 300):
        for key, kinds in _BRANCH_KINDS.items():
            if event.get("kind") in kinds:
                last[key] = event
    out = []

    daemon = is_started()
    bot_on = (
        hh_on and hh_reply_session.status(hh_dir, 10**9)["stage"] == "wait"
    )
    bot_run = agent_on("bot")
    e = last.get("bot")
    out.append(
        {
            "key": "bot",
            "label": "Отвечает в чатах",
            "state": "on" if bot_on else "armed" if bot_run else "off",
            "run": bot_run if hh_on else None,  # None — кнопки нет
            "text": (
                "hh не подключён"
                if not hh_on
                else (
                    "Не запущен"
                    if not bot_run
                    else (
                        (e["text"] if e else "Следит за чатами hh")
                        if bot_on
                        else "Подключается к чатам hh"
                    )
                )
            ),
            "at": e["at"] if e else "",
        }
    )

    stage = hh_session.status(hh_dir, 10**9)["stage"] if hh_on else "idle"
    run_now = ctx.run_now_thread is not None and ctx.run_now_thread.is_alive()
    busy = stage not in ("idle", "done", "error") or run_now
    doing = activity.now()
    rounds = any(
        (ctx.config.get(s) or {}).get("schedule_enabled")
        for s in SCOUT_SOURCES
    )
    look = next((doing[s] for s in SCOUT_SOURCES if s in doing), None)
    text = (
        "Ждёт вас: hh просит код или капчу"
        if stage in ("code", "captcha", "input")
        else (
            "Ищет вакансии на hh"
            if stage == "wait"
            else (
                "Ищет вакансии на площадках"
                if run_now
                else (
                    "Обходит каналы и сайты компаний"
                    if look
                    else (
                        "Ищет по расписанию"
                        if daemon
                        else (
                            "Ждёт следующего обхода"
                            if rounds
                            else "Поиск на паузе"
                        )
                    )
                )
            )
        )
    )
    out.append(
        {
            "key": "search",
            "label": "Ищет вакансии",
            "state": (
                "on"
                if busy or look
                else "armed" if daemon or rounds else "off"
            ),
            "text": text,
            "at": stamp if busy or look else "",
            "now": look,
        }
    )

    forms = (
        forms_agent.FormStore(ctx.config["outputFileDirectory"]).all().values()
    )
    waiting = sum(
        1
        for f in forms
        if f.get("state") in ("queued", "fill") and f.get("source") != "chat"
    )
    e = last.get("form")
    form_run = agent_on("form")
    form_text = (
        now["text"]
        if now
        else (
            f"В очереди анкет: {waiting}"
            if waiting
            else "Ждёт новых анкет" if form_run else "Не запущен"
        )
    )
    out.append(
        {
            "key": "form",
            "label": "Заполняет анкеты",
            "state": "on" if now else "armed" if form_run else "off",
            "run": form_run,
            "text": form_text,
            "at": stamp if now else e["at"] if e else "",
        }
    )

    sending = [
        c
        for c in CampaignStore(ctx.output_folder).all().values()
        if c.get("sending")
    ]
    mail = bool(
        (ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}).get(
            "app_password"
        )
    )
    mail_run = agent_on("mail")
    mail_on = bool(sending) and (mail_run or bool(CampaignJob.RUNNING))
    out.append(
        {
            "key": "mail",
            "label": "Пишет письма HR",
            "state": (
                "on" if mail and mail_on else "armed" if mail_run else "off"
            ),
            "run": mail_run if mail else None,
            "text": (
                "Почта не подключена"
                if not mail
                else (
                    f"Рассылка идёт: {len(sending)}"
                    if mail_on
                    else ("Ждёт новых компаний" if mail_run else "Не запущен")
                )
            ),
            "at": "",
        }
    )

    link = doing.get("linkedin")
    link_on = daemon and bool(
        (ctx.config.get("linkedin") or {}).get("schedule_enabled")
    )
    out.append(
        {
            "key": "linkedin",
            "label": "Анкеты LinkedIn",
            "state": "on" if link else "armed" if link_on else "off",
            "text": (
                "Работает на LinkedIn"
                if link
                else "Ждёт хода LinkedIn" if link_on else "Не запущен"
            ),
            "at": stamp if link else "",
            "now": link,
            "ask": len(
                FormMemory(ctx.output_folder).open_questions(
                    candidate_profile.load_learned(hh_dir)
                )
            ),
        }
    )
    return out


# ── Отклики: сводка по площадкам и недельный архив для нового UI ───────

HUB_SOURCE_LABELS = {
    "headhunter": "hh.ru",
    "habr_career": "Хабр Карьера",
    "linkedin": "LinkedIn",
    "avito": "Авито",
    "geekjob": "GeekJob",
    "getmatch": "GetMatch",
    "telegram": "Telegram",
    "direct": "Компании напрямую",
    "email_campaign": "Рассылка",
}
APPLIED_STATUSES = {"applied", "dry_run", "submission_uncertain"}


def hub_entry_outcome(entry: dict) -> tuple[str, str]:
    """Сводит статус/этап записи журнала к штампу для ленты и газеты:
    sent (отклик), replied (ответ), invitation (приглашение),
    test (тест), offer (оффер), rejected (отказ), skipped (отсеяно)."""
    status = entry.get("status") or ""
    if status.startswith("skipped_"):
        return "skipped", "ОТСЕЯНО"
    stage = effective_stage(entry)
    if stage == "rejected":
        return "rejected", "ОТКАЗ"
    if stage == "offer":
        return "offer", "ОФФЕР"
    if stage in ("interview",):
        return "invitation", "ПРИГЛАШЕНИЕ"
    if stage == "test_task":
        return "test", "ТЕСТ"
    if stage == "replied":
        return "replied", "ОТВЕТ"
    state = (entry.get("last_known_state") or "").casefold()
    if state and "отказ" in state:
        return "rejected", "ОТКАЗ"
    if state and (
        "приглаш" in state or "интервью" in state or "собесед" in state
    ):
        return "invitation", "ПРИГЛАШЕНИЕ"
    if state and not any(
        state.startswith(x)
        for x in (
            "не просмотрен",
            "просмотрен",
            "отклик",
            "не найден",
            "вакансия в архиве",
            "вакансия недоступна",
        )
    ):
        return "replied", "ОТВЕТ"
    if status == "dry_run":
        return "sent", "ПРОБНЫЙ"
    if status == "submission_uncertain":
        return "sent", "ОТПРАВЛЕН"
    return "sent", "ОТКЛИК"


def hub_public_entry(entry: dict) -> dict:
    outcome, outcome_label = hub_entry_outcome(entry)
    return {
        "source": entry.get("source", ""),
        "source_label": HUB_SOURCE_LABELS.get(
            entry.get("source", ""), entry.get("source", "")
        ),
        "external_id": entry.get("external_id", ""),
        "company": entry.get("company", ""),
        "title": entry.get("title", ""),
        "link": entry.get("link", ""),
        "salary": entry.get("salary", ""),
        "status": entry.get("status", ""),
        "stage": effective_stage(entry),
        "stage_at": entry.get("stage_at"),
        "last_known_state": entry.get("last_known_state"),
        "applied_at": entry.get("applied_at", ""),
        "score": entry.get("score"),
        "gaps": entry.get("gaps") or [],
        "feedback": entry.get("feedback"),
        "apply_anyway": bool(entry.get("apply_anyway")),
        "outcome": outcome,
        "outcome_label": outcome_label,
        "cover_letter": entry.get("cover_letter", ""),
        "resume_id": entry.get("resume_id", ""),
        "interview_prep": entry.get("interview_prep") or "",
    }


_HUB_PERIODS = {"week": 7, "month": 30, "all": None}


def hub_totals(entries: list[dict], today: Any) -> dict:
    """H5: одна шкала времени на экране «Отклики». Счётчики статусов за
    неделю, месяц и всё время — по всем площадкам («all») и по каждой;
    сводка, чипы и площадки берут одно и то же число за выбранный период."""

    blank = lambda: {
        "sent": 0,
        "waiting": 0,
        "replied": 0,
        "invited": 0,
        "rejected": 0,
        "skipped": 0,
    }  # noqa: E731
    out: dict[str, dict[str, dict[str, int]]] = {
        p: {"all": blank()} for p in _HUB_PERIODS
    }
    starts = {
        p: (today - timedelta(days=n - 1) if n else None)
        for p, n in _HUB_PERIODS.items()
    }
    for entry in entries:
        status = entry.get("status") or ""
        sent = status in APPLIED_STATUSES
        if not sent and not status.startswith("skipped_"):
            continue
        try:
            day = datetime.fromisoformat(entry.get("applied_at") or "").date()
        except (TypeError, ValueError):
            day = None
        if sent:
            outcome = hub_entry_outcome(entry)[0]
            key = {
                "replied": "replied",
                "test": "replied",
                "invitation": "invited",
                "offer": "invited",
                "rejected": "rejected",
            }.get(outcome, "waiting")
        source = entry.get("source") or "other"
        for period, start in starts.items():
            if start and (day is None or day < start):
                continue
            for bucket in (
                out[period]["all"],
                out[period].setdefault(source, blank()),
            ):
                if sent:
                    bucket["sent"] += 1
                    bucket[key] += 1
                else:
                    bucket["skipped"] += 1
    return out


def parse_journal_at(raw) -> Optional[datetime]:
    try:
        moment = datetime.fromisoformat(str(raw or ""))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.astimezone()
