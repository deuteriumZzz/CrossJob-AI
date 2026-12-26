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


def test_resume_module_owns_resume_and_settings_have_no_resume_blocks():
    assert "js/resume/resume.js" in PAGE
    assert "css/resume.css" in PAGE
    assert not (FRONTEND / "js/settings/resumes.js").exists()
    settings = "\n".join(
        path.read_text(encoding="utf-8")
        for path in (FRONTEND / "js/settings").rglob("*.js")
    )
    assert "card-resume" not in settings
    assert "getElementById('resume')" not in settings
    # внутренний id SVG в сцене Хабр Карьеры не должен перекрывать экран #resume
    assert 'id="resume"' not in (
        FRONTEND / "js/home/stages/habr.js"
    ).read_text(encoding="utf-8")
