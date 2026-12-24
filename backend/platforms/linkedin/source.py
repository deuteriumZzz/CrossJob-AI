import httpx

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


class LinkedInSource:
    def __init__(self, driver):
        self.driver = driver

    @platform_search("linkedin")
    def search(self, preferences: dict) -> list[Job]:
        locations = (preferences.get("linkedin") or {}).get("locations") or [
            ""
        ]
        already_seen = seen_ids_for(preferences, "linkedin")
        max_new = max_new_per_run(preferences, "linkedin")
        seen_ids = set()
        jobs: list[Job] = []
        opened = 0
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
                    for job in search_public_jobs(
                        client, position, location, preferences
                    ):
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
                            jobs.append(load_public_description(client, job))
        return jobs
