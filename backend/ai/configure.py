"""Применяет выбор ИИ-провайдера из настроек пользователя."""

from pathlib import Path

from backend.ai.provider import (
    set_fallback_enabled as set_llm_fallback_enabled,
)
from backend.ai.provider import set_fallback_mode as set_llm_fallback_mode
from backend.ai.provider import set_fallback_order as set_llm_fallback_order
from backend.ai.provider import (
    set_provider_override as set_llm_provider_override,
)
from backend.core.config_validator import ConfigValidator


def apply_llm_provider_override(parameters: dict) -> None:
    """Читает опциональный блок llm: в work_preferences.yaml
    (дашборд — иконки провайдера в настройках) и прокидывает его в
    provider.set_provider_override(), чтобы все места, что зовут
    get_chat_llm(), забрали новый провайдер без перезапуска процесса.
    llm: отсутствует или пуст — override сбрасывается (провайдер по
    умолчанию — config.LLM_MODEL_TYPE), а не остаётся зависшим от
    предыдущего вызова. llm.mode — free/paid/auto, см.
    provider.set_fallback_mode(). llm.fallback_enabled — False
    запрещает переключение на других настроенных провайдеров при
    ошибке/лимите (строго один выбранный провайдер), см.
    provider.set_fallback_enabled()."""
    llm_config = parameters.get("llm") or {}
    set_llm_provider_override(
        llm_config.get("provider"),
        llm_config.get("model"),
        llm_config.get("base_url"),
    )
    set_llm_fallback_mode(llm_config.get("mode"))
    set_llm_fallback_enabled(llm_config.get("fallback_enabled"))
    set_llm_fallback_order(llm_config.get("fallback_order"))
    from backend.ai import provider_chain
    from backend.ai.provider import set_shared_chain

    folder = parameters.get("dataFolder")
    secrets = parameters.get("secretsFile")
    if folder and secrets and Path(secrets).exists():
        provider_chain.adopt(
            Path(folder) / "hh",
            ConfigValidator.load_yaml(Path(secrets)).get("llm_api_keys") or {},
            llm_config.get("fallback_enabled", True),
        )
    set_shared_chain(
        provider_chain._load_state(Path(folder) / "hh") if folder else {}
    )
