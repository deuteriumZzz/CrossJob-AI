"""Прогон Хабр Карьеры: поиск, оценка, отклик."""

import threading
from contextlib import nullcontext
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

from backend.core.constants import RESUME_PDF
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog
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
    has_saved_session,
    platform_session_dir,
)
from backend.platforms.common.settings import platform_run
from backend.platforms.habr_career.client import HabrCareerClient
from backend.platforms.habr_career.source import HabrCareerSource
from backend.resume.cover_letter import generate_cover_letter_for_job


@platform_run("habr_career")
def search_and_apply_habr_career(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """
    Ищет вакансии на career.habr.com (positions из work_preferences.yaml
    ищутся через ?q= — свободный текстовый поиск) и, если
    habr_career.auto_apply выставлен в true, кликает
    "Откликнуться" — для вошедшего пользователя это мгновенная отправка
    одним кликом (подтверждено на живом аккаунте 2026-08-28, см.
    docstring HabrCareerClient.apply). Сопроводительное письмо в саму
    форму отклика не входит, но сразу после отправки дописывается
    отдельным шагом через "Посмотреть отклик" → "Редактировать" (см.
    HabrCareerClient._attach_cover_letter, подтверждено вживую
    2026-09-18) — best-effort, неудача этого шага не отменяет уже
    отправленный отклик.

    Официального API для личных ботов у Хабра нет (доступ — по ручному
    одобрению, не для этого сценария) — вход вручную в открывшемся
    браузере (auth.py, единый аккаунт Хабра, включая Google —
    бот никогда не создаёт аккаунт и не подставляет пароль сам). Один
    Chrome-процесс переиспользуется на все отклики за прогон (см.
    HabrCareerClient как контекстный менеджер), а не открывается заново
    на каждую вакансию.

    auto_apply: false по умолчанию независимо от того, что в итоге
    стоит в work_preferences.yaml — первый запуск всегда dry-run.
    """
    data_folder: Path = parameters["dataFolder"]
    resume_pdf_path = data_folder / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {data_folder}."
        )

    hc_preferences = parameters.get("habr_career") or {}
    auto_apply = hc_preferences.get("auto_apply", False) is True

    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")

    if is_still_blocked(output_folder, "habr_career"):
        logger.warning(
            "career.habr.com is cooling down after a block — skipping."
        )
        return

    profile_dir = platform_session_dir(output_folder, "habr_career")
    client = HabrCareerClient(profile_dir=profile_dir)
    client.allow_browser_fallback = (
        hc_preferences.get("allow_browser_fallback", False) is True
    )
    source: JobSource = HabrCareerSource(client)
    try:
        jobs = source.search(parameters)
    except PlatformBlockedError as e:
        logger.error(f"career.habr.com appears to have blocked us: {e}")
        mark_blocked(output_folder, "habr_career")
        return
    logger.info(f"Found {len(jobs)} matching career.habr.com vacancies.")
    already_seen = sum(1 for job in jobs if applied_log.already_applied(job))
    run_start = datetime.now().astimezone()

    if auto_apply and not has_saved_session(
        profile_dir, ("career.habr.com", "habr.com")
    ):
        raise HttpSessionRequired(
            "Habr: импортируйте HTTP-сессию перед отправкой откликов."
        )

    sent_count = 0
    job_max_applications = effective_max_applications(
        parameters, "habr_career"
    )
    daily_limit = randomized_daily_limit(
        effective_daily_limit(parameters, "habr_career")
    )
    # Один Chrome-процесс на все клики "Откликнуться" за прогон вместо
    # открытия/закрытия браузера на каждую вакансию — client.apply()
    # ниже просто переходит на следующую страницу тем же окном.
    with client if auto_apply else nullcontext():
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
                and applied_log.applied_today_count("habr_career")
                >= daily_limit
            ):
                logger.info(
                    f"Reached daily application limit ({daily_limit}) "
                    "for career.habr.com today."
                )
                break

            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=job_salary_expectations(parameters),
            )
            if not_scored(fit):
                continue
            tier = classify_fit(
                fit.score,
                job_min_score(parameters),
                job_suitability_score(parameters),
            )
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
                    applied = client.apply(job.link, cover_letter)
                    # В журнал — только реально приложенное письмо: раньше
                    # писалось сгенерированное, хотя до Хабра оно не дошло.
                    if applied and not client.letter_attached:
                        cover_letter = ""
                except (SessionExpired, HttpSessionRequired) as e:
                    logger.warning(
                        f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена."
                    )
                    break
                except SubmissionUncertain as e:
                    logger.warning(
                        f"Habr: проверьте статус отклика {job.link}: {e}"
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
                    logger.warning(f"Habr заблокирован: {e}")
                    mark_blocked(output_folder, "habr_career")
                    break
                except Exception as e:
                    logger.exception(
                        f"habr.career apply form crashed for {job.role} at "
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
                else:
                    logger.warning(f"Habr: отклик не отправлен на {job.link}.")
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
        "habr_career",
        applied_log,
        len(jobs),
        already_seen,
        run_start,
        parameters,
    )
