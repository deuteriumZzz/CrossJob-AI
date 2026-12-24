"""Аналитика по откликам из hh и по выдаче вакансий."""

import re
from collections import Counter
from statistics import median
from typing import Any

from backend.ai import provider_chain
from backend.platforms.headhunter import resume_review

_WORD = re.compile(r"[a-zа-яё+#]{2,}", re.IGNORECASE)
_SKIP = set("на по и или в с от до для the of and".split())

_GAPS_PROMPT = (
    "Сравни резюме кандидата с требованиями вакансий рынка. Перечисли, чего "
    "из часто требуемого в резюме нет: по пункту на строку, самые частые "
    "сверху, не больше 8, с короткой пометкой, как закрыть. Только то, что "
    "есть в требованиях. Без markdown-разметки."
)


def negotiations(api: Any) -> list[dict[str, Any]]:
    """Последние отклики, не больше 500."""
    items: list[dict[str, Any]] = []
    for page in range(5):
        query = {"page": page, "per_page": 100, "order_by": "created_at"}
        batch = api.get("/negotiations", query)
        items += batch.get("items") or []
        if page + 1 >= (batch.get("pages") or 0):
            break
    return items


def _salaries(vacancies: list[dict]) -> int:
    """Медиана нижней границы в рублях, 0 — зарплат нет."""
    found = [
        s["from"]
        for s in (v.get("salary") for v in vacancies)
        if s and s.get("from") and s.get("currency") == "RUR"
    ]
    return int(median(found)) if found else 0


def report(items: list[dict[str, Any]]) -> dict[str, Any]:
    total: Counter[str] = Counter()
    groups: dict[str, dict[str, list[int]]] = {"resumes": {}, "words": {}}
    companies: dict[str, list[int]] = {}
    good, all_vacancies = [], []
    for item in items:
        state = (item.get("state") or {}).get("id") or ""
        invited = state.startswith(("invitation", "interview"))
        refused = state.startswith("discard")
        vacancy = item.get("vacancy") or {}
        all_vacancies.append(vacancy)
        total["sent"] += 1
        total["viewed"] += bool(item.get("viewed_by_opponent")) or invited
        total["invited"] += invited
        total["refused"] += refused
        if invited:
            good.append(vacancy)
        resume = (item.get("resume") or {}).get("title") or "Резюме"
        words = {w.lower() for w in _WORD.findall(vacancy.get("name") or "")}
        for kind, keys in (("resumes", [resume]), ("words", words - _SKIP)):
            for key in keys:
                row = groups[kind].setdefault(key, [0, 0])
                row[0] += 1
                row[1] += invited
        company = (vacancy.get("employer") or {}).get("name")
        if company:
            row = companies.setdefault(company, [0, 0])
            row[0] += refused
            row[1] += invited

    def top(rows: dict[str, list[int]], least: int) -> list[dict]:
        picked: list[dict[str, Any]] = [
            {"name": name, "sent": sent, "invited": invited}
            for name, (sent, invited) in rows.items()
            if sent >= least and invited
        ]
        picked.sort(key=lambda r: (-r["invited"] / r["sent"], -r["invited"]))
        return picked[:8]

    refusers: list[dict[str, Any]] = [
        {"name": name, "count": refused}
        for name, (refused, invited) in companies.items()
        if refused >= 2 and not invited
    ]
    refusers.sort(key=lambda r: -r["count"])
    return {
        "funnel": {
            k: total[k] for k in ("sent", "viewed", "invited", "refused")
        },
        "salary": _salaries(all_vacancies),
        "salary_invited": _salaries(good),
        "resumes": top(groups["resumes"], 1),
        "words": top(groups["words"], 5),
        "refusers": refusers[:10],
    }


def market(
    api: Any, config_dir: Any, resume: dict[str, Any], query: str
) -> dict[str, Any]:
    """Одна страница выдачи: зарплаты и чего не хватает резюме."""
    found = api.get(
        "/vacancies",
        {"text": query or resume.get("title") or "", "per_page": 100},
    )
    items = found.get("items") or []
    wanted = "\n".join(
        (v.get("snippet") or {}).get("requirement") or "" for v in items
    )
    result = {
        "found": found.get("found") or 0,
        "sample": len(items),
        "salary": _salaries(items),
        "gaps": "",
        "error": "",
    }
    try:
        result["gaps"] = provider_chain.ask(
            config_dir,
            _GAPS_PROMPT,
            f"Резюме:\n{resume_review.resume_text(resume)}\n\n"
            f"Требования вакансий:\n{wanted[:12000]}",
        )
    except ValueError as ex:  # цифры полезны и без ИИ
        result["error"] = str(ex)
    return result
