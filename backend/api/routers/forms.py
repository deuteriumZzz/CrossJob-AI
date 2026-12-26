"""Анкеты на сайтах компаний."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.services.forms import (
    FORMS_RUN,
    forms_running,
    send_form,
    start_forms,
)
from backend.browser import forms_browser
from backend.browser.form_fields import worth_learning
from backend.contacts.contact_book import ContactBook
from backend.core import agent_journal
from backend.core.config_editor import set_source_field
from backend.jobs import activity, pay
from backend.jobs.applied_log import Status
from backend.platforms.common import auth as platform_auth
from backend.platforms.headhunter import candidate_profile

router = APIRouter()


class FormSettings(BaseModel):
    form_mode: Optional[Literal["me", "sure", "agent"]] = None
    form_conf: Optional[Literal[80, 90, 95]] = None
    form_unknown: Optional[bool] = None


@router.post("/api/forms/settings")
def post_forms_settings(
    body: FormSettings, ctx: AppContext = Depends(get_ctx)
) -> dict:
    for key, value in body.model_dump(exclude_none=True).items():
        set_source_field(ctx.config_file, "direct", key, value)
    ctx.reload_config()
    return get_forms(ctx)


@router.get("/api/forms/setup")
def get_forms_setup(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Настройки Кейса: режим отправки и что он выучил."""
    from backend.outreach import forms_agent
    from backend.platforms.linkedin.form_memory import FormMemory

    learned = candidate_profile.load_learned(user_data_folder() / "hh")
    memory = FormMemory(ctx.config["outputFileDirectory"])
    return {
        "questions": memory.open_questions(learned),
        "settings": forms_agent.settings(ctx.config),
        "abroad": {
            "salary": (
                salary := candidate_profile.salary_abroad(user_data_folder())
            ),
            "rows": pay.examples(salary, ctx.output_folder),
        },
        "learned": [
            {"question": q, "answer": a}
            for q, a in reversed(list(learned.items()))
        ],
    }


# чем кончались анкеты, пока агент не вёл их журнал
OUTCOMES: tuple[Status, ...] = ("applied", "skipped_easy_apply_failed")


@router.get("/api/linkedin/agent")
def get_linkedin_agent(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Агент LinkedIn: что делает сейчас и чему научился на анкетах."""
    from backend.platforms.linkedin.form_memory import FormMemory, last_forms

    output = ctx.config["outputFileDirectory"]
    memory = FormMemory(output)
    learned = candidate_profile.load_learned(user_data_folder() / "hh")
    forms = last_forms(output)
    known = {f["link"] for f in forms}
    # отклики до появления журнала анкет: ответов нет, но итог известен
    forms += [
        {
            "link": e["link"],
            "company": e["company"],
            "title": e["title"],
            "state": (
                "sent"
                if e["status"] == "applied"
                else str(e.get("failure_reason") or "stuck")
            ),
            "at": e["applied_at"],
            "answers": {},
            "missing": [],
        }
        for status in OUTCOMES
        for e in ctx.applied_log.entries_by_source_and_status(
            "linkedin", status
        )
        if e["link"] not in known
    ]
    forms.sort(key=lambda f: datetime.fromisoformat(f["at"]), reverse=True)
    return {
        "now": activity.now().get("linkedin"),
        "learned": sum(1 for rec in memory.all().values() if rec.get("ok")),
        "questions": memory.open_questions(learned),
        "forms": forms[:12],
        "recent": memory.recent(),
        "sent": len(
            ctx.applied_log.entries_by_source_and_status("linkedin", "applied")
        ),
    }


class LearnedAnswer(BaseModel):
    question: str = Field(min_length=1, max_length=400)
    answer: str = Field(max_length=500)


@router.post("/api/forms/learned")
def post_forms_learned(
    body: LearnedAnswer, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Правка выученного ответа; пустой ответ — забыть."""
    if body.answer.strip() and not worth_learning(
        body.question, "", body.answer
    ):
        raise HTTPException(
            400, "Номера документов и согласия агент не запоминает"
        )
    candidate_profile.learn(
        user_data_folder() / "hh", body.question, body.answer
    )
    return get_forms_setup(ctx)


class FormLink(BaseModel):
    link: str = Field(pattern=r"^https://")
    state: Literal["gone", "fail", ""] = ""


@router.get("/api/forms")
def get_forms(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Доска «Анкеты»: очередь из Базы и состояние каждой анкеты."""
    from backend.outreach import forms_agent

    output = ctx.config["outputFileDirectory"]
    store = forms_agent.FormStore(output)
    states = store.all()
    queued = forms_agent.queue(ContactBook(output).all(), store)
    items = [{"link": k, **v} for k, v in states.items()]
    items += [
        {**q, "state": "queued", "note": "В очереди"}
        for q in queued
        if q["link"] not in states
    ]
    return {
        "settings": forms_agent.settings(ctx.config),
        "items": items,
        "running": forms_running(),
        "watching": forms_browser.watching(),
        "last": FORMS_RUN["last"],
    }


class FormRun(BaseModel):
    """Одна анкета из чата: «Заполнить с агентом» на карточке Переписки."""

    link: str = Field(default="", pattern=r"^(https://.*)?$")
    company: str = ""
    title: str = ""
    chat_id: str = ""
    platform: str = ""


@router.post("/api/forms/run")
def post_forms_run(
    body: Optional[FormRun] = None, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Запускает агента анкет в фоне; второй запуск, пока идёт первый, — нет.
    Без link — формы на сайтах компаний: чаты ведёт агент чатов.
    С link — только эта анкета (форма из чата встаёт в очередь, если её там нет).
    """
    from backend.outreach import forms_agent

    if forms_running():
        raise HTTPException(409, "Агент уже заполняет анкеты")
    if forms_browser.busy():
        raise HTTPException(409, forms_browser.BUSY)
    only = body.link if body else ""
    if body and only:
        if not (
            forms_agent.is_chat_form(only)
            or any(h in only for h in forms_agent.FILLABLE)
        ):
            raise HTTPException(
                400,
                "Агент заполняет Google и Яндекс Формы и анкеты сайтов вакансий",
            )
        store = forms_agent.FormStore(ctx.config["outputFileDirectory"])
        where = "Telegram" if body.platform == "telegram" else "hh"
        store.add_chat(
            only,
            body.company,
            body.title,
            body.chat_id,
            note=f"Пришла в чат {where}",
        )
        if (store.all().get(only) or {}).get("state") not in (
            "queued",
            "fill",
        ):
            store.set(only, state="queued", note="Заполнить ещё раз")

    start_forms(ctx, only=only)
    return get_forms(ctx)


@router.post("/api/forms/open")
def post_forms_open(
    body: FormLink, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Окно с предзаполненной анкетой — дозаполнить и отправить самому."""
    from backend.outreach.site_forms import open_direct_form

    try:
        return {
            "filled": open_direct_form(
                ctx.config,
                body.link,
                on_sent=lambda: platform_auth.return_to_app(),
            )
        }
    except forms_browser.Busy as e:
        raise HTTPException(409, str(e)) from None


@router.post("/api/forms/send")
def post_forms_send(
    body: FormLink, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Отправить» в карточке чата — единственная отправка в режиме «только
    после меня». Уходят ровно те ответы, что в карточке."""
    from backend.outreach import forms_agent

    if forms_running() or forms_browser.busy():
        raise HTTPException(409, forms_browser.BUSY)
    store = forms_agent.FormStore(ctx.config["outputFileDirectory"])
    rec = store.all().get(body.link)
    if rec is None:
        raise HTTPException(404, "Анкета не найдена")
    if rec.get("state") != "check" or not rec.get("fields"):
        raise HTTPException(409, "Сначала ответьте на все вопросы анкеты")
    send_form(ctx, body.link)
    return get_forms(ctx)


@router.post("/api/forms/mark")
def post_forms_mark(
    body: FormLink, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Человек отвечает «ушла / не ушла» на анкету, отправленную им самим."""
    from backend.outreach import forms_agent

    note = {"gone": "Вы проверили и отправили", "fail": "Не ушла"}.get(
        body.state, ""
    )
    forms_agent.FormStore(ctx.config["outputFileDirectory"]).set(
        body.link, state=body.state or "need", by="you", note=note
    )
    return get_forms(ctx)


class FormAnswer(BaseModel):
    link: str = Field(max_length=2000)
    label: str = Field(max_length=400)
    value: str = Field(max_length=4000)


@router.post("/api/forms/answer")
def post_forms_answer(
    body: FormAnswer, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Правка ответа анкеты прямо в чате: «Отправить» отправит уже с ним."""
    from backend.outreach import forms_agent

    store = forms_agent.FormStore(ctx.config["outputFileDirectory"])
    value = body.value.strip()
    try:
        rec = forms_agent.set_answer(store, body.link, body.label, value)
    except KeyError:
        raise HTTPException(404, "Анкета не найдена") from None
    # Кейс учится: ответ человека запоминается — в следующей анкете агент возьмёт его сам
    if value and candidate_profile.learn(
        user_data_folder() / "hh", body.label, value
    ):
        agent_journal.note(
            ctx.config["outputFileDirectory"],
            "learn",
            f"Запомнил ответ · {body.label}",
            why=f"«{value}» — в следующих анкетах отвечу так же",
            link=body.link,
        )
    return {
        "link": body.link,
        **rec,
        "remembered": worth_learning(body.label, "", value),
        "learned": len(
            candidate_profile.load_learned(user_data_folder() / "hh")
        ),
    }
