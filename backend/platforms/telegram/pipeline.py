"""Прогон Telegram-каналов: поиск постов, оценка, сообщение HR."""

import threading
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

from backend.contacts.contact_book import contacts_from_text
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.config_validator import ConfigError, ConfigValidator
from backend.core.constants import RESUME_PDF
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog
from backend.jobs.filters import levels, work_formats
from backend.jobs.fit_scoring import classify_fit, not_scored, score_job_fit
from backend.jobs.job import Job
from backend.jobs.limits import (
    effective_max_applications,
    job_min_score,
    job_salary_expectations,
    job_suitability_score,
    total_daily_limit_reached,
)
from backend.jobs.preferences import effective_list
from backend.jobs.run_summary import log_funnel_summary
from backend.jobs.source import JobSource
from backend.platforms.common.apply_pacing import (
    MAX_TELEGRAM_MESSAGE_DELAY_SECONDS,
    MIN_TELEGRAM_MESSAGE_DELAY_SECONDS,
    randomized_daily_limit,
    wait_before_telegram_message,
    within_active_hours,
)
from backend.platforms.telegram.client import TelegramSourceClient
from backend.platforms.telegram.contact import extract_contact
from backend.platforms.telegram.gateway import active_watcher
from backend.platforms.telegram.post_filter import (
    check_post_with_llm as _llm_check_post,
)
from backend.platforms.telegram.post_parser import parse_post
from backend.platforms.telegram.source import TelegramSource
from backend.platforms.telegram.watch_posts import (
    remember_telegram_post_contact,
)
from backend.resume.cover_letter import generate_cover_letter_for_job

# {role}/{link} подставляются per-вакансия ({link} не используется в
# тексте по умолчанию — человек и так знает свою же вакансию, обратная
# ссылка выглядит как автосклейка). Короткое и человеческое — см.
# комментарий в search_telegram про то, почему не всё письмо целиком.
TELEGRAM_INTRO_TEMPLATE_DEFAULT = (
    "Здравствуйте! Увидел вашу вакансию «{role}» — заинтересовала. "
    "Если позиция ещё актуальна, расскажу немного о себе."
)


def render_intro(template: str, role: str, link: str) -> str:
    """Первое сообщение по шаблону. Не str.format: шаблон пишет человек, и
    лишняя фигурная скобка в нём не должна ронять отправку."""
    return template.replace("{role}", role).replace("{link}", link)


def search_telegram(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """
    Ищет в настроенных Telegram-каналах свежие посты по
    ключевым словам из positions в work_preferences.yaml и пишет
    под каждый сопроводительное письмо на основе
    data_folder/resume.pdf.

    Если в посте нашёлся ровно один @username-контакт (extract_contact)
    и telegram.auto_message включён — то же сопроводительное письмо
    отправляется ему первым сообщением (с человекоподобной паузой,
    дневным лимитом и окном активных часов, см. apply_pacing), а диалог
    заводится в telegram_conversations.json для UI ("Диалоги").
    Иначе (нет контакта, или auto_message выключен) — как раньше,
    просто dry-run запись, годная только для ручного ответа.
    """
    if active_watcher() is not None:
        logger.info(
            "Telegram: работает постоянный шлюз — посты приходят сразу, "
            "проверка каналов по расписанию не нужна."
        )
        return
    data_folder: Path = parameters["dataFolder"]
    resume_pdf_path = data_folder / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {data_folder}."
        )

    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    tg_secrets = secrets.get("telegram") or {}
    api_id = tg_secrets.get("api_id")
    api_hash = tg_secrets.get("api_hash")
    if not api_id or not api_hash:
        raise ConfigError("Missing telegram.api_id/api_hash in secrets.yaml")

    tg_preferences = parameters.get("telegram") or {}
    channels = tg_preferences.get("channels") or []
    if not channels:
        raise ConfigError(
            "telegram.channels is required in "
            "work_preferences.yaml (list of channel usernames)"
        )
    # Первое сообщение — короткое приветствие с интересом к вакансии,
    # а не всё сопроводительное письмо целиком: сразу вываливать длинный
    # текст (и тем более резюме) в первом же сообщении незнакомцу похоже
    # на рассылку. cover_letter при этом всё равно генерируется и
    # попадает в applied_log/отчёт как обычно — пригодится, когда
    # разговор продолжится в чате и попросят прислать резюме/подробнее
    # рассказать о себе.
    auto_message = tg_preferences.get("auto_message", False)
    intro_template = tg_preferences.get(
        "intro_message_template", TELEGRAM_INTRO_TEMPLATE_DEFAULT
    )
    active_hours_start = tg_preferences.get("active_hours_start")
    active_hours_end = tg_preferences.get("active_hours_end")

    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    conversations = TelegramConversations(
        output_folder / "telegram_conversations.json"
    )
    daily_message_limit = randomized_daily_limit(
        tg_preferences.get("daily_message_limit", 15)
    )

    with TelegramSourceClient(
        int(api_id), api_hash, output_folder / ".telegram_session"
    ) as client:
        source: JobSource = TelegramSource(client)
        jobs = source.search(parameters)

        logger.info(f"Found {len(jobs)} matching Telegram posts.")
        already_seen = sum(
            1 for job in jobs if applied_log.already_applied(job)
        )
        run_start = datetime.now().astimezone()

        sent_count = 0
        job_max_applications = effective_max_applications(
            parameters, "telegram"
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

            # https://t.me/{channel}/{message_id} — см. mapping.py.
            channel = job.link.rsplit("/", 2)[-2]
            verified = _collect_telegram_post(
                parameters, llm_api_key, job, channel
            )
            if verified is False:
                logger.info(
                    f"Skipping {job.link}: ИИ — вакансия, роль или формат "
                    "не подходит настройкам."
                )
                applied_log.record(
                    job, "", "", "skipped_low_fit", 0, ["не вакансия (ИИ)"]
                )
                continue

            if verified is None and work_formats(parameters):
                continue  # ИИ не ответил: проверим в следующий ход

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

            contact = extract_contact(job.description, channel)
            status: Literal["dry_run", "applied"] = "dry_run"
            # Как у шлюза: пост, который ИИ не смог проверить (verified is
            # None), — только для ручного ответа, без автоотправки.
            if (
                contact
                and auto_message
                # Текст просили сначала показать — без вас не пишем.
                and not tg_preferences.get("preview_before_send")
                and verified is not None
                and not conversations.already_contacted(contact)
                and conversations.sent_today_count() < daily_message_limit
                and (
                    active_hours_start is None
                    or active_hours_end is None
                    or within_active_hours(
                        active_hours_start, active_hours_end
                    )
                )
            ):
                wait_before_telegram_message(
                    tg_preferences.get(
                        "message_delay_min_seconds",
                        MIN_TELEGRAM_MESSAGE_DELAY_SECONDS,
                    ),
                    tg_preferences.get(
                        "message_delay_max_seconds",
                        MAX_TELEGRAM_MESSAGE_DELAY_SECONDS,
                    ),
                )
                intro_message = render_intro(
                    intro_template, job.role, job.link
                )
                try:
                    client.send_message(contact, intro_message)
                except Exception as e:
                    logger.exception(
                        f"Failed to message @{contact} about {job.role}: {e}"
                    )
                else:
                    conversations.record_outbound(
                        contact, intro_message, job_link=job.link
                    )
                    # Написали — контакт в Базу с пометкой «писали»,
                    # как у кнопок шлюза (remember_telegram_post_contact).
                    remember_telegram_post_contact(
                        output_folder,
                        [{"kind": "telegram", "value": contact}],
                        {
                            "channel": channel,
                            "link": job.link,
                            "company": job.company,
                        },
                    )
                    status = "applied"
                    logger.info(
                        f"Messaged @{contact} about {job.role} ({job.link})"
                    )
            else:
                logger.info(f"[manual reply needed] {job.role} ({job.link})")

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
            "telegram",
            applied_log,
            len(jobs),
            already_seen,
            run_start,
            parameters,
        )


def _collect_telegram_post(
    parameters: dict, llm_api_key: str, job: Job, channel: str
) -> Optional[bool]:
    """Разбор подходящего поста: компания/должность/зарплата (LLM — в
    постах нет структуры). Job дополняется компанией и нормальной
    должностью: так пост виден в «Истории» по-человечески и сверяется с
    той же вакансией на других площадках.

    Контакты — как у постоянного шлюза (_handle_post): в Базу только email
    для отклика из поста, который прошёл проверку вакансии и целевой роли
    (telegram.llm_vacancy_filter). @username и прочее из поста — только после
    отправки сообщения, остальное в Базу не идёт.

    False — вакансия, роль или формат не подходят.
    None — ИИ не ответил: при выбранном формате пост отложен до следующего
    хода, без него сохраняется как непроверенный."""
    try:
        parsed = parse_post(job.description, llm_api_key)
    except Exception as e:
        logger.warning(f"Не удалось разобрать пост {job.link}: {e}")
        parsed = {"company": "", "role": "", "salary": ""}
    job.company = parsed["company"] or job.company
    job.role = parsed["role"] or job.role
    job.salary = parsed["salary"] or job.salary
    selected_formats = work_formats(parameters)
    selected_levels = levels(parameters)
    if (
        not (parameters.get("telegram") or {}).get("llm_vacancy_filter", True)
        and not selected_formats
        and not selected_levels
    ):
        return True
    emails = [
        c["value"]
        for c in contacts_from_text(job.description, exclude=(channel,))
        if c["kind"] == "email"
    ]
    verdict = _llm_check_post(
        job.description,
        llm_api_key,
        emails,
        effective_list(parameters, "telegram", "positions"),
        (parameters.get("telegram") or {}).get("role_bonus", ""),
        selected_formats,
        selected_levels,
    )
    if verdict is None:
        return None
    if len(verdict) == 2:
        is_vacancy, apply_email = verdict
        role_matches = True
        format_matches = True
    elif len(verdict) == 3:
        is_vacancy, role_matches, apply_email = verdict
        format_matches = True
    else:
        is_vacancy, role_matches, format_matches, apply_email = verdict
    if is_vacancy and role_matches and format_matches and apply_email:
        remember_telegram_post_contact(
            parameters["outputFileDirectory"],
            [{"kind": "email", "value": apply_email}],
            {
                "channel": channel,
                "link": job.link,
                "title": job.role,
                "text": job.description[:4000],
                "company": job.company,
            },
            sent=False,
        )
    return is_vacancy and role_matches and format_matches
