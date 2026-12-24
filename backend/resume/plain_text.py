"""Текстовое резюме: извлечение из PDF, имя кандидата, должности."""

import re
from pathlib import Path
from typing import Optional

import yaml

from backend.core.constants import PLAIN_TEXT_RESUME_YAML, RESUME_PDF
from backend.core.logging import logger
from backend.resume.profile import (
    extract_plain_text_resume,
    infer_positions_from_resume,
)


def ensure_plain_text_resume(parameters: dict, llm_api_key: str) -> Path:
    """plain_text_resume.yaml нужен только трём старым пунктам меню
    (Generate Resume*), поэтому не блокирует запуск всего приложения
    (см. FileManager.REQUIRED_FILES) — генерируется через LLM из
    resume.pdf лениво, при первом обращении к одному из этих
    пунктов, и переиспользуется дальше без повторной генерации."""
    plain_text_resume_file: Path = parameters["plainTextResumeFile"]
    if not plain_text_resume_file.exists() or is_template_resume(
        plain_text_resume_file
    ):
        resume_pdf_path = parameters["dataFolder"] / RESUME_PDF
        if not resume_pdf_path.exists():
            raise FileNotFoundError(
                f"Neither {plain_text_resume_file} nor {resume_pdf_path} "
                "found — need at least one to generate a resume."
            )
        logger.info(
            f"{plain_text_resume_file} not found — extracting it from "
            f"{resume_pdf_path} via LLM."
        )
        plain_text_resume_file.write_text(
            extract_plain_text_resume(resume_pdf_path, llm_api_key),
            encoding="utf-8",
        )
    return plain_text_resume_file


def is_template_resume(path: Path) -> bool:
    """plain_text_resume.yaml — нетронутый пример с «[Your Name]» вместо
    данных (не был сгенерирован из PDF)."""
    try:
        return "[Your Name]" in path.read_text(encoding="utf-8")
    except OSError:
        return False


_NAME_LINE = re.compile(
    r"^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё'’.-]+(?: "
    r"[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё'’.-]+){1,3}$"
)


def candidate_name(parameters: dict, resume_pdf: Optional[Path] = None) -> str:
    """Имя и фамилия для темы и подписи письма. Берём из того же PDF, что
    уходит во вложении (в резюме имя — первая строка), иначе из
    plain_text_resume.yaml, если он не шаблон. Пусто — не нашли."""
    pdf = resume_pdf or parameters["dataFolder"] / RESUME_PDF
    if pdf.exists():
        try:
            from pdfminer.high_level import extract_text

            for line in extract_text(str(pdf), maxpages=1).splitlines()[:5]:
                line = " ".join(line.split())
                if _NAME_LINE.match(line):
                    return line
        except Exception as e:
            logger.warning(f"Не удалось прочитать имя из {pdf.name}: {e}")
    resume_yaml = Path(
        parameters.get("plainTextResumeFile")
        or parameters["dataFolder"] / PLAIN_TEXT_RESUME_YAML
    )
    if resume_yaml.exists() and not is_template_resume(resume_yaml):
        person = (
            yaml.safe_load(resume_yaml.read_text(encoding="utf-8")) or {}
        ).get("personal_information") or {}
        return f"{person.get('name', '')} {person.get('surname', '')}".strip()
    return ""


def generate_positions_from_resume(
    parameters: dict, llm_api_key: str
) -> list[str]:
    """Кнопка "Сгенерировать из резюме" на дашборде — та же логика,
    что автовывод positions при пустом work_preferences.yaml на
    старте CLI (см. main()), но по явному запросу и с возвратом
    результата вызывающему, а не немым присвоением в config."""
    resume_pdf_path: Path = parameters["dataFolder"] / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {parameters['dataFolder']}."
        )
    return infer_positions_from_resume(resume_pdf_path, llm_api_key)
