"""Окно приложения (pywebview) поверх локального сервера backend.api.app.
Нужен requirements-desktop.txt."""

from __future__ import annotations

import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import httpx
import uvicorn
import webview
from filelock import FileLock, Timeout

from backend.core import autostart
from backend.core.paths import app_home
from backend.core.theme import saved_theme

# Не в data_folder — на самом первом запуске его ещё нет, а проверять
# наличие второго экземпляра нужно раньше, чем дашборд вообще спросит
# про data_folder. tempfile.gettempdir() — общий для пользователя путь
# на всех трёх ОС.
_INSTANCE_LOCK_PATH = Path(tempfile.gettempdir()) / "crossjob-ai.instance.lock"
_INSTANCE_PORT_PATH = Path(tempfile.gettempdir()) / "crossjob-ai.instance.port"
# Держим захваченным до конца процесса (не в "with") — FileLock снимает
# ОС-блокировку сама, если процесс упадёт, так что специально
# освобождать при обычном выходе не нужно и опасно освобождать раньше.
_instance_lock: FileLock | None = None


def _try_acquire_single_instance() -> int | None:
    """None — мы первый и единственный экземпляр, можно поднимать
    сервер и планировщик. Иначе — порт уже работающего экземпляра:
    открываем окно на него и не трогаем больше ничего (см. риск
    двойного отклика от двух параллельных демонов на одной папке
    данных — то же самое, о чём уже предупреждает "Автозапуск" в
    Настройках, только не только для этого одного сценария).
    ponytail: между "лок снят" и "порт дописан" у держателя есть доля
    секунды — воображаемое окно, где второй экземпляр прочтёт ещё
    старый порт из прошлого запуска. Не страшно: get на несуществующий
    порт просто не пройдёт _wait_until_ready тем же способом, что и
    любой другой сбой сервера."""
    global _instance_lock
    lock = FileLock(str(_INSTANCE_LOCK_PATH), timeout=0)
    try:
        lock.acquire()
    except Timeout:
        try:
            return int(_INSTANCE_PORT_PATH.read_text().strip())
        except (OSError, ValueError):
            return None
    _instance_lock = lock
    return None


def _kill_stale_browser_processes() -> None:
    """Прошлый запуск приложения мог упасть/быть убит, не закрыв свой
    Chrome — SingletonLock в профиле тогда указывает на формально живой
    PID, и clear_stale_chrome_lock() в browser/chrome.py его не трогает
    ("второй Chrome и правда работает", см. тот файл). При новом
    запуске приложения это уже не так — любой Chrome с нашим
    --user-data-dir гарантированно осиротел, так что просто прибиваем
    его здесь, до старта сервера. Осиротевший chromedriver (без
    привязанного Chrome) сюда не входит намеренно: он не держит
    SingletonLock и не блокирует новый запуск, а ~/.wdm — общий кэш
    webdriver_manager на всю систему, не только для этого проекта, так
    что широкий pkill по нему рискует задеть чужой Selenium-процесс."""
    for pattern in (".chrome_profile_", ".linkedin_profile"):
        if sys.platform == "win32":  # pkill там нет
            command = [
                "powershell",
                "-NoProfile",
                "-Command",
                "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\""
                f" | Where-Object CommandLine -Like '*{pattern}*'"
                " | ForEach-Object { Stop-Process $_.ProcessId -Force }",
            ]
        else:
            command = ["pkill", "-f", pattern]
        subprocess.run(
            command,
            check=False,
            # чтобы на Windows не мелькало чёрное окно
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait_until_ready(
    url: str,
    server_thread: threading.Thread | None = None,
    timeout: float = 15.0,
) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        # Если поток сервера уже умер (например, ошибка импорта
        # приложения), нет смысла молча ждать оставшийся таймаут —
        # это только прячет настоящую причину за бесполезным
        # "did not become ready".
        if server_thread is not None and not server_thread.is_alive():
            raise RuntimeError(
                "Server thread exited before becoming ready — "
                "see traceback above."
            )
        try:
            httpx.get(url, timeout=1).raise_for_status()
            return
        except httpx.HTTPError:
            time.sleep(0.2)
    raise RuntimeError(f"Server at {url} did not become ready in time.")


def _page(port: int) -> str:
    theme = saved_theme(app_home() / "data_folder")
    return f"http://127.0.0.1:{port}/?theme={theme}"


def main() -> None:
    # без этого «Скачать PDF» в окне молча ничего не сохраняет
    webview.settings["ALLOW_DOWNLOADS"] = True
    existing_port = _try_acquire_single_instance()
    if existing_port is not None:
        # Уже есть живой экземпляр CrossJob-AI на этом порту — просто
        # открываем на него ещё одно окно, не поднимая второй сервер и
        # планировщик поверх той же папки данных.
        webview.create_window(
            "CrossJob-AI",
            _page(existing_port),
            width=1200,
            height=800,
            min_size=(900, 600),
        )
        webview.start()
        return

    _kill_stale_browser_processes()

    # Нет проверки data_folder здесь — если его ещё нет, дашборд сам
    # покажет экран первого запуска (GET /api/setup/status), как и в
    # обычном браузере. Раньше это место жёстко завершало процесс
    # ДО того, как окно вообще открывалось — для упакованного .app
    # без видимого терминала пользователь просто не понимал, почему
    # приложение мгновенно закрывается.
    port = _free_port()
    _INSTANCE_PORT_PATH.write_text(str(port))
    server_config = uvicorn.Config(
        "backend.api.app:app", host="127.0.0.1", port=port, log_level="warning"
    )
    server = uvicorn.Server(server_config)
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    url = f"http://127.0.0.1:{port}/"
    # /api/setup/status, не /api/status — последний требует
    # настроенный data_folder (иначе 428), а на первом запуске его
    # ещё нет, и проверка готовности никогда бы не прошла.
    _wait_until_ready(f"{url}api/setup/status", server_thread)

    # Автостарт демона — только когда пользователь сам включил запуск
    # приложения при входе в систему (autostart.is_enabled(),
    # см. backend/core/autostart.py и GET/POST /api/settings/autostart).
    # При обычном ручном открытии приложения демон должен оставаться
    # выключенным, пока не нажмут "Запустить" на дашборде. Best-effort:
    # если data_folder ещё не настроен (первый запуск), /api/daemon/start
    # вернёт 428 — не мешает открытию окна.
    if autostart.is_supported() and autostart.is_enabled():
        try:
            httpx.post(f"{url}api/daemon/start", timeout=5).raise_for_status()
        except httpx.HTTPError:
            pass

    # Сервер уже поднял этот модуль, поэтому окно из-за него не ждёт.
    from backend.platforms.common import auth as platform_auth

    window = webview.create_window(
        "CrossJob-AI",
        _page(port),
        width=1200,
        height=800,
        min_size=(900, 600),
    )

    # Вход на площадку закончен, Chrome закрыт — показываем своё окно.
    platform_auth.return_to_app = lambda: window.show() if window else None

    def _pump_live_refresh() -> None:
        # ponytail: macOS WKWebView throttles in-page setInterval (and even
        # focus/visibilitychange) once the window isn't key, so daemon
        # progress froze until the user clicked a tab. evaluate_js is a
        # native call, not a timer callback, so it keeps firing regardless —
        # daemon thread, so no impact if the window is already closed.
        while True:
            time.sleep(5)
            try:
                window.evaluate_js(
                    "window.__refreshActiveTab && window.__refreshActiveTab()"
                )
            except Exception:
                pass

    threading.Thread(target=_pump_live_refresh, daemon=True).start()

    webview.start()

    server.should_exit = True
    server_thread.join(timeout=5)
