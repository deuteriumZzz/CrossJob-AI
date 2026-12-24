"""Настройки ИИ."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend.ai import custom_router, provider_chain
from backend.ai.provider import PROVIDER_MODELS, get_active_provider
from backend.api.context import AppContext, get_ctx
from backend.api.services.ai import (
    KNOWN_LLM_PROVIDERS,
    llm_snapshot,
    refresh_shared_ai,
)
from backend.core.config import LLM_MODEL_TYPE
from backend.core.config_editor import set_source_field, set_top_level_field
from backend.core.config_validator import ConfigValidator

router = APIRouter()


@router.get("/api/settings/llm")
def get_llm_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return llm_snapshot(ctx)


def _hh_folder(ctx: AppContext) -> Path:
    return Path(ctx.config["dataFolder"]) / "hh"


class LLMProviderUpdate(BaseModel):
    provider: Optional[str] = None
    fallback_enabled: Optional[bool] = None


@router.post("/api/settings/llm")
def post_llm_settings(
    body: LLMProviderUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Кто отвечает первым и пробовать ли остальных. Модель не выбирают:
    у каждой сети она одна (provider_chain.PROVIDERS)."""
    folder = _hh_folder(ctx)
    state = provider_chain._load_state(folder)
    if body.provider is not None:
        if (
            body.provider not in KNOWN_LLM_PROVIDERS
            and not provider_chain.known(body.provider)
        ):
            raise HTTPException(400, f"Unknown provider: {body.provider}")
        if body.provider in KNOWN_LLM_PROVIDERS:
            set_source_field(ctx.config_file, "llm", "provider", body.provider)
            set_source_field(
                ctx.config_file,
                "llm",
                "model",
                PROVIDER_MODELS[body.provider][0]["id"],
            )
    if body.fallback_enabled is not None:
        set_source_field(
            ctx.config_file, "llm", "fallback_enabled", body.fallback_enabled
        )
    ctx.reload_config()
    primary = body.provider or (state["chain"] or [""])[0]
    if state["keys"].get(primary):
        _arrange(ctx, primary)
    return llm_snapshot(ctx)


def _arrange(ctx: AppContext, primary: str) -> None:
    provider_chain.arrange(
        _hh_folder(ctx),
        primary,
        (ctx.config.get("llm") or {}).get("fallback_enabled", True),
    )
    refresh_shared_ai()


class RouterAddress(BaseModel):
    base_url: str = Field(..., min_length=3, max_length=300)
    # Пусто — ключ уже подключённого роутера с этим же адресом.
    api_key: str = Field("", max_length=500)
    # Нужна ли картинка с сайта сервиса: у сервисов из списка она своя.
    icon: bool = True


class RouterConnect(RouterAddress):
    model: str = Field(..., min_length=1, max_length=200)
    name: str = Field("", max_length=40)


def _router_key(ctx: AppContext, body: RouterAddress) -> str:
    """Сохранённый ключ уходит только на адрес, для которого его дали."""
    if key := body.api_key.strip():
        return key
    host = custom_router.router_id(custom_router.clean_url(body.base_url))
    state = provider_chain._load_state(_hh_folder(ctx))
    return state["keys"].get(host, "")


@router.post("/api/settings/llm-router/models")
def post_router_models(
    body: RouterAddress, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Модели, которые роутер отдаёт по этому ключу."""
    try:
        return custom_router.fetch_models(
            body.base_url, _router_key(ctx, body), body.icon
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/api/settings/llm-router")
def post_router(
    body: RouterConnect, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Проверить модель роутера настоящим запросом и сделать основной."""
    try:
        key = _router_key(ctx, body)
        name, entry = custom_router.connect(
            body.base_url, key, body.model, body.name
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    # Локальному роутеру ключ не нужен, а цепочка держится на ключах.
    provider_chain.save_router(
        _hh_folder(ctx),
        name,
        entry,
        key or "local",
        custom_router.service_icon(entry["base_url"]) if body.icon else "",
    )
    _arrange(ctx, name)
    return llm_snapshot(ctx)


@router.delete("/api/settings/llm-router/{name}")
def delete_router(name: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    shared = name == LLM_MODEL_TYPE and ConfigValidator.load_yaml(
        ctx.secrets_file
    ).get("llm_api_key")
    if shared:  # общий ключ старых версий: карточка показана из-за него
        set_top_level_field(ctx.secrets_file, "llm_api_key", "")
    try:
        provider_chain.remove(_hh_folder(ctx), name)
    except ValueError as exc:
        if not shared:
            raise HTTPException(404, str(exc)) from exc
    if name in KNOWN_LLM_PROVIDERS:  # иначе старый ключ подхватится снова
        set_source_field(
            ctx.secrets_file, "llm_api_keys", name, "", quote=True
        )
    refresh_shared_ai()
    return llm_snapshot(ctx)


class LLMKeyValidate(BaseModel):
    provider: str
    api_key: str = Field(..., min_length=1, max_length=500)


@router.post("/api/settings/llm-key/validate")
def validate_llm_key(
    body: LLMKeyValidate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Проверить ключ реальным запросом к провайдеру и сохранить его."""
    provider = body.provider
    if provider not in KNOWN_LLM_PROVIDERS:
        raise HTTPException(400, f"Unknown provider: {provider}")
    key = body.api_key.strip()
    if not key:
        raise HTTPException(400, "Вставьте API-ключ")
    detected = provider
    if provider in provider_chain.PROVIDERS:
        try:
            detected = provider_chain.connect(_hh_folder(ctx), key, provider)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        # Запасные выключены — новый ключ не должен попасть в них сам.
        chain = provider_chain._load_state(_hh_folder(ctx))["chain"]
        _arrange(ctx, chain[0])
    set_source_field(
        ctx.secrets_file, "llm_api_keys", provider, key, quote=True
    )
    ctx.reload_config()
    if get_active_provider() == provider:
        ctx.llm_api_key = key
    return {
        "ok": True,
        "provider": provider,
        "detected": detected,
        "llm": llm_snapshot(ctx),
    }
