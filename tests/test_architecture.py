"""Пакеты backend зависят только от тех, что стоят раньше в списке."""

import ast
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1] / "backend"
LAYERS = [
    "core",
    "browser",
    "ai",
    "contacts",
    "jobs",
    "resume",
    "interview",
    "platforms",
    "outreach",
    "sources",
    "scheduling",
    "api",
    "cli",
    "desktop",
]


def test_packages_depend_only_on_lower_layers():
    wrong = []
    for path in BACKEND.glob("*/**/*.py"):
        layer = LAYERS.index(path.relative_to(BACKEND).parts[0])
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.ImportFrom) and (
                node.module or ""
            ).startswith("backend."):
                if LAYERS.index(node.module.split(".")[1]) > layer:
                    wrong.append(
                        f"{path.relative_to(BACKEND)} -> {node.module}"
                    )
    assert not wrong, wrong
