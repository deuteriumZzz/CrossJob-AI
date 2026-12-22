import itertools
from typing import Optional

from src.job import Job
from src.job_sources.platform_settings import platform_search
from src.job_sources.applied_log import max_new_per_run, seen_ids_for
from src.job_sources.blacklist_filter import passes_blacklists
from src.job_sources.block_detection import PlatformBlockedError
from src.job_sources.filters import habr_qualifications, posted_too_old
from src.job_sources.filters import remote_only as remote_only_filter
from src.job_sources.filters import single_employment
from src.job_sources.habr_career.client import HabrCareerClient
from src.job_sources.habr_career.mapping import (
    habr_vacancy_to_job,
    parse_search_dates,
    parse_search_results,
)
from src.job_sources.preferences import effective_list
from src.logging import logger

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
        remote_only = remote_only_filter(preferences, "habr_career")
        qualification = (
            None if "filter_levels" in hc_preferences
            else hc_preferences.get("qualification") or None
        )
        employment_type = single_employment(preferences)
        if not employment_type and "filter_employment_types" not in hc_preferences:
            employment_type = hc_preferences.get("employment_type") or None

        seen_ids: set = set()
        already_seen = seen_ids_for(preferences, "habr_career")
        max_new = max_new_per_run(preferences, "habr_career")
        opened = 0
        jobs: list[Job] = []

        # Общие «Уровни» («Что ищу»): Habr принимает один уровень за запрос —
        # ищем по каждому выбранному (дешёвый HTTP). Не выбраны — своя
        # настройка площадки.
        qualifications: list[Optional[str]] = [*habr_qualifications(preferences)] or [
            qualification
        ]
        city_ids = hc_preferences.get("location_ids") or []
        if not isinstance(city_ids, list):
            city_ids = []
        city_ids = list(dict.fromkeys(
            str(value) for value in city_ids
            if str(value).isascii() and str(value).isdigit() and int(value) > 0
        )) or [None]
        search_requests = 0
        for position, qualification, city_id in itertools.product(
            effective_list(preferences, "habr_career", "positions"),
            qualifications,
            city_ids,
        ):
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
                        only_with_salary=bool(preferences.get("only_with_salary")),
                        specialization_ids=hc_preferences.get("specialization_ids"),
                        skill_ids=hc_preferences.get("skill_ids"),
                        company_ids=hc_preferences.get("company_ids"),
                        city_id=city_id,
                        salary_min=hc_preferences.get("salary_min"),
                        salary_currency=hc_preferences.get("salary_currency") or "RUR",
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
                if not page_ids or all(v in seen_ids for v in page_ids):
                    break  # выдача кончилась (или пошли повторы)
                for vacancy_id in page_ids:
                    if vacancy_id in seen_ids:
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
