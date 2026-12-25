"""Public LinkedIn search pages. A block stops the run without a browser retry."""

import threading
import time

import httpx
from bs4 import BeautifulSoup

from backend.jobs.filters import linkedin_search_params
from backend.jobs.job import Job
from backend.platforms.common.block_detection import (
    PlatformBlockedError,
    raise_if_blocked,
)
from backend.platforms.common.request_pacing import (
    note_rate_limit,
    perform_reserved_request,
    retry_after_delay,
    wait_before_request,
)

SEARCH_URL = "https://www.linkedin.com/jobs/search/"
_WORK_TYPE_LABELS = {"1": "on-site", "2": "remote", "3": "hybrid"}
# Новая выдача (1.11) молча выбрасывает текстовый location=… и ищет у
# локации профиля (Индонезия) — регион понимает только как geoId.
# Сверено вживую: США → New York/Denver…, ЕС → Польша/Литва/Румыния.
_GEO_IDS = {
    "united states": "103644278",
    "usa": "103644278",
    "european union": "91000000",
    "eu": "91000000",
    "worldwide": "92000000",
    # Сверено вживую 1.11 (выдача из этих стран). Удалёнки там мало:
    # на первой странице UK 4/12, Канада 2/17, Израиль и Сингапур 0.
    "united kingdom": "101165590",
    "uk": "101165590",
    "canada": "101174742",
    "australia": "101452733",
    "israel": "101620260",
    "united arab emirates": "104305776",
    "uae": "104305776",
    "singapore": "102454443",
}
PAGE_SIZE = 25

_REQUEST_INTERVAL = 12.0
_request_lock = threading.Lock()
_last_request = 0.0
_blocked_until = 0.0


def _until(delay: float) -> str:
    """Время конца паузы: из него карточка пишет «жду до 11:32»."""
    return f"HTTP cooldown until {time.time() + delay:.0f}"


def request_search_page(client: httpx.Client, params: dict) -> str:
    return _request_page(client, SEARCH_URL, params)


def _request_page(client: httpx.Client, url: str, params: dict) -> str:
    """Space public requests across searches and propagate blocks immediately."""
    global _last_request, _blocked_until
    with _request_lock:
        if time.monotonic() < _blocked_until:
            raise PlatformBlockedError(
                "LinkedIn: " + _until(_blocked_until - time.monotonic())
            )
        time.sleep(
            max(0.0, _REQUEST_INTERVAL - (time.monotonic() - _last_request))
        )
        wait_before_request("linkedin")
        _last_request = time.monotonic()
        response = perform_reserved_request(
            "linkedin", client.get, url, params=params
        )
        if response.status_code in (401, 403, 429):
            retry_after = (
                "3600"
                if response.status_code in (401, 403)
                else response.headers.get("Retry-After")
            )
            delay = retry_after_delay(retry_after)
            _blocked_until = time.monotonic() + delay
            note_rate_limit("linkedin", retry_after)
            raise PlatformBlockedError(
                f"LinkedIn returned HTTP {response.status_code}, "
                + _until(delay)
            )
        if (
            int(params.get("start") or 0) > 0
            and response.is_redirect
            and response.headers.get("Location", "").startswith(url)
        ):
            # Страницы кончились: LinkedIn отправляет на первую (вживую
            # 25.12). Это конец выдачи, а не сбой всего захода.
            return ""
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
    allowed = {
        _WORK_TYPE_LABELS[c]
        for c in work_types.split(",")
        if c in _WORK_TYPE_LABELS
    }
    seen = set()
    jobs = []
    for card in soup.select(".base-card[data-entity-urn], [data-job-id]"):
        urn = str(card.get("data-entity-urn", ""))
        job_id = str(card.get("data-job-id") or urn.rsplit(":", 1)[-1])
        if not job_id.isdigit() or job_id in seen:
            continue
        title = card.select_one(
            ".base-search-card__title, .job-card-list__title--link"
        )
        company = card.select_one(
            ".base-search-card__subtitle, .artdeco-entity-lockup__subtitle"
        )
        location = card.select_one(
            ".job-search-card__location, .job-card-container__metadata-item"
        )
        if not title:
            continue
        posted = card.select_one("time[datetime]")
        location_text = location.get_text(" ", strip=True) if location else ""
        label = location_text.rsplit("(", 1)[-1].rstrip(")").lower()
        if (
            allowed
            and "(" in location_text
            and label in _WORK_TYPE_LABELS.values()
            and label not in allowed
        ):
            continue
        seen.add(job_id)
        jobs.append(
            Job(
                role=title.get_text(" ", strip=True),
                company=company.get_text(" ", strip=True) if company else "",
                location=location_text,
                link=f"https://www.linkedin.com/jobs/view/{job_id}/",
                description="",
                source="linkedin",
                external_id=job_id,
                apply_method="linkedin_easy_apply",
                posted_at=str(posted["datetime"]) if posted else "",
            )
        )
    return jobs


def search_public_jobs(
    client: httpx.Client, position: str, location: str, preferences: dict
) -> list[Job]:
    params = {"keywords": position, **linkedin_search_params(preferences)}
    geo_id = _GEO_IDS.get(location.strip().lower())
    if geo_id or not location:
        params["geoId"] = geo_id or "92000000"
    elif location.isdigit():
        params["geoId"] = location
    else:
        params["location"] = location
    configured = (preferences.get("linkedin") or {}).get(
        "pages_per_location", 3
    )
    try:
        pages = max(1, min(int(configured), 3))
    except (ValueError, TypeError):
        pages = 3
    jobs: list[Job] = []
    seen: set[str] = set()
    for page in range(pages):
        page_params = {**params, "start": page * PAGE_SIZE}
        found = parse_public_cards(
            request_search_page(client, page_params), params.get("f_WT", "")
        )
        new = [job for job in found if job.external_id not in seen]
        if not new:
            break
        seen.update(job.external_id for job in new)
        jobs.extend(new)
    if params.get("sortBy") == "DD":
        # без входа LinkedIn порядок не меняет (вживую 24.12) — сами
        jobs.sort(key=lambda job: job.posted_at, reverse=True)
    return jobs


def load_public_description(client: httpx.Client, job: Job) -> Job:
    """Read the public job page without opening a browser."""
    from dataclasses import replace

    html = _request_page(client, job.link, {})
    node = BeautifulSoup(html, "html.parser").select_one(
        ".show-more-less-html__markup, .description__text"
    )
    return replace(
        job, description=node.get_text("\n", strip=True) if node else ""
    )
