"""GeekJob quick apply using the authenticated session saved at login."""

import json
import re
from pathlib import Path
from urllib.parse import urlparse

import httpx

from backend.jobs.html_text import html_letter_to_plain_text
from backend.platforms.common.block_detection import (
    PlatformBlockedError,
    raise_if_blocked,
)
from backend.platforms.common.http_session import (
    HttpSessionRequired,
    SessionExpired,
    SubmissionUncertain,
    load_session,
)
from backend.platforms.common.request_pacing import (
    note_rate_limit,
    perform_reserved_request,
    wait_before_request,
)


def _request(method, *args, **kwargs):
    wait_before_request("geekjob")
    response = perform_reserved_request("geekjob", method, *args, **kwargs)
    if response.status_code == 429:
        note_rate_limit("geekjob", response.headers.get("Retry-After"))
    return response


def apply_http(
    vacancy_url: str, profile_dir: Path, cover_letter: str
) -> bool | None:
    """Return None before submission when a browser is needed."""
    url = urlparse(vacancy_url)
    match = re.fullmatch(r"/vacancy/([a-fA-F0-9]{24})/?", url.path)
    if url.scheme != "https" or url.hostname != "geekjob.ru" or not match:
        return None
    letter = html_letter_to_plain_text(cover_letter)
    if len(letter) <= 30:
        return None
    session = load_session(profile_dir, ("geekjob.ru",))
    if session is None:
        return None
    vacancy_id = match.group(1)
    with session:
        try:
            page = _request(
                session.get, f"https://geekjob.ru/vacancy/{vacancy_id}"
            )
            raise_if_blocked(page)
            page.raise_for_status()
            data = re.search(
                r"window\.Vacancy\s*=\s*(\{[^\n]*?\});", page.text
            )
            if not data:
                return None
            vacancy = json.loads(data.group(1))
            if (
                vacancy.get("id") != vacancy_id
                or not vacancy.get("ic")
                or not vacancy.get("ci")
            ):
                return None
            headers = {
                "Accept": "application/json",
                "Content-Type": "application/json",
            }
            profile = _request(
                session.get,
                "https://geekjob.ru/json/mycvlist",
                params={"vid": vacancy_id},
                headers=headers,
            )
            raise_if_blocked(profile)
            if profile.status_code == 401:
                raise SessionExpired("GeekJob: требуется повторный вход")
            profile.raise_for_status()
            info = profile.json()
            if info.get("error"):
                message = str(info.get("message") or "").lower()
                if "вы не авторизованы" in message:
                    raise SessionExpired("GeekJob: требуется повторный вход")
                return None
            # Вживую 25.12: «responded» приходит только сразу после отклика,
            # о старых говорит лишь счётчик «oldresponds».
            if info.get("responded") is True or info.get("oldresponds"):
                return False
            # Нет ни их, ни списка резюме — ответ не тот, не отправляем.
            cvs = info.get("data")
            if info.get("responded") or not isinstance(cvs, list):
                raise RuntimeError(
                    "GeekJob: не удалось проверить предыдущий отклик"
                )
            if not cvs:
                raise HttpSessionRequired(
                    "GeekJob: в аккаунте нет резюме — добавьте его на "
                    "geekjob.ru, без него отклик пустой"
                )
            if not isinstance(cvs[0], dict) or not cvs[0].get("id"):
                return None
            payload = {
                "text": letter,
                "vic": vacancy["ic"],
                "vid": vacancy_id,
                "vci": vacancy["ci"],
                "cid": cvs[0]["id"],
            }
        except (httpx.HTTPError, HttpSessionRequired, SessionExpired):
            raise
        except (ValueError, TypeError, AttributeError) as exc:
            raise RuntimeError(
                "GeekJob: неожиданный ответ перед отправкой"
            ) from exc

        # A transport failure after POST leaves the outcome unknown.
        try:
            response = _request(
                session.post,
                "https://geekjob.ru/json/respond/vacancy",
                json=payload,
                headers=headers,
            )
            response.raise_for_status()
            result = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise SubmissionUncertain(
                "GeekJob: проверьте статус отклика перед повтором"
            ) from exc
        if not isinstance(result, dict):
            raise SubmissionUncertain("GeekJob: неизвестный ответ сервера")
        if result.get("error"):
            raise RuntimeError("GeekJob отклонил запрос на отправку")
        try:
            confirmation = _request(
                session.get,
                "https://geekjob.ru/json/mycvlist",
                params={"vid": vacancy_id},
                headers=headers,
            )
            raise_if_blocked(confirmation)
            confirmation.raise_for_status()
            if confirmation.json().get("responded") is True:
                return True
        except (
            httpx.HTTPError,
            PlatformBlockedError,
            ValueError,
            AttributeError,
        ):
            pass
        raise SubmissionUncertain(
            "GeekJob: проверьте статус отклика перед повтором"
        )
