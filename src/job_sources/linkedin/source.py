from src.job import Job
from src.job_sources.applied_log import max_new_per_run, seen_ids_for
from src.job_sources.blacklist_filter import passes_blacklists
from src.job_sources.preferences import effective_list

import httpx

from src.job_sources.linkedin.http_search import load_public_description, search_public_jobs


from src.job_sources.platform_settings import platform_search


class LinkedInSource:
    def __init__(self, driver):
        self.driver = driver

    @platform_search("linkedin")
    def search(self, preferences: dict) -> list[Job]:
        locations = (preferences.get("linkedin") or {}).get("locations") or [""]
        already_seen = seen_ids_for(preferences, "linkedin")
        max_new = max_new_per_run(preferences, "linkedin")
        seen_ids = set()
        jobs = []
        opened = 0
        with httpx.Client(
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=20,
            follow_redirects=False,
        ) as client:
            for position in effective_list(preferences, "linkedin", "positions"):
                for location in locations:
                    if opened >= max_new:
                        return jobs
                    for job in search_public_jobs(client, position, location, preferences):
                        if job.external_id in seen_ids:
                            continue
                        seen_ids.add(job.external_id)
                        if job.external_id in already_seen:
                            continue
                        if opened >= max_new:
                            return jobs
                        opened += 1
                        if passes_blacklists(job, preferences):
                            jobs.append(load_public_description(client, job, (preferences.get("linkedin") or {}).get("careful", True) is not False))
        return jobs
