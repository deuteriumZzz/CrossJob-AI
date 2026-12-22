from src.job import Job
from src.job_sources.applied_log import max_new_per_run, seen_ids_for
from src.job_sources.blacklist_filter import passes_blacklists
from src.job_sources.block_detection import PlatformBlockedError
from src.job_sources.filters import geekjob_search_params, posted_too_old
from src.job_sources.geekjob.client import GeekjobClient
from src.job_sources.geekjob.mapping import (
    geekjob_vacancy_to_job,
)
from src.job_sources.preferences import effective_list
from src.job_sources.platform_settings import platform_search
from src.logging import logger

# Ограничиваем число страниц на позицию и карточек за прогон.
PAGES_PER_POSITION = 5
MAX_SEARCH_REQUESTS = 10
MAX_DETAILS_PER_RUN = 50

# Автоотклик есть (geekjob.auto_apply в work_preferences.yaml, см.
# main.py::search_geekjob → GeekjobClient.apply()) — best-effort клик
# по кнопке "Откликнуться" через Selenium, НЕ проверено на живом
# залогиненном аккаунте (вход у geekjob.ru только через OAuth
# соцсетей, см. GeekjobSession — пароль пользователя туда никогда не
# вводится).


class GeekjobSource:
    def __init__(self, client: GeekjobClient):
        self.client = client

    @platform_search("geekjob")
    def search(self, preferences: dict) -> list[Job]:
        seen_ids: set = set()
        already_seen = seen_ids_for(preferences, "geekjob")
        max_new = min(max_new_per_run(preferences, "geekjob"), MAX_DETAILS_PER_RUN)
        opened = 0
        search_requests = 0
        jobs: list[Job] = []

        for position in effective_list(preferences, "geekjob", "positions"):
            for page in range(1, PAGES_PER_POSITION + 1):
                if search_requests >= MAX_SEARCH_REQUESTS:
                    return jobs
                search_requests += 1
                # Ошибка одной страницы не должна прерывать поиск по остальным позициям.
                try:
                    items = self.client.search_vacancies(
                        position,
                        page=page,
                        filters=geekjob_search_params(preferences),
                    )
                except PlatformBlockedError:
                    raise
                except Exception as e:
                    logger.exception(
                        f"geekjob.ru поиск упал на '{position}' стр.{page} — "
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
                    if passes_blacklists(job, preferences):
                        jobs.append(job)

        return jobs
