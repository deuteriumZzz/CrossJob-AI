import ctypes
import ctypes.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib
import zipfile
from pathlib import Path
from typing import Any, Callable, Optional

import httpx
from selenium import webdriver
from selenium.common.exceptions import TimeoutException
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service as ChromeService
from webdriver_manager.chrome import ChromeDriverManager

from backend.core.logging import logger


def installed_chrome_major_version() -> Optional[int]:
    """undetected-chromedriver иногда берёт драйвер под версию новее
    установленного Chrome (вживую: драйвер под 152, браузер 151.x),
    поэтому узнаём версию сами и передаём её как version_main."""
    import undetected_chromedriver as uc

    try:
        chrome = uc.find_chrome_executable()
        if sys.platform == "win32":
            # `chrome.exe --version` не печатает версию, а открывает окно;
            # версия есть в имени папки рядом: Application/151.0.7922.34
            versions = [
                int(folder.name.split(".")[0])
                for folder in Path(chrome).parent.glob("*.*.*.*")
                if folder.is_dir()
            ]
            return max(versions, default=None)
        output = subprocess.check_output([chrome, "--version"], timeout=10)
        match = re.search(r"(\d+)\.", output.decode())
        return int(match.group(1)) if match else None
    except Exception:
        return None


def clear_stale_chrome_lock(profile_dir: Path, force: bool = False) -> None:
    """Chrome пишет SingletonLock/-Cookie/-Socket в папку профиля на
    время своей работы; если процесс убили/он упал (сеть моргнула,
    OOM, форс-килл), эти файлы остаются висеть и указывают на мёртвый
    PID. Следующий запуск с тем же --user-data-dir тогда молча не
    может достучаться до Chrome ("session not created: chrome not
    reachable") вместо того, чтобы просто стартовать — живой Chrome
    создаёт эти файлы заново сам, удалять их для него не проблема.

    force=True убивает PID из лока, даже если он жив, вместо того
    чтобы оставить лок нетронутым. Использовать только когда мы точно
    знаем, что это не второй легитимный Chrome, а осиротевший процесс
    от нашей же предыдущей неудачной попытки (см. init_browser): она
    могла успеть запустить Chrome и создать лок до того, как упасть на
    более позднем шаге, а 5-секундная пауза перед ретраем не всегда
    достаточна, чтобы такой осиротевший процесс сам успел умереть."""
    lock = profile_dir / "SingletonLock"
    if not lock.is_symlink():
        return
    try:
        target = os.readlink(lock)
        pid = int(target.rsplit("-", 1)[-1])
        os.kill(pid, 0)
        if not force:
            return  # PID жив — не наш случай, второй Chrome и правда работает
        os.kill(pid, 9)
    except (OSError, ValueError):
        pass
    for name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
        (profile_dir / name).unlink(missing_ok=True)
    logger.debug(f"Cleared stale Chrome singleton lock in {profile_dir}")


# ponytail: Chrome сам пересоздаёт эти каталоги по требованию — это чистый
# HTTP/JS-кэш, не сессия. Без очистки постоянный профиль растёт без
# остановки на каждом плановом запуске (найдено: 516M у .linkedin_profile,
# из них 336M — Cache и Code Cache). Cookies/Login Data/IndexedDB (сама
# сессия входа) лежат в Default/ рядом и не трогаются — вход не сбрасывается.
_STALE_CACHE_SUBDIRS = (
    "Default/Cache",
    "Default/Code Cache",
    "Default/GPUCache",
    "Default/Service Worker",
)

# Кеши компонентов Chrome можно удалять без удаления сессии входа.
_STALE_ROOT_SUBDIRS = (
    "component_crx_cache",
    "optimization_guide_model_store",
    "WasmTtsEngine",
    "OnDeviceHeadSuggestModel",
    "Default/Extensions",
)


def clear_profile_cache(profile_dir: Path) -> None:
    for rel in (*_STALE_CACHE_SUBDIRS, *_STALE_ROOT_SUBDIRS):
        shutil.rmtree(profile_dir / rel, ignore_errors=True)
    _reset_bloated_preferences(profile_dir)
    _repair_profile_name(profile_dir)


# ponytail: found live — LinkedIn's persistent profile hit 2.3GB in
# "Default/Preferences" alone (whole profile 2.5GB) and Chrome could no
# longer start at all ("session not created: cannot connect to chrome").
# The file's "name" field was a multi-gigabyte string that looked like
# repeated UTF-8-as-Latin-1 mojibake (Ã... repeating) — each
# rewrite of an already-mangled value roughly doubles it, so a per-launch
# encoding bug compounds into gigabytes within days. Preferences holds only
# browser-level settings, not the site login session (that's Cookies/
# IndexedDB/Local Storage, untouched here), so it's safe to drop outright —
# Chrome regenerates a fresh default one and the site stays logged in.
# 20MB is a generous ceiling: every healthy profile observed in this project
# stays under 25KB. Upgrade path if a legitimate profile ever needs more:
# reset just the oversized key instead of the whole file.
_MAX_PREFERENCES_BYTES = 20 * 1024 * 1024


def _reset_bloated_preferences(profile_dir: Path) -> None:
    prefs = profile_dir / "Default" / "Preferences"
    try:
        size = prefs.stat().st_size
    except FileNotFoundError:
        return
    if size > _MAX_PREFERENCES_BYTES:
        logger.warning(
            f"{prefs} is {size / 1_048_576:.0f}MB "
            f"(>{_MAX_PREFERENCES_BYTES // 1_048_576}MB) — looks corrupted, "
            "resetting to defaults."
        )
        prefs.unlink(missing_ok=True)


def _repair_profile_name(profile_dir: Path) -> None:
    """undetected-chromedriver (options.handle_prefs) читает Preferences
    как latin1 и пишет обратно: русское имя «Ваш Chrome» удваивалось при
    каждом запуске, файл дорастал до мегабайт (вживую 24.12: 10, 19, 31,
    55, 103 знака). В чистом ASCII портить нечего."""
    prefs = profile_dir / "Default" / "Preferences"
    try:
        data = json.loads(prefs.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    profile = data.get("profile") or {}
    if any(sign in str(profile.get("name", "")) for sign in "ÃÐ"):
        del profile["name"]  # Chrome сам поставит обычное имя
    prefs.write_text(json.dumps(data), encoding="ascii")


def is_driver_dead(driver) -> bool:
    """Общая проверка живости для клиентов, кеширующих один driver на
    весь прогон площадки (десятки driver.get() подряд по страницам/
    карточкам) — Chrome может умереть посреди прогона ("invalid
    session id: session deleted as the browser has closed the
    connection"). Раньше проверка была только в
    HeadHunterBrowserClient; GetMatch/HabrCareer/Geekjob кешируют
    driver тем же способом и были подвержены той же дыре — без неё
    вызывающий код продолжает отдавать мёртвую сессию до конца
    прогона. Не пересоздаёт сам — только гасит мёртвый driver;
    вызывающий код зовёт свой уже импортированный init_browser тем же
    profile_dir."""
    try:
        _ = driver.current_url
        return False
    except Exception:
        logger.warning(
            "Chrome-сессия умерла посреди прогона — пересоздаю "
            "браузер тем же профилем."
        )
        try:
            driver.quit()
        except Exception:
            pass
        return True


LOGIN_WINDOW = (1040, 820)


def centered_window_args() -> list[str]:
    """Флаги Chrome: окно, в котором работает человек, сразу по центру
    главного экрана. Без них Chrome встаёт там, где закрыли прошлый раз.
    На остальных системах размер экрана узнаёт сама страница после запуска
    (platforms/common/auth._center_window)."""
    width, height = LOGIN_WINDOW
    if sys.platform != "darwin":
        return [f"--window-size={width},{height}"]
    cg = ctypes.CDLL(ctypes.util.find_library("CoreGraphics"))
    display = cg.CGMainDisplayID()
    screen_w = cg.CGDisplayPixelsWide(display)
    screen_h = cg.CGDisplayPixelsHigh(display)
    width, height = min(width, screen_w), min(height, screen_h - 60)
    return [
        f"--window-size={width},{height}",
        f"--window-position={(screen_w - width) // 2},"
        f"{(screen_h - height) // 2}",
    ]


def center_window(options: Any) -> None:
    """То же для undetected-chromedriver: он при запуске сам дописывает
    --start-maximized и свой размер окна — их пропускаем."""
    add = options.add_argument
    for arg in centered_window_args():
        add(arg)
    options.add_argument = lambda arg: (
        None
        if arg.startswith(("--start-maximized", "--window-size"))
        else add(arg)
    )


def chrome_browser_options(
    profile_dir: Optional[Path] = None,
    *,
    centered: bool = False,
    personal: bool = False,
    hidden: bool = False,
):
    """`--incognito` раньше стоял всегда — но постоянно новый, пустой
    отпечаток браузера на каждый запуск выглядит подозрительнее для
    анти-бот защиты площадок, чем обычный профиль с историей.
    profile_dir (если передан) вместо этого даёт Chrome постоянную
    папку профиля через --user-data-dir, как уже делает
    backend/platforms/linkedin/browser.py::init_linkedin_browser.
    centered — окно для человека, по центру экрана. personal — в профиле
    живёт его аккаунт Google или Яндекса: защиту страниц и проверку
    сертификатов не отключаем. hidden — без окна вовсе."""
    logger.debug("Setting Chrome browser options")
    options = Options()
    # ponytail: "normal" (Selenium default) ждёт события load, включая все
    # рекламные/трекинговые скрипты страницы (TargetAds, Adfox, hybrid.ai на
    # HH) — именно они подвешивали renderer до PAGE_LOAD_TIMEOUT_SECONDS.
    # "eager" возвращает управление по DOMContentLoaded, не дожидаясь их.
    options.page_load_strategy = "eager"
    if hidden:
        options.add_argument("--headless=new")
    if not centered:
        options.add_argument("--start-maximized")
    if not personal:
        options.add_argument("--no-sandbox")
        options.add_argument("--ignore-certificate-errors")
        options.add_argument("--allow-file-access-from-files")
        options.add_argument("--disable-web-security")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--disable-extensions")
    # ponytail: Chrome сам фоном докачивает "компоненты" (Widevine,
    # SafeBrowsing, optimization_guide model store и т.п.) в
    # component_crx_cache/Default/Extensions на каждый постоянный
    # профиль независимо от --disable-extensions — это и раздувало
    # профили до сотен МБ (см. _STALE_ROOT_SUBDIRS в clear_profile_
    # cache). Флаг останавливает саму докачку, а не только чистит
    # то, что уже накопилось.
    options.add_argument("--disable-component-update")
    options.add_argument(
        "--disable-gpu"
    )  # Опционально, полезно в некоторых окружениях
    if centered:
        for arg in centered_window_args():
            options.add_argument(arg)
    else:
        options.add_argument("window-size=1200x800")
    options.add_argument("--disable-background-timer-throttling")
    options.add_argument("--disable-backgrounding-occluded-windows")
    options.add_argument("--disable-translate")
    options.add_argument("--disable-popup-blocking")
    options.add_argument("--no-first-run")
    options.add_argument("--no-default-browser-check")
    options.add_argument("--disable-logging")
    options.add_argument("--disable-autofill")
    options.add_argument("--disable-plugins")
    options.add_argument("--disable-animations")
    options.add_argument("--disable-cache")
    # ponytail: без этого navigator.webdriver в JS остаётся true — первое,
    # что проверяет почти любой антибот-скрипт (вероятно, и SmartCaptcha на
    # hh.ru) — и Chrome сам показывает баннер "управляется автоматизированным
    # ПО тестирования". На поведение Selenium (клики/заполнение форм/
    # навигация — это отдельный, более низкоуровневый протокол) не влияет,
    # только на то, что браузер сообщает о себе странице. undetected_
    # chromedriver (LinkedIn) уже патчит это сам — здесь для остальных 4
    # источников на обычном Selenium этого не было вовсе.
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_experimental_option("excludeSwitches", ["enable-automation"])
    options.add_experimental_option("useAutomationExtension", False)
    if profile_dir is not None:
        profile_dir.mkdir(parents=True, exist_ok=True)
        options.add_argument(f"--user-data-dir={profile_dir}")
        logger.debug(f"Using persistent Chrome profile at {profile_dir}")

    return options


# ponytail: без явного лимита Selenium может ждать driver.get() и
# скрипты страницы практически бесконечно (зависший запрос, модалка,
# перекрывающая рендер, и т.п.) — весь прогон площадки тогда "зависает"
# без единой ошибки в логе, что и наблюдалось на HH/GetMatch. Таймаут
# здесь общий для всех браузерных источников (HH/GetMatch/LinkedIn/
# rabota.ru/geekjob), т.к. все они идут через init_browser(). Поднят
# с 45 до 75 — живьём стабильно ловили "Timed out receiving message
# from renderer" на ~42-43с (habr_career/HH-чат/geekjob, 2026-09-06):
# страницы не зависали намертво, просто не укладывались в 45с.
PAGE_LOAD_TIMEOUT_SECONDS = 75
SCRIPT_TIMEOUT_SECONDS = 30


# ponytail: один retry через фиксированную паузу — покрывает
# транзиентные сбои запуска Chrome (например, сразу после входа в
# систему/пробуждения Mac, пока графическая сессия ещё не готова),
# без диагностики конкретной причины. Причина не транзиентная (Chrome
# не установлен вовсе) — вторая попытка тоже упадёт и ошибка уйдёт
# наверх как раньше.
_BROWSER_INIT_RETRY_DELAY_SECONDS = 5


def _log_chrome_crash_diagnostics(exc: Exception) -> None:
    """ "chrome not reachable" сам по себе не говорит, почему Chrome
    упал при старте (SIGTRAP/EXC_BREAKPOINT из-за постоянного профиля,
    OOM, что-то ещё) — macOS всё равно пишет отчёт о падении в
    DiagnosticReports, просто лог селениума его не показывает.
    Подсвечиваем самый свежий такой отчёт, если он появился в
    последнюю минуту, чтобы в логе была причина, а не только сам факт
    "chrome not reachable"."""
    if "chrome not reachable" not in str(exc).lower():
        return
    reports_dir = Path.home() / "Library/Logs/DiagnosticReports"
    try:
        latest = max(
            reports_dir.glob("Google Chrome*.ips"),
            key=lambda p: p.stat().st_mtime,
            default=None,
        )
    except OSError:
        return
    if latest is not None and time.time() - latest.stat().st_mtime < 60:
        logger.warning(
            f"Похоже, Chrome упал при старте — см. отчёт macOS: {latest}"
        )


def _with_resilient_get(driver):
    """driver.get() с одним повтором при таймауте загрузки ("Timed out
    receiving message from renderer") — у всех площадок сразу, а не в
    каждом из десятков driver.get() по отдельности. Найдено в логах
    2026-09-24: одна зависшая страница hh (Chrome 154) роняла весь
    прогон площадки. Перед повтором останавливаем зависшую загрузку."""
    original_get = driver.get

    def get(url: str) -> None:
        try:
            original_get(url)
        except TimeoutException as e:
            logger.warning(
                f"{url} не загрузилась за отведённое время, повторяю: {e.msg}"
            )
            try:
                driver.execute_script("window.stop();")
            except Exception:
                pass
            time.sleep(3)
            original_get(url)

    driver.get = get
    return driver


def _clear_stale_webdriver_manager_cache() -> None:
    """webdriver_manager (ChromeDriverManager) кеширует метаданные о
    версии драйвера в ~/.wdm — если запись повреждена или неполна
    (частый сетевой сбой при первом скачивании), install() падает с
    "tuple index out of range" при разборе кеша, а не при самом
    скачивании (подтверждено в проде). Тот же приём, что уже есть ниже
    для зависшего SingletonLock профиля Chrome: второй попытке нечего
    терять — свежий кеш webdriver_manager соберёт сам при следующем
    install()."""
    cache_dir = Path.home() / ".wdm"
    if cache_dir.exists():
        shutil.rmtree(cache_dir, ignore_errors=True)


_driver_download = threading.Lock()


def stealth_driver_path(major: Optional[int]) -> Optional[str]:
    """Драйвер для undetected-chromedriver, скачанный один раз на версию
    Chrome. Сама библиотека удаляет и качает его заново при каждом запуске
    и без предела ожидания: оборвалась сеть — запуск висит вечно (вживую
    24.12), а Avito и LinkedIn удаляют общий файл друг у друга.
    None (версия неизвестна) — прежнее поведение библиотеки."""
    if not major:
        return None
    from undetected_chromedriver.patcher import Patcher

    source = Patcher(version_main=major)
    name = Path(source.executable_path).name.removeprefix("undetected_")
    path = Path(source.data_path) / f"crossjob_{major}_{name}"
    with _driver_download:
        if not path.exists():
            versions = httpx.get(
                source.url_repo
                + "/latest-versions-per-milestone-with-downloads.json",
                timeout=30,
            )
            versions.raise_for_status()
            version = versions.json()["milestones"][str(major)]["version"]
            folder = f"chromedriver-{source.platform_name}"
            package = httpx.get(
                "https://storage.googleapis.com/chrome-for-testing-public/"
                f"{version}/{source.platform_name}/{folder}.zip",
                timeout=30,
            )
            package.raise_for_status()
            # Готовый файл появляется целиком: обрыв не оставит половину.
            draft = path.with_name(f"draft_{os.getpid()}_{name}")
            with zipfile.ZipFile(io.BytesIO(package.content)) as archive:
                draft.write_bytes(archive.read(f"{folder}/{name}"))
            draft.chmod(0o755)
            Patcher(executable_path=str(draft)).auto()
            os.replace(draft, path)
    return str(path)


def launch_chrome_with_retry(
    build_driver: Callable[[], webdriver.Chrome],
    profile_dir: Optional[Path],
    attempts: int = 2,
    *,
    force_cleanup: bool = True,
) -> webdriver.Chrome:
    """Общий retry для запуска Chrome — используется и обычным Selenium
    (init_browser), и undetected-chromedriver (linkedin/browser.py).
    Раньше оба места копировали один и тот же цикл по отдельности и
    успели разойтись в деталях незамеченно (обычный форсировал
    чистку зависшего SingletonLock на повторной попытке, LinkedIn —
    нет), вынесено сюда, чтобы такого дрейфа больше не было."""
    last_exc: Optional[Exception] = None
    for attempt in range(1, attempts + 1):
        if profile_dir is not None:
            clear_stale_chrome_lock(
                profile_dir, force=force_cleanup and attempt > 1
            )
        if attempt > 1:
            _clear_stale_webdriver_manager_cache()
        try:
            return _with_resilient_get(build_driver())
        except Exception as e:
            last_exc = e
            _log_chrome_crash_diagnostics(e)
            if attempt < attempts:
                logger.warning(
                    f"Chrome failed to start (attempt {attempt}/{attempts}), "
                    f"retrying in {_BROWSER_INIT_RETRY_DELAY_SECONDS}s: {e}"
                )
                time.sleep(_BROWSER_INIT_RETRY_DELAY_SECONDS)
    logger.error(f"Failed to initialize browser: {last_exc}")
    raise RuntimeError(
        f"Failed to initialize browser: {last_exc}"
    ) from last_exc


def get_with_retry(
    driver: webdriver.Chrome,
    url: str,
    retries: int = 1,
    pause_seconds: float = 5,
) -> None:
    """Общий retry для driver.get() — транзиентный "Timed out receiving
    message from renderer" от chromedriver валил целые прогоны у
    habr_career и getmatch (оба открывали страницу логина без защиты),
    один и тот же паттерн копировался бы в каждый auth.py по отдельности
    — вынесено сюда сразу, как только всплыл второй случай (см.
    launch_chrome_with_retry выше — тот же урок про дрейф копипасты)."""
    for attempt in range(1, retries + 2):
        try:
            driver.get(url)
            return
        except Exception as e:
            if attempt > retries:
                raise
            logger.warning(
                f"{url} didn't load (attempt {attempt}), "
                f"retrying in {pause_seconds}s: {e}"
            )
            time.sleep(pause_seconds)


def init_browser(profile_dir: Optional[Path] = None):
    """С profile_dir — вкладка общего свёрнутого Chrome (см.
    shared_browser), без него — отдельный браузер как раньше."""
    if profile_dir is None:
        return _launch_browser(None)
    from backend.browser.shared import open_tab

    return open_tab(profile_dir, _launch_browser)


def open_visible_browser(profile_dir: Path):
    """Отдельное видимое окно Chrome с постоянным профилем — для ручного
    входа в аккаунт (в отличие от свёрнутого общего браузера площадок)."""
    return _launch_browser(profile_dir, centered=True)


def open_personal_browser(profile_dir: Path, hidden: bool = False):
    """Chrome для анкет, где пользователь вошёл в Google или Яндекс.
    hidden — агент заполняет сам, на экране ничего не появляется."""
    return _launch_browser(
        profile_dir, centered=True, personal=True, hidden=hidden
    )


def _launch_browser(
    profile_dir: Optional[Path], **window: bool
) -> webdriver.Chrome:
    if profile_dir is not None:
        clear_profile_cache(profile_dir)

    def _build() -> webdriver.Chrome:
        options = chrome_browser_options(profile_dir, **window)
        # webdriver_manager сам скачивает и обновляет подходящий
        # ChromeDriver, не требуя ручного управления версиями
        driver = webdriver.Chrome(
            service=ChromeService(ChromeDriverManager().install()),
            options=options,
        )
        driver.set_page_load_timeout(PAGE_LOAD_TIMEOUT_SECONDS)
        driver.set_script_timeout(SCRIPT_TIMEOUT_SECONDS)
        logger.debug("Chrome browser initialized successfully.")
        return driver

    return launch_chrome_with_retry(_build, profile_dir)


def HTML_to_PDF(html_content, driver):
    """
    Печатает HTML через уже открытый WebDriver командой CDP
    Page.printToPDF — так итоговый PDF получает те же стили и
    рендеринг, что видит браузер, без отдельной PDF-библиотеки.

    :param html_content: HTML-код для конвертации.
    :param driver: экземпляр Selenium WebDriver.
    :return: PDF в виде строки base64.
    :raises ValueError: если html_content — не непустая строка.
    :raises RuntimeError: если WebDriver выбросил исключение.
    """
    # Проверка HTML-содержимого
    if not isinstance(html_content, str) or not html_content.strip():
        raise ValueError(
            "Il contenuto HTML deve essere una stringa non vuota."
        )

    # Кодируем HTML в data-URL, чтобы открыть его без временного
    # файла на диске
    encoded_html = urllib.parse.quote(html_content)
    data_url = f"data:text/html;charset=utf-8,{encoded_html}"

    try:
        driver.get(data_url)
        # Ждём полной загрузки страницы — для сложного HTML это
        # время может понадобиться увеличить
        time.sleep(2)

        # Выполняем CDP-команду печати страницы в PDF
        pdf_base64 = driver.execute_cdp_cmd(
            "Page.printToPDF",
            {
                # Включать фон при печати
                "printBackground": True,
                # Вертикальная печать (False — портретная ориентация)
                "landscape": False,
                # Ширина листа в дюймах (A4)
                "paperWidth": 8.27,
                # Высота листа в дюймах (A4)
                "paperHeight": 11.69,
                # Верхнее поле в дюймах (примерно 2 см)
                "marginTop": 0.8,
                # Нижнее поле в дюймах (примерно 2 см)
                "marginBottom": 0.8,
                # Левое поле в дюймах (примерно 1.27 см)
                "marginLeft": 0.5,
                # Правое поле в дюймах (примерно 1.27 см)
                "marginRight": 0.5,
                # Не показывать колонтитулы
                "displayHeaderFooter": False,
                # Использовать размеры страницы из CSS
                "preferCSSPageSize": True,
                # Не создавать оглавление документа
                "generateDocumentOutline": False,
                # Не создавать тегированный PDF
                "generateTaggedPDF": False,
                # Вернуть PDF в виде строки base64
                "transferMode": "ReturnAsBase64",
            },
        )
        return pdf_base64["data"]
    except Exception as e:
        logger.error(f"Si è verificata un'eccezione WebDriver: {e}")
        raise RuntimeError(f"Si è verificata un'eccezione WebDriver: {e}")
