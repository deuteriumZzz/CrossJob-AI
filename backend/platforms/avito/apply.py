import time

from selenium.webdriver.common.by import By

from backend.platforms.avito.search import _navigate_protected
from backend.platforms.common.http_session import SubmissionUncertain

PAGE_LOAD_WAIT_SECONDS = 4
# ponytail: точная разметка кнопки отклика на детальной странице НЕ
# подтверждена вживую — avito.ru отдаёт "Доступ ограничен: проверка
# безопасности" на неё без реального залогиненного браузерного
# отпечатка (см. docstring init_avito_browser), увидеть саму кнопку
# было нечем. "Откликнуться"/"Отправить резюме" — обе формулировки
# встречаются в паблик-хелпе Авито про отклики на вакансии. Если
# первый реальный прогон с auto_apply вернёт dry-run на всех
# вакансиях с меткой "Отклик с резюме" — смотрите живую разметку и
# правьте эти строки.
_APPLY_TEXT_MARKERS = ("откликнуться", "отправить резюме", "откликнулись")


def apply_to_job(driver, job_link: str, dry_run: bool = False) -> bool:
    if driver is None:
        raise RuntimeError(
            "Avito: HTTP application is unavailable; browser session required"
        )
    _navigate_protected(driver, job_link)
    buttons = [
        el
        for el in driver.find_elements(
            By.CSS_SELECTOR, 'button, a[role="button"]'
        )
        if el.is_displayed()
    ]
    if any("откликнулись" in (el.text or "").lower() for el in buttons):
        return False
    for el in buttons:
        text = (el.text or "").strip().lower()
        if not any(marker in text for marker in _APPLY_TEXT_MARKERS):
            continue
        if dry_run:
            return True
        try:
            driver.execute_script("arguments[0].click();", el)
            if _wait_responded(driver):
                return True
        except Exception as exc:
            raise SubmissionUncertain(
                "Avito submission could not be confirmed"
            ) from exc
        raise SubmissionUncertain("Avito did not confirm the submission")
    return False


# Вживую 6.11: отклик на Авито — сам клик «Откликнуться» (кнопка потом не
# меняется), а в открывшемся чате с работодателем появляется системное
# «Вы откликнулись на вакансию». Нет его — отклик не засчитываем.
_RESPONDED_TEXT = "вы откликнулись"
RESPONDED_WAIT_SECONDS = 10


def _wait_responded(driver) -> bool:
    deadline = time.monotonic() + RESPONDED_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(1)
        body = driver.find_element(By.TAG_NAME, "body").text.lower()
        if _RESPONDED_TEXT in body:
            return True
    return False


# Вживую 24.12: поле чата вмещает 1000 знаков, кнопка отправки появляется
# только после ввода текста.
LETTER_LIMIT = 1000
CHAT_WAIT_SECONDS = 15
_FILL_LETTER_JS = """
const inputs = [...document.querySelectorAll('[data-marker="reply/input"]')]
  .filter(e => e.getClientRects().length);
if (inputs.length !== 1) return false;
Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
  .set.call(inputs[0], arguments[0]);
inputs[0].dispatchEvent(new Event('input', {bubbles: true}));
return true;
"""
_SEND_LETTER_JS = """
const input = document.querySelector('[data-marker="reply/input"]');
const send = document.querySelector('[data-marker="reply/send"]');
if (!send || !input || input.value !== arguments[0]) return false;
send.click();
return true;
"""
_LETTER_SENT_JS = """
const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
const input = document.querySelector('[data-marker="reply/input"]');
const chat = document.querySelector('[data-marker="messagesHistory/list"]');
return !!input && !input.value && !!chat &&
  norm(chat.innerText).includes(norm(arguments[0]).slice(0, 80));
"""


def _until(driver, script: str, text: str) -> bool:
    deadline = time.monotonic() + CHAT_WAIT_SECONDS
    while not driver.execute_script(script, text):
        if time.monotonic() > deadline:
            return False
        time.sleep(1)
    return True


def fit_letter(letter: str) -> str:
    """Письмо длиннее поля чата обрывается на целом предложении."""
    letter = letter.strip()
    if len(letter) <= LETTER_LIMIT:
        return letter
    cut = letter[:LETTER_LIMIT]
    end = max(cut.rfind(mark) for mark in ".!?")
    return cut[: end + 1] if end > 0 else cut


def send_letter(driver, letter: str) -> bool:
    """Письмо в чат, который Avito открывает после отклика: сам отклик —
    только клик, без письма. Кнопку отправки жмём не больше одного раза.
    False — письмо не ушло или Avito этого не подтвердила."""
    text = fit_letter(letter)
    return bool(
        text
        and _until(driver, _FILL_LETTER_JS, text)
        and _until(driver, _SEND_LETTER_JS, text)
        and _until(driver, _LETTER_SENT_JS, text)
    )
