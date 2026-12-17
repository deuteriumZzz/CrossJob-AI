"""Секция [openai] в config.toml — из неё hh-applicant-tool берёт ИИ."""

from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Any

import requests
import tomli_w

BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai"
MODEL = "gemini-3.1-flash-lite"


def _read(config_dir: Path) -> dict[str, Any]:
    path = config_dir / "config.toml"
    if not path.exists():
        return {}
    return tomllib.loads(path.read_text(encoding="utf-8"))


def _write(config_dir: Path, config: dict[str, Any]) -> None:
    config_dir.mkdir(parents=True, exist_ok=True)
    path = config_dir / "config.toml"
    path.touch(mode=0o600)  # внутри ключ
    path.write_text(tomli_w.dumps(config), encoding="utf-8")


def load(config_dir: Path) -> dict[str, str]:
    return _read(config_dir).get("openai", {}).get("default", {})


def save(config_dir: Path, api_key: str, model: str) -> None:
    """Проверяет ключ настоящим запросом и только потом сохраняет."""
    api_key = api_key or load(config_dir).get("api_key", "")
    if not api_key:
        raise ValueError("Введите ключ Gemini")
    model = model or MODEL
    try:
        answer = requests.post(
            f"{BASE_URL}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "messages": [{"role": "user", "content": "Ответь: да"}],
            },
            timeout=30,
        )
    except requests.RequestException as ex:
        raise ValueError(f"Модель {model} не отвечает") from ex
    if answer.status_code != 200:
        raise ValueError(f"Gemini ответил {answer.status_code} для {model}")
    config = _read(config_dir)
    config.setdefault("openai", {})["default"] = {
        "base_url": BASE_URL,
        "api_key": api_key,
        "model": model,
        "timeout": 30,
    }
    _write(config_dir, config)


def set_rules(config_dir: Path, base: str, params: dict[str, Any]) -> bool:
    """Свои правила отбора дописываются к системному промпту модуля.

    False — ключ не задан, ИИ выключен.
    """
    if not load(config_dir):
        return False
    strict = (
        "Отклоняй всё, что не подходит по резюме."
        if params.get("mode") == "balance"
        else "Отклоняй только явные несовпадения."
    )
    rules = list(params.get("rules") or [])
    if (params.get("rule_text") or "").strip():
        rules.append(params["rule_text"].strip())
    system = (
        f"{base} {strict} Исключение: если ответ «нет», добавь через "
        "запятую причину в несколько слов."
    )
    if rules:
        system += "\nОтвечай «нет», если нарушено правило:\n- "
        system += "\n- ".join(rules)
    config = _read(config_dir)
    config["openai"].setdefault("vacancy_filter", {})["system_prompt"] = system
    _write(config_dir, config)
    return True
