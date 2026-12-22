"""Цепочка нейросетей hh: определение сети по ключу и переход на
следующую при сбое/лимите, вместо «ИИ не ответил» на первой же вакансии."""

import tomllib

import pytest

from src.hh_engine import ai_config, worker


def _state(tmp_path, chain, keys):
    ai_config._cooldown.clear()
    (tmp_path / "ai.json").write_text(
        __import__("json").dumps({"chain": chain, "keys": keys}),
        encoding="utf-8",
    )


def _config(tmp_path):
    path = tmp_path / "config.toml"
    return tomllib.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def test_legacy_single_key_becomes_chain_of_one(tmp_path):
    (tmp_path / "config.toml").write_text(
        f'[openai.default]\nbase_url = "{ai_config.BASE_URL}"\n'
        'api_key = "k-legacy"\nmodel = "old-model"\n',
        encoding="utf-8",
    )
    status = ai_config.status(tmp_path)
    assert status["configured"] is True
    assert status["provider"] == "gemini"
    assert status["chain"] == ["gemini"]
    assert [p["key"] for p in status["providers"]] == list(ai_config.PROVIDER_ORDER)
    gemini = next(p for p in status["providers"] if p["key"] == "gemini")
    assert gemini["has_key"] and gemini["enabled"] and gemini["primary"]
    assert ai_config.load(tmp_path)["api_key"] == "k-legacy"


def test_connect_detects_provider_by_key_and_appends_to_chain(tmp_path, monkeypatch):
    probed = []
    monkeypatch.setattr(
        ai_config, "_check_key", lambda name, key, proxy="": probed.append((name, key))
    )
    assert ai_config.connect(tmp_path, "sk-ant-secret") == "claude"
    assert ai_config.connect(tmp_path, "gsk_secret") == "groq"
    assert ai_config.connect(tmp_path, "AQ.Ab8-secret") == "gemini"
    assert ai_config.connect(tmp_path, "sk-proj-secret") == "openai"
    # sk- без уточнения: пробуем OpenAI, он не принял — определяем DeepSeek
    def check(name, key, proxy=""):
        if name == "openai":
            raise ai_config._ProviderError("ChatGPT ответил 401")
        return None

    monkeypatch.setattr(ai_config, "_check_key", check)
    assert ai_config.connect(tmp_path, "sk-plain-secret") == "deepseek"
    status = ai_config.status(tmp_path)
    assert status["chain"] == ["claude", "groq", "gemini", "openai", "deepseek"]
    assert status["provider"] == "claude"
    # [openai.default] в config.toml — основная сеть цепочки
    default = _config(tmp_path)["openai"]["default"]
    assert default["base_url"] == ai_config.PROVIDERS["claude"][0]
    assert default["api_key"] == "sk-ant-secret"
    assert default["model"] == ai_config.PROVIDERS["claude"][1]


def test_connect_reports_each_failed_provider(tmp_path, monkeypatch):
    def check(name, key, proxy=""):
        raise ai_config._ProviderError(f"{name} ответил 401")

    monkeypatch.setattr(ai_config, "_check_key", check)
    with pytest.raises(ValueError, match="401"):
        ai_config.connect(tmp_path, "AQ.bad")
    assert ai_config.status(tmp_path)["configured"] is False


def test_chain_falls_back_to_next_provider(tmp_path, monkeypatch):
    _state(tmp_path, ["gemini", "groq"], {"gemini": "g1", "groq": "g2"})
    calls = []

    def post(name, key, messages, temperature, max_tokens, proxy):
        calls.append(name)
        if name == "gemini":
            raise ai_config._ProviderError("Gemini ответил 429")
        return "ответ groq"

    monkeypatch.setattr(ai_config, "_post_provider", post)
    monkeypatch.setattr(ai_config, "_sleep", lambda s: None)
    assert ai_config.complete(tmp_path, [{"role": "user", "content": "?"}]) == "ответ groq"
    assert calls == ["gemini", "groq"]


def test_chain_waits_and_retries_when_nobody_answers(tmp_path, monkeypatch):
    _state(tmp_path, ["gemini", "groq"], {"gemini": "g1", "groq": "g2"})
    calls, pauses = [], []

    def post(name, key, messages, temperature, max_tokens, proxy):
        calls.append(name)
        if len(calls) <= 2:  # первый круг: обе сети молчат
            raise ai_config._ProviderError(f"{name} не отвечает")
        return "наконец ответ"

    monkeypatch.setattr(ai_config, "_post_provider", post)
    monkeypatch.setattr(ai_config, "_sleep", lambda s: pauses.append(s))
    assert ai_config.complete(tmp_path, [{"role": "user", "content": "?"}]) == "наконец ответ"
    assert calls[:3] == ["gemini", "groq", "gemini"]
    assert pauses == [ai_config.RETRY_PAUSES[0]]


def test_permanent_error_is_not_retried_forever(tmp_path, monkeypatch):
    _state(tmp_path, ["gemini", "groq"], {"gemini": "g1", "groq": "g2"})
    pauses = []

    def post(name, key, messages, temperature, max_tokens, proxy):
        raise ai_config._ProviderError(f"{name} ответил 401", permanent=True)

    monkeypatch.setattr(ai_config, "_post_provider", post)
    monkeypatch.setattr(ai_config, "_sleep", lambda s: pauses.append(s))
    with pytest.raises(ValueError, match="401"):
        ai_config.complete(tmp_path, [{"role": "user", "content": "?"}])
    assert pauses == []


def test_ask_goes_through_complete(tmp_path, monkeypatch):
    _state(tmp_path, ["groq"], {"groq": "g"})
    seen = {}

    def post(name, key, messages, temperature, max_tokens, proxy):
        seen.update(name=name, messages=messages)
        return "  ответ  "

    monkeypatch.setattr(ai_config, "_post_provider", post)
    assert ai_config.ask(tmp_path, "система", "вопрос") == "ответ"
    assert seen["name"] == "groq"
    assert [m["role"] for m in seen["messages"]] == ["system", "user"]


def test_toggle_and_primary_reorder_chain(tmp_path, monkeypatch):
    monkeypatch.setattr(ai_config, "_check_key", lambda *a, **k: None)
    ai_config.connect(tmp_path, "AQ.gem")
    ai_config.connect(tmp_path, "gsk_groq")
    ai_config.set_enabled(tmp_path, "groq", False)
    status = ai_config.status(tmp_path)
    assert status["chain"] == ["gemini"]
    groq = next(p for p in status["providers"] if p["key"] == "groq")
    assert groq["has_key"] and not groq["enabled"]
    # ключ сохранён — включаем обратно без повторного ввода
    ai_config.set_enabled(tmp_path, "groq", True)
    ai_config.make_primary(tmp_path, "groq")
    assert ai_config.status(tmp_path)["chain"] == ["groq", "gemini"]
    assert _config(tmp_path)["openai"]["default"]["base_url"] == (
        ai_config.PROVIDERS["groq"][0]
    )
    ai_config.set_enabled(tmp_path, "gemini", False)
    with pytest.raises(ValueError, match="Хотя бы одна"):
        ai_config.set_enabled(tmp_path, "groq", False)
    with pytest.raises(ValueError, match="ключ"):
        ai_config.set_enabled(tmp_path, "claude", True)


def test_complete_says_about_failures_and_recovery(tmp_path, monkeypatch):
    _state(tmp_path, ["gemini", "groq"], {"gemini": "g1", "groq": "g2"})
    calls, notes = [], []

    def post(name, key, messages, temperature, max_tokens, proxy):
        calls.append(name)
        if len(calls) <= 2:
            raise ai_config._ProviderError(f"{name}: лимит запросов (429)")
        return "ответ"

    monkeypatch.setattr(ai_config, "_post_provider", post)
    monkeypatch.setattr(ai_config, "_sleep", lambda s: None)
    monkeypatch.setattr(ai_config, "_notify", None)
    ai_config.set_notify(notes.append)
    assert ai_config.complete(tmp_path, [{"role": "user", "content": "?"}]) == "ответ"
    assert any("жду 3 с" in n for n in notes)
    assert any("ответила" in n for n in notes)
    gemini = next(
        p for p in ai_config.status(tmp_path)["providers"] if p["key"] == "gemini"
    )
    assert gemini["last_error"] == ""


def test_provider_errors_are_remembered_for_ui(tmp_path, monkeypatch):
    _state(tmp_path, ["gemini"], {"gemini": "g1"})
    monkeypatch.setattr(ai_config, "RETRY_PAUSES", ())

    def post(name, key, messages, temperature, max_tokens, proxy):
        raise ai_config._ProviderError("Gemini: лимит запросов (429)")

    monkeypatch.setattr(ai_config, "_post_provider", post)
    with pytest.raises(ValueError, match="429"):
        ai_config.complete(tmp_path, [{"role": "user", "content": "?"}])
    gemini = next(
        p for p in ai_config.status(tmp_path)["providers"] if p["key"] == "gemini"
    )
    assert gemini["last_error"] == "Gemini: лимит запросов (429)"


def test_worker_ai_calls_are_patched_to_chain(tmp_path, monkeypatch):
    from hh_applicant_tool.ai.openai import OpenAIClient

    assert OpenAIClient._post_chat is worker._post_chat_via_chain
    seen = {}
    monkeypatch.setattr(worker, "_AI_DIR", None, raising=False)

    def fake_complete(config_dir, messages, *, temperature=0.0, max_completion_tokens=1000):
        seen.update(
            dir=config_dir,
            messages=messages,
            temperature=temperature,
            max_tokens=max_completion_tokens,
        )
        return "из цепочки"

    monkeypatch.setattr(worker.ai_config, "complete", fake_complete)
    worker._bind_ai(tmp_path)
    client = OpenAIClient("http://ignored")
    out = client._post_chat(
        [{"role": "user", "content": "привет"}],
        temperature=0.3,
        max_completion_tokens=500,
    )
    assert out == "из цепочки"
    assert seen["dir"] == tmp_path
    assert seen["temperature"] == 0.3
    assert seen["max_tokens"] == 500
