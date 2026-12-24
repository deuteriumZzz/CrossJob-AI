"""Отдельный Chrome для анкет: вход в Google и Яндекс, агент и проверка.

Профиль свой, а не общий с площадками: в нём живёт вход пользователя в
Google и Яндекс, поэтому Chrome здесь с обычной защитой веб-страниц
(personal=True в browser/chrome.py).

Один профиль — один Chrome, поэтому `_lock` держит тот, кто сейчас им
управляет: агент, заполнение окна для проверки или окно входа.
"""

import atexit
import json
import subprocess
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable, Optional

from backend.browser.chrome import (
    LOGIN_WINDOW,
    centered_window_args,
    clear_stale_chrome_lock,
    open_personal_browser,
)
from backend.browser.shared import hide_window

PROFILE_NAME = ".chrome_profile_forms"
BUSY = "Chrome для анкет занят: агент заполняет форму или открыто окно входа"

WATCH_SECONDS = 1.5
WATCH_MISSES = 5

_lock = threading.Lock()
_driver: Any = None
_hidden = False  # _driver запущен без окна


class Busy(ValueError):
    pass


_watching: set[str] = set()  # окна, где человек сейчас проверяет анкету


def busy() -> bool:
    # короткое ожидание: наблюдатель за окном держит Chrome доли секунды
    if not _lock.acquire(timeout=2):
        return True
    _lock.release()
    return False


def watching() -> bool:
    return bool(_watching)


def _acquire() -> None:
    if not _lock.acquire(timeout=2):
        raise Busy(BUSY)


def _shutdown() -> None:
    global _driver
    driver, _driver = _driver, None
    if driver is not None:
        try:
            driver.quit()
        except Exception:
            pass


atexit.register(_shutdown)


def _new_window(output: Path, visible: bool) -> Any:
    global _driver, _hidden
    try:
        alive = _driver is not None and bool(_driver.window_handles)
    except Exception:
        alive = False
    if alive and not (visible and _hidden):
        _driver.switch_to.window(_driver.window_handles[0])
        _driver.switch_to.new_window("window")
    else:
        _shutdown()
        _driver = open_personal_browser(
            output / PROFILE_NAME, hidden=not visible
        )
        _hidden = not visible
    if visible:
        width, height = LOGIN_WINDOW
        left, top, screen_w, screen_h = _driver.execute_script(
            "return [screen.availLeft || 0, screen.availTop || 0,"
            " screen.availWidth, screen.availHeight]"
        )
        width, height = min(width, screen_w), min(height, screen_h)
        _driver.set_window_rect(
            left + (screen_w - width) // 2,
            top + (screen_h - height) // 2,
            width,
            height,
        )
    elif not _hidden:  # открыто окно человека: своё убираем за край
        hide_window(_driver)
    return _driver


class AgentWindow:
    """Chrome агента: без окна на экране. quit() закрывает только его: рядом может
    быть окно, где человек проверяет другую анкету."""

    def __init__(self, output: Path):
        _acquire()
        try:
            self._real = _new_window(output, visible=False)
        except BaseException:
            _lock.release()
            raise

    def __getattr__(self, name: str) -> Any:
        return getattr(self._real, name)

    def quit(self) -> None:
        try:
            if len(self._real.window_handles) > 1:
                self._real.close()
            else:
                _shutdown()
        finally:
            _lock.release()


def open_for_person(
    output: Path,
    fill: Callable[[Any], Any],
    look: Optional[Callable[[Any], bool]] = None,
) -> None:
    """Окно по центру экрана: fill(driver) заполняет, дальше — человек.
    look(driver) опрашивает окно, пока не вернёт True или его не закроют."""
    _acquire()
    try:
        driver = _new_window(output, visible=True)
        handle = driver.current_window_handle
        fill(driver)
    finally:
        _lock.release()
    if look is not None:
        _watching.add(handle)
        threading.Thread(
            target=_watch, args=(driver, handle, look), daemon=True
        ).start()


def _watch(driver: Any, handle: str, look: Callable[[Any], bool]) -> None:
    misses = 0
    try:
        while misses < WATCH_MISSES:
            time.sleep(WATCH_SECONDS)
            if not _lock.acquire(timeout=5):
                continue  # Chrome занял агент — окно человека подождёт
            try:
                if (
                    driver is not _driver
                    or handle not in driver.window_handles
                ):
                    return
                driver.switch_to.window(handle)
                if look(driver):
                    return
                misses = 0
            except Exception:  # страница как раз меняется или Chrome закрыт
                misses += 1
            finally:
                _lock.release()
    finally:
        _watching.discard(handle)


def close_all() -> None:
    """Закрыть Chrome анкет перед удалением его профиля."""
    _acquire()
    try:
        _shutdown()
    finally:
        _lock.release()


class LoginWindow:
    """Обычный Chrome для входа, без Selenium: пароль вводит человек, мы
    видим только адрес вкладки. Google не пускает в аккаунт из браузера,
    которым управляет программа.

    Те же методы, что у драйвера, которым пользуется platforms/common/auth.
    use-mock-keychain и password-store — как у chromedriver: иначе агент не
    прочитает cookie, сохранённые этим окном."""

    def __init__(self, output: Path):
        _acquire()
        self._held = True
        self._profile = output / PROFILE_NAME
        self._process: Any = None
        _shutdown()

    def set_page_load_timeout(self, _seconds: float) -> None:
        pass

    def get(self, url: str) -> None:
        import undetected_chromedriver as uc

        self._profile.mkdir(parents=True, exist_ok=True)
        clear_stale_chrome_lock(self._profile)
        port_file = self._profile / "DevToolsActivePort"
        port_file.unlink(missing_ok=True)
        self._process = subprocess.Popen(
            [
                uc.find_chrome_executable(),
                f"--user-data-dir={self._profile}",
                "--remote-debugging-port=0",
                "--no-first-run",
                "--no-default-browser-check",
                "--use-mock-keychain",
                "--password-store=basic",
                *centered_window_args(),
                url,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(75):
            if port_file.exists() and self.window_handles:
                return
            time.sleep(0.2)
        raise RuntimeError("Chrome не открылся")

    def _tabs(self) -> list[dict]:
        if self._process is None or self._process.poll() is not None:
            return []
        try:
            port = (self._profile / "DevToolsActivePort").read_text().split()
            with urllib.request.urlopen(
                f"http://127.0.0.1:{port[0]}/json/list", timeout=3
            ) as response:
                tabs = json.load(response)
        except (OSError, ValueError, IndexError):
            return []
        return [t for t in tabs if t.get("type") == "page"]

    @property
    def window_handles(self) -> list[str]:
        return [t["id"] for t in self._tabs()]

    @property
    def current_url(self) -> str:
        tabs = self._tabs()
        return tabs[0]["url"] if tabs else ""

    def quit(self) -> None:
        try:
            if self._process is not None and self._process.poll() is None:
                # ponytail: на macOS и Linux Chrome по SIGTERM выходит штатно
                # и дописывает cookie; на Windows это обрыв, там понадобится
                # Browser.close по DevTools.
                self._process.terminate()
                try:
                    self._process.wait(10)
                except subprocess.TimeoutExpired:
                    self._process.kill()
        finally:
            if self._held:
                self._held = False
                _lock.release()
