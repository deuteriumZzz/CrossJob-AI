"""Цепочка ИИ-провайдеров: ключи, запасные, повторы и учёт ошибок."""

from __future__ import annotations

import json
import time
import tomllib
from pathlib import Path
from typing import Any

import requests
import tomli_w

BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai"
MODEL = "gemini-3.1-flash-lite"


def read_config(config_dir: Path) -> dict[str, Any]:
    path = config_dir / "config.toml"
    if not path.exists():
        return {}
    return tomllib.loads(path.read_text(encoding="utf-8"))


def write_config(config_dir: Path, config: dict[str, Any]) -> None:
    config_dir.mkdir(parents=True, exist_ok=True)
    path = config_dir / "config.toml"
    path.touch(mode=0o600)  # внутри ключ
    path.write_text(tomli_w.dumps(config), encoding="utf-8")


def load(config_dir: Path) -> dict[str, Any]:
    """Секция [openai.default] для hh-applicant-tool: основная сеть цепочки.
    Пусто — ИИ не настроен."""
    state = _load_state(config_dir)
    if not state["chain"]:
        return {}
    name = state["chain"][0]
    base_url, model = network(name)
    result: dict[str, Any] = {
        "base_url": base_url,
        "api_key": state["keys"][name],
        "model": model,
        "timeout": 30,
    }
    if state.get("proxy"):
        result["proxy_url"] = state["proxy"]
    return result


# Пять сетей, у каждой одна модель — дешёвая и хорошая для текстов. Руками
# её не выбирают: сменить модель для всех — значит поменять строку здесь.
# base_url — OpenAI-совместимый эндпоинт. Свои роутеры — в ai.json.
# Groq: прежняя llama-3.3-70b-versatile снята с бесплатного тира, рабочая
# замена — openai/gpt-oss-120b (см. provider.PROVIDER_MODELS).
PROVIDERS = {
    "claude": ("https://api.anthropic.com/v1", "claude-haiku-5-5"),
    "openai": ("https://api.openai.com/v1", "gpt-6-luna"),
    "gemini": (BASE_URL, MODEL),
    "deepseek": ("https://api.deepseek.com/v1", "deepseek-flash"),
    "groq": ("https://api.groq.com/openai/v1", "openai/gpt-oss-120b"),
}
PROVIDER_ORDER = ("claude", "openai", "gemini", "deepseek", "groq")
PROVIDER_LABELS = {
    "claude": "Anthropic (Claude)",
    "openai": "ChatGPT",
    "gemini": "Gemini",
    "deepseek": "DeepSeek",
    "groq": "Groq",
}
MODEL_NAMES = {
    "claude": "Claude Haiku 5.5",
    "openai": "GPT-6 Luna",
    "gemini": "Gemini 3.1 Flash-Lite",
    "deepseek": "DeepSeek V4.1 Flash",
    "groq": "GPT-OSS 120B",
}
# Чем запрос к модели отличается от обычного (сверено с документацией сетей
# 24.12.2026): Claude отвечает 400 на temperature; у ChatGPT и DeepSeek
# «размышления» включены сами — нашим коротким задачам они не нужны, а
# вызов функций у них работает только без размышлений. method — как просить
# ответ по схеме, если обычный способ (json_schema) сеть не знает.
OPTIONS: dict[str, dict[str, Any]] = {
    "claude": {"temperature": False},
    "openai": {"extra": {"reasoning_effort": "none"}},
    "deepseek": {
        "extra": {"thinking": {"type": "disabled"}},
        "method": "function_calling",
    },
}
# Свои роутеры пользователя: {адрес: {name, base_url, model, …OPTIONS}}.
# ponytail: один ai.json на процесс — поэтому переменная модуля.
_routers: dict[str, dict[str, Any]] = {}


def known(name: str) -> bool:
    return name in PROVIDERS or name in _routers


def network(name: str) -> tuple[str, str]:
    """Адрес и модель сети — встроенной или своего роутера."""
    router = _routers.get(name)
    if router:
        return router["base_url"], router["model"]
    return PROVIDERS[name]


def chosen(name: str) -> bool:
    """Модель выбрал пользователь: параметры запроса подобраны проверкой."""
    return name in _routers


def label(name: str) -> str:
    router = _routers.get(name)
    return router["name"] if router else PROVIDER_LABELS.get(name, name)


def options(name: str) -> dict[str, Any]:
    return _routers.get(name) or OPTIONS.get(name) or {}


PROVIDER_NOTES = {
    "claude": "ключ Anthropic",
    "openai": "ключ OpenAI",
    "gemini": "ключ Google AI Studio",
    "deepseek": "ключ DeepSeek",
    "groq": "быстрый, бесплатный тариф",
}
# Паузы между кругами по всей цепочке: пока ни одна сеть не ответила,
# ждём и пробуем снова, а не бросаем вакансию с «ИИ не ответил».
# Суммарно ~2 минуты: при дневном лимите одной сети дольше ждать смысла
# нет, а минутные лимиты свободной сети успевают сброситься.
RETRY_PAUSES = (3, 10, 20, 40, 60)
REQUEST_TIMEOUT = (10, 90)
COOLDOWN_SECONDS = 120
_cooldown: dict[str, float] = {}
_sleep = time.sleep
_clock = time.monotonic
# Куда worker сообщает о сбоях сетей (в UI это всплывающие события —
# иначе ожидание ответа выглядит как «ничего не происходит»).
_notify = None


def set_notify(fn) -> None:
    global _notify
    _notify = fn


def _say(text: str) -> None:
    if _notify is not None:
        try:
            _notify(text)
        except Exception:  # noqa: BLE001 — подсказка не должна ломать запрос
            pass


def _errors_path(config_dir: Path) -> Path:
    return config_dir / ".ai_errors.json"


def _load_errors(config_dir: Path) -> dict[str, dict[str, Any]]:
    path = _errors_path(config_dir)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def recent_errors(config_dir: Path) -> list[dict[str, Any]]:
    """Сети, не ответившие последними: [{text, at, source}]."""
    return [
        {"text": e["text"], "at": e["at"], "source": ""}
        for e in _load_errors(config_dir).values()
    ]


def _record_error(config_dir: Path, name: str, text: str | None) -> None:
    """Последняя ошибка сети — для листа «Нейросеть» (кто исчерпал лимит)."""
    data = _load_errors(config_dir)
    if text is None:
        if name not in data:
            return
        data.pop(name, None)
    else:
        data[name] = {"text": text, "at": time.time()}
    try:
        _errors_path(config_dir).write_text(
            json.dumps(data, ensure_ascii=False), encoding="utf-8"
        )
    except OSError:
        pass


class _ProviderError(Exception):
    """Сеть не ответила; permanent — повторять бессмысленно (ключ/модель)."""

    def __init__(self, message: str, permanent: bool = False) -> None:
        super().__init__(message)
        self.permanent = permanent


def _status_error(label: str, status: int) -> str:
    if status == 429:
        return f"{label}: лимит запросов (429)"
    if status in (401, 403):
        return f"{label}: ключ не принят ({status})"
    if status == 402:
        return f"{label}: закончились деньги на счёте (402)"
    return f"{label}: ошибка {status}"


def provider(config: dict[str, str]) -> str:
    url = config.get("base_url", BASE_URL)
    return next((k for k, v in PROVIDERS.items() if v[0] == url), "gemini")


def _state_path(config_dir: Path) -> Path:
    return config_dir / "ai.json"


def _load_state(config_dir: Path) -> dict[str, Any]:
    """Цепочка сетей и их ключи. Старый конфиг (один ключ в
    config.toml [openai.default]) читается как цепочка из одной сети —
    миграция без ручных действий."""
    global _routers
    path = _state_path(config_dir)
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        # одной заменой: пустой промежуток ронял соседний запрос (KeyError)
        _routers = dict(data.get("routers") or {})
        keys = {
            k: str(v)
            for k, v in (data.get("keys") or {}).items()
            if known(k) and v
        }
        chain = [p for p in (data.get("chain") or []) if p in keys]
        return {
            "chain": chain,
            "keys": keys,
            "proxy": data.get("proxy") or "",
            "routers": dict(_routers),
        }
    _routers = {}
    default = read_config(config_dir).get("openai", {}).get("default") or {}
    key = str(default.get("api_key") or "")
    if not key:
        return {"chain": [], "keys": {}, "proxy": ""}
    name = provider(default)
    return {
        "chain": [name],
        "keys": {name: key},
        "proxy": str(default.get("proxy_url") or ""),
    }


def _save_state(config_dir: Path, state: dict[str, Any]) -> None:
    global _routers
    _routers = dict(state.get("routers") or {})
    config_dir.mkdir(parents=True, exist_ok=True)
    path = _state_path(config_dir)
    path.touch(mode=0o600)  # внутри ключи
    data: dict[str, Any] = {"chain": state["chain"], "keys": state["keys"]}
    if state.get("proxy"):
        data["proxy"] = state["proxy"]
    if _routers:
        data["routers"] = _routers
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    _sync_default(config_dir, state)


def _sync_default(config_dir: Path, state: dict[str, Any]) -> None:
    """[openai.default] в config.toml — основная сеть цепочки: её читает
    hh-applicant-tool (и наш load())."""
    config = read_config(config_dir)
    openai = config.setdefault("openai", {})
    if not state["chain"]:
        openai.pop("default", None)
    else:
        name = state["chain"][0]
        base_url, model = network(name)
        default: dict[str, Any] = {
            "base_url": base_url,
            "api_key": state["keys"][name],
            "model": model,
            "timeout": 30,
        }
        if state.get("proxy"):
            default["proxy_url"] = state["proxy"]
        openai["default"] = default
    write_config(config_dir, config)


def status(config_dir: Path) -> dict[str, Any]:
    state = _load_state(config_dir)
    errors = _load_errors(config_dir)
    icons = _load_icons(config_dir) if _routers else {}
    chain = state["chain"]
    primary = chain[0] if chain else ""
    return {
        "configured": bool(chain),
        "provider": primary,
        "model": network(primary)[1] if primary else MODEL,
        "proxy": state.get("proxy") or "",
        "chain": chain,
        "providers": [
            {
                "key": name,
                "label": label(name),
                "model": network(name)[1],
                "model_name": (
                    network(name)[1] if name in _routers else MODEL_NAMES[name]
                ),
                "note": PROVIDER_NOTES.get(name, "свой роутер"),
                "custom": name in _routers,
                "base_url": network(name)[0] if name in _routers else "",
                "icon": icons.get(network(name)[0], ""),
                "has_key": bool(state["keys"].get(name)),
                "enabled": name in chain,
                "primary": name == primary,
                "last_error": (errors.get(name) or {}).get("text") or "",
            }
            for name in dict.fromkeys((*PROVIDER_ORDER, *_routers))
        ],
    }


def _check_key(name: str, api_key: str, proxy: str = "") -> None:
    """Проверка ключа настоящим запросом; бросает _ProviderError."""
    base_url, model = network(name)
    title = label(name)
    try:
        response = requests.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "messages": [{"role": "user", "content": "Ответь: да"}],
                **(options(name).get("extra") or {}),
            },
            timeout=30,
            proxies={"http": proxy, "https": proxy} if proxy else None,
        )
    except requests.RequestException as ex:
        raise _ProviderError(f"{title} не отвечает") from ex
    if response.status_code != 200:
        raise _ProviderError(
            _status_error(title, response.status_code),
            permanent=response.status_code in (400, 401, 403, 404),
        )


def _key_candidates(api_key: str) -> list[str]:
    """Сеть по формату ключа; неоднозначные (sk- у OpenAI и DeepSeek)
    проверяются по очереди."""
    for prefix, names in (
        ("sk-ant-", ("claude",)),
        ("gsk_", ("groq",)),
        ("AIza", ("gemini",)),
        ("AQ.", ("gemini",)),
        ("sk-proj-", ("openai",)),
        ("sk-svcacct-", ("openai",)),
    ):
        if api_key.startswith(prefix):
            return list(names)
    if api_key.startswith("sk-"):
        return ["openai", "deepseek"]
    return list(PROVIDER_ORDER)


def connect(
    config_dir: Path, api_key: str, name: str | None = None, proxy: str = ""
) -> str:
    """Добавляет ключ в цепочку и возвращает определённую сеть. Сеть
    определяется по ключу (формат + проверка запросом), модель —
    фиксированная из PROVIDERS."""
    api_key = (api_key or "").strip()
    if not api_key:
        raise ValueError("Вставьте ключ нейросети")
    state = _load_state(config_dir)
    proxy = proxy or state.get("proxy") or ""
    names = [name] if name in PROVIDERS else _key_candidates(api_key)
    errors: list[str] = []
    for candidate in names:
        try:
            _check_key(candidate, api_key, proxy)
        except _ProviderError as ex:
            errors.append(str(ex))
            continue
        state["keys"][candidate] = api_key
        if candidate not in state["chain"]:
            state["chain"].append(candidate)
        if proxy:
            state["proxy"] = proxy
        _save_state(config_dir, state)
        _record_error(config_dir, candidate, None)
        return candidate
    raise ValueError("Ключ не подошёл: " + "; ".join(errors))


def arrange(config_dir: Path, primary: str, spare: bool = True) -> None:
    """Основная сеть — первой; spare — остальные с ключами идут запасными."""
    state = _load_state(config_dir)
    if not state["keys"].get(primary):
        raise ValueError("Сначала вставьте ключ этой сети")
    rest = [p for p in (*state["chain"], *state["keys"]) if p != primary]
    state["chain"] = [primary, *(dict.fromkeys(rest) if spare else ())]
    _save_state(config_dir, state)


def adopt(config_dir: Path, keys: dict[str, Any], spare: bool = True) -> None:
    """Ключи, сохранённые прошлыми версиями в secrets.yaml, — в цепочку:
    в настройках они значились запасными, а на деле не участвовали."""
    state = _load_state(config_dir)
    new = {
        k: str(v)
        for k, v in keys.items()
        if v and k in PROVIDERS and not state["keys"].get(k)
    }
    if not new:
        return
    state["keys"].update(new)
    if spare or not state["chain"]:
        state["chain"] = [*state["chain"], *new][: None if spare else 1]
    _save_state(config_dir, state)
    for name in new:  # пометка снимется с первым ответом сети
        _record_error(
            config_dir, name, f"{label(name)}: старый ключ, ещё не проверен"
        )


def save_router(
    config_dir: Path,
    name: str,
    router: dict[str, Any],
    api_key: str,
    icon: str = "",
) -> None:
    """Свой роутер: проверенный адрес, модель и ключ. Становится основным."""
    state = _load_state(config_dir)
    state["routers"] = {**(state.get("routers") or {}), name: router}
    state["keys"][name] = api_key
    state["chain"] = [name, *(p for p in state["chain"] if p != name)]
    _save_state(config_dir, state)
    _record_error(config_dir, name, None)
    if icon:
        icons = {**_load_icons(config_dir), router["base_url"]: icon}
        _icons_path(config_dir).write_text(json.dumps(icons), encoding="utf-8")


def _icons_path(config_dir: Path) -> Path:
    return config_dir / ".router_icons.json"


def _load_icons(config_dir: Path) -> dict[str, str]:
    """Картинки сервисов отдельно от ai.json: его читает каждый запрос."""
    try:
        data = json.loads(_icons_path(config_dir).read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def remove(config_dir: Path, name: str) -> None:
    """Отключить сеть или роутер: ключ и выбранная модель забываются."""
    state = _load_state(config_dir)
    if name not in state["keys"]:
        raise ValueError("Эта нейросеть не подключена")
    (state.get("routers") or {}).pop(name, None)
    state["keys"].pop(name)
    state["chain"] = [p for p in state["chain"] if p != name] or list(
        state["keys"]
    )[:1]
    _save_state(config_dir, state)
    _record_error(config_dir, name, None)


def _post_provider(
    name: str,
    api_key: str,
    messages: list[dict[str, Any]],
    temperature: float,
    max_completion_tokens: int,
    proxy: str,
) -> str:
    base_url, model = network(name)
    title = label(name)
    opts = options(name)
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_completion_tokens": max_completion_tokens,
        **(opts.get("extra") or {}),
    }
    if opts.get("temperature") is False:
        del payload["temperature"]
    while True:
        try:
            response = requests.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json=payload,
                timeout=REQUEST_TIMEOUT,
                proxies={"http": proxy, "https": proxy} if proxy else None,
            )
        except requests.RequestException as ex:
            raise _ProviderError(f"{title} не отвечает") from ex
        if response.status_code == 400:
            # Сеть не знает какой-то из необязательных параметров и называет
            # его в ошибке — повторяем без него.
            odd = [
                k
                for k in payload
                if k not in ("model", "messages") and k in response.text
            ]
            if odd:
                payload = {k: v for k, v in payload.items() if k not in odd}
                continue
        if response.status_code != 200:
            raise _ProviderError(
                _status_error(title, response.status_code),
                permanent=response.status_code in (400, 401, 402, 403, 404),
            )
        try:
            choice = response.json()["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as ex:
            raise _ProviderError(f"{title}: непонятный ответ") from ex
        if isinstance(content, list):  # некоторые сети отдают ответ частями
            content = "".join(
                str(part.get("text") or "")
                for part in content
                if isinstance(part, dict)
            )
        content = (content or "").strip()
        if content:
            return content
        # «Думающая» модель потратила весь лимит на размышления — без лимита.
        if (
            choice.get("finish_reason") == "length"
            and payload.pop("max_completion_tokens", None) is not None
        ):
            continue
        raise _ProviderError(f"{title}: пустой ответ")


def complete(
    config_dir: Path,
    messages: list[dict[str, Any]],
    temperature: float = 0.0,
    max_completion_tokens: int = 1000,
) -> str:
    """Ответ ИИ через всю цепочку. Если сеть не ответила, кончился лимит
    или ключ отвалился — сразу следующая; когда не ответила ни одна,
    ждём и пробуем снова (RETRY_PAUSES), а не бросаем вакансию: лимит
    бесплатной сети обычно живёт минуты. О сбоях и ожидании сообщаем в UI
    (set_notify), чтобы ожидание не выглядело как «ничего не происходит»."""
    state = _load_state(config_dir)
    chain = [p for p in state["chain"] if state["keys"].get(p)]
    if not chain:
        raise ValueError("Сначала подключите нейросеть в настройках")
    keys, proxy = state["keys"], state.get("proxy") or ""
    dead: set[str] = set()
    error = "нет ответа"
    earlier: list[str] = []
    pauses = (0, *RETRY_PAUSES)
    for i, _pause in enumerate(pauses):
        alive = [p for p in chain if p not in dead]
        if not alive:
            break
        now = _clock()
        # Сначала сети не на паузе; внутри — порядок цепочки.
        order = sorted(
            alive,
            key=lambda p: (_cooldown.get(p, 0.0) > now, chain.index(p)),
        )
        failed: list[str] = []
        for name in order:
            try:
                answer = _post_provider(
                    name,
                    keys[name],
                    messages,
                    temperature,
                    max_completion_tokens,
                    proxy,
                )
            except _ProviderError as ex:
                error = str(ex)
                failed.append(error)
                _record_error(config_dir, name, error)
                if ex.permanent:
                    dead.add(name)
                else:
                    _cooldown[name] = _clock() + COOLDOWN_SECONDS
                continue
            _cooldown.pop(name, None)
            _record_error(config_dir, name, None)
            if earlier or failed:
                broken = "; ".join(dict.fromkeys([*earlier, *failed]))
                _say(f"{broken} → ответила {label(name)}")
            return answer
        rest = [p for p in chain if p not in dead]
        if failed:
            earlier = list(dict.fromkeys([*earlier, *failed]))
            note = "; ".join(failed)
            next_pause = pauses[i + 1] if i + 1 < len(pauses) else None
            if rest and next_pause is not None:
                _say(f"{note} — жду {next_pause} с и пробую снова")
                _sleep(next_pause)
            else:
                _say(note)
                if not rest:
                    break
    raise ValueError(f"Все сети не ответили ({error})")


def ask(config_dir: Path, system: str, user: str) -> str:
    state = _load_state(config_dir)
    if not state["chain"]:
        raise ValueError("Сначала подключите нейросеть в настройках")
    try:
        return complete(
            config_dir,
            [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        ).strip()
    except ValueError as ex:
        raise ValueError(
            f"Модель не ответила, попробуйте ещё раз ({ex})"
        ) from ex


def save(
    config_dir: Path,
    api_key: str,
    model: str = "",
    name: str = "gemini",
    proxy: str = "",
) -> str:
    """Совместимость со старым вызовом: ключ выбранной сети в цепочку."""
    return connect(
        config_dir, api_key, name if name in PROVIDERS else None, proxy
    )
