import time
from pathlib import Path

import httpx
from selenium.webdriver.common.by import By

from src.utils.shared_browser import reveal_shared_browser
from src.logging import logger
from src.utils.chrome_utils import get_with_retry, init_browser

GJ_BASE = "https://geekjob.ru"
LOGIN_TIMEOUT_SECONDS = 300
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)


def _headers(**extra):
    return {
        "User-Agent": UA,
        "Accept": "application/json",
        "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
        "Origin": GJ_BASE,
        "Referer": f"{GJ_BASE}/signin/geek",
        **extra,
    }


def request_login_code(client, email: str, resend: bool = False) -> dict:
    """Ask GeekJob to email a one-time login code (no password is used)."""
    url = f"{GJ_BASE}/json/signin?ut=geek" + ("&repeat=1" if resend else "")
    try:
        client.get(
            f"{GJ_BASE}/signin/geek",
            headers={"User-Agent": UA, "Accept": "text/html,application/xhtml+xml"},
        )
        device = {
            "cookie": "; ".join(f"{key}={value}" for key, value in client.cookies.items()),
            "screen": {
                "width": 1440,
                "height": 900,
                "availWidth": 1440,
                "availHeight": 879,
                "colorDepth": 24,
                "pixelDepth": 24,
            },
            "navigator": {
                "userAgent": UA,
                "language": "ru-RU",
                "languages": ["ru-RU", "ru", "en-US", "en"],
                "platform": "MacIntel",
                "cookieEnabled": True,
                "webdriver": False,
                "hardwareConcurrency": 8,
                "maxTouchPoints": 0,
                "vendor": "Google Inc.",
            },
        }
        response = client.post(
            url,
            json={"email": email, "device": device},
            headers=_headers(**{"Content-Type": "application/json"}),
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"GeekJob не ответил: {exc}") from exc
    try:
        payload = response.json()
    except ValueError as exc:
        raise ValueError("GeekJob вернул неожиданный ответ") from exc
    if not isinstance(payload, dict):
        raise ValueError("GeekJob вернул неожиданный ответ")
    if response.status_code >= 400 or payload.get("error"):
        message = str(payload.get("message") or "Не удалось отправить код")
        raise ValueError(message)
    return payload


def submit_login_code(client, email: str, code: str) -> None:
    """Submit the one-time code and verify the resulting HTTP session."""
    try:
        response = client.post(
            f"{GJ_BASE}/cgi/auth",
            data={"email": email, "type": "geek", "code": code},
            headers=_headers(
                **{
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Origin": GJ_BASE,
                    "Referer": f"{GJ_BASE}/signin/geek",
                }
            ),
            follow_redirects=True,
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"GeekJob не ответил: {exc}") from exc
    content_type = response.headers.get("content-type", "")
    if "json" in content_type:
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        if isinstance(payload, dict):
            if payload.get("error") or payload.get("success") is False:
                message = payload.get("message") or payload.get("error")
                raise ValueError(str(message or "Неверный код"))
    if response.status_code >= 400:
        raise ValueError("GeekJob отклонил вход")
    if "ui message error" in response.text or "Не смогли авторизировать" in response.text:
        raise ValueError("Неверный код или срок его действия истёк")
    if not verify_session(client):
        raise ValueError("Неверный код или не удалось войти")


def verify_session(client) -> bool:
    """Check an authenticated GeekJob endpoint; anonymous users get an error."""
    try:
        response = client.get(
            f"{GJ_BASE}/json/mycvlist",
            headers=_headers(),
        )
    except httpx.HTTPError:
        return False
    if response.status_code != 200:
        return False
    try:
        payload = response.json()
    except ValueError:
        return False
    if not isinstance(payload, dict) or payload.get("error"):
        return False
    return "responded" in payload or isinstance(payload.get("data"), list)


class GeekjobSession:
    """Браузерный fallback входа GeekJob (если HTTP-вход недоступен).

    Основной вход теперь HTTP: email + код из письма (request_login_code
    / submit_login_code). Браузерное окно нужно только как запасной путь
    и для старых профилей."""

    def __init__(self, profile_dir: Path):
        self.profile_dir = profile_dir

    def _is_logged_in(self, driver) -> bool:
        return not driver.find_elements(
            By.XPATH, '//a[normalize-space()="Войти / Регистрация"]'
        )

    def ensure_logged_in(self, parameters: dict) -> None:
        from src.job_sources.http_session import save_browser_session

        driver = init_browser(self.profile_dir)
        try:
            get_with_retry(driver, GJ_BASE)
            time.sleep(3)
            if not self._is_logged_in(driver):
                logger.info(
                    "Открылось окно входа geekjob.ru — войдите вручную "
                    "(например через Google) в открывшемся браузере "
                    f"(до {LOGIN_TIMEOUT_SECONDS}с)."
                )
                reveal_shared_browser()
                deadline = time.monotonic() + LOGIN_TIMEOUT_SECONDS
                while not self._is_logged_in(driver):
                    if time.monotonic() > deadline:
                        raise RuntimeError("Timed out waiting for geekjob.ru login.")
                    time.sleep(2)
            save_browser_session(driver, self.profile_dir, ("geekjob.ru",))
        finally:
            driver.quit()
