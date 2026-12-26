from __future__ import annotations

import re

from backend.core.logging import logger
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.outreach.ats import discover_ats, fetch_jobs
from backend.outreach.boards import fetch_hn_hiring, fetch_trudvsem, fetch_wwr
from backend.outreach.jsonld import fetch_jsonld_jobs

# Слова, которые есть почти в любой должности и ничего не говорят о
# специализации — без них "Python-разработчик" сводится к "python".
_GENERIC_WORDS = {
    "developer",
    "разработчик",
    "engineer",
    "инженер",
    "программист",
    "senior",
    "middle",
    "junior",
    "lead",
    "specialist",
    "специалист",
    "remote",
    "удаленно",
    "удалённо",
    "software",
}
_WORD_RE = re.compile(r"[\w+#.]+")


def matches_positions(job: Job, positions: list[str]) -> bool:
    """Все значимые слова хотя бы одной из positions есть в названии.
    ponytail: по словам, без синонимов ("Python" не найдёт "Django-
    разработчик") — расширить positions, если не хватает."""
    if not positions:
        return True
    title = job.role.casefold().replace(
        "питон", "python"
    )  # «Питон-разработчик» с «Работы России»
    for position in positions:
        words = [
            w
            for w in _WORD_RE.findall(position.casefold())
            if w not in _GENERIC_WORDS
        ]
        if words and all(w in title for w in words):
            return True
    return False


class DirectSource:
    """Сайты компаний (direct.companies) + We Work Remotely + Hacker
    News «Who is hiring» + «Работа России». Сбой одного источника или компании не
    останавливает остальные."""

    def search(self, preferences: dict) -> list[Job]:
        config = preferences.get("direct") or {}
        jobs: list[Job] = []
        for company in config.get("companies") or []:
            company = dict(company)
            if company.get("parser") == "jsonld":
                # Самописный сайт из реестра разведки: JobPosting из JSON-LD.
                url = company.get("careers_url") or company.get("website")
                if not url:
                    continue
                try:
                    jobs.extend(fetch_jsonld_jobs(url))
                except Exception as e:
                    logger.warning(f"direct: {company.get('name')}: {e}")
                continue
            if not company.get("ats") and company.get("website"):
                found = discover_ats(company["website"])
                if found is not None:
                    company["ats"], company["slug"] = found
                else:
                    # ATS не нашли — пробуем стандартную разметку JobPosting.
                    url = company.get("careers_url") or company["website"]
                    try:
                        jsonld_jobs = fetch_jsonld_jobs(url)
                    except Exception as e:
                        logger.warning(f"direct: {company.get('name')}: {e}")
                        jsonld_jobs = []
                    if jsonld_jobs:
                        jobs.extend(jsonld_jobs)
                    else:
                        logger.warning(
                            f"direct: у {company.get('name')} не нашли ATS на "
                            f"{company['website']} — пропускаю."
                        )
                    continue
            if not company.get("ats") or not company.get("slug"):
                continue
            company.setdefault("name", company["slug"])
            try:
                jobs.extend(fetch_jobs(company))
            except Exception as e:
                logger.warning(f"direct: {company['name']}: {e}")
        positions = effective_list(preferences, "direct", "positions")
        # «Работа России» ищет по смыслу должности: «Python Backend Developer» → «python backend»
        queries = [
            " ".join(
                w
                for w in _WORD_RE.findall(p.casefold())
                if w not in _GENERIC_WORDS
            )
            for p in positions
        ] or ["python"]
        for enabled, fetch, name in (
            (config.get("wwr", True), fetch_wwr, "We Work Remotely"),
            (config.get("hn", True), fetch_hn_hiring, "HN Who is hiring"),
            (
                config.get("trudvsem", True),
                lambda: fetch_trudvsem(
                    queries, int(config.get("trudvsem_days", 30))
                ),
                "Работа России",
            ),
        ):
            if not enabled:
                continue
            try:
                jobs.extend(fetch())
            except Exception as e:
                logger.warning(f"direct: {name}: {e}")

        return [
            job
            for job in jobs
            if matches_positions(job, positions)
            and passes_blacklists(job, preferences)
        ]
