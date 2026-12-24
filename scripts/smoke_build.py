"""Запускает собранное приложение в пустой папке и проверяет, что оно живо:
`python -m scripts.smoke_build dist/CrossJob-AI/CrossJob-AI.exe`.

Нужен сборке на GitHub: PyInstaller собирает без ошибок и то, что падает
при старте."""

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path


def call(port: str, path: str, body: dict | None = None) -> bytes:
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        None if body is None else json.dumps(body).encode(),
        {"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read()


def fail(text: str) -> None:
    # ::error:: видно на странице проверки без скачивания журнала
    print("::error::" + text[-3000:].replace("\n", "%0A"))
    sys.exit(1)


def main(app: str) -> None:
    home = Path(tempfile.mkdtemp())
    env = {
        **os.environ,
        **dict.fromkeys(
            ("HOME", "APPDATA", "TMPDIR", "TEMP", "TMP"), str(home)
        ),
    }
    # Без перенаправления вывода: так приложение открывает и человек.
    process = subprocess.Popen([app], env=env)
    port_file = home / "crossjob-ai.instance.port"
    problem: Exception | str = "порт не появился"
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline and process.poll() is None:
        try:
            port = port_file.read_text().strip()
            call(port, "/api/setup/status")
            break
        except (OSError, ValueError) as error:
            problem = error
            time.sleep(1)
    else:
        process.kill()
        again = subprocess.Popen(
            [app], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
        )
        time.sleep(30)
        again.kill()
        output = again.communicate()[0].decode("utf-8", "replace")
        fail(f"Не запустилось: {problem}, код {process.returncode}\n{output}")

    ready = json.loads(call(port, "/api/setup/init", {}))
    if not ready["ready"]:
        fail(f"Первый запуск: {ready}")
    for path in ("/", "/api/settings/hub", "/api/status"):
        call(port, path)
    time.sleep(10)  # окно открывается после сервера
    if process.poll() is not None:
        fail(f"Окно закрылось само, код {process.returncode}")

    # hh работает отдельным процессом того же приложения; кириллица туда и
    # обратно ломалась бы от кодировки Windows.
    worker = subprocess.run(
        [app, "--hh-worker", str(home / "hh"), "counts", "проверка"],
        env=env,
        input="",
        capture_output=True,
        encoding="utf-8",
        timeout=90,
    )
    process.kill()
    lines = worker.stdout.strip().splitlines()
    if not lines or "error" not in json.loads(lines[-1]):
        fail(f"Процесс hh молчит: {worker.stdout}\n{worker.stderr}")
    print("Приложение запускается, окно и процесс hh работают")


if __name__ == "__main__":
    main(sys.argv[1])
