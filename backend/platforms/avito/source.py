from backend.core.logging import logger
from backend.jobs.applied_log import max_new_per_run, seen_ids_for
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.filters import avito_click_format, avito_experience
from backend.jobs.filters import remote_only as remote_only_filter
from backend.jobs.filters import single_employment
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.platforms.avito.native_filters import AvitoFilterError
from backend.platforms.avito.search import search_jobs
from backend.platforms.common.block_detection import PlatformBlockedError
from backend.platforms.common.settings import platform_search


class AvitoSource:
    def __init__(self, driver, fresh_driver=None):
        self.driver = driver
        self.fresh_driver = fresh_driver

    @platform_search("avito")
    def search(self, preferences: dict) -> list[Job]:
        if self.driver is None:
            raise RuntimeError(
                "Avito: HTTP search is unavailable; browser session required"
            )
        seen_ids: set = set()
        already_seen = seen_ids_for(preferences, "avito")
        max_new = max_new_per_run(preferences, "avito")
        opened = 0
        jobs: list[Job] = []
        av_prefs = preferences.get("avito") or {}
        remote_only = remote_only_filter(preferences)
        # «Опыт работы» — из общих «Уровней» (или свой выбор на вкладке).
        experience_level = avito_experience(preferences)
        employment_type = single_employment(preferences) or ""
        if (
            not employment_type
            and av_prefs.get("employment_type") == "temporary"
        ):
            employment_type = "temporary"

        positions = effective_list(preferences, "avito", "positions")
        for number, position in enumerate(positions):
            try:
                if number and self.fresh_driver:
                    self.driver = self.fresh_driver()
                found = search_jobs(
                    self.driver,
                    position,
                    remote_only,
                    experience_level,
                    employment_type,
                    avito_click_format(preferences),
                    av_prefs,
                )
            except (PlatformBlockedError, AvitoFilterError):
                raise
            except Exception as e:
                # ponytail: та же устойчивость, что у geekjob.search —
                # упавшая позиция (тайм-аут навигации и т.п.) не должна
                # хоронить весь прогон, остальные positions всё равно
                # стоит попробовать.
                logger.exception(
                    f"avito.ru поиск упал на '{position}' — "
                    f"пропускаю, продолжаю со следующей позицией: {e}"
                )
                continue
            for job in found:
                if job.external_id in seen_ids:
                    continue
                seen_ids.add(job.external_id)
                if job.external_id in already_seen:
                    continue
                if opened >= max_new:
                    return jobs
                opened += 1
                if passes_blacklists(job, preferences):
                    jobs.append(job)

        return jobs
