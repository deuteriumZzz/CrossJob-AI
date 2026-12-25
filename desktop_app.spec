# -*- mode: python ; coding: utf-8 -*-
# Собирает приложение с окном в exe: `pyinstaller desktop_app.spec`.
# one-dir режим (не one-file) — надёжнее для Selenium/webdriver-manager,
# которые сами качают/находят chromedriver рядом с процессом.
#
# PyInstaller не кросс-компилирует — собирать нужно на каждой
# целевой ОС отдельно (macOS-сборка даёт CrossJob-AI.app, Windows —
# CrossJob-AI.exe; результат появляется в dist/).

import sys

from PyInstaller.utils.hooks import collect_all, collect_submodules, copy_metadata

rapidocr_datas, rapidocr_binaries, rapidocr_hiddenimports = collect_all("rapidocr")
pdfium_datas, pdfium_binaries, pdfium_hiddenimports = collect_all("pypdfium2")

a = Analysis(
    ["backend/desktop/__main__.py"],
    pathex=["."],
    binaries=[*rapidocr_binaries, *pdfium_binaries],
    datas=[
        ("frontend", "frontend"),
        ("data_folder_example", "data_folder_example"),
        *rapidocr_datas,
        *pdfium_datas,
        # ponytail: readchar (зависимость inquirer, зависимости
        # консольного меню, которое тянет backend/resume) читает свою
        # версию через importlib.metadata.version(__package__) при
        # импорте — PyInstaller по умолчанию не бандлит .dist-info
        # пакетов, только код, поэтому без этого падает
        # PackageNotFoundError прямо на импорте.
        *copy_metadata("readchar"),
        # Всё, что ResumeFacade/StyleManager грузят по прямому пути
        # (importlib.util.spec_from_file_location для strings.py,
        # обычное чтение файлов для CSS) — PyInstaller не видит такую
        # динамическую загрузку при анализе импортов, поэтому эти
        # директории нужно бандлить явно как data-файлы.
        # Папка целиком: перечисление по одной пропустило
        # plain_cover_letter_prompt*, и письма в сборке не писались.
        ("backend/resume/builder", "backend/resume/builder"),
    ],
    hiddenimports=[
        # ponytail: backend/desktop/window.py передаёт это строкой в
        # uvicorn.Config("backend.api.app:app", ...) — PyInstaller видит
        # только настоящие import-выражения при статическом анализе,
        # строку не видит вообще. Без явного hiddenimport весь
        # backend/api/app.py (и всё, что он тянет — все площадки,
        # LLM-провайдеры) не попадал в сборку, и собранное приложение
        # падало при старте с "Could not import module 'backend.api.app'"
        # ещё до того, как окно вообще открывалось.
        "backend.api.app",
        # hh-воркер: операции пакет импортирует по имени, статический
        # анализ их не видит.
        "backend.platforms.headhunter.worker",
        *collect_submodules("hh_applicant_tool"),
        # numpy 2.x подгружает эти модули из C-расширения
        *collect_submodules("numpy._core"),
        "uvicorn.logging",
        "uvicorn.loops",
        "uvicorn.loops.auto",
        "uvicorn.protocols",
        "uvicorn.protocols.http",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.websockets",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.lifespan",
        "uvicorn.lifespan.on",
        # backend/ai/provider.py импортирует эти провайдеры
        # лениво внутри функций (по выбору пользователя в
        # work_preferences.yaml) — PyInstaller не видит такие импорты
        # при статическом анализе и молча не бандлит их, из-за чего
        # выбранный провайдер падает с ModuleNotFoundError в собранном
        # .app/.exe.
        "langchain_openai",
        "langchain_groq",
        "langchain_google_genai",
        *rapidocr_hiddenimports,
        *pdfium_hiddenimports,
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data)

exe = EXE(
    pyz,
    a.scripts,
    # Windows пишет файлы и вывод в своей кодировке, а не в UTF-8
    [("X utf8", None, "OPTION")],
    exclude_binaries=True,
    name="CrossJob-AI",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    icon="assets/icon/crossjob.ico" if sys.platform == "win32" else None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="CrossJob-AI",
)

if sys.platform == "darwin":
    app = BUNDLE(
        coll,
        name="CrossJob-AI.app",
        icon="assets/icon/crossjob.icns",
        bundle_identifier="ru.crossjob-ai.desktop",
        info_plist={
            "NSHighResolutionCapable": True,
            "LSBackgroundOnly": False,
        },
    )
