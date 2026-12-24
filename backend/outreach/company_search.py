"""Сбор компаний с вакансиями на их сайтах и поиск адресов."""

import json
import threading
from pathlib import Path
from typing import Optional

from backend.contacts.address_extraction import extract_emails
from backend.contacts.contact_book import ContactBook
from backend.core.config_validator import ConfigValidator
from backend.core.constants import RESUME_PDF, RESUME_PDF_LINKEDIN
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog
from backend.jobs.fit_scoring import classify_fit, not_scored, score_job_fit
from backend.jobs.limits import (
    effective_max_applications,
    job_min_score,
    job_suitability_score,
)
from backend.outreach.companies import all_companies
from backend.outreach.dossier import candidate_websites, collect_dossier
from backend.outreach.source import DirectSource


def search_direct(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """Канал «Сайты компаний» (direct: в work_preferences.yaml) — сборщик
    для Базы. Берёт вакансии с сайтов компаний (Greenhouse/Lever/Ashby/
    Workable), We Work Remotely и HN «Who is hiring»; подходящие по резюме
    кладёт в Базу компанией с вакансией и контактом HR: email из текста
    вакансии, иначе со страниц сайта компании, иначе из Hunter (если есть
    ключ). Писем тут не пишет — письмо один раз готовит «Рассылка» по
    промту пользователя. Слабые совпадения пишутся в applied_log как
    skipped_low_fit, чтобы не оценивать их повторно."""
    config = parameters.get("direct") or {}
    data_folder: Path = parameters["dataFolder"]
    resume_pdf_path = data_folder / RESUME_PDF_LINKEDIN
    if not resume_pdf_path.exists():
        resume_pdf_path = data_folder / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(f"Resume PDF not found in {data_folder}.")

    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    book = ContactBook(output_folder)
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    hunter_key = secrets.get("hunter_api_key") or ""

    jobs = DirectSource().search(
        {
            **parameters,
            "direct": {**config, "companies": all_companies(parameters)},
        }
    )
    logger.info(f"Found {len(jobs)} matching direct vacancies.")
    in_book = {
        v["link"] for card in book.all().values() for v in card["vacancies"]
    }
    job_max_applications = effective_max_applications(parameters, "direct")
    added = with_email = processed = 0
    for job in jobs:
        if stop_event is not None and stop_event.is_set():
            break
        if processed >= job_max_applications:
            break
        if job.link in in_book or applied_log.already_applied(job):
            continue
        processed += 1
        fit = score_job_fit(resume_pdf_path, job, llm_api_key)
        if not_scored(fit):
            continue
        tier = classify_fit(
            fit.score,
            job_min_score(parameters),
            job_suitability_score(parameters),
        )
        if tier == "skip":
            applied_log.record(
                job, "", "", "skipped_low_fit", fit.score, fit.gaps
            )
            continue

        vacancy = {
            "title": job.role,
            "link": job.link,
            "source": "direct",
            "text": job.description[:4000],
            "score": fit.score,
        }
        contacts = [
            {
                "kind": "email",
                "value": email,
                "source": (
                    "Работа России: вакансия"
                    if job.external_id.startswith("trudvsem-")
                    else "Сайты компаний: текст вакансии"
                ),
                "source_url": job.link,
            }
            for email in extract_emails(job.description)
        ]
        if not contacts:
            try:
                found = collect_dossier(
                    {"website": job.company_url, "vacancies": [vacancy]},
                    hunter_key,
                )["contacts"]
            except Exception as e:
                logger.warning(f"Сайты компаний: контакты {job.company}: {e}")
                found = []
            contacts = [
                {**c, "source": f"Сайты компаний: {c['source']}"}
                for c in found
                if c["kind"] == "email"
            ]
        book.add(
            job.company, contacts, vacancy=vacancy, website=job.company_url
        )
        in_book.add(job.link)
        added += 1
        with_email += bool(contacts)
        logger.info(
            f"[в Базу] {job.role} at {job.company}"
            + (
                f" — {contacts[0]['value']}"
                if contacts
                else " — email не найден"
            )
        )


DOSSIER_TRIED_FILE = "dossier_tried.json"


def fill_missing_emails(parameters: dict, limit: int = 10) -> int:
    """Компании Базы без почты: ищем адрес на их сайте (страницы «Контакты»,
    «Карьера») и в Hunter — по разу на компанию, не больше limit за заход.
    Сайт — из домена почты и ссылок в тексте вакансии; нет ни того, ни
    другого — пропускаем. Только HTTP, без браузера. Сколько нашли."""
    output_folder: Path = parameters["outputFileDirectory"]
    book = ContactBook(output_folder)
    tried_path = output_folder / DOSSIER_TRIED_FILE
    tried = (
        set(json.loads(tried_path.read_text(encoding="utf-8")))
        if tried_path.exists()
        else set()
    )
    hunter_key = (
        ConfigValidator.load_yaml(parameters["secretsFile"]).get(
            "hunter_api_key"
        )
        or ""
    )
    found = done = 0
    for key, card in book.all().items():
        if done >= limit:
            break
        if (
            key in tried
            or not card.get("company")
            or any(c["kind"] == "email" for c in card.get("contacts", []))
        ):
            continue
        if not candidate_websites(card):
            continue
        tried.add(key)
        done += 1
        try:
            dossier = collect_dossier(card, hunter_key)
        except (
            Exception
        ) as e:  # noqa: BLE001 — сайт не ответил: следующая компания
            logger.warning(f"Почта с сайта {card['company']}: {e}")
            continue
        emails = [
            {**c, "source": f"Сайт компании: {c.get('source', '')}"}
            for c in dossier["contacts"]
            if c["kind"] == "email"
        ]
        if emails:
            book.add(card["company"], emails, website=dossier["website"])
            found += 1
    tried_path.write_text(
        json.dumps(sorted(tried), ensure_ascii=False), encoding="utf-8"
    )
    return found
