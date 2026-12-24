"""Чем считать ошибку площадки: нужен вход или настоящий сбой."""

from __future__ import annotations

# Площадка ждала ручного входа и не дождалась (auth.py у площадок:
# «Timed out waiting for … login.»).
LOGIN_MARKERS = ("timed out waiting for", "требует ручного входа")


def error_kind(raw: str | None) -> str:
    """ "login" — нужен вход, иначе "error"."""
    lowered = (raw or "").lower()
    if any(m in lowered for m in LOGIN_MARKERS) and "login" in lowered:
        return "login"
    return "error"
