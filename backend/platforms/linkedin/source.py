"""Поиск LinkedIn маленькими порциями.

Без входа LinkedIn отвечает 429 уже на двенадцатый запрос подряд (вживую
25.12). Найти вакансии дёшево — 60 за запрос, прочитать дорого — запрос на
каждую. Поэтому найденное копится в файле, лишнее отпадает по названию, а
читает ход лучшие по названию. Отказ посреди хода ничего не теряет — после
паузы продолжим с того же места."""

import json
import re
from collections.abc import Callable
from dataclasses import asdict
from itertools import product
from pathlib import Path
from time import time

import httpx

from backend.core.file_lock import atomic_write_text
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog, max_new_per_run
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.filters import (
    levels,
    linkedin_search_params,
    remote_only,
    title_breaks_filters,
    title_rank,
)
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.platforms.common.settings import platform_search
from backend.platforms.linkedin.http_search import (
    load_public_description,
    search_public_jobs,
)

# Допуск к гостайне и язык страны: по названию ясно, что мимо.
# ponytail: считаем, что человек пишет на LinkedIn по-английски; другой язык
# появится в резюме — брать список языков оттуда.
_HOPELESS = re.compile(
    r"clearance|\bts/sci\b|polygraph|public trust|\bu\.?s\.? citizen|"
    r"d[ée]velopp|ing[ée]nieur|ingegnere|sviluppat|programmatore|entwickl|desarrollad|"
    r"programador|desenvolvedor|analista|ontwikkel|"
    r"\b(?:french|german|italian|spanish|dutch|polish|portuguese|japanese|"
    r"chinese|mandarin|korean|arabic|hebrew)[ -]speak",
    re.I,
)
QUEUE_FILE = ".linkedin_queue.json"
REQUESTS_PER_TURN = 8
SEARCHES_PER_TURN = 2  # остальные запросы хода — на чтение
POOL = 150  # столько непрочитанных хватает на полдня, больше не ищем
DEPTH = 6  # страниц на один поиск: 60 вакансий и ещё пять раз по 10
QUEUE_HOURS = 24  # раз в сутки собираем список заново: есть свежие
# Прочитанная вакансия выходит из очереди, когда попала в журнал. Те, что
# туда не пишутся (вторая вакансия компании), отдаём не больше трёх раз.
MAX_GIVEN = 3


class LinkedInSource:
    def __init__(self, driver):
        self.driver = driver

    @platform_search("linkedin")
    def search(self, preferences: dict) -> list[Job]:
        output = preferences.get("outputFileDirectory")
        path = Path(output) / QUEUE_FILE if output else None
        state = self._load(path, preferences)
        try:
            self._fill(state, preferences)
        finally:
            _save(path, state)  # и при отказе прочитанное остаётся
        ready = [item for item in state["items"] if item["read"]]
        for item in ready:
            item["given"] += 1
        _save(path, state)
        return [Job(**item["job"]) for item in ready]

    @staticmethod
    def _load(path: Path | None, preferences: dict) -> dict:
        """Очередь прошлого хода без того, что уже в журнале или больше не
        подходит под настройки; другой поиск или вчерашняя — с начала."""
        key = json.dumps(
            [
                _queries(preferences),
                (preferences.get("linkedin") or {}).get("locations"),
                linkedin_search_params(preferences),
            ],
            sort_keys=True,
        )
        fresh: dict = {"key": key, "at": time(), "next": 0, "items": []}
        try:
            state = json.loads(path.read_text("utf-8")) if path else fresh
        except (OSError, ValueError):
            return fresh
        if state.get("key") != key:
            return fresh
        if time() - state["at"] > QUEUE_HOURS * 3600:
            return fresh
        fresh_one = _filter(preferences)
        state["items"] = [
            item
            for item in state["items"]
            if item["given"] < MAX_GIVEN and fresh_one(Job(**item["job"]))
        ]
        return state

    @staticmethod
    def _fill(state: dict, preferences: dict) -> None:
        """Пополняет очередь парой поисков и читает из неё лучшие."""
        if any(item["read"] and not item["given"] for item in state["items"]):
            return  # прочитано до паузы: сначала разбираем их
        left = min(REQUESTS_PER_TURN, max_new_per_run(preferences, "linkedin"))
        failed: httpx.HTTPError | None = None
        with httpx.Client(
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=20,
            follow_redirects=False,
        ) as client:
            regions = (preferences.get("linkedin") or {}).get("locations")
            turns = list(product(_queries(preferences), regions or [""]))
            fresh_one = _filter(preferences)
            known = {_same(Job(**item["job"])) for item in state["items"]}
            ids = {item["job"]["external_id"] for item in state["items"]}
            ended = state.setdefault("ended", [])  # здесь вакансии кончились
            if len(ended) == len(turns):  # везде: новый круг
                ended.clear()
                state["next"] = 0
            searches = 0
            while left and len(ended) < len(turns):
                unread = sum(not item["read"] for item in state["items"])
                if searches >= SEARCHES_PER_TURN and (unread or failed):
                    break
                if unread >= POOL:
                    break
                page, turn = divmod(state["next"], len(turns))
                query, location = turns[turn]
                following = (state["next"] + 1) % (len(turns) * DEPTH)
                if turn in ended:
                    state["next"] = following
                    if not following:
                        ended.clear()
                    continue
                left -= 1
                searches += 1
                try:
                    found = search_public_jobs(
                        client, query, location, preferences, page
                    )
                    if not found:
                        ended.append(turn)
                except httpx.HTTPError as e:
                    failed = e  # один регион не срывает остальные
                    logger.warning(f"LinkedIn, регион «{location}»: {e}")
                    found = []
                state["next"] = following  # при отказе 429 повторим её же
                if not following:  # круг пройден
                    ended.clear()
                new = 0
                for job in found:
                    if (
                        job.external_id in ids
                        or _same(job) in known
                        or not fresh_one(job)
                    ):
                        continue
                    ids.add(job.external_id)
                    known.add(_same(job))
                    state["items"].append(
                        {"job": asdict(job), "read": False, "given": 0}
                    )
                    new += 1
                logger.info(
                    f"LinkedIn, «{query}», {location or 'весь мир'}, "
                    f"страница {page + 1}: "
                    f"новых подходящих {new} из {len(found)}"
                )
            state["items"].sort(
                key=lambda i: _rank(i["job"], preferences), reverse=True
            )
            for item in [i for i in state["items"] if not i["read"]][:left]:
                try:
                    job = load_public_description(client, Job(**item["job"]))
                    item.update(job=asdict(job), read=True)
                except httpx.HTTPError as e:
                    failed = e  # вакансию могли снять
                    state["items"].remove(item)
                    logger.warning(f"LinkedIn {item['job']['link']}: {e}")
        if failed and not state["items"]:
            raise failed


def _queries(preferences: dict) -> list[str]:
    """Что писать в строку поиска. Без входа LinkedIn не учитывает ни формат
    (f_WT), ни уровень (f_E) — вживую 25.12, — зато слова понимает. На один
    поиск он отдаёт не больше 60 вакансий, поэтому уровень — ещё и отдельный
    поиск; страны внутри него меняются по порядку."""
    named = [""] + [
        level.title() for level in levels(preferences) if level != "middle"
    ]
    remote = " remote" if remote_only(preferences) else ""
    return [
        f"{level} {position}{remote}".strip()
        for level in named
        for position in effective_list(preferences, "linkedin", "positions")
    ]


def _same(job: Job) -> tuple[str, str]:
    return job.role.strip().lower(), job.company.strip().lower()


def _filter(preferences: dict) -> Callable[[Job], bool]:
    """Стоит ли тратить запрос на чтение: не просмотрена (и под другим
    номером тоже), в компанию не откликались, по названию подходит."""
    output = preferences.get("outputFileDirectory")
    ids: set[str] = set()
    titles: set[tuple[str, str]] = set()
    companies: set[str] = set()
    if output:
        log = AppliedLog(Path(output) / "applied_log.json")
        ids, titles = log.seen_ids("linkedin"), log.seen_titles("linkedin")
        if preferences.get("apply_once_at_company"):
            companies = log.companies("linkedin")

    def fresh(job: Job) -> bool:
        return (
            job.external_id not in ids
            and _same(job) not in titles
            and _same(job)[1] not in companies
            and _fits(job, preferences)
        )

    return fresh


def _rank(job: dict, preferences: dict) -> int:
    rank = title_rank(
        job["role"], effective_list(preferences, "linkedin", "positions")
    )
    if remote_only(preferences):
        # «Spain» без города чаще всего и значит «удалённо по стране»
        place = job["location"]
        rank += 2 * ("remote" in job["role"].lower())
        rank += bool(place) and "," not in place and " Area" not in place
    return rank


def _fits(job: Job, preferences: dict) -> bool:
    # f_E=4 — это и middle, и senior: уровень добираем по названию
    return (
        not _HOPELESS.search(job.role)
        and not title_breaks_filters(job.role, preferences)
        and passes_blacklists(job, preferences)
    )


def _save(path: Path | None, state: dict) -> None:
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        atomic_write_text(path, json.dumps(state, ensure_ascii=False))
