"""Точка входа командной строки."""

import traceback
from pathlib import Path
from typing import Optional

import click

from backend.ai.configure import apply_llm_provider_override
from backend.ai.provider import get_active_provider as get_active_llm_provider
from backend.ai.provider import set_fallback_keys as set_llm_fallback_keys
from backend.ai.usage import set_output_folder as set_llm_usage_output_folder
from backend.cli.menu import (
    handle_inquiries,
    prompt_user_action,
    suggest_blacklist_additions,
)
from backend.cli.setup_wizard import run_setup_wizard
from backend.core.config_validator import (
    ConfigError,
    ConfigValidator,
    FileManager,
)
from backend.core.constants import RESUME_PDF, SECRETS_YAML
from backend.core.logging import logger
from backend.outreach.telegram_replies import check_telegram_replies
from backend.platforms.avito.pipeline import search_and_apply_avito
from backend.platforms.geekjob.pipeline import search_geekjob
from backend.platforms.getmatch.pipeline import search_getmatch
from backend.platforms.habr_career.pipeline import search_and_apply_habr_career
from backend.platforms.linkedin.pipeline import search_and_apply_linkedin
from backend.platforms.telegram.pipeline import search_telegram
from backend.resume.profile import infer_positions_from_resume
from backend.scheduling.runner import (
    ALL_SOURCES,
    SCHEDULER_SOURCES,
    run_all_sources,
    run_selected_sources,
)
from backend.scheduling.scheduler import Scheduler


@click.command()
@click.option(
    "--auto",
    type=str,
    default=None,
    help=(
        "Run non-interactively (for cron) instead of showing the menu: "
        "one of headhunter/geekjob/telegram/"
        "getmatch/linkedin/habr_career/avito/all/"
        "check_hh_replies/"
        "check_telegram_replies/"
        "cleanup_hh_negotiations, or "
        "'selected:hh,geekjob' for a comma-separated subset of sources."
    ),
)
@click.option(
    "--daemon",
    is_flag=True,
    default=False,
    help=(
        "Run the built-in scheduler in the foreground instead of "
        "showing the menu — replaces external cron. Which sources run "
        "and how often is controlled by schedule_enabled/"
        "interval_hours in each source's block in "
        "work_preferences.yaml."
    ),
)
def main(auto: Optional[str], daemon: bool):
    """Точка входа CrossJob-AI."""
    non_source_auto_values = {
        "all",
        "check_telegram_replies",
    }
    if auto is not None and not (
        auto in non_source_auto_values
        or auto in dict(ALL_SOURCES)
        or auto.startswith("selected:")
    ):
        raise click.BadOptionUsage(
            "--auto", f"Invalid value for --auto: {auto!r}"
        )
    if daemon and auto is not None:
        raise click.BadOptionUsage(
            "--daemon", "--daemon and --auto are mutually exclusive."
        )
    try:
        # Определяем и проверяем папку с данными. Мастер первого
        # запуска — только в интерактивном режиме (без --auto/--daemon,
        # чтобы не повесить cron/демон на inquirer.confirm() без stdin).
        data_folder = Path("data_folder")
        if (
            auto is None
            and not daemon
            and (
                not data_folder.exists()
                or not (data_folder / SECRETS_YAML).exists()
            )
        ):
            if not run_setup_wizard(data_folder):
                return
        secrets_file, config_file, plain_text_resume_file, output_folder = (
            FileManager.validate_data_folder(data_folder)
        )

        # Проверяем конфигурацию и секреты
        config = ConfigValidator.validate_config(config_file)

        # Готовим параметры. plain_text_resume.yaml не обязателен на
        # старте — ensure_plain_text_resume() сгенерирует его лениво,
        # только если выбран один из пунктов Generate Resume*.
        config["plainTextResumeFile"] = plain_text_resume_file
        config["outputFileDirectory"] = output_folder
        config["dataFolder"] = data_folder
        config["secretsFile"] = secrets_file
        set_llm_usage_output_folder(output_folder)
        apply_llm_provider_override(config)
        # Провайдер должен быть применён (строкой выше) до резолва
        # ключа — иначе llm_api_keys.<provider> в secrets.yaml не
        # находится, и всегда берётся общий llm_api_key.
        from backend.ai.provider import shared_primary_key

        llm_api_key = shared_primary_key() or ConfigValidator.validate_secrets(
            secrets_file, get_active_llm_provider()
        )
        set_llm_fallback_keys(
            (ConfigValidator.load_yaml(secrets_file).get("llm_api_keys")) or {}
        )

        # Позиции не заданы — один раз выводим их из resume.pdf,
        # чтобы каждый источник (HH/geekjob/Telegram) искал роли,
        # которые реально подходят этому резюме.
        resume_pdf_path = data_folder / RESUME_PDF
        if not config.get("positions") and resume_pdf_path.exists():
            config["positions"] = infer_positions_from_resume(
                resume_pdf_path, llm_api_key
            )
            logger.info(
                "No positions configured — inferred from resume: "
                f"{config['positions']}"
            )

        if auto == "geekjob":
            search_geekjob(config, llm_api_key)
            return

        if auto == "telegram":
            search_telegram(config, llm_api_key)
            return

        if auto == "getmatch":
            search_getmatch(config, llm_api_key)
            return

        if auto == "linkedin":
            search_and_apply_linkedin(config, llm_api_key)
            return

        if auto == "habr_career":
            search_and_apply_habr_career(config, llm_api_key)
            return

        if auto == "avito":
            search_and_apply_avito(config, llm_api_key)
            return

        if auto == "all":
            run_all_sources(config, llm_api_key)
            return

        if auto is not None and auto.startswith("selected:"):
            names = [
                name.strip()
                for name in auto.removeprefix("selected:").split(",")
                if name.strip()
            ]
            run_selected_sources(names, config, llm_api_key)
            return

        if auto == "check_telegram_replies":
            check_telegram_replies(config, llm_api_key)
            return

        if daemon:
            scheduler = Scheduler(
                SCHEDULER_SOURCES, config, llm_api_key, output_folder
            )
            try:
                scheduler.run_forever()
            except KeyboardInterrupt:
                scheduler.stop()
                logger.info("Daemon stopped.")
            return

        # Интерактивный запрос действия у пользователя
        suggest_blacklist_additions(config_file, output_folder)
        selected_actions = prompt_user_action()

        # Обрабатываем выбранное действие
        handle_inquiries(selected_actions, config, llm_api_key)

    except ConfigError as ce:
        logger.error(f"Configuration error: {ce}")
        logger.error(
            "Refer to the configuration guide for troubleshooting: "
            "docs/GUIDE.md"
        )
    except FileNotFoundError as fnf:
        logger.error(f"File not found: {fnf}")
        logger.error(
            "Ensure all required files are present in the data folder."
        )
    except RuntimeError as err:
        logger.error(f"Runtime error: {err}")
        logger.debug(traceback.format_exc())
    except Exception as e:
        logger.exception(f"An unexpected error occurred: {e}")
