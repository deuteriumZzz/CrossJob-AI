import re

from backend.core.logging import logger
from backend.jobs.applied_log import max_new_per_run, seen_ids_for
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.filters import (
    geekjob_search_params,
    misses_technology,
    posted_too_old,
    title_breaks_filters,
)
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.common.settings import platform_search
from backend.platforms.geekjob.client import GeekjobClient
from backend.platforms.geekjob.mapping import geekjob_vacancy_to_job

# Ограничиваем число страниц на позицию и карточек за прогон.
PAGES_PER_POSITION = 5
MAX_SEARCH_REQUESTS = 10
MAX_DETAILS_PER_RUN = 50

# Автоотклик есть (geekjob.auto_apply в work_preferences.yaml, см.
# pipeline.py → GeekjobClient.apply()) — best-effort клик
# по кнопке "Откликнуться" через Selenium, НЕ проверено на живом
# залогиненном аккаунте (вход у geekjob.ru только через OAuth
# соцсетей, см. auth.py — пароль пользователя туда никогда не
# вводится).


# GeekJob: 1 — прямой работодатель, 2 — агентство, 3 — частный рекрутер.
_AGENCY_TYPES = ("2", "3")
_FORMAT_FLAGS = {
    "rm": "remote",
    "ih": "inhouse",
    "pt": "parttime",
    "rl": "relocate",
}


def _breaks_site_filters(item: dict, filters: dict) -> bool:
    """Сайт подмешивает к выдаче вакансии мимо своих же фильтров, а
    «без агентств» не применяет совсем (вживую 24.12) — сверяем сами по
    данным выдачи. Чего в данных нет, то не отсеиваем."""
    formats = item.get("formats") or {}
    if any(
        key in filters and formats.get(name) is False
        for key, name in _FORMAT_FLAGS.items()
    ):
        return True
    if "na" in filters and item.get("company_type") in _AGENCY_TYPES:
        return True
    salary = item.get("salary")
    if "s" not in filters or salary is None:
        return False
    if not salary:
        return True
    if "₽" not in salary or salary.startswith("от"):
        return False  # чужая валюта или верх не назван
    amounts = [
        float(number) * (1000 if thousands else 1)
        for number, thousands in re.findall(
            r"(\d+(?:\.\d+)?)(K?)", salary.replace(" ", "")
        )
    ]
    return bool(amounts) and max(amounts) < int(filters["money"])


class GeekjobSource:
    def __init__(self, client: GeekjobClient):
        self.client = client

    @platform_search("geekjob")
    def search(self, preferences: dict) -> list[Job]:
        seen_ids: set = set()
        already_seen = seen_ids_for(preferences, "geekjob")
        max_new = min(
            max_new_per_run(preferences, "geekjob"), MAX_DETAILS_PER_RUN
        )
        opened = 0
        search_requests = 0
        jobs: list[Job] = []

        positions = effective_list(preferences, "geekjob", "positions")
        filters = geekjob_search_params(preferences)
        # Рядом с текстом сайт не смотрит на теги, а несколько тегов ищет
        # как «все сразу» (вживую 24.12), поэтому каждый тег — свой поиск
        # без текста, а должность сверяем по самой вакансии.
        tags = [t for t in filters.pop("t", "").split(",") if t]
        searches = [("", {**filters, "t": tag}) for tag in tags] or [
            (position, filters) for position in positions
        ]
        max_requests = max(MAX_SEARCH_REQUESTS, 2 * len(searches))

        for position, search_filters in searches:
            for page in range(1, PAGES_PER_POSITION + 1):
                if search_requests >= max_requests:
                    return jobs
                search_requests += 1
                # Ошибка одной страницы не должна прерывать поиск по остальным позициям.
                try:
                    items = self.client.search_vacancies(
                        position,
                        page=page,
                        filters=search_filters,
                    )
                except PlatformBlockedError:
                    raise
                except Exception as e:
                    logger.exception(
                        f"geekjob.ru поиск упал на "
                        f"'{position or search_filters}' стр.{page} — "
                        f"пропускаю, продолжаю со следующей позицией: {e}"
                    )
                    break
                if not items:
                    break

                for item in items:
                    vacancy_id = item["id"]
                    if vacancy_id in seen_ids:
                        continue
                    seen_ids.add(vacancy_id)
                    if vacancy_id in already_seen:
                        continue  # уже в журнале — страницу не открываем
                    if posted_too_old(item.get("posted_at", ""), preferences):
                        continue  # старше выбранного периода
                    if _breaks_site_filters(item, search_filters):
                        continue
                    if title_breaks_filters(
                        item.get("title", ""), preferences
                    ):
                        continue
                    if opened >= max_new:
                        return jobs
                    opened += 1

                    try:
                        detail_html = self.client.get_vacancy_html(vacancy_id)
                    except PlatformBlockedError:
                        raise
                    except Exception as e:
                        logger.exception(
                            f"geekjob.ru вакансия {vacancy_id} упала — "
                            f"пропускаю, продолжаю: {e}"
                        )
                        continue
                    job = geekjob_vacancy_to_job(detail_html, vacancy_id)
                    if not job.role:
                        continue  # вакансию сняли: вместо неё заглушка
                    text = f"{job.role} {job.description}"
                    wanted = [position] if position else positions
                    if wanted and all(
                        misses_technology(text, p) for p in wanted
                    ):
                        continue
                    if passes_blacklists(job, preferences):
                        jobs.append(job)

        return jobs
