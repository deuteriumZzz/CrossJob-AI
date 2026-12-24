"""Меню приложения в терминале."""

from pathlib import Path

import inquirer

from backend.core.config_editor import set_list_field
from backend.core.config_validator import ConfigValidator
from backend.core.logging import logger
from backend.jobs.applied_log import AppliedLog
from backend.jobs.history import (
    export_application_history,
    show_application_history,
)
from backend.platforms.avito.pipeline import search_and_apply_avito
from backend.platforms.geekjob.pipeline import search_geekjob
from backend.platforms.getmatch.pipeline import search_getmatch
from backend.platforms.habr_career.pipeline import search_and_apply_habr_career
from backend.platforms.linkedin.pipeline import search_and_apply_linkedin
from backend.platforms.telegram.pipeline import search_telegram
from backend.resume.documents import (
    create_cover_letter,
    create_resume_pdf,
    create_resume_pdf_job_tailored,
)
from backend.scheduling.runner import run_selected_sources


def append_to_company_blacklist(
    config_file: Path, companies: list[str]
) -> None:
    """Добавляет компании через проверенную атомарную запись YAML."""
    current = (
        ConfigValidator.load_yaml(config_file).get("company_blacklist") or []
    )
    merged = list(dict.fromkeys([*companies, *current]))
    set_list_field(config_file, "company_blacklist", merged)


def suggest_blacklist_additions(
    config_file: Path, output_folder: Path
) -> None:
    """Не добавляет автоматически — только предлагает через чекбокс
    компании без единого ответа за min_attempts+ реальных откликов
    (см. AppliedLog.suggest_blacklist_candidates)."""
    applied_log = AppliedLog(output_folder / "applied_log.json")
    candidates = applied_log.suggest_blacklist_candidates()
    if not candidates:
        return
    answer = inquirer.prompt(
        [
            inquirer.Checkbox(
                "companies",
                message=(
                    f"{len(candidates)} компаний без единого ответа за "
                    "3+ откликов — добавить в company_blacklist?"
                ),
                choices=candidates,
            )
        ]
    )
    chosen = (answer or {}).get("companies") or []
    if chosen:
        append_to_company_blacklist(config_file, chosen)
        logger.info(f"Added to company_blacklist: {', '.join(chosen)}")


def handle_inquiries(
    selected_actions: str, parameters: dict, llm_api_key: str
):
    """
    Обычная цепочка if, сравнивающих строку с пунктами меню
    prompt_user_action() — сознательно без Enum/dict-диспетчера,
    чтобы не плодить второй источник правды для тех же строк
    выбора.

    :param selected_actions: выбранное пользователем действие.
    :param parameters: словарь параметров конфигурации.
    :param llm_api_key: ключ API языковой модели.
    """
    try:
        if selected_actions:
            if "Generate Resume" == selected_actions:
                logger.info("Crafting a standout professional resume...")
                create_resume_pdf(parameters, llm_api_key)

            if (
                "Generate Resume Tailored for Job Description"
                == selected_actions
            ):
                logger.info(
                    "Customizing your resume to enhance your job "
                    "application..."
                )
                create_resume_pdf_job_tailored(parameters, llm_api_key)

            if (
                "Generate Tailored Cover Letter for Job Description"
                == selected_actions
            ):
                logger.info(
                    "Designing a personalized cover letter to "
                    "enhance your job application..."
                )
                create_cover_letter(parameters, llm_api_key)

            if "Search & Apply on geekjob.ru" == selected_actions:
                logger.info("Searching geekjob.ru...")
                search_geekjob(parameters, llm_api_key)

            if "Search Telegram channels (manual reply)" == selected_actions:
                logger.info("Searching Telegram channels...")
                search_telegram(parameters, llm_api_key)

            if "Search & Apply on GetMatch" == selected_actions:
                logger.info("Searching GetMatch...")
                search_getmatch(parameters, llm_api_key)

            if "Search & Apply on LinkedIn" == selected_actions:
                logger.info("Searching LinkedIn Easy Apply jobs...")
                search_and_apply_linkedin(parameters, llm_api_key)

            if "Search & Apply on Habr Career" == selected_actions:
                logger.info("Searching career.habr.com...")
                search_and_apply_habr_career(parameters, llm_api_key)

            if "Search & Apply on Avito" == selected_actions:
                logger.info("Searching avito.ru...")
                search_and_apply_avito(parameters, llm_api_key)

            if "Search selected sources" == selected_actions:
                names = prompt_selected_sources()
                if names:
                    run_selected_sources(names, parameters, llm_api_key)
                else:
                    logger.warning("No sources selected.")

            if "Show sent applications" == selected_actions:
                show_application_history(parameters)

            if "Export application history (TXT/PDF)" == selected_actions:
                export_application_history(parameters)

        else:
            logger.warning("No actions selected. Nothing to execute.")
    except Exception as e:
        logger.exception(f"An error occurred while handling inquiries: {e}")
        raise


def prompt_user_action() -> str:
    """
    Спрашивает через inquirer, какое действие выполнить.

    :return: выбранное действие.
    """
    try:
        questions = [
            inquirer.List(
                "action",
                message="Select the action you want to perform:",
                choices=[
                    "Generate Resume",
                    "Generate Resume Tailored for Job Description",
                    "Generate Tailored Cover Letter for Job Description",
                    "Search & Apply on geekjob.ru",
                    "Search Telegram channels (manual reply)",
                    "Search & Apply on GetMatch",
                    "Search & Apply on LinkedIn",
                    "Search & Apply on Habr Career",
                    "Search & Apply on Avito",
                    "Search selected sources",
                    "Show sent applications",
                    "Export application history (TXT/PDF)",
                ],
            ),
        ]
        answer = inquirer.prompt(questions)
        if answer is None:
            print("No answer provided. The user may have interrupted.")
            return ""
        return answer.get("action", "")
    except Exception as e:
        print(f"An error occurred: {e}")
        return ""


def prompt_selected_sources() -> list[str]:
    """Checkbox вместо жёстко зафиксированного "все источники сразу" —
    пользователь сам решает, что запускать за один прогон."""
    questions = [
        inquirer.Checkbox(
            "sources",
            message=(
                "Select sources to search "
                "(space to toggle, enter to confirm)"
            ),
            choices=[
                ("HeadHunter", "headhunter"),
                ("geekjob.ru (manual apply)", "geekjob"),
                ("Telegram channels (manual reply)", "telegram"),
                ("GetMatch (manual apply)", "getmatch"),
                (
                    "LinkedIn (experimental, not verified live)",
                    "linkedin",
                ),
                (
                    "Habr Career (experimental, not verified live)",
                    "habr_career",
                ),
                (),
                (),
                (
                    "Avito (experimental, not verified live)",
                    "avito",
                ),
            ],
        ),
    ]
    answer = inquirer.prompt(questions)
    return (answer or {}).get("sources") or []
