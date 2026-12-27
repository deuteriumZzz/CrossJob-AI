"""Прожарка и пересборка резюме из PDF.

Раньше разбор был только у резюме hh.ru (backend/platforms/headhunter/
resume_review.py) — локальные PDF из data_folder оставались без обратной
связи. Здесь та же идея, но для любого локального PDF: текст → статистика
→ структурированный разбор ИИ → вопросы → переписанный документ →
HTML → PDF (Chrome, как в экспорте истории)."""

from __future__ import annotations

import base64
import json
import re
from datetime import date
from html import escape
from io import BytesIO
from pathlib import Path
from typing import Any

from pdfminer.high_level import extract_text

from backend.ai.provider import get_chat_llm
from backend.core.language import looks_russian
from backend.jobs.market_stats import extract_skills

# ── Текст и статистика ──────────────────────────────────────────────────


def pdf_text(path: Path) -> str:
    """Текст PDF так, как его читает ИИ. Ошибка чтения — исключение."""
    text = extract_text(str(path))
    return re.sub(r"\n{3,}", "\n\n", text or "").strip()


def pdf_bytes_text(content: bytes) -> str:
    return (extract_text(BytesIO(content)) or "").strip()


_PERIOD = re.compile(r"(?:19|20)\d\d")
_BULLET = re.compile(r"^[•●▪◦‣*–—-]\s+")


def resume_card(text: str) -> dict:
    """Что написано на листе: имя, роль, навыки и абзацы по разделам — для
    карточки на экране «Резюме». Без ИИ: только разметка самого текста."""
    blocks: list[tuple[str, list[str]]] = []
    joining = False  # строка продолжает абзац: в PDF он разорван переносами
    for raw in text.splitlines():
        line = " ".join(raw.split())
        if not line:
            joining = False
            continue
        letters = "".join(c for c in line if c.isalpha())
        if len(letters) > 3 and letters.isupper() and len(line) < 45:
            kind, joining = "title", False
        elif len(line) < 45 and _PERIOD.search(line) and "," not in line:
            if blocks and blocks[-1][0] == "text" and len(blocks[-1][1]) < 4:
                blocks[-1] = ("job", blocks[-1][1])
            kind, joining = "period", False
        else:
            kind = "text"
            if line[0].islower() and blocks and blocks[-1][0] == "text":
                joining = True  # пустая строка посреди фразы — огрех вёрстки
            if joining and not _BULLET.match(line):
                blocks[-1][1].append(line)
                continue
            joining = True
        blocks.append((kind, [_BULLET.sub("", line)]))
    lines = [" ".join(ln.split()) for ln in text.splitlines() if ln.strip()]
    name, role = (lines + ["", ""])[:2]
    if len(name) > 45:  # наверху не имя, а сплошной текст
        name = role = ""
    first = next((i for i, b in enumerate(blocks) if b[0] == "title"), 0)
    return {
        "name": name,
        "role": re.split(r"\s*[|•·]\s*", role)[0][:60],
        "skills": extract_skills(text)[:9],
        "blocks": [
            {
                "kind": kind,
                "head": body[0] if kind == "job" else "",
                "text": " ".join(body[1:] if kind == "job" else body)[:600],
            }
            for kind, body in blocks[first : first + 60]
        ],
    }


def resume_metrics(text: str) -> dict:
    """Измеримые факты резюме — без ИИ, чтобы показывать их сразу."""
    words = re.findall(r"[\w’'-]+", text)
    lower = text.casefold()
    skills = extract_skills(text)
    sections = [
        {
            "key": "contacts",
            "label": "Контакты",
            "found": bool(
                re.search(
                    r"[\w.+-]+@[\w-]+\.[\w.]+|t\.me/|linkedin\.com|"
                    r"github\.com|\+?\d[\d\s()\-]{7,}",
                    text,
                    re.I,
                )
            ),
        },
        {
            "key": "experience",
            "label": "Опыт работы",
            "found": any(
                word in lower
                for word in (
                    "опыт",
                    "experience",
                    "work history",
                    "место работы",
                    "трудовой",
                )
            ),
        },
        {
            "key": "skills",
            "label": "Навыки",
            "found": any(
                word in lower
                for word in (
                    "навык",
                    "скилл",
                    "skills",
                    "технологии",
                    "стек",
                    "stack",
                )
            ),
        },
        {
            "key": "education",
            "label": "Образование",
            "found": any(
                word in lower
                for word in (
                    "образован",
                    "education",
                    "университет",
                    "university",
                    "вуз",
                    "институт",
                )
            ),
        },
        {
            "key": "projects",
            "label": "Проекты",
            "found": any(
                word in lower
                for word in (
                    "проект",
                    "project",
                    "портфолио",
                    "portfolio",
                )
            ),
        },
        {
            "key": "languages",
            "label": "Языки",
            "found": any(
                word in lower
                for word in ("язык", "language", "english", "английск")
            ),
        },
    ]
    return {
        "chars": len(text),
        "words": len(words),
        "lines": len([ln for ln in text.splitlines() if ln.strip()]),
        "skills": skills[:40],
        "skills_count": len(skills),
        "numbers": len(re.findall(r"\d+", text)),
        "metrics": len(
            re.findall(
                r"\b\d+(?:[.,]\d+)?\s*(?:%|x|×|k|млн|тыс|лет|год|года|"
                r"месяц|раз|человек|ms|мс|сек|gb|tb)\b",
                lower,
            )
        ),
        "sections": sections,
        "sections_found": sum(1 for s in sections if s["found"]),
        "emails": sorted(
            set(re.findall(r"[\w.+-]+@[\w-]+\.[\w.]+", text, re.I))
        )[:5],
    }


# ── ИИ ──────────────────────────────────────────────────────────────────


def ask_llm(llm_api_key: str, prompt: str, temperature: float = 0.25) -> str:
    """Один ответ модели; отсутствие ключа — ValueError с понятным текстом."""
    if not llm_api_key:
        raise ValueError("Сначала подключите нейросеть в настройках")
    answer = get_chat_llm(llm_api_key, temperature=temperature).invoke(prompt)
    return str(getattr(answer, "content", answer)).strip()


def _parse_json(text: str) -> Any:
    raw = str(text or "").strip()
    raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```")
    start, end = raw.find("{"), raw.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        return json.loads(raw[start : end + 1])
    except (ValueError, TypeError):
        return None


def _string_list(value: Any) -> list[str]:
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list):
        return []
    return [str(item).strip() for item in value if str(item).strip()]


def _float(value: Any, default: float = 0.0) -> float:
    try:
        return float(str(value).replace(",", "."))
    except (ValueError, TypeError):
        return default


def _clamp_score(value: Any) -> int:
    return max(1, min(10, round(_float(value, 5))))


_ROAST_PROMPT = """Ты жёсткий, но полезный карьерный рекрутер и эксперт по резюме.
Разбери резюме ниже. Пиши по-русски, даже если резюме на другом языке.
Не выдумывай фактов и цифр: если не хватает результата в цифрах — попроси
кандидата назвать его в поле fix, но не придумывай число сам.
Сегодня {today}. Даты в резюме считай корректными, если они не позже
сегодняшней; не называй 2024–2026 годы будущими.

Оценивай по критериям:
1. Понятное позиционирование и целевая роль.
2. Сила и конкретность достижений: результаты, цифры, масштаб.
3. Соответствие навыков и опыта целевой роли, отсутствие «свалки»
   технологий и противоречий.
4. Структура и читаемость для рекрутера и ATS.
5. Правдоподобие: уровень, стаж, масштаб и стек состыкованы.
Шкала: 9-10 — сильное резюме без существенных вопросов; 7-8 — сильное,
но есть заметные пробелы; 5-6 — среднее, много пробелов; 3-4 — слабое;
1-2 — непригодное. Не занижай оценку за отсутствие формального
IT-образования или руководства, если сильные результаты и стек
убедительны.

Верни ТОЛЬКО JSON-объект без markdown и пояснений:
{{
  "score": число от 1 до 10,
  "verdict": "приговор одной короткой фразой",
  "summary": "2-3 предложения по существу",
  "strengths": ["сильная сторона", "..."],
  "issues": [
    {{"title": "кратко что не так", "quote": "цитата из резюме или пусто",
     "why": "почему это плохо для рекрутера", "fix": "как переписать"}}
  ],
  "quick_wins": ["что исправить в первую очередь", "..."],
  "keywords": ["ключевое слово, которого не хватает", "..."]
}}
Слабых мест от 3 до 6. Цитаты — дословно из резюме.

Резюме:
{text}
"""


def roast_resume(llm_api_key: str, text: str) -> dict:
    """Структурированный разбор. Если модель вернула не JSON — отдаём
    сырой текст как summary, чтобы разбор не пропал."""
    today = date.today().strftime("%d.%m.%Y")
    raw = ask_llm(
        llm_api_key,
        _ROAST_PROMPT.format(text=text[:10000], today=today),
        0.15,
    )
    data = _parse_json(raw)
    if not isinstance(data, dict):
        return {
            "score": 5,
            "verdict": raw.splitlines()[0][:160] if raw else "Разбор готов",
            "summary": raw,
            "strengths": [],
            "issues": [],
            "quick_wins": [],
            "keywords": [],
        }
    issues = []
    for item in data.get("issues") or []:
        if isinstance(item, dict):
            title = str(item.get("title") or "").strip()
            if title or item.get("fix") or item.get("why"):
                issues.append(
                    {
                        "title": title or "Слабое место",
                        "quote": str(item.get("quote") or "").strip(),
                        "why": str(item.get("why") or "").strip(),
                        "fix": str(item.get("fix") or "").strip(),
                    }
                )
        elif str(item).strip():
            issues.append(
                {
                    "title": str(item).strip(),
                    "quote": "",
                    "why": "",
                    "fix": "",
                }
            )
    return {
        "score": _clamp_score(data.get("score")),
        "verdict": str(data.get("verdict") or "").strip() or "Разбор готов",
        "summary": str(data.get("summary") or "").strip(),
        "strengths": _string_list(data.get("strengths"))[:8],
        "issues": issues[:8],
        "quick_wins": _string_list(data.get("quick_wins"))[:8],
        "keywords": _string_list(data.get("keywords"))[:12],
    }


_QUESTIONS_PROMPT = """Ты карьерный консультант. Задай кандидату вопросы по
каждому месту работы, ответы на которые усилят резюме: цифры, результаты,
стек, личная роль, масштаб. От 6 до 12 вопросов. Пиши по-русски.
Каждый вопрос с новой строки, без нумерации, маркеров и markdown.

Резюме:
{text}
"""


def questions_for_resume(llm_api_key: str, text: str) -> list[str]:
    raw = ask_llm(
        llm_api_key, _QUESTIONS_PROMPT.format(text=text[:10000]), 0.4
    )
    lines = [line.strip().lstrip("-•* ").strip() for line in raw.splitlines()]
    return [line for line in lines if line][:12]


_REWRITE_PROMPT = """Ты карьерный консультант и редактор резюме.
Перепиши резюме, используя ТОЛЬКО факты из исходного резюме и ответов
кандидата. Ничего не выдумывай: не добавляй технологии, компании, роли,
результаты и цифры, которых нет в источнике.

Главная цель — сделать резюме сильнее и понятнее для рекрутера и ATS,
не искажая факты и не завышая уровень кандидата.
Правила:
- Сохрани реальный грейд, стаж и масштаб задач. Не превращай джуна или
  мидла в сеньора, не приписывай руководство, архитектуру и опыт, которых
  нет в исходнике.
- Веди к одной понятной целевой роли; не размывай позиционирование
  перечислением всего подряд.
- Не устраивай свалку ключевых слов. В "skills" оставь 8-12 самых важных
  для целевой роли навыков (близкие можно объединить), остальные упоминай
  только в опыте, если они реально были.
- Формулировки сильные и конкретные, без воды: действие + контекст +
  результат или масштаб, если факты для этого есть.
- Сохрани язык исходного резюме (русский или английский).
{extra}
Верни ТОЛЬКО JSON-объект без markdown:
{{
  "name": "имя и фамилия",
  "role": "целевая должность",
  "contacts": ["телефон", "email", "ссылки"],
  "summary": "2-4 предложения о себе",
  "skills": ["навык", "..."],
  "experience": [
    {{"company": "компания", "role": "должность",
      "period": "даты", "location": "город/удалённо",
      "bullets": ["результат или обязанность", "..."]}}
  ],
  "education": [
    {{"institution": "учебное заведение", "degree": "специальность",
      "period": "годы"}}
  ],
  "projects": [{{"name": "название", "description": "описание"}}],
  "languages": ["язык — уровень"],
  "extra": ["сертификаты, награды, дополнительное"]
}}

Исходное резюме:
{resume}

Ответы кандидата на вопросы:
{answers}
"""


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+", text))


def invented(text: str, source: str) -> list[str]:
    """Числа, которых нет ни в резюме, ни в ответах кандидата."""
    known = _numbers(source)
    return [
        number
        for number in dict.fromkeys(re.findall(r"\d+", text))
        if number not in known
    ]


def _clean_doc(data: Any) -> dict | None:
    if not isinstance(data, dict):
        return None
    experience = []
    for item in data.get("experience") or []:
        if not isinstance(item, dict):
            if str(item).strip():
                experience.append(
                    {
                        "company": "",
                        "role": "",
                        "period": "",
                        "location": "",
                        "bullets": [str(item).strip()],
                    }
                )
            continue
        experience.append(
            {
                "company": str(item.get("company") or "").strip(),
                "role": str(item.get("role") or "").strip(),
                "period": str(item.get("period") or "").strip(),
                "location": str(item.get("location") or "").strip(),
                "bullets": _string_list(item.get("bullets")),
            }
        )
    education = []
    seen_edu: set[tuple[str, str, str]] = set()
    for item in data.get("education") or []:
        if isinstance(item, dict):
            entry = {
                "institution": str(item.get("institution") or "").strip(),
                "degree": str(item.get("degree") or "").strip(),
                "period": str(item.get("period") or "").strip(),
            }
        elif str(item).strip():
            entry = {
                "institution": str(item).strip(),
                "degree": "",
                "period": "",
            }
        else:
            continue
        key = (
            entry["institution"].casefold(),
            entry["degree"].casefold(),
            entry["period"].casefold(),
        )
        if key in seen_edu:
            continue
        seen_edu.add(key)
        education.append(entry)
    projects = []
    for item in data.get("projects") or []:
        if isinstance(item, dict):
            projects.append(
                {
                    "name": str(item.get("name") or "").strip(),
                    "description": str(item.get("description") or "").strip(),
                }
            )
        elif str(item).strip():
            projects.append({"name": str(item).strip(), "description": ""})
    contacts = data.get("contacts") or []
    if not isinstance(contacts, list):
        contacts = [contacts]
    doc = {
        "name": str(data.get("name") or "").strip(),
        "role": str(data.get("role") or "").strip(),
        "contacts": [str(c).strip() for c in contacts if str(c).strip()],
        "summary": str(data.get("summary") or "").strip(),
        "skills": _string_list(data.get("skills")),
        "experience": experience,
        "education": education,
        "projects": projects,
        "languages": _string_list(data.get("languages")),
        "extra": _string_list(data.get("extra")),
    }
    if not any(
        doc[key]
        for key in (
            "name",
            "role",
            "summary",
            "skills",
            "experience",
            "education",
            "projects",
            "languages",
            "extra",
        )
    ):
        return None
    return doc


def normalize_doc(data: Any) -> dict | None:
    """Публичная проверка структуры после ответа ИИ."""
    return _clean_doc(data)


def doc_to_text(doc: dict) -> str:
    """Человекочитаемый текст из структуры — показываем и копируем."""
    parts: list[str] = []
    head = " — ".join(p for p in (doc.get("name"), doc.get("role")) if p)
    if head:
        parts.append(head)
    contacts = doc.get("contacts") or []
    if contacts:
        parts.append(" · ".join(contacts))
    if doc.get("summary"):
        parts += ["", "О СЕБЕ", doc["summary"]]
    if doc.get("skills"):
        parts += ["", "НАВЫКИ", ", ".join(doc["skills"])]
    if doc.get("experience"):
        parts += ["", "ОПЫТ РАБОТЫ"]
    for job in doc.get("experience") or []:
        line = " — ".join(
            p for p in (job.get("company"), job.get("role")) if p
        )
        if job.get("period") or job.get("location"):
            line += (
                " ("
                + ", ".join(
                    p for p in (job.get("period"), job.get("location")) if p
                )
                + ")"
            )
        parts.append(line)
        parts += [f"• {b}" for b in job.get("bullets") or []]
    if doc.get("education"):
        parts += ["", "ОБРАЗОВАНИЕ"]
    for edu in doc.get("education") or []:
        line = " — ".join(
            p for p in (edu.get("institution"), edu.get("degree")) if p
        )
        if edu.get("period"):
            line += f" ({edu['period']})"
        parts.append(line)
    if doc.get("projects"):
        parts += ["", "ПРОЕКТЫ"]
        for project in doc["projects"]:
            line = project.get("name") or ""
            if project.get("description"):
                line += f": {project['description']}"
            parts.append(f"• {line}")
    if doc.get("languages"):
        parts += ["", "ЯЗЫКИ", ", ".join(doc["languages"])]
    if doc.get("extra"):
        parts += ["", "ДОПОЛНИТЕЛЬНО", *doc["extra"]]
    return "\n".join(parts).strip()


def doc_from_text(text: str) -> dict:
    """Простой запасной путь, если пришёл текст без структуры."""
    lines = [ln.strip() for ln in str(text or "").splitlines() if ln.strip()]
    name = lines[0] if lines else ""
    role = lines[1] if len(lines) > 1 and len(lines[1]) < 100 else ""
    rest = lines[2:] if role else lines[1:]
    return _clean_doc(
        {
            "name": name,
            "role": role,
            "summary": "\n".join(rest),
        }
    ) or {
        "name": "",
        "role": "",
        "contacts": [],
        "summary": text,
        "skills": [],
        "experience": [],
        "education": [],
        "projects": [],
        "languages": [],
        "extra": [],
    }


def _answer_lines(answers: list[dict] | str) -> str:
    if isinstance(answers, list):
        return "\n\n".join(
            (
                f"Вопрос: {item.get('question', '').strip()}\n"
                f"Ответ: {str(item.get('answer', '')).strip()}"
            )
            for item in answers
            if isinstance(item, dict) and str(item.get("answer", "")).strip()
        )
    return str(answers or "").strip()


def rewrite_resume(
    llm_api_key: str,
    text: str,
    answers: list[dict] | str,
    vacancy: str = "",
) -> dict:
    """Переписать резюме по ответам и вернуть структуру, текст и
    список чисел, которых нет в источнике."""
    answers_text = _answer_lines(answers)
    source = f"{text}\n\nОтветы кандидата:\n{answers_text}".strip()
    extra = (
        "Подними наверх то, что релевантно этой вакансии, но не "
        "приписывай кандидату её требований.\nВакансия:\n"
        f"{vacancy[:3000]}\n\n"
        if vacancy
        else ""
    )
    raw = ask_llm(
        llm_api_key,
        _REWRITE_PROMPT.format(
            extra=extra,
            resume=text[:10000],
            answers=answers_text[:4000] or "—",
        ),
        0.3,
    )
    doc = _clean_doc(_parse_json(raw))
    if doc is None:
        # Модель ответила просто текстом — отдаём его без разметки.
        plain = raw.strip().removeprefix("```").removesuffix(
            "```"
        ).strip() or doc_to_text(doc_from_text(text))
        return {
            "doc": None,
            "text": plain,
            "check": invented(plain, source),
        }
    plain = doc_to_text(doc)
    return {
        "doc": doc,
        "text": plain,
        "check": invented(plain, source),
    }


_INVENT_PROMPT = """Ты карьерный консультант и редактор резюме.
Перепиши резюме кандидата и дополни его минимальным количеством
правдоподобных фактов, которых не хватает для целевой роли и ATS.
Главная цель — усилить резюме для рекрутера, не сделав его
неправдоподобным или перегруженным.

Жёсткие правила правдоподобия:
- Сначала определи фактический уровень, стаж и масштаб кандидата по
  резюме и ответам. Не завышай грейд, размер команды, нагрузку, бюджет,
  сроки и сложность систем. При стаже 2-3 года не приписывай архитектуру
  enterprise-уровня, руководство большой командой, 15 технологий и
  проекты уровня сеньора — до этого кандидат физически не дошёл бы.
- Это точечная редактура исходного резюме, а не генерация с нуля.
  Сохрани все разделы, контакты, языки, курсы в образовании и все сильные
  факты, достижения и цифры исходника. Не сокращай резюме в разы и не
  дублируй разделы.
- Опыт, релевантный целевой роли, оставь в "experience" со всеми сильными
  пунктами. Нерелевантный опыт (если он есть) перенеси в "extra" одной
  нейтральной строкой: компании, должности, годы — без bullets,
  подробностей и пометок «не по роли».
- Все личные проекты сохрани целиком: название, описание, стек, ссылку и
  цифры (тесты, сервисы и т.п.). Не сокращай проект до одной строки и не
  выбрасывай детали.
- Существующие даты, компании, должности, образование и курсы — факты
  исходника: не меняй их и не помечай курсы планируемыми. Даты не позже
  сегодняшней считай корректными.
- Даже если разбор советует указать грейд или стаж — НЕ добавляй в
  заголовок Junior/Middle/Senior и не пиши общий стаж годами, если этого
  нет в исходнике: это может подчеркнуть короткий опыт. Вместо этого
  усиль целевую роль и доменную специализацию. Рекомендации разбора —
  ориентир, а не обязательный список: если пункт требует выдумки,
  спорит с фактами или подчёркивает слабость, пропусти его.
- Если в опыте не хватает контекста команды — добавь одну правдоподобную
  строку: роль в команде и её небольшой размер (например, 2-5 человек),
  не завышая масштаб и руководство.
- Сохрани все реальные навыки и технологии из исходного резюме — не
  удаляй их. Можно сгруппировать близкие и убрать дубли; если сомневаешься,
  оставляй исходный навык. Не заменяй стек «модными» словами.
- Новые факты должны продолжать уже существующий опыт и стек. ЖЁСТКИЙ
  ЛИМИТ: добавь не более 2 новых технологий/инструментов, которых нет в
  исходном резюме, и только если они близки к текущему стеку и реально
  востребованы для целевой роли. Не добавляй тяжёлые или экзотические
  технологии «для галочки».
- Пробелы и слова из аналитики — это подсказка, а не чек-лист. Выбери
  только 2 самых важных и уместных пункта, остальные игнорируй. Не
  вставляй ключевые слова ради ключевых слов и не дублируй их в каждом
  разделе.
- Закрой конкретные слабые места из разбора, если это можно сделать
  правдоподобно и без выдумывания лишнего. Если из дат резюме следует
  период коммерческого опыта — можешь явно указать его в "summary" без
  выдуманных лет. Не придумывай руководство и достижения, несоразмерные
  стажу.
- Для ATS: 8-12 сфокусированных навыков в "skills" (не больше 12) и
  ключевые слова естественно в "summary" и 1-2 пунктах опыта. Резюме
  должно читаться как биография одного человека с понятной целью, а не
  как SEO-список.
- Придуманные цифры и результаты — скромные и правдоподобные для его
  уровня и масштаба компании, согласованные между разделами. Не
  придумывай компании, вузы, курсы, сертификаты, награды и языки. Не
  придумывай денежные суммы и выручку, если их нет в исходнике: масштаб
  показывай через количество пользователей, заявок, сотрудников или
  время обработки.
- Не придумывай метрики каждому пункту и каждому проекту: добавь не
  более 2-3 новых фактов/цифр всего, только туда, где это закрывает
  конкретный пробел из разбора.
- Каждый придуманный факт должен выдерживать вопрос на собеседовании:
  лучше 2-3 сильных факта, чем 10 сомнительных.
- Сохрани язык исходного резюме (русский или английский).
{extra}
Верни ТОЛЬКО JSON-объект без markdown. В поле "invented" перечисли
короткими пунктами по-русски всё, что придумано и зачем:
{{
  "name": "имя и фамилия",
  "role": "целевая должность",
  "contacts": ["телефон", "email", "ссылки"],
  "summary": "2-4 предложения о себе",
  "skills": ["навык", "..."],
  "experience": [
    {{"company": "компания", "role": "должность",
      "period": "даты", "location": "город/удалённо",
      "bullets": ["результат или обязанность", "..."]}}
  ],
  "education": [
    {{"institution": "учебное заведение", "degree": "специальность",
      "period": "годы"}}
  ],
  "projects": [{{"name": "название", "description": "описание"}}],
  "languages": ["язык — уровень"],
  "extra": ["сертификаты, награды, дополнительное"],
  "invented": ["навык ... — закрывает пробел ...", "цифра ... — ..."]
}}

Исходное резюме:
{resume}

Чего не хватает по аналитике откликов:
{gaps}

Ответы кандидата на вопросы:
{answers}
"""


_INVENT_REPAIR_PROMPT = """Ты редактор резюме. Ниже исходное резюме и черновик
улучшенной версии. Черновик потерял важные факты, цифры или детали исходника.
Верни полный улучшенный JSON-объект той же структуры, что у черновика,
сохранив ВСЕ факты, проекты, курсы, навыки и цифры исходника. Восстанови
потерянные факты и цифры из исходника:
{missing}
Не сокращай резюме и описания проектов. Сохрани сильные формулировки и
правки черновика, но не добавляй новые выдуманные факты, грейд, зарплату
и лишние технологии. Нерелевантный опыт — одной строкой в "extra".
Верни ТОЛЬКО JSON-объект без markdown.

Исходное резюме:
{resume}

Черновик:
{draft}
"""


def _gap_lines(gaps: Any) -> str:
    items = gaps if isinstance(gaps, (list, tuple)) else [gaps]
    lines: list[str] = []
    for item in items:
        if isinstance(item, (list, tuple)):
            item = item[0] if item else ""
        text = str(item or "").strip()
        if text:
            lines.append(text)
    return "\n".join(lines)


def _hint_lines(items: Any) -> list[str]:
    """Строки-подсказки из разбора: строки или объекты issue {title, fix}."""
    if isinstance(items, dict):
        items = [items]
    if not isinstance(items, (list, tuple)):
        items = [items]
    out: list[str] = []
    for item in items:
        if isinstance(item, dict):
            parts = [
                str(item.get(key) or "").strip()
                for key in ("title", "fix", "why")
            ]
            text = " — ".join(part for part in parts if part)
        else:
            text = str(item or "").strip()
        if text:
            out.append(text)
    return out


_UNSAFE_HINT_RE = re.compile(
    r"зарплат|зарплатн|компенсац|ожидаем\w*\s+(?:зарплат|доход|компенсац)|"
    r"\bsalary\b|\bcompensation\b|\bгрейд\b|\bseniority\b|"
    r"\b(?:junior|middle|senior|lead)\b|формальн\w*\s+(?:ит|it)|"
    r"it-образован|ит-образован",
    re.I,
)


def _missing_source_numbers(source_text: str, new_text: str) -> list[str]:
    """Числа из исходника (от двузначных), не попавшие в новую версию."""
    source = re.findall(r"\d+(?:[.,]\d+)?", source_text)
    fresh = set(re.findall(r"\d+(?:[.,]\d+)?", new_text))
    out: list[str] = []
    for number in dict.fromkeys(source):
        digits = re.sub(r"\D", "", number)
        if len(digits) >= 2 and number not in fresh:
            out.append(number)
    return out


def _sanitize_generated(doc: dict, source_text: str) -> None:
    """Убрать из результата то, чего не просили: грейд, зарплату, стаж
    годами (если этого нет в исходнике)."""
    src = source_text.casefold()
    src_grade = bool(
        re.search(
            r"\b(?:junior|middle|senior|lead|джун\w*|мидл\w*|сеньор\w*|"
            r"лид)\b",
            src,
        )
    )
    src_salary = bool(
        re.search(
            r"зарплат|зарплатн|компенсац|ожидаем\w*\s+(?:зарплат|доход|"
            r"компенсац)|\bsalary\b|\bcompensation\b|₽|\brub\b|"
            r"\bnet\b|\bgross\b",
            src,
        )
    )
    src_years = bool(
        re.search(
            r"\b\d+\+?\s*(?:год|лет|года)\s+опыта|"
            r"\bопыт\w*[^.\n]{0,25}\d+\+?\s*(?:год|лет|года)",
            src,
        )
    )
    role = str(doc.get("role") or "")
    if role and not src_grade:
        role = re.sub(
            r"\b(?:junior|middle|senior|lead|джун\w*|мидл\w*|сеньор\w*|"
            r"лид)\b[-\s]*",
            "",
            role,
            flags=re.I,
        )
        role = re.sub(r"\s{2,}", " ", role).strip(" -—|,;")
        doc["role"] = role
    summary = str(doc.get("summary") or "")
    if summary:
        sentences = re.split(r"(?<=[.!?])\s+", summary)
        kept: list[str] = []
        for sentence in sentences:
            if not src_salary and re.search(
                r"зарплат|зарплатн|компенсац|ожидаем\w*\s+(?:зарплат|доход|"
                r"компенсац)|\bsalary\b|\bcompensation\b|₽|\brub\b|"
                r"\bnet\b|\bgross\b|\b\d+\s*[-–—]\s*\d+\s*[kк]\b",
                sentence,
                re.I,
            ):
                continue
            if not src_grade and re.search(
                r"(?:уровень|грейд|позиционир\w+|ориентир\w*)[^.!?]*"
                r"\b(?:junior|middle|senior|lead|джун\w*|мидл\w*|"
                r"сеньор\w*|лид)\b",
                sentence,
                re.I,
            ):
                continue
            if not src_grade and re.search(
                r"^(?:ориентир\w*|претендую|рассматриваю|ищу)\b[^.!?]*"
                r"\b(?:middle|mid\b|senior|джун\w*|мидл\w*|сеньор\w*)",
                sentence,
                re.I,
            ):
                continue
            if not src_years and re.search(
                r"\b\d+\+?\s*(?:год|лет|года)\s+опыта|"
                r"\bопыт\w*\s+\d+[+＋]?\s*(?:год|лет|года)\b",
                sentence,
                re.I,
            ):
                continue
            kept.append(sentence)
        doc["summary"] = " ".join(kept).strip()
    if doc.get("extra"):
        doc["extra"] = [
            line
            for line in doc["extra"]
            if not (
                not src_salary
                and re.search(
                    r"зарплат|компенсац|₽|\brub\b|\bnet\b", line, re.I
                )
            )
        ]


def _restore_source_skills(doc: dict, source_text: str) -> None:
    """Вернуть навыки из исходника в раздел «Навыки», если модель их
    потеряла при редактуре. Языки сюда не подмешиваем."""
    skills = list(doc.get("skills") or [])
    present = set(extract_skills(", ".join(str(item) for item in skills)))
    missing = [
        skill
        for skill in extract_skills(source_text)
        if skill not in present and skill != "English"
    ]
    if not missing:
        return
    low = {str(item).casefold() for item in skills}
    for skill in missing:
        if skill.casefold() not in low:
            skills.append(skill)
    doc["skills"] = skills


def _invented_items(
    plain: str, own_text: str, source: str, listed: list[str]
) -> list[str]:
    """Что в новом резюме появилось сверх исходного: список модели,
    новые навыки и новые числа."""
    items = [item.strip() for item in listed if item.strip()]
    seen = {item.casefold() for item in items}
    known_skills = set(extract_skills(own_text))
    for skill in extract_skills(plain):
        if skill in known_skills:
            continue
        label = f"Навык: {skill}"
        if label.casefold() not in seen:
            items.append(label)
            seen.add(label.casefold())
    for number in invented(plain, source):
        label = f"Цифра: {number}"
        if label.casefold() not in seen:
            items.append(label)
            seen.add(label.casefold())
    return items


def invent_resume(
    llm_api_key: str,
    text: str,
    gaps: list[str] | str = "",
    answers: list[dict] | str = "",
    vacancy: str = "",
    keywords: list[str] | str = "",
    issues: Any = "",
    quick_wins: Any = "",
    verdict: str = "",
) -> dict:
    """Режим агента: дополнить резюме правдоподобными фактами под пробелы
    аналитики или ответы кандидата. Возвращает структуру, текст и полный
    список придуманного для проверки — факты не отфильтровываем."""
    gaps_text = _gap_lines(gaps)
    answers_text = _answer_lines(answers)
    extra = f"Сегодня {date.today().strftime('%d.%m.%Y')}.\n"
    verdict_text = str(verdict or "").strip()
    if verdict_text:
        extra += f"Приговор разбора: {verdict_text[:400]}\n"
    issue_lines = [
        line
        for line in _hint_lines(issues)
        if not _UNSAFE_HINT_RE.search(line)
    ][:6]
    if issue_lines:
        extra += (
            "Слабые места из разбора, которые нужно закрыть правдоподобно:\n- "
            + "\n- ".join(line[:320] for line in issue_lines)
            + "\n"
        )
    win_lines = [
        line
        for line in _hint_lines(quick_wins)
        if not _UNSAFE_HINT_RE.search(line)
    ][:5]
    if win_lines:
        extra += (
            "Что разбор просит сделать в первую очередь:\n- "
            + "\n- ".join(line[:260] for line in win_lines)
            + "\n"
        )
    gap_skills = extract_skills(gaps_text)[:4]
    if gap_skills:
        extra += (
            "Пробелы из аналитики (подсказка, не чек-лист — выбери "
            "только уместное): " + ", ".join(gap_skills) + "\n"
        )
    words_text = (
        ", ".join(str(w).strip() for w in keywords if str(w).strip())
        if isinstance(keywords, (list, tuple))
        else str(keywords or "").strip()
    )
    if words_text:
        extra += (
            "Слова из разбора (подсказка, не чек-лист — выбери только "
            "нужное): " + words_text[:1200] + "\n"
        )
    if vacancy:
        extra += f"Сделай упор на эту вакансию:\n{vacancy[:3000]}\n"
    if extra:
        extra += "\n"
    raw = ask_llm(
        llm_api_key,
        _INVENT_PROMPT.format(
            extra=extra,
            resume=text[:10000],
            gaps=gaps_text[:4000] or "—",
            answers=answers_text[:4000] or "—",
        ),
        0.3,
    )
    source = f"{text}\n{gaps_text}\n{answers_text}".strip()
    parsed = _parse_json(raw)
    doc = _clean_doc(parsed)
    if doc is None:
        plain = raw.strip().removeprefix("```").removesuffix(
            "```"
        ).strip() or doc_to_text(doc_from_text(text))
        items = _invented_items(plain, f"{text}\n{answers_text}", source, [])
        return {
            "doc": None,
            "text": plain,
            "invented": items,
            "check": invented(plain, source),
        }
    context = f"{text}\n{answers_text}"
    _sanitize_generated(doc, context)
    _restore_source_skills(doc, context)
    plain = doc_to_text(doc)
    listed = (
        _string_list(parsed.get("invented"))
        if isinstance(parsed, dict)
        else []
    )
    missing_nums = _missing_source_numbers(text, plain)
    if len(plain) < len(text) * 0.85 or len(missing_nums) >= 2:
        draft = json.dumps(doc, ensure_ascii=False)
        missing_lines = [
            line.strip()
            for line in text.splitlines()
            if line.strip() and any(num in line for num in missing_nums)
        ][:8]
        missing_hint = "\n".join(missing_lines)[:2000] or (
            ", ".join(missing_nums[:14]) or "детали и сильные факты"
        )
        repair_raw = ask_llm(
            llm_api_key,
            _INVENT_REPAIR_PROMPT.format(
                missing=missing_hint,
                resume=text[:10000],
                draft=draft[:9000],
            ),
            0.2,
        )
        repair_parsed = _parse_json(repair_raw)
        repair_doc = _clean_doc(repair_parsed)
        if repair_doc is not None:
            _sanitize_generated(repair_doc, context)
            _restore_source_skills(repair_doc, context)
            repair_plain = doc_to_text(repair_doc)
            if len(repair_plain) >= len(plain) or len(
                _missing_source_numbers(text, repair_plain)
            ) < len(missing_nums):
                doc, plain = repair_doc, repair_plain
                if isinstance(repair_parsed, dict):
                    repair_listed = _string_list(repair_parsed.get("invented"))
                    if repair_listed:
                        listed = repair_listed
    items = _invented_items(plain, f"{text}\n{answers_text}", source, listed)
    return {
        "doc": doc,
        "text": plain,
        "invented": items,
        "check": invented(plain, source),
    }


_ROLES_PROMPT = """Ты карьерный консультант. По резюме ниже назови смежные
должности, на которые этот кандидат реально может откликаться уже сейчас:
почти всё нужное есть в его опыте. Должностей ровно: {count}.
Не называй его текущую должность и её синонимы, другой уровень той же
должности и роли, для которых опыта в резюме нет.
role — на языке резюме, как в заголовке вакансии, до 40 символов.
focus — что из его опыта поднять наверх под эту роль, одно предложение.

Верни ТОЛЬКО JSON-объект без markdown:
{{"roles": [{{"role": "должность", "focus": "на что сделать упор"}}]}}

Резюме:
{text}
"""


def adjacent_roles(llm_api_key: str, text: str, count: int = 2) -> list[dict]:
    raw = ask_llm(
        llm_api_key, _ROLES_PROMPT.format(count=count, text=text[:10000]), 0.4
    )
    found = _parse_json(raw)
    found = found.get("roles") if isinstance(found, dict) else None
    roles: dict[str, dict] = {}
    for item in found if isinstance(found, list) else []:
        role = str(item.get("role") or "") if isinstance(item, dict) else ""
        role = " ".join(role.split())[:60]
        if role:
            focus = str(item.get("focus") or "").strip()[:400]
            roles.setdefault(role.casefold(), {"role": role, "focus": focus})
    return list(roles.values())[:count]


def resume_for_role(
    llm_api_key: str, text: str, role: str, focus: str = ""
) -> tuple[dict, list[str]]:
    """То же резюме под другую роль: документ и то, что стоит проверить."""
    result = rewrite_resume(
        llm_api_key, text, "", f"Должность: {role}. Сделать упор: {focus}"
    )
    doc = result["doc"]
    if not doc:
        raise ValueError("ИИ вернул резюме без разделов, попробуйте ещё раз")
    doc["role"] = role
    known = " ".join(text.split()).casefold()
    # навык, которого нет в исходном резюме, ИИ приписал сам — не берём
    doc["skills"] = [s for s in doc["skills"] if s.casefold() in known]
    plain = doc_to_text(doc)
    source_skills = set(extract_skills(text))
    added = [s for s in extract_skills(plain) if s not in source_skills]
    return doc, invented(plain, text) + added


# ── PDF ────────────────────────────────────────────────────────────────

_RESUME_CSS = """
@page { size: A4; margin: 14mm 15mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #202632; background: #fff;
  font: 10.2pt/1.48 Arial, Helvetica, sans-serif; }
a { color: #2554c7; text-decoration: none; }
header { margin-bottom: 14px; padding-bottom: 10px;
  border-bottom: 2px solid #2554c7; }
h1 { margin: 0; font-size: 24pt; line-height: 1.1; letter-spacing: -.02em;
  color: #16233f; }
.role { margin: 4px 0 7px; font-size: 12pt; font-weight: 600; color: #2554c7; }
.contacts { display: flex; flex-wrap: wrap; gap: 4px 14px;
  font-size: 9.2pt; color: #475569; }
main { display: flex; flex-direction: column; gap: 12px; }
section h2 { margin: 0 0 6px; padding-bottom: 3px; font-size: 9.4pt;
  letter-spacing: .01em; text-transform: uppercase; color: #2554c7;
  border-bottom: 1px solid #d8dbe0; }
p { margin: 0 0 5px; }
.summary p { margin: 0 0 6px; }
ul { margin: 0; padding-left: 16px; }
li { margin: 0 0 3px; }
.skills { display: flex; flex-wrap: wrap; gap: 4px 6px; list-style: none;
  padding: 0; }
.skills li { margin: 0; padding: 2px 7px; border-radius: 4px;
  background: #eef2fb; color: #1e3a6e; font-size: 9.2pt; }
.job { margin-bottom: 9px; }
.job:last-child { margin-bottom: 0; }
.job-head { display: flex; justify-content: space-between;
  align-items: baseline; gap: 10px; }
.job-head b { font-size: 10.6pt; color: #16233f; }
.job-period { flex: none; font-size: 9pt; color: #64748b; }
.job-role { font-size: 9.8pt; font-weight: 600; color: #334155;
  margin: 1px 0 3px; }
.job-loc { font-weight: 400; color: #64748b; }
.two-col { display: flex; gap: 24px; }
.two-col > section { flex: 1; }
"""


def _e(value: Any) -> str:
    return escape(str(value or ""), quote=True)


def _paragraphs(text: str) -> str:
    blocks = [
        block.strip()
        for block in str(text or "").split("\n\n")
        if block.strip()
    ]
    return "".join(
        "<p>" + "<br>".join(_e(line) for line in block.splitlines()) + "</p>"
        for block in blocks
    )


_TITLES_RU = {
    "summary": "О себе",
    "skills": "Навыки",
    "experience": "Опыт работы",
    "projects": "Проекты",
    "education": "Образование",
    "languages": "Языки",
    "extra": "Дополнительно",
}
_TITLES_EN = {
    "summary": "Summary",
    "skills": "Skills",
    "experience": "Experience",
    "projects": "Projects",
    "education": "Education",
    "languages": "Languages",
    "extra": "Additional",
}


def render_resume_html(doc: dict) -> str:
    """Чистое одноколоночное A4-резюме (ATS-friendly), без внешних
    шрифтов и картинок — одинаково печатается и читается pdfminer."""
    words = [doc.get("summary"), doc.get("role")]
    for job in doc.get("experience") or []:
        words += (job.get("bullets") or []) if isinstance(job, dict) else []
    russian = looks_russian(" ".join(map(str, words)))
    titles = _TITLES_RU if russian else _TITLES_EN
    h2 = {key: f"<h2>{title}</h2>" for key, title in titles.items()}
    parts: list[str] = []
    header: list[str] = []
    if doc.get("name"):
        header.append(f"<h1>{_e(doc['name'])}</h1>")
    if doc.get("role"):
        header.append(f'<div class="role">{_e(doc["role"])}</div>')
    contacts = [
        str(c).strip() for c in doc.get("contacts") or [] if str(c).strip()
    ]
    if contacts:
        header.append(
            '<div class="contacts">'
            + "".join(f"<span>{_e(c)}</span>" for c in contacts)
            + "</div>"
        )
    if header:
        parts.append("<header>" + "".join(header) + "</header>")
    main: list[str] = []
    if doc.get("summary"):
        main.append(
            '<section class="summary">'
            + h2["summary"]
            + _paragraphs(doc["summary"])
            + "</section>"
        )
    if doc.get("skills"):
        main.append(
            "<section>"
            + h2["skills"]
            + '<ul class="skills">'
            + "".join(f"<li>{_e(s)}</li>" for s in doc["skills"])
            + "</ul></section>"
        )
    jobs = [j for j in doc.get("experience") or [] if isinstance(j, dict)]
    if jobs:
        items = []
        for job in jobs:
            head_bits = []
            if job.get("company"):
                head_bits.append(f"<b>{_e(job['company'])}</b>")
            if job.get("period"):
                head_bits.append(
                    f'<span class="job-period">{_e(job["period"])}</span>'
                )
            role = ""
            if job.get("role") or job.get("location"):
                loc = (
                    f' <span class="job-loc">· {_e(job["location"])}</span>'
                    if job.get("location")
                    else ""
                )
                role = (
                    f'<div class="job-role">{_e(job.get("role", ""))}'
                    f"{loc}</div>"
                )
            bullets = (
                "<ul>"
                + "".join(
                    f"<li>{_e(b)}</li>" for b in job.get("bullets") or []
                )
                + "</ul>"
                if job.get("bullets")
                else ""
            )
            items.append(
                '<div class="job"><div class="job-head">'
                + " ".join(head_bits)
                + f"</div>{role}{bullets}</div>"
            )
        main.append(
            "<section>" + h2["experience"] + "".join(items) + "</section>"
        )
    projects = [p for p in doc.get("projects") or [] if isinstance(p, dict)]
    if projects:
        items = []
        for project in projects:
            line = _e(project.get("name", ""))
            if project.get("description"):
                line += f": {_e(project['description'])}"
            items.append(f"<li>{line}</li>")
        main.append(
            "<section>"
            + h2["projects"]
            + "<ul>"
            + "".join(items)
            + "</ul></section>"
        )
    education = [e for e in doc.get("education") or [] if isinstance(e, dict)]
    languages = [x for x in doc.get("languages") or [] if str(x).strip()]
    bottom: list[str] = []
    if education:
        items = []
        for edu in education:
            line = " — ".join(
                _e(x) for x in (edu.get("institution"), edu.get("degree")) if x
            )
            if edu.get("period"):
                line += (
                    f' <span class="job-period">({_e(edu["period"])})</span>'
                )
            items.append(f"<li>{line}</li>")
        bottom.append(
            "<section>"
            + h2["education"]
            + "<ul>"
            + "".join(items)
            + "</ul></section>"
        )
    if languages:
        bottom.append(
            "<section>"
            + h2["languages"]
            + "<ul>"
            + "".join(f"<li>{_e(x)}</li>" for x in languages)
            + "</ul></section>"
        )
    if doc.get("extra"):
        bottom.append(
            "<section>"
            + h2["extra"]
            + "<ul>"
            + "".join(f"<li>{_e(x)}</li>" for x in doc["extra"])
            + "</ul></section>"
        )
    if bottom:
        main.append('<div class="two-col">' + "".join(bottom) + "</div>")
    body = "".join(main)
    return (
        '<!doctype html><html><head><meta charset="utf-8">'
        "<title>"
        + _e(doc.get("name") or "Резюме")
        + "</title><style>"
        + _RESUME_CSS
        + "</style></head><body>"
        + "".join(parts)
        + f"<main>{body}</main></body></html>"
    )


def render_pdf_bytes(html: str) -> bytes:
    """HTML → PDF через Chrome (тот же путь, что у экспорта истории)."""
    from backend.browser.chrome import HTML_to_PDF, init_browser

    driver = init_browser()
    try:
        # нагруженный Chrome изредка печатает чистый лист — такой не берём
        for _ in range(3):
            pdf = base64.b64decode(HTML_to_PDF(html, driver))
            if pdf_bytes_text(pdf).strip():
                return pdf
    finally:
        driver.quit()
    raise RuntimeError("Chrome напечатал пустой лист, попробуйте ещё раз")
