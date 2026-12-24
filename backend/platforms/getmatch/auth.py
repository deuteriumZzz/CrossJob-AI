import httpx

GM_BASE = "https://getmatch.ru"
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)


def _headers(**extra):
    return {
        "User-Agent": UA,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Origin": GM_BASE,
        "Referer": f"{GM_BASE}/",
        "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
        **extra,
    }


def _detail(response, fallback: str) -> str:
    try:
        payload = response.json()
    except ValueError:
        return fallback
    detail = payload.get("detail") if isinstance(payload, dict) else None
    if isinstance(detail, str) and detail:
        if detail.strip().casefold() in {"not found", "internal server error"}:
            return fallback
        return detail
    if isinstance(detail, list):
        messages = [
            str(item.get("msg"))
            for item in detail
            if isinstance(item, dict) and item.get("msg")
        ]
        if messages:
            text = "; ".join(messages)
            if "recruiter" in text and "candidate" in text:
                return "GetMatch не поддерживает вход по паролю для соискателя — используйте код из письма или Telegram"
            return text
    return fallback


def request_login_code(client, username: str) -> dict:
    """Request a GetMatch one-time login code for a candidate account."""
    try:
        client.get(
            f"{GM_BASE}/", headers={"User-Agent": UA, "Accept": "text/html"}
        )
        response = client.post(
            f"{GM_BASE}/api/auth/otp",
            json={"username": username, "role": "candidate"},
            headers=_headers(),
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"GetMatch не ответил: {exc}") from exc
    if response.status_code >= 400:
        raise ValueError(_detail(response, "Не удалось отправить код"))
    try:
        payload = response.json()
    except ValueError as exc:
        raise ValueError("GetMatch вернул неожиданный ответ") from exc
    if not isinstance(payload, dict):
        raise ValueError("GetMatch вернул неожиданный ответ")
    return payload


def authorize_login_code(client, username: str, code: str) -> dict:
    """Confirm GetMatch login with the 4-digit code."""
    try:
        response = client.post(
            f"{GM_BASE}/api/auth/authorize",
            json={
                "login_username": username,
                "code": code,
                "role": "candidate",
            },
            headers=_headers(),
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"GetMatch не ответил: {exc}") from exc
    if response.status_code >= 400:
        fallback = (
            "Неверный код или аккаунт не найден"
            if response.status_code in (401, 403, 404)
            else "Неверный код"
        )
        raise ValueError(_detail(response, fallback))
    try:
        payload = response.json()
    except ValueError as exc:
        raise ValueError("GetMatch вернул неожиданный ответ") from exc
    if not isinstance(payload, dict):
        raise ValueError("GetMatch вернул неожиданный ответ")
    if payload.get("authorized") is not True:
        raise ValueError("Неверный код")
    return payload


def login_with_password(
    client, username: str, password: str, role: str = "candidate"
) -> dict:
    """Password login (used only if GetMatch reports that the account has a password)."""
    try:
        response = client.post(
            f"{GM_BASE}/api/auth/login",
            json={
                "login_username": username,
                "password": password,
                "role": role,
            },
            headers=_headers(),
        )
    except httpx.HTTPError as exc:
        raise ValueError(f"GetMatch не ответил: {exc}") from exc
    if response.status_code >= 400:
        raise ValueError(
            _detail(
                response,
                (
                    "Неверный пароль"
                    if response.status_code in (401, 403)
                    else "Не удалось войти по паролю"
                ),
            )
        )
    try:
        payload = response.json()
    except ValueError as exc:
        raise ValueError("GetMatch вернул неожиданный ответ") from exc
    if not isinstance(payload, dict):
        raise ValueError("GetMatch вернул неожиданный ответ")
    if payload.get("authorized") is not True:
        raise ValueError("Неверный пароль")
    return payload


def verify_session(client) -> bool:
    """Check the authenticated candidate profile endpoint."""
    try:
        response = client.get(f"{GM_BASE}/api/auth/me", headers=_headers())
    except httpx.HTTPError:
        return False
    if response.status_code != 200:
        return False
    try:
        payload = response.json()
    except ValueError:
        return False
    if not isinstance(payload, dict) or not payload:
        return False
    if payload.get("status") == "anonymous":
        return False
    detail = payload.get("detail")
    if isinstance(detail, str) and "login" in detail.casefold():
        return False
    return True
