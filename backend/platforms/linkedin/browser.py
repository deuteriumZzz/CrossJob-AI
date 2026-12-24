import re
import subprocess
from pathlib import Path
from typing import Any, Optional

from backend.browser.chrome import (
    center_window,
    clear_profile_cache,
    launch_chrome_with_retry,
    stealth_driver_path,
)


def _installed_chrome_major_version() -> Optional[int]:
    """undetected-chromedriver's own auto-detection иногда подсовывает
    chromedriver под версию новее реально установленного Chrome
    (подтверждено живым запуском: driver под 152, браузер 151.x) —
    достаём версию сами через `--version` и передаём явно как
    version_main, вместо того чтобы полагаться на автоопределение UC."""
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


def init_linkedin_browser(profile_dir: Path, *, headless: bool = True) -> Any:
    """undetected-chromedriver вместо обычного Selenium из
    browser.chrome.init_browser() — LinkedIn активно палит автоматизацию по
    отпечатку браузера, в отличие от остальных площадок проекта.
    Постоянная папка профиля сохраняет сессию входа между запусками.

    ponytail: пробовали закрепить версию отдельным скачанным билдом
    Chrome for Testing вместо обычного установленного Chrome, чтобы
    убрать дрейф версии (система обновляет обычный Chrome сама, он
    убегает вперёд запатченного chromedriver — github.com/
    ultrafunkamsterdam/undetected-chromedriver discussions #1968).
    Откатили 2026-09-01: этот билд без подписи Apple, macOS на каждый
    запуск спрашивает пароль/разрешение — для демона без присмотра это
    хуже редкого дрейфа версии. Обычный Chrome подписан и нотаризован
    Apple, так что диалогов не просит."""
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
        # ponytail: без этих флагов Chrome падает сразу на старте
        # (EXC_BREAKPOINT/SIGTRAP в CrBrowserMain) в связке macOS +
        # постоянный профиль + undetected-chromedriver — известный баг
        # библиотеки (discussions #1968/#2253). browser/chrome.py:
        # chrome_browser_options() уже ставит их для остальных
        # источников — здесь их не было.
        options.add_argument("--disable-dev-shm-usage")
        options.add_argument("--disable-gpu")
        options.add_argument("--no-sandbox")
        # ponytail: тот же --disable-component-update, что сегодня
        # добавили в browser.chrome.chrome_browser_options() для
        # остальных источников — этот билдер флагов отдельный (UC
        # вместо обычного Selenium), под общий helper не попадает.
        # .linkedin_profile раздувался тем же component_crx_cache/
        # Default/Extensions (233MB, 39MB одного component_crx_cache
        # на момент находки) — clear_profile_cache() выше это чистит,
        # но без флага копится заново на каждый прогон.
        options.add_argument("--disable-component-update")
        # ponytail: this profile's own First Run flow was the one thing
        # missing that every other source's chrome_browser_options() already
        # sets — and First Run is what (re)derives the profile's "name" pref
        # from the OS account. Without --no-first-run it re-ran on every
        # launch here, and something in that derivation mis-encodes an
        # already-mangled name each time, roughly doubling it — observed
        # blowing Preferences up to 2.3GB in days. browser/chrome.py:
        # clear_profile_cache() now also resets Preferences outright if it
        # ever balloons again, as a backstop regardless of root cause.
        options.add_argument("--no-first-run")
        options.add_argument("--no-default-browser-check")
        # Фоновый Chrome без этих флагов может
        # душит фоновую вкладку, и через несколько минут хода страница
        # выдачи виснет «Timed out receiving message from renderer»
        # (каждый ход 6.11). У остальных площадок они есть в
        # chrome_browser_options().
        options.add_argument("--disable-background-timer-throttling")
        options.add_argument("--disable-backgrounding-occluded-windows")
        options.add_argument("--disable-renderer-backgrounding")
        # ponytail: подтверждено живьём 2026-09-19 — без закрепления языка
        # LinkedIn то отдаёт русский UI ("Простая подача заявки"), то
        # английский; все XPath кнопок в easy_apply.py матчатся по
        # английскому тексту (Easy Apply/Next/Review/Submit application),
        # поэтому на русском UI кнопок "нет" и вакансия уходит в скип
        # (no_button/stuck/exceeded_steps — по-разному от запуска к запуску).
        options.add_argument("--lang=en-US")
        options.add_experimental_option(
            "prefs",
            {
                "intl.accept_languages": "en-US,en",
                "credentials_enable_service": False,
                "profile.password_manager_enabled": False,
            },
        )
        # ponytail: 2026-11-04 каждый ход LinkedIn висел 17+10 мин и падал с
        # "Timed out receiving message from renderer: 300" — у uc.Chrome
        # таймаут загрузки по умолчанию 300 с, а LinkedIn никогда не
        # доходит до события load (бесконечные трекеры). Список карточек
        # и так дожидается sleep+скролл в search.py, поэтому достаточно
        # DOMContentLoaded (eager) и короткого таймаута; повтор при
        # таймауте уже делает browser.chrome._with_resilient_get.
        options.page_load_strategy = "eager"
        driver = uc.Chrome(
            options=options,
            version_main=version_main,
            headless=headless,
            driver_executable_path=stealth_driver_path(version_main),
        )
        driver.set_page_load_timeout(60)
        return driver

    return launch_chrome_with_retry(_build, profile_dir, force_cleanup=False)
