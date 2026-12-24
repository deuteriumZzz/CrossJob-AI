"""Apply Avito filters by their visible labels and verify the selected controls."""

import time

SCHEDULE_LABELS = {
    "fixed": "Фиксированный",
    "flexible": "Гибкий",
    "shift": "Сменный",
    "rotation": "Вахта",
}
FEATURE_LABELS = {
    "daily_pay": "Ежедневные выплаты",
    "until_17": "Работа до 17:00",
    "no_heavy_lifting": "Без тяжестей",
    "start_tomorrow": "Приступить завтра",
}


class AvitoFilterError(RuntimeError):
    """A requested filter could not be verified on the search page."""


_CONTROL_SCRIPT = """
/* avito-native-control */
const [label, action] = arguments;
const norm = s => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
const visible = e => !!e && !!e.getClientRects().length;
const controls = [...document.querySelectorAll('label, [role="checkbox"], [role="radio"]')]
  .filter(e => visible(e) && norm(e.innerText || e.textContent) === norm(label))
  .map(e => e.control || e.querySelector('input') || e);
const unique = [...new Set(controls)];
if (unique.length !== 1) return false;
const control = unique[0];
const selected = () => control.matches('input') ? control.checked :
  control.getAttribute('aria-checked') === 'true';
if (action === 'set' && !selected()) {
  const labelElement = control.labels && control.labels[0];
  (labelElement || control).click();
}
return selected();
"""

_SALARY_SCRIPT = """
/* avito-native-salary */
const [label, value, action] = arguments;
const side = label === 'От' ? 'from' : 'to';
const input = document.querySelector(`[data-marker="price-${side}/input"]`);
if (!input) return false;
if (action === 'set') {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles: true}));
  input.dispatchEvent(new Event('change', {bubbles: true}));
}
return input.value.replace(/\\D/g, '') === value;
"""


CONFIRM_SECONDS = 15


def _confirmed(driver, script: str, *args) -> bool:
    """Avito показывает выбранное с задержкой (вживую 24.12: зарплата через
    секунду после ввода), мгновенная сверка считала это отказом."""
    deadline = time.monotonic() + CONFIRM_SECONDS
    while not driver.execute_script(script, *args, "read"):
        if time.monotonic() > deadline:
            return False
        time.sleep(0.5)
    return True


def apply_native_filters(driver, settings: dict) -> bool:
    """Fail closed if a requested control or the resulting search URL is missing."""
    from selenium.webdriver.common.by import By
    from selenium.webdriver.support.ui import WebDriverWait

    controls = []
    if settings.get("schedule"):
        controls.append(SCHEDULE_LABELS[settings["schedule"]])
    if settings.get("feature"):
        controls.append(FEATURE_LABELS[settings["feature"]])
    salaries = [
        (label, str(settings[key]))
        for key, label in (("salary_min", "От"), ("salary_max", "До"))
        if settings.get(key)
    ]
    if not controls and not salaries:
        return False
    previous_url = driver.current_url
    for label in controls:
        driver.execute_script(_CONTROL_SCRIPT, label, "set")
        if not _confirmed(driver, _CONTROL_SCRIPT, label):
            raise AvitoFilterError(
                f"Не удалось выбрать фильтр Avito «{label}»"
            )
    for label, value in salaries:
        driver.execute_script(_SALARY_SCRIPT, label, value, "set")
        if not _confirmed(driver, _SALARY_SCRIPT, label, value):
            raise AvitoFilterError(
                f"Не удалось установить зарплату Avito «{label}»"
            )
    buttons = driver.find_elements(
        By.CSS_SELECTOR, '[data-marker="search-form/submit-button"]'
    )
    if not buttons:
        raise AvitoFilterError("Не найдена кнопка поиска Avito")
    driver.execute_script("arguments[0].click();", buttons[0])
    try:
        WebDriverWait(driver, 40).until(
            lambda browser: browser.current_url != previous_url
        )
    except Exception as exc:
        raise AvitoFilterError(
            "Avito не подтвердила изменение поиска"
        ) from exc
    if any(
        not _confirmed(driver, _CONTROL_SCRIPT, label) for label in controls
    ):
        raise AvitoFilterError("Avito не подтвердила выбранные фильтры")
    if any(
        not _confirmed(driver, _SALARY_SCRIPT, label, value)
        for label, value in salaries
    ):
        raise AvitoFilterError("Avito не подтвердила зарплату")
    return True
