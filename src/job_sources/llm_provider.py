import contextvars
import threading
from typing import Any, Optional

from langchain_core.language_models import BaseChatModel
from langchain_core.runnables import Runnable
from langchain_core.runnables.fallbacks import RunnableWithFallbacks
from pydantic import SecretStr

from config import LLM_API_URL, LLM_MODEL, LLM_MODEL_TYPE
from src.job_sources.llm_usage import (
    UsageCallback,
    get_output_folder,
    provider_in_cooldown,
)

_provider_override: Optional[str] = None
_model_override: Optional[str] = None
_base_url_override: Optional[str] = None
_fallback_keys: dict = {}
# Per-provider base_url для фолбэк-цепочки — нужен только провайдерам
# без единого статического эндпоинта (Cloudflare Workers AI зашивает
# account_id прямо в URL: .../accounts/{account_id}/ai/v1). Остальные
# провайдеры используют свой дефолтный base_url в _build_llm() и эту
# карту не трогают.
_fallback_base_urls: dict = {}
_fallback_mode: str = "auto"  # "auto" | "free" | "paid"
_fallback_enabled: bool = True
# Порядок запасных провайдеров (Настройки → ИИ → «Запасные»): названные
# идут первыми в этом порядке, остальные с ключами — после, как раньше.
_fallback_order: list = []
# Без явного таймаута зависший (не ответивший, но и не упавший с
# ошибкой) провайдер блокирует поток навсегда: .with_fallbacks()
# переключает на следующего провайдера только по исключению, а
# бесконечное ожидание исключением не является.
_LLM_REQUEST_TIMEOUT: float = 60
LLM_CALL_DEADLINE_SECONDS: float = 180

# ponytail: free/paid + актуальность ID — сверено веб-поиском 2026-08-21
# (свежие модели/цены/депрекейшены меняются быстрее, чем стоит
# перепроверять руками; если провайдер вернёт ошибку "model not
# found", это первое место для проверки). "recommended" — не всегда
# самая сильная модель, а та, что лучше всего подходит под наши
# задачи (оценка вакансии, сопроводительное письмо, разбор резюме —
# короткие структурированные ответы, не многошаговые рассуждения), с
# поправкой на скорость/цену/бесплатный лимit.
PROVIDER_MODELS: dict = {
    "openai": [
        {"id": "gpt-5", "free": False, "recommended": False},
        {"id": "gpt-4o", "free": False, "recommended": False},
        {"id": "gpt-5-mini", "free": False, "recommended": True},
        {"id": "gpt-4o-mini", "free": False, "recommended": False},
        {"id": "gpt-5-nano", "free": False, "recommended": False},
    ],
    # Groq снял llama-3.3-70b-versatile и llama-3.1-8b-instant с
    # бесплатного/developer-тира 2026-08-16 — ниже их официальная
    # замена (console.groq.com/docs/deprecations).
    "groq": [
        {"id": "openai/gpt-oss-120b", "free": True, "recommended": True},
        {
            "id": "meta-llama/llama-4-maverick-17b-128e-instruct",
            "free": True,
            "recommended": False,
        },
        {"id": "openai/gpt-oss-20b", "free": True, "recommended": False},
    ],
    # gemini-2.5-flash отключён для новых аккаунтов (подтверждено
    # живым вызовом 2026-08-22: 404 "no longer available to new
    # users", Google предлагает 3.6-flash) — обновлено на актуальную
    # линейку. 3.6-flash доступен на бесплатном тарифе (~15 RPM/1500
    # RPD, проверено вручную живым ключом). gemini-2.5-flash-lite
    # получил тот же 404 позже (подтверждено живым вызовом
    # 2026-09-02, Google теперь предлагает 3.5-flash-lite) — это и
    # была причина, почему карточка gemini на дашборде вечно красная:
    # эта модель — fallback-кандидат, который пробуется на каждом
    # запросе и гарантированно падает.
    "gemini": [
        {"id": "gemini-3.6-flash", "free": True, "recommended": True},
        {"id": "gemini-3.7-flash", "free": False, "recommended": False},
        {"id": "gemini-3.5-flash-lite", "free": True, "recommended": False},
    ],
    "deepseek": [
        {"id": "deepseek-reasoner", "free": False, "recommended": False},
        {"id": "deepseek-chat", "free": False, "recommended": True},
    ],
    # NVIDIA NIM (build.nvidia.com) — OpenAI-совместимый API, свой
    # отдельный бесплатный тариф от Groq/Gemini (другой провайдер —
    # другой лимит, при исчерпании двух остальных фолбэк дотягивается
    # и досюда).
    "nvidia": [
        {
            "id": "meta/llama-3.3-70b-instruct",
            "free": True,
            "recommended": True,
        },
        {
            "id": "meta/llama-3.1-8b-instruct",
            "free": True,
            "recommended": False,
        },
        {
            "id": "mistralai/mixtral-8x22b-instruct-v0.1",
            "free": True,
            "recommended": False,
        },
    ],
    # OpenRouter — тоже свой отдельный бесплатный пул, модели с
    # суффиксом ":free" в id. ponytail: список сверен живым запросом
    # к openrouter.ai/api/v1/models 2026-08-29 — прошлый список
    # (llama-3.3-70b/deepseek-chat/qwen-2.5-72b) на тот момент уже
    # был снят с бесплатного тира (404 "unavailable for free" живым
    # ключом). Бесплатные модели у OpenRouter меняются часто — при
    # "model not found" сверить актуальный список на
    # openrouter.ai/models?max_price=0 или тем же запросом к API.
    "openrouter": [
        {
            "id": "minimax/minimax-m3:free",
            "free": True,
            "recommended": True,
        },
        {
            "id": "google/gemma-4-31b-it:free",
            "free": True,
            "recommended": False,
        },
        {
            "id": "nvidia/nemotron-3-super-120b-a12b:free",
            "free": True,
            "recommended": False,
        },
    ],
    # Mistral La Plateforme — свой отдельный бесплатный пул (~1 RPS/
    # 500K TPM на "Experiment"-тарифе). ponytail: id моделей сверены
    # живым запросом к api.mistral.ai/v1/models 2026-08-29 (прошлые
    # "ministral-3-8b-latest"/"ministral-3-3b-latest" были выдуманы —
    # реальный формат без второго "3-": ministral-8b-latest/
    # ministral-3b-latest); граница free/paid — по общим знаниям, не
    # подтверждена API (models-эндпоинт её не отдаёт).
    "mistral": [
        {"id": "ministral-8b-latest", "free": True, "recommended": True},
        {"id": "ministral-3b-latest", "free": True, "recommended": False},
        {"id": "mistral-small-latest", "free": False, "recommended": False},
    ],
    # Cohere — OpenAI-совместимый эндпоинт, отдельный лимит trial-
    # ключа (20 RPM, 1000 вызовов/месяц — маленький, но ещё один
    # независимый пул). ponytail: model id и base_url (см. _build_llm)
    # подтверждены живым вызовом 2026-08-29.
    "cohere": [
        {"id": "command-r7b-12-2024", "free": True, "recommended": True},
        {"id": "command-r-plus", "free": False, "recommended": False},
    ],
    # Hugging Face Inference Router — OpenAI-совместимый, кредитный
    # бесплатный тариф ($0.10/мес). ponytail: не подтверждено живым
    # ключом.
    "huggingface": [
        {
            "id": "meta-llama/Llama-3.1-8B-Instruct",
            "free": True,
            "recommended": True,
        },
        {"id": "Qwen/Qwen2.5-7B-Instruct", "free": True, "recommended": False},
        {"id": "microsoft/phi-4", "free": True, "recommended": False},
    ],
    # Ollama Cloud (ollama.com, аккаунт + API-ключ) — отдельный от
    # локального "ollama" ниже провайдер: те же модельные веса, но
    # хостятся у Ollama, а не на машине пользователя. ponytail: не
    # подтверждено живым ключом.
    "ollama_cloud": [
        {"id": "gpt-oss:120b", "free": True, "recommended": True},
        {"id": "gpt-oss:20b", "free": True, "recommended": False},
        {"id": "deepseek-v4-flash", "free": True, "recommended": False},
    ],
    # LLM7.io — анонимный бесплатный шлюз без обязательной
    # регистрации (10 RPM/60 запросов в час без ключа, больше — с
    # бесплатным токеном с token.llm7.io). ponytail: id сверены
    # живым запросом к api.llm7.io/v1/models 2026-08-29 — прежний
    # "gpt-oss:20b" отдавал 400 "currently unavailable", а
    # "mistral-nemo-instruct-2407" был неверного регистра (у них
    # camelCase: mistral-Nemo-Instruct-2407, id регистрозависимые).
    # deepseek-v4-flash в их каталоге тоже есть, но отдал 402
    # "insufficient balance" на бесплатном токене — не free вопреки
    # листингу, поэтому не включён.
    "llm7": [
        {"id": "gpt-oss", "free": True, "recommended": True},
        {
            "id": "mistral-Nemo-Instruct-2407",
            "free": True,
            "recommended": False,
        },
    ],
    # Cloudflare Workers AI — свой отдельный бесплатный пул (~10 000
    # "neurons"/день, возобновляется каждый день), но в отличие от
    # остальных провайдеров у него нет одного статического эндпоинта:
    # base_url обязательно содержит account_id пользователя
    # (.../accounts/{account_id}/ai/v1) — задаётся отдельно через
    # llm_provider_base_urls.cloudflare в secrets.yaml (см.
    # set_fallback_base_urls), не через PROVIDER_MODELS. ponytail: все
    # 3 id подтверждены живым вызовом 2026-08-29 (реальный аккаунт) —
    # "@cf/meta/llama-3.1-8b-instruct" (без -fp8) на тот момент уже
    # был снят (410 "deprecated on 2026-05-30"), заменён на рабочий
    # -fp8 вариант; список моделей у Cloudflare меняется, при "model
    # not found"/410 сверить /ai/models/search или
    # developers.cloudflare.com/workers-ai/models/.
    "cloudflare": [
        {
            "id": "@cf/openai/gpt-oss-120b",
            "free": True,
            "recommended": True,
        },
        {
            "id": "@cf/meta/llama-3.1-8b-instruct-fp8",
            "free": True,
            "recommended": False,
        },
        {
            "id": "@cf/google/gemma-4-26b-a4b-it",
            "free": True,
            "recommended": False,
        },
    ],
    # Vercel AI Gateway — не классический "бесплатный тир", а $5
    # кредитов, которые реально обновляются каждые 30 дней бессрочно
    # (подтверждено документацией/статьями 2026-08-29), пока не
    # привязана платная карта — в отличие от разовых trial-кредитов у
    # других шлюзов, это честно продлевающийся пул. OpenAI-
    # совместимый, base_url подтверждён по офф. документации
    # vercel.com/docs/ai-gateway. ponytail: id моделей ниже — по
    # общим знаниям (дешёвые/открытые, чтобы дольше хватало $5), не
    # подтверждено живым ключом.
    "vercel": [
        {
            "id": "meta/llama-3.3-70b-instruct",
            "free": True,
            "recommended": True,
        },
        {
            "id": "google/gemini-3.6-flash",
            "free": True,
            "recommended": False,
        },
        {
            "id": "deepseek/deepseek-chat",
            "free": True,
            "recommended": False,
        },
    ],
    "ollama": [
        {"id": "llama3.1", "free": True, "recommended": True},
        {"id": "qwen2.5", "free": True, "recommended": False},
        {"id": "mistral", "free": True, "recommended": False},
        {"id": "phi3", "free": True, "recommended": False},
    ],
}


def set_provider_override(
    provider: Optional[str],
    model: Optional[str] = None,
    base_url: Optional[str] = None,
) -> None:
    """Переопределяет провайдера/модель LLM на весь процесс — вызывается
    один раз при старте (main()/AppContext.reload_config) из блока
    llm: в work_preferences.yaml (дашборд: иконки провайдера в
    настройках), тем же приёмом, что _output_folder в llm_usage.py.
    provider=None сбрасывает override — возврат к
    config.LLM_MODEL_TYPE по умолчанию."""
    global _provider_override, _model_override, _base_url_override
    _provider_override = provider
    _model_override = model
    _base_url_override = base_url


def set_fallback_keys(keys: Optional[dict]) -> None:
    """Ключи остальных настроенных провайдеров (secrets.yaml:
    llm_api_keys.<provider>), кроме активного — вызывается один раз
    при старте вместе с set_provider_override(), тем же приёмом.
    get_chat_llm() оборачивает основную модель в них через
    .with_fallbacks(): 429/insufficient_quota от одного провайдера
    не блокирует прогон на минуты ретраями, а сразу уходит на
    следующий настроенный ключ. См. set_fallback_mode() — бесплатная
    и платная цепочки не смешиваются, а выбираются отдельно."""
    global _fallback_keys
    _fallback_keys = dict(keys or {})


def set_fallback_base_urls(base_urls: Optional[dict]) -> None:
    """secrets.yaml: llm_provider_base_urls.<provider> — только для
    провайдеров без единого статического эндпоинта (сейчас — только
    Cloudflare Workers AI, чей URL несёт account_id пользователя).
    Вызывается тем же приёмом и в тех же местах, что
    set_fallback_keys(). Провайдеры не из этой карты используют свой
    дефолтный base_url из _build_llm()."""
    global _fallback_base_urls
    _fallback_base_urls = dict(base_urls or {})


def set_fallback_mode(mode: Optional[str]) -> None:
    """ "free" — в фолбэк идут только бесплатные модели настроенных
    провайдеров (переключение никогда не начнёт неожиданно тратить
    деньги); "paid" — только платные; "auto" (по умолчанию) — все
    настроенные провайдеры, бесплатные впереди платных. Задаётся
    через llm.mode в work_preferences.yaml (дашборд — рядом с
    выбором провайдера), тем же приёмом, что set_provider_override()."""
    global _fallback_mode
    _fallback_mode = mode or "auto"


def set_fallback_enabled(enabled: Optional[bool]) -> None:
    """False — использовать строго один выбранный провайдер, без
    переключения на другие ключи из secrets.yaml при ошибке/лимите
    (то, что ключа у другого провайдера вовсе нет, и так само по
    себе исключает его из цепочки — этот флаг про другой случай:
    пользователь явно не хочет уходить с выбранного провайдера, даже
    если ключ другого настроен). По умолчанию True — прежнее
    поведение. Задаётся через llm.fallback_enabled в
    work_preferences.yaml (дашборд — рядом с выбором провайдера)."""
    global _fallback_enabled
    _fallback_enabled = True if enabled is None else bool(enabled)


def set_fallback_order(order: Optional[list]) -> None:
    """Порядок запасных провайдеров; пусто — порядок по режиму (как раньше)."""
    global _fallback_order
    _fallback_order = [str(p) for p in (order or [])]


def _recommended_model(provider: str) -> Optional[dict]:
    models = PROVIDER_MODELS.get(provider) or []
    return next((m for m in models if m.get("recommended")), None) or (
        models[0] if models else None
    )


def _default_model_id(provider: str) -> str:
    """Всегда возвращает id модели — тонкая обёртка над
    _recommended_model() для мест, которым нужна именно строка, а не
    Optional[dict] (пустая строка недостижима на практике: 5
    провайдеров ниже все со своим непустым списком в PROVIDER_MODELS,
    но mypy этого не знает статически)."""
    model = _recommended_model(provider)
    return model["id"] if model else ""


def _build_llm(
    provider: str,
    api_key: str,
    model: Optional[str],
    base_url: Optional[str],
    temperature: float,
) -> tuple[BaseChatModel, str]:
    """Провайдер-специфичное создание chat-модели — вынесено из
    get_chat_llm(), чтобы одна и та же логика строила и основную
    модель, и каждый фолбэк в _build_fallback_llms(). Модель по
    умолчанию берётся из PROVIDER_MODELS (_recommended_model), а не
    захардкожена по месту — иначе дефолт и таблица PROVIDER_MODELS
    расходятся при обновлении одного без другого (так уже было с
    gemini-2.5-flash, снятым с публичного доступа — см. комментарий
    там). max_retries=0 — подтверждено живым прогоном: SDK-клиенты
    сами ретраят 429 с backoff по 10-30с ПЕРЕД тем, как исключение
    дойдёт до .with_fallbacks(), из-за чего переключение на другого
    провайдера ждало минуты вместо секунд."""
    if provider == "groq":
        from langchain_groq import ChatGroq

        resolved_model = model or _default_model_id(provider)
        return (
            ChatGroq(
                model=resolved_model,
                api_key=SecretStr(api_key),
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatGoogleGenerativeAI(
                model=resolved_model,
                google_api_key=SecretStr(api_key),
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
                # gRPC-транспорт по умолчанию вешается намертво (>60 с даже
                # на «ответь одним словом», timeout его не прерывает) —
                # 2026-11-01 ели весь общий дедлайн вызова; REST отвечает
                # сразу, на тех же моделях и ключе.
                transport="rest",
            ),
            resolved_model,
        )
    if provider == "deepseek":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://api.deepseek.com",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "nvidia":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://integrate.api.nvidia.com/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "openrouter":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://openrouter.ai/api/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "mistral":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://api.mistral.ai/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "cohere":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://api.cohere.ai/compatibility/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "huggingface":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://router.huggingface.co/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "ollama_cloud":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://ollama.com/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "llm7":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://api.llm7.io/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "cloudflare":
        from langchain_openai import ChatOpenAI

        if not base_url:
            # Нет статического дефолта — account_id обязателен в
            # URL, угадать/захардкодить нечего. Явная ошибка вместо
            # тихого похода на api.openai.com с чужим ключом.
            raise ValueError(
                "cloudflare requires base_url "
                "(llm_provider_base_urls.cloudflare in secrets.yaml)"
            )
        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url,
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "vercel":
        from langchain_openai import ChatOpenAI

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOpenAI(
                model=resolved_model,
                api_key=SecretStr(api_key),
                base_url=base_url or "https://ai-gateway.vercel.sh/v1",
                temperature=temperature,
                max_retries=0,
                timeout=_LLM_REQUEST_TIMEOUT,
            ),
            resolved_model,
        )
    if provider == "ollama":
        from langchain_ollama import ChatOllama

        resolved_model = model or _default_model_id(provider)
        return (
            ChatOllama(
                model=resolved_model,
                base_url=base_url,
                temperature=temperature,
                client_kwargs={"timeout": _LLM_REQUEST_TIMEOUT},
            ),
            resolved_model,
        )
    from langchain_openai import ChatOpenAI

    resolved_model = model or _default_model_id("openai")
    return (
        ChatOpenAI(
            model=resolved_model,
            api_key=SecretStr(api_key),
            temperature=temperature,
            max_retries=0,
            timeout=_LLM_REQUEST_TIMEOUT,
        ),
        resolved_model,
    )


def _fallback_models(provider: str) -> list[dict]:
    """Модели провайдера, отфильтрованные под _fallback_mode — в
    "auto" бесплатные впереди платных (внутри провайдера), не только
    между провайдерами. Раньше фолбэк брал ровно одну (recommended)
    модель на провайдера — при 429 конкретно на неё (лимиты у Groq
    считаются per-model, не per-account, см. TPM-ошибку на
    openai/gpt-oss-120b) цепочка сразу прыгала на другого провайдера,
    хотя у того же провайдера были ещё свободные бесплатные модели."""
    models = PROVIDER_MODELS.get(provider) or []
    if _fallback_mode == "free":
        return [m for m in models if m.get("free")]
    if _fallback_mode == "paid":
        return [m for m in models if not m.get("free")]
    return sorted(models, key=lambda m: not m.get("free", False))


def _build_fallback_llms(
    exclude_provider: str, temperature: float
) -> list[BaseChatModel]:
    if not _fallback_enabled:
        return []
    others = [p for p in _fallback_keys if p != exclude_provider]
    others = [p for p in others if _fallback_models(p)]

    if _fallback_mode == "auto":
        others.sort(
            key=lambda p: not (_recommended_model(p) or {}).get("free", False)
        )
    if _fallback_order:
        # sort стабильный: не названные в списке сохраняют порядок режима.
        rank = {p: i for i, p in enumerate(_fallback_order)}
        others.sort(key=lambda p: rank.get(p, len(rank)))

    fallbacks = []
    for provider in others:
        api_key = _fallback_keys.get(provider)
        if not api_key:
            continue
        base_url = _fallback_base_urls.get(provider)
        for model_entry in _fallback_models(provider):
            try:
                llm, resolved_model = _build_llm(
                    provider, api_key, model_entry["id"], base_url, temperature
                )
            except Exception:
                continue
            output_folder = get_output_folder()
            if output_folder is not None:
                llm.callbacks = [
                    UsageCallback(output_folder, provider, resolved_model)
                ]
            fallbacks.append(llm)
    return fallbacks


class _ChatModelWithFallbacks(RunnableWithFallbacks):
    """RunnableWithFallbacks.__getattr__ (общий Runnable-прокси)
    падает на Python 3.9 при вызове with_structured_output()
    (job_fit.py:score_job_fit): typing.get_type_hints() внутри
    _returns_runnable() не резолвит синтаксис "X | Y" в тайп-хинтах
    свежего langchain-core на 3.9 — подтверждено живым падением
    (TypeError: unsupported operand type(s) for |). with_structured_
    output переопределён здесь вручную в обход этой генерик-проверки:
    применяет её к основной модели и к каждому фолбэку, оборачивая
    результат в новый экземпляр того же класса."""

    def invoke(self, input, config=None, **kwargs):
        """Общий срок на весь вызов со всеми фолбэками. timeout=60 у
        клиентов — на одно сетевое чтение, а не на запрос: 1.11 ход
        Wellfound 25+ минут висел в одном вызове, пока Groq/OpenAI/Gemini
        отказывали, и остальные площадки ждали.
        ponytail: зависший поток не убить — он доживает в фоне (daemon),
        вызывающий код получает TimeoutError и идёт дальше."""
        box: dict = {}
        context = contextvars.copy_context()

        def run() -> None:
            try:
                box["value"] = context.run(
                    super_invoke, input, config, **kwargs
                )
            except BaseException as error:
                box["error"] = error

        super_invoke = super().invoke
        thread = threading.Thread(target=run, daemon=True)
        thread.start()
        thread.join(LLM_CALL_DEADLINE_SECONDS)
        if thread.is_alive():
            raise TimeoutError(
                f"ИИ не ответил за {LLM_CALL_DEADLINE_SECONDS:.0f} с "
                "(все провайдеры)"
            )
        if "error" in box:
            raise box["error"]
        return box["value"]

    def with_structured_output(self, *args, **kwargs):
        return _ChatModelWithFallbacks(
            runnable=self.runnable.with_structured_output(*args, **kwargs),
            fallbacks=[
                f.with_structured_output(*args, **kwargs)
                for f in self.fallbacks
            ],
            exceptions_to_handle=self.exceptions_to_handle,
            exception_key=self.exception_key,
        )


def get_active_provider() -> str:
    """Провайдер, который реально используется сейчас — тот же
    приоритет, что get_chat_llm() применяет к своему provider-
    аргументу, без явного per-call override. Используется для
    выбора, каким сохранённым ключом (llm_api_keys.<provider> в
    secrets.yaml) резолвить llm_api_key при старте/reload."""
    return _provider_override or LLM_MODEL_TYPE


def _provider_of(llm: Any) -> str:
    """Провайдер модели по UsageCallback (его вешает get_chat_llm);
    пусто — неизвестен (например, без папки результатов в тестах)."""
    for callback in getattr(llm, "callbacks", None) or []:
        provider = getattr(callback, "provider", "")
        if provider:
            return str(provider)
    return ""


def _prefer_available(llm: Any, fallbacks: list[Any]) -> tuple[Any, list[Any]]:
    """Если основной провайдер недавно отказал по лимиту (пауза в
    llm_usage), первым ставим запасного, чей провайдер не на паузе, а
    основной уходит в конец цепочки: вызовы не упираются каждый раз в тот
    же 429. Провайдера не опознали или запасных нет — без изменений."""
    primary = _provider_of(llm)
    if not (primary and fallbacks and provider_in_cooldown(primary)):
        return llm, fallbacks
    for index, candidate in enumerate(fallbacks):
        provider = _provider_of(candidate)
        if provider and not provider_in_cooldown(provider):
            rest = fallbacks[:index] + fallbacks[index + 1 :]
            return candidate, rest + [llm]
    return llm, fallbacks


def get_chat_llm(
    api_key: str,
    provider: Optional[str] = None,
    model: Optional[str] = None,
    temperature: float = 0,
    base_url: Optional[str] = None,
) -> Runnable:
    """Единая точка создания chat-LLM вместо ChatOpenAI(...),
    захардкоженного в 8 разных местах. Провайдер/модель/base_url:
    явный аргумент > set_provider_override() (дашборд) >
    config.LLM_MODEL_TYPE/LLM_MODEL/LLM_API_URL (дефолт из файла).
    Модель/base_url из config.py используются только когда
    итоговый провайдер совпадает с config.LLM_MODEL_TYPE — иначе
    переключение провайдера без явной модели протекало бы моделью
    другого провайдера (например gpt-4o-mini в запрос к Groq).
    Импорты провайдер-специфичных пакетов — внутри веток, чтобы
    пользователь ставил только то, чем реально пользуется (см.
    requirements.txt/GUIDE.md)."""
    resolved_provider = provider or _provider_override or LLM_MODEL_TYPE
    is_config_default = resolved_provider == LLM_MODEL_TYPE
    if model is None:
        model = _model_override or (LLM_MODEL if is_config_default else None)
    if base_url is None:
        base_url = _base_url_override or (
            LLM_API_URL or None if is_config_default else None
        )
    if resolved_provider not in PROVIDER_MODELS:
        resolved_provider = "openai"
    provider = resolved_provider
    try:
        llm, resolved_model = _build_llm(
            provider, api_key, model, base_url, temperature
        )
    except Exception:
        # Основной провайдер выбран, но его сборка падает ещё до
        # первого запроса (например не установлен langchain-groq) —
        # такое исключение летит мимо RunnableWithFallbacks (она
        # оборачивает только invoke, не конструирование) и раньше
        # ронял весь прогон источника, даже когда рабочие фолбэки
        # были настроены. _build_fallback_llms() уже собирает
        # фолбэки безопасно (глотает ошибку каждого кандидата) —
        # переиспользуем её и берём первый рабочий как основную
        # модель вместо недоступного провайдера.
        fallbacks = _build_fallback_llms(provider, temperature)
        if not fallbacks:
            raise
        llm = fallbacks.pop(0)
    else:
        output_folder = get_output_folder()
        if output_folder is not None:
            llm.callbacks = [
                UsageCallback(output_folder, provider, resolved_model)
            ]
        fallbacks = _build_fallback_llms(provider, temperature)

    llm, fallbacks = _prefer_available(llm, fallbacks)
    result: Runnable = llm
    if fallbacks:
        result = _ChatModelWithFallbacks(runnable=llm, fallbacks=fallbacks)
    return result
