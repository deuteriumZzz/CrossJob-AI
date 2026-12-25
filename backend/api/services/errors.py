"""Перевод технических ошибок в понятные сообщения."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Optional

from backend.core.vocabulary import error_kind

# Самые частые причины сбоя хода. Ошибка, которой здесь нет: своё русское
# сообщение показываем без адресов, чужое английское — общей фразой, а
# сырой текст целиком остаётся в detail и в логе.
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
    (
        ("redirect response '",),
        "Площадка перенаправила на другую страницу и не показала "
        "вакансии. Повторю на следующем ходу.",
    ),
    (
        ("'401 ", "'403 ", "'999 "),
        "Сайт не пустил приложение. Проверьте, что вход на площадку ещё "
        "действует.",
    ),
    (
        ("'429 ", "http 429", "cooling down", "http cooldown"),
        "Слишком много запросов подряд — сайт попросил подождать. "
        "Повторю на следующем ходу.",
    ),
    (
        ("server error '5",),
        "На стороне сайта сбой. Повторю на следующем ходу.",
    ),
    (
        ("client error '4",),
        "Сайт не принял запрос. Повторю на следующем ходу.",
    ),
    (
        ("timed out", "timeout"),
        "Сайт не ответил вовремя. Повторю на следующем ходу.",
    ),
    (
        (
            "nodename nor servname",
            "getaddrinfo",
            "name resolution",
            "network is unreachable",
            "connection reset",
            "server disconnected",
            "err_internet_disconnected",
            "ssl:",
        ),
        "Нет связи с сайтом. Проверьте интернет или VPN.",
    ),
    (
        ("database is locked",),
        "Данные были заняты другим окном приложения. Повторю на "
        "следующем ходу.",
    ),
)
_UNKNOWN = "Внутренний сбой. Повторю на следующем ходу, подробности в логе."


def classify_error(raw: Optional[str]) -> Optional[dict]:
    """Сырое исключение (str(e), может быть многострочным JSON от
    LLM-провайдера с внутренними org_id и ссылками на чужой биллинг)
    → короткая фраза для человека + текст целиком под сворачиваемую
    деталь. None, если ошибки не было (last_error пуст)."""
    if not raw:
        return None
    lowered = raw.lower()
    if wait := re.search(r"cooldown until (\d+)", lowered):
        until = datetime.fromtimestamp(int(wait[1])).astimezone()
        why = (
            "не пустила приложение"
            if re.search("http 40[13]", lowered)
            else "говорит, что запросов слишком много подряд"
        )
        return {
            "summary": f"Площадка {why}. Жду до {until:%H:%M}, раньше она "
            "вакансии не покажет.",
            "detail": raw,
            "kind": "wait",
            "until": until.isoformat(),
        }
    # kind — статус из единого словаря: "login" (нужен вход) или "error".
    kind = error_kind(raw)
    for needles, summary in _ERROR_PATTERNS:
        if any(needle in lowered for needle in needles):
            return {"summary": summary, "detail": raw, "kind": kind}
    first_line = re.sub(
        r"\s*(?:for url )?['\"(]?https?://\S+", "", raw.strip().splitlines()[0]
    ).strip()
    if not re.search("[а-яё]", first_line, re.I):
        first_line = _UNKNOWN
    summary = (
        first_line if len(first_line) <= 160 else first_line[:157] + "..."
    )
    return {"summary": summary, "detail": raw, "kind": kind}
