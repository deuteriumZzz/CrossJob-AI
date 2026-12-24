"""Перевод технических ошибок в понятные сообщения."""

from __future__ import annotations

from typing import Optional

from backend.core.vocabulary import error_kind

# ponytail: узкий набор самых частых причин ошибки прогона (упирались
# в это вживую — Groq TPM 429 несколько раз за сессию), не общий
# парсер всех возможных исключений. Нераспознанное — просто обрезается
# до одной строки как summary, сырой текст всегда доступен целиком в
# detail (сворачиваемый <details> в дашборде), так что информация не
# теряется — ухудшается только читаемость нераспознанных случаев.
_ERROR_PATTERNS = (
    (
        ("timed out waiting for",),
        "Нужен вход: площадка ждала, пока вы войдёте, и время вышло. "
        "Нажмите «Войти» — откроется окно площадки, войдите там.",
    ),
    (
        ("timed out receiving message from renderer",),
        "Страница площадки не загрузилась — браузер завис на ней. Бот "
        "повторяет загрузку сам; если повторяется часто — площадка "
        "тормозит или ограничивает доступ.",
    ),
    (
        ("rate_limit_exceeded", "rate limit"),
        "Провайдер LLM временно перегружен — бот подождёт и повторит "
        "на следующем прогоне.",
    ),
    (
        # "401" только как HTTP-статус: голое "401" попадалось в
        # шестнадцатеричных адресах стека chromedriver, и зависшая
        # страница hh показывалась как "неверный API-ключ LLM".
        (
            "invalid_api_key",
            "incorrect api key",
            "error code: 401",
            "status code 401",
            "401 unauthorized",
        ),
        "Провайдер LLM не принял API-ключ — проверьте его в "
        "Настройки → Провайдер ИИ.",
    ),
    (
        ("insufficient_quota", "exceeded your current quota"),
        "У провайдера LLM закончилась квота/баланс — проверьте счёт "
        "или переключите провайдера в Настройках.",
    ),
    (
        ("connectionerror", "connect timeout", "connection refused"),
        "Не удалось подключиться к площадке/провайдеру — сеть или "
        "сервис недоступны, бот повторит позже.",
    ),
    (
        ("chrome instance exited", "chrome not reachable"),
        "Chrome не смог запуститься (упал при старте или завис) — "
        "бот повторит на следующем прогоне.",
    ),
    (
        ("cannot connect to chrome", "session not created"),
        "Не удалось подключиться к браузеру Chrome для этой площадки "
        "— бот повторит на следующем прогоне.",
    ),
    (
        # Реальный случай из лога: Chrome закрылся сам во время
        # прогона (упал/убит системой) — сессия Selenium теряется.
        ("invalid session id",),
        "Chrome закрылся во время работы — бот повторит на следующем "
        "прогоне.",
    ),
)


def classify_error(raw: Optional[str]) -> Optional[dict]:
    """Сырое исключение (str(e), может быть многострочным JSON от
    LLM-провайдера с внутренними org_id и ссылками на чужой биллинг)
    → короткая фраза для человека + текст целиком под сворачиваемую
    деталь. None, если ошибки не было (last_error пуст)."""
    if not raw:
        return None
    lowered = raw.lower()
    # kind — статус из единого словаря: "login" (нужен вход) или "error".
    kind = error_kind(raw)
    for needles, summary in _ERROR_PATTERNS:
        if any(needle in lowered for needle in needles):
            return {"summary": summary, "detail": raw, "kind": kind}
    first_line = raw.strip().splitlines()[0]
    summary = (
        first_line if len(first_line) <= 160 else first_line[:157] + "..."
    )
    return {"summary": summary, "detail": raw, "kind": kind}
