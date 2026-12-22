"""HTTP application for GetMatch vacancies using a verified candidate profile."""

import json
import re
from pathlib import Path
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from src.job_sources.block_detection import raise_if_blocked
from src.job_sources.http_session import SessionExpired, SubmissionUncertain, load_session
from src.job_sources.html_text import html_letter_to_plain_text
from src.job_sources.request_pacing import note_rate_limit, perform_reserved_request, wait_before_request

BASE = "https://getmatch.ru"


def _request(method, *args, **kwargs):
    wait_before_request("getmatch")
    response = perform_reserved_request("getmatch", method, *args, **kwargs)
    if response.status_code == 429:
        note_rate_limit("getmatch", response.headers.get("Retry-After"))
    return response


def _vacancy_data(html: str) -> dict:
    """Read the vacancy from Next.js's public page data."""
    for match in re.finditer(r"self\.__next_f\.push\((\[.*?\])\)", html, re.S):
        try:
            chunk = json.loads(match.group(1))
            if len(chunk) < 2 or not isinstance(chunk[1], str):
                continue
            data = chunk[1]
            marker = '"initialVacancy":'
            start = data.find(marker)
            if start >= 0:
                return json.JSONDecoder().raw_decode(data[start + len(marker) :])[0]
        except (ValueError, TypeError):
            continue
    return {}


def apply_with_profile(
    profile_dir: Path | None, vacancy_url: str, cover_letter: str
) -> bool | None:
    """Return None when the browser must handle this application.

    Once a POST has been attempted, failures propagate to prevent duplicate sends.
    """
    parsed = urlparse(vacancy_url)
    match = re.fullmatch(r"/vacancies/(\d+)(?:-[^/]*)?/?", parsed.path)
    if parsed.scheme != "https" or parsed.netloc != "getmatch.ru" or not match:
        return None
    letter = html_letter_to_plain_text(cover_letter).strip()
    if not profile_dir or not letter:
        return None
    session = load_session(profile_dir, ("getmatch.ru",))
    if session is None:
        return None
    vacancy_id = match.group(1)
    with session:
        page = _request(session.get, f"{BASE}{parsed.path}", follow_redirects=False)
        # Next.js embeds captcha scripts even on normal pages. Inspect status
        # here; vacancy data below distinguishes a challenge from a vacancy.
        if page.status_code in (403, 429):
            raise_if_blocked(page)
            page.raise_for_status()
        if not page.is_success:
            page.raise_for_status()
            raise RuntimeError("GetMatch: страница вакансии недоступна")
        # Ignore scripts containing captcha widget translations.
        raise_if_blocked(BeautifulSoup(page.text, "html.parser").get_text(" ", strip=True))
        vacancy = _vacancy_data(page.text)
        if (
            str(vacancy.get("id")) != vacancy_id
            or vacancy.get("offer_type") != "vacancy"
            or vacancy.get("is_active") is not True
        ):
            return None
        response = _request(
            session.get,
            f"{BASE}/api/auth/me",
            params={"vacancy_id": vacancy_id, "check_digest": "true"},
        )
        if response.status_code == 401:
            raise SessionExpired("GetMatch: требуется повторный вход")
        raise_if_blocked(response)
        if not response.is_success:
            response.raise_for_status()
            raise RuntimeError("GetMatch: профиль недоступен")
        try:
            candidate = response.json()
        except ValueError as exc:
            raise RuntimeError("GetMatch: неожиданный ответ профиля") from exc
        if isinstance(candidate, dict) and candidate.get("status") == "anonymous":
            raise SessionExpired("GetMatch: требуется повторный вход")
        if isinstance(candidate, dict) and candidate.get("already_applied") is True:
            return False
        if not isinstance(candidate, dict) or candidate.get("already_applied") is not False:
            raise RuntimeError("GetMatch: не удалось проверить предыдущий отклик")
        if not (
            candidate.get("verified") is True
            or candidate.get("verification_status") == "pending"
        ):
            return None
        # The site's profile mode submits these fields as multipart FormData.
        fields = {
            "salary_from": (None, "0"),
            "cover_letter": (None, letter),
            "web_apply_source": (None, "offers_list"),
            "web_page_source": (None, "vacancy_page"),
        }
        try:
            result = _request(
                session.post,
                f"{BASE}/api/offers/{vacancy_id}/apply",
                files=fields,
                headers={"X-Client-Platform": "web"},
                follow_redirects=False,
            )
            result.raise_for_status()
            payload = result.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise SubmissionUncertain("GetMatch: результат отправки не подтверждён") from exc
        if not isinstance(payload, dict) or not payload.get("application_id"):
            raise SubmissionUncertain("GetMatch: результат отправки не подтверждён")
        return True
