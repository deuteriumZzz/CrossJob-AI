import re
import sys
from pathlib import Path
from typing import Literal

from pdfminer.high_level import extract_text

from src.job import Job
from src.libs.resume_and_cover_builder.anti_ai_rules import humanize
from src.libs.resume_and_cover_builder.config import global_config
from src.libs.resume_and_cover_builder.letter_styles import (
    cover_letter_template_for,
)
from src.libs.resume_and_cover_builder.llm import (
    llm_generate_cover_letter_from_job as _llm_clj,
)
from src.libs.resume_and_cover_builder.module_loader import load_module

# Стиль письма для откликов на площадках (Настройки → Лимиты откликов) —
# НЕ email-рассылка и НЕ Telegram, у них свои промты в hr_replies.py.
# Глобальная переменная, а не параметр во всех search_and_apply_* —
# выставляется один раз за прогон в main.run_selected_sources, тем же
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
    _cover_letter_style = style if style in ("memorable", "neutral", "classic") else "neutral"
    _cover_letter_prompt = str(limits.get("cover_letter_prompt") or "").strip()[:8000]
    _options = {
        key: str(limits.get(f"cover_letter_{key}") or "").strip()
        for key in ("tone", "notes", "contacts", "mode", "own")
    }


def _with_contacts(letter: str) -> str:
    contacts = _options.get("contacts")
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
    Path(_MEIPASS) / "src" / "libs" / "resume_and_cover_builder"
    if _MEIPASS
    else Path(__file__).resolve().parent.parent / "libs" / "resume_and_cover_builder"
)


_SIGN_OFF_RE = re.compile(
    r"^\s*(с уважением|искренне ваш|всего доброго|best regards|kind regards|"
    r"warm regards|sincerely|regards|thanks|thank you)\b",
    re.IGNORECASE,
)


def strip_signature(letter: str) -> str:
    """Текстовое письмо на площадку не должно содержать подпись — имя
    кандидата уже показывает сам отклик. Промты это запрещают, но модель
    иногда всё равно дописывает «С уважением, <выдуманное имя>» (живой
    случай 2026-10-07: «Иван Иванов» вместо Дмитрия Вологдина), поэтому
    обрезаем хвост по последней строке-прощанию в конце письма."""
    lines = letter.rstrip().splitlines()
    for index in range(len(lines) - 1, max(len(lines) - 5, -1), -1):
        # Прощание — короткая строка и не начало письма.
        if index > 0 and len(lines[index]) <= 60 and _SIGN_OFF_RE.match(lines[index]):
            return "\n".join(lines[:index]).rstrip()
    return letter


def generate_cover_letter_for_job(
    resume_pdf_path: Path,
    job: Job,
    llm_api_key: str,
    template: Literal["ru_plain", "en_plain", "auto_plain", "html"] = "ru_plain",
) -> str:
    """template="ru_plain" (по умолчанию) — обычный текстовый ответ
    для поля отклика на русскоязычных площадках (HH/GetMatch/
    SuperJob/geekjob/rabota.ru): без HTML/бланка-письма
    (см. plain_cover_letter_prompt/strings.py — почему это отдельный
    от PDF-версии шаблон) и с языком, принудительно закреплённым за
    русским, а не угаданным по тексту вакансии — определяющая ставка
    сделана на площадку, а не на язык конкретного объявления.
    template="en_plain" — обычный текстовый ответ на английском,
    без HTML-разметки.
    template="auto_plain" — тот же обычный текстовый ответ, но язык
    определяется по тексту вакансии, а не закреплён заранее; для
    LinkedIn (см. main.search_and_apply_linkedin) — там письмо тоже
    только пишется в applied_log/дашборд (см. докстринг той функции:
    отдельного поля под PDF-письмо в форме Easy Apply нет вообще), а
    не прикладывается к отклику как PDF, но вакансии там не всегда на
    одном языке, поэтому в отличие от en_plain язык нельзя закрепить
    жёстко.
    template="html" — HTML-бланк с letterhead
    (cover_letter_prompt/strings.py) для случаев, где письмо реально
    рендерится в PDF-документ (дашборд, resume_facade.py — кнопка
    "Сгенерировать"); ни один из текущих search_and_apply_* его
    больше не использует."""
    if template != "html" and _options.get("mode") == "own" and _options.get("own"):
        return _with_contacts(_options["own"])  # свой текст: ИИ его не трогает
    template_dir = {
        "ru_plain": "plain_cover_letter_prompt",
        "en_plain": "plain_cover_letter_prompt_en",
        "auto_plain": "plain_cover_letter_prompt_auto",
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
    # Для ru_plain/en_plain язык закреплён площадкой заранее; для
    # auto_plain (LinkedIn) определяем язык вакансии тем же способом,
    # что уже используется в проекте для писем компаниям (hr_replies).
    if template != "html" and _cover_letter_style != "memorable":
        if template == "auto_plain":
            from src.job_sources.hr_replies import _looks_russian

            language = "ru" if _looks_russian(job.description or job.role) else "en"
        else:
            language = "ru" if template == "ru_plain" else "en"
        strings.cover_letter_template = cover_letter_template_for(
            _cover_letter_style, language, strings.cover_letter_template
        )
    extra = [
        _cover_letter_prompt,
        _TONES.get(_options.get("tone", ""), ""),
        f"Candidate wishes: {_options['notes']}" if _options.get("notes") else "",
    ]
    extra = "\n".join(x for x in extra if x)
    if template != "html" and extra:
        # ChatPromptTemplate treats braces as variables. Keep user text literal.
        instructions = extra.replace("{", "{{").replace("}", "}}")
        strings.cover_letter_template += "\n\nAdditional candidate instructions:\n" + instructions
    answerer = _llm_clj.LLMCoverLetterJobDescription(llm_api_key, strings)
    answerer.set_resume(resume_text)
    # template="ru_plain"/"en_plain" форсируют язык прямо в
    # cover_letter_template — этот сигнал нужен только для
    # template="html"/"auto_plain" (LinkedIn), где язык всё ещё
    # определяется по тексту вакансии:
    # если оно пустое или совсем короткое (у GetMatch search-карточка
    # отдаёт только обрезанный сниппет, иногда пустой — подтверждено
    # на реальном отклике: письмо ушло по-английски на русскую
    # вакансию), угадывать язык не из чего, и LLM по умолчанию пишет
    # на английском. Название и компания почти всегда на языке
    # площадки — добавляем их как минимальный сигнал.
    job_description_text = f"{job.role} — {job.company}\n\n{job.description}"
    answerer.set_job_description_from_text(job_description_text)
    # Живой случай 2026-10-07: LLM иногда молча возвращает пустое письмо, и
    # площадка (GeekJob) отправляла отклик с шаблоном вместо письма. Пустое —
    # один повтор, дальше ошибка (все вызывающие пропускают вакансию).
    letter = ""
    for _ in range(2):
        letter = answerer.generate_cover_letter()
        if template != "html":
            letter = strip_signature(humanize(letter, llm_api_key))
        if (letter or "").strip():
            return _with_contacts(letter) if template != "html" else letter
    raise RuntimeError("LLM вернул пустое сопроводительное письмо")
