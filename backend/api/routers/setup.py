"""Первый запуск."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from backend.api.context import get_ctx, reset_ctx, user_data_folder
from backend.core.constants import SECRETS_YAML
from backend.core.data_folder import bootstrap_data_folder

router = APIRouter()


@router.get("/api/setup/status")
def get_setup_status() -> dict:
    """Не зависит от get_ctx()/AppContext — им ещё нечего строить,
    пока data_folder не настроен. Фронтенд дергает это первым делом,
    до любого другого /api/*, чтобы показать визард вместо падающего
    дашборда."""
    needs_setup = not (
        user_data_folder().exists()
        and (user_data_folder() / SECRETS_YAML).exists()
    )
    return {"needs_setup": needs_setup}


class SetupInitRequest(BaseModel):
    api_key: Optional[str] = None


@router.post("/api/setup/init")
def post_setup_init(body: SetupInitRequest) -> dict:
    """Веб-эквивалент main.run_setup_wizard() — копирует data_folder
    из шаблона и опционально пишет llm_api_key, затем сбрасывает
    закэшированный AppContext, чтобы следующий запрос строил его
    заново. Площадки/резюме/провайдер LLM — по-прежнему вручную (см.
    docs/GUIDE.md), как и в CLI-визарде."""
    result = bootstrap_data_folder(user_data_folder(), body.api_key or None)
    reset_ctx()
    try:
        get_ctx()
        result["ready"] = True
        result["error"] = None
    except HTTPException as e:
        result["ready"] = False
        result["error"] = e.detail
    return result
