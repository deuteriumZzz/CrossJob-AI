"""Прогон getmatch: поиск, оценка, отклик."""

import threading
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
from backend.platforms.getmatch.client import GetMatchClient
from backend.platforms.getmatch.source import GetMatchSource
from backend.resume.cover_letter import generate_cover_letter_for_job


@platform_run("getmatch")
def search_getmatch(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """
    Ищет на GetMatch вакансии по work_preferences.yaml. Если
    getmatch.auto_apply — true, откликается кликом на "Откликнуться"
    на странице вакансии (проверено вручную на живом аккаунте с
    заполненным профилем: это один клик, без формы под
    сопроводительное письмо — GetMatch его нигде на сайте не
    запрашивает, письмо от LLM всё равно пишется и попадает в
    историю, просто не отправляется на площадку). Иначе — как раньше,
    каждое совпадение просто пишется как dry-run.
    """
    data_folder: Path = parameters["dataFolder"]
    resume_pdf_path = data_folder / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {data_folder}."
        )

    gm_preferences = parameters.get("getmatch") or {}
    auto_apply = gm_preferences.get("auto_apply", False) is True

    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")

    if is_still_blocked(output_folder, "getmatch"):
        logger.warning("GetMatch is cooling down after a block — skipping.")
        return

    profile_dir = platform_session_dir(output_folder, "getmatch")

    with GetMatchClient(profile_dir) as client:
        client.allow_browser_fallback = (
            gm_preferences.get("allow_browser_fallback", False) is True
        )
        source: JobSource = GetMatchSource(client)
        try:
            jobs = source.search(parameters)
        except PlatformBlockedError as e:
            logger.error(f"GetMatch appears to have blocked us: {e}")
            mark_blocked(output_folder, "getmatch")
            return
        logger.info(f"Found {len(jobs)} matching GetMatch vacancies.")
        if auto_apply and not has_saved_session(profile_dir, ("getmatch.ru",)):
            raise HttpSessionRequired(
                "GetMatch: импортируйте HTTP-сессию перед отправкой откликов."
            )
        already_seen = sum(
            1 for job in jobs if applied_log.already_applied(job)
        )
        run_start = datetime.now().astimezone()

        sent_count = 0
        job_max_applications = effective_max_applications(
            parameters, "getmatch"
        )
        daily_limit = randomized_daily_limit(
            effective_daily_limit(parameters, "getmatch")
        )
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
            if (
                auto_apply
                and applied_log.applied_today_count("getmatch") >= daily_limit
            ):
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
                except (SessionExpired, HttpSessionRequired) as e:
                    logger.warning(
                        f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена."
                    )
                    break
                except SubmissionUncertain as e:
                    logger.warning(
                        f"GetMatch: проверьте статус отклика {job.link}: {e}"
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
                    logger.warning(f"GetMatch заблокирован: {e}")
                    mark_blocked(output_folder, "getmatch")
                    break
                except Exception as e:
                    logger.exception(
                        f"GetMatch apply form crashed for {job.role} at "
                        f"{job.company} ({job.link}) — skipping without "
                        f"recording so a future run retries it: {e}"
                    )
                    continue
                if applied:
                    status: Literal["applied", "dry_run"] = "applied"
                    logger.info(
                        f"Applied to {job.role} at {job.company} ({job.link})"
                    )
                else:
                    logger.warning(
                        f"GetMatch: отклик не отправлен на {job.link}."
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
            "getmatch",
            applied_log,
            len(jobs),
            already_seen,
            run_start,
            parameters,
        )
