import httpx

from backend.core.logging import logger
from backend.jobs.applied_log import max_new_per_run, seen_ids_for
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.filters import title_breaks_filters
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.platforms.common.settings import platform_search
from backend.platforms.linkedin.http_search import (
    load_public_description,
    search_public_jobs,
)

# Каждая вакансия — отдельный запрос, а на серию запросов LinkedIn отвечает
# 429 (вживую 25.12). Остальные новые достанутся следующему ходу.
NEW_PER_TURN = 15


class LinkedInSource:
    def __init__(self, driver):
        self.driver = driver

    @platform_search("linkedin")
    def search(self, preferences: dict) -> list[Job]:
        locations = (preferences.get("linkedin") or {}).get("locations") or [
            ""
        ]
        already_seen = seen_ids_for(preferences, "linkedin")
        max_new = min(max_new_per_run(preferences, "linkedin"), NEW_PER_TURN)
        seen_ids = set()
        jobs: list[Job] = []
        opened = 0
        failed: httpx.HTTPError | None = None
        with httpx.Client(
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=20,
            follow_redirects=False,
        ) as client:
            for position in effective_list(
                preferences, "linkedin", "positions"
            ):
                for location in locations:
                    if opened >= max_new:
                        return jobs
                    try:
                        found = search_public_jobs(
                            client, position, location, preferences
                        )
                    except httpx.HTTPError as e:
                        failed = e
                        logger.warning(f"LinkedIn, регион «{location}»: {e}")
                        continue  # один регион не срывает остальные
                    for job in found:
                        if job.external_id in seen_ids:
                            continue
                        seen_ids.add(job.external_id)
                        if job.external_id in already_seen:
                            continue
                        if title_breaks_filters(job.role, preferences):
                            continue  # f_E=4 — это и middle, и senior
                        if opened >= max_new:
                            return jobs
                        opened += 1
                        if passes_blacklists(job, preferences):
                            try:
                                jobs.append(
                                    load_public_description(client, job)
                                )
                            except httpx.HTTPError as e:
                                failed = e  # вакансию могли снять
                                logger.warning(f"LinkedIn {job.link}: {e}")
        if failed and not jobs:
            raise failed
        return jobs
