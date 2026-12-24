"""Подключённые ИИ-провайдеры и их ключи."""

from __future__ import annotations

from backend.ai import provider_chain
from backend.api.context import AppContext, refresh_llm_key, user_data_folder
from backend.core.config import LLM_MODEL_TYPE
from backend.core.config_validator import ConfigValidator

KNOWN_LLM_PROVIDERS = {
    "claude",
    "openai",
    "groq",
    "gemini",
    "deepseek",
    "nvidia",
}


def mask_api_key(key: str) -> str:
    if len(key) <= 8:
        return "•" * len(key)
    return f"{key[:4]}…{key[-4:]}"


def llm_snapshot(ctx: AppContext) -> dict:
    """Нейросети для настроек: что подключено и кто отвечает первым — по
    цепочке, которой приложение пользуется на деле."""
    llm_config = ctx.config.get("llm") or {}
    folder = user_data_folder() / "hh"
    status = provider_chain.status(folder)
    keys = provider_chain._load_state(folder)["keys"]
    provider = status["provider"] or llm_config.get("provider")
    previews = {name: mask_api_key(key) for name, key in keys.items()}
    # Старый общий ключ (llm_api_key) работает, только пока цепочка пуста.
    legacy_key = ConfigValidator.load_yaml(ctx.secrets_file).get("llm_api_key")
    if legacy_key and not keys:
        previews[LLM_MODEL_TYPE] = mask_api_key(legacy_key)
    return {
        "provider": provider or LLM_MODEL_TYPE,
        "networks": [
            {
                "id": p["key"],
                "name": p["label"],
                "model": p["model"],
                "model_name": p["model_name"],
                "custom": p["custom"],
                "base_url": p["base_url"],
                "icon": p["icon"],
                "error": p["last_error"],
            }
            for p in status["providers"]
        ],
        "api_key_previews": previews,
        "fallback_enabled": llm_config.get("fallback_enabled", True),
    }


def refresh_shared_ai() -> None:
    from backend.ai.provider import set_shared_chain

    set_shared_chain(provider_chain._load_state(user_data_folder() / "hh"))
    refresh_llm_key()
