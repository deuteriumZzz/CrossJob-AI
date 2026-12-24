"""Рассылки."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.campaigns import (
    absorb_new_companies,
    campaign_targets,
    campaign_view,
    drop_lost_drafts,
)
from backend.api.services.companies import get_contacts
from backend.core.config_validator import ConfigValidator
from backend.outreach.campaign import CampaignJob, CampaignStore
from backend.outreach.campaign_sender import start_campaign_job
from backend.outreach.telegram_watcher import TELEGRAM_FOLDER

router = APIRouter()


class CampaignCreate(BaseModel):
    name: str = ""
    source: str = ""  # "" — все источники
    keys: list[str] = []  # выбранные в базе компании; пусто — все подходящие


@router.post("/api/campaigns")
def post_campaign(
    body: CampaignCreate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Новая рассылка: по одному адресу на компанию, кому ещё не писали."""
    store = CampaignStore(ctx.output_folder)
    targets = campaign_targets(ctx, body.source, body.keys)
    if not targets and body.keys:
        drop_lost_drafts(ctx)  # ложное «письмо удалено» — снова черновик
        if any(
            card["status"] == "draft"
            for card in get_contacts(ctx)
            if card["key"] in body.keys
        ):
            raise HTTPException(
                400,
                "Письма выбранным уже написаны и ждут отправки — "
                "откройте «Рассылку» или «Общение → Ждут вашего решения»",
            )
    if not targets:
        raise HTTPException(
            400,
            (
                "Среди выбранных нет компаний с email, которым вы ещё не "
                "писали"
                if body.keys
                else "Нет компаний с email, которым вы ещё не писали"
            ),
        )
    label = (
        f"Выбранные ({len(targets)})"
        if body.keys
        else body.source or "Все источники"
    )
    name = (
        body.name.strip()
        or f"{label} — {datetime.now().strftime('%d.%m %H:%M')}"
    )
    campaign_id = store.create(name, targets)
    if not body.source and not body.keys:
        store.update(
            campaign_id, scope="all"
        )  # сюда же пойдут новые компании Базы
    return campaign_view(ctx, store.get(campaign_id))


class CampaignRun(BaseModel):
    resume: str = (
        ""  # имя PDF из data_folder/telegram или "" — основное резюме
    )


@router.post("/api/campaigns/{campaign_id}/{action}")
def post_campaign_action(
    campaign_id: str,
    action: str,
    body: CampaignRun = CampaignRun(),
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """prepare — написать письма; send — отправить черновики; stop."""
    store = CampaignStore(ctx.output_folder)
    if store.get(campaign_id) is None:
        raise HTTPException(404, "Рассылка не найдена")
    if action == "stop":
        job = CampaignJob.RUNNING.get(campaign_id)
        if job:
            job.stop()
        store.update(campaign_id, sending=False)  # и не продолжать завтра
        return campaign_view(ctx, store.get(campaign_id))
    if CampaignJob.RUNNING.get(campaign_id):
        raise HTTPException(409, "По этой рассылке уже идёт работа")
    if action == "prepare":
        if not ctx.llm_api_key:
            raise HTTPException(
                400, "Нужен ключ ИИ (Настройки → Провайдер ИИ)"
            )
        absorb_new_companies(ctx)
        start_campaign_job(ctx.config, ctx.llm_api_key, campaign_id, "prepare")
    elif action == "followups":
        if not (
            ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}
        ).get("app_password"):
            raise HTTPException(
                400, "Подключите почту: Настройки → Контакты и письма"
            )
        start_campaign_job(
            ctx.config, ctx.llm_api_key, campaign_id, "followups"
        )
    elif action == "send":
        if not (
            ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}
        ).get("app_password"):
            raise HTTPException(
                400, "Подключите почту: Настройки → Контакты и письма"
            )
        resume = None
        if body.resume:
            candidate = (
                ctx.config["dataFolder"] / TELEGRAM_FOLDER / body.resume
            ).resolve()
            if (
                candidate.parent
                == (ctx.config["dataFolder"] / TELEGRAM_FOLDER).resolve()
                and candidate.exists()
            ):
                resume = candidate
        start_campaign_job(
            ctx.config, ctx.llm_api_key, campaign_id, "send", resume
        )
    else:
        raise HTTPException(400, "Неизвестное действие")
    return campaign_view(ctx, store.get(campaign_id))
