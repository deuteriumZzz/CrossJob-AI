"""Прогон Авито: поиск, оценка, отклик."""

import threading
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

from backend.core.constants import RESUME_PDF
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog
from backend.jobs.blacklist import passes_blacklists
from backend.jobs.fit_scoring import classify_fit, not_scored, score_job_fit
from backend.jobs.limits import (
    effective_daily_limit,
    effective_max_applications,
    job_min_score,
    job_salary_expectations,
    job_suitability_score,
    total_daily_limit_reached,
)
from backend.jobs.run_summary import log_funnel_summary
from backend.jobs.source import JobSource
from backend.platforms.avito.apply import apply_to_job as apply_to_avito_job
from backend.platforms.avito.apply import send_letter
from backend.platforms.avito.auth import AvitoSession
from backend.platforms.avito.source import AvitoSource
from backend.platforms.avito.vacancy import read_vacancy
from backend.platforms.common.apply_pacing import (
    randomized_daily_limit,
    wait_before_apply,
)
from backend.platforms.common.block_detection import (
    PlatformBlockedError,
    is_still_blocked,
    mark_blocked,
)
from backend.platforms.common.http_session import (
    HttpSessionRequired,
    SessionExpired,
    SubmissionUncertain,
)
from backend.platforms.common.settings import platform_run
from backend.resume.cover_letter import generate_cover_letter_for_job


def letter_delivered(driver, letter: str) -> bool:
    """Отклик уже ушёл — сбой в чате не должен потерять запись о нём."""
    try:
        return send_letter(driver, letter)
    except Exception as e:
        logger.warning(f"Avito: ошибка при отправке письма в чат: {e}")
        return False


@platform_run("avito")
def search_and_apply_avito(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """Ищет вакансии на avito.ru среди объявлений с откликом через резюме.
    Если avito.auto_apply включён, пробует отправить отклик через браузер.
    Отправка требует проверки на живом аккаунте.

    Детальная страница вакансии
    отдаёт "Доступ ограничен: проверка безопасности" без реального
    браузерного отпечатка (см. docstring init_avito_browser), поэтому
    саму кнопку отклика увидеть было нечем.

    Фоновый браузер использует постоянный профиль AvitoSession.
    При истечении сессии требуется отдельный ручной вход через
    scripts.browser_login. Один Chrome-процесс переиспользуется
    на весь прогон (поиск + все отклики).

    auto_apply: false по умолчанию независимо от того, что в итоге
    стоит в work_preferences.yaml — первый запуск всегда dry-run,
    смотрите лог "Found N matching avito.ru vacancies" и при 0
    результатах пришлите разработчику разметку страницы для правки
    селекторов, прежде чем включать auto_apply.
    """
    data_folder: Path = parameters["dataFolder"]
    resume_pdf_path = data_folder / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {data_folder}."
        )

    av_preferences = parameters.get("avito") or {}
    auto_apply = av_preferences.get("auto_apply", False) is True

    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")

    if is_still_blocked(output_folder, "avito"):
        logger.warning("avito.ru is cooling down after a block — skipping.")
        return

    if av_preferences.get("allow_browser_fallback", True) is not True:
        raise RuntimeError("Avito: HTTP-поиск и отправка пока недоступны")
    session = AvitoSession(output_folder / ".chrome_profile_avito")
    try:
        # Поиск (/all/vakansii) работает анонимно — вход нужен только
        # для самого отклика, поэтому на dry-run не запрашивается.
        # warm_up() всё равно заходит на главную первой — реальный
        # прогон 2026-09-29 показал блокировку при прямом заходе на
        # глубокий поисковый URL с чистого профиля без этого.
        if auto_apply:
            session.ensure_logged_in(parameters)
        else:
            session.warm_up()
        source: JobSource = AvitoSource(session.driver, session.fresh)
        try:
            jobs = source.search(parameters)
        except PlatformBlockedError as e:
            logger.error(f"avito.ru appears to have blocked us: {e}")
            mark_blocked(output_folder, "avito")
            return
        logger.info(f"Found {len(jobs)} matching avito.ru vacancies.")
        already_seen = sum(
            1 for job in jobs if applied_log.already_applied(job)
        )
        run_start = datetime.now().astimezone()

        sent_count = 0
        job_max_applications = effective_max_applications(parameters, "avito")
        daily_limit = randomized_daily_limit(
            effective_daily_limit(parameters, "avito")
        )

        def rate(job):
            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=job_salary_expectations(parameters),
            )
            if not_scored(fit):
                return None, ""
            tier = classify_fit(
                fit.score,
                job_min_score(parameters),
                job_suitability_score(parameters),
            )
            return fit, tier

        for job in jobs:
            if stop_event is not None and stop_event.is_set():
                logger.info(
                    "Stop requested — прерываю перед следующей вакансией."
                )
                break
            if sent_count >= job_max_applications:
                logger.info(
                    f"Reached JOB_MAX_APPLICATIONS "
                    f"({job_max_applications}) for this run."
                )
                break
            if total_daily_limit_reached(parameters, applied_log):
                break
            if applied_log.already_applied(job):
                continue
            if (
                auto_apply
                and parameters.get("apply_once_at_company")
                and applied_log.already_applied_to_company(job)
            ):
                logger.info(
                    f"Skipping {job.role} at {job.company}: "
                    "already applied to this company."
                )
                continue
            if (
                auto_apply
                and applied_log.applied_today_count("avito") >= daily_limit
            ):
                logger.info(
                    f"Reached daily application limit ({daily_limit}) "
                    "for avito.ru today."
                )
                break

            fit, tier = rate(job)
            if fit is None:
                continue
            if tier != "skip":
                # В карточке только начало текста: 24.12 вакансия с личными
                # встречами в другом городе получила 9/10, целиком — 6/10.
                try:
                    job.description = read_vacancy(session.fresh(), job.link)
                except PlatformBlockedError as e:
                    logger.warning(f"Avito заблокирован: {e}")
                    mark_blocked(output_folder, "avito")
                    break
                except Exception as e:
                    logger.warning(
                        f"Avito: не прочитал вакансию {job.link}, вернусь "
                        f"к ней в следующий раз: {e}"
                    )
                    continue
                if not passes_blacklists(job, parameters):
                    continue
                fit, tier = rate(job)
                if fit is None:
                    continue
            if tier == "skip":
                logger.info(
                    f"Skipping {job.role} at {job.company}: fit score "
                    f"{fit.score}/10 below minimum."
                )
                applied_log.record(
                    job, "", "", "skipped_low_fit", fit.score, fit.gaps
                )
                continue
            if tier == "weak":
                logger.info(
                    f"{job.role} at {job.company}: weak fit "
                    f"({fit.score}/10, gaps: {', '.join(fit.gaps)})."
                )

            try:
                cover_letter = generate_cover_letter_for_job(
                    resume_pdf_path, job, llm_api_key
                )
            except Exception as e:
                logger.exception(
                    f"Failed to generate cover letter for {job.role} at "
                    f"{job.company}, skipping this vacancy: {e}"
                )
                continue

            if auto_apply:
                wait_before_apply()
                try:
                    driver = session.fresh()
                    applied = apply_to_avito_job(driver, job.link)
                except (SessionExpired, HttpSessionRequired) as e:
                    logger.warning(
                        f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена."
                    )
                    break
                except SubmissionUncertain as e:
                    logger.warning(
                        f"Avito: проверьте статус отклика {job.link}: {e}"
                    )
                    applied_log.record(
                        job,
                        cover_letter,
                        "",
                        "submission_uncertain",
                        fit.score,
                        [str(e)],
                    )
                    continue
                except PlatformBlockedError as e:
                    logger.warning(f"Avito заблокирован: {e}")
                    mark_blocked(output_folder, "avito")
                    break
                except Exception as e:
                    logger.exception(
                        f"avito apply form crashed for {job.role} at "
                        f"{job.company} ({job.link}) — skipping without "
                        f"recording so a future run retries it: {e}"
                    )
                    continue
                if applied:
                    status: Literal["applied", "dry_run"] = "applied"
                    logger.info(
                        f"Applied to {job.role} at {job.company} "
                        f"({job.link})"
                    )
                    if not letter_delivered(driver, cover_letter):
                        logger.warning(
                            "Avito: отклик ушёл, но письмо в чат не "
                            f"подтвердилось — проверьте чат: {job.link}"
                        )
                        cover_letter = ""
                else:
                    logger.warning(
                        f"Avito: отклик не отправлен на {job.link}."
                    )
                    continue
            else:
                status = "dry_run"
                logger.info(
                    f"[manual apply needed] {job.role} at {job.company} "
                    f"({job.link})"
                )

            applied_log.record(
                job,
                cover_letter,
                resume_id="",
                status=status,
                score=fit.score,
                gaps=fit.gaps,
            )
            sent_count += 1

        log_funnel_summary(
            "avito",
            applied_log,
            len(jobs),
            already_seen,
            run_start,
            parameters,
        )
    finally:
        session.quit()
