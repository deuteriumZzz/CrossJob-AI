import os
import subprocess
import tempfile
import time
from pathlib import Path
from unittest.mock import MagicMock, patch

from backend.browser.chrome import (
    clear_profile_cache,
    clear_stale_chrome_lock,
    get_with_retry,
)


def test_no_lock_file_is_a_noop():
    with tempfile.TemporaryDirectory() as tmp:
        clear_stale_chrome_lock(Path(tmp))  # must not raise


def test_stale_lock_from_dead_pid_is_removed():
    with tempfile.TemporaryDirectory() as tmp:
        profile_dir = Path(tmp)
        dead_pid = 999999  # exceedingly unlikely to be a live PID
        for name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
            (profile_dir / name).symlink_to(f"host-{dead_pid}")

        clear_stale_chrome_lock(profile_dir)

        for name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
            assert not (profile_dir / name).exists()


def test_live_lock_is_kept():
    with tempfile.TemporaryDirectory() as tmp:
        profile_dir = Path(tmp)
        live_pid = os.getpid()
        (profile_dir / "SingletonLock").symlink_to(f"host-{live_pid}")

        clear_stale_chrome_lock(profile_dir)

        assert (profile_dir / "SingletonLock").is_symlink()


def test_clear_profile_cache_removes_cache_dirs_but_keeps_session():
    with tempfile.TemporaryDirectory() as tmp:
        profile_dir = Path(tmp)
        for rel in ("Default/Cache", "Default/Code Cache", "Default/GPUCache"):
            d = profile_dir / rel
            d.mkdir(parents=True)
            (d / "data_0").write_bytes(b"x" * 1024)
        (profile_dir / "Default").mkdir(exist_ok=True)
        (profile_dir / "Default" / "Cookies").write_bytes(b"session-data")

        clear_profile_cache(profile_dir)

        for rel in ("Default/Cache", "Default/Code Cache", "Default/GPUCache"):
            assert not (profile_dir / rel).exists()
        cookies = profile_dir / "Default" / "Cookies"
        assert cookies.read_bytes() == b"session-data"


def test_clear_profile_cache_missing_dirs_is_a_noop():
    with tempfile.TemporaryDirectory() as tmp:
        clear_profile_cache(Path(tmp))  # must not raise


def test_clear_profile_cache_resets_bloated_preferences():
    with tempfile.TemporaryDirectory() as tmp:
        profile_dir = Path(tmp)
        default_dir = profile_dir / "Default"
        default_dir.mkdir()
        (default_dir / "Preferences").write_bytes(b"x" * (21 * 1024 * 1024))

        clear_profile_cache(profile_dir)

        assert not (default_dir / "Preferences").exists()


def test_clear_profile_cache_keeps_normal_sized_preferences():
    with tempfile.TemporaryDirectory() as tmp:
        profile_dir = Path(tmp)
        default_dir = profile_dir / "Default"
        default_dir.mkdir()
        (default_dir / "Preferences").write_bytes(
            b'{"profile": {"name": "x"}}'
        )

        clear_profile_cache(profile_dir)

        assert (default_dir / "Preferences").exists()


def test_force_kills_live_pid_and_removes_lock():
    with tempfile.TemporaryDirectory() as tmp:
        profile_dir = Path(tmp)
        proc = subprocess.Popen(["sleep", "30"])
        try:
            (profile_dir / "SingletonLock").symlink_to(f"host-{proc.pid}")

            clear_stale_chrome_lock(profile_dir, force=True)

            for _ in range(50):
                if proc.poll() is not None:
                    break
                time.sleep(0.1)
            assert proc.poll() is not None, "process was not killed"
            assert not (profile_dir / "SingletonLock").exists()
        finally:
            proc.wait(timeout=5)


def test_get_with_retry_retries_once_then_succeeds():
    driver = MagicMock()
    driver.get.side_effect = [
        Exception("Timed out receiving message from renderer"),
        None,
    ]
    with patch("backend.browser.chrome.time.sleep"):
        get_with_retry(driver, "https://example.com")
    assert driver.get.call_count == 2


def test_get_with_retry_raises_after_exhausting_retries():
    driver = MagicMock()
    driver.get.side_effect = Exception("still stalled")
    with patch("backend.browser.chrome.time.sleep"):
        try:
            get_with_retry(driver, "https://example.com")
            assert False, "expected the exhausted retry to raise"
        except Exception as e:
            assert "still stalled" in str(e)
    assert driver.get.call_count == 2


def test_resilient_get_retries_once_after_renderer_timeout():
    from selenium.common.exceptions import TimeoutException

    from backend.browser.chrome import _with_resilient_get

    class _Driver:
        def __init__(self, failures):
            self.failures, self.calls, self.stopped = failures, [], 0

        def get(self, url):
            self.calls.append(url)
            if len(self.calls) <= self.failures:
                raise TimeoutException(
                    "Timed out receiving message from renderer: 75.000"
                )

        def execute_script(self, script):
            self.stopped += 1

    driver = _with_resilient_get(_Driver(failures=1))
    driver.get("https://hh.ru/vacancy/1")
    assert driver.calls == ["https://hh.ru/vacancy/1"] * 2
    assert driver.stopped == 1

    stubborn = _with_resilient_get(_Driver(failures=2))
    try:
        stubborn.get("https://hh.ru/vacancy/2")
    except TimeoutException:
        pass
    else:
        raise AssertionError("вторая неудача должна дойти до вызывающего кода")


def test_launch_chrome_with_retry_clears_wdm_cache_only_on_retry():
    """ "tuple index out of range" из ChromeDriverManager.install() —
    реальная ошибка в проде — обычно значит повреждённый кеш ~/.wdm.
    Первая попытка не трогает кеш (нет причин, если он и так в порядке);
    только вторая, раз первая уже провалилась."""
    from backend.browser.chrome import launch_chrome_with_retry

    with tempfile.TemporaryDirectory() as tmp:
        fake_home = Path(tmp)
        wdm_cache = fake_home / ".wdm"
        wdm_cache.mkdir()
        (wdm_cache / "drivers.json").write_text("{}", encoding="utf-8")

        build_driver = MagicMock(
            side_effect=[Exception("tuple index out of range"), MagicMock()]
        )
        with patch(
            "backend.browser.chrome.Path.home", return_value=fake_home
        ), patch("backend.browser.chrome.time.sleep"):
            launch_chrome_with_retry(build_driver, profile_dir=None)
        assert build_driver.call_count == 2
        assert not wdm_cache.exists()


def test_russian_profile_name_survives_undetected_chromedriver(tmp_path):
    """Вживую 24.12: библиотека читает Preferences как latin1, и имя
    «Ваш Chrome» удваивалось при каждом запуске."""
    import json

    import undetected_chromedriver as uc

    prefs = tmp_path / "Default" / "Preferences"
    prefs.parent.mkdir()
    prefs.write_text('{"profile": {"name": "Ваш Chrome"}}', encoding="utf-8")
    for _ in range(3):
        clear_profile_cache(tmp_path)
        options = uc.ChromeOptions()
        options.add_experimental_option("prefs", {"a.b": False})
        options.handle_prefs(str(tmp_path))
    assert json.loads(prefs.read_text())["profile"]["name"] == "Ваш Chrome"

    broken = "Ваш Chrome".encode().decode("latin1")
    prefs.write_text(
        json.dumps({"profile": {"name": broken}, "keep": 1}), encoding="utf-8"
    )
    clear_profile_cache(tmp_path)
    assert json.loads(prefs.read_text()) == {"profile": {}, "keep": 1}
