"""Секция [openai] в config.toml — из неё hh-applicant-tool берёт ИИ."""

from __future__ import annotations

import json
import re
import tomllib
from datetime import date
from pathlib import Path
from typing import Any

import requests
from hh_applicant_tool.operations import apply_vacancies, reply_chats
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


# OpenAI-совместимые адреса: модулю всё равно, чей это API
PROVIDERS = {
    "claude": ("https://api.anthropic.com/v1", "claude-haiku-5-5"),
    "openai": ("https://api.openai.com/v1", "gpt-6-luna"),
    "gemini": (BASE_URL, MODEL),
    "groq": ("https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
}

LETTER_PROMPT = """Ты пишешь сопроводительное письмо к отклику на вакансию от первого лица, на русском.
- 3-6 простых предложений, без канцелярита и вступлений вроде «меня заинтересовала ваша вакансия».
- Без дежурных концовок: «буду рад обсудить», «жду ответа», «с уважением».
- Пиши только о совпадениях с требованиями и ничего не выдумывай.
- Не пиши о том, чего у кандидата нет: о пробелах молчи.
- Ссылки и контакты не упоминай и не обещай: они добавятся к письму сами.
- Если пол кандидата не виден из резюме, не используй формы прошедшего времени с родом.
- Только обычный дефис, без длинного тире.
- Без markdown, темы письма, подписи и плейсхолдеров.
- Если вакансия просит вставить в письмо слово или фразу, вставь дословно.
Верни только текст письма."""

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


# анкета о себе: то, чего в резюме hh обычно нет
PROFILE = {
    "salary": "Ожидаемая зарплата, ₽",
    "relocate": "Готовность к переезду",
    "trips": "Готовность к командировкам",
    "start": "Через сколько готов приступить",
    "english": "Уровень английского",
    "citizenship": "Гражданство и право работать в РФ",
    "city": "Город проживания",
    "years": "Опыт в ключевой роли, лет",
    "education": "Профильное образование",
    "reason": "Причина поиска работы",
    "strengths": "Сильные стороны и достижения",
    "about": "Что ещё важно знать обо мне",
}


def load_profile(config_dir: Path) -> dict[str, str]:
    path = config_dir / "profile.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def profile_text(config_dir: Path) -> str:
    saved = load_profile(config_dir)
    lines = [f"- {PROFILE[k]}: {v}" for k, v in saved.items() if v]
    if not lines:
        return ""
    return "\n\nАнкета кандидата, отвечай по ней:\n" + "\n".join(lines)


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
    """Кто пишет письмо: модель по промпту или ваш текст как есть."""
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
        prompt = (params.get("letter_prompt") or "").strip() or LETTER_PROMPT
        tone = _TONES.get(params.get("letter_tone", ""), _TONES["natural"])
        section = config["openai"].setdefault("cover_letter", {})
        section["enabled"] = use_ai
        notes = (params.get("letter_notes") or "").strip()
        if notes:
            tone += f"\nПожелания кандидата: {notes}"
        section["system_prompt"] = f"{prompt}\n{tone}{profile_text(config_dir)}"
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
    config = load(config_dir)
    if not config:
        raise ValueError("Сначала подключите нейросеть в настройках")
    try:
        answer = requests.post(
            f"{config['base_url']}/chat/completions",
            headers={"Authorization": f"Bearer {config['api_key']}"},
            json={
                "model": config["model"],
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            },
            timeout=90,
            proxies=(
                {"http": config["proxy_url"], "https": config["proxy_url"]}
                if config.get("proxy_url")
                else None
            ),
        )
        answer.raise_for_status()
        return answer.json()["choices"][0]["message"]["content"].strip()
    except (requests.RequestException, KeyError, ValueError) as ex:
        raise ValueError("Модель не ответила, попробуйте ещё раз") from ex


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
    model: str,
    name: str = "gemini",
    proxy: str = "",
) -> None:
    """Проверяет ключ настоящим запросом и только потом сохраняет."""
    base_url, default_model = PROVIDERS[name]
    saved = load(config_dir)
    # чужой ключ к другой нейросети не подставляем
    if not api_key and saved and provider(saved) == name:
        api_key = saved.get("api_key", "")
    if not api_key:
        raise ValueError("Введите ключ этой нейросети")
    model = model or default_model
    try:
        answer = requests.post(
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
        raise ValueError(f"Модель {model} не отвечает") from ex
    if answer.status_code != 200:
        raise ValueError(f"{name} ответил {answer.status_code} для {model}")
    config = _read(config_dir)
    config.setdefault("openai", {})["default"] = {
        "base_url": base_url,
        "api_key": api_key,
        "model": model,
        "timeout": 30,
        **({"proxy_url": proxy} if proxy else {}),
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
    months = (resume.get("total_experience") or {}).get("months")
    if months:
        found["years"] = str(round(months / 12))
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
    merged = {k: saved.get(k) or found.get(k, "") for k in PROFILE}
    save_profile(config_dir, merged)
    return {
        "from_resume": [k for k in found if not saved.get(k)],
        "queries": list(dict.fromkeys(q for q in queries if q))[:5],
    }
