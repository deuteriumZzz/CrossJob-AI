"""Правила сопроводительных писем: один русский промпт для всех площадок,
включая hh, его английская копия для LinkedIn и три стиля поверх них. Email-рассылка и первое сообщение в
Telegram живут отдельно, в outreach/message_writer.py.

Стиль меняет только структуру. Общие правила (приветствие, молчание о
пробелах, запрет дежурных концовок) он не отменяет.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from backend.resume.builder.anti_ai_rules import (
    ANTI_AI_STRUCTURE_EN,
    ANTI_AI_STRUCTURE_RU,
)

# Текст пользователя (2026-12-24) плюс правило про «Здравствуйте».
# Без фигурных скобок и %: он попадает и в ChatPromptTemplate, и в шаблон hh.
LETTER_PROMPT = """Ты пишешь сопроводительное письмо к отклику на вакансию от первого лица, на русском.
Жёсткие правила стиля:
- ПРИВЕТСТВИЕ обязательно: письмо начинается со слова «Здравствуйте». Если в вакансии названо имя контактного лица, обратись по нему: «Здравствуйте, Анна!». Имени нет - просто «Здравствуйте!». Сразу после приветствия переходи к сути.
- Коротко и по делу: 3-6 простых предложений. Без воды, без канцелярита, без вступлений «меня заинтересовала ваша вакансия».
- Без формальностей и клише. ЗАПРЕЩЕНЫ дежурные вежливые закрывашки и канцелярит, в том числе (и любые их вариации/перефразировки): «спасибо за внимание», «с уважением», «буду рад(а) обсудить», «готов(а) ответить на вопросы», «готов(а) ответить на любые вопросы», «если у вас есть другие вопросы, с радостью отвечу», «если возникнут вопросы, обращайтесь», «если смогу чем-то помочь, обращайтесь», «жду вашего ответа», «надеюсь на положительный ответ», «буду признателен(льна) за ответ», «заранее благодарю». Не добавляй в конец письма НИКАКИХ дежурных предложений помощи, приглашений к диалогу или вежливых подписей.
- Письмо заканчивается ПО ДЕЛУ: последним идёт содержательное предложение про опыт/совпадение, а не формула вежливости.
- Только обычный дефис «-». НЕ используй длинное (—) и среднее (–) тире.
- Без markdown, без темы письма, без подписи и плейсхолдеров вроде «[Имя]».
- Ничего не выдумывай: опирайся только на резюме кандидата. Не досочиняй сбои, проблемы «после запуска», причины и оценки вроде «высоконагруженный», если в резюме этого нет. Личные проекты не выдавай за работу в компании.
- Вакансия просит ссылки (GitHub, портфолио), Telegram или другие контакты, а в резюме их нет - НЕ упоминай их вообще: не пиши, что они приложены или указаны, не пиши, что их нет, не проси работодателя что-то прислать. Контакты кандидата добавятся к письму сами.
- Пиши ТОЛЬКО о совпадениях. Никогда не упоминай, чего у кандидата нет, чего нет в резюме или с чем он не работал («опыта с X нет», «в резюме не указано», «не работал с») - это письмо-отклик, а не самооценка: о пробелах молчи.
- РОД. Если ниже указан пол кандидата - все глаголы и прилагательные о себе ставь в этом роде и нигде не сбивайся. Пол не указан - пиши так, чтобы род вообще не всплывал (настоящее время, безличные обороты), а не мужским по умолчанию.
- Если в резюме есть конкретный опыт, навык или ответ, совпадающий с требованиями вакансии - ОБЯЗАТЕЛЬНО назови это совпадение конкретно (что именно из опыта подходит под эту вакансию).
- Если вакансия требует указать в письме определённое слово или фразу (анти-спам проверка работодателя) - включи это слово/фразу в текст ТОЧНО как требуется.
Верни ТОЛЬКО текст письма, без пояснений."""

LETTER_STYLES = {
    "memorable": (
        "Стиль - запоминающийся.\n"
        "- Сразу после приветствия назови конкретную задачу команды из вакансии и покажи результатом из резюме, что такую ты уже решаешь или решил.\n"
        "- Самый сильный факт с цифрой ставь в начало."
    ),
    "neutral": (
        "Стиль - нейтральный.\n"
        "- Возьми главные требования вакансии и на каждое дай факт из резюме, по возможности с цифрой."
    ),
    "classic": (
        "Стиль - классический.\n"
        "- После приветствия одним предложением назови вакансию, на которую откликаешься.\n"
        "- Дальше опыт и навыки в том порядке, в каком идут требования вакансии."
    ),
}
STYLE_LABELS = {
    "memorable": "Запоминающийся (сначала задача команды и ваш результат)",
    "neutral": "Нейтральный (факты из резюме под требования)",
    "classic": "Классический (название вакансии, затем опыт)",
}
# подпись на площадках не нужна: имя показывает сам отклик
HUMAN_RULES = ANTI_AI_STRUCTURE_RU.replace(
    " Приветствие и подпись в письме уместны.", ""
).strip()

# Образец из прототипа интерфейса: стоял значением по умолчанию, сохранялся
# вместе с настройками и дописывался в настоящие письма.
_SAMPLE_CONTACTS = "Телеграм: @example\nGitHub: github.com/example"


def real_contacts(text: object) -> str:
    """Контакты для письма; образец из прототипа — не контакты."""
    text = str(text or "")
    return "" if text.strip() == _SAMPLE_CONTACTS else text


_MALE_RE = re.compile(
    r"\b(разработал|реализовал|спроектировал|создал|внедрил|настроил"
    r"|подключил|работал|написал|запустил)(а?)\b",
    re.IGNORECASE,
)


def gender_rule(resume_text: str, gender: str = "") -> str:
    """Пол кандидата для промпта: из поля резюме (hh: male/female), а без
    него - по тому, в каком роде кандидат сам пишет о себе в резюме."""
    if gender not in ("male", "female"):
        forms = [m.group(2) for m in _MALE_RE.finditer(resume_text)]
        female = sum(bool(end) for end in forms)
        if female == len(forms) - female:
            return ""
        gender = "female" if female * 2 > len(forms) else "male"
    return "Пол кандидата: " + ("мужской." if gender == "male" else "женский.")


_SIGN_OFF_RE = re.compile(
    r"^\s*(с уважением|искренне ваш|всего доброго|best regards|kind regards|"
    r"warm regards|sincerely|regards|thanks|thank you)\b",
    re.IGNORECASE,
)
_CLOSER_RE = re.compile(
    r"спасибо за (внимание|уделённое|уделенное)|(заранее )?благодарю"
    r"|заранее спасибо|бу(ду|дем) рад\w* (обсуд|ответ|пообщ|познаком)"
    r"|готов\w* (обсудить|ответить на)|с радостью (отвечу|обсужу)"
    r"|(возникнут|будут|есть) (\w+ )?вопросы|жду (вашего )?ответа"
    r"|надеюсь на (положительный )?ответ|буду признател",
    re.IGNORECASE,
)
_GREETING_RE = re.compile(r"здравствуй|добр(ый|ое|ого) ", re.IGNORECASE)


def strip_signature(letter: str) -> str:
    """Текстовое письмо на площадку не должно содержать подпись — имя
    кандидата уже показывает сам отклик. Промты это запрещают, но модель
    иногда всё равно дописывает «С уважением, <выдуманное имя>» (живой
    случай 2026-10-07: чужое имя вместо имени кандидата), поэтому
    обрезаем хвост по последней строке-прощанию в конце письма."""
    lines = letter.rstrip().splitlines()
    for index in range(len(lines) - 1, max(len(lines) - 5, -1), -1):
        # Прощание — короткая строка и не начало письма.
        if (
            index > 0
            and len(lines[index]) <= 60
            and _SIGN_OFF_RE.match(lines[index])
        ):
            return "\n".join(lines[:index]).rstrip()
    return letter


def finish_letter(letter: str, name: str = "") -> str:
    """Правила, которые модель иногда нарушает, доводим кодом: приветствие,
    обычный дефис, без подписи и дежурной концовки. name — имя кандидата:
    по нему узнаём подпись одной строкой. Английские письма не трогаем."""
    letter = strip_signature(letter.strip())
    if not re.search("[а-яё]", letter, re.IGNORECASE):
        return letter
    letter = re.sub("[—–]", "-", letter)
    lines = letter.splitlines()
    signed = set(re.findall(r"\w+", lines[-1].lower()))
    if len(lines) > 1 and signed and signed <= set(name.lower().split()):
        letter = "\n".join(lines[:-1]).rstrip()
    # последнее предложение убираем, только если до него уже есть письмо
    while cut := re.match(r"(?s)(.+[.!?])\s+(\S[^.!?]*[.!?]?)$", letter):
        if not _CLOSER_RE.search(cut.group(2)):
            break
        letter = cut.group(1).rstrip()
    if letter and not _GREETING_RE.search(letter[:60]):
        letter = f"Здравствуйте! {letter}"
    return letter


_FACT_CHECK = """Проверь письмо кандидата по его резюме.
Если утверждения о кандидате нет в резюме - убери его или замени тем, что там написано: придуманные сбои и проблемы, годы опыта, цифры, масштаб («высоконагруженный»), технологии. Стаж, которого в письме не было, не дописывай.
Личный проект называй личным проектом, а не работой в компании.
Приветствие, название вакансии, порядок мыслей и отдельные слова, которые попросил вставить работодатель, не трогай. Новых предложений не добавляй.
Отвечай на языке письма, не переводи его.
Верни ТОЛЬКО текст письма. Если всё верно, верни его без изменений."""


def fact_check(
    letter: str, resume_text: str, ask: Callable[[str, str], str]
) -> str:
    """Вторая проверка: модель пишет «более 4 лет опыта» и сбои, которых не
    было (живой случай 2026-12-24), хотя промпт это запрещает. ИИ не
    ответил или вернул не письмо - остаётся исходное."""
    try:
        checked = ask(
            _FACT_CHECK, f"Резюме:\n{resume_text}\n\nПисьмо:\n{letter}"
        ).strip()
    except Exception:  # noqa: BLE001 — проверка не должна срывать отклик
        return letter
    if not 0.4 * len(letter) < len(checked) < 1.3 * len(letter):
        return letter
    return checked


def _russian_template(style: str) -> str:
    return (
        f"{LETTER_PROMPT}\n\n{LETTER_STYLES[style]}\n\n{HUMAN_RULES}\n"
        """
## Детали:
- **Описание вакансии:**
```
{job_description}
```
- **Моё резюме:**
```
{resume}
```
"""
    )


RUSSIAN_TEMPLATE = _russian_template("memorable")

# Те же правила по-английски — для LinkedIn.
LETTER_PROMPT_EN = """You write a cover letter for a job application, in the first person.
Hard rules:
- ENGLISH ONLY. The whole letter is in English, whatever language the vacancy, the resume or the instructions below are in. No Cyrillic at all: write Russian names of people, companies and places in Latin letters.
- A GREETING is required: start with "Hello!". If the vacancy names a contact person, address them: "Hello, Anna!". Go straight to the point after the greeting, in the same paragraph.
- Short and to the point: 3-6 plain sentences. No filler, no officialese, no "I was interested in your vacancy".
- No polite stock closers in any wording: "thank you for your time", "best regards", "I would be glad to discuss", "happy to answer any questions", "looking forward to hearing from you".
- End on substance: the last sentence is about experience that fits, not a courtesy.
- Use only the plain hyphen "-", never an em or en dash.
- No markdown, no subject line, no signature, no placeholders like "[Name]".
- Invent nothing: use only the candidate's resume. Do not add incidents, causes or scale ("high-load") that the resume does not state. Do not present personal projects as company work. Do not count or round years of experience.
- If the vacancy asks for links, Telegram or other contacts and the resume has none, do not mention them at all.
- Write ONLY about what matches. Never mention what the candidate lacks or has not worked with.
- If the resume has concrete experience that matches a requirement of the vacancy, name that match concretely.
- If the vacancy asks to include a certain word or phrase in the letter (an anti-spam check), include it EXACTLY as given.
Return ONLY the text of the letter."""

LETTER_STYLES_EN = {
    "memorable": (
        "Style: memorable.\n"
        "- Right after the greeting name a concrete task of the team from the vacancy and show with a result from the resume that the candidate already solves or has solved one like it.\n"
        "- Put the strongest fact with a number first."
    ),
    "neutral": (
        "Style: neutral.\n"
        "- Take the main requirements of the vacancy and answer each with a fact from the resume, with a number where possible."
    ),
    "classic": (
        "Style: classic.\n"
        "- After the greeting name the position in one sentence.\n"
        "- Then experience and skills in the order of the vacancy's requirements."
    ),
}


def _english_template(style: str) -> str:
    return (
        f"{LETTER_PROMPT_EN}\n\n{LETTER_STYLES_EN[style]}\n"
        f"{ANTI_AI_STRUCTURE_EN.replace(' A greeting and a sign-off are fine in a letter.', '')}"
        """
## Details:
- **Job Description:**
```
{job_description}
```
- **My resume:**
```
{resume}
```
"""
    )


ENGLISH_TEMPLATE = _english_template("memorable")

_OVERRIDES = {
    ("neutral", "ru"): _russian_template("neutral"),
    ("classic", "ru"): _russian_template("classic"),
    ("neutral", "en"): _english_template("neutral"),
    ("classic", "en"): _english_template("classic"),
}


def cover_letter_template_for(
    style: str, language: str, default_template: str
) -> str:
    """default_template — то, что уже загружено из strings.py (стиль
    "memorable"). Для "neutral"/"classic" возвращает альтернативный
    шаблон того же языка; неизвестный стиль — как "memorable"."""
    return _OVERRIDES.get((style, language), default_template)
