import time
from pathlib import Path

from selenium.webdriver.common.by import By

from backend.browser.chrome import get_with_retry
from backend.browser.login import browser_login_required
from backend.core.logging import logger
from backend.platforms.avito.browser import (
    dismiss_vpn_notice,
    init_avito_browser,
)

AVITO_BASE = "https://www.avito.ru"


class AvitoSession:
    """Persistent Avito profile used by the background browser."""

    def __init__(self, profile_dir: Path):
        self.profile_dir = profile_dir
        self.driver = init_avito_browser(profile_dir)

    def _is_logged_in(self) -> bool:
        return not self.driver.find_elements(
            By.XPATH, '//a[contains(@href, "#login")]'
        )

    def warm_up(self) -> None:
        """Заход на главную перед первым запросом к поиску — реальный
        прогон 2026-09-29 показал блокировку ("Доступ ограничен") при
        первом же запросе прямо на /all/vakansii?q=... с чистого
        профиля без предварительного визита на главную (в отличие от
        HH, где ensure_logged_in всегда заходит на главную
        первой). Не ждёт входа — только даёт антибот-системе увидеть
        обычную навигацию, а не прыжок сразу на глубокий URL.

        Плашка "Продолжить" (VPN/другая страна) не добивается
        события "load" целиком — подтверждено вживую 2026-09-29,
        driver.get() зависал на read-timeout вместо TimeoutException
        (см. set_page_load_timeout в init_avito_browser). Ошибку
        здесь не пробрасываем — если страница всё же не открылась,
        просто пробуем кликнуть плашку по тому, что успело
        отрендериться, а поиск сам поймает настоящую блокировку через
        raise_if_blocked."""
        try:
            get_with_retry(self.driver, AVITO_BASE)
        except Exception as e:
            logger.warning(f"avito.ru warm-up navigation failed: {e}")
        time.sleep(3)
        dismiss_vpn_notice(self.driver)

    def ensure_logged_in(self, parameters: dict) -> None:
        self.warm_up()
        if self._is_logged_in():
            return
        raise browser_login_required("avito", self.profile_dir)

    def fresh(self):
        """Новый Chrome с тем же профилем. Вживую 24.12: на 3–4-й странице
        Avito в одном браузере загрузка замирает на минуты (причина не
        найдена), а первые страницы свежего открываются всегда."""
        self.driver.quit()
        time.sleep(2)  # старый Chrome освобождает папку профиля
        self.driver = init_avito_browser(self.profile_dir)
        return self.driver

    def quit(self) -> None:
        self.driver.quit()
