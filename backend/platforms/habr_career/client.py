from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Optional

import httpx
from selenium import webdriver
from selenium.webdriver.common.by import By

from backend.browser.chrome import init_browser, is_driver_dead
from backend.core.logging import logger
from backend.jobs.html_text import html_letter_to_plain_text
from backend.platforms.common.block_detection import (
    raise_if_blocked,
    raise_if_page_blocked,
)
from backend.platforms.common.user_agents import random_user_agent

HC_BASE = "https://career.habr.com"
PAGE_LOAD_WAIT_SECONDS = 3
_APPLY_BUTTON_TEXT = "откликнуться"
_ALREADY_APPLIED_MARKERS = ("посмотреть отклик", "редактировать")
# id значения <select> "Квалификация" на /vacancies (`qid=`) —
# подтверждено вживую 2026-09-29: открыт фильтр-сайдбар на живой
# странице, для каждого варианта выбран option и прочитан итоговый
# location.href (qid=5 для Senior и т.д.). Пропуск id=2 в исходной
# разметке сайта — не опечатка, площадка сама его не использует.
QUALIFICATION_IDS = {
    "intern": 1,
    "junior": 3,
    "middle": 4,
    "senior": 5,
    "lead": 6,
}
# Значения <select> "Тип занятости" (`employment_type=`) — тот же
# живой прогон, что и QUALIFICATION_IDS.
EMPLOYMENT_TYPES = frozenset({"full_time", "part_time"})


class HabrCareerClient:
    """Официального API нет для этого проекта (доступ — по ручному
    одобрению Хабра, не для личных ботов) — /vacancies?q=... и
    /vacancies/{id} отдаются сервером, подтверждено прямым httpx-
    запросом без исполнения JS — поиск здесь всегда идёт через httpx,
    браузер нужен только для apply().

    ponytail: используйте как контекстный менеджер (`with
    HabrCareerClient(profile_dir) as client:`), чтобы один Chrome
    переиспользовался на все отклики за прогон (тот же паттерн, что
    у HeadHunterBrowserClient — тоже раньше открывал/закрывал браузер
    на каждый вызов, есть жалоба пользователя на это же поведение).
    Без `with` — свой одноразовый driver на вызов apply()."""

    letter_attached = False

    allow_browser_fallback = False  # разрешает work_preferences.yaml

    def __init__(
        self,
        profile_dir: Optional[Path] = None,
        user_agent: Optional[str] = None,
    ):
        self.profile_dir = profile_dir
        self._driver: Optional[webdriver.Chrome] = None
        self._client = httpx.Client(
            base_url=HC_BASE,
            headers={"User-Agent": user_agent or random_user_agent()},
            timeout=30,
        )

    def __enter__(self) -> "HabrCareerClient":
        self._in_context = True
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self._in_context = False
        if self._driver is not None:
            self._driver.quit()
            self._driver = None

    def _acquire_driver(self):
        # Chrome мог закрыться сам — тогда нужен новый.
        if self._driver is not None:
            if is_driver_dead(self._driver):
                self._driver = init_browser(self.profile_dir)
            return self._driver, False
        if self.profile_dir is None:
            raise RuntimeError(
                "HabrCareerClient.apply() needs profile_dir (constructor "
                "arg or __enter__)."
            )
        if getattr(self, "_in_context", False):
            self._driver = init_browser(self.profile_dir)
            return self._driver, False
        return init_browser(self.profile_dir), True

    def _get(self, path: str, **kwargs):
        from backend.platforms.common.request_pacing import (
            note_rate_limit,
            perform_reserved_request,
            wait_before_request,
        )

        wait_before_request("habr_career")
        response = perform_reserved_request(
            "habr_career", self._client.get, path, **kwargs
        )
        if response.status_code == 429:
            note_rate_limit("habr_career", response.headers.get("Retry-After"))
        if response.status_code == 403:
            from backend.platforms.common.block_detection import (
                PlatformBlockedError,
            )

            raise PlatformBlockedError("Habr Career returned HTTP 403")
        return response

    def search_html(
        self,
        position: str,
        page: int = 1,
        remote_only: bool = False,
        qualification: Optional[str] = None,
        employment_type: Optional[str] = None,
        only_with_salary: bool = False,
        specialization_ids: list[str] | None = None,
        skill_ids: list[str] | None = None,
        company_ids: list[str] | None = None,
        city_id: str | None = None,
        salary_min: int | None = None,
        salary_currency: str = "RUR",
    ) -> str:
        """Фильтры сайдбара /vacancies — подтверждено вживую
        2026-09-29 (см. QUALIFICATION_IDS/EMPLOYMENT_TYPES выше):
        чекбокс "Можно удалённо" -> `remote=true`, выпадающий список
        "Квалификация" (одиночный выбор, не чекбоксы) -> `qid=<id>`,
        выпадающий список "Тип занятости" -> `employment_type=
        full_time|part_time`. Неизвестный qualification/employment_type
        молча игнорируется — HabrCareerSource уже фильтрует по
        известным значениям до вызова этого метода."""
        # Без sort=date: сортировка по дате подмешивает свежие, но
        # нерелевантные вакансии (вживую 2026-10-08: по «Python …» шли
        # аналитики и .NET), а лимит открытий уходит на них. Релевантность
        # ставит нужные вакансии первыми.
        params: dict[str, Any] = {"q": position}
        for key, values in (
            ("s[]", specialization_ids),
            ("skills[]", skill_ids),
            ("company_ids[]", company_ids),
        ):
            if isinstance(values, list):
                ids = list(
                    dict.fromkeys(
                        str(value)
                        for value in values
                        if str(value).isascii()
                        and str(value).isdigit()
                        and int(value) > 0
                    )
                )
                if ids:
                    params[key] = ids
        if (
            isinstance(salary_min, int)
            and not isinstance(salary_min, bool)
            and salary_min > 0
        ):
            params["salary"] = str(salary_min)
            params["currency"] = (
                salary_currency
                if salary_currency in {"RUR", "EUR", "USD", "UAH", "KZT"}
                else "RUR"
            )
        if (
            city_id is not None
            and str(city_id).isascii()
            and str(city_id).isdigit()
            and int(city_id) > 0
        ):
            params["city_id"] = str(city_id)
        if page > 1:
            params["page"] = str(page)
        if remote_only:
            params["remote"] = "true"
        if qualification in QUALIFICATION_IDS:
            params["qid"] = str(QUALIFICATION_IDS[qualification])
        if employment_type in EMPLOYMENT_TYPES:
            params["employment_type"] = employment_type
        if only_with_salary:
            # Проверено вживую 2026-10-07: 4 страницы выдачи против 5.
            params["with_salary"] = "true"
        response = self._get("/vacancies", params=params)
        raise_if_blocked(response)
        response.raise_for_status()
        return response.text

    def get_vacancy_html(self, vacancy_id: str) -> str:
        response = self._get(f"/vacancies/{vacancy_id}")
        raise_if_blocked(response)
        response.raise_for_status()
        return response.text

    def apply(self, vacancy_url: str, cover_letter: str = "") -> bool:
        """Подтверждено на живом залогиненном аккаунте (2026-08-28):
        для вошедшего пользователя "Откликнуться" — мгновенная
        отправка ОДНИМ кликом, без модалки, без поля под письмо, без
        кнопки подтверждения. Сопроводительное письмо прикладывается
        отдельным шагом ПОСЛЕ отправки через _attach_cover_letter —
        подтверждено вживую 2026-09-18: "Посмотреть отклик" →
        "Редактировать" на карточке своего резюме открывает секцию
        "Сопроводительное письмо" с textarea[name=body] и кнопкой
        "Сохранить".
        Анонимная форма ("Откликнуться без регистрации") — под
        reCAPTCHA, которую бот не проходит принципиально, поэтому сюда
        не заходим вообще: если после клика не появились маркеры уже
        отправленного отклика ("Посмотреть отклик"/"Редактировать") —
        считаем, что сессия не аутентифицирована (сработала анонимная
        ветка с капчей или что-то ещё), и возвращаем False, ничего
        больше не нажимая."""
        self.letter_attached = False
        if self.profile_dir is not None:
            from backend.platforms.common.http_session import load_session
            from backend.platforms.habr_career.http_apply import apply_http

            session = load_session(
                self.profile_dir, ("career.habr.com", "habr.com")
            )
            if session is not None:
                with session:
                    applied, attached = apply_http(
                        session, vacancy_url, cover_letter
                    )
                self.letter_attached = attached
                return applied
        from backend.platforms.common.http_session import HttpSessionRequired

        if self.allow_browser_fallback is not True:
            raise HttpSessionRequired("Habr: требуется HTTP-сессия")
        driver, owns_it = self._acquire_driver()
        try:
            driver.get(vacancy_url)
            time.sleep(PAGE_LOAD_WAIT_SECONDS)
            raise_if_page_blocked(driver)

            apply_buttons = [
                el
                for el in driver.find_elements(By.CSS_SELECTOR, "button")
                if el.is_displayed()
                and (el.text or "").strip().lower() == _APPLY_BUTTON_TEXT
            ]
            if not apply_buttons:
                return False
            from backend.platforms.common.http_session import (
                SubmissionUncertain,
            )

            # После клика запрос мог уйти даже при сбое драйвера.
            try:
                driver.execute_script(
                    "arguments[0].click();", apply_buttons[0]
                )
                time.sleep(2)
                texts = [
                    (el.text or "").strip().lower()
                    for el in driver.find_elements(
                        By.CSS_SELECTOR, "button, a"
                    )
                    if el.is_displayed()
                ]
            except Exception as exc:
                raise SubmissionUncertain(
                    "Habr: результат клика неизвестен"
                ) from exc
            applied = any(
                marker in text
                for text in texts
                for marker in _ALREADY_APPLIED_MARKERS
            )
            if not applied:
                raise SubmissionUncertain(
                    "Habr: подтверждение отклика не найдено"
                )
            if applied and cover_letter:
                # Отклик уже ушёл: сбой при дописывании письма не должен
                # терять отметку «откликнулся» (иначе вакансию возьмут
                # повторно, а в журнале её нет).
                try:
                    failed_at = self._attach_cover_letter(driver, cover_letter)
                    self.letter_attached = not failed_at
                    if failed_at:
                        logger.warning(
                            f"Отклик на {vacancy_url} отправлен, письмо НЕ "
                            f"приложено: не нашли {failed_at}."
                        )
                    else:
                        logger.info(
                            f"Письмо приложено к отклику {vacancy_url}."
                        )
                except Exception as e:
                    logger.warning(
                        f"Отклик на {vacancy_url} отправлен, письмо не "
                        f"дописалось: {e}"
                    )
            return applied
        finally:
            if owns_it:
                driver.quit()

    def _attach_cover_letter(self, driver, cover_letter: str) -> str:
        """Best-effort: отклик уже отправлен (applied=True в apply()
        выше) независимо от того, получится ли дописать письмо здесь.
        Возвращает "" только если текст письма потом виден на странице,
        иначе — стадию, на которой сорвалось.

        Сразу после отклика Хабр показывает блок «Ваш отклик» с полем
        «Сопроводительное письмо» и кнопкой «Дополнить отклик» (1.11,
        скриншот пользователя). Раньше бот искал только «Посмотреть
        отклик» → «Редактировать», молча сдавался — и письма не уходили,
        хотя в журнал записывались. Тот путь оставлен запасным."""
        letter = html_letter_to_plain_text(cover_letter)
        if not self._fill_and_submit(driver, letter, "дополнить отклик"):
            view_buttons = self._visible(
                driver, "button, a", "посмотреть отклик"
            )
            if not view_buttons:
                return (
                    "поле письма с «Дополнить отклик» или «Посмотреть отклик»"
                )
            driver.execute_script("arguments[0].click();", view_buttons[0])
            time.sleep(1.5)
            if not self._fill_and_submit(driver, letter, "дополнить отклик"):
                edit_buttons = self._visible(
                    driver, ".create-vacancy-response__button", "редактировать"
                )
                if not edit_buttons:
                    return "кнопку «Редактировать»"
                driver.execute_script("arguments[0].click();", edit_buttons[0])
                time.sleep(1)
                if not self._fill_and_submit(driver, letter, "сохранить"):
                    return "поле письма с кнопкой «Сохранить»"
        time.sleep(1.5)
        sample = " ".join(letter.split()[:8]).lower()
        body = " ".join(
            (driver.execute_script("return document.body.innerText") or "")
            .lower()
            .split()
        )
        if sample and sample not in body:
            return "текст письма на странице после отправки"
        return ""

    @staticmethod
    def _visible(driver, selector: str, text: str) -> list:
        return [
            el
            for el in driver.find_elements(By.CSS_SELECTOR, selector)
            if el.is_displayed() and text in (el.text or "").strip().lower()
        ]

    def _fill_and_submit(self, driver, letter: str, button_text: str) -> bool:
        """Видимое поле письма + кнопка с текстом button_text рядом.
        Разметку поля в блоке «Ваш отклик» вживую не видели (он есть
        только сразу после отклика) — берём любой видимый textarea."""
        textareas = [
            t
            for t in driver.find_elements(By.CSS_SELECTOR, "textarea")
            if t.is_displayed()
        ]
        buttons = self._visible(driver, "button", button_text)
        if not textareas or not buttons:
            return False
        textareas[0].send_keys(letter)
        driver.execute_script("arguments[0].click();", buttons[0])
        return True
