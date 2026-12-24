"""Стиль, правила и образец писем для hh.ru."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from hh_applicant_tool.operations import apply_vacancies

from backend.ai.provider_chain import ask, load, read_config, write_config
from backend.platforms.headhunter.candidate_profile import profile_text
from backend.platforms.headhunter.chat_prompt import reply_chats
from backend.platforms.headhunter.resume_review import resume_text
from backend.resume.builder.letter_styles import (
    HUMAN_RULES,
    LETTER_PROMPT,
    LETTER_STYLES,
    fact_check,
    finish_letter,
    gender_rule,
)

# Запрос модуля просит «начни сразу с первого предложения, закончи именем»:
# это спорит с общими правилами письма, поэтому даём свой.
_REQUEST = "Вакансия: «%(vacancy_name)s». Работодатель: «%(employer_name)s»."
LETTER_STYLE_LABELS = {
    "memorable": "Запоминающийся",
    "neutral": "Нейтральный",
    "classic": "Классический",
}
LETTER_STYLE_HINTS = {
    "memorable": "сначала задача команды и ваш результат",
    "neutral": "факты из резюме под требования",
    "classic": "название вакансии, затем опыт",
}
# Нейтральный по умолчанию: он повторяет прежнее поведение писем
# (уверенное совпадение, без разговора о пробелах), поэтому обновление
# не меняет уже настроенные отклики само по себе.
DEFAULT_LETTER_STYLE = "neutral"
_HUMAN_RULES = HUMAN_RULES.replace("%", "%%")
_TONES = {
    "business": "Тон деловой.",
    "natural": "Тон деловой и естественный.",
    "lively": "Тон живой и простой, без официоза.",
}


def set_letters(config_dir: Path, params: dict[str, Any]) -> None:
    """Кто пишет письмо: модель по промпту или ваш текст как есть.

    Собирается слоями, ничего не затирая: заводские правила → стиль
    (структура) → ваш стиль (калибровка манеры) → тон → пожелания →
    анкета. Свой промпт больше не заменяет заводской, а дополняет его.
    """
    config = read_config(config_dir)
    # % — служебный символ шаблонов модуля
    own = (params.get("letter_own") or "").strip().replace("%", "%%")
    general = config.setdefault("general", {})
    use_ai = params.get("letter_mode", "ai") == "ai" or not own
    general["cover_letter_prompt"] = _REQUEST
    if use_ai:
        general.pop("cover_letter", None)
    else:
        general["cover_letter"] = own
    if load(config_dir):
        style_key = params.get("letter_style") or DEFAULT_LETTER_STYLE
        style = LETTER_STYLES.get(
            style_key, LETTER_STYLES[DEFAULT_LETTER_STYLE]
        )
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
        section["system_prompt"] = "\n\n".join(parts) + profile_text(
            config_dir
        )
    write_config(config_dir, config)


def set_chat_texts(config_dir: Path, farewell: str, bump: str) -> None:
    """Тексты reply-chats модуля: прощание при отказе и пожелания к
    напоминанию о себе (дописываются к его шаблону). Пусто — как в модуле."""
    config = read_config(config_dir)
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
    write_config(config_dir, config)


def letter_context(description: str, resume: dict[str, Any]) -> str:
    """Без этого модель пишет письмо по одним названиям и выдумывает."""
    about = resume_text(resume)
    text = (
        f"\n\nТекст вакансии:\n{description[:8000]}"
        f"\n\nМоё резюме:\n{about[:8000]}"
        f"\n\n{gender_rule(about, (resume.get('gender') or {}).get('id', ''))}"
    )
    # это кусок шаблона модуля: % и {a|b} в нём служебные
    return text.replace("%", "%%").replace("{", "(").replace("}", ")")


def checked_letter(
    config_dir: Path, letter: str, resume: dict[str, Any]
) -> str:
    """Письмо ИИ после сверки с резюме и правил, которые доводит код."""
    name = resume.get("first_name") or ""
    letter = fact_check(
        finish_letter(letter, name),
        resume_text(resume) + profile_text(config_dir),
        lambda system, user: ask(config_dir, system, user),
    )
    return finish_letter(letter, name)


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
        description = apply_vacancies.strip_tags(
            vacancy.get("description") or ""
        )
        letter = ask(
            config_dir,
            read_config(config_dir)["openai"]["cover_letter"]["system_prompt"],
            f"Вакансия: {vacancy.get('name') or ''}"
            + letter_context(description, resume).replace("%%", "%"),
        )
        letter = checked_letter(config_dir, letter, resume)
    return f"{letter}\n\n{contacts}" if contacts else letter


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
    rules += [
        r.strip()
        for r in str(params.get("common_rules") or "").splitlines()
        if r.strip()
    ]
    if (params.get("rule_text") or "").strip():
        rules.append(params["rule_text"].strip())
    # «Отвечай одним словом» из промпта модуля заменяем форматом с процентом.
    base = base.replace("Отвечай одним словом: «да» или «нет».", "").strip()
    system = (
        f"{base} {strict} Отвечай так: «да, NN — чего не хватает» или "
        "«нет, NN — чего не хватает», в несколько слов и без пояснения, если "
        "всё есть. NN — целое число от 0 до 100: насколько кандидат "
        "подходит вакансии (0 — совсем не подходит, 100 — идеально)."
    )
    if rules:
        system += "\nОтвечай «нет», если нарушено правило:\n- "
        system += "\n- ".join(rules)
    config = read_config(config_dir)
    config["openai"].setdefault("vacancy_filter", {})["system_prompt"] = system
    write_config(config_dir, config)
    return True
