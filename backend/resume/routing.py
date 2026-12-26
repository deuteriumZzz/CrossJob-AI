"""Language-aware resume selection for Gmail, Telegram and forms.

The fixed root PDFs (Russian and English) are the defaults for every channel.
``resume_routing`` in work_preferences.yaml points each route at the named copy
in ``data_folder/telegram``.  Other PDFs there are spare sheets of the «Резюме»
screen: they are never sent until the user makes one of them the main resume.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal, Optional

from backend.core.constants import RESUME_PDF, RESUME_PDF_LINKEDIN

# анкеты идут по маршруту писем: то же резюме на том же языке
ResumeChannel = Literal["email", "telegram"]
ROUTE_KEYS = (
    "email_ru",
    "email_en",
    "telegram_ru",
    "telegram_en",
)


def available_resumes(parameters: dict) -> list[dict]:
    """Every stored PDF with its safe relative name."""
    data_folder = Path(parameters["dataFolder"]).resolve()
    paths = [data_folder / RESUME_PDF, data_folder / RESUME_PDF_LINKEDIN]
    telegram_folder = data_folder / "telegram"
    if telegram_folder.exists():
        paths.extend(sorted(telegram_folder.glob("*.pdf")))
    result = []
    for path in paths:
        if not path.is_file():
            continue
        resolved = path.resolve()
        try:
            relative = resolved.relative_to(data_folder)
        except ValueError:
            continue
        result.append(
            {
                "value": relative.as_posix(),
                "name": path.name,
                "size": path.stat().st_size,
            }
        )
    return result


def _safe_configured_path(parameters: dict, value: object) -> Optional[Path]:
    if not isinstance(value, str) or not value.strip():
        return None
    data_folder = Path(parameters["dataFolder"]).resolve()
    candidate = (data_folder / value).resolve()
    try:
        candidate.relative_to(data_folder)
    except ValueError:
        return None
    if candidate.suffix.lower() != ".pdf" or not candidate.is_file():
        return None
    return candidate


def resolve_resume(
    parameters: dict, channel: ResumeChannel, russian: bool
) -> Optional[Path]:
    """Resolve one of ROUTE_KEYS safely."""
    key = f"{channel}_{'ru' if russian else 'en'}"
    if key not in ROUTE_KEYS:
        raise ValueError(f"Unknown resume route: {key}")
    configured = _safe_configured_path(
        parameters, (parameters.get("resume_routing") or {}).get(key)
    )
    if configured is not None:
        return configured
    data_folder = Path(parameters["dataFolder"])
    both = [data_folder / RESUME_PDF, data_folder / RESUME_PDF_LINKEDIN]
    ordered = both if russian else both[::-1]
    return next((p for p in ordered if p.is_file()), None)


def resume_relative_name(parameters: dict, path: Optional[Path]) -> str:
    """Convert a selected PDF to a safe path relative to data_folder."""
    if path is None:
        return ""
    data_folder = Path(parameters["dataFolder"]).resolve()
    candidate = Path(path).resolve()
    try:
        relative = candidate.relative_to(data_folder)
    except ValueError:
        return ""
    return relative.as_posix() if candidate.suffix.lower() == ".pdf" else ""


def resolve_resume_name(parameters: dict, value: object) -> Optional[Path]:
    """Resolve an already stored relative name without permitting traversal."""
    return _safe_configured_path(parameters, value)
