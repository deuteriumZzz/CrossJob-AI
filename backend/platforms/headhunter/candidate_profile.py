"""Что hh-агент знает о кандидате: профиль, стаж, выученные ответы."""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path
from typing import Any, Sequence

import yaml
from hh_applicant_tool.operations import apply_vacancies

from backend.ai.provider_chain import ask, load, read_config, write_config
from backend.browser.form_fields import worth_learning
from backend.jobs import pay
from backend.platforms.headhunter.chat_prompt import reply_chats
from backend.platforms.headhunter.resume_review import resume_text

# анкета о себе: то, чего в резюме hh обычно нет
PROFILE = {
    "salary": "Ожидаемая зарплата, ₽",
    "salary_abroad": "Доход для зарубежных вакансий, $",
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
        end = (
            date.fromisoformat(str(job["end"])[:10])
            if job.get("end")
            else today
        )
    except (KeyError, ValueError):
        return 0
    return max(0, (end.year - start.year) * 12 + end.month - start.month)


def profession_months(
    resume: dict[str, Any],
    today: date | None = None,
    positions: list[str] | None = None,
) -> int:
    """Запасное правило без ИИ — стаж в профессии по местам работы, а не
    total_experience (тот складывает всё подряд). В профессии — место, чья
    должность похожа на искомые должности (без них — на заголовок резюме).
    Профессия любая: ищешь капитаном — считается морской стаж."""
    jobs = resume.get("experience") or []
    if not jobs:
        return int((resume.get("total_experience") or {}).get("months") or 0)
    target = [p for p in positions or [] if str(p).strip()] or [
        resume.get("title") or ""
    ]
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
    config_dir: Path,
    resume: dict[str, Any],
    positions: list[str],
    today: date | None = None,
) -> int:
    """Стаж в искомой профессии: ИИ читает места работы резюме и отбирает
    те, что относятся к должностям из «Общих» (месяцы считает код, не
    модель). Ответ кэшируется в profession.json, пока не изменились
    должности или места работы; без ИИ — правило profession_months."""
    jobs = resume.get("experience") or []
    target = [p for p in positions if str(p).strip()] or [
        resume.get("title") or ""
    ]
    key = json.dumps(
        [
            target,
            [[j.get("position"), j.get("start"), j.get("end")] for j in jobs],
        ],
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
            text = ask(
                config_dir,
                _PROFESSION_PROMPT,
                f"Искомая профессия: {', '.join(target)}\n\nМеста работы:\n{lines}",
            )
            data = json.loads(text[text.index("{") : text.rindex("}") + 1])
            picked = sorted(
                {
                    int(i)
                    for i in data.get("relevant") or []
                    if 0 <= int(i) < len(jobs)
                }
            )
        except Exception:  # noqa: BLE001 — без нейросети работает правило
            picked = None
    months = (
        sum(_job_months(jobs[i], today) for i in picked)
        if picked is not None
        else profession_months(resume, today, target)
    )
    _sync_profile_years(
        config_dir,
        resume,
        cache.get("text"),
        months_text(months) if months else "",
    )
    path.write_text(
        json.dumps(
            {
                "key": key,
                "months": months,
                "text": months_text(months) if months else "",
                "by": "ai" if picked is not None else "rule",
                "positions": target,
                "jobs": (
                    [jobs[i].get("position") for i in picked]
                    if picked is not None
                    else None
                ),
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return months


def _sync_profile_years(
    config_dir: Path, resume: dict[str, Any], old_auto: str | None, new: str
) -> None:
    """Стаж в анкете бота следует за расчётом, пока его не правили руками:
    пусто, прошлое автозначение или старый общий стаж round(total/12)."""
    saved = load_profile(config_dir)
    current = saved.get("years", "")
    total = (resume.get("total_experience") or {}).get("months")
    auto = {"", old_auto or ""} | (
        {str(round(total / 12))} if total else set()
    )
    if new and current in auto and current != new:
        save_profile(config_dir, {**saved, "years": new})


def months_text(months: int) -> str:
    """22 → «1 год 10 мес.» — так стаж и уходит в ответы работодателям."""
    years, rest = divmod(int(months), 12)
    word = (
        "год"
        if years % 10 == 1 and years % 100 != 11
        else (
            "года"
            if years % 10 in (2, 3, 4) and years % 100 not in (12, 13, 14)
            else "лет"
        )
    )
    parts = ([f"{years} {word}"] if years else []) + (
        [f"{rest} мес."] if rest else []
    )
    return " ".join(parts) or "меньше месяца"


def parse_months(text: str) -> int | None:
    """Обратно из анкеты: «1 год 10 мес.», «2 года», «1,5», «6» (лет)."""
    text = str(text or "").lower().replace(",", ".")
    years = re.search(r"(\d+(?:\.\d+)?)\s*(?:год|лет|г\b)", text)
    months = re.search(r"(\d+)\s*мес", text)
    if not years and not months:
        plain = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*", text)
        return round(float(plain.group(1)) * 12) if plain else None
    return round(float(years.group(1)) * 12 if years else 0) + (
        int(months.group(1)) if months else 0
    )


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
    Номера документов и согласия не запоминает, откуда бы они ни пришли.
    True — если что-то поменялось."""
    question, answer = " ".join(question.split())[:400], answer.strip()[:500]
    if answer and not worth_learning(question, "", answer):
        return False
    learned = load_learned(config_dir)
    if not question or learned.get(question, "") == answer:
        return False
    learned.pop(
        question, None
    )  # свежий ответ — в конец, старые уходят первыми
    if answer:
        learned[question] = answer
    learned = dict(list(learned.items())[-LEARNED_MAX:])
    config_dir.mkdir(parents=True, exist_ok=True)
    (config_dir / "learned_answers.json").write_text(
        json.dumps(learned, ensure_ascii=False), encoding="utf-8"
    )
    save_profile(
        config_dir, load_profile(config_dir)
    )  # промпты ответов в чатах тоже знают новое
    return True


def salary_abroad(data_folder: Path) -> str:
    """Доллары в год: из настроек Кейса, а пока не заданы — из старого файла
    job_application_profile.yaml."""
    own = load_profile(data_folder / "hh").get("salary_abroad")
    if own:
        return own
    try:
        text = (data_folder / "job_application_profile.yaml").read_text(
            "utf-8"
        )
        old = (yaml.safe_load(text) or {}).get("salary_expectations") or {}
    except (OSError, yaml.YAMLError):
        return ""
    return str(old.get("salary_range_usd") or "")


def money_abroad(config_dir: Path, questions: Sequence[dict] = ()) -> str:
    """Для ИИ: доход в валютах, когда спрашивают не о рублях."""
    money = pay.facts(
        salary_abroad(config_dir.parent), config_dir, questions=questions
    )
    return (
        "\n\nДоход, если вопрос о долларах, евро или другой зарубежной "
        "валюте (уже пересчитан, сам не пересчитывай; период не назван — "
        f"по-русски бери за месяц):\n{money}"
        if money
        else ""
    )


def profile_text(config_dir: Path, abroad: bool = False) -> str:
    """abroad — для зарубежных форм: без рублёвой зарплаты. В остальных нет
    долларовой: её сумму считает backend/jobs/pay.py."""
    saved = load_profile(config_dir)
    hidden = {"salary_abroad", "salary" if abroad else ""}
    lines = [
        f"- {PROFILE[k]}: {v}"
        for k, v in saved.items()
        if v and k in PROFILE and k not in hidden
    ]
    text = (
        "\n\nАнкета кандидата, отвечай по ней:\n" + "\n".join(lines)
        if lines
        else ""
    )
    learned = load_learned(config_dir)
    if abroad:
        learned = {q: a for q, a in learned.items() if not pay.about(q)}
    if learned:
        text += (
            "\n\nКандидат сам отвечал на такие вопросы анкет (source «learned»):\n"
            + "\n".join(f"- {q}: {a}" for q, a in learned.items())
        )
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
    config = read_config(config_dir)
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
    write_config(config_dir, config)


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
