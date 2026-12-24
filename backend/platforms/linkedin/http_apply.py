"""Capabilities of the browser-free LinkedIn adapter."""


class LinkedInHTTPApplyUnavailable(RuntimeError):
    """The authenticated Easy Apply HTTP flow has not been verified."""


def apply_http(vacancy_url: str, *, dry_run: bool) -> None:
    """Fail before any request until an authenticated form flow is verified.

    Public search results do not contain the form's questions, upload tokens,
    or a reliable submission receipt. Neither mode can validate that form.
    """
    raise LinkedInHTTPApplyUnavailable(
        "LinkedIn: HTTP Easy Apply пока не поддерживается; "
        "публичный поиск доступен без браузера"
    )
