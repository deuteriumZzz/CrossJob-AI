"""Свой роутер нейросетей: адрес и ключ → список моделей → проверка.

Подходит любой сервис с OpenAI-совместимым API (TokenRouter, OpenRouter,
локальная Ollama…): модели он отдаёт сам по GET /models.
"""

from __future__ import annotations

import base64
import json
import re
from typing import Any
from urllib.parse import urljoin, urlsplit

import requests

from backend.ai.provider_chain import PROVIDERS

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
TIMEOUT = (10, 60)
# Не для текста: картинки, видео, звук, поиск по смыслу.
_NOT_TEXT = re.compile(
    r"embed|whisper|tts|speech|transcri|audio|realtime|image|video|rerank"
    r"|moderation|guard|dall-?e|sora|veo|flux|banana|ocr|lyria|(^|/)wan\d"
    r"|-live|computer-use|deep-research|antigravity|robotics|(^|/)aqa$",
    re.I,
)
# Дешёвые модели, которые хорошо справляются с письмами и оценкой, — по
# порядку предпочтения. Первая найденная выбирается сразу.
_GOOD = (
    r"deepseek.*flash",
    r"gpt-6-luna",
    r"claude-haiku-5",
    r"gemini.*flash-lite",
    r"gpt-oss-120b",
)


def clean_url(raw: str) -> str:
    """Адрес из того, что скопировал человек: без https://, с лишним
    /chat/completions на конце. Ключ уходит только на этот адрес, поэтому
    без шифрования разрешён лишь свой компьютер."""
    text = (raw or "").strip()
    if "://" not in text:
        host = text.split("/")[0].rsplit(":", 1)[0]
        text = ("http://" if host in LOCAL_HOSTS else "https://") + text
    parts = urlsplit(text)
    host = parts.hostname or ""
    if parts.username or parts.password or not host:
        raise ValueError("Проверьте адрес роутера")
    if host not in LOCAL_HOSTS and (
        parts.scheme != "https" or "." not in host
    ):
        raise ValueError("Адрес роутера должен начинаться с https://")
    if parts.scheme not in ("http", "https"):
        raise ValueError("Проверьте адрес роутера")
    path = re.sub(r"/(chat/completions|models)/?$", "", parts.path)
    return f"{parts.scheme}://{parts.netloc}{path.rstrip('/')}"


# Основные сети подключаются тем же способом, что и роутеры: модель выбирают.
# id у них прежний — под ним их знают цепочка и сохранённые ключи.
_OWN = {urlsplit(url).netloc: name for name, (url, _) in PROVIDERS.items()}


def router_id(base_url: str) -> str:
    host = urlsplit(base_url).netloc.lower()
    return _OWN.get(host, host)


def router_name(base_url: str) -> str:
    """api.tokenrouter.com → tokenrouter.com"""
    host = urlsplit(base_url).netloc.lower()
    return re.sub(r"^(api|www|gateway|llm)\.", "", host)


ICON_LIMIT = 300_000
_icons: dict[str, str] = {}


def _download(url: str, limit: int) -> tuple[str, bytes, str]:
    """(адрес после переходов, начало ответа, тип). Ключ сюда не уходит."""
    with requests.get(
        url,
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=(5, 8),
        stream=True,
    ) as response:
        response.raise_for_status()
        body = b""
        for chunk in response.iter_content(65536):
            body += chunk
            if len(body) > limit:
                break
        kind = response.headers.get("Content-Type", "").split(";")[0]
        return response.url, body, kind.strip().lower()


def _icon_links(page: str) -> list[str]:
    """Значки из шапки сайта: сначала крупный, для тёмной темы — не берём."""
    found = []
    for tag in re.findall(r"<link\b[^>]*>", page, re.I):
        attrs = {
            k.lower(): v
            for k, v in re.findall(r"([\w-]+)=[\"']([^\"']*)", tag)
        }
        rel = attrs.get("rel", "").lower()
        if "icon" not in rel or "mask" in rel or not attrs.get("href"):
            continue
        if "dark" in attrs.get("media", ""):
            continue
        found.append(("apple" not in rel, attrs["href"]))
    return [href for _, href in sorted(found, key=lambda f: f[0])]


def service_icon(base_url: str) -> str:
    """Картинка сервиса с его же сайта (data:-адрес). Не нашлась — пусто:
    в интерфейсе будет первая буква названия."""
    host = urlsplit(base_url).hostname or ""
    if host in LOCAL_HOSTS or not re.search(r"\.[a-z]{2,}$", host):
        return ""
    if host in _icons:
        return _icons[host]
    names = (
        router_name(base_url).split(":")[0],
        ".".join(host.split(".")[-2:]),
    )
    for site in dict.fromkeys(names):
        links = ["/favicon.ico"]
        url = f"https://{site}/"
        try:
            url, page, _ = _download(url, 600_000)
            links = [*_icon_links(page.decode("utf-8", "ignore")), *links]
        except requests.RequestException:
            pass
        for link in links[:4]:
            full = urljoin(url, link)
            if not full.startswith("https://"):
                continue
            try:
                _, body, kind = _download(full, ICON_LIMIT)
            except requests.RequestException:
                continue
            if kind.startswith("image/") and 0 < len(body) <= ICON_LIMIT:
                data = base64.b64encode(body).decode()
                _icons[host] = f"data:{kind};base64,{data}"
                return _icons[host]
    return ""


def _headers(base_url: str, api_key: str) -> dict[str, str]:
    if not api_key:
        return {}
    headers = {"Authorization": f"Bearer {api_key}"}
    if router_id(base_url) == "claude":  # список моделей — только так
        headers |= {"x-api-key": api_key, "anthropic-version": "2023-06-01"}
    return headers


def _explain(status: int) -> str:
    return {
        401: "Сервис не принял ключ",
        403: "Сервис не принял ключ",
        402: "На счёте закончились деньги",
        404: "Такой модели у сервиса нет",
        429: "Сервис просит подождать: слишком много запросов",
    }.get(status, f"Сервис ответил ошибкой {status}")


def _is_text(model: dict[str, Any]) -> bool:
    outputs = (model.get("architecture") or {}).get("output_modalities")
    if outputs:
        return outputs == ["text"]
    return not _NOT_TEXT.search(str(model["id"]))


def recommended(ids: list[str]) -> list[str]:
    """По одной модели на строку _GOOD, самая новая; бесплатные копии —
    после обычных: у них жёсткие лимиты."""

    def order(model: str) -> tuple:
        version = re.search(r"\d+(\.\d+)?", model.split("/")[-1])
        return (
            "free" in model,
            -float(version[0]) if version else 0.0,
            "1214" not in model,
            len(model),
            model,
        )

    found = []
    for pattern in _GOOD:
        same = [i for i in ids if re.search(pattern, i, re.I)]
        if same:
            found.append(min(same, key=order))
    return list(dict.fromkeys(found))


def fetch_models(
    base_url: str, api_key: str, icon: bool = True
) -> dict[str, Any]:
    """Модели роутера. Адрес без /v1 тоже подходит — пробуем оба."""
    base = clean_url(base_url)
    error = "По этому адресу нет списка моделей"
    for url in dict.fromkeys(
        (base, base if base.endswith("/v1") else f"{base}/v1")
    ):
        try:
            response = requests.get(
                f"{url}/models",
                headers=_headers(url, api_key),
                timeout=TIMEOUT,
            )
        except requests.RequestException as ex:
            raise ValueError(
                "Сервис не отвечает: проверьте адрес и интернет"
            ) from ex
        if response.status_code in (401, 402, 403, 429):
            raise ValueError(_explain(response.status_code))
        if response.status_code == 400 and "api key" in response.text.lower():
            raise ValueError(_explain(401))  # так отвечает Gemini
        try:
            data = response.json()["data"] if response.ok else None
            models = [m for m in data or [] if m.get("id")]
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
        # Google пишет models/gemini-…, а в запросах хватает gemini-….
        ids = sorted(
            {
                str(m["id"]).removeprefix("models/")
                for m in models
                if _is_text(m)
            }
        )
        if ids:
            good = recommended(ids)
            _, usual = PROVIDERS.get(router_id(url), ("", ""))
            if usual in ids:  # у основных сетей первой — проверенная нами
                good = [usual, *(i for i in good if i != usual)]
            return {
                "base_url": url,
                "models": [*good, *(i for i in ids if i not in good)],
                "recommended": good,
                "icon": service_icon(url) if icon else "",
            }
    raise ValueError(error)


_SCHEMA = {
    "type": "object",
    "properties": {"number": {"type": "integer"}},
    "required": ["number"],
    "additionalProperties": False,
}


def _structured(choice: dict[str, Any]) -> bool:
    """Пришёл ли ответ по схеме: вызовом функции или JSON в тексте."""
    message = choice.get("message") or {}
    calls = message.get("tool_calls") or []
    text = (
        calls[0]["function"]["arguments"] if calls else message.get("content")
    )
    try:
        return "number" in json.loads(text or "")
    except (ValueError, TypeError):
        return False


def probe(base_url: str, api_key: str, model: str) -> dict[str, Any]:
    """Настоящий запрос к модели тем же способом, каким её спрашивает
    приложение: ответ по схеме. Модели за роутером понимают разные
    параметры — подбираем рабочий набор и запоминаем его."""
    ways: dict[str, dict[str, Any]] = {
        "function_calling": {
            "tools": [
                {
                    "type": "function",
                    "function": {"name": "answer", "parameters": _SCHEMA},
                }
            ],
            "tool_choice": {
                "type": "function",
                "function": {"name": "answer"},
            },
        },
        "json_schema": {
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "answer",
                    "strict": True,
                    "schema": _SCHEMA,
                },
            }
        },
    }
    extras: list[dict[str, Any]] = [{}]
    if "deepseek" in model.lower():  # без размышлений: быстрее и дешевле
        extras.insert(0, {"thinking": {"type": "disabled"}})
    if "gpt-6" in model.lower():
        extras.insert(0, {"reasoning_effort": "none"})
    status = 0
    for extra in extras:
        for method, ask in ways.items():
            for sampling in ({"temperature": 0}, {}):
                try:
                    response = requests.post(
                        f"{base_url}/chat/completions",
                        headers=_headers(base_url, api_key),
                        json={
                            "model": model,
                            "messages": [
                                {
                                    "role": "user",
                                    "content": "Верни JSON: number = 7.",
                                }
                            ],
                            **ask,
                            **extra,
                            **sampling,
                        },
                        timeout=TIMEOUT,
                    )
                except requests.RequestException as ex:
                    raise ValueError(
                        "Модель не ответила за минуту — выберите другую"
                    ) from ex
                status = response.status_code
                if status == 200:
                    try:
                        fits = _structured(response.json()["choices"][0])
                    except (ValueError, KeyError, IndexError, TypeError):
                        fits = False
                    if fits:
                        return {
                            "extra": extra,
                            "method": method,
                            "temperature": bool(sampling),
                        }
                    break  # параметры приняты, дело не в температуре
                if status not in (400, 422):
                    raise ValueError(_explain(status))
    raise ValueError(
        "Модель отвечает, но не умеет заполнять ответ по форме — "
        "выберите другую, лучше из отмеченных"
        if status == 200
        else "Сервис не принял запрос к этой модели — выберите другую"
    )


def connect(
    base_url: str, api_key: str, model: str, name: str = ""
) -> tuple[str, dict[str, Any]]:
    """Проверяет модель и возвращает (id, запись для ai.json). id — адрес:
    один роутер подключён один раз, новая модель заменяет прежнюю."""
    base = clean_url(base_url)
    options = probe(base, api_key, model)
    return router_id(base), {
        "name": name.strip()[:40] or router_name(base),
        "base_url": base,
        "model": model,
        **options,
    }
