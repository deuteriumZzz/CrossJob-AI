import itertools
from typing import Optional

from backend.core.logging import logger
from backend.jobs.applied_log import max_new_per_run, seen_ids_for
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.filters import (
    habr_qualifications,
    misses_technology,
    posted_too_old,
)
from backend.jobs.filters import remote_only as remote_only_filter
from backend.jobs.filters import (
    single_employment,
)
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.common.settings import platform_search
from backend.platforms.habr_career.client import HabrCareerClient
from backend.platforms.habr_career.mapping import (
    habr_vacancy_to_job,
    parse_search_dates,
    parse_search_results,
    parse_search_texts,
)

# Страницы /vacancies?q=...&page=N (20-25 вакансий на странице): идём, пока
# страница приносит что-то новое для этого поиска. Потолок — на случай, если
# сайт зациклит выдачу.
MAX_PAGES = 30


class HabrCareerSource:
    def __init__(self, client: HabrCareerClient):
        self.client = client

    @platform_search("habr_career")
    def search(self, preferences: dict) -> list[Job]:
        hc_preferences = preferences.get("habr_career") or {}
        remote_only = remote_only_filter(preferences)
        employment_type = single_employment(preferences)

        seen_ids: set = set()
        already_seen = seen_ids_for(preferences, "habr_career")
        max_new = max_new_per_run(preferences, "habr_career")
        opened = 0
        jobs: list[Job] = []

        # Общие «Уровни» («Что ищу»): Habr принимает один уровень за запрос —
        # ищем по каждому выбранному (дешёвый HTTP). Не выбраны — любой.
        qualifications: list[Optional[str]] = [
            *habr_qualifications(preferences)
        ] or [None]
        city_ids = hc_preferences.get("location_ids") or []
        if not isinstance(city_ids, list):
            city_ids = []
        city_ids = list(
            dict.fromkeys(
                str(value)
                for value in city_ids
                if str(value).isascii()
                and str(value).isdigit()
                and int(value) > 0
            )
        ) or [None]
        search_requests = 0
        for position, qualification, city_id in itertools.product(
            effective_list(preferences, "habr_career", "positions"),
            qualifications,
            city_ids,
        ):
            off_topic: set = set()  # чужая технология — для этой должности
            for page in range(1, MAX_PAGES + 1):
                if search_requests >= max_new:
                    return jobs
                search_requests += 1
                # ponytail: тот же краш посреди прогона, что чинили у
                # GeekjobSource/GetMatchSource — Chrome может умереть между
                # вызовами клиента и вылететь исключением наружу вместо
                # того, чтобы дать _acquire_driver пересоздать драйвер на
                # следующем вызове.
                try:
                    html = self.client.search_html(
                        position,
                        page=page,
                        remote_only=remote_only,
                        qualification=qualification,
                        employment_type=employment_type,
                        only_with_salary=bool(
                            preferences.get("only_with_salary")
                        ),
                        specialization_ids=hc_preferences.get(
                            "specialization_ids"
                        ),
                        skill_ids=hc_preferences.get("skill_ids"),
                        company_ids=hc_preferences.get("company_ids"),
                        city_id=city_id,
                        salary_min=hc_preferences.get("salary_min"),
                        salary_currency=hc_preferences.get("salary_currency")
                        or "RUR",
                    )
                except PlatformBlockedError:
                    raise
                except Exception as e:
                    logger.exception(
                        f"habr.career поиск упал на '{position}' — "
                        f"пропускаю, продолжаю со следующей позицией: {e}"
                    )
                    break

                posted = parse_search_dates(html)
                page_ids = parse_search_results(html)
                if all(v in seen_ids or v in off_topic for v in page_ids):
                    break  # выдача кончилась (или пошли повторы)
                texts = parse_search_texts(html)
                for vacancy_id in page_ids:
                    if vacancy_id in seen_ids:
                        continue
                    if texts.get(vacancy_id) and misses_technology(
                        texts[vacancy_id], position
                    ):
                        off_topic.add(vacancy_id)
                        continue
                    if posted_too_old(posted.get(vacancy_id, ""), preferences):
                        continue  # старше выбранного периода
                    seen_ids.add(vacancy_id)
                    if vacancy_id in already_seen:
                        continue  # уже в журнале — страницу не открываем
                    if opened >= max_new:
                        return jobs
                    opened += 1

                    try:
                        detail_html = self.client.get_vacancy_html(vacancy_id)
                    except PlatformBlockedError:
                        raise
                    except Exception as e:
                        logger.exception(
                            f"habr.career вакансия {vacancy_id} упала — "
                            f"пропускаю, продолжаю: {e}"
                        )
                        continue
                    job = habr_vacancy_to_job(detail_html, vacancy_id)
                    if passes_blacklists(job, preferences):
                        jobs.append(job)

        return jobs
