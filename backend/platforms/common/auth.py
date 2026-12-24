"""Platform connection flows for the settings UI.

Avito и LinkedIn подключаются в видимом окне Chrome — там капча/2FA
проходятся пользователем на стороне площадки. GeekJob, GetMatch и
Habr Career входят через HTTPS-формы самих сайтов (email/код, OTP,
email/пароль); пароли не сохраняются и используются только для одного
запроса к форме. Для Habr при требовании Yandex SmartCaptcha остаётся
явный fallback в окно Chrome — капчу нельзя пройти чистым HTTP.
"""

from __future__ import annotations

import shutil
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlsplit

import httpx
from selenium.webdriver.common.by import By

from backend.browser import forms_browser
from backend.browser.chrome import open_visible_browser
from backend.platforms.avito.browser import init_avito_browser
from backend.platforms.common.http_session import (
    PLATFORM_HOSTS,
    has_saved_session,
    platform_session_dir,
    save_browser_session,
    save_client_session,
)
from backend.platforms.geekjob import auth as geekjob_auth
from backend.platforms.getmatch import auth as getmatch_auth
from backend.platforms.habr_career import auth as habr_auth
from backend.platforms.linkedin.browser import init_linkedin_browser

PLATFORMS = {
    "geekjob": (
        "GeekJob",
        "https://geekjob.ru/signin/geek",
        PLATFORM_HOSTS["geekjob"],
    ),
    "getmatch": (
        "GetMatch",
        "https://getmatch.ru/",
        PLATFORM_HOSTS["getmatch"],
    ),
    "habr_career": (
        "Habr Career",
        "https://career.habr.com/",
        PLATFORM_HOSTS["habr_career"],
    ),
    "linkedin": (
        "LinkedIn",
        "https://www.linkedin.com/login",
        ("linkedin.com",),
    ),
    "avito": ("Avito", "https://www.avito.ru/", ("avito.ru",)),
    # Не площадки, а аккаунты для анкет из чатов: форма может просить войти.
    "google": (
        "Google",
        "https://accounts.google.com/ServiceLogin"
        "?continue=https://docs.google.com/forms/u/0/",
        ("docs.google.com", "myaccount.google.com"),
    ),
    "yandex": (
        "Яндекс",
        "https://passport.yandex.ru/auth?retpath=https://id.yandex.ru/",
        ("id.yandex.ru",),
    ),
}
FORM_ACCOUNTS = ("google", "yandex")
# Вход живёт в самом профиле Chrome, а не в отдельном файле cookie.
_PROFILE_LOGIN = ("linkedin", "avito", *FORM_ACCOUNTS)
# Страница, на которой проверяем положительные признаки входа в браузере.
_VERIFY_URLS = {
    "geekjob": "https://geekjob.ru/",
    "getmatch": "https://getmatch.ru/profile",
    "habr_career": "https://career.habr.com/",
    "linkedin": "https://www.linkedin.com/feed/",
    "avito": "https://www.avito.ru/",
}
_HTTP_PLATFORMS = {"geekjob", "getmatch", "habr_career"}
_BROWSER_FALLBACK_PLATFORMS = {"habr_career"}
_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
_lock = threading.RLock()
_sessions: dict[str, Any] = {}  # HTTP-вход или (драйвер, когда)
_TTL = 600
_WATCH_SECONDS = 1.5


def return_to_app() -> None:
    """Вернуть окно приложения вперёд; настоящее действие ставит desktop."""


@dataclass
class _HttpLogin:
    client: httpx.Client
    platform: str
    step: str
    fields: list[dict] = field(default_factory=list)
    message: str = ""
    data: dict = field(default_factory=dict)
    touched: float = field(default_factory=time.monotonic)
    browser_fallback: bool = False


def _field(
    name: str,
    label: str,
    *,
    type_: str = "text",
    placeholder: str = "",
    inputmode: Optional[str] = None,
    autocomplete: Optional[str] = None,
    maxlength: Optional[int] = None,
) -> dict:
    item: dict[str, Any] = {"name": name, "label": label, "type": type_}
    if placeholder:
        item["placeholder"] = placeholder
    if inputmode:
        item["inputmode"] = inputmode
    if autocomplete:
        item["autocomplete"] = autocomplete
    if maxlength:
        item["maxlength"] = maxlength
    return item


def _profile(output: Path, platform: str) -> Path:
    if platform == "linkedin":
        return output / ".linkedin_profile"
    if platform == "avito":
        return output / ".chrome_profile_avito"
    if platform in FORM_ACCOUNTS:
        return output / forms_browser.PROFILE_NAME
    return platform_session_dir(output, platform)


def _login_marker(output: Path, platform: str) -> Path:
    name = platform if platform in FORM_ACCOUNTS else "verified"
    return _profile(output, platform) / f".crossjob_login_{name}"


def _browser(output: Path, platform: str):
    """Visible browser window: пользователь входит в аккаунт сам."""
    if platform in FORM_ACCOUNTS:
        return forms_browser.LoginWindow(output)
    profile = _profile(output, platform)
    if platform == "linkedin":
        driver = init_linkedin_browser(profile, headless=False)
    elif platform == "avito":
        driver = init_avito_browser(profile, headless=False)
    else:
        driver = open_visible_browser(profile)
    _center_window(driver)
    return driver


def _center_window(driver) -> None:
    """Окно входа по центру экрана, а не поверх всего."""
    try:
        left, top, width, height = driver.execute_script(
            "return [screen.availLeft || 0, screen.availTop || 0,"
            " screen.availWidth, screen.availHeight]"
        )
        w, h = min(1040, width), min(820, height)
        driver.set_window_rect(
            left + (width - w) // 2, top + (height - h) // 2, w, h
        )
    except Exception:
        pass


def _close(key):
    session = _sessions.pop(key, None)
    if isinstance(session, _HttpLogin):
        try:
            session.client.close()
        except Exception:
            pass
    elif session:
        try:
            session[0].quit()
        except Exception:
            pass


def _expire():
    now = time.monotonic()
    for key, session in list(_sessions.items()):
        if isinstance(session, _HttpLogin):
            if now - session.touched > _TTL:
                _close(key)
        else:
            _, touched = session
            if now - touched > _TTL:
                _close(key)


def _schedule_expiry(key, token):
    def check():
        with _lock:
            session = _sessions.get(key)
            if not session:
                return
            current = (
                session if isinstance(session, _HttpLogin) else session[0]
            )
            if current is not token:
                return
            _expire()
            if key in _sessions:
                _schedule_expiry(key, token)

    timer = threading.Timer(_TTL + 1, check)
    timer.daemon = True
    timer.start()


def _key(output: Path, platform: str):
    if platform not in PLATFORMS:
        raise ValueError("Unknown platform")
    return (str(output.resolve()), platform)


def _driver_alive(driver) -> bool:
    try:
        return bool(driver.window_handles)
    except Exception:
        return False


def _owns(driver, platform: str) -> bool:
    try:
        url = driver.current_url
    except Exception:
        return False
    host = urlsplit(url).hostname or ""
    return any(
        host == domain or host.endswith("." + domain)
        for domain in PLATFORMS[platform][2]
    )


def _looks_verified(driver, platform: str) -> bool:
    """Положительные признаки входа на самой площадке (без перехода)."""
    if not _owns(driver, platform):
        return False
    if platform in FORM_ACCOUNTS:
        return True  # сюда Google и Яндекс пускают только после входа
    try:
        if platform == "linkedin":
            # li_at LinkedIn ставит только после входа и проверок, а вёрстку
            # ленты меняет часто.
            path = urlsplit(driver.current_url).path
            return not path.startswith(
                ("/login", "/checkpoint", "/uas")
            ) and bool(driver.get_cookie("li_at"))
        if platform == "avito":
            if driver.find_elements(By.CSS_SELECTOR, 'a[href*="#login"]'):
                return False
            return bool(
                driver.find_elements(
                    By.CSS_SELECTOR,
                    'a[href*="/profile"], [data-marker="header/user-menu"]',
                )
            )
        if platform == "habr_career":
            return bool(
                driver.find_elements(
                    By.CSS_SELECTOR, 'a[href$="/profile/notifications"]'
                )
            )
        if platform == "geekjob":
            login = driver.find_elements(
                By.XPATH, '//a[normalize-space()="Войти / Регистрация"]'
            )
            return not login and bool(
                driver.find_elements(
                    By.CSS_SELECTOR,
                    'a[href*="/profile"], a[href*="/account"], [class*="avatar"]',
                )
            )
        if platform == "getmatch":
            login = driver.find_elements(
                By.XPATH, '//button[normalize-space()="Войти"]'
            )
            if login:
                return False
            return "/profile" in driver.current_url or bool(
                driver.find_elements(
                    By.CSS_SELECTOR,
                    'a[href*="/profile"], button[aria-label*="профил"]',
                )
            )
    except Exception:
        return False
    return False


def _verified(driver, platform: str) -> bool:
    """Реальная проверка: открыть страницу площадки и найти признаки аккаунта."""
    try:
        if _looks_verified(driver, platform):
            return True
        if platform in FORM_ACCOUNTS:
            return False  # человек ещё входит — страницу у него не отбираем
        driver.get(_VERIFY_URLS[platform])
        for attempt in range(3):
            if attempt:
                time.sleep(2)
            if _looks_verified(driver, platform):
                return True
        return False
    except Exception:
        return False


def _saved_connected(output: Path, platform: str) -> bool:
    profile = _profile(output, platform)
    if platform in _PROFILE_LOGIN:
        cookie_db = (profile / "Default" / "Network" / "Cookies").exists() or (
            profile / "Default" / "Cookies"
        ).exists()
        return cookie_db and _login_marker(output, platform).exists()
    return has_saved_session(profile, PLATFORMS[platform][2])


def _state(
    active: bool,
    connected: bool,
    step: str,
    message: str = "",
    *,
    mode: str = "browser",
    fields: Optional[list[dict]] = None,
    browser_fallback: bool = False,
) -> dict:
    return {
        "active": bool(active),
        "connected": bool(connected),
        "mode": mode,
        "step": step,
        "fields": list(fields or []),
        "message": message,
        "browser_fallback": bool(browser_fallback),
    }


_BROWSER_MESSAGE = (
    "Войдите в открывшемся окне Chrome. "
    "Оно закроется само, когда вход выполнится."
)
_READY_MESSAGE = "Вход выполнен, сохраняю."


def _browser_state(driver, platform: str) -> dict:
    if _looks_verified(driver, platform):
        return _state(True, False, "ready", _READY_MESSAGE, mode="browser")
    return _state(True, False, "browser", _BROWSER_MESSAGE, mode="browser")


def _http_state(session: _HttpLogin, message: Optional[str] = None) -> dict:
    return _state(
        True,
        False,
        session.step,
        session.message if message is None else message,
        mode="http",
        fields=session.fields,
        browser_fallback=session.browser_fallback,
    )


def _new_http_client(platform: str) -> httpx.Client:
    return httpx.Client(
        timeout=httpx.Timeout(30.0, connect=15.0),
        follow_redirects=True,
        headers={
            "User-Agent": _UA,
            "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
        },
    )


def _create_http_session(platform: str) -> _HttpLogin:
    client = _new_http_client(platform)
    if platform == "geekjob":
        return _HttpLogin(
            client,
            platform,
            "email",
            [
                _field(
                    "email",
                    "Email",
                    type_="email",
                    placeholder="you@example.com",
                    autocomplete="email",
                )
            ],
            "Введите email — GeekJob пришлёт одноразовый код для входа.",
        )
    if platform == "getmatch":
        return _HttpLogin(
            client,
            platform,
            "username",
            [
                _field(
                    "username",
                    "Почта или Telegram",
                    placeholder="you@example.com или @username",
                    autocomplete="username",
                )
            ],
            "Введите почту или Telegram, указанные в GetMatch.",
        )
    if platform == "habr_career":
        return _HttpLogin(
            client,
            platform,
            "credentials",
            [
                _field(
                    "email",
                    "Email Хабр Аккаунта",
                    type_="email",
                    placeholder="you@example.com",
                    autocomplete="email",
                ),
                _field(
                    "password",
                    "Пароль",
                    type_="password",
                    placeholder="Пароль от Хабр Аккаунта",
                    autocomplete="current-password",
                ),
            ],
            "Введите email и пароль от Хабр Аккаунта. Пароль отправляется только на account.habr.com и не сохраняется.",
        )
    raise ValueError("Unknown platform")


def _value(
    fields: dict,
    name: str,
    label: str,
    *,
    secret: bool = False,
    max_len: int = 320,
) -> str:
    raw = fields.get(name)
    value = "" if raw is None else str(raw)
    if not secret:
        value = value.strip()
    if not value:
        raise ValueError(f"Укажите {label}")
    if len(value) > max_len:
        raise ValueError(f"Слишком длинное значение поля «{label}»")
    return value


def _complete_http(output: Path, platform: str, session: _HttpLogin) -> dict:
    profile = _profile(output, platform)
    try:
        save_client_session(session.client, profile, PLATFORMS[platform][2])
    except ValueError as exc:
        raise ValueError(f"Не удалось сохранить сессию входа: {exc}") from exc
    _close(_key(output, platform))
    return _state(False, True, "done", "Сессия сохранена.", mode="http")


def _submit_geekjob(output: Path, session: _HttpLogin, fields: dict) -> dict:
    client = session.client
    if session.step == "email":
        email = _value(fields, "email", "email", max_len=254)
        geekjob_auth.request_login_code(client, email)
        session.data["email"] = email
        session.step = "code"
        session.fields = [
            _field(
                "code",
                "Код из письма",
                inputmode="numeric",
                autocomplete="one-time-code",
            )
        ]
        session.message = f"Код отправлен на {email}. Введите код из письма."
        return _http_state(session)
    if session.step == "code":
        email = session.data.get("email") or ""
        if fields.get("action") == "resend":
            if not email:
                raise ValueError("Начните вход заново — email не сохранён")
            geekjob_auth.request_login_code(client, email, resend=True)
            session.message = f"Код отправлен повторно на {email}."
            return _http_state(session)
        # код из письма копируют с пробелами
        code = "".join(
            _value(fields, "code", "код из письма", max_len=32).split()
        )
        geekjob_auth.submit_login_code(client, email, code)
        return _complete_http(output, "geekjob", session)
    raise ValueError("Сеанс входа GeekJob завершён — начните заново")


def _submit_getmatch(output: Path, session: _HttpLogin, fields: dict) -> dict:
    client = session.client
    if session.step == "username":
        username = _value(
            fields, "username", "почту или Telegram", max_len=254
        )
        payload = getmatch_auth.request_login_code(client, username)
        session.data["username"] = username
        if payload.get("password"):
            session.step = "password"
            session.fields = [
                _field(
                    "password",
                    "Пароль",
                    type_="password",
                    placeholder="Пароль от GetMatch",
                    autocomplete="current-password",
                )
            ]
            session.message = (
                "У этого аккаунта GetMatch есть пароль — введите его."
            )
        else:
            sent_tg = bool(payload.get("sent_tg"))
            sent_email = bool(payload.get("sent_email"))
            where = (
                "в Telegram"
                if sent_tg
                else "на почту" if sent_email else "на указанный контакт"
            )
            session.step = "code"
            session.fields = [
                _field(
                    "code",
                    "Код из сообщения",
                    placeholder="4 цифры",
                    inputmode="numeric",
                    autocomplete="one-time-code",
                    maxlength=4,
                )
            ]
            session.message = (
                f"Код отправлен {where}. Введите 4 цифры из сообщения."
            )
        return _http_state(session)
    username = session.data.get("username") or ""
    if session.step == "code":
        if fields.get("action") == "resend":
            if not username:
                raise ValueError("Начните вход заново — логин не сохранён")
            payload = getmatch_auth.request_login_code(client, username)
            if payload.get("password"):
                session.step = "password"
                session.fields = [
                    _field(
                        "password",
                        "Пароль",
                        type_="password",
                        placeholder="Пароль от GetMatch",
                        autocomplete="current-password",
                    )
                ]
                session.message = (
                    "У этого аккаунта GetMatch есть пароль — введите его."
                )
            else:
                session.message = f"Код отправлен повторно {('в Telegram' if payload.get('sent_tg') else 'на почту')}."
            return _http_state(session)
        code = _value(fields, "code", "код из сообщения", max_len=16)
        getmatch_auth.authorize_login_code(client, username, code)
        if not getmatch_auth.verify_session(client):
            raise ValueError(
                "GetMatch подтвердил вход, но сессия не сохранилась — попробуйте ещё раз"
            )
        return _complete_http(output, "getmatch", session)
    if session.step == "password":
        password = _value(
            fields, "password", "пароль", secret=True, max_len=512
        )
        getmatch_auth.login_with_password(client, username, password)
        if not getmatch_auth.verify_session(client):
            raise ValueError(
                "GetMatch подтвердил вход, но сессия не сохранилась — попробуйте ещё раз"
            )
        return _complete_http(output, "getmatch", session)
    raise ValueError("Сеанс входа GetMatch завершён — начните заново")


def _submit_habr(output: Path, session: _HttpLogin, fields: dict) -> dict:
    if session.step != "credentials":
        raise ValueError(
            "Хабр требует подтверждение в окне браузера — нажмите «Войти через окно Chrome» "
            "или начните подключение заново."
        )
    email = _value(fields, "email", "email Хабр Аккаунта", max_len=254)
    password = _value(
        fields, "password", "пароль Хабр Аккаунта", secret=True, max_len=512
    )
    client = session.client
    form = session.data.get("form")
    if not form:
        form = habr_auth.begin_http_login(client)
        session.data["form"] = form
    try:
        payload = habr_auth.login_http(
            client,
            form,
            email,
            password,
            smart_token=str(fields.get("smart_token") or "").strip(),
        )
    except habr_auth.CaptchaRequired:
        session.step = "captcha"
        session.fields = []
        session.browser_fallback = True
        session.message = (
            "Хабр требует проверку «Я не робот» (Yandex SmartCaptcha). "
            "Пройти её можно только в окне браузера — нажмите «Войти через окно Chrome»."
        )
        return _http_state(session)
    if payload.get("_requires_mfa") or not habr_auth.verify_http_session(
        client
    ):
        session.step = "browser_required"
        session.fields = []
        session.browser_fallback = True
        session.message = (
            "Хабр требует дополнительное подтверждение входа (2FA) или проверку. "
            "Войдите через окно Chrome — после этого сессия сохранится."
        )
        return _http_state(session)
    return _complete_http(output, "habr_career", session)


def status(output: Path, platform: Optional[str] = None):
    """Статус сохранённых сессий или состояние активного входа."""
    with _lock:
        _expire()
        if platform is not None:
            key = _key(output, platform)
            session = _sessions.get(key)
            if isinstance(session, _HttpLogin):
                return _http_state(session)
            if session is not None:
                driver, _ = session
                if _driver_alive(driver):
                    return _browser_state(driver, platform)
                _close(key)
                return_to_app()
            connected = _saved_connected(output, platform)
            return _state(
                False,
                connected,
                "idle",
                "Сессия сохранена." if connected else "Не подключено.",
                mode="http" if platform in _HTTP_PLATFORMS else "browser",
            )
        platforms: list[dict] = []
        accounts: list[dict] = []
        for name, (label, _, _) in PLATFORMS.items():
            (accounts if name in FORM_ACCOUNTS else platforms).append(
                {
                    "id": name,
                    "label": label,
                    "connected": bool(_saved_connected(output, name)),
                    "mode": "http" if name in _HTTP_PLATFORMS else "browser",
                }
            )
        return {"platforms": platforms, "accounts": accounts}


def _watch_browser(output: Path, platform: str, driver) -> None:
    """Сам замечает вход: страница приложения в фоне опрашивает нас редко.

    Признак входа нужен дважды подряд, чтобы не закрыть окно посреди
    перехода между страницами."""
    key = _key(output, platform)
    seen = 0
    while True:
        time.sleep(_WATCH_SECONDS)
        with _lock:
            session = _sessions.get(key)
            if not isinstance(session, tuple) or session[0] is not driver:
                return
            if not _driver_alive(driver):
                _close(key)
                return_to_app()
                return
            seen = seen + 1 if _looks_verified(driver, platform) else 0
            if seen < 2:
                continue
            seen = 0
            try:
                if finish(output, platform)["connected"]:
                    return
            except ValueError:
                return


def _start_browser_locked(key, output: Path, platform: str) -> dict:
    driver = _browser(output, platform)
    try:
        driver.set_page_load_timeout(45)
        driver.get(PLATFORMS[platform][1])
        _sessions[key] = (driver, time.monotonic())
        _schedule_expiry(key, driver)
        threading.Thread(
            target=_watch_browser, args=(output, platform, driver), daemon=True
        ).start()
        return _browser_state(driver, platform)
    except Exception:
        try:
            driver.quit()
        finally:
            pass
        raise


def start(output: Path, platform: str):
    key = _key(output, platform)
    with _lock:
        _expire()
        _close(key)
        if platform in _HTTP_PLATFORMS:
            session = _create_http_session(platform)
            _sessions[key] = session
            _schedule_expiry(key, session)
            return _http_state(session)
        return _start_browser_locked(key, output, platform)


def start_browser(output: Path, platform: str):
    """Явный вход через видимое окно Chrome (Avito/LinkedIn и fallback Habr)."""
    key = _key(output, platform)
    if (
        platform in _HTTP_PLATFORMS
        and platform not in _BROWSER_FALLBACK_PLATFORMS
    ):
        raise ValueError(
            "Для этой площадки вход выполняется через форму на сайте, без окна браузера"
        )
    with _lock:
        _expire()
        _close(key)
        return _start_browser_locked(key, output, platform)


def submit(output: Path, platform: str, fields: Optional[dict] = None):
    _key(output, platform)
    if platform not in _HTTP_PLATFORMS:
        raise ValueError(
            "Вход выполняется вручную в открытом окне браузера — "
            "вводить пароль в приложении не нужно."
        )
    with _lock:
        _expire()
        key = _key(output, platform)
        session = _sessions.get(key)
        if not isinstance(session, _HttpLogin):
            raise ValueError(
                "Сеанс входа не активен — откройте форму входа заново"
            )
        session.touched = time.monotonic()
        data = {str(k): str(v) for k, v in (fields or {}).items()}
        try:
            if platform == "geekjob":
                return _submit_geekjob(output, session, data)
            if platform == "getmatch":
                return _submit_getmatch(output, session, data)
            if platform == "habr_career":
                return _submit_habr(output, session, data)
        except httpx.HTTPError as exc:
            label = PLATFORMS[platform][0]
            raise ValueError(f"{label} не ответил: {exc}") from exc
    raise ValueError("Unknown platform")


def finish(output: Path, platform: str):
    key = _key(output, platform)
    with _lock:
        _expire()
        session = _sessions.get(key)
        if isinstance(session, _HttpLogin):
            raise ValueError(
                "Вход выполняется через форму на сайте — отправьте данные формы"
            )
        if session is None:
            if _saved_connected(output, platform):
                return _state(
                    False,
                    True,
                    "done",
                    "Сессия сохранена.",
                    mode="http" if platform in _HTTP_PLATFORMS else "browser",
                )
            raise ValueError("Сеанс входа завершён")
        driver, _ = session
        if not _driver_alive(driver):
            _close(key)
            raise ValueError("Окно входа закрыто — откройте его заново")
        if not _verified(driver, platform):
            _sessions[key] = (driver, time.monotonic())
            return {
                **_browser_state(driver, platform),
                "message": "Вход пока не подтверждён. Завершите вход в окне браузера.",
            }
        profile = _profile(output, platform)
        if platform not in _PROFILE_LOGIN:
            try:
                save_browser_session(driver, profile, PLATFORMS[platform][2])
            except ValueError as exc:
                _sessions[key] = (driver, time.monotonic())
                return {
                    **_browser_state(driver, platform),
                    "message": f"Не удалось сохранить сессию входа: {exc}",
                }
        else:
            profile.mkdir(parents=True, exist_ok=True)
            _login_marker(output, platform).touch()
        _close(key)
        return_to_app()
        return _state(False, True, "done", "Сессия сохранена.", mode="browser")


def logout(output: Path, platform: str):
    """Завершает активный сеанс и удаляет сохранённые данные входа."""
    key = _key(output, platform)
    with _lock:
        _expire()
        _close(key)
        profile = _profile(output, platform)
        if platform in FORM_ACCOUNTS:
            forms_browser.close_all()
        shutil.rmtree(profile, ignore_errors=True)
        legacy = output / f".chrome_profile_{platform}"
        (legacy / ".crossjob_http_cookies.json").unlink(missing_ok=True)
    return _state(False, False, "idle", "Вы вышли из аккаунта.")


def cancel(output: Path, platform: str):
    key = _key(output, platform)
    with _lock:
        _close(key)
        connected = _saved_connected(output, platform)
    return _state(
        False,
        connected,
        "idle",
        "Сессия сохранена." if connected else "Вход отменён.",
        mode="http" if platform in _HTTP_PLATFORMS else "browser",
    )
