"""Apply Avito filters by their visible labels and verify the selected controls."""

SCHEDULE_LABELS = {
    "fixed": "Фиксированный",
    "flexible": "Гибкий",
    "shift": "Сменный",
    "rotation": "Вахта",
}
TAG_LABELS = {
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
const [placeholder, value, action] = arguments;
const norm = s => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
const matches = [...document.querySelectorAll('input')]
  .filter(e => e.getClientRects().length && norm(e.placeholder) === norm(placeholder))
  .filter(e => {
    let parent = e.parentElement;
    for (let i = 0; parent && i < 5; i++, parent = parent.parentElement) {
      if (norm(parent.innerText).includes('зарплат')) return true;
    }
    return false;
  });
if (matches.length !== 1) return false;
const input = matches[0];
if (action === 'set') {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles: true}));
  input.dispatchEvent(new Event('change', {bubbles: true}));
}
return input.value.replace(/\\D/g, '') === value;
"""


def apply_native_filters(driver, settings: dict) -> None:
    """Fail closed if a requested control or the resulting search URL is missing."""
    from selenium.webdriver.common.by import By
    from selenium.webdriver.support.ui import WebDriverWait

    controls = []
    if settings.get("schedule"):
        controls.append(SCHEDULE_LABELS[settings["schedule"]])
    controls.extend(TAG_LABELS[tag] for tag in settings.get("tags", []))
    salaries = [
        (label, str(settings[key]))
        for key, label in (("salary_min", "От"), ("salary_max", "До"))
        if settings.get(key)
    ]
    if not controls and not salaries:
        return
    previous_url = driver.current_url
    for label in controls:
        if not driver.execute_script(_CONTROL_SCRIPT, label, "set"):
            raise AvitoFilterError(f"Не удалось выбрать фильтр Avito «{label}»")
    for label, value in salaries:
        if not driver.execute_script(_SALARY_SCRIPT, label, value, "set"):
            raise AvitoFilterError(f"Не удалось установить зарплату Avito «{label}»")
    buttons = driver.find_elements(By.CSS_SELECTOR, '[data-marker="search-form/submit-button"]')
    if not buttons:
        raise AvitoFilterError("Не найдена кнопка поиска Avito")
    driver.execute_script("arguments[0].click();", buttons[0])
    try:
        WebDriverWait(driver, 15).until(lambda browser: browser.current_url != previous_url)
    except Exception as exc:
        raise AvitoFilterError("Avito не подтвердила изменение поиска") from exc
    if any(not driver.execute_script(_CONTROL_SCRIPT, label, "read") for label in controls):
        raise AvitoFilterError("Avito не подтвердила выбранные фильтры")
    if any(not driver.execute_script(_SALARY_SCRIPT, label, value, "read") for label, value in salaries):
        raise AvitoFilterError("Avito не подтвердила зарплату")
