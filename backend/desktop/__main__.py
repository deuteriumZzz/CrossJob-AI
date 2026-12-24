"""Точка входа приложения с окном: `python -m backend.desktop`.

Автозапуск и PyInstaller запускают этот файл по пути, поэтому корень
проекта добавляется в sys.path вручную, а папка с данными ищется
относительно него."""

import multiprocessing
import os
import sys
from pathlib import Path

if not getattr(sys, "frozen", False):
    ROOT = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(ROOT))
    os.chdir(ROOT)

if __name__ == "__main__":
    # Chrome для LinkedIn и Авито поднимает служебный процесс multiprocessing,
    # а в собранном приложении он запускает этот же файл. Без freeze_support
    # вместо него открывалось второе окно CrossJob.
    multiprocessing.freeze_support()

    # У оконного .exe нет консоли: stdout и stderr там None, и сервер падал
    # на настройке журнала.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

    # Собранное приложение запускает само себя как hh-воркер на каждый
    # запрос к hh: окно и сервер ему не нужны.
    if sys.argv[1:2] == ["--hh-worker"]:
        from backend.platforms.headhunter.worker import main as hh_worker

        hh_worker(sys.argv[2:])
    else:
        from backend.desktop.window import main

        main()
