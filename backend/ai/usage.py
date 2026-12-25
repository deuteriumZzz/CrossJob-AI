"""Учёт токенов LLM — чтобы расходы на API не были сюрпризом.

Точных $-цен официально нет ни у кого, кроме нескольких известных
моделей OpenAI (см. _OPENAI_PRICING) — для остальных провайдеров/
моделей просто считаем токены без оценки в долларах, чем врать
цифрой. ponytail: цены захардкожены на дату написания, обновлять
вручную при изменении прайса OpenAI.
"""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.outputs import LLMResult

from backend.core.file_lock import state_file_lock

# $ за 1M токенов (prompt, completion), актуально на 24.12.2026 (gpt-6-luna).
_OPENAI_PRICING: dict[str, tuple[float, float]] = {
    "gpt-6-luna": (0.10, 0.50),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4-turbo": (10.00, 30.00),
    "gpt-3.5-turbo": (0.50, 1.50),
}

_output_folder: Optional[Path] = None


def set_output_folder(path: Optional[Path]) -> None:
    """Вызывается один раз при старте (cli/app.py, AppContext) — get_chat_llm
    не может принимать output_folder явно без правки 8 call sites,
    поэтому глобальная точка, как _data_folder/_ctx в backend/api/app.py."""
    global _output_folder
    _output_folder = path


def get_output_folder() -> Optional[Path]:
    return _output_folder


def _usage_path(output_folder: Path) -> Path:
    return output_folder / ".llm_usage.json"


def record_usage(
    output_folder: Path,
    provider: str,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
) -> None:
    if not prompt_tokens and not completion_tokens:
        return
    path = _usage_path(output_folder)
    with state_file_lock(path):
        data = (
            json.loads(path.read_text(encoding="utf-8"))
            if path.exists()
            else {}
        )
        day = datetime.now(timezone.utc).date().isoformat()
        key = f"{provider}:{model}"
        entry = data.setdefault(day, {}).setdefault(
            key, {"prompt_tokens": 0, "completion_tokens": 0}
        )
        entry["prompt_tokens"] += prompt_tokens
        entry["completion_tokens"] += completion_tokens
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data), encoding="utf-8")


def estimate_cost_usd(
    provider: str, model: str, prompt_tokens: int, completion_tokens: int
) -> Optional[float]:
    if provider != "openai":
        return None
    pricing = _OPENAI_PRICING.get(model)
    if not pricing:
        return None
    in_price, out_price = pricing
    return (
        prompt_tokens / 1_000_000 * in_price
        + completion_tokens / 1_000_000 * out_price
    )


def summarize_usage(output_folder: Path) -> dict:
    """Суммарные токены + оценочная $-стоимость (только для известных
    моделей OpenAI — partial=True значит часть звонков не вошла в
    оценку) за сегодня и за всё время."""
    path = _usage_path(output_folder)
    empty = {
        "today_tokens": 0,
        "today_cost_usd": None,
        "total_tokens": 0,
        "total_cost_usd": None,
        "partial": False,
    }
    if not path.exists():
        return empty
    data = json.loads(path.read_text(encoding="utf-8"))
    today = datetime.now(timezone.utc).date().isoformat()

    def _aggregate(days: dict) -> tuple[int, Optional[float], bool]:
        tokens = 0
        known_cost = 0.0
        has_known = False
        has_unknown = False
        for by_model in days.values():
            for key, usage in by_model.items():
                provider, model = key.split(":", 1)
                p, c = usage["prompt_tokens"], usage["completion_tokens"]
                tokens += p + c
                cost = estimate_cost_usd(provider, model, p, c)
                if cost is None:
                    has_unknown = True
                else:
                    has_known = True
                    known_cost += cost
        total_cost = known_cost if has_known else None
        return tokens, total_cost, has_known and has_unknown

    total_tokens, total_cost, total_partial = _aggregate(data)
    today_tokens, today_cost, today_partial = _aggregate(
        {today: data[today]} if today in data else {}
    )
    return {
        "today_tokens": today_tokens,
        "today_cost_usd": today_cost,
        "total_tokens": total_tokens,
        "total_cost_usd": total_cost,
        "partial": total_partial or today_partial,
    }


def daily_token_limit_reached(output_folder: Path, limit: int) -> bool:
    """True — сегодняшний расход токенов ИИ достиг дневного лимита.
    Это реальный дневной бюджет ИИ: считается для любого провайдера
    (токены есть всегда, $ — только для OpenAI, см. estimate_cost_usd), и
    вызывающий код (main._total_daily_limit_reached) останавливает
    дальнейшие отклики за сегодня."""
    if limit <= 0:
        return False
    return summarize_usage(output_folder)["today_tokens"] >= limit


def _health_path(output_folder: Path) -> Path:
    return output_folder / ".llm_health.json"


def record_llm_result(output_folder: Path, ok: bool) -> None:
    """Считает успехи/ошибки LLM-звонков за день — грубый сигнал "все
    провайдеры сегодня недоступны" (обычно значит: исчерпаны
    бесплатные лимиты у всех сразу). Без привязки к конкретному
    провайдеру — with_fallbacks() уже перебирает их все внутри одного
    chain.invoke(), здесь важен только итог всей цепочки."""
    path = _health_path(output_folder)
    with state_file_lock(path):
        data = (
            json.loads(path.read_text(encoding="utf-8"))
            if path.exists()
            else {}
        )
        day = datetime.now(timezone.utc).date().isoformat()
        entry = data.setdefault(day, {"ok": 0, "error": 0})
        entry["ok" if ok else "error"] += 1
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data), encoding="utf-8")


def _provider_status_path(output_folder: Path) -> Path:
    return output_folder / ".llm_provider_status.json"


# Ключевые слова из реальных сообщений об ошибках 429/квоте у разных
# SDK (OpenAI/Groq — "rate limit"/"429", Google — "RESOURCE_EXHAUSTED"/
# "quota") — единообразного типа исключения между провайдерами нет,
# поэтому классифицируем по тексту, не по классу исключения.
_RATE_LIMIT_MARKERS = (
    "429",
    "rate limit",
    "rate_limit",
    "ratelimit",
    "quota",
    "resource_exhausted",
    "resource exhausted",
)


# Пауза провайдера после отказа по лимиту: ближайшие минуты вызовы идут
# сразу к запасному, а не снова упираются в тот же 429.
RATE_LIMIT_COOLDOWN_SECONDS = 7 * 60
_cooldown_until: dict[str, float] = {}
_cooldown_lock = threading.Lock()


def mark_provider_rate_limited(provider: str) -> None:
    with _cooldown_lock:
        _cooldown_until[provider] = time.monotonic() + (
            RATE_LIMIT_COOLDOWN_SECONDS
        )


def provider_in_cooldown(provider: str) -> bool:
    with _cooldown_lock:
        return time.monotonic() < _cooldown_until.get(provider, 0.0)


def _classify_error(error: BaseException) -> str:
    text = str(error).lower()
    return (
        "rate_limit"
        if any(marker in text for marker in _RATE_LIMIT_MARKERS)
        else "error"
    )


def record_provider_status(
    output_folder: Path,
    provider: str,
    model: str,
    ok: bool,
    error: Optional[BaseException] = None,
) -> None:
    """Пер-провайдерный статус (когда провайдер в последний раз
    реально ответил / когда и почему в последний раз упал) — для
    дашборда: подсветить, какой провайдер отвечает прямо сейчас, и
    показать остальным время и причину последнего сбоя (лимит vs
    прочее). Отдельно от llm_health_today() выше — тот суммирует всю
    фолбэк-цепочку за день одним числом, этот — конкретный провайдер
    сейчас."""
    path = _provider_status_path(output_folder)
    with state_file_lock(path):
        data = (
            json.loads(path.read_text(encoding="utf-8"))
            if path.exists()
            else {}
        )
        entry = data.setdefault(provider, {})
        now = datetime.now(timezone.utc).isoformat()
        if ok:
            entry["last_ok_at"] = now
            entry["last_ok_model"] = model
        else:
            entry["last_error_at"] = now
            entry["last_error_model"] = model
            entry["last_error_kind"] = (
                _classify_error(error) if error else "error"
            )
        # Последние 20 звонков этого провайдера — для мини-спарклайна
        # на дашборде, не для аналитики: тот же JSON, что уже пишется
        # на каждый вызов, без отдельного файла.
        history = entry.setdefault("history", [])
        history.append({"ok": ok, "at": now})
        entry["history"] = history[-20:]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data), encoding="utf-8")


def recent_errors(output_folder: Path) -> list[dict]:
    """Кто из нейросетей не ответил последним звонком: [{text, at, source}]."""
    from backend.ai import provider_chain

    path = _provider_status_path(output_folder)
    if not path.exists():
        return []
    out = []
    for name, e in json.loads(path.read_text(encoding="utf-8")).items():
        failed = e.get("last_error_at") or ""
        if failed <= (e.get("last_ok_at") or ""):
            continue
        what = (
            "лимит запросов (429)"
            if e.get("last_error_kind") == "rate_limit"
            else "не отвечает"
        )
        out.append(
            {
                "text": f"{provider_chain.label(name)}: {what}",
                "at": datetime.fromisoformat(failed).timestamp(),
                "source": "",
            }
        )
    return out


class UsageCallback(BaseCallbackHandler):
    """Подвешивается на LLM в get_chat_llm() — считает токены с
    каждого .invoke()/.generate() автоматически, без правки call
    sites, которые сам LLM вызывают."""

    def __init__(self, output_folder: Path, provider: str, model: str):
        self.output_folder = output_folder
        self.provider = provider
        self.model = model

    def on_llm_end(
        self,
        response: LLMResult,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs,
    ) -> None:
        record_llm_result(self.output_folder, ok=True)
        record_provider_status(
            self.output_folder, self.provider, self.model, ok=True
        )
        usage = (response.llm_output or {}).get("token_usage") or {}
        prompt = usage.get("prompt_tokens", 0)
        completion = usage.get("completion_tokens", 0)
        if not prompt and not completion:
            # OpenAI-совместимые клиенты (Groq/OpenAI/DeepSeek/...)
            # кладут счётчик в llm_output["token_usage"] — Gemini
            # (ChatGoogleGenerativeAI) оставляет llm_output пустым
            # ({}) и вместо этого вешает usage_metadata на само
            # сообщение (подтверждено живым вызовом 2026-08-28) —
            # без этого фолбэка каждый успешный вызов через Gemini
            # молча выпадал из .llm_usage.json, создавая иллюзию,
            # что провайдер вообще не срабатывает.
            for generations in response.generations:
                for generation in generations:
                    usage_metadata = getattr(
                        getattr(generation, "message", None),
                        "usage_metadata",
                        None,
                    )
                    if usage_metadata:
                        prompt += usage_metadata.get("input_tokens", 0)
                        completion += usage_metadata.get("output_tokens", 0)
        if prompt or completion:
            record_usage(
                self.output_folder,
                self.provider,
                self.model,
                prompt,
                completion,
            )

    def on_llm_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs,
    ) -> None:
        record_llm_result(self.output_folder, ok=False)
        record_provider_status(
            self.output_folder,
            self.provider,
            self.model,
            ok=False,
            error=error,
        )
        # Ключ не принят или на счёте пусто (401/402/403) — тоже пауза:
        # иначе мёртвый запасной встаёт первым вместо уставшего основного.
        if _classify_error(error) == "rate_limit" or getattr(
            error, "status_code", None
        ) in (401, 402, 403):
            mark_provider_rate_limited(self.provider)
