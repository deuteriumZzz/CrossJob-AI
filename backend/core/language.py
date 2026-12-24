"""Определение языка текста."""

from __future__ import annotations

import re


def looks_russian(text: str) -> bool:
    letters = [ch for ch in text if ch.isalpha()]
    cyrillic = sum(
        1 for ch in letters if "а" <= ch.lower() <= "я" or ch in "ёЁ"
    )
    return bool(letters) and cyrillic / len(letters) > 0.3


def has_cyrillic(text: str) -> bool:
    return bool(re.search("[а-яё]", text or "", re.IGNORECASE))
