"""HTTP application for GetMatch vacancies using a verified candidate profile."""

import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from backend.jobs.html_text import html_letter_to_plain_text
from backend.platforms.common.block_detection import raise_if_blocked
from backend.platforms.common.http_session import (
    SessionExpired,
    SubmissionUncertain,
    load_session,
)
from backend.platforms.common.request_pacing import (
    note_rate_limit,
    perform_reserved_request,
    wait_before_request,
)

BASE = "https://getmatch.ru"


def _request(method, *args, **kwargs):
    wait_before_request("getmatch")
    response = perform_reserved_request("getmatch", method, *args, **kwargs)
    if response.status_code == 429:
        note_rate_limit("getmatch", response.headers.get("Retry-After"))
    return response


def _form_fields(profile: Any, letter: str) -> dict[str, tuple[None, str]]:
    """Поля формы отклика, как их шлёт сайт: без имени и города — 422."""
    if not isinstance(profile, dict) or not profile.get("location_id"):
        raise RuntimeError("GetMatch: укажите город в профиле на getmatch.ru")
    fields = {
        "first_name": str(profile.get("first_name") or ""),
        "last_name": str(profile.get("last_name") or ""),
        "salary_currency": (
            "USD"
            if profile.get("salary_expectations_currency") == "USD"
            else "RUB"
        ),
        "salary_from": "0",
        "location_id": str(profile["location_id"]),
        "cover_letter": letter,
        "web_apply_source": "offers_list",
        "web_page_source": "vacancy_page",
    }
    for name in ("citizenships", "work_permits"):
        if profile.get(name):
            fields[name] = json.dumps(profile[name], ensure_ascii=False)
    return {name: (None, value) for name, value in fields.items()}


def _rejection(response: httpx.Response) -> str:
    """Почему форму не приняли: код ошибки или названия полей."""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        return ""
    if isinstance(detail, dict):
        return str(detail.get("error_code") or "")
    if isinstance(detail, list):
        return ", ".join(
            str((e.get("loc") or ["?"])[-1])
            for e in detail
            if isinstance(e, dict)
        )
    return ""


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
                return json.JSONDecoder().raw_decode(
                    data[start + len(marker) :]
                )[0]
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
        page = _request(
            session.get, f"{BASE}{parsed.path}", follow_redirects=False
        )
        # Next.js embeds captcha scripts even on normal pages. Inspect status
        # here; vacancy data below distinguishes a challenge from a vacancy.
        if page.status_code in (403, 429):
            raise_if_blocked(page)
            page.raise_for_status()
        if not page.is_success:
            page.raise_for_status()
            raise RuntimeError("GetMatch: страница вакансии недоступна")
        # Ignore scripts containing captcha widget translations.
        raise_if_blocked(
            BeautifulSoup(page.text, "html.parser").get_text(" ", strip=True)
        )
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
        if (
            isinstance(candidate, dict)
            and candidate.get("status") == "anonymous"
        ):
            raise SessionExpired("GetMatch: требуется повторный вход")
        if (
            isinstance(candidate, dict)
            and candidate.get("already_applied") is True
        ):
            return False
        if (
            not isinstance(candidate, dict)
            or candidate.get("already_applied") is not False
        ):
            raise RuntimeError(
                "GetMatch: не удалось проверить предыдущий отклик"
            )
        if not (
            candidate.get("verified") is True
            or candidate.get("verification_status") == "pending"
        ):
            return None
        profile = _request(session.get, f"{BASE}/api/profiles")
        profile.raise_for_status()
        fields = _form_fields(profile.json(), letter)
        try:
            result = _request(
                session.post,
                f"{BASE}/api/offers/{vacancy_id}/apply",
                files=fields,
                headers={"X-Client-Platform": "web"},
                follow_redirects=False,
            )
            if result.status_code in (400, 422):
                # форму не приняли — отклика точно нет, вакансия не закрыта
                raise RuntimeError(
                    f"GetMatch не принял форму: {_rejection(result)}"
                )
            result.raise_for_status()
            payload = result.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise SubmissionUncertain(
                "GetMatch: результат отправки не подтверждён"
            ) from exc
        if not isinstance(payload, dict) or not payload.get("application_id"):
            raise SubmissionUncertain(
                "GetMatch: результат отправки не подтверждён"
            )
        return True
