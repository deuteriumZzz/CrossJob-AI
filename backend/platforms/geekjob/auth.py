import httpx

from backend.core.logging import logger

GJ_BASE = "https://geekjob.ru"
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
            headers={
                "User-Agent": UA,
                "Accept": "text/html,application/xhtml+xml",
            },
        )
        device = {
            "cookie": "; ".join(
                f"{key}={value}" for key, value in client.cookies.items()
            ),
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
    said = _error_message(response)
    # Плашка ошибки на странице ничего не доказывает: спрашиваем сам кабинет.
    if response.status_code < 400 and not said and verify_session(client):
        return
    refused = "ui message error" in response.text
    logger.warning(
        "GeekJob: вход по коду не прошёл — "
        f"HTTP {response.status_code}, страница {response.url.path}, "
        f"цифр в коде {len(code)}, отказ на странице: {refused}, {said or '—'}"
    )
    if said:
        raise ValueError(said)
    if refused:
        raise ValueError(
            "GeekJob не принял код. Нужен код из последнего письма, целиком"
        )
    raise ValueError("GeekJob не подтвердил вход — запросите новый код")


def _error_message(response) -> str:
    """Текст ошибки из JSON-ответа сайта; пусто — ошибки нет."""
    try:
        payload = response.json()
    except ValueError:
        return ""
    if not isinstance(payload, dict):
        return ""
    if payload.get("error") or payload.get("success") is False:
        return str(payload.get("message") or "Неверный код")
    return ""


def verify_session(client) -> bool:
    """Вошли ли: гостю кабинет отвечает «Вы не авторизованы». Любая другая
    жалоба (например, нет резюме) — это уже ответ вошедшему."""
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
    if not isinstance(payload, dict):
        return False
    if not payload.get("error"):
        return "responded" in payload or isinstance(payload.get("data"), list)
    message = str(payload.get("message") or "").lower()
    logger.info(f"GeekJob: кабинет ответил «{message[:120]}»")
    return bool(message) and not any(
        word in message for word in ("авториз", "войти", "войдите")
    )
