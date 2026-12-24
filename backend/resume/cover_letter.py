import re
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Literal

from pdfminer.high_level import extract_text

from backend.ai.patience import patiently
from backend.core.language import has_cyrillic
from backend.jobs import activity
from backend.jobs.job import Job
from backend.resume.builder.anti_ai_rules import humanize
from backend.resume.builder.config import global_config
from backend.resume.builder.letter_styles import (
    cover_letter_template_for,
    fact_check,
    finish_letter,
    gender_rule,
    real_contacts,
)
from backend.resume.builder.llm import (
    llm_generate_cover_letter_from_job as _llm_clj,
)
from backend.resume.builder.module_loader import load_module

# Стиль письма для откликов на площадках (Настройки → Лимиты откликов) —
# НЕ email-рассылка и НЕ Telegram, у них свои промты в outreach/message_writer.py.
# Глобальная переменная, а не параметр во всех search_and_apply_* —
# выставляется один раз за прогон в scheduling/runner.py, тем же
# приёмом, что и global_config.API_KEY/STRINGS_MODULE_NAME чуть ниже.
_cover_letter_style = "neutral"
_cover_letter_prompt = ""
_options: dict = {}
_TONES = {
    "business": "Tone: business-like.",
    "natural": "Tone: business-like but natural.",
    "lively": "Tone: lively and simple, no officialese.",
}


def set_cover_letter_options(limits: dict) -> None:
    """Одни настройки писем из «Общих» (limits.cover_letter_*), те же,
    что у hh: стиль, свой голос, тон, пожелания, контакты, свой текст."""
    global _cover_letter_style, _cover_letter_prompt, _options
    style = limits.get("cover_letter_style")
    _cover_letter_style = (
        style if style in ("memorable", "neutral", "classic") else "neutral"
    )
    _cover_letter_prompt = str(
        limits.get("cover_letter_prompt") or ""
    ).strip()[:8000]
    _options = {
        key: str(limits.get(f"cover_letter_{key}") or "").strip()
        for key in ("tone", "notes", "contacts", "mode", "own")
    }
    _options["contacts"] = real_contacts(_options["contacts"])


def _with_contacts(letter: str, english: bool = False) -> str:
    contacts = _options.get("contacts") or ""
    if english:
        contacts = "\n".join(
            line
            for line in contacts.replace("Телеграм", "Telegram").splitlines()
            if not has_cyrillic(line)
        )
    return f"{letter}\n\n{contacts}" if contacts else letter


# В PyInstaller-сборке (desktop_app.spec) __file__ не указывает на
# реальную папку с забандленным cover_letter_prompt/strings.py — он
# распакован в sys._MEIPASS (тот же приём, что main._project_root()/
# StyleManager/ResumeFacade). Без этого фикса сопроводительное письмо
# не сгенерировалось бы вообще ни для одной вакансии ни на одной
# площадке в собранном .exe/.app — это основной, а не только
# дашбордовый путь генерации писем.
_MEIPASS = getattr(sys, "_MEIPASS", None)
_LIB_DIR = (
    Path(_MEIPASS) / "backend" / "resume" / "builder"
    if _MEIPASS
    else Path(__file__).resolve().parent / "builder"
)


def _ask(llm_api_key: str) -> Callable[[str, str], str]:
    def ask(system: str, user: str) -> str:
        from backend.ai.provider import get_chat_llm

        llm = get_chat_llm(llm_api_key, temperature=0)
        reply = llm.invoke([("system", system), ("human", user)])
        return str(reply.content)

    return ask


def generate_cover_letter_for_job(
    resume_pdf_path: Path,
    job: Job,
    llm_api_key: str,
    template: Literal["ru_plain", "en_plain", "html"] = "ru_plain",
) -> str:
    """template="ru_plain" (по умолчанию) — обычный текстовый ответ
    для поля отклика на русскоязычных площадках (HH/GetMatch/
    SuperJob/geekjob/rabota.ru): без HTML/бланка-письма
    (см. plain_cover_letter_prompt/strings.py — почему это отдельный
    от PDF-версии шаблон) и с языком, принудительно закреплённым за
    русским, а не угаданным по тексту вакансии — определяющая ставка
    сделана на площадку, а не на язык конкретного объявления.
    template="en_plain" — то же по-английски, для LinkedIn: письмо всегда
    на английском, даже если вакансия на русском.
    template="html" — HTML-бланк с letterhead
    (cover_letter_prompt/strings.py) для случаев, где письмо реально
    рендерится в PDF-документ (дашборд, resume_facade.py — кнопка
    "Сгенерировать"); ни один из текущих search_and_apply_* его
    больше не использует."""
    activity.say("letter", job)
    english = template == "en_plain"
    own = _options.get("own") if _options.get("mode") == "own" else ""
    # свой текст ИИ не трогает; русский в английское письмо не годится
    if template != "html" and own and not (english and has_cyrillic(own)):
        return _with_contacts(own, english)
    template_dir = {
        "ru_plain": "plain_cover_letter_prompt",
        "en_plain": "plain_cover_letter_prompt_en",
        "html": "cover_letter_prompt",
    }[template]
    global_config.STRINGS_MODULE_COVER_LETTER_JOB_DESCRIPTION_PATH = (
        _LIB_DIR / template_dir / "strings.py"
    )
    global_config.STRINGS_MODULE_NAME = "strings"
    global_config.API_KEY = llm_api_key
    # LOG_OUTPUT_FILE_PATH раньше выставлял только дашбордовый
    # ResumeFacade (кнопка "Сгенерировать") — обычный автооткликер
    # (main.py --auto ...) никогда через него не проходит, так что
    # LLMLogger.log_request падал на None/"open_ai_calls.json" при
    # КАЖДОМ письме. Раньше это тихо прятал старый 15-попыточный
    # ретрай-цикл в LoggerChatModel (см. utils.py) — он слепо повторял
    # эту детерминированную ошибку как будто это рейт-лимит, отсюда и
    # были прогоны по 20+ минут на одно письмо. Выставляем сами, а не
    # полагаемся на то, что кто-то сделал это раньше нас.
    if global_config.LOG_OUTPUT_FILE_PATH is None:
        global_config.LOG_OUTPUT_FILE_PATH = resume_pdf_path.parent

    resume_text = extract_text(str(resume_pdf_path))

    strings = load_module(
        str(global_config.STRINGS_MODULE_COVER_LETTER_JOB_DESCRIPTION_PATH),
        global_config.STRINGS_MODULE_NAME,
    )
    # Стиль не трогает "html" (PDF-бланк письма, не текстовый отклик).
    if template != "html" and _cover_letter_style != "memorable":
        language = "en" if english else "ru"
        strings.cover_letter_template = cover_letter_template_for(
            _cover_letter_style, language, strings.cover_letter_template
        )
    extra = [
        gender_rule(resume_text) if template == "ru_plain" else "",
        _cover_letter_prompt,
        _TONES.get(_options.get("tone", ""), ""),
        (
            f"Candidate wishes: {_options['notes']}"
            if _options.get("notes")
            else ""
        ),
    ]
    if english and any(extra):
        extra.append("Follow these wishes, but write in English only.")
    wishes = "\n".join(x for x in extra if x)
    if template != "html" and wishes:
        # ChatPromptTemplate treats braces as variables. Keep user text literal.
        instructions = wishes.replace("{", "{{").replace("}", "}}")
        strings.cover_letter_template += (
            "\n\nAdditional candidate instructions:\n" + instructions
        )
    answerer = _llm_clj.LLMCoverLetterJobDescription(llm_api_key, strings)
    answerer.set_resume(resume_text)
    # Название и компания — минимальный сигнал для template="html", где
    # язык угадывается по вакансии, а её текст бывает пустым.
    job_description_text = f"{job.role} — {job.company}\n\n{job.description}"

    def described() -> bool:
        answerer.set_job_description_from_text(job_description_text)
        return True

    patiently(described, f"Письмо «{job.role}»")
    # Живой случай 2026-10-07: LLM иногда молча возвращает пустое письмо, и
    # площадка (GeekJob) отправляла отклик с шаблоном вместо письма. Пустое —
    # один повтор, дальше ошибка (все вызывающие пропускают вакансию).
    letter = ""
    for _ in range(2):
        letter = patiently(
            lambda: answerer.generate_cover_letter() or "",
            f"Письмо «{job.role}»",
        )
        if template != "html":
            # до правки «как человек» — чтобы тире не стоило лишнего запроса
            letter = finish_letter(
                humanize(finish_letter(letter or ""), llm_api_key)
            )
            if letter:
                letter = finish_letter(
                    fact_check(letter, resume_text, _ask(llm_api_key))
                )
        if english and letter:
            if has_cyrillic(letter):
                continue  # съехала на русский — ещё раз
            letter = re.sub("\\s*[—–]\\s*", " - ", letter)
            if not re.match(r"(hello|hi|dear)\b", letter, re.IGNORECASE):
                letter = f"Hello! {letter}"
        if (letter or "").strip():
            return (
                letter
                if template == "html"
                else _with_contacts(letter, english)
            )
    raise RuntimeError("ИИ не вернул письмо на нужном языке")
