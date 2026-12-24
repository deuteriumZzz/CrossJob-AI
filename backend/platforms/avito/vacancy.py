"""Полный текст вакансии Avito: в карточке поиска — только его начало."""

import re
import time

from backend.platforms.avito.search import _navigate_protected

TEXT_WAIT_SECONDS = 20
_TEXT_SCRIPT = """
const text = m => {
  const e = document.querySelector(`[data-marker="item-view/${m}"]`);
  return e ? e.innerText.trim() : '';
};
const body = text('item-description');
return body && [text('item-params'), body].filter(Boolean).join('\\n\\n');
"""

# Avito подменяет часть русских букв похожими латинскими («вaканcии») —
# стоп-слова и поиск подозрительных фраз на таком тексте не срабатывают.
_LATIN = "aceopxyABCEHKMOPTX"
_CYRILLIC = "асеорхуАВСЕНКМОРТХ"
_TO_CYRILLIC = str.maketrans(_LATIN, _CYRILLIC)
_TO_LATIN = str.maketrans(_CYRILLIC, _LATIN)


def _fix_word(match: re.Match) -> str:
    word = match.group(0)
    if re.search(rf"[а-яёА-ЯЁ](?<![{_CYRILLIC}])", word):
        return word.translate(_TO_CYRILLIC)
    if re.search(rf"[a-zA-Z](?<![{_LATIN}])", word):
        return word.translate(_TO_LATIN)
    if re.search("[а-яА-Я]", word):  # «cо», «Oна»: все буквы похожи
        return word.translate(_TO_CYRILLIC)
    return word


def restore_letters(text: str) -> str:
    return re.sub(r"[A-Za-zА-Яа-яЁё]+", _fix_word, text)


def read_vacancy(driver, link: str) -> str:
    """Условия и описание со страницы вакансии. Бросает
    PlatformBlockedError при блокировке, RuntimeError — если текста нет."""
    _navigate_protected(driver, link)
    deadline = time.monotonic() + TEXT_WAIT_SECONDS
    while not (text := driver.execute_script(_TEXT_SCRIPT)):
        if time.monotonic() > deadline:
            raise RuntimeError("Avito не показала описание вакансии")
        time.sleep(1)
    return restore_letters(text)
