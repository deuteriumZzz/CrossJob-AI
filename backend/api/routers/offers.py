"""Предложения о работе."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.jobs.market_stats import salary_stats
from backend.jobs.offers import (
    add_offer,
    compare_with_market,
    load_offers,
    save_offers,
)

router = APIRouter()


class OfferAdd(BaseModel):
    company: str
    amount: int
    currency: str = "RUB"
    remote: bool = True
    notes: str = ""


@router.get("/api/offers")
def get_offers(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    market = salary_stats(ctx.applied_log.find_by_company(""))
    return compare_with_market(load_offers(ctx.output_folder), market)


@router.post("/api/offers")
def post_offer(body: OfferAdd, ctx: AppContext = Depends(get_ctx)) -> dict:
    return add_offer(ctx.output_folder, body.dict())


@router.delete("/api/offers/{offer_id}")
def delete_offer(offer_id: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    save_offers(
        ctx.output_folder,
        [o for o in load_offers(ctx.output_folder) if o["id"] != offer_id],
    )
    return {"ok": True}
