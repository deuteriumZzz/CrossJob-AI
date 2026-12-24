"""HTTP application flow observed in Habr Career's vacancy page scripts."""

import html
import re
import secrets
from html.parser import HTMLParser
from urllib.parse import urlparse

import httpx

from backend.jobs.html_text import html_letter_to_plain_text
from backend.platforms.common.block_detection import (
    PlatformBlockedError,
    raise_if_blocked,
)


class _PageMeta(HTMLParser):
    def __init__(self):
        super().__init__()
        self.csrf = ""
        self.already_applied = False
        self._control = None
        self._text = []

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == "meta" and fields.get("name") == "csrf-token":
            self.csrf = fields.get("content") or ""
        if tag in ("button", "a") and self._control is None:
            self._control = tag
            self._text = []

    def handle_data(self, data):
        if self._control:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag == self._control:
            label = " ".join("".join(self._text).lower().split())
            self.already_applied |= label == "посмотреть отклик"
            self._control = None


def apply_http(
    client: httpx.Client, vacancy_url: str, letter: str
) -> tuple[bool, bool]:
    """Return whether the application and its letter were confirmed."""
    url = urlparse(vacancy_url)
    match = re.fullmatch(r"/vacancies/(\d+)/?", url.path)
    if url.scheme != "https" or url.hostname != "career.habr.com" or not match:
        return False, False
    from backend.platforms.common.user_agents import random_user_agent

    client.headers.update({"User-Agent": random_user_agent()})
    try:
        from backend.platforms.common.http_session import SessionExpired
        from backend.platforms.common.request_pacing import (
            note_rate_limit,
            perform_reserved_request,
            wait_before_request,
        )

        wait_before_request("habr_career")
        page = perform_reserved_request(
            "habr_career", client.get, vacancy_url, follow_redirects=False
        )
        if page.status_code == 429:
            note_rate_limit("habr_career", page.headers.get("Retry-After"))
        raise_if_blocked(page)
        if page.is_redirect:
            location = urlparse(page.headers.get("location", ""))
            if any(
                part in location.path.lower() for part in ("/login", "/auth/")
            ):
                raise SessionExpired("Habr: требуется повторный вход")
            return False, False
        if page.status_code == 401:
            raise SessionExpired("Habr: требуется повторный вход")
        if page.status_code != 200:
            return False, False
        meta = _PageMeta()
        meta.feed(page.text)
        if meta.already_applied:
            return False, False
        # Guest pages have visitor:null and userLogin:null.
        content = html.unescape(page.text).replace('\\"', '"')
        if re.search(r'"userLogin"\s*:\s*null', content) and re.search(
            r'"visitor"\s*:\s*null', content
        ):
            raise SessionExpired("Habr: требуется повторный вход")
        if not meta.csrf or not re.search(
            r'"userLogin"\s*:\s*"[^"]+"', content
        ):
            return False, False
        headers = {
            "Accept": "application/json",
            "X-CSRF-Token": meta.csrf,
            "Referer": vacancy_url,
            "Origin": "https://career.habr.com",
        }
        # The site sends an empty FormData for a direct application.
        boundary = "----CrossJob" + secrets.token_hex(16)
        from backend.platforms.common.http_session import SubmissionUncertain

        try:
            wait_before_request("habr_career")
            response = perform_reserved_request(
                "habr_career",
                client.post,
                f"https://career.habr.com/api/frontend/vacancies/{match[1]}/responses",
                content=f"--{boundary}--\r\n".encode(),
                headers={
                    **headers,
                    "Content-Type": f"multipart/form-data; boundary={boundary}",
                },
                follow_redirects=False,
            )
        except httpx.HTTPError as exc:
            raise SubmissionUncertain(
                "Habr: результат отправки неизвестен"
            ) from exc
        if response.status_code == 429:
            note_rate_limit("habr_career", response.headers.get("Retry-After"))
            raise SubmissionUncertain(
                "Habr: HTTP 429, проверьте статус отклика"
            )
        if (
            response.status_code == 408
            or response.status_code >= 500
            or response.is_redirect
        ):
            raise SubmissionUncertain("Habr: результат отправки неизвестен")
        if not response.is_success:
            return False, False
        try:
            data = response.json()
        except ValueError as exc:
            raise SubmissionUncertain(
                "Habr: ответ на отправку не распознан"
            ) from exc
        result = data.get("response") if isinstance(data, dict) else None
        receipt = result.get("id") if isinstance(result, dict) else None
        if not (
            type(receipt) in (str, int)
            and str(receipt).isascii()
            and str(receipt).isdigit()
            and bool(str(receipt).strip("0"))
        ):
            raise SubmissionUncertain("Habr: подтверждение отклика не найдено")
        if not letter:
            return True, False
        try:
            wait_before_request("habr_career")
            updated = perform_reserved_request(
                "habr_career",
                client.patch,
                f"https://career.habr.com/api/frontend/vacancies/{match[1]}/responses/{receipt}",
                json={"body": html_letter_to_plain_text(letter)},
                headers=headers,
                follow_redirects=False,
            )
            if updated.status_code == 429:
                note_rate_limit(
                    "habr_career", updated.headers.get("Retry-After")
                )
            return True, updated.is_success
        except (httpx.HTTPError, PlatformBlockedError):
            return True, False
    except (httpx.HTTPError, ValueError):
        return False, False
