"""Список целевых компаний модуля «Прямой поиск», которым управляет
дашборд (Настройки → Компании). Отдельный файл, а не work_preferences.yaml,
чтобы не переписывать комментарии пользователя в YAML. Компании,
прописанные вручную в direct.companies, тоже учитываются."""

from __future__ import annotations

import json
from pathlib import Path

from backend.outreach.source_registry import SourceRegistry, normalize_domain

COMPANIES_FILE = "direct_companies.json"


def load_companies(data_folder: Path) -> list[dict]:
    path = data_folder / COMPANIES_FILE
    if not path.exists():
        return []
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []


def _company_identity(company: dict) -> tuple:
    ats = str(company.get("ats") or "").strip().lower()
    slug = str(company.get("slug") or "").strip().lower()
    if ats and slug:
        return ("ats", ats, slug)
    domain = normalize_domain(
        company.get("domain") or company.get("website") or ""
    )
    if domain:
        return ("site", domain)
    name = str(company.get("name") or "").strip().lower()
    return ("name", name) if name else ("", id(company))


def all_companies(parameters: dict) -> list[dict]:
    """Ручной список (direct.companies + direct_companies.json) плюс
    активные компании из реестра разведки; одна компания — одна запись."""
    manual = list((parameters.get("direct") or {}).get("companies") or [])
    manual += load_companies(parameters["dataFolder"])
    out = parameters.get("outputFileDirectory")
    discovered: list[dict] = []
    if out:
        try:
            discovered = SourceRegistry(Path(out)).active_companies()
        except OSError:
            discovered = []
    seen: set[tuple] = set()
    result: list[dict] = []
    for company in manual + discovered:
        identity = _company_identity(company)
        if identity in seen:
            continue
        seen.add(identity)
        result.append(company)
    return result
