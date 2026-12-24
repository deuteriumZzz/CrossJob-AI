"""Готовые PDF: резюме, резюме под вакансию, сопроводительное письмо."""

import base64
import binascii
from pathlib import Path
from typing import Optional

import inquirer

from backend.browser.chrome import init_browser
from backend.core.logging import logger
from backend.resume.builder import ResumeFacade, ResumeGenerator, StyleManager
from backend.resume.plain_text import ensure_plain_text_resume
from backend.resume.schemas.resume import Resume


def create_cover_letter(
    parameters: dict,
    llm_api_key: str,
    style_name: Optional[str] = None,
    job_url: Optional[str] = None,
) -> Optional[Path]:
    """
    Ручной прогон по одной вставленной ссылке на вакансию — через
    старый ResumeFacade+Selenium, а не через
    LLM-конвейер score_job_fit/generate_cover_letter_for_job,
    которым пользуются функции search_and_apply_*.

    style_name/job_url заданы явно — используются как есть (вызов из
    веб-дашборда, где спрашивать через терминал нельзя); не заданы —
    как раньше, спрашивает через inquirer в консоли.
    """
    try:
        logger.info("Generating a CV based on provided parameters.")

        # Загружаем резюме в виде обычного текста
        plain_text_resume_file = ensure_plain_text_resume(
            parameters, llm_api_key
        )
        with open(plain_text_resume_file, "r", encoding="utf-8") as file:
            plain_text_resume = file.read()

        style_manager = StyleManager()
        available_styles = style_manager.get_styles()

        if not available_styles:
            logger.warning(
                "No styles available. Proceeding without style selection."
            )
        elif style_name:
            style_manager.set_selected_style(style_name)
        else:
            # Предлагаем пользователю выбрать стиль
            choices = style_manager.format_choices(available_styles)
            questions = [
                inquirer.List(
                    "style",
                    message="Select a style for the resume:",
                    choices=choices,
                )
            ]
            style_answer = inquirer.prompt(questions)
            if style_answer and "style" in style_answer:
                selected_choice = style_answer["style"]
                for name, (
                    file_name,
                    author_link,
                ) in available_styles.items():
                    if selected_choice.startswith(name):
                        style_manager.set_selected_style(name)
                        logger.info(f"Selected style: {name}")
                        break
            else:
                logger.warning(
                    "No style selected. Proceeding with default style."
                )
        if not job_url:
            questions = [
                inquirer.Text(
                    "job_url",
                    message="Please enter the URL of the job description:",
                )
            ]
            answers = inquirer.prompt(questions)
            job_url = answers.get("job_url")
        resume_generator = ResumeGenerator()
        resume_object = Resume(plain_text_resume)
        driver = init_browser()
        resume_generator.set_resume_object(resume_object)
        resume_facade = ResumeFacade(
            api_key=llm_api_key,
            style_manager=style_manager,
            resume_generator=resume_generator,
            resume_object=resume_object,
            output_path=Path(parameters["outputFileDirectory"]),
        )
        resume_facade.set_driver(driver)
        resume_facade.link_to_job(job_url)
        result_base64, suggested_name = resume_facade.create_cover_letter()

        # Декодируем Base64 в бинарные данные
        try:
            pdf_data = base64.b64decode(result_base64)
        except binascii.Error as e:
            logger.error("Error decoding Base64: %s", e)
            raise

        # Определяем путь к папке для вывода, используя
        # suggested_name
        output_dir = Path(parameters["outputFileDirectory"]) / suggested_name

        # Создаём папку, если её ещё нет
        try:
            output_dir.mkdir(parents=True, exist_ok=True)
            logger.info(
                f"Cartella di output creata o già esistente: {output_dir}"
            )
        except IOError as e:
            logger.error("Error creating output directory: %s", e)
            raise

        output_path = output_dir / "cover_letter_tailored.pdf"
        try:
            with open(output_path, "wb") as file:
                file.write(pdf_data)
            logger.info(f"CV salvato in: {output_path}")
        except IOError as e:
            logger.error("Error writing file: %s", e)
            raise
        return output_path
    except Exception as e:
        logger.exception(f"An error occurred while creating the CV: {e}")
        raise


def create_resume_pdf_job_tailored(
    parameters: dict,
    llm_api_key: str,
    style_name: Optional[str] = None,
    job_url: Optional[str] = None,
) -> Optional[Path]:
    """
    То же самое, что create_cover_letter, но результат —
    резюме под конкретную вакансию, а не сопроводительное письмо.
    """
    try:
        logger.info("Generating a CV based on provided parameters.")

        # Загружаем резюме в виде обычного текста
        plain_text_resume_file = ensure_plain_text_resume(
            parameters, llm_api_key
        )
        with open(plain_text_resume_file, "r", encoding="utf-8") as file:
            plain_text_resume = file.read()

        style_manager = StyleManager()
        available_styles = style_manager.get_styles()

        if not available_styles:
            logger.warning(
                "No styles available. Proceeding without style selection."
            )
        elif style_name:
            style_manager.set_selected_style(style_name)
        else:
            # Предлагаем пользователю выбрать стиль
            choices = style_manager.format_choices(available_styles)
            questions = [
                inquirer.List(
                    "style",
                    message="Select a style for the resume:",
                    choices=choices,
                )
            ]
            style_answer = inquirer.prompt(questions)
            if style_answer and "style" in style_answer:
                selected_choice = style_answer["style"]
                for name, (
                    file_name,
                    author_link,
                ) in available_styles.items():
                    if selected_choice.startswith(name):
                        style_manager.set_selected_style(name)
                        logger.info(f"Selected style: {name}")
                        break
            else:
                logger.warning(
                    "No style selected. Proceeding with default style."
                )
        if not job_url:
            questions = [
                inquirer.Text(
                    "job_url",
                    message="Please enter the URL of the job description:",
                )
            ]
            answers = inquirer.prompt(questions)
            job_url = answers.get("job_url")
        resume_generator = ResumeGenerator()
        resume_object = Resume(plain_text_resume)
        driver = init_browser()
        resume_generator.set_resume_object(resume_object)
        resume_facade = ResumeFacade(
            api_key=llm_api_key,
            style_manager=style_manager,
            resume_generator=resume_generator,
            resume_object=resume_object,
            output_path=Path(parameters["outputFileDirectory"]),
        )
        resume_facade.set_driver(driver)
        resume_facade.link_to_job(job_url)
        result_base64, suggested_name = (
            resume_facade.create_resume_pdf_job_tailored()
        )

        # Декодируем Base64 в бинарные данные
        try:
            pdf_data = base64.b64decode(result_base64)
        except binascii.Error as e:
            logger.error("Error decoding Base64: %s", e)
            raise

        # Определяем путь к папке для вывода, используя
        # suggested_name
        output_dir = Path(parameters["outputFileDirectory"]) / suggested_name

        # Создаём папку, если её ещё нет
        try:
            output_dir.mkdir(parents=True, exist_ok=True)
            logger.info(
                f"Cartella di output creata o già esistente: {output_dir}"
            )
        except IOError as e:
            logger.error("Error creating output directory: %s", e)
            raise

        output_path = output_dir / "resume_tailored.pdf"
        try:
            with open(output_path, "wb") as file:
                file.write(pdf_data)
            logger.info(f"CV salvato in: {output_path}")
        except IOError as e:
            logger.error("Error writing file: %s", e)
            raise
        return output_path
    except Exception as e:
        logger.exception(f"An error occurred while creating the CV: {e}")
        raise


def create_resume_pdf(
    parameters: dict,
    llm_api_key: str,
    style_name: Optional[str] = None,
) -> Optional[Path]:
    """
    Базовое резюме без привязки к вакансии — тот же
    ResumeFacade+Selenium, но без job_url и без обращения к LLM
    за подгонкой под конкретное описание.
    """
    try:
        logger.info("Generating a CV based on provided parameters.")

        # Загружаем резюме в виде обычного текста
        plain_text_resume_file = ensure_plain_text_resume(
            parameters, llm_api_key
        )
        with open(plain_text_resume_file, "r", encoding="utf-8") as file:
            plain_text_resume = file.read()

        # Инициализируем StyleManager
        style_manager = StyleManager()
        available_styles = style_manager.get_styles()

        if not available_styles:
            logger.warning(
                "No styles available. Proceeding without style selection."
            )
        elif style_name:
            style_manager.set_selected_style(style_name)
        else:
            # Предлагаем пользователю выбрать стиль
            choices = style_manager.format_choices(available_styles)
            questions = [
                inquirer.List(
                    "style",
                    message="Select a style for the resume:",
                    choices=choices,
                )
            ]
            style_answer = inquirer.prompt(questions)
            if style_answer and "style" in style_answer:
                selected_choice = style_answer["style"]
                for name, (
                    file_name,
                    author_link,
                ) in available_styles.items():
                    if selected_choice.startswith(name):
                        style_manager.set_selected_style(name)
                        logger.info(f"Selected style: {name}")
                        break
            else:
                logger.warning(
                    "No style selected. Proceeding with default style."
                )

        # Инициализируем генератор резюме
        resume_generator = ResumeGenerator()
        resume_object = Resume(plain_text_resume)
        driver = init_browser()
        resume_generator.set_resume_object(resume_object)

        # Создаём ResumeFacade
        resume_facade = ResumeFacade(
            api_key=llm_api_key,
            style_manager=style_manager,
            resume_generator=resume_generator,
            resume_object=resume_object,
            output_path=Path(parameters["outputFileDirectory"]),
        )
        resume_facade.set_driver(driver)
        result_base64 = resume_facade.create_resume_pdf()

        # Декодируем Base64 в бинарные данные
        try:
            pdf_data = base64.b64decode(result_base64)
        except binascii.Error as e:
            logger.error("Error decoding Base64: %s", e)
            raise

        # Определяем папку для вывода
        output_dir = Path(parameters["outputFileDirectory"])

        # Записываем PDF-файл
        output_path = output_dir / "resume_base.pdf"
        try:
            with open(output_path, "wb") as file:
                file.write(pdf_data)
            logger.info(f"Resume saved at: {output_path}")
        except IOError as e:
            logger.error("Error writing file: %s", e)
            raise
        return output_path
    except Exception as e:
        logger.exception(f"An error occurred while creating the CV: {e}")
        raise
