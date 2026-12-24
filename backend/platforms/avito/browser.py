import re
import subprocess
import time
from pathlib import Path
from typing import Any, Optional

from backend.browser.chrome import (
    center_window,
    clear_profile_cache,
    launch_chrome_with_retry,
    stealth_driver_path,
)

BUSY_PAGE_SECONDS = 40


def _installed_chrome_major_version() -> Optional[int]:
    import undetected_chromedriver as uc

    try:
        output = subprocess.check_output(
            [uc.find_chrome_executable(), "--version"],
            timeout=10,
        ).decode()
        match = re.search(r"(\d+)\.", output)
        return int(match.group(1)) if match else None
    except Exception:
        return None


def init_avito_browser(profile_dir: Path, *, headless: bool = True) -> Any:
    """undetected-chromedriver вместо обычного Selenium — подтверждено
    вживую (2026-09-29): страница вакансии avito.ru отдала "Доступ
    ограничен: проверка безопасности" на запрос без реального
    браузерного отпечатка, тогда как страница поиска (/all/vakansii)
    отдаётся анонимно без проблем. Как у LinkedIn, обычный Selenium здесь
    не подтверждён."""
    profile_dir.mkdir(parents=True, exist_ok=True)
    clear_profile_cache(profile_dir)
    version_main = _installed_chrome_major_version()

    def _build() -> Any:
        import undetected_chromedriver as uc

        options = uc.ChromeOptions()
        options.add_argument(f"--user-data-dir={profile_dir}")
        if headless:
            options.add_argument("--window-size=1440,1000")
        else:
            center_window(options)
        options.add_argument("--disable-dev-shm-usage")
        options.add_argument("--disable-gpu")
        options.add_argument("--no-sandbox")
        # Не ограничивать фоновые таймеры Chrome.
        options.add_argument("--disable-background-timer-throttling")
        options.add_argument("--disable-backgrounding-occluded-windows")
        options.add_experimental_option(
            "prefs",
            {
                "credentials_enable_service": False,
                "profile.password_manager_enabled": False,
            },
        )
        # Не ждать рекламу: плашка «Продолжить» держит загрузку открытой,
        # driver.get() висел до тайм-аута (вживую 2026-09-29).
        options.page_load_strategy = "eager"
        driver = uc.Chrome(
            options=options,
            version_main=version_main,
            headless=headless,
            driver_executable_path=stealth_driver_path(version_main),
        )
        # Застывшая страница (см. AvitoSession.fresh) не должна держать прогон
        # вечно: у Selenium по умолчанию предела ожидания нет.
        driver.set_page_load_timeout(BUSY_PAGE_SECONDS)
        driver.set_script_timeout(BUSY_PAGE_SECONDS)
        pool = driver.command_executor._conn
        pool.connection_pool_kw.update(timeout=BUSY_PAGE_SECONDS + 20)
        pool.clear()
        return driver

    return launch_chrome_with_retry(_build, profile_dir, force_cleanup=False)


_DISMISS_VPN_JS = """
const b = [...document.querySelectorAll('button, a')].find(e =>
  e.getClientRects().length && e.textContent.trim().toLowerCase() === 'продолжить');
if (b) b.click();
return !!b;
"""


def dismiss_vpn_notice(driver) -> None:
    """avito.ru показывает промежуточную страницу с кнопкой
    "Продолжить" при заходе через VPN/из другой страны (подтверждено
    пользователем вживую 2026-09-29) — это не капча/бан, страница
    пропускает после одного клика. Вызывается перед raise_if_blocked,
    чтобы не принять эту страницу за настоящую блокировку.

    Одним скриптом: опрос ~600 кнопок по одной занимал 5–7 с."""
    if driver.execute_script(_DISMISS_VPN_JS):
        time.sleep(2)
