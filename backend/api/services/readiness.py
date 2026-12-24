"""Готовность площадок: ключи, вход, резюме."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from backend.core.constants import RESUME_PDF, RESUME_PDF_LINKEDIN

# Те же поля, что main.py уже требует при старте каждого источника
# (см. "Missing X.client_id/client_secret in secrets.yaml" и
# аналогичные ConfigError) — источник правды тот же, просто здесь
# это заранее показывается в дашборде, а не падает при запуске.
# None — источнику вообще не нужны секреты (скрейпинг без аккаунта,
# либо вход целиком вручную в открывшемся браузере — как headhunter,
# см. HeadHunterSession).
_CREDENTIAL_REQUIREMENTS: dict = {
    "headhunter": None,
    "geekjob": None,
    "telegram": ("api_id", "api_hash"),
    "getmatch": ("email",),
    "linkedin": None,
    "habr_career": None,
    "avito": None,
}
# Площадки, где резюме уже есть прямо в личном кабинете (getmatch
# и т.д.) не требуют локального PDF для отклика — только
# HeadHunter и LinkedIn реально читают файл из data_folder перед
# откликом (см. RESUME_PDF/RESUME_PDF_LINKEDIN в main.py). Заявлять
# "резюме не найдено" для остальных площадок было бы ложной тревогой.
RESUME_FILENAME_BY_SOURCE = {
    "headhunter": RESUME_PDF,
    "linkedin": RESUME_PDF_LINKEDIN,
}


def _resume_readiness(data_folder: Path, source: str) -> Optional[dict]:
    filename = RESUME_FILENAME_BY_SOURCE.get(source)
    if filename is None:
        return None
    if (data_folder / filename).exists():
        return {"ready": True, "filename": filename}
    # LinkedIn молча падает назад на resume.pdf
    # (см. соответствующие search_and_apply_* в main.py) — не ложная
    # тревога, если общий файл всё же есть, просто предупреждаем про
    # язык/локацию.
    if source == "linkedin" and (data_folder / RESUME_PDF).exists():
        return {
            "ready": True,
            "filename": RESUME_PDF,
            "warning": (
                f"{RESUME_PDF_LINKEDIN} не найден — используется общий "
                f"{RESUME_PDF} (проверьте язык/локацию для международных "
                "вакансий)."
            ),
        }
    return {"ready": False, "filename": filename}


def readiness(secrets: dict, data_folder: Path, source: str) -> dict:
    required = _CREDENTIAL_REQUIREMENTS.get(source)
    missing: list[str] = []
    if required is not None:
        block = secrets.get(source) or {}
        missing = [field for field in required if not block.get(field)]

    resume = _resume_readiness(data_folder, source)
    ready = not missing and (resume is None or resume["ready"])
    if resume is not None and not resume["ready"]:
        missing = [*missing, f"{resume['filename']} в data_folder"]
    return {"ready": ready, "missing": missing, "resume": resume}
