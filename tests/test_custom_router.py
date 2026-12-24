"""Свой роутер: модели загружаются с сервера, рабочий способ запроса
подбирается проверкой, дальше роутер — обычное звено цепочки."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
import requests

from backend.ai import custom_router, provider_chain
from backend.ai.provider import _build_llm, get_chat_llm, set_shared_chain
from backend.api import context
from backend.core.config_editor import set_top_level_field

MODELS = [
    "deepseek/deepseek-v4.1-flash",
    "deepseek/deepseek-v4.1-flash-1214-free",
    "deepseek/deepseek-v4.1-flash-1214",
    "anthropic/claude-haiku-5.5",
    "openai/text-embedding-4",
    "wan3.0-video-prime",
    "x-ai/grok-4.7",
]


class _Router(BaseHTTPRequestHandler):
    """Роутер, который не знает temperature и ответа по json_schema."""

    seen: list = []

    def _send(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _denied(self):
        if self.headers.get("Authorization") == "Bearer good":
            return False
        self._send(401, {"error": {"message": "Unauthorized"}})
        return True

    def do_GET(self):
        if self.path != "/v1/models":
            self._send(404, {"error": "нет такой страницы"})
        elif not self._denied():
            self._send(200, {"data": [{"id": m} for m in MODELS]})

    def do_POST(self):
        size = int(self.headers["Content-Length"])
        body = json.loads(self.rfile.read(size))
        self.seen.append(body)
        if self._denied():
            return
        if "temperature" in body:
            self._send(400, {"error": "temperature is not supported"})
            return
        message = {"role": "assistant", "content": "готово"}
        if body.get("tools"):
            name = body["tools"][0]["function"]["name"]
            message = {
                "role": "assistant",
                "content": None,
                "tool_calls": [
                    {
                        "id": "1",
                        "type": "function",
                        "function": {
                            "name": name,
                            "arguments": '{"number": 7}',
                        },
                    }
                ],
            }
        self._send(
            200,
            {
                "id": "1",
                "object": "chat.completion",
                "created": 1,
                "model": body["model"],
                "choices": [
                    {"index": 0, "finish_reason": "stop", "message": message}
                ],
            },
        )

    def log_message(self, *args):
        pass


@pytest.fixture
def router():
    server = HTTPServer(("127.0.0.1", 0), _Router)
    _Router.seen = []
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()
    set_shared_chain({})


@pytest.mark.parametrize(
    "raw, url",
    [
        ("api.tokenrouter.com/v1", "https://api.tokenrouter.com/v1"),
        (
            " https://openrouter.ai/api/v1/chat/completions ",
            "https://openrouter.ai/api/v1",
        ),
        ("localhost:11434/v1/", "http://localhost:11434/v1"),
    ],
)
def test_address_is_cleaned(raw, url):
    assert custom_router.clean_url(raw) == url


@pytest.mark.parametrize(
    "raw",
    ["", "http://api.example.com/v1", "file:///etc/passwd", "https://a:b@c.d"],
)
def test_key_never_goes_to_unsafe_address(raw):
    with pytest.raises(ValueError):
        custom_router.clean_url(raw)


def test_router_connects_from_settings_and_answers_first(client, router):
    api = "/api/settings/llm-router"
    bad = client.post(
        f"{api}/models", json={"base_url": router, "api_key": "bad"}
    )
    assert bad.status_code == 400 and "ключ" in bad.json()["detail"]

    # адрес без /v1 — нашли сами; картинки, видео и эмбеддинги не предлагаем
    found = client.post(
        f"{api}/models", json={"base_url": router, "api_key": "good"}
    ).json()
    assert found["base_url"] == f"{router}/v1"
    assert found["recommended"][0] == "deepseek/deepseek-v4.1-flash-1214"
    assert "openai/text-embedding-4" not in found["models"]
    assert "wan3.0-video-prime" not in found["models"]

    llm = client.post(
        api,
        json={
            "base_url": found["base_url"],
            "api_key": "good",
            "model": found["recommended"][0],
            "name": "Мой роутер",
        },
    ).json()
    name = llm["provider"]
    entry = next(n for n in llm["networks"] if n["custom"])
    assert entry["id"] == name and entry["name"] == "Мой роутер"
    assert "good" not in json.dumps(llm)

    # чаты и отклики hh
    folder = context.user_data_folder() / "hh"
    ask = [{"role": "user", "content": "?"}]
    assert provider_chain.complete(folder, ask) == "готово"
    # площадки: ответ по схеме тем способом, который прошёл проверку
    model = get_chat_llm("good")
    assert model.model_name == found["recommended"][0]
    schema = {
        "title": "answer",
        "description": "ответ",
        "type": "object",
        "properties": {"number": {"type": "integer"}},
    }
    assert model.with_structured_output(schema).invoke("?") == {"number": 7}
    assert "temperature" not in _Router.seen[-1]
    assert _Router.seen[-1]["thinking"] == {"type": "disabled"}

    # один роутер — одна карточка: другая модель заменяет прежнюю, ключ тот же
    body = {"base_url": f"{router}/v1", "model": "x-ai/grok-4.7"}
    own = [
        n
        for n in client.post(api, json=body).json()["networks"]
        if n["custom"]
    ]
    assert [(n["id"], n["model"]) for n in own] == [(name, "x-ai/grok-4.7")]

    # модель меняют без повторного ввода ключа; на чужой адрес он не уйдёт
    again = client.post(f"{api}/models", json={"base_url": f"{router}/v1"})
    assert again.status_code == 200
    ctx = context.get_ctx()
    from backend.api.routers import ai_settings

    other = ai_settings.RouterAddress(base_url="https://other.example/v1")
    assert ai_settings._router_key(ctx, other) == ""

    left = client.delete(f"{api}/{name}").json()
    assert not any(n["custom"] for n in left["networks"])
    assert client.delete(f"{api}/{name}").status_code == 404


def test_builtin_network_is_removed_for_good(client):
    folder = context.user_data_folder() / "hh"
    ctx = context.get_ctx()
    state = provider_chain._load_state(folder)
    state["keys"]["groq"] = "gsk_old"
    state["chain"].append("groq")
    provider_chain._save_state(folder, state)
    llm = client.delete("/api/settings/llm-router/groq").json()
    assert "groq" not in llm["api_key_previews"]
    ctx.reload_config()  # ключ из secrets.yaml не возвращается
    assert "groq" not in provider_chain._load_state(folder)["keys"]

    # общий ключ старых версий показан карточкой ChatGPT — её тоже можно убрать
    for name in list(provider_chain._load_state(folder)["keys"]):
        client.delete(f"/api/settings/llm-router/{name}")
    set_top_level_field(ctx.secrets_file, "llm_api_key", "sk-old-shared")
    shown = client.get("/api/settings/llm").json()["api_key_previews"]
    assert list(shown) == ["openai"]
    left = client.delete("/api/settings/llm-router/openai").json()
    assert left["api_key_previews"] == {}


def test_paid_network_keeps_its_id_and_chosen_model(tmp_path):
    """ChatGPT и Anthropic с выбранной моделью — та же сеть, а не вторая."""
    url = "https://api.anthropic.com/v1"
    name = custom_router.router_id(url)
    assert name == "claude"
    entry = {"name": "Anthropic", "base_url": url, "model": "claude-next"}
    provider_chain.save_router(tmp_path, name, entry, "k")
    seen = [
        p
        for p in provider_chain.status(tmp_path)["providers"]
        if p["key"] == "claude"
    ]
    assert [p["model_name"] for p in seen] == ["claude-next"]
    # своя модель идёт путём, который прошёл проверку, а не прежним клиентом
    groq = {"base_url": "https://api.groq.com/openai/v1", "model": "qwen/q"}
    provider_chain.save_router(tmp_path, "groq", {"name": "Groq", **groq}, "k")
    llm, model_id = _build_llm("groq", "k", "qwen/q", None, 0)
    assert type(llm).__name__ == "CompatChat" and model_id == "qwen/q"
    assert custom_router._headers(url, "k")["x-api-key"] == "k"
    assert "x-api-key" not in custom_router._headers("https://a.example", "k")


def test_main_network_offers_whole_list_with_usual_model_first(monkeypatch):
    ids = ("models/gemini-3.5-flash-lite", "models/gemini-3.1-flash-lite")
    answer = requests.Response()
    answer.status_code = 200
    answer._content = json.dumps(
        {
            "data": [
                {"id": i} for i in (*ids, "models/veo-4", "models/gemini-4")
            ]
        }
    ).encode()
    monkeypatch.setattr(custom_router.requests, "get", lambda *a, **k: answer)
    found = custom_router.fetch_models(
        provider_chain.BASE_URL, "k", icon=False
    )
    assert found["recommended"][0] == provider_chain.MODEL
    assert sorted(found["models"]) == [
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-4",
    ]


def test_newest_models_are_recommended():
    ids = [
        "deepseek/deepseek-chat",
        "deepseek/deepseek-v4-flash",
        "deepseek/deepseek-v4.1-flash",
        "google/gemini-2.5-flash-lite",
        "google/gemini-3.1-flash-lite",
        "google/gemini-3.1-flash-lite:free",
    ]
    assert custom_router.recommended(ids) == [ids[2], ids[4]]


def test_icon_comes_from_service_site(monkeypatch):
    """Большой значок важнее мелкого, страница вместо картинки — не значок."""
    page = (
        b'<link rel="icon" href="/small.png">'
        b'<link rel="icon" media="(prefers-color-scheme: dark)" href="/d.png">'
        b'<link rel="apple-touch-icon" href="/big.png">'
    )
    files = {
        "https://svc.example/": (page, "text/html"),
        "https://svc.example/big.png": (b"<!doctype", "text/html"),
        "https://svc.example/small.png": (b"png", "image/png"),
    }
    monkeypatch.setattr(custom_router, "_icons", {})
    monkeypatch.setattr(
        custom_router, "_download", lambda url, limit: (url, *files[url])
    )
    icon = custom_router.service_icon("https://api.svc.example/v1")
    assert icon == "data:image/png;base64,cG5n"
    assert custom_router.service_icon("http://127.0.0.1:11434/v1") == ""


def test_saved_keys_really_become_spare(tmp_path):
    """Groq в настройках значился запасным, а в цепочку не попадал."""
    (tmp_path / "ai.json").write_text(
        '{"chain": ["gemini"], "keys": {"gemini": "g"}}', encoding="utf-8"
    )
    provider_chain.adopt(tmp_path, {"groq": "q", "mistral": "m"}, True)
    assert provider_chain.status(tmp_path)["chain"] == ["gemini", "groq"]
    provider_chain.arrange(tmp_path, "groq", spare=False)
    assert provider_chain.status(tmp_path)["chain"] == ["groq"]
    provider_chain.arrange(tmp_path, "groq", spare=True)
    assert provider_chain.status(tmp_path)["chain"] == ["groq", "gemini"]


def test_thinking_model_that_ate_the_limit_is_asked_again(monkeypatch):
    bodies = []

    class _Reply:
        status_code = 200
        text = ""

        def __init__(self, full):
            self.full = full

        def json(self):
            return {
                "choices": [
                    {
                        "finish_reason": "stop" if self.full else "length",
                        "message": {"content": "да" if self.full else ""},
                    }
                ]
            }

    def post(url, json, **kwargs):
        bodies.append(json)
        return _Reply("max_completion_tokens" not in json)

    monkeypatch.setattr(provider_chain.requests, "post", post)
    answer = provider_chain._post_provider("claude", "k", [], 0.0, 100, "")
    assert answer == "да" and len(bodies) == 2
    assert all("temperature" not in b for b in bodies)
