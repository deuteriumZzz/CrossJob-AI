"""Public LinkedIn search pages. A block stops the run without a browser retry."""

import threading
import time
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from src.job import Job
from src.job_sources.block_detection import PlatformBlockedError, raise_if_blocked
from src.job_sources.filters import linkedin_search_params
from src.job_sources.request_pacing import note_rate_limit, perform_reserved_request, retry_after_delay, wait_before_request
from src.job_sources.linkedin.search import _GEO_IDS, _WORK_TYPE_LABELS, SEARCH_URL, PAGE_SIZE

_REQUEST_INTERVAL = 8.0
_CAREFUL_INTERVAL = 12.0
_request_lock = threading.Lock()
_last_request = 0.0
_blocked_until = 0.0


def request_search_page(client: httpx.Client, params: dict, careful: bool = True) -> str:
    return _request_page(client, SEARCH_URL, params, careful)


def _request_page(client: httpx.Client, url: str, params: dict, careful: bool = True) -> str:
    """Space public requests across searches and propagate blocks immediately."""
    global _last_request, _blocked_until
    with _request_lock:
        if time.monotonic() < _blocked_until:
            raise PlatformBlockedError("LinkedIn requests are cooling down")
        interval = _CAREFUL_INTERVAL if careful else _REQUEST_INTERVAL
        time.sleep(max(0.0, interval - (time.monotonic() - _last_request)))
        wait_before_request("linkedin")
        _last_request = time.monotonic()
        response = perform_reserved_request("linkedin", client.get, url, params=params)
        if response.status_code in (401, 403, 429):
            retry_after = "3600" if response.status_code in (401, 403) else response.headers.get("Retry-After")
            _blocked_until = time.monotonic() + retry_after_delay(retry_after)
            note_rate_limit("linkedin", retry_after)
            raise PlatformBlockedError(f"LinkedIn returned HTTP {response.status_code}")
        response.raise_for_status()
        try:
            raise_if_blocked(response)
        except PlatformBlockedError:
            _blocked_until = time.monotonic() + 3600
            note_rate_limit("linkedin")
            raise
        return response.text


def parse_public_cards(html: str, work_types: str = "") -> list[Job]:
    soup = BeautifulSoup(html, "html.parser")
    allowed = {_WORK_TYPE_LABELS[c] for c in work_types.split(",") if c in _WORK_TYPE_LABELS}
    seen = set()
    jobs = []
    for card in soup.select(".base-card[data-entity-urn], [data-job-id]"):
        urn = str(card.get("data-entity-urn", ""))
        job_id = str(card.get("data-job-id") or urn.rsplit(":", 1)[-1])
        if not job_id.isdigit() or job_id in seen:
            continue
        title = card.select_one(".base-search-card__title, .job-card-list__title--link")
        company = card.select_one(".base-search-card__subtitle, .artdeco-entity-lockup__subtitle")
        location = card.select_one(".job-search-card__location, .job-card-container__metadata-item")
        if not title:
            continue
        location_text = location.get_text(" ", strip=True) if location else ""
        label = location_text.rsplit("(", 1)[-1].rstrip(")").lower()
        if allowed and "(" in location_text and label in _WORK_TYPE_LABELS.values() and label not in allowed:
            continue
        seen.add(job_id)
        jobs.append(Job(
            role=title.get_text(" ", strip=True),
            company=company.get_text(" ", strip=True) if company else "",
            location=location_text,
            link=f"https://www.linkedin.com/jobs/view/{job_id}/",
            description="",
            source="linkedin",
            external_id=job_id,
            apply_method="linkedin_easy_apply",
        ))
    return jobs


def search_public_jobs(client: httpx.Client, position: str, location: str, preferences: dict) -> list[Job]:
    params = {"keywords": position, **linkedin_search_params(preferences)}
    geo_id = _GEO_IDS.get(location.strip().lower())
    if geo_id or not location:
        params["geoId"] = geo_id or "92000000"
    elif location.isdigit():
        params["geoId"] = location
    else:
        params["location"] = location
    configured = (preferences.get("linkedin") or {}).get("pages_per_location", 3)
    try:
        pages = max(1, min(int(configured), 3))
    except (ValueError, TypeError):
        pages = 3
    jobs = []
    seen = set()
    for page in range(pages):
        page_params = {**params, "start": page * PAGE_SIZE}
        careful = (preferences.get("linkedin") or {}).get("careful", True) is not False
        found = parse_public_cards(request_search_page(client, page_params, careful), params.get("f_WT", ""))
        new = [job for job in found if job.external_id not in seen]
        if not new:
            break
        seen.update(job.external_id for job in new)
        jobs.extend(new)
    return jobs


def load_public_description(client: httpx.Client, job: Job, careful: bool = True) -> Job:
    """Read the public job page without opening a browser."""
    from dataclasses import replace

    html = _request_page(client, job.link, {}, careful)
    node = BeautifulSoup(html, "html.parser").select_one(
        ".show-more-less-html__markup, .description__text"
    )
    return replace(job, description=node.get_text("\n", strip=True) if node else "")
