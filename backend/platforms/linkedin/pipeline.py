"""Прогон LinkedIn: поиск, оценка, Easy Apply."""

import threading
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

from pdfminer.high_level import extract_text as extract_pdf_text
from selenium.common.exceptions import WebDriverException

from backend.core.logging import logger
from backend.jobs.applied_log import EASY_APPLY_MAX_ATTEMPTS, AppliedLog
from backend.jobs.filters import text_breaks_filters, work_formats
from backend.jobs.fit_scoring import classify_fit, not_scored, score_job_fit
from backend.jobs.job import Job
from backend.jobs.limits import (
    effective_linkedin_daily_limit,
    effective_max_applications,
    job_min_score,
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
    mark_blocked,
)
from backend.platforms.common.http_session import (
    HttpSessionRequired,
    SessionExpired,
    SubmissionUncertain,
)
from backend.platforms.common.settings import platform_run
from backend.platforms.headhunter import candidate_profile
from backend.platforms.linkedin.auth import LinkedInSession
from backend.platforms.linkedin.easy_apply import (
    log_failure as log_easy_apply_failure,
)
from backend.platforms.linkedin.easy_apply import (
    open_job,
    run_easy_apply,
)
from backend.platforms.linkedin.form_agent import LinkedInFormAgent
from backend.platforms.linkedin.form_memory import FormMemory, save_form
from backend.platforms.linkedin.source import LinkedInSource
from backend.resume.cover_letter import generate_cover_letter_for_job
from backend.resume.routing import resolve_resume
from backend.resume.schemas.job_application_profile import (
    JobApplicationProfile,
)


def _record_easy_apply_failure(
    parameters: dict,
    applied_log: AppliedLog,
    job: Job,
    fit,
    reason: str,
) -> None:
    """Сбой формы Easy Apply — не приговор вакансии: запись получает
    счётчик попыток и повторится позже (см. AppliedLog.
    record_easy_apply_failure). Окончательная неудача — сообщение в
    Telegram со ссылкой, чтобы вакансию можно было доделать руками, а
    не терять молча."""
    attempt = applied_log.record_easy_apply_failure(
        job, fit.score, fit.gaps, reason
    )
    if attempt >= EASY_APPLY_MAX_ATTEMPTS:
        pass


@platform_run("linkedin")
def search_and_apply_linkedin(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """
    Ищет вакансии LinkedIn Easy Apply и, если linkedin.auto_apply
    выставлен в true, откликается через многошаговую модалку —
    отвечая на отборочные вопросы через LLM на основе
    job_application_profile.yaml и резюме, прикладывая
    английское резюме из «Мои резюме». Вход в аккаунт — вручную в открывшемся
    браузере (LinkedInSession), как и у остальных площадок проекта.
    Селекторы модалки Easy Apply (см. докстринг
    backend/platforms/linkedin/easy_apply.py) сверены на живой
    залогиненной сессии 2026-08-23 — нераспознанное поле анкеты
    по-прежнему просто пропускает эту вакансию, а не гадает, но это
    уже подстраховка от будущих изменений разметки LinkedIn, а не
    заведомо неподтверждённый код. Отдельного поля под PDF
    сопроводительного письма в форме Easy Apply нет вообще
    (подтверждено на реальной 5-шаговой форме) — cover_letter ниже
    только пишется в историю (applied_log), никуда не прикладывается.
    auto_apply: false по умолчанию независимо от того, что в итоге
    стоит в work_preferences.yaml — первый запуск всегда dry-run,
    чтобы проверить сгенерированные ответы до того, как что-то
    реально уйдёт — включайте true только после просмотра dry-run.
    """
    data_folder: Path = parameters["dataFolder"]
    # «Английское» из «Мои резюме» — под именем, которое видно в настройках
    resume_pdf_path = resolve_resume(parameters, "email", russian=False)
    if resume_pdf_path is None:
        raise FileNotFoundError(
            "Резюме не найдено — загрузите английское в «Мои резюме»."
        )
    logger.info(f"LinkedIn: резюме из настроек — {resume_pdf_path.name}")

    profile_path = data_folder / "job_application_profile.yaml"
    if not profile_path.exists():
        raise FileNotFoundError(
            f"job_application_profile.yaml not found: {profile_path}. "
            "Required for LinkedIn's screening questions "
            "(see data_folder_example/)."
        )
    profile = JobApplicationProfile(profile_path.read_text(encoding="utf-8"))

    li_preferences = parameters.get("linkedin") or {}
    auto_apply = li_preferences.get("auto_apply", False) is True

    output_folder: Path = parameters["outputFileDirectory"]
    session = None
    applied_log = AppliedLog(output_folder / "applied_log.json")

    try:
        source: JobSource = LinkedInSource(None)
        jobs = source.search(parameters)
        logger.info(f"Found {len(jobs)} matching LinkedIn Easy Apply jobs.")
        if li_preferences.get("allow_browser_fallback", True) is not True:
            if auto_apply:
                from backend.platforms.linkedin.http_apply import (
                    LinkedInHTTPApplyUnavailable,
                )

                raise LinkedInHTTPApplyUnavailable(
                    "LinkedIn: HTTP Easy Apply пока недоступен"
                )
            logger.info("LinkedIn: поиск завершён без запуска браузера.")
            return
        already_seen = sum(
            1 for job in jobs if applied_log.already_applied(job)
        )
        run_start = datetime.now().astimezone()

        resume_text = extract_pdf_text(str(resume_pdf_path))
        hh_folder = data_folder / "hh"  # анкета о себе и ответы человека
        salary = candidate_profile.salary_abroad(data_folder)
        # стаж в профессии по резюме («1 год 10 мес.»), его же видит hh
        months = candidate_profile.parse_months(
            candidate_profile.load_profile(hh_folder).get("years", "")
        )
        profile.salary_expectations.salary_range_usd = salary
        profile_text = f"{profile}{candidate_profile.profile_text(hh_folder, abroad=True)}"
        # опыт с ИИ-инструментами вы указали там, в резюме его может не быть
        if bonus := (parameters.get("telegram") or {}).get("role_bonus"):
            profile_text += f"\n- Ещё о себе: {bonus}"
        daily_limit = randomized_daily_limit(
            effective_linkedin_daily_limit(parameters)
        )
        sent_count = 0
        no_modal_in_a_row = 0
        empty_description_in_a_row = 0
        job_max_applications = effective_max_applications(
            parameters, "linkedin"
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
            if applied_log.already_applied(job):
                continue
            if (
                auto_apply
                and parameters.get("apply_once_at_company")
                and applied_log.already_applied_to_company(job)
            ):
                logger.info(
                    f"Skipping {job.company} - already applied "
                    f"there (apply_once_at_company)."
                )
                continue
            if (
                auto_apply
                and applied_log.applied_today_count("linkedin") >= daily_limit
            ):
                logger.info(
                    f"Reached daily application limit ({daily_limit}) "
                    "for LinkedIn today."
                )
                break

            if not job.description.strip():
                # Описание не пришло (сайт ограничивает сессию): оценка по
                # одному названию вслепую = случайный отклик. Не оцениваем и
                # не записываем (вернёмся позже); три подряд — стоп хода.
                empty_description_in_a_row += 1
                logger.warning(
                    f"LinkedIn: у вакансии {job.link} нет описания — "
                    "пропускаю без оценки."
                )
                if empty_description_in_a_row >= 3:
                    logger.warning(
                        "LinkedIn не отдаёт описания вакансий 3 раза подряд "
                        "— останавливаю ход, попробую позже."
                    )
                    break
                continue
            empty_description_in_a_row = 0
            # Прямо написано «офис» или опыта просят много больше — нейросеть не тратим
            why = text_breaks_filters(job.description, parameters, months)
            if why:
                logger.info(f"Skipping {job.role} at {job.company}: {why}")
                applied_log.record(job, "", "", "skipped_low_fit", None, [why])
                continue
            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=(
                    f"{salary} USD per year" if salary else ""
                ),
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
                    f"Skipping {job.role} at {job.company}: fit "
                    f"score {fit.score}/10 below minimum."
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

            if auto_apply:
                wait_before_apply()

            if session is None:
                session = LinkedInSession(output_folder / ".linkedin_profile")
                session.ensure_logged_in(parameters)
            try:
                if not open_job(session.driver, job, work_formats(parameters)):
                    applied_log.record(
                        job,
                        "",
                        "",
                        "skipped_low_fit",
                        fit.score,
                        ["Формат работы не тот, что в «Что ищу»"],
                    )
                    continue
            except PlatformBlockedError as e:
                logger.warning(f"LinkedIn заблокирован: {e}")
                mark_blocked(output_folder, "linkedin")
                break
            except WebDriverException as e:
                logger.warning(f"LinkedIn: {job.link} не открылась: {e}")
                continue
            try:
                # До заполнения формы: у части вакансий в ней есть поле
                # «Cover letter» или «Why are you interested». На LinkedIn
                # всё пишем по-английски, даже на русские вакансии.
                cover_letter = generate_cover_letter_for_job(
                    resume_pdf_path,
                    job,
                    llm_api_key,
                    template="en_plain",
                )
            except Exception as e:
                logger.exception(
                    f"Failed to generate cover letter for {job.role} at "
                    f"{job.company}, skipping this vacancy: {e}"
                )
                continue

            try:
                # ponytail: раньше необработанное исключение отсюда
                # (протухший Selenium-элемент, рейт-лимит LLM-провайдера
                # и т.п. — подтверждено живьём 2026-09-09 на обоих)
                # вылетало из всего цикла по вакансиям и обрывало
                # search_and_apply_linkedin целиком на текущей вакансии —
                # все следующие вакансии в этом заходе просто не
                # обрабатывались. Одна сломанная форма не должна ронять
                # весь прогон.
                agent = LinkedInFormAgent(
                    resume_pdf_path,
                    resume_text,
                    profile_text,
                    cover_letter,
                    llm_api_key,
                    FormMemory(output_folder),
                    candidate_profile.load_learned(hh_folder),
                    salary,
                )
                submitted, skip_reason = run_easy_apply(
                    session.driver,
                    job,
                    agent,
                    dry_run=not auto_apply,
                    failure_log=output_folder / "easy_apply_failures.jsonl",
                )
                save_form(
                    output_folder,
                    job,
                    (
                        skip_reason
                        if not submitted
                        else "sent" if auto_apply else "ready"
                    ),
                    agent.filled,
                    [q["label"] for q in agent.missing],
                )
            except (SessionExpired, HttpSessionRequired) as e:
                logger.warning(
                    f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена."
                )
                break
            except SubmissionUncertain as e:
                logger.warning(
                    f"LinkedIn: проверьте статус отклика {job.link}: {e}"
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
                logger.warning(f"LinkedIn заблокирован: {e}")
                mark_blocked(output_folder, "linkedin")
                break
            except Exception as e:
                log_easy_apply_failure(
                    session.driver,
                    job,
                    "crashed",
                    0,
                    [],
                    output_folder / "easy_apply_failures.jsonl",
                    error=str(e),
                )
                logger.exception(
                    f"Easy Apply crashed on {job.role} at {job.company}, "
                    f"skipping this vacancy: {e}"
                )
                _record_easy_apply_failure(
                    parameters, applied_log, job, fit, f"crashed: {e}"
                )
                continue
            if skip_reason == "no_modal":
                # Окно формы не открылось ни после повторных кликов, ни
                # после перезагрузки — это не сломанная форма, а LinkedIn
                # не отзывается (страница висит на заглушках; живьём
                # 2026-10-07 после серии тестовых проходов). Вакансию НЕ
                # записываем сбоем (иначе она сгорит попытками), а после
                # нескольких таких подряд останавливаем ход площадки.
                no_modal_in_a_row += 1
                if no_modal_in_a_row >= 3:
                    logger.warning(
                        "LinkedIn не открывает формы Easy Apply 3 раза "
                        "подряд — останавливаю ход, попробую позже."
                    )
                    break
                continue
            no_modal_in_a_row = 0
            if not submitted:
                # Без записи сюда та же сломанная форма (незнакомое
                # поле, зависший Easy Apply и т.п.) пыталась бы
                # откликаться заново на каждом плановом прогоне —
                # already_applied() смотрит именно в applied_log.
                # "closed" (вакансию закрыли между поиском и откликом)
                # пишется отдельным статусом от реальных сломанных
                # форм — иначе нормальный race condition неотличим в
                # дашборде/логах от бага разбора формы.
                status_reason: Literal[
                    "skipped_easy_apply_failed",
                    "skipped_closed_posting",
                    "skipped_requirements",
                ] = "skipped_easy_apply_failed"
                gaps = fit.gaps
                if skip_reason == "closed":
                    status_reason = "skipped_closed_posting"
                elif skip_reason == "asks_documents":
                    # второй раз такую вакансию не пробуем
                    status_reason = "skipped_requirements"
                    gaps = ["похоже на мошенников: форма просит документы"]
                if status_reason != "skipped_easy_apply_failed":
                    applied_log.record(
                        job, "", "", status_reason, fit.score, gaps
                    )
                else:
                    _record_easy_apply_failure(
                        parameters, applied_log, job, fit, skip_reason
                    )
                continue

            status: Literal["applied", "dry_run"] = (
                "applied" if auto_apply else "dry_run"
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
            "linkedin",
            applied_log,
            len(jobs),
            already_seen,
            run_start,
            parameters,
        )
    finally:
        if session is not None:
            session.quit()
