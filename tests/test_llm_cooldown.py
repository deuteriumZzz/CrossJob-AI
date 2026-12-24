"""После отказа провайдера по лимиту вызовы на время идут к запасному."""

from types import SimpleNamespace

from backend.ai import usage as llm_usage
from backend.ai.provider import _prefer_available
from backend.ai.usage import (
    UsageCallback,
    mark_provider_rate_limited,
    provider_in_cooldown,
)


def _llm(provider):
    return SimpleNamespace(
        name=provider,
        callbacks=[SimpleNamespace(provider=provider)],
    )


def setup_function(_):
    llm_usage._cooldown_until.clear()


def test_available_primary_is_kept():
    primary, fallbacks = _prefer_available(
        _llm("gemini"), [_llm("groq"), _llm("deepseek")]
    )
    assert primary.name == "gemini"
    assert [f.name for f in fallbacks] == ["groq", "deepseek"]


def test_rate_limited_primary_goes_to_the_end():
    mark_provider_rate_limited("gemini")
    assert provider_in_cooldown("gemini")
    primary, fallbacks = _prefer_available(
        _llm("gemini"), [_llm("groq"), _llm("deepseek")]
    )
    assert primary.name == "groq"
    assert [f.name for f in fallbacks] == ["deepseek", "gemini"]


def test_all_cooling_down_keeps_original_order():
    for name in ("gemini", "groq"):
        mark_provider_rate_limited(name)
    primary, fallbacks = _prefer_available(_llm("gemini"), [_llm("groq")])
    assert primary.name == "gemini" and [f.name for f in fallbacks] == ["groq"]


def test_unknown_provider_or_no_fallbacks_is_untouched():
    mark_provider_rate_limited("gemini")
    primary, fallbacks = _prefer_available(_llm("gemini"), [])
    assert primary.name == "gemini" and fallbacks == []
    bare = SimpleNamespace(name="x")
    primary, fallbacks = _prefer_available(bare, [_llm("groq")])
    assert primary is bare


def test_rate_limit_error_starts_cooldown_other_errors_do_not(tmp_path):
    callback = UsageCallback(tmp_path, "gemini", "m")
    callback.on_llm_error(RuntimeError("500 server error"), run_id=None)
    assert not provider_in_cooldown("gemini")
    callback.on_llm_error(
        RuntimeError("429 RESOURCE_EXHAUSTED quota"), run_id=None
    )
    assert provider_in_cooldown("gemini")


def test_rejected_key_starts_cooldown(tmp_path):
    """Мёртвый запасной ключ не должен вставать первым, пока основная сеть
    отдыхает: его 401 скрыл бы, что нужно просто подождать."""
    error = RuntimeError("Invalid API Key")
    error.status_code = 401
    UsageCallback(tmp_path, "groq", "m").on_llm_error(error, run_id=None)
    mark_provider_rate_limited("gemini")
    primary, _ = _prefer_available(_llm("gemini"), [_llm("groq")])
    assert primary.name == "gemini"
