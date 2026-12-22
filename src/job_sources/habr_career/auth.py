import html
import re
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import httpx
from selenium.webdriver.common.by import By

from src.utils.shared_browser import reveal_shared_browser
from src.logging import logger
from src.utils.chrome_utils import get_with_retry, init_browser

HC_BASE = "https://career.habr.com"
ACCOUNT_BASE = "https://account.habr.com"
LOGIN_TIMEOUT_SECONDS = 300
HABR_HOSTS = ("career.habr.com", "habr.com")
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)


class CaptchaRequired(ValueError):
    """Habr account form requires a Yandex SmartCaptcha token."""


def _headers(**extra):
    return {
        "User-Agent": UA,
        "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
        **extra,
    }


def _tag_attrs(tag: str) -> dict[str, str]:
    return {
        match.group(1).casefold(): html.unescape(match.group(2))
        for match in re.finditer(
            r'([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"', tag
        )
    }


def begin_http_login(client) -> dict:
    """Open Habr's account form and return its action and hidden fields."""
    try:
        response = client.get(
            f"{HC_BASE}/users/auth/tmid",
            headers=_headers(Accept="text/html,application/xhtml+xml"),
            follow_redirects=True,
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"Хабр Аккаунт не ответил: {exc}") from exc
    if response.status_code >= 400:
        raise ValueError("Не удалось открыть форму входа Хабр Аккаунта")
    form_match = re.search(
        r'<form\b[^>]*\bid\s*=\s*["\']ident-form["\'][^>]*>(.*?)</form>',
        response.text,
        re.S | re.I,
    )
    if not form_match:
        raise ValueError("Форма входа Хабр Аккаунта не найдена")
    form_open = re.match(r"<form\b[^>]*>", form_match.group(0), re.S | re.I)
    attrs = _tag_attrs(form_open.group(0) if form_open else "")
    raw_action = attrs.get("action") or ""
    action = urljoin(str(response.url), html.unescape(raw_action))
    parsed = urlsplit(action)
    host = parsed.hostname or ""
    if not (
        parsed.scheme == "https"
        and (host == "habr.com" or host.endswith(".habr.com"))
        and parsed.path.startswith("/ru/ident/in/")
    ):
        raise ValueError("Неожиданный адрес формы Хабр Аккаунта")
    hidden = {}
    for tag in re.findall(r"<input\b[^>]*>", form_match.group(1), re.S | re.I):
        input_attrs = _tag_attrs(tag)
        if input_attrs.get("type", "").casefold() == "hidden" and input_attrs.get("name"):
            hidden[input_attrs["name"]] = input_attrs.get("value") or ""
    return {
        "action": action,
        "url": str(response.url),
        "hidden": hidden,
        "captcha": "data-captcha" in form_match.group(0),
    }


def login_http(
    client,
    form: dict,
    email: str,
    password: str,
    smart_token: str = "",
) -> dict:
    """Submit email/password to Habr Account; returns JSON on success."""
    data = {**(form.get("hidden") or {}), "email": email, "password": password}
    if smart_token:
        data["smart-token"] = smart_token
    headers = _headers(
        Accept="application/json, text/javascript, */*; q=0.01",
        **{
            "X-Requested-With": "XMLHttpRequest",
            "Origin": ACCOUNT_BASE,
            "Referer": form.get("url") or f"{HC_BASE}/users/auth/tmid",
        },
    )
    try:
        response = client.post(
            form["action"],
            data=data,
            headers=headers,
            follow_redirects=False,
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"Хабр Аккаунт не ответил: {exc}") from exc
    if response.status_code >= 400:
        try:
            payload = response.json()
        except ValueError as exc:
            raise ValueError("Хабр Аккаунт вернул неожиданный ответ") from exc
    else:
        try:
            payload = response.json()
        except ValueError as exc:
            raise ValueError("Хабр Аккаунт вернул неожиданный ответ") from exc
    if not isinstance(payload, dict):
        raise ValueError("Хабр Аккаунт вернул неожиданный ответ")
    errors = payload.get("errors")
    if isinstance(errors, dict):
        if "smart-token" in errors:
            raise CaptchaRequired(str(errors["smart-token"] or "Требуется капча"))
        messages = [str(value) for value in errors.values() if value]
        if messages:
            raise ValueError("; ".join(messages))
    if payload.get("error"):
        message = re.sub(r"<[^>]+>", " ", str(payload["error"]))
        raise ValueError(" ".join(message.split()) or "Ошибка входа Хабр Аккаунта")
    if response.status_code >= 400 or not payload.get("success"):
        raise ValueError("Неверный email или пароль")
    rurl = payload.get("rurl")
    if isinstance(rurl, str) and rurl:
        target = urljoin(form["action"], rurl)
        parsed = urlsplit(target)
        host = parsed.hostname or ""
        if parsed.scheme == "https" and (host == "habr.com" or host.endswith(".habr.com")):
            try:
                follow = client.get(
                    target,
                    headers=_headers(Accept="text/html,application/xhtml+xml"),
                    follow_redirects=True,
                )
            except httpx.HTTPError:
                follow = None
            if "mfa" in parsed.path.casefold() or (
                follow is not None and "mfa-form" in follow.text
            ):
                payload["_requires_mfa"] = True
    return payload


def verify_http_session(client) -> bool:
    """Check for a real logged-in Habr Career session."""
    try:
        response = client.get(
            f"{HC_BASE}/",
            headers=_headers(Accept="text/html,application/xhtml+xml"),
            follow_redirects=True,
        )
    except httpx.HTTPError:
        return False
    if response.status_code != 200:
        return False
    text = response.text
    if re.search(r'"userLogin"\s*:\s*"[^"]+"', text):
        return True
    return bool(re.search(r'href="[^"]*/profile/notifications"', text))


class HabrCareerSession:
    """Браузерный fallback входа career.habr.com.

    Основной вход — HTTP через форму Хабр Аккаунта (begin_http_login /
    login_http), но account.habr.com требует Yandex SmartCaptcha, поэтому
    без токена капчи используется ручное окно браузера.

    ponytail: раньше проверка входа смотрела на ОТСУТСТВИЕ кнопки
    "Войти" — ложно срабатывала во время OAuth-редиректа на
    accounts.google.com (там кнопки "Войти" тоже нет, потому что это
    вообще не страница Хабра), из-за чего бот выдёргивал браузер на
    другую страницу посреди входа пользователя через Google (баг
    найден вживую 2026-08-28). Теперь — обратный, положительный сигнал:
    ссылка на /profile/notifications есть в шапке только у вошедшего
    пользователя (подтверждено на живом залогиненном аккаунте)."""

    def __init__(self, profile_dir: Path):
        self.profile_dir = profile_dir

    def _is_logged_in(self, driver) -> bool:
        return bool(
            driver.find_elements(By.CSS_SELECTOR, 'a[href$="/profile/notifications"]')
        )

    def ensure_logged_in(self, parameters: dict) -> None:
        from src.job_sources.http_session import save_browser_session

        driver = init_browser(self.profile_dir)
        try:
            get_with_retry(driver, HC_BASE)
            time.sleep(3)
            if self._is_logged_in(driver):
                save_browser_session(driver, self.profile_dir, HABR_HOSTS)
                return

            logger.info(
                "Открылось окно career.habr.com — войдите вручную "
                '(кнопка "Войти" → "Войти через Хабр Аккаунт") в '
                f"открывшемся браузере (до {LOGIN_TIMEOUT_SECONDS}с)."
            )
            reveal_shared_browser()
            deadline = time.monotonic() + LOGIN_TIMEOUT_SECONDS
            while not self._is_logged_in(driver):
                if time.monotonic() > deadline:
                    raise RuntimeError("Timed out waiting for career.habr.com login.")
                time.sleep(2)
            save_browser_session(driver, self.profile_dir, HABR_HOSTS)
        finally:
            driver.quit()
