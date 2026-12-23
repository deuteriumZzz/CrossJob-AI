"""Секция [openai] в config.toml — из неё hh-applicant-tool берёт ИИ."""

from __future__ import annotations

import json
import re
import time
import tomllib
from datetime import date
from pathlib import Path
from typing import Any

import requests
from hh_applicant_tool.operations import apply_vacancies, reply_chats
import tomli_w

from src.libs.resume_and_cover_builder.anti_ai_rules import ANTI_AI_STRUCTURE_RU

# Анкеты и формы из чатов собирает наш агент на доску «Анкеты», поэтому
# вместо заводского «нет времени» обещаем заполнить. Подменяем в модуле:
# его run() берёт промпт по умолчанию из этого имени.
reply_chats.DEFAULT_SYSTEM_PROMPT = reply_chats.DEFAULT_SYSTEM_PROMPT.replace(
    "ответь, что у тебя нет времени на это.",
    "ответь, что заполнишь в ближайшее время.",
)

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


def load(config_dir: Path) -> dict[str, Any]:
    """Секция [openai.default] для hh-applicant-tool: основная сеть цепочки.
    Пусто — ИИ не настроен."""
    state = _load_state(config_dir)
    if not state["chain"]:
        return {}
    name = state["chain"][0]
    base_url, model = PROVIDERS[name]
    result: dict[str, Any] = {
        "base_url": base_url,
        "api_key": state["keys"][name],
        "model": model,
        "timeout": 30,
    }
    if state.get("proxy"):
        result["proxy_url"] = state["proxy"]
    return result


# Пять сетей в настройках hh — у каждой фиксированная модель (руками её
# не выбирают: интерфейс узнаёт сеть по ключу). base_url — OpenAI-
# совместимый эндпоинт, каким его видит hh-applicant-tool.
# Groq: прежняя llama-3.3-70b-versatile снята с бесплатного тира, рабочая
# замена — openai/gpt-oss-120b (см. llm_provider.PROVIDER_MODELS).
PROVIDERS = {
    "claude": ("https://api.anthropic.com/v1", "claude-haiku-5-5"),
    "openai": ("https://api.openai.com/v1", "gpt-6-luna"),
    "gemini": (BASE_URL, MODEL),
    "deepseek": ("https://api.deepseek.com/v1", "deepseek-chat"),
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
    return f"{label}: ошибка {status}"

LETTER_PROMPT = """Ты пишешь сопроводительное письмо к отклику на вакансию от первого лица, на русском.
- 3-6 простых предложений, без канцелярита и вступлений вроде «меня заинтересовала ваша вакансия».
- Пиши только о совпадениях с требованиями и ничего не выдумывай: только факты из резюме и анкеты.
- Ссылки и контакты не упоминай и не обещай: они добавятся к письму сами.
- Если пол кандидата не виден из резюме, не используй формы прошедшего времени с родом.
- Только обычный дефис, без длинного тире.
- Без markdown, темы письма, подписи и плейсхолдеров.
- Если вакансия просит вставить в письмо слово или фразу, вставь дословно.
Верни только текст письма."""

# Три стиля письма — тот же набор, что у откликов на других площадках
# (src/libs/resume_and_cover_builder/letter_styles.py: memorable/neutral/
# classic), но под правила hh: короткое письмо в поле отклика, без
# подписи. Стиль задаёт структуру и чем письмо цепляет, тон — манеру;
# поэтому правила про приветствие и про молчание о пробелах живут здесь,
# а не в общем LETTER_PROMPT.
LETTER_STYLES = {
    "memorable": (
        "Стиль — запоминающийся (высокая конверсия на приглашения).\n"
        "- Начни с конкретной задачи, которая сейчас стоит у команды, и сразу покажи результатом из резюме, что ты её уже решал.\n"
        "- Если против главного требования вакансии у кандидата есть пробел, назови его сам и переосмысли: чем компенсируешь. В этом стиле о пробеле говорить нужно, в остальных — нет.\n"
        "- Дежурных концовок вроде «буду рад обсудить» не пиши."
    ),
    "neutral": (
        "Стиль — нейтральный (средняя конверсия).\n"
        "- Уверенное совпадение: одна фраза о задаче, 2-3 конкретных факта из резюме с цифрами, короткая причина интереса именно к этой компании.\n"
        "- О пробелах молчи, слабые места не признавай.\n"
        "- Дежурных концовок вроде «буду рад обсудить» не пиши."
    ),
    "classic": (
        "Стиль — классический (привычное деловое письмо).\n"
        "- Начни с «Здравствуйте!» и одного предложения, на какую вакансию откликаешься.\n"
        "- Дальше опыт и навыки под требования вакансии, коротко — почему интересна именно эта компания.\n"
        "- Закончи вежливой готовностью обсудить детали: в этом стиле такая концовка ожидаема, а не штамп.\n"
        "- О пробелах молчи."
    ),
}
LETTER_STYLE_LABELS = {
    "memorable": "Запоминающийся",
    "neutral": "Нейтральный",
    "classic": "Классический",
}
LETTER_STYLE_HINTS = {
    "memorable": "задача и результат, пробел назван и переосмыслен",
    "neutral": "уверенное совпадение с требованиями, без риска",
    "classic": "приветствие, опыт, вежливое завершение",
}
# Нейтральный по умолчанию: он повторяет прежнее поведение писем
# (уверенное совпадение, без разговора о пробелах), поэтому обновление
# не меняет уже настроенные отклики само по себе.
DEFAULT_LETTER_STYLE = "neutral"

_HUMAN_RULES = (
    ANTI_AI_STRUCTURE_RU.replace(" Приветствие и подпись в письме уместны.", "")
    .strip()
    .replace("%", "%%")
)

_TONES = {
    "business": "Тон деловой.",
    "natural": "Тон деловой и естественный.",
    "lively": "Тон живой и простой, без официоза.",
}

_ROAST_PROMPT = """Ты жёсткий, но полезный рекрутер. Разбери резюме на русском: без оскорблений и лести.
1. Приговор в одной фразе.
2. До 6 слабых мест: цитата из резюме, почему это плохо, как переписать.
3. Что сделать в первую очередь.
Не выдумывай фактов и цифр: где цифры нет, попроси кандидата её назвать. Без markdown-разметки."""


def provider(config: dict[str, str]) -> str:
    url = config.get("base_url", BASE_URL)
    return next((k for k, v in PROVIDERS.items() if v[0] == url), "gemini")


def _state_path(config_dir: Path) -> Path:
    return config_dir / "ai.json"


def _load_state(config_dir: Path) -> dict[str, Any]:
    """Цепочка сетей и их ключи. Старый конфиг (один ключ в
    config.toml [openai.default]) читается как цепочка из одной сети —
    миграция без ручных действий."""
    path = _state_path(config_dir)
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        keys = {
            k: str(v)
            for k, v in (data.get("keys") or {}).items()
            if k in PROVIDERS and v
        }
        chain = [p for p in (data.get("chain") or []) if p in keys]
        return {"chain": chain, "keys": keys, "proxy": data.get("proxy") or ""}
    default = _read(config_dir).get("openai", {}).get("default") or {}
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
    config_dir.mkdir(parents=True, exist_ok=True)
    path = _state_path(config_dir)
    path.touch(mode=0o600)  # внутри ключи
    data: dict[str, Any] = {"chain": state["chain"], "keys": state["keys"]}
    if state.get("proxy"):
        data["proxy"] = state["proxy"]
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    _sync_default(config_dir, state)


def _sync_default(config_dir: Path, state: dict[str, Any]) -> None:
    """[openai.default] в config.toml — основная сеть цепочки: её читает
    hh-applicant-tool (и наш load())."""
    config = _read(config_dir)
    openai = config.setdefault("openai", {})
    if not state["chain"]:
        openai.pop("default", None)
    else:
        name = state["chain"][0]
        base_url, model = PROVIDERS[name]
        default: dict[str, Any] = {
            "base_url": base_url,
            "api_key": state["keys"][name],
            "model": model,
            "timeout": 30,
        }
        if state.get("proxy"):
            default["proxy_url"] = state["proxy"]
        openai["default"] = default
    _write(config_dir, config)


def status(config_dir: Path) -> dict[str, Any]:
    state = _load_state(config_dir)
    errors = _load_errors(config_dir)
    chain = state["chain"]
    primary = chain[0] if chain else ""
    return {
        "configured": bool(chain),
        "provider": primary,
        "model": PROVIDERS[primary][1] if primary else MODEL,
        "proxy": state.get("proxy") or "",
        "chain": chain,
        "providers": [
            {
                "key": name,
                "label": PROVIDER_LABELS[name],
                "model": PROVIDERS[name][1],
                "note": PROVIDER_NOTES[name],
                "has_key": bool(state["keys"].get(name)),
                "enabled": name in chain,
                "primary": name == primary,
                "last_error": (errors.get(name) or {}).get("text") or "",
            }
            for name in PROVIDER_ORDER
        ],
    }


def _check_key(name: str, api_key: str, proxy: str = "") -> None:
    """Проверка ключа настоящим запросом; бросает _ProviderError."""
    base_url, model = PROVIDERS[name]
    label = PROVIDER_LABELS.get(name, name)
    try:
        response = requests.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "messages": [{"role": "user", "content": "Ответь: да"}],
            },
            timeout=30,
            proxies={"http": proxy, "https": proxy} if proxy else None,
        )
    except requests.RequestException as ex:
        raise _ProviderError(f"{label} не отвечает") from ex
    if response.status_code != 200:
        raise _ProviderError(
            _status_error(label, response.status_code),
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


def set_enabled(config_dir: Path, name: str, enabled: bool) -> None:
    """Включает/выключает сеть в цепочке; ключ при этом остаётся."""
    if name not in PROVIDERS:
        raise ValueError("Неизвестная сеть")
    state = _load_state(config_dir)
    if not state["keys"].get(name):
        raise ValueError("Сначала вставьте ключ этой сети")
    if enabled:
        if name not in state["chain"]:
            state["chain"].append(name)
    elif name in state["chain"]:
        rest = [p for p in state["chain"] if p != name]
        if not rest:
            raise ValueError("Хотя бы одна сеть должна остаться в цепочке")
        state["chain"] = rest
    _save_state(config_dir, state)


def make_primary(config_dir: Path, name: str) -> None:
    state = _load_state(config_dir)
    if name not in state["chain"]:
        raise ValueError("Сеть выключена или без ключа")
    state["chain"] = [name] + [p for p in state["chain"] if p != name]
    _save_state(config_dir, state)


def _post_provider(
    name: str,
    api_key: str,
    messages: list[dict[str, Any]],
    temperature: float,
    max_completion_tokens: int,
    proxy: str,
) -> str:
    base_url, model = PROVIDERS[name]
    label = PROVIDER_LABELS.get(name, name)
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_completion_tokens": max_completion_tokens,
    }
    response = None
    for attempt in range(2):
        try:
            response = requests.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json=payload,
                timeout=REQUEST_TIMEOUT,
                proxies={"http": proxy, "https": proxy} if proxy else None,
            )
        except requests.RequestException as ex:
            raise _ProviderError(f"{label} не отвечает") from ex
        # некоторые OpenAI-совместимые сети знают только max_tokens
        if (
            response.status_code == 400
            and attempt == 0
            and "max_completion_tokens" in response.text
        ):
            payload = {k: v for k, v in payload.items() if k != "max_completion_tokens"}
            continue
        break
    assert response is not None
    if response.status_code != 200:
        raise _ProviderError(
            _status_error(label, response.status_code),
            permanent=response.status_code in (400, 401, 403, 404),
        )
    try:
        content = response.json()["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as ex:
        raise _ProviderError(f"{label}: непонятный ответ") from ex
    if isinstance(content, list):  # некоторые сети отдают ответ частями
        content = "".join(
            str(part.get("text") or "")
            for part in content
            if isinstance(part, dict)
        )
    content = (content or "").strip()
    if not content:
        raise _ProviderError(f"{label}: пустой ответ")
    return content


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
                _say(
                    f"{broken} → ответила "
                    f"{PROVIDER_LABELS.get(name, name)}"
                )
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


# анкета о себе: то, чего в резюме hh обычно нет
PROFILE = {
    "salary": "Ожидаемая зарплата, ₽",
    "relocate": "Готовность к переезду",
    "trips": "Готовность к командировкам",
    "start": "Через сколько готов приступить",
    "english": "Уровень английского",
    "citizenship": "Гражданство и право работать в РФ",
    "city": "Город проживания",
    "years": "Опыт в профессии (без другого опыта)",
    "education": "Профильное образование",
    "reason": "Причина поиска работы",
    "strengths": "Сильные стороны и достижения",
    "about": "Что ещё важно знать обо мне",
}


_WORD = re.compile(r"[a-zа-яё]{4,}")


def _job_months(job: dict[str, Any], today: date) -> int:
    try:
        start = date.fromisoformat(str(job["start"])[:10])
        end = date.fromisoformat(str(job["end"])[:10]) if job.get("end") else today
    except (KeyError, ValueError):
        return 0
    return max(0, (end.year - start.year) * 12 + end.month - start.month)


def profession_months(
    resume: dict[str, Any], today: date | None = None, positions: list[str] | None = None
) -> int:
    """Запасное правило без ИИ — стаж в профессии по местам работы, а не
    total_experience (тот складывает всё подряд). В профессии — место, чья
    должность похожа на искомые должности (без них — на заголовок резюме).
    Профессия любая: ищешь капитаном — считается морской стаж."""
    jobs = resume.get("experience") or []
    if not jobs:
        return int((resume.get("total_experience") or {}).get("months") or 0)
    target = [p for p in positions or [] if str(p).strip()] or [resume.get("title") or ""]
    words = set(_WORD.findall(" ".join(target).lower()))
    today = today or date.today()
    total = 0
    for job in jobs:
        if words & set(_WORD.findall((job.get("position") or "").lower())):
            # ponytail: пересечения мест не вычитаем — у одного человека редки
            total += _job_months(job, today)
    return total


_PROFESSION_PROMPT = (
    "Ты оцениваешь опыт кандидата для конкретной профессии. Верни строго "
    'JSON-объект {"relevant": [номера мест работы]} — только места, где '
    "работа по сути относится к искомой профессии: те же задачи и навыки. "
    "Другая профессия не считается, даже если там пригодились похожие "
    "навыки. Даты не пересчитывай — нужны только номера."
)


def profession(
    config_dir: Path, resume: dict[str, Any], positions: list[str], today: date | None = None
) -> int:
    """Стаж в искомой профессии: ИИ читает места работы резюме и отбирает
    те, что относятся к должностям из «Общих» (месяцы считает код, не
    модель). Ответ кэшируется в profession.json, пока не изменились
    должности или места работы; без ИИ — правило profession_months."""
    jobs = resume.get("experience") or []
    target = [p for p in positions if str(p).strip()] or [resume.get("title") or ""]
    key = json.dumps(
        [target, [[j.get("position"), j.get("start"), j.get("end")] for j in jobs]],
        ensure_ascii=False,
    )
    path = config_dir / "profession.json"
    cache = json.loads(path.read_text("utf-8")) if path.exists() else {}
    if cache.get("key") == key:
        return int(cache["months"])
    today = today or date.today()
    picked = None
    if jobs:
        lines = "\n".join(
            f"{i}. {j.get('position')} — {j.get('company')} "
            f"({j.get('start')} – {j.get('end') or 'сейчас'}): {(j.get('description') or '')[:400]}"
            for i, j in enumerate(jobs)
        )
        try:
            text = ask(config_dir, _PROFESSION_PROMPT, f"Искомая профессия: {', '.join(target)}\n\nМеста работы:\n{lines}")
            data = json.loads(text[text.index("{") : text.rindex("}") + 1])
            picked = sorted({int(i) for i in data.get("relevant") or [] if 0 <= int(i) < len(jobs)})
        except Exception:  # noqa: BLE001 — без нейросети работает правило
            picked = None
    months = (
        sum(_job_months(jobs[i], today) for i in picked)
        if picked is not None
        else profession_months(resume, today, target)
    )
    _sync_profile_years(config_dir, resume, cache.get("text"), months_text(months) if months else "")
    path.write_text(
        json.dumps(
            {"key": key, "months": months, "text": months_text(months) if months else "",
             "by": "ai" if picked is not None else "rule", "positions": target,
             "jobs": [jobs[i].get("position") for i in picked] if picked is not None else None},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return months


def _sync_profile_years(config_dir: Path, resume: dict[str, Any], old_auto: str | None, new: str) -> None:
    """Стаж в анкете бота следует за расчётом, пока его не правили руками:
    пусто, прошлое автозначение или старый общий стаж round(total/12)."""
    saved = load_profile(config_dir)
    current = saved.get("years", "")
    total = (resume.get("total_experience") or {}).get("months")
    auto = {"", old_auto or ""} | ({str(round(total / 12))} if total else set())
    if new and current in auto and current != new:
        save_profile(config_dir, {**saved, "years": new})


def months_text(months: int) -> str:
    """22 → «1 год 10 мес.» — так стаж и уходит в ответы работодателям."""
    years, rest = divmod(int(months), 12)
    word = "год" if years % 10 == 1 and years % 100 != 11 else (
        "года" if years % 10 in (2, 3, 4) and years % 100 not in (12, 13, 14) else "лет"
    )
    parts = ([f"{years} {word}"] if years else []) + ([f"{rest} мес."] if rest else [])
    return " ".join(parts) or "меньше месяца"


def parse_months(text: str) -> int | None:
    """Обратно из анкеты: «1 год 10 мес.», «2 года», «1,5», «6» (лет)."""
    text = str(text or "").lower().replace(",", ".")
    years = re.search(r"(\d+(?:\.\d+)?)\s*(?:год|лет|г\b)", text)
    months = re.search(r"(\d+)\s*мес", text)
    if not years and not months:
        plain = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*", text)
        return round(float(plain.group(1)) * 12) if plain else None
    return round(float(years.group(1)) * 12 if years else 0) + (int(months.group(1)) if months else 0)


def load_profile(config_dir: Path) -> dict[str, str]:
    path = config_dir / "profile.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


LEARNED_MAX = 200


def load_learned(config_dir: Path) -> dict[str, str]:
    """Ответы, которые кандидат сам дал в анкетах работодателей: вопрос → ответ."""
    path = config_dir / "learned_answers.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def learn(config_dir: Path, question: str, answer: str) -> bool:
    """Запоминает ответ кандидата (пустой — забывает) и обновляет промпты.
    True — если что-то поменялось."""
    question, answer = " ".join(question.split())[:400], answer.strip()[:500]
    learned = load_learned(config_dir)
    if not question or learned.get(question, "") == answer:
        return False
    learned.pop(question, None)  # свежий ответ — в конец, старые уходят первыми
    if answer:
        learned[question] = answer
    learned = dict(list(learned.items())[-LEARNED_MAX:])
    config_dir.mkdir(parents=True, exist_ok=True)
    (config_dir / "learned_answers.json").write_text(json.dumps(learned, ensure_ascii=False), encoding="utf-8")
    save_profile(config_dir, load_profile(config_dir))  # промпты ответов в чатах тоже знают новое
    return True


def profile_text(config_dir: Path) -> str:
    saved = load_profile(config_dir)
    lines = [f"- {PROFILE[k]}: {v}" for k, v in saved.items() if v and k in PROFILE]
    text = "\n\nАнкета кандидата, отвечай по ней:\n" + "\n".join(lines) if lines else ""
    learned = load_learned(config_dir)
    if learned:
        text += "\n\nКандидат сам отвечал на такие вопросы анкет (source «learned»):\n" + "\n".join(
            f"- {q}: {a}" for q, a in learned.items())
    return text


def save_profile(config_dir: Path, profile: dict[str, str]) -> None:
    """Тесты работодателей и ответы в чатах берут промпт из конфига."""
    config_dir.mkdir(parents=True, exist_ok=True)
    clean = {k: str(profile.get(k) or "").strip()[:500] for k in PROFILE}
    (config_dir / "profile.json").write_text(
        json.dumps(clean, ensure_ascii=False), encoding="utf-8"
    )
    if not load(config_dir):
        return
    extra = profile_text(config_dir)
    config = _read(config_dir)
    for section, base in (
        ("test_solver", apply_vacancies.DEFAULT_TEST_SYSTEM_PROMPT),
        ("reply_chat", reply_chats.DEFAULT_SYSTEM_PROMPT),
        ("reply_chat_options", reply_chats.DEFAULT_OPTIONS_SYSTEM_PROMPT),
    ):
        target = config["openai"].setdefault(section, {})
        if extra:
            target["system_prompt"] = base + extra
        else:
            target.pop("system_prompt", None)
    _write(config_dir, config)


def set_letters(config_dir: Path, params: dict[str, Any]) -> None:
    """Кто пишет письмо: модель по промпту или ваш текст как есть.

    Собирается слоями, ничего не затирая: заводские правила → стиль
    (структура) → ваш стиль (калибровка манеры) → тон → пожелания →
    анкета. Свой промпт больше не заменяет заводской, а дополняет его.
    """
    config = _read(config_dir)
    # % — служебный символ шаблонов модуля
    own = (params.get("letter_own") or "").strip().replace("%", "%%")
    general = config.setdefault("general", {})
    use_ai = params.get("letter_mode", "ai") == "ai" or not own
    if use_ai:
        general.pop("cover_letter", None)
    else:
        general["cover_letter"] = own
    if load(config_dir):
        style_key = params.get("letter_style") or DEFAULT_LETTER_STYLE
        style = LETTER_STYLES.get(style_key, LETTER_STYLES[DEFAULT_LETTER_STYLE])
        own_style = (params.get("letter_prompt") or "").strip()
        notes = (params.get("letter_notes") or "").strip()
        tone = _TONES.get(params.get("letter_tone", ""), _TONES["natural"])
        parts = [LETTER_PROMPT, style]
        if own_style:
            parts.append(
                "Стиль и голос кандидата (важнее манеры выше; факты, объём"
                f" и правила не меняет):\n{own_style}"
            )
        parts.append(tone)
        if notes:
            parts.append(f"Пожелания кандидата: {notes}")
        # те же правила «как человек», что у остальных площадок; подпись
        # на hh не нужна — имя показывает сам отклик
        parts.append(_HUMAN_RULES)
        section = config["openai"].setdefault("cover_letter", {})
        section["enabled"] = use_ai
        section["system_prompt"] = "\n\n".join(parts) + profile_text(config_dir)
    _write(config_dir, config)


def set_chat_texts(config_dir: Path, farewell: str, bump: str) -> None:
    """Тексты reply-chats модуля: прощание при отказе и пожелания к
    напоминанию о себе (дописываются к его шаблону). Пусто — как в модуле."""
    config = _read(config_dir)
    general = config.setdefault("general", {})
    farewell, bump = farewell.strip(), bump.strip().replace("%", "%%")
    if farewell:
        general["reply_chat_farewell_message"] = farewell
    else:
        general.pop("reply_chat_farewell_message", None)
    if bump:
        general["reply_chat_bump_prompt"] = (
            reply_chats.DEFAULT_BUMP_PROMPT + f"\nПожелания кандидата: {bump}"
        )
    else:
        general.pop("reply_chat_bump_prompt", None)
    _write(config_dir, config)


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
        raise ValueError(f"Модель не ответила, попробуйте ещё раз ({ex})") from ex


def resume_text(resume: dict[str, Any]) -> str:
    """Имя, контакты и фото в модель не уходят."""
    # без даты модель принимает свежий опыт за «будущее»
    lines = [f"Сегодня {date.today():%d.%m.%Y}"]
    lines.append(f"Должность: {resume.get('title') or ''}")
    lines.append("Навыки: " + ", ".join(resume.get("skill_set") or []))
    lines.append(f"О себе: {resume.get('skills') or ''}")
    for job in resume.get("experience") or []:
        lines.append(
            f"{job.get('position')} в {job.get('company')} "
            f"({job.get('start')} - {job.get('end') or 'сейчас'}): "
            f"{job.get('description') or ''}"
        )
    return "\n".join(lines)


def letter_context(description: str, resume: dict[str, Any]) -> str:
    """Без этого модель пишет письмо по одним названиям и выдумывает."""
    text = (
        f"\n\nТекст вакансии:\n{description[:3000]}"
        f"\n\nМоё резюме:\n{resume_text(resume)[:3000]}"
    )
    # это кусок шаблона модуля: % и {a|b} в нём служебные
    return text.replace("%", "%%").replace("{", "(").replace("}", ")")


def preview_letter(
    config_dir: Path,
    params: dict[str, Any],
    vacancy: dict[str, Any],
    resume: dict[str, Any],
) -> str:
    """Письмо, какое ушло бы на эту вакансию, — никуда не отправляется."""
    set_letters(config_dir, params)
    contacts = (params.get("letter_contacts") or "").strip()
    links = links_for(
        params.get("letter_links", ""),
        f"{vacancy.get('name', '')} {vacancy.get('description', '')}",
    )
    contacts = "\n".join(x for x in (contacts, links) if x)
    own = (params.get("letter_own") or "").strip()
    if params.get("letter_mode") == "own" and own:
        letter = own
    else:
        description = apply_vacancies.strip_tags(vacancy.get("description") or "")
        letter = ask(
            config_dir,
            _read(config_dir)["openai"]["cover_letter"]["system_prompt"],
            f"Вакансия: {vacancy.get('name') or ''}"
            + letter_context(description, resume).replace("%%", "%"),
        )
    return f"{letter}\n\n{contacts}" if contacts else letter


def roast(config_dir: Path, resume: dict[str, Any]) -> str:
    return ask(config_dir, _ROAST_PROMPT, resume_text(resume))


_QUESTIONS_PROMPT = (
    "Ты карьерный консультант. Задай кандидату вопросы по каждому месту "
    "работы, ответы на которые усилят резюме: цифры, результаты, стек, личная "
    "роль. От 8 до 20 вопросов. Каждый вопрос с новой строки, без нумерации "
    "и разметки."
)
_REWRITE_PROMPT = (
    "Перепиши резюме на русском: раздел «О себе» и описание каждого места "
    "работы. Используй только факты из резюме и ответов кандидата, ничего "
    "не выдумывай. Без markdown-разметки."
)
_CHECK_PROMPT = (
    "Ты проверяешь переписанное резюме по источнику. Убери всё, чего нет в "
    "источнике: технологии, роли, результаты, цифры. Верни только "
    "исправленный текст без пояснений."
)


def questions(config_dir: Path, resume: dict[str, Any]) -> list[str]:
    text = ask(config_dir, _QUESTIONS_PROMPT, resume_text(resume))
    lines = [line.strip("-• ") for line in text.splitlines()]
    return [line for line in lines if line][:20]


def invented(text: str, source: str) -> list[str]:
    """Числа, которых нет ни в резюме, ни в ответах."""
    known = set(re.findall(r"\d+", source))
    return [n for n in dict.fromkeys(re.findall(r"\d+", text)) if n not in known]


def rewrite(
    config_dir: Path,
    resume: dict[str, Any],
    answers: str,
    vacancy: str = "",
) -> dict[str, Any]:
    """Переписывает и отдельным проходом сверяет факты с источником."""
    source = f"{resume_text(resume)}\n\nОтветы кандидата:\n{answers}"
    prompt = _REWRITE_PROMPT
    if vacancy:
        prompt += (
            " Подними наверх то, что нужно этой вакансии, но не приписывай "
            "кандидату её требования.\nВакансия:\n" + vacancy[:3000]
        )
    draft = ask(config_dir, prompt, source)
    text = ask(config_dir, _CHECK_PROMPT, f"Источник:\n{source}\n\nТекст:\n{draft}")
    return {"text": text, "check": invented(text, source)}


def links_for(links: str, vacancy_text: str) -> str:
    """Строки «название | ссылка | слова»: без слов — к каждому отклику."""
    found, haystack = [], vacancy_text.lower()
    for line in (links or "").splitlines():
        parts = [p.strip() for p in line.split("|")]
        if len(parts) < 2 or not parts[1].startswith("https://"):
            continue
        words = [w.strip().lower() for w in "".join(parts[2:]).split(",")]
        words = [w for w in words if w]
        if not words or any(w in haystack for w in words):
            found.append(f"{parts[0]}: {parts[1]}")
    return "\n".join(found)


def save(
    config_dir: Path,
    api_key: str,
    model: str = "",
    name: str = "gemini",
    proxy: str = "",
) -> str:
    """Совместимость со старым вызовом: ключ выбранной сети в цепочку."""
    return connect(config_dir, api_key, name if name in PROVIDERS else None, proxy)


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
    # свои правила из «Общих» — по строке на правило
    rules += [r.strip() for r in str(params.get("common_rules") or "").splitlines() if r.strip()]
    if (params.get("rule_text") or "").strip():
        rules.append(params["rule_text"].strip())
    # «Отвечай одним словом» из промпта модуля заменяем форматом с процентом.
    base = base.replace("Отвечай одним словом: «да» или «нет».", "").strip()
    system = (
        f"{base} {strict} Отвечай так: «да, NN» или «нет, NN — причина в "
        "несколько слов». NN — целое число от 0 до 100: насколько кандидат "
        "подходит вакансии (0 — совсем не подходит, 100 — идеально)."
    )
    if rules:
        system += "\nОтвечай «нет», если нарушено правило:\n- "
        system += "\n- ".join(rules)
    config = _read(config_dir)
    config["openai"].setdefault("vacancy_filter", {})["system_prompt"] = system
    _write(config_dir, config)
    return True


def autofill(config_dir: Path, resume: dict[str, Any]) -> dict[str, Any]:
    """Анкета и поисковые запросы из резюме hh. Заполняет только пустые поля."""
    name = lambda x: (x or {}).get("name") or ""  # noqa: E731
    found: dict[str, str] = {}
    if (resume.get("salary") or {}).get("amount"):
        found["salary"] = str(resume["salary"]["amount"])
    reloc = (resume.get("relocation") or {}).get("type") or {}
    if reloc.get("id"):
        found["relocate"] = "Да" if reloc["id"] != "no_relocation" else "Нет"
    trip = (resume.get("business_trip_readiness") or {}).get("id")
    if trip:
        found["trips"] = {"ready": "Да", "never": "Нет"}.get(trip, "Иногда")
    for lang in resume.get("language") or []:
        if (lang.get("id") or "").lower() == "eng":
            found["english"] = name(lang.get("level"))
    if resume.get("citizenship"):
        found["citizenship"] = name(resume["citizenship"][0])
    if name(resume.get("area")):
        found["city"] = name(resume["area"])
    months = profession_months(resume)
    if months:
        found["years"] = months_text(months)
    if name(resume.get("education", {}).get("level")):
        found["education"] = name(resume["education"]["level"])
    queries = [resume["title"]] if resume.get("title") else []
    try:
        text = ask(
            config_dir,
            "Верни строго JSON-объект с ключами reason, strengths, about "
            "(по 1-2 предложения от первого лица, только факты из резюме, "
            "пустая строка если фактов нет) и queries (до 4 коротких "
            "поисковых запросов по вакансиям, включая смежные должности).",
            resume_text(resume),
        )
        data = json.loads(text[text.index("{") : text.rindex("}") + 1])
        for key in ("reason", "strengths", "about"):
            if str(data.get(key) or "").strip():
                found[key] = str(data[key]).strip()[:500]
        queries += [str(q).strip() for q in data.get("queries") or []]
    except Exception:  # noqa: BLE001 — без нейросети хватает правил выше
        pass
    saved = load_profile(config_dir)
    # Раньше сюда автоматически писался общий стаж (round(total/12)) —
    # такое значение не выбор человека, его заменяем стажем в профессии.
    total = (resume.get("total_experience") or {}).get("months")
    if total and saved.get("years") == str(round(total / 12)):
        saved = {**saved, "years": ""}
    merged = {k: saved.get(k) or found.get(k, "") for k in PROFILE}
    save_profile(config_dir, merged)
    return {
        "from_resume": [k for k in found if not saved.get(k)],
        "queries": list(dict.fromkeys(q for q in queries if q))[:5],
    }
