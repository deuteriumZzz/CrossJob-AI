import re
import time
from pathlib import Path
from typing import Optional

import httpx
from selenium import webdriver
from selenium.webdriver.common.by import By

from backend.browser.chrome import init_browser, is_driver_dead
from backend.core.logging import logger
from backend.jobs.html_text import html_letter_to_plain_text
from backend.jobs.job import Job
from backend.platforms.common.block_detection import (
    raise_if_blocked,
    raise_if_page_blocked,
    visible_text,
)
from backend.platforms.common.http_session import SubmissionUncertain
from backend.platforms.common.request_pacing import (
    note_rate_limit,
    perform_reserved_request,
    wait_before_request,
)
from backend.platforms.getmatch.http_apply import apply_with_profile

# ponytail: GetMatch поменял "Откликнуться" с одиночной модалки
# (сопроводительное письмо + "Отправить отклик") на мастер анкеты в
# несколько шагов ("Шаг 1 из 5" — форматы работы, "Шаг 2 из 5" —
# специальности, ...) — подтверждено вживую 2026-09-02. Заполнять эти
# шаги вслепую рискованно (реальные профильные данные пользователя),
# поэтому просто детектим новый мастер и не притворяемся, что отклик
# отправлен.
_WIZARD_STEP_RE = re.compile(r"Шаг \d+ из \d+")

GM_BASE = "https://getmatch.ru"
SALARY_THRESHOLDS = frozenset({"150000", "200000", "250000", "350000"})


def _close_modal(driver) -> None:
    close_buttons = driver.find_elements(
        By.XPATH, '//button[@aria-label="Закрыть"]'
    )
    if close_buttons:
        close_buttons[0].click()


def _wait_until(predicate, timeout=10.0, interval=0.5) -> bool:
    """Общий bounded-poll — тот же приём, что у _wait_for_vacancies_page
    и HeadHunterBrowserClient._wait_for_any, но без завязки на конкретный
    селектор: predicate сам решает, что считать готовностью."""
    deadline = time.monotonic() + timeout
    while True:
        if predicate():
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(interval)


class GetMatchClient:
    """GetMatch — это SPA на Next.js с клиентским рендерингом: в
    исходном HTML вообще нет данных о вакансиях (подтверждено прямым
    запросом: 0 ссылок на вакансии до выполнения JS), поэтому здесь
    используется настоящий браузер Selenium вместо httpx, в отличие
    от остальных скрейперов. profile_dir (если передан) даёт Chrome
    постоянный профиль вместо чистого запуска каждый раз — см.
    backend/browser/chrome.py.

    ponytail: используйте как контекстный менеджер (`with
    GetMatchClient(profile_dir) as client:`), чтобы один Chrome-процесс
    переиспользовался на весь прогон (поиск + отклики) вместо
    открытия/закрытия браузера на каждый вызов — см. тот же приём и
    обоснование в HeadHunterBrowserClient. Без `with` — старое
    поведение (свой driver на вызов), для обратной совместимости."""

    allow_browser_fallback = False  # разрешает work_preferences.yaml

    def __init__(self, profile_dir: Optional[Path] = None):
        self.profile_dir = profile_dir
        self._driver: Optional[webdriver.Chrome] = None
        self._context_active = False

    def __enter__(self) -> "GetMatchClient":
        self._context_active = True
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        try:
            if self._driver is not None:
                self._driver.quit()
        finally:
            self._driver = None
            self._context_active = False

    def _acquire_driver(self):
        if self._driver is not None and is_driver_dead(self._driver):
            self._driver = None
        if self._driver is not None:
            return self._driver, False
        driver = init_browser(self.profile_dir)
        if self._context_active:
            self._driver = driver
            return driver, False
        return driver, True

    def search_vacancies_api(
        self,
        page: int = 1,
        specializations: Optional[list] = None,
        remote_only: bool = False,
        experience_levels: Optional[list] = None,
        locations: Optional[list] = None,
        period: str = "",
        salary: str = "",
    ) -> list[Job]:
        """Fetch public search results using the same parameters as the site."""
        limit = 20
        params = [
            ("p", str(page)),
            ("offset", str((page - 1) * limit)),
            ("limit", str(limit)),
        ]
        if period:
            params.append(("pa", period))
        if salary in SALARY_THRESHOLDS:
            params.append(("sa", salary))
        places = list(locations or [])
        if remote_only and "remote" not in places:
            places.append("remote")
        params.extend(("l", str(place)) for place in places)
        params.extend(("se", str(level)) for level in experience_levels or [])
        params.extend(("sp", str(slug)) for slug in specializations or [])
        wait_before_request("getmatch")
        response = perform_reserved_request(
            "getmatch",
            httpx.get,
            f"{GM_BASE}/api/offers",
            params=params,
            headers={"X-Client-Platform": "web"},
            timeout=30,
        )
        if response.status_code == 429:
            note_rate_limit("getmatch", response.headers.get("Retry-After"))
        raise_if_blocked(response)
        response.raise_for_status()
        try:
            payload = response.json()
        except ValueError as exc:
            raise ValueError(
                "GetMatch вернул ответ не в формате JSON"
            ) from exc
        if not isinstance(payload, dict) or not isinstance(
            payload.get("offers"), list
        ):
            raise ValueError("GetMatch вернул неожиданный формат выдачи")
        jobs = []
        for offer in payload["offers"]:
            if not isinstance(offer, dict):
                continue
            vacancy_id = str(offer.get("id") or "")
            path = offer.get("url") or ""
            if not vacancy_id.isdigit() or not isinstance(path, str):
                continue
            if not re.fullmatch(
                r"/vacancies/" + vacancy_id + r"(?:-[^/?#]*)?", path
            ):
                continue
            company = offer.get("company") or {}
            places = offer.get("location_items") or []
            labels = [
                str(place["label"])
                for place in places
                if isinstance(place, dict)
                and place.get("label")
                and not place.get("exclude")
            ]
            jobs.append(
                Job(
                    role=offer.get("position") or "",
                    company=(
                        company.get("name") or ""
                        if isinstance(company, dict)
                        else ""
                    ),
                    location=", ".join(dict.fromkeys(labels)),
                    link=f"{GM_BASE}{path}",
                    description=html_letter_to_plain_text(
                        offer.get("offer_description") or ""
                    ),
                    source="getmatch",
                    external_id=vacancy_id,
                    salary=offer.get("salary_description") or "",
                    apply_method="getmatch_manual",
                )
            )
        return jobs

    def load_description(self, job: Job) -> None:
        """Полный текст вакансии: в списке GetMatch отдаёт только выжимку.
        Не пришёл — остаётся выжимка."""
        wait_before_request("getmatch")
        try:
            response = perform_reserved_request(
                "getmatch",
                httpx.get,
                f"{GM_BASE}/api/offers/{job.external_id}",
                headers={"X-Client-Platform": "web"},
                timeout=30,
            )
            if response.status_code == 429:
                note_rate_limit(
                    "getmatch", response.headers.get("Retry-After")
                )
            raise_if_blocked(response)
            response.raise_for_status()
            offer = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning(f"GetMatch: нет описания {job.link}: {exc}")
            return
        if not isinstance(offer, dict):
            return
        skills = ", ".join(
            str(s["name"])
            for s in offer.get("skills_objects") or []
            if isinstance(s, dict) and s.get("name")
        )
        years = offer.get("required_years_of_experience")
        full = html_letter_to_plain_text(offer.get("description") or "")
        if full:
            job.description = "\n".join(
                part
                for part in (
                    full,
                    f"Навыки: {skills}" if skills else "",
                    f"Требуемый опыт: {years}+ лет" if years else "",
                )
                if part
            )

    def apply(self, vacancy_url: str, cover_letter: str = "") -> bool:
        """Клик на "Откликнуться" открывает модалку. Раньше (до
        2026-09) это была форма из одного шага — зарплата/локация
        (уже подставлены из профиля) и поле "Сопроводительное
        письмо" — вписываем письмо и жмём "Отправить отклик". Теперь
        GetMatch иногда вместо этого открывает мастер анкеты в
        несколько шагов ("Шаг 1 из 5", ...) без textarea/кнопки
        отправки на первом шаге — заполнять его вслепую небезопасно
        (реальные профильные данные), поэтому в этом случае просто
        закрываем модалку и возвращаем False, а не притворяемся, что
        отклик ушёл (см. _WIZARD_STEP_RE). Требует, чтобы
        вход (auth.py) уже был пройден для этого
        profile_dir — иначе кнопки "Откликнуться" не будет (форма
        входа), и apply() вернёт False.

        ponytail: два fixed sleep с гонкой на холодном
        браузере заменены на bounded-poll (_wait_until). Второй
        (после клика) даже опаснее первого: если модалка не успевала
        отрендериться за 1.5с, textarea/"Отправить отклик" не
        находились, и код молча падал в `return True`, ничего на
        самом деле не заполнив и не отправив — то самое "не жмёт
        дальше 'Откликнуться'"."""
        result = apply_with_profile(
            self.profile_dir, vacancy_url, cover_letter
        )
        if result is not None:
            return result
        from backend.platforms.common.http_session import HttpSessionRequired

        if self.allow_browser_fallback is not True:
            raise HttpSessionRequired(
                "GetMatch: требуется HTTP-сессия или поддерживаемая форма"
            )
        driver, owns_it = self._acquire_driver()
        try:
            wait_before_request("getmatch")
            driver.get(vacancy_url)
            # ponytail: predicate сохраняет найденное в buttons вместо
            # того, чтобы просто вернуть bool — иначе пришлось бы
            # запрашивать те же кнопки у driver'а второй раз сразу
            # после опроса (лишний Selenium round-trip и рассинхрон с
            # моками в тестах).
            buttons: list = []

            def _respond_button_ready() -> bool:
                nonlocal buttons
                buttons = driver.find_elements(
                    By.XPATH, '//button[normalize-space()="Откликнуться"]'
                )
                return bool(buttons)

            _wait_until(_respond_button_ready)
            raise_if_page_blocked(driver)
            if not buttons:
                return False
            buttons[0].click()

            modal_text = ""

            # Готовность — видимое поле письма (или мастер анкеты), а не
            # кнопка «Закрыть»: она появляется раньше, чем форма догрузит
            # зарплату/город из профиля и отрисует поле письма. Живой
            # случай 02.10: отклик ушёл без письма. Видимое — потому что
            # первым textarea на странице бывает скрытое поле виджета.
            letter_boxes: list = []

            def _modal_ready() -> bool:
                nonlocal modal_text, letter_boxes
                modal_text = visible_text(driver)
                if _WIZARD_STEP_RE.search(modal_text):
                    return True
                letter_boxes = [
                    t
                    for t in driver.find_elements(By.TAG_NAME, "textarea")
                    if t.is_displayed()
                ]
                return bool(letter_boxes)

            _wait_until(_modal_ready)

            if _WIZARD_STEP_RE.search(modal_text):
                _close_modal(driver)
                return False

            # Без письма отклик не отправляем: письмо — весь смысл формы
            # (+30% к шансам, по словам самого GetMatch). Исключение, а не
            # False, — вызывающий код тогда пропускает вакансию без записи
            # в журнал, и следующий прогон попробует её снова.
            letter = (
                html_letter_to_plain_text(cover_letter) if cover_letter else ""
            )
            if not letter_boxes or not letter:
                _close_modal(driver)
                raise RuntimeError(
                    "GetMatch: поле сопроводительного письма не найдено "
                    "или письмо пустое — отклик не отправлен"
                )
            letter_boxes[0].click()
            letter_boxes[0].send_keys(letter)
            if not (letter_boxes[0].get_attribute("value") or "").strip():
                _close_modal(driver)
                raise RuntimeError(
                    "GetMatch: письмо не вставилось в поле — отклик не "
                    "отправлен"
                )

            submit_buttons = driver.find_elements(
                By.XPATH, '//button[normalize-space()="Отправить отклик"]'
            )
            if not submit_buttons:
                # Раньше без кнопки всё равно было «отправлено» — та же
                # ошибка, что на HH (6.11): клик ≠ отклик.
                _close_modal(driver)
                return False
            try:
                submit_buttons[0].click()
                confirmed = _wait_until(
                    lambda: any(
                        phrase in visible_text(driver).lower()
                        for phrase in (
                            "отклик отправлен",
                            "вы откликнулись",
                            "уже откликнулись",
                        )
                    )
                )
            except Exception as exc:
                raise SubmissionUncertain(
                    "GetMatch: проверьте статус отклика"
                ) from exc
            if not confirmed:
                raise SubmissionUncertain("GetMatch: отправка не подтверждена")
            return True
        finally:
            if owns_it:
                driver.quit()
