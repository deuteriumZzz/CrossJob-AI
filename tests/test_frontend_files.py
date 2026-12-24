"""Страница и её файлы: ничего не потеряно и всё загружается сразу."""

import re
from pathlib import Path

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
PAGE = (FRONTEND / "index.html").read_text(encoding="utf-8")


def test_page_files_exist():
    links = re.findall(r'(?:src|href)="((?!https?:|data:|#)[^"]+)"', PAGE)
    assert links
    assert not [x for x in links if not (FRONTEND / x).is_file()]


def test_every_module_is_preloaded():
    listed = set(re.findall(r'rel="modulepreload" href="([^"]+)"', PAGE))
    modules = {
        path.relative_to(FRONTEND).as_posix()
        for folder in ("applications", "settings")
        for path in (FRONTEND / "js" / folder).rglob("*.js")
    }
    assert listed == modules
