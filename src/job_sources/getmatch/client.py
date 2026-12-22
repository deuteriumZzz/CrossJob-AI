import re
import time
from pathlib import Path
from typing import Optional

import httpx
from selenium import webdriver
from selenium.webdriver.common.by import By

from src.job import Job
from src.job_sources.block_detection import raise_if_blocked, raise_if_page_blocked, visible_text
from src.job_sources.html_text import html_letter_to_plain_text
from src.job_sources.getmatch.http_apply import apply_with_profile
from src.job_sources.http_session import SubmissionUncertain
from src.job_sources.request_pacing import note_rate_limit, perform_reserved_request, wait_before_request
from src.utils.chrome_utils import init_browser, is_driver_dead

# ponytail: GetMatch поменял "Откликнуться" с одиночной модалки
# (сопроводительное письмо + "Отправить отклик") на мастер анкеты в
# несколько шагов ("Шаг 1 из 5" — форматы работы, "Шаг 2 из 5" —
# специальности, ...) — подтверждено вживую 2026-09-02. Заполнять эти
# шаги вслепую рискованно (реальные профильные данные пользователя),
# поэтому просто детектим новый мастер и не притворяемся, что отклик
# отправлен.
_WIZARD_STEP_RE = re.compile(r"Шаг \d+ из \d+")

GM_BASE = "https://getmatch.ru"
# Значения чекбоксов "Уровень вакансии" на /vacancies, подтверждённые
# вживую 2026-09-29 (см. search_vacancies_html) — используется и
# GetMatchSource, чтобы отбрасывать мусор из experience_level в
# work_preferences.yaml, не долетая до сайта.
EXPERIENCE_LEVELS = frozenset({"junior", "middle", "senior", "lead"})
SALARY_THRESHOLDS = frozenset({"150000", "200000", "250000", "350000"})
# ponytail: раньше здесь был фиксированный sleep вместо явного ожидания
# элемента — не успевал за первой загрузкой
# /vacancies на свежезапущенном Chrome (холодный старт — JS-бандл ещё не
# скомпилирован/не закэширован) — вживую поймано дважды: search()
# получал 0 карточек на странице 1 и молча считал список пустым
# (see MAX_PAGES stop-on-empty в source.py), хотя вакансии были и
# та же страница рендерилась нормально на уже прогретом браузере.
# Bounded-poll вместо sleep — тот же приём, что у HeadHunterBrowserClient.
# _wait_for_any (см. его докстринг: та же гонка чинилась там для клика
# "Откликнуться").
VACANCIES_PAGE_TIMEOUT_SECONDS = 20.0
VACANCIES_PAGE_POLL_INTERVAL_SECONDS = 0.5


def _wait_for_vacancies_page(driver) -> None:
    deadline = time.monotonic() + VACANCIES_PAGE_TIMEOUT_SECONDS
    while True:
        if driver.find_elements(By.CSS_SELECTOR, "div.b-vacancy-card"):
            return
        # "Найдено N вакансий" остаётся в DOM даже на пустой странице
        # за концом списка (see MAX_PAGES) — по нему тоже можно
        # понять, что рендер уже закончился, а не просто карточек нет.
        if "Найден" in visible_text(driver):
            return
        if time.monotonic() >= deadline:
            return
        time.sleep(VACANCIES_PAGE_POLL_INTERVAL_SECONDS)


def _close_modal(driver) -> None:
    close_buttons = driver.find_elements(By.XPATH, '//button[@aria-label="Закрыть"]')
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
    src/utils/chrome_utils.py.

    ponytail: используйте как контекстный менеджер (`with
    GetMatchClient(profile_dir) as client:`), чтобы один Chrome-процесс
    переиспользовался на весь прогон (поиск + отклики) вместо
    открытия/закрытия браузера на каждый вызов — см. тот же приём и
    обоснование в HeadHunterBrowserClient. Без `with` — старое
    поведение (свой driver на вызов), для обратной совместимости."""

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
        response = perform_reserved_request("getmatch", httpx.get,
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
            raise ValueError("GetMatch вернул ответ не в формате JSON") from exc
        if not isinstance(payload, dict) or not isinstance(payload.get("offers"), list):
            raise ValueError("GetMatch вернул неожиданный формат выдачи")
        jobs = []
        for offer in payload["offers"]:
            if not isinstance(offer, dict):
                continue
            vacancy_id = str(offer.get("id") or "")
            path = offer.get("url") or ""
            if not vacancy_id.isdigit() or not isinstance(path, str):
                continue
            if not re.fullmatch(r"/vacancies/" + vacancy_id + r"(?:-[^/?#]*)?", path):
                continue
            company = offer.get("company") or {}
            places = offer.get("location_items") or []
            labels = [
                str(place["label"])
                for place in places
                if isinstance(place, dict) and place.get("label") and not place.get("exclude")
            ]
            jobs.append(
                Job(
                    role=offer.get("position") or "",
                    company=company.get("name") or "" if isinstance(company, dict) else "",
                    location=", ".join(dict.fromkeys(labels)),
                    link=f"{GM_BASE}{path}",
                    description=html_letter_to_plain_text(offer.get("description_html") or ""),
                    source="getmatch",
                    external_id=vacancy_id,
                    salary=offer.get("salary_description") or "",
                    apply_method="getmatch_manual",
                )
            )
        return jobs

    def search_vacancies_html(
        self,
        page: int = 1,
        specializations: Optional[list] = None,
        remote_only: bool = False,
        experience_levels: Optional[list] = None,
        locations: Optional[list] = None,
        period: str = "",
    ) -> str:
        """Без текстового запроса — GetMatch убрал его со страницы
        /vacancies (подтверждено вживую 2026-09-02: `?q=...` в URL
        молча отбрасывается, отдаёт тот же общий список независимо от
        значения). Вместо этого — `sp=` (специализация, чекбоксы
        "Сфера" на живой странице, например `sp=python`) — этих
        параметров можно передать несколько, площадка складывает их
        через "или" (подтверждено вживую: `sp=python&sp=dev_ops`
        отдаёт объединение, не пересечение). Без specializations —
        общий список, фильтрация по GetMatchSource.positions на
        нашей стороне (см. GetMatchSource.search()). Пагинация — тем
        же `page`, что и раньше (подтверждено вживую: `p=10` за
        концом списка отдаёт 0 карточек, не ошибку — чистый
        стоп-сигнал, как у GeekjobClient).

        remote_only/experience_levels — те же чекбоксы "Регион и
        формат работы" / "Уровень вакансии", что раньше были
        зашиты в URL под одного пользователя; подтверждено вживую
        2026-09-29 кликом по чекбоксам и чтением итогового URL:
        `l=remote` (формат работы "Удалённо"), `se=junior|middle|
        senior|lead` (можно передать несколько — площадка отдаёт
        объединение, тот же принцип, что у `sp=`; "C-level" в
        чекбоксах есть, но его se= не проверялся вживую — намеренно
        не поддержан, чтобы не угадывать). Без remote_only/
        experience_levels — прежнее умолчание убрано: показывает
        весь список без этих двух фильтров."""
        driver, owns_it = self._acquire_driver()
        try:
            url = f"{GM_BASE}/vacancies?p={page}"
            places = list(locations or [])
            if remote_only and "remote" not in places:
                places.append("remote")
            for place in places:
                url += f"&l={place}"
            if period:
                url += f"&pa={period}"
            for level in experience_levels or []:
                url += f"&se={level}"
            for slug in specializations or []:
                url += f"&sp={slug}"
            driver.get(url)
            _wait_for_vacancies_page(driver)
            raise_if_page_blocked(driver)
            return driver.page_source
        finally:
            if owns_it:
                driver.quit()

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
        GetMatchSession.ensure_logged_in() уже был пройден для этого
        profile_dir — иначе кнопки "Откликнуться" не будет (форма
        входа), и apply() вернёт False.

        ponytail: те же два fixed sleep, что были у
        search_vacancies_html (и с той же гонкой на холодном
        браузере), — заменены на bounded-poll (_wait_until). Второй
        (после клика) даже опаснее первого: если модалка не успевала
        отрендериться за 1.5с, textarea/"Отправить отклик" не
        находились, и код молча падал в `return True`, ничего на
        самом деле не заполнив и не отправив — то самое "не жмёт
        дальше 'Откликнуться'"."""
        result = apply_with_profile(self.profile_dir, vacancy_url, cover_letter)
        if result is not None:
            return result
        from src.job_sources.http_session import HttpSessionRequired
        if getattr(self, "allow_browser_fallback", False) is not True:
            raise HttpSessionRequired("GetMatch: требуется HTTP-сессия или поддерживаемая форма")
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
            letter = html_letter_to_plain_text(cover_letter) if cover_letter else ""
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
                    "GetMatch: письмо не вставилось в поле — отклик не " "отправлен"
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
                        for phrase in ("отклик отправлен", "вы откликнулись", "уже откликнулись")
                    )
                )
            except Exception as exc:
                raise SubmissionUncertain("GetMatch: проверьте статус отклика") from exc
            if not confirmed:
                raise SubmissionUncertain("GetMatch: отправка не подтверждена")
            return True
        finally:
            if owns_it:
                driver.quit()
