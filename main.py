import base64
import binascii
import json
import re
import shutil
import sys
import threading
import time
import traceback
from contextlib import nullcontext
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Literal, Optional, Tuple

import click
import inquirer
import yaml
from filelock import Timeout as FileLockTimeout
from pdfminer.high_level import extract_text as extract_pdf_text

from config import (
    DAILY_APPLICATION_LIMIT,
    JOB_MAX_APPLICATIONS,
    JOB_MIN_SCORE,
    JOB_SUITABILITY_SCORE,
    LINKEDIN_DAILY_APPLICATION_LIMIT,
    LLM_MODEL_TYPE,
)
from src.config_patch import (
    set_list_field,
    set_source_field,
    set_top_level_field,
)
from src.job_sources.platform_settings import platform_run
from src.direct import mail_guard
from src.direct.campaign import CampaignJob, CampaignStore, campaign_stats
from src.direct.companies import all_companies
from src.direct.contacts import extract_emails
from src.direct.dossier import candidate_websites, collect_dossier
from src.direct.email_channel import (
    GMAIL_UNREACHABLE_HINT,
    bounced_addresses,
    build_message,
    is_network_error,
    reply_texts,
    send_email,
    senders_replied,
)
from src.direct.form_fill import prefill_application
from src.direct.source import DirectSource
from src.job import Job
from src.job_sources.applied_log import (
    EASY_APPLY_MAX_ATTEMPTS,
    AppliedLog,
)
from src.job_sources.apply_pacing import (
    randomized_daily_limit,
    wait_before_apply,
    wait_before_telegram_message,
    wait_between_sources,
    within_active_hours,
)
from src.job_sources.avito.apply import apply_to_job as apply_to_avito_job
from src.job_sources.avito.auth import AvitoSession
from src.job_sources.avito.source import AvitoSource
from src.job_sources.base import JobSource
from src.job_sources.block_detection import (
    PlatformBlockedError,
    clear_blocked,
    is_still_blocked,
    mark_blocked,
)
from src.job_sources.contact_book import ContactBook, contacts_from_text
from src.job_sources.telegram.web import scan_web_channels
from src.job_sources.cover_letter import (
    generate_cover_letter_for_job,
    set_cover_letter_options,
)
from src.job_sources.job_fit import set_selection_rules
from src.job_sources.filters import work_formats
from src.job_sources.geekjob.auth import GeekjobSession
from src.job_sources.geekjob.client import GeekjobClient
from src.job_sources.geekjob.source import GeekjobSource
from src.job_sources.getmatch.auth import GetMatchSession
from src.job_sources.getmatch.client import GetMatchClient
from src.job_sources.getmatch.source import GetMatchSource
from src.job_sources.habr_career.auth import HabrCareerSession
from src.job_sources.habr_career.client import HabrCareerClient
from src.job_sources.habr_career.source import HabrCareerSource
from src.job_sources.http_session import (
    HttpSessionRequired, SessionExpired, SubmissionUncertain, has_saved_session,
    platform_session_dir,
)
from src.job_sources.hr_replies import (
    CATEGORY_LABELS,
    CATEGORY_STAGE,
    FOLLOW_UP_TEXT,
    FOLLOW_UP_TEXT_EN,
    DraftStore,
    _looks_russian,
    classify_reply,
    company_uses_russian,
    due_follow_ups,
    generate_company_email,
    generate_first_message,
    hh_reminder_text,
    looks_like_opt_out,
)
from src.job_sources.interview_calendar import (
    build_ics,
    extract_interview_time,
)
from src.job_sources.interview_prep import generate_interview_prep
from src.job_sources.job_fit import (
    SCORING_UNAVAILABLE_GAP,
    classify_fit,
    score_job_fit,
)
from src.job_sources.linkedin.answerer import EasyApplyAnswerer
from src.job_sources.linkedin.auth import LinkedInSession
from src.job_sources.linkedin.easy_apply import (
    log_failure as log_easy_apply_failure,
)
from src.job_sources.linkedin.easy_apply import (
    run_easy_apply,
)
from src.job_sources.linkedin.source import LinkedInSource
from src.job_sources.llm_provider import (
    get_active_provider as get_active_llm_provider,
)
from src.job_sources.llm_provider import (
    set_fallback_enabled as set_llm_fallback_enabled,
)
from src.job_sources.llm_provider import (
    set_fallback_keys as set_llm_fallback_keys,
)
from src.job_sources.llm_provider import (
    set_fallback_mode as set_llm_fallback_mode,
)
from src.job_sources.llm_provider import (
    set_fallback_order as set_llm_fallback_order,
)
from src.job_sources.llm_provider import (
    set_provider_override as set_llm_provider_override,
)
from src.job_sources.llm_usage import (
    daily_token_limit_reached,
)
from src.job_sources.llm_usage import (
    set_output_folder as set_llm_usage_output_folder,
)
from src.job_sources.preferences import effective_list
from src.job_sources.reply_answerer import (
    build_preferences_summary,
    generate_reply,
)
from src.job_sources.resume_audit import run_full_resume_audit
from src.job_sources.resume_profile import (
    extract_plain_text_resume,
    infer_positions_from_resume,
)
from src.job_sources.resume_routing import (
    ResumeChannel,
    resolve_resume,
    resolve_resume_name,
    resume_relative_name,
)
from src.job_sources.telegram.client import (
    TelegramSourceClient,
    TelegramStatusClient,
    message_receipt,
)
from src.job_sources.telegram.contact import extract_contact
from src.job_sources.telegram.post_parser import parse_post
from src.job_sources.telegram.source import TelegramSource
from src.job_sources.telegram.watcher import (
    RATE_LIMIT_MARKERS,
    RATE_LIMIT_RETRY_DELAYS_SECONDS,
    _llm_check_post,
    active_watcher,
    block_post_contacts,
    flush_pending_telegram_sends,
    gateway_state,
    get_watch_post,
    list_watch_posts,
    pending_telegram_sends,
    remember_telegram_post_contact,
    update_watch_post,
)
from src.job_sources.telegram_conversations import TelegramConversations
from src.libs.resume_and_cover_builder import (
    ResumeFacade,
    ResumeGenerator,
    StyleManager,
)
from src.logging import logger
from src.resume_schemas.job_application_profile import JobApplicationProfile
from src.resume_schemas.resume import Resume
from src.scheduler import DEFAULT_INTERVAL_HOURS, Scheduler
from src.scheduler_state import load_state, record_run_result
from src.utils.chrome_utils import HTML_to_PDF, init_browser
from src.utils.constants import (
    PLAIN_TEXT_RESUME_YAML,
    RESUME_PDF,
    RESUME_PDF_LINKEDIN,
    SECRETS_YAML,
    WORK_PREFERENCES_YAML,
)
from src.utils.file_lock import state_file_lock
from src.utils.pause_all import is_paused, set_paused
from src.utils.vocabulary import STATUS_WORDS, platform_name, platform_state

# Профиль HH нельзя открывать двумя WebDriver одновременно: Chrome оставляет
# блокировку профиля, а второй ручной клик тогда выглядит для пользователя как
# «упавшая» отправка. Один lock общий для плановой и ручной операций.
_HEADHUNTER_BROWSER_SESSION_LOCK = threading.Lock()


class ConfigError(Exception):
    """Отдельный тип исключения для ошибок конфигурации — чтобы
    main() мог поймать их отдельно от прочих сбоев и показать
    подсказку про гайд по настройке, а не голую трассировку."""

    pass


class ConfigValidator:
    """Проверяет config.yaml и secrets.yaml сразу при старте, чтобы
    некорректная настройка обнаружилась явной ошибкой, а не где-то
    в середине запроса к конкретному источнику вакансий."""

    EMAIL_REGEX = re.compile(
        r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"
    )
    REQUIRED_CONFIG_KEYS = {
        "remote": bool,
        "positions": list,
        "locations": list,
        "location_blacklist": list,
        "distance": int,
        "company_blacklist": list,
        "title_blacklist": list,
    }
    APPROVED_DISTANCES = {0, 5, 10, 25, 50, 100}

    @staticmethod
    def validate_email(email: str) -> bool:
        """Простая regex-проверка формата — этого достаточно, чтобы
        отсеять явный мусор, без отдельной библиотеки валидации."""
        return bool(ConfigValidator.EMAIL_REGEX.match(email))

    @staticmethod
    def load_yaml(yaml_path: Path) -> dict:
        """Оборачивает ошибки yaml и отсутствия файла в ConfigError,
        чтобы вся проверка конфигурации ловила один тип исключения
        с понятным текстом."""
        try:
            with open(yaml_path, "r", encoding="utf-8") as stream:
                return yaml.safe_load(stream)
        except UnicodeDecodeError as exc:
            raise ConfigError(
                f"YAML file {yaml_path} must be saved as UTF-8: {exc}"
            ) from exc
        except yaml.YAMLError as exc:
            raise ConfigError(f"Error reading YAML file {yaml_path}: {exc}")
        except FileNotFoundError:
            raise ConfigError(f"YAML file not found: {yaml_path}")

    @classmethod
    def validate_config(cls, config_yaml_path: Path) -> dict:
        """Проверяет обязательные ключи config.yaml. Чёрные списки —
        единственное исключение: если ключ отсутствует или равен
        None, вместо ошибки подставляется пустой список, остальные
        поля обязательны."""
        parameters = cls.load_yaml(config_yaml_path)
        # Проверяем обязательные ключи и их типы
        for key, expected_type in cls.REQUIRED_CONFIG_KEYS.items():
            if key not in parameters:
                if key in [
                    "company_blacklist",
                    "title_blacklist",
                    "location_blacklist",
                ]:
                    parameters[key] = []
                else:
                    raise ConfigError(
                        f"Missing required key '{key}' in {config_yaml_path}"
                    )
            elif not isinstance(parameters[key], expected_type):
                if (
                    key
                    in [
                        "company_blacklist",
                        "title_blacklist",
                        "location_blacklist",
                    ]
                    and parameters[key] is None
                ):
                    parameters[key] = []
                else:
                    raise ConfigError(
                        f"Invalid type for key '{key}' in "
                        f"{config_yaml_path}. Expected "
                        f"{expected_type.__name__}."
                    )
        cls._validate_list_of_strings(
            parameters, ["positions", "locations"], config_yaml_path
        )
        cls._validate_distance(parameters["distance"], config_yaml_path)
        cls._validate_blacklists(parameters, config_yaml_path)
        return parameters

    @classmethod
    def _validate_list_of_strings(
        cls, parameters: dict, keys: list, config_path: Path
    ):
        """positions/locations идут прямо в поисковые запросы
        источников — число или dict там сломает запрос куда менее
        понятной ошибкой, чем эта проверка."""
        for key in keys:
            if not all(isinstance(item, str) for item in parameters[key]):
                raise ConfigError(
                    f"'{key}' must be a list of strings in {config_path}"
                )

    @classmethod
    def _validate_distance(cls, distance: int, config_path: Path):
        """distance должен быть одним из значений, которые реально
        принимают фильтры источников — произвольное число просто
        молча даст пустую выдачу."""
        if distance not in cls.APPROVED_DISTANCES:
            raise ConfigError(
                f"Invalid distance value '{distance}' in "
                f"{config_path}. Must be one of: "
                f"{cls.APPROVED_DISTANCES}"
            )

    @classmethod
    def _validate_blacklists(cls, parameters: dict, config_path: Path):
        """Дополнительно превращает None в пустой список — в
        work_preferences.yaml эти поля часто оставляют пустыми."""
        for blacklist in [
            "company_blacklist",
            "title_blacklist",
            "location_blacklist",
        ]:
            if not isinstance(parameters.get(blacklist), list):
                raise ConfigError(
                    f"'{blacklist}' must be a list in {config_path}"
                )
            if parameters[blacklist] is None:
                parameters[blacklist] = []

    @staticmethod
    def validate_secrets(
        secrets_yaml_path: Path, provider: Optional[str] = None
    ) -> str:
        """Падает сразу, если ключа LLM нет или он пустой — вместо
        непонятного 401 где-то посреди прогона. provider (текущий
        активный провайдер — см. llm_provider.get_active_provider())
        — сначала ищет ключ в llm_api_keys.<provider> (дашборд:
        отдельный ключ на каждого провайдера), затем падает назад на
        общий llm_api_key (совместимость со старыми secrets.yaml,
        где был только один ключ)."""
        secrets = ConfigValidator.load_yaml(secrets_yaml_path)
        per_provider_key = (
            (secrets.get("llm_api_keys") or {}).get(provider)
            if provider
            else None
        )
        # Общий (старый) llm_api_key годится только как ключ для
        # LLM_MODEL_TYPE — того единственного провайдера, для
        # которого он и заводился раньше. Для любого другого
        # провайдера падать на него означало бы тихо слать чужой
        # (например OpenAI-) ключ в Groq/Gemini/DeepSeek API.
        legacy_applies = provider is None or provider == LLM_MODEL_TYPE
        key = per_provider_key or (
            secrets.get("llm_api_key") if legacy_applies else None
        )
        if not key:
            label = (
                f"llm_api_keys.{provider}' or 'llm_api_key"
                if provider
                else "llm_api_key"
            )
            raise ConfigError(
                f"Missing secret '{label}' in {secrets_yaml_path}"
            )
        return key


class FileManager:
    """Файловые операции и проверки вынесены отдельно от
    ConfigValidator, чтобы плохой YAML и отсутствующий файл давали
    разные, понятные причины падения."""

    REQUIRED_FILES = [
        SECRETS_YAML,
        WORK_PREFERENCES_YAML,
    ]

    @staticmethod
    def validate_data_folder(
        app_data_folder: Path,
    ) -> Tuple[Path, Path, Path, Path]:
        """Собирает сразу все недостающие файлы в одном сообщении,
        а не падает на первом же — чтобы не чинить data_folder по
        одному файлу за прогон. Заодно создаёт output/, если его
        ещё нет."""
        if not app_data_folder.is_dir():
            raise FileNotFoundError(
                f"Data folder not found: {app_data_folder}"
            )

        missing_files = [
            file
            for file in FileManager.REQUIRED_FILES
            if not (app_data_folder / file).exists()
        ]
        if missing_files:
            raise FileNotFoundError(
                f"Missing files in data folder: {', '.join(missing_files)}"
            )

        output_folder = app_data_folder / "output"
        output_folder.mkdir(exist_ok=True)

        return (
            app_data_folder / SECRETS_YAML,
            app_data_folder / WORK_PREFERENCES_YAML,
            app_data_folder / PLAIN_TEXT_RESUME_YAML,
            output_folder,
        )


def _project_root() -> Path:
    """В PyInstaller-сборке (desktop_app.spec) __file__ не указывает
    на реальную папку с забандленными datas — data_folder_example
    распаковывается во временный sys._MEIPASS, а не рядом с этим
    файлом. Из исходников (python main.py / python desktop_app.py)
    sys._MEIPASS не существует — используем расположение main.py."""
    meipass = getattr(sys, "_MEIPASS", None)
    return Path(meipass) if meipass else Path(__file__).resolve().parent


def bootstrap_data_folder(
    data_folder: Path, api_key: Optional[str] = None
) -> dict:
    """Чистая (без inquirer/print) логика создания data_folder из
    шаблона + запись llm_api_key — общая для CLI-визарда
    (run_setup_wizard) и веб-визарда (POST /api/setup/init в
    src/webui/api.py), чтобы не дублировать копирование шаблона в
    двух местах. Возвращает, что реально было сделано.

    Путь к шаблону — через _project_root(), а не текущую рабочую
    директорию: у веб-дашборда/десктоп-приложения (в т.ч. собранного
    PyInstaller-exe) CWD может быть чем угодно, в отличие от CLI,
    который всегда запускают из корня."""
    example = _project_root() / "data_folder_example"
    created_folder = not data_folder.exists()
    if created_folder:
        shutil.copytree(example, data_folder)
    else:
        for name in FileManager.REQUIRED_FILES:
            target = data_folder / name
            if not target.exists():
                shutil.copy(example / name, target)

    api_key_written = False
    if api_key:
        set_top_level_field(data_folder / SECRETS_YAML, "llm_api_key", api_key)
        api_key_written = True

    return {
        "created_folder": created_folder,
        "api_key_written": api_key_written,
    }


def run_setup_wizard(data_folder: Path) -> bool:
    """Гостевой мастер первого запуска — вызывается из main(), когда
    data_folder или secrets.yaml ещё не существуют. Спрашивает только
    критичный минимум (llm_api_key для OpenAI) — площадки/резюме/
    переключение на другого LLM-провайдера (правка LLM_MODEL_TYPE в
    config.py) пользователь заполняет вручную по docs/GUIDE.md:
    полный визард под все 8 площадок сразу и программная правка
    config.py — избыточны для одного захода и рискованны (Python-
    файл, не YAML). Возвращает False, если пользователь отказался —
    тогда main() останавливается, не пытаясь продолжить с неполным
    data_folder."""
    print("\nПохоже, это первый запуск — data_folder ещё не настроен.\n")
    if not inquirer.confirm(
        message=(
            "Создать data_folder из шаблона и задать API-ключ LLM " "сейчас?"
        ),
        default=True,
    ):
        print(
            "Ок. Вручную: скопируйте data_folder_example в data_folder "
            "и заполните secrets.yaml/work_preferences.yaml — см. "
            "docs/GUIDE.md."
        )
        return False

    api_key = inquirer.text(
        message=(
            "API-ключ OpenAI (llm_api_key) — Enter, чтобы пропустить и "
            "вписать позже вручную"
        )
    )
    result = bootstrap_data_folder(data_folder, api_key or None)
    if result["created_folder"]:
        print(f"Создано: {data_folder}/ (копия data_folder_example/)")
    if result["api_key_written"]:
        print("llm_api_key записан в data_folder/secrets.yaml.")
    else:
        print(
            "Пропущено — впишите llm_api_key в "
            "data_folder/secrets.yaml вручную."
        )

    print(
        "\nДалее вручную (подробности — docs/GUIDE.md):\n"
        "  1. Положите резюме как data_folder/resume.pdf\n"
        "  2. В data_folder/work_preferences.yaml укажите позиции/"
        "локации\n"
        "  3. Заполните ключи нужных площадок в "
        "data_folder/secrets.yaml\n"
        "  4. Если провайдер LLM не OpenAI — поменяйте "
        "LLM_MODEL_TYPE/LLM_MODEL в config.py\n"
    )
    return True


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


def force_refresh_plain_text_resume(
    parameters: dict, llm_api_key: str
) -> Path:
    """В отличие от ensure_plain_text_resume — перегенерирует
    plain_text_resume.yaml из resume.pdf, даже если файл уже есть.
    Нужна, когда пользователь заменил resume.pdf: без этого
    закэшированный текст остаётся старым, пока кто-то вручную не
    удалит plain_text_resume.yaml (дашборд: кнопка "Обновить из PDF"
    на панели генерации резюме)."""
    plain_text_resume_file: Path = parameters["plainTextResumeFile"]
    resume_pdf_path: Path = parameters["dataFolder"] / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {parameters['dataFolder']}."
        )
    plain_text_resume_file.write_text(
        extract_plain_text_resume(resume_pdf_path, llm_api_key),
        encoding="utf-8",
    )
    return plain_text_resume_file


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


def general_audit_brief(parameters: dict) -> str:
    """«Вакансия» для общей проверки резюме без ссылки (Мои резюме →
    «Проверить резюме»): должности и пожелания из «Что ищу», требования —
    типичные для рынка, их знает сама модель."""
    from src.job_sources.reply_answerer import build_preferences_summary

    positions = [str(p) for p in parameters.get("positions") or [] if p]
    from src.job_sources.filters import levels as chosen_levels

    names = {"intern": "стажёр", "lead": "тимлид"}
    levels = [names.get(level, level) for level in chosen_levels(parameters)]
    return (
        "Общая проверка — конкретной вакансии нет. Оцени резюме как "
        "рекрутер, который нанимает на такие позиции: "
        f"{', '.join(positions) or 'по профилю резюме'}.\n"
        + (f"Уровень: {', '.join(levels)}.\n" if levels else "")
        + f"{build_preferences_summary(parameters)}\n"
        "Требования бери типичные для этих позиций на рынке сейчас; "
        "о конкретной компании ничего не придумывай."
    )


def create_resume_audit(
    parameters: dict,
    llm_api_key: str,
    job_url: str = "",
) -> dict:
    """
    Аудит резюме под конкретную вакансию (дашборд — тот же блок
    "Резюме под вакансию"/"Сопроводительное письмо"). Вакансия
    скрейпится тем же путём, что и в create_cover_letter выше
    (ResumeFacade.link_to_job — Selenium + LLMParser), резюме читается
    как обычный текст (как в job_fit.py/cover_letter.py). PDF/стиль
    здесь не нужны — результат 3-шаговой LLM-цепочки из
    resume_audit.py возвращается как текст, не как файл.
    """
    plain_text_resume_file = ensure_plain_text_resume(parameters, llm_api_key)
    with open(plain_text_resume_file, "r", encoding="utf-8") as file:
        plain_text_resume = file.read()
    if not job_url:
        # Без ссылки — общая проверка под ваши должности, без браузера.
        logger.info("Running general resume audit (no job posting)")
        return run_full_resume_audit(
            plain_text_resume, general_audit_brief(parameters), llm_api_key
        )
    logger.info("Running resume audit against job posting: %s", job_url)

    style_manager = StyleManager()
    resume_generator = ResumeGenerator()
    resume_object = Resume(plain_text_resume)
    resume_generator.set_resume_object(resume_object)
    driver = init_browser()
    resume_facade = ResumeFacade(
        api_key=llm_api_key,
        style_manager=style_manager,
        resume_generator=resume_generator,
        resume_object=resume_object,
        output_path=Path(parameters["outputFileDirectory"]),
    )
    resume_facade.set_driver(driver)
    resume_facade.link_to_job(job_url)
    job = resume_facade.job
    driver.quit()

    job_description_text = f"{job.role} — {job.company}\n\n{job.description}"
    return run_full_resume_audit(
        plain_text_resume, job_description_text, llm_api_key
    )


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


def apply_llm_provider_override(parameters: dict) -> None:
    """Читает опциональный блок llm: в work_preferences.yaml
    (дашборд — иконки провайдера в настройках) и прокидывает его в
    llm_provider.set_provider_override(), чтобы все 8 мест, что зовут
    get_chat_llm(), забрали новый провайдер без перезапуска процесса.
    llm: отсутствует или пуст — override сбрасывается (провайдер по
    умолчанию — config.LLM_MODEL_TYPE), а не остаётся зависшим от
    предыдущего вызова. llm.mode — free/paid/auto, см.
    llm_provider.set_fallback_mode(). llm.fallback_enabled — False
    запрещает переключение на других настроенных провайдеров при
    ошибке/лимите (строго один выбранный провайдер), см.
    llm_provider.set_fallback_enabled()."""
    llm_config = parameters.get("llm") or {}
    set_llm_provider_override(
        llm_config.get("provider"),
        llm_config.get("model"),
        llm_config.get("base_url"),
    )
    set_llm_fallback_mode(llm_config.get("mode"))
    set_llm_fallback_enabled(llm_config.get("fallback_enabled"))
    set_llm_fallback_order(llm_config.get("fallback_order"))
    from src.hh_engine import ai_config
    from src.job_sources.llm_provider import set_shared_chain

    folder = parameters.get("dataFolder")
    set_shared_chain(ai_config._load_state(Path(folder) / "hh") if folder else {})


def _job_min_score(parameters: dict) -> float:
    """Порог отсева (score_job_fit ниже — сразу skipped_low_fit, письмо
    не генерируется). Приоритет: limits.job_min_score (дашборд —
    панель "Лимиты") > config.JOB_MIN_SCORE."""
    return float(
        (parameters.get("limits") or {}).get("job_min_score", JOB_MIN_SCORE)
    )


def _job_suitability_score(parameters: dict) -> float:
    """Порог "уверенного" фита — между job_min_score и этим значением
    отклик всё равно уходит, но помечается как weak и логируется
    отдельно (см. main.classify_fit). Приоритет: тот же, что
    _job_min_score."""
    return float(
        (parameters.get("limits") or {}).get(
            "job_suitability_score", JOB_SUITABILITY_SCORE
        )
    )


def _daily_limit(parameters: dict, source: Optional[str] = None) -> int:
    """Дневной лимит откликов. Приоритет: daily_application_limit
    внутри блока конкретной площадки (headhunter:/geekjob:/...,
    дашборд — колонка "Дневной лимит" в таблице настроек) >
    глобальный дефолт (для LinkedIn —
    limits.linkedin_daily_application_limit, для остальных —
    limits.daily_application_limit, дашборд — панель "Лимиты
    откликов") > соответствующая константа в config.py."""
    if source:
        source_config = parameters.get(source) or {}
        if "daily_application_limit" in source_config:
            return int(source_config["daily_application_limit"])
    if source == "linkedin":
        return int(
            (parameters.get("limits") or {}).get(
                "linkedin_daily_application_limit",
                LINKEDIN_DAILY_APPLICATION_LIMIT,
            )
        )
    return int(
        (parameters.get("limits") or {}).get(
            "daily_application_limit", DAILY_APPLICATION_LIMIT
        )
    )


def _linkedin_daily_limit(parameters: dict) -> int:
    """Тонкая обёртка над _daily_limit(parameters, "linkedin") — для
    мест, которые явно про LinkedIn (дашборд: /api/status)."""
    return _daily_limit(parameters, "linkedin")


def _total_daily_limit(parameters: dict) -> Optional[int]:
    """Общий лимит откликов в сутки — единый бюджет на ВСЕ площадки
    вместе, а не независимый лимит на каждую (см. _daily_limit() —
    тот применяется per-площадка). limits.total_daily_application_
    limit не задан или 0 — функция выключена (обратная
    совместимость: без этого поля в work_preferences.yaml поведение
    не меняется, площадки по-прежнему считают свой лимит
    независимо)."""
    value = (parameters.get("limits") or {}).get(
        "total_daily_application_limit"
    )
    return int(value) if value else None


def _total_daily_limit_reached(
    parameters: dict, applied_log: AppliedLog
) -> bool:
    """True — общий (across all площадок) дневной бюджет откликов ИЛИ
    дневной лимит токенов ИИ исчерпан, вызывающий цикл должен
    остановиться немедленно, даже если у своей площадки лимит ещё не
    исчерпан. Вызывается в каждом search_and_apply_*/search_* так же,
    как уже существующая проверка per-площадочного daily_limit — тем
    же местом в цикле.

    Токены, а не $ — потому что $-оценка (estimate_cost_usd) считается
    только для OpenAI; для бесплатных провайдеров (Groq/Gemini/
    OpenRouter/...) $-порог никогда не может сработать, а токены
    считаются для всех одинаково. При исчерпании токенов приложение
    действительно перестаёт откликаться и писать до завтра."""
    total_limit = _total_daily_limit(parameters)
    if (
        total_limit is not None
        and applied_log.applied_today_count_all() >= total_limit
    ):
        logger.info(
            f"Reached total daily application limit ({total_limit}) "
            "across all platforms combined."
        )
        return True
    token_limit = (parameters.get("limits") or {}).get("llm_daily_token_limit")
    if token_limit and daily_token_limit_reached(
        applied_log.path.parent, int(token_limit)
    ):
        logger.info(
            f"Reached daily LLM token limit ({token_limit}) — "
            "pausing applications/messages until tomorrow."
        )
        return True
    return False


def _job_salary_expectations(parameters: dict) -> str:
    """Зарплатные ожидания для score_job_fit — то же top-level поле
    salary_expectations из work_preferences.yaml, что уже используется
    в reply_answerer.py для авто-ответов на RU-площадках (HH и т.п.).
    LinkedIn использует отдельное поле в job_application_profile.yaml
    (доллары/год, см. search_and_apply_linkedin) — туда этот хелпер не
    подходит, там значение читается из уже загруженного profile."""
    return str(parameters.get("salary_expectations") or "")


def _job_max_applications(
    parameters: dict, source: Optional[str] = None
) -> int:
    """Лимит откликов за один прогон. Приоритет: job_max_applications
    внутри блока конкретной площадки (headhunter:/geekjob:/...,
    дашборд — колонка "Откликов за прогон" в таблице настроек) >
    limits.job_max_applications (общий дефолт, дашборд — панель
    "Лимиты откликов") > config.JOB_MAX_APPLICATIONS."""
    if source:
        source_config = parameters.get(source) or {}
        if "job_max_applications" in source_config:
            return int(source_config["job_max_applications"])
    return int(
        (parameters.get("limits") or {}).get(
            "job_max_applications", JOB_MAX_APPLICATIONS
        )
    )


FUNNEL_HEALTH_FILE = ".funnel_health.json"
# ponytail: пороги подобраны на глаз (не A/B-тестировались) — 5 подряд
# пустых поисков и 3 подряд прогона, где отклики шли (dry_run>0), но
# ни один не подтвердился (applied=0), пока auto_apply включён. Второе
# — сильнее сигнализирует о реальной поломке (не "вакансий сегодня
# нет", а "сайт поменялся, клик перестал находить кнопку"), поэтому
# порог ниже.
FUNNEL_ZERO_FOUND_THRESHOLD = 5
FUNNEL_STUCK_THRESHOLD = 3


def _update_funnel_health(
    parameters: dict, source: str, found: int, applied: int, dry_run: int
) -> None:
    """Самоконтроль: если площадка много прогонов подряд либо вообще
    ничего не находит (сломался поиск/вёрстка), либо пытается
    откликаться и каждый раз проваливается (сломалась кнопка отклика),
    шлём один алерт вместо того, чтобы это тихо копилось в логах,
    которые никто не читает каждый день."""
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        return
    path = Path(output_folder) / FUNNEL_HEALTH_FILE
    with state_file_lock(path):
        try:
            health = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            health = {}
        state = health.get(source) or {
            "zero_found_streak": 0,
            "stuck_streak": 0,
            "found_alerted": False,
            "stuck_alerted": False,
        }

        if found == 0:
            state["zero_found_streak"] += 1
        else:
            state["zero_found_streak"] = 0
            state["found_alerted"] = False

        auto_apply = bool((parameters.get(source) or {}).get("auto_apply"))
        if auto_apply and found > 0 and dry_run > 0 and applied == 0:
            state["stuck_streak"] += 1
        else:
            state["stuck_streak"] = 0
            state["stuck_alerted"] = False

        should_alert_found = (
            state["zero_found_streak"] >= FUNNEL_ZERO_FOUND_THRESHOLD
            and not state["found_alerted"]
        )
        should_alert_stuck = (
            state["stuck_streak"] >= FUNNEL_STUCK_THRESHOLD
            and not state["stuck_alerted"]
        )
        if should_alert_found:
            state["found_alerted"] = True
        if should_alert_stuck:
            state["stuck_alerted"] = True

        health[source] = state
        path.write_text(json.dumps(health, ensure_ascii=False), "utf-8")

    if should_alert_found:
        logger.warning(
            f"{source}: 0 вакансий найдено {state['zero_found_streak']} "
            "прогонов подряд — возможно, площадка поменяла вёрстку или "
            "заблокировала поиск."
        )
    if should_alert_stuck:
        logger.warning(
            f"{source}: {state['stuck_streak']} прогонов подряд вакансии "
            "находятся, но ни один отклик не подтвердился (все — "
            "dry-run) — похоже, кнопка отклика перестала находиться."
        )


def _log_funnel_summary(
    source: str,
    applied_log: AppliedLog,
    found: int,
    already_seen: int,
    run_start: datetime,
    parameters: Optional[dict] = None,
) -> None:
    """Сводка воронки отбора за прогон: сколько вакансий вообще нашли,
    сколько из них уже видели раньше (в LLM не пошли), сколько отсеял
    fit score, и сколько дошло до отклика/dry-run — чтобы по логам
    было видно настоящее узкое место (нехватка новых вакансий,
    слишком строгий порог score и т.д.), а не гадать по глубине
    пагинации. parameters — опционален только для обратной
    совместимости старых вызовов без самоконтроля (см.
    _update_funnel_health); без него алерты по этой площадке просто не
    считаются."""
    new_entries = applied_log.entries_since(source, run_start)
    low_fit = sum(1 for e in new_entries if e["status"] == "skipped_low_fit")
    easy_apply_failed = sum(
        1 for e in new_entries if e["status"] == "skipped_easy_apply_failed"
    )
    applied = sum(1 for e in new_entries if e["status"] == "applied")
    dry_run = sum(1 for e in new_entries if e["status"] == "dry_run")
    easy_apply_failed_part = (
        f" easy_apply_failed={easy_apply_failed}" if easy_apply_failed else ""
    )
    logger.info(
        f"[{source}] funnel: found={found} already_seen={already_seen} "
        f"low_fit={low_fit} applied={applied} dry_run={dry_run}"
        f"{easy_apply_failed_part}"
    )
    if parameters is not None:
        _record_last_run_summary(
            parameters, source, found, low_fit, applied, dry_run
        )
        _update_funnel_health(parameters, source, found, applied, dry_run)


LAST_RUNS_FILE = ".last_run_summary.json"


def _record_last_run_summary(
    parameters: dict,
    source: str,
    new: int,
    low_fit: int,
    applied: int,
    dry_run: int,
) -> None:
    """Итог последнего захода площадки — для карточки в интерфейсе: заход
    без новых вакансий ничего не пишет в журнал и выглядит как простой
    («новых 0» — это не поломка, а «всё уже просмотрено»)."""
    output_folder = parameters.get("outputFileDirectory")
    if not output_folder:
        return
    path = Path(output_folder) / LAST_RUNS_FILE
    with state_file_lock(path):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        data[source] = {
            "at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "new": new,
            "low_fit": low_fit,
            "applied": applied,
            "dry_run": dry_run,
        }
        path.write_text(json.dumps(data, ensure_ascii=False), "utf-8")


HH_CAPTCHA_WAIT_SECONDS = 180
# Сколько оценок подряд «ИИ недоступен», прежде чем бросить ход площадки.
AI_DOWN_STREAK = 3
HH_CAPTCHA_POLL_SECONDS = 2


class HhCaptchaDeferred(Exception):
    """The manual challenge was not completed during this HH turn."""


def _is_hh_manual_captcha(error: PlatformBlockedError) -> bool:
    message = str(error).casefold()
    return any(
        phrase in message
        for phrase in (
            "captcha",
            "капч",
            "робот",
            "verify you are a human",
            "not a robot",
            "картинк",
            "picture",
            "подозрительная активность",
            "проверка безопасности",
        )
    )


@platform_run("geekjob")
def search_geekjob(
    parameters: dict,
    llm_api_key: str,
    stop_event: Optional[threading.Event] = None,
):
    """
    Ищет на geekjob.ru вакансии по work_preferences.yaml. Если
    geekjob.auto_apply — true, откликается кликом на кнопку
    "Откликнуться" на странице вакансии — best-effort, НЕ проверено
    на живом залогиненном аккаунте (вход у geekjob.ru только через
    OAuth соцсетей, пароль пользователя здесь никогда не вводится,
    см. GeekjobSession), в отличие от HH/GetMatch. Если кнопка не
    найдётся — тихо считается dry-run, ничего не падает. Иначе — как
    раньше, каждое совпадение просто пишется как dry-run.
    """
    data_folder: Path = parameters["dataFolder"]
    resume_pdf_path = data_folder / RESUME_PDF
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' in {data_folder}."
        )

    gj_preferences = parameters.get("geekjob") or {}
    auto_apply = gj_preferences.get("auto_apply", False) is True

    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")

    if is_still_blocked(output_folder, "geekjob"):
        logger.warning("geekjob.ru is cooling down after a block — skipping.")
        return

    profile_dir = platform_session_dir(output_folder, "geekjob")

    # Вход — до поиска, а не после: если auto_apply включён, всё равно
    # придётся логиниться, чтобы откликаться — лучше сразу запросить
    # вход (быстро), чем заставлять ждать несколько минут поиска ради
    # окна логина в конце.

    client = GeekjobClient(profile_dir)
    client.allow_browser_fallback = gj_preferences.get("allow_browser_fallback", False) is True
    source: JobSource = GeekjobSource(client)
    try:
        with client:
            jobs = source.search(parameters)
    except PlatformBlockedError as e:
        logger.error(f"geekjob.ru appears to have blocked us: {e}")
        mark_blocked(output_folder, "geekjob")
        return
    logger.info(f"Found {len(jobs)} matching geekjob.ru vacancies.")
    if auto_apply and not has_saved_session(profile_dir, ("geekjob.ru",)):
        raise HttpSessionRequired("GeekJob: импортируйте HTTP-сессию перед отправкой откликов.")
    already_seen = sum(1 for job in jobs if applied_log.already_applied(job))
    run_start = datetime.now().astimezone()

    sent_count = 0
    job_max_applications = _job_max_applications(parameters, "geekjob")
    daily_limit = randomized_daily_limit(_daily_limit(parameters, "geekjob"))
    for job in jobs:
        if stop_event is not None and stop_event.is_set():
            logger.info("Stop requested — прерываю перед следующей вакансией.")
            break
        if sent_count >= job_max_applications:
            logger.info(
                f"Reached JOB_MAX_APPLICATIONS "
                f"({job_max_applications}) for this run."
            )
            break
        if _total_daily_limit_reached(parameters, applied_log):
            break
        if auto_apply and applied_log.applied_today_count("geekjob") >= daily_limit:
            break
        if applied_log.already_applied(job):
            continue

        fit = score_job_fit(
            resume_pdf_path,
            job,
            llm_api_key,
            salary_expectations=_job_salary_expectations(parameters),
        )
        tier = classify_fit(
            fit.score,
            _job_min_score(parameters),
            _job_suitability_score(parameters),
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
                applied = client.apply(job.link, profile_dir, cover_letter)
            except (SessionExpired, HttpSessionRequired) as e:
                logger.warning(f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена.")
                break
            except SubmissionUncertain as e:
                logger.warning(f"GeekJob: проверьте статус отклика {job.link}: {e}")
                applied_log.record(job, cover_letter, "", "submission_uncertain", fit.score, [str(e)])
                continue
            except PlatformBlockedError as e:
                logger.warning(f"GeekJob заблокирован: {e}")
                mark_blocked(output_folder, "geekjob")
                break
            except Exception as e:
                logger.exception(
                    f"geekjob apply form crashed for {job.role} at "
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
                    f"GeekJob: отклик не отправлен на {job.link}."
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

    _log_funnel_summary(
        "geekjob", applied_log, len(jobs), already_seen, run_start, parameters
    )


# {role}/{link} подставляются per-вакансия ({link} не используется в
# тексте по умолчанию — человек и так знает свою же вакансию, обратная
# ссылка выглядит как автосклейка). Короткое и человеческое — см.
# комментарий в search_telegram про то, почему не всё письмо целиком.
TELEGRAM_INTRO_TEMPLATE_DEFAULT = (
    "Здравствуйте! Увидел вашу вакансию «{role}» — заинтересовала. "
    "Если позиция ещё актуальна, расскажу немного о себе."
)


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
        job_max_applications = _job_max_applications(parameters, "telegram")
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
            if _total_daily_limit_reached(parameters, applied_log):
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

            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=_job_salary_expectations(parameters),
            )
            tier = classify_fit(
                fit.score,
                _job_min_score(parameters),
                _job_suitability_score(parameters),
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
                wait_before_telegram_message()
                intro_message = intro_template.format(
                    role=job.role, link=job.link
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

        _log_funnel_summary(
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
    None — ИИ недоступен: пост сохраняется как непроверенный только если
    пользователь не ограничил форматы работы."""
    try:
        parsed = parse_post(job.description, llm_api_key)
    except Exception as e:
        logger.warning(f"Не удалось разобрать пост {job.link}: {e}")
        parsed = {"company": "", "role": "", "salary": ""}
    job.company = parsed["company"] or job.company
    job.role = parsed["role"] or job.role
    job.salary = parsed["salary"] or job.salary
    selected_formats = work_formats(parameters)
    if (
        not (parameters.get("telegram") or {}).get("llm_vacancy_filter", True)
        and not selected_formats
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
    )
    if verdict is None:
        if work_formats(parameters):
            return False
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
        client.allow_browser_fallback = gm_preferences.get("allow_browser_fallback", False) is True
        source: JobSource = GetMatchSource(client)
        try:
            jobs = source.search(parameters)
        except PlatformBlockedError as e:
            logger.error(f"GetMatch appears to have blocked us: {e}")
            mark_blocked(output_folder, "getmatch")
            return
        logger.info(f"Found {len(jobs)} matching GetMatch vacancies.")
        if auto_apply and not has_saved_session(profile_dir, ("getmatch.ru",)):
            raise HttpSessionRequired("GetMatch: импортируйте HTTP-сессию перед отправкой откликов.")
        already_seen = sum(
            1 for job in jobs if applied_log.already_applied(job)
        )
        run_start = datetime.now().astimezone()

        sent_count = 0
        job_max_applications = _job_max_applications(parameters, "getmatch")
        daily_limit = randomized_daily_limit(_daily_limit(parameters, "getmatch"))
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
            if _total_daily_limit_reached(parameters, applied_log):
                break
            if auto_apply and applied_log.applied_today_count("getmatch") >= daily_limit:
                break
            if applied_log.already_applied(job):
                continue

            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=_job_salary_expectations(parameters),
            )
            tier = classify_fit(
                fit.score,
                _job_min_score(parameters),
                _job_suitability_score(parameters),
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
                    logger.warning(f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена.")
                    break
                except SubmissionUncertain as e:
                    logger.warning(f"GetMatch: проверьте статус отклика {job.link}: {e}")
                    applied_log.record(job, cover_letter, "", "submission_uncertain", fit.score, [str(e)])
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

        _log_funnel_summary(
            "getmatch",
            applied_log,
            len(jobs),
            already_seen,
            run_start,
            parameters,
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
    job_application_profile.yaml + resume.pdf, прикладывая
    резюме как есть (см. RESUME_PDF_LINKEDIN — отдельный файл под
    международные вакансии). Вход в аккаунт — вручную в открывшемся
    браузере (LinkedInSession), как и у остальных площадок проекта.
    Селекторы модалки Easy Apply (см. докстринг
    src/job_sources/linkedin/easy_apply.py) сверены на живой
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
    resume_pdf_path = data_folder / RESUME_PDF_LINKEDIN
    if resume_pdf_path.exists():
        logger.info(f"Using {RESUME_PDF_LINKEDIN} for LinkedIn.")
    else:
        resume_pdf_path = data_folder / RESUME_PDF
        logger.info(
            f"{RESUME_PDF_LINKEDIN} not found — falling back to "
            f"{RESUME_PDF} for LinkedIn (likely the wrong language "
            "for an international audience; add "
            f"{RESUME_PDF_LINKEDIN} to use a separate resume here)."
        )
    if not resume_pdf_path.exists():
        raise FileNotFoundError(
            f"Resume PDF not found: {resume_pdf_path}. Place your "
            f"resume as '{RESUME_PDF}' (or '{RESUME_PDF_LINKEDIN}' "
            f"for a LinkedIn-specific one) in {data_folder}."
        )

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
                from src.job_sources.linkedin.http_apply import LinkedInHTTPApplyUnavailable
                raise LinkedInHTTPApplyUnavailable("LinkedIn: HTTP Easy Apply пока недоступен")
            logger.info("LinkedIn: поиск завершён без запуска браузера.")
            return
        already_seen = sum(
            1 for job in jobs if applied_log.already_applied(job)
        )
        run_start = datetime.now().astimezone()

        resume_text = extract_pdf_text(str(resume_pdf_path))
        daily_limit = randomized_daily_limit(_linkedin_daily_limit(parameters))
        sent_count = 0
        no_modal_in_a_row = 0
        empty_description_in_a_row = 0
        job_max_applications = _job_max_applications(parameters, "linkedin")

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
            if _total_daily_limit_reached(parameters, applied_log):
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
            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=(
                    profile.salary_expectations.salary_range_usd or ""
                ),
            )
            tier = classify_fit(
                fit.score,
                _job_min_score(parameters),
                _job_suitability_score(parameters),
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
                # template="auto_plain": сгенерировано ДО заполнения
                # формы (не после, как раньше) — draft_answers в
                # dynamic_form.py может вставить это же письмо в поле
                # вроде "Cover letter"/"Why are you interested", если
                # оно есть у конкретной вакансии, а не только записать
                # в applied_log/дашборд как раньше (у Easy Apply нет
                # отдельного поля под PDF письма, но текстовое поле
                # под "почему вас заинтересовала вакансия" у некоторых
                # форм есть). Язык по-прежнему определяется по тексту
                # вакансии, а не закреплён, в отличие от остальных
                # площадок.
                cover_letter = generate_cover_letter_for_job(
                    resume_pdf_path,
                    job,
                    llm_api_key,
                    template="auto_plain",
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
                submitted, skip_reason = run_easy_apply(
                    session.driver,
                    job,
                    resume_pdf_path,
                    resume_text,
                    str(profile),
                    cover_letter,
                    llm_api_key,
                    dry_run=not auto_apply,
                    failure_log=output_folder / "easy_apply_failures.jsonl",
                )
            except (SessionExpired, HttpSessionRequired) as e:
                logger.warning(f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена.")
                break
            except SubmissionUncertain as e:
                logger.warning(f"LinkedIn: проверьте статус отклика {job.link}: {e}")
                applied_log.record(job, cover_letter, "", "submission_uncertain", fit.score, [str(e)])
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
                    "skipped_easy_apply_failed", "skipped_closed_posting"
                ] = (
                    "skipped_closed_posting"
                    if skip_reason == "closed"
                    else "skipped_easy_apply_failed"
                )
                if status_reason == "skipped_closed_posting":
                    applied_log.record(
                        job, "", "", status_reason, fit.score, fit.gaps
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

        _log_funnel_summary(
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
    браузере (HabrCareerSession, единый аккаунт Хабра, включая Google —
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
    client.allow_browser_fallback = hc_preferences.get("allow_browser_fallback", False) is True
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

    if auto_apply and not has_saved_session(profile_dir, ("career.habr.com", "habr.com")):
        raise HttpSessionRequired("Habr: импортируйте HTTP-сессию перед отправкой откликов.")

    sent_count = 0
    job_max_applications = _job_max_applications(parameters, "habr_career")
    daily_limit = randomized_daily_limit(
        _daily_limit(parameters, "habr_career")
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
            if _total_daily_limit_reached(parameters, applied_log):
                break
            if applied_log.already_applied(job):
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
                salary_expectations=_job_salary_expectations(parameters),
            )
            tier = classify_fit(
                fit.score,
                _job_min_score(parameters),
                _job_suitability_score(parameters),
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
                    logger.warning(f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена.")
                    break
                except SubmissionUncertain as e:
                    logger.warning(f"Habr: проверьте статус отклика {job.link}: {e}")
                    applied_log.record(job, cover_letter, "", "submission_uncertain", fit.score, [str(e)])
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
                    logger.warning(
                        f"Habr: отклик не отправлен на {job.link}."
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

    _log_funnel_summary(
        "habr_career",
        applied_log,
        len(jobs),
        already_seen,
        run_start,
        parameters,
    )


def _with_session_refresh(operation, login):
    """Retry once after a site confirms logout before any submission."""
    try:
        return operation()
    except SessionExpired:
        login()
        return operation()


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
        source: JobSource = AvitoSource(session.driver)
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
        job_max_applications = _job_max_applications(parameters, "avito")
        daily_limit = randomized_daily_limit(_daily_limit(parameters, "avito"))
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
            if _total_daily_limit_reached(parameters, applied_log):
                break
            if applied_log.already_applied(job):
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

            fit = score_job_fit(
                resume_pdf_path,
                job,
                llm_api_key,
                salary_expectations=_job_salary_expectations(parameters),
            )
            tier = classify_fit(
                fit.score,
                _job_min_score(parameters),
                _job_suitability_score(parameters),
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
                    applied = apply_to_avito_job(session.driver, job.link)
                except (SessionExpired, HttpSessionRequired) as e:
                    logger.warning(f"HTTP-сессия или форма недоступна: {e}. Отправка остановлена.")
                    break
                except SubmissionUncertain as e:
                    logger.warning(f"Avito: проверьте статус отклика {job.link}: {e}")
                    applied_log.record(job, cover_letter, "", "submission_uncertain", fit.score, [str(e)])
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

        _log_funnel_summary(
            "avito",
            applied_log,
            len(jobs),
            already_seen,
            run_start,
            parameters,
        )
    finally:
        session.quit()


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
    job_max_applications = _job_max_applications(parameters, "direct")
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
        tier = classify_fit(
            fit.score,
            _job_min_score(parameters),
            _job_suitability_score(parameters),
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
                "source": "Работа России: вакансия" if job.external_id.startswith("trudvsem-") else "Сайты компаний: текст вакансии",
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



# Keep manually completed browser forms alive while the user works on them.
_PREFILL_BROWSERS: list = []


def prefill_direct_application(
    parameters: dict, source: str, external_id: str
) -> list[str]:
    """Открывает окно Chrome с формой отклика на сайте компании и
    заполняет стандартные поля, резюме и письмо (Greenhouse, Lever).
    Вопросы компании и отправку делает человек — на отправке капча.
    Возвращает заполненные поля."""
    output_folder: Path = parameters["outputFileDirectory"]
    entry = AppliedLog(
        output_folder / "applied_log.json"
    ).find_by_source_and_external_id(source, external_id)
    if entry is None:
        raise ValueError("Заявка не найдена")
    return open_direct_form(
        parameters, entry["link"], entry.get("cover_letter", "")
    )


def _direct_applicant(parameters: dict) -> tuple[dict, Path, str]:
    """Кто откликается: личные данные, PDF резюме и текст резюме."""
    resume_yaml = Path(
        parameters.get("plainTextResumeFile")
        or parameters["dataFolder"] / PLAIN_TEXT_RESUME_YAML
    )
    from src.direct import forms_agent

    text = resume_yaml.read_text(encoding="utf-8") if resume_yaml.exists() else ""
    person = (yaml.safe_load(text) or {}).get("personal_information") or {}
    resume_pdf = parameters["dataFolder"] / RESUME_PDF_LINKEDIN
    if not resume_pdf.exists():
        resume_pdf = parameters["dataFolder"] / RESUME_PDF
    if resume_pdf.exists():  # резюме YAML часто пустое — текст и контакты из PDF
        try:
            from pdfminer.high_level import extract_text

            pdf_text = extract_text(str(resume_pdf))
            text = text if text.strip() else pdf_text
            person = forms_agent.applicant(pdf_text, person)
            other = parameters["dataFolder"] / RESUME_PDF  # контактов нет в одном PDF — бывают в другом
            if other != resume_pdf and other.exists():
                person = forms_agent.applicant(extract_text(str(other)), person)
        except Exception as e:  # noqa: BLE001 — битый PDF: останется то, что есть
            logger.warning(f"Резюме PDF для анкет: {e}")
    return person, resume_pdf, text


def _form_own_answers(parameters: dict, person: dict, resume_pdf: Path):
    """Ответы без ИИ: контакты из резюме, анкета о себе, выученные ответы."""
    from src.direct import forms_agent
    from src.hh_engine import ai_config

    hh_dir = parameters["dataFolder"] / "hh"
    profile, learned = ai_config.load_profile(hh_dir), ai_config.load_learned(hh_dir)
    pdf = str(resume_pdf) if resume_pdf.exists() else ""
    return lambda questions: forms_agent.known_answers(questions, person, profile, learned, pdf)


def open_direct_form(parameters: dict, link: str, cover_letter: str = "") -> list[str]:
    """Окно Chrome с предзаполненной анкетой: дозаполняет и жмёт
    «Отправить» человек. Окно живёт, пока его не закроют."""
    from src.direct import forms_agent

    output_folder: Path = parameters["outputFileDirectory"]
    person, resume_pdf, _ = _direct_applicant(parameters)
    if forms_agent.is_chat_form(link) or not any(h in link for h in ("greenhouse.io", "lever.co")):
        # форма из чата или с любого сайта: с ответами агента и своими
        answers = (forms_agent.FormStore(output_folder).all().get(link) or {}).get("answers") or {}
        driver = init_browser(output_folder / ".chrome_profile_direct")
        _PREFILL_BROWSERS.append(driver)
        forms_agent.fill_saved(driver, link, answers, own=_form_own_answers(parameters, person, resume_pdf))
        return list(answers)
    driver = init_browser(output_folder / ".chrome_profile_direct")
    _PREFILL_BROWSERS.append(driver)
    return prefill_application(driver, link, person, resume_pdf, cover_letter)


DOSSIER_TRIED_FILE = "dossier_tried.json"


def fill_missing_emails(parameters: dict, limit: int = 10) -> int:
    """Компании Базы без почты: ищем адрес на их сайте (страницы «Контакты»,
    «Карьера») и в Hunter — по разу на компанию, не больше limit за заход.
    Сайт — из домена почты и ссылок в тексте вакансии; нет ни того, ни
    другого — пропускаем. Только HTTP, без браузера. Сколько нашли."""
    output_folder: Path = parameters["outputFileDirectory"]
    book = ContactBook(output_folder)
    tried_path = output_folder / DOSSIER_TRIED_FILE
    tried = set(json.loads(tried_path.read_text(encoding="utf-8"))) if tried_path.exists() else set()
    hunter_key = ConfigValidator.load_yaml(parameters["secretsFile"]).get("hunter_api_key") or ""
    found = done = 0
    for key, card in book.all().items():
        if done >= limit:
            break
        if key in tried or not card.get("company") or any(c["kind"] == "email" for c in card.get("contacts", [])):
            continue
        if not candidate_websites(card):
            continue
        tried.add(key)
        done += 1
        try:
            dossier = collect_dossier(card, hunter_key)
        except Exception as e:  # noqa: BLE001 — сайт не ответил: следующая компания
            logger.warning(f"Почта с сайта {card['company']}: {e}")
            continue
        emails = [{**c, "source": f"Сайт компании: {c.get('source', '')}"} for c in dossier["contacts"] if c["kind"] == "email"]
        if emails:
            book.add(card["company"], emails, website=dossier["website"])
            found += 1
    tried_path.write_text(json.dumps(sorted(tried), ensure_ascii=False), encoding="utf-8")
    return found


def run_direct_forms(parameters: dict, stop_event=None, only: str = "") -> dict[str, int]:
    """Агент анкет: проходит вакансии «Сайтов компаний» из Базы с формой
    на Greenhouse/Lever и по режиму direct.form_mode отправляет сам или
    оставляет человеку (src/direct/forms_agent.py). only — одна анкета
    (кнопка «Заполнить с агентом» на карточке Переписки)."""
    from src.direct import forms_agent
    from src.hh_engine import ai_config

    output_folder: Path = parameters["outputFileDirectory"]
    store = forms_agent.FormStore(output_folder)
    hh_dir = parameters["dataFolder"] / "hh"
    if (hh_dir / "resumes.json").exists():
        from src.hh_engine.session import query_worker

        try:  # формы, которые работодатели прислали в чаты hh
            chats = query_worker(hh_dir, "chat", json.dumps({"action": "list"}))
            forms_agent.collect_chat_forms(chats.get("items") or [], store)
        except Exception as e:  # noqa: BLE001 — без hh остаются анкеты с сайтов
            logger.warning(f"Чаты hh для анкет: {e}")
    items = forms_agent.queue(ContactBook(output_folder).all(), store)
    if only:
        items = [i for i in items if i["link"] == only]
    if not items:
        return {}
    person, resume_pdf, resume_text = _direct_applicant(parameters)
    facts = f"Резюме:\n{resume_text[:6000]}{ai_config.profile_text(hh_dir)}"
    prefs = forms_agent.settings(parameters)
    counts = forms_agent.run(
        items,
        prefs,
        store,
        new_driver=lambda: init_browser(output_folder / ".chrome_profile_direct"),
        # Greenhouse и Lever — знакомые поля по месту; любой другой сайт —
        # общий движок: прочитает подписи и типы полей сам
        prefill=lambda driver, link: (
            prefill_application(driver, link, person, resume_pdf, "")
            if any(h in link for h in ("greenhouse.io", "lever.co"))
            else forms_agent.open_page(driver, link)
        ),
        ask=lambda system, user: ai_config.ask(hh_dir, system, user),
        facts=facts,
        stop=(lambda: stop_event.is_set()) if stop_event is not None else None,
        own=_form_own_answers(parameters, person, resume_pdf),
    )
    return counts


_EMAILED = "уже писали вручную"
_COMPANY_WRITTEN = "этой компании уже писали"


def _live_campaign_item(
    store: "CampaignStore", campaign_id: str, email: str
) -> Optional[dict]:
    """Актуальная запись адреса в кампании. Список адресов и снимок
    кампании берутся в момент старта отправки; если за это время кампанию
    или адрес удалили, письмо уходить не должно (раньше уходило, пока
    жив черновик во «Входящих»)."""
    live = store.get(campaign_id)
    return ((live or {}).get("items") or {}).get(email)


def _emailed_directly(book: ContactBook, email: str) -> bool:
    """Контакту уже написали не из рассылки — кнопкой под постом
    Telegram-парсера или из «Входящих» (_mark_contact_mail ставит sent_at).
    Второе письмо рассылка не шлёт: кто отправил первым, тот и отправил."""
    return any(
        c.get("sent_at") and c["value"].lower() == email.lower()
        for card in book.all().values()
        for c in card["contacts"]
    )


def _company_already_written(
    book: ContactBook, store: CampaignStore, email: str
) -> bool:
    """Компании этого адреса уже отправили письмо — рассылкой или вручную,
    на другой её адрес: второе не шлём (одна компания — одно письмо)."""
    email = email.lower()
    card = next(
        (
            c
            for c in book.all().values()
            if any(x["value"].lower() == email for x in c["contacts"])
        ),
        None,
    )
    if card is None:
        return False
    others = {
        x["value"].lower()
        for x in card["contacts"]
        if x["kind"] == "email" and x["value"].lower() != email
    }
    if any(
        x.get("sent_at")
        for x in card["contacts"]
        if x["value"].lower() in others
    ):
        return True
    return any(
        item["status"] in ("sent", "replied")
        for campaign in store.all().values()
        for other, item in campaign["items"].items()
        if other in others
    )


def start_campaign_job(
    parameters: dict,
    llm_api_key: str,
    campaign_id: str,
    kind: str,
    resume_path: Optional[Path] = None,
) -> CampaignJob:
    """kind="prepare" — письмо по промту для каждого адреса «pending»
    (черновик во «Входящих»); kind="send" — отправка черновиков по одному
    через Gmail с паузой 1–2 мин, резюме во вложении, до дневного лимита;
    kind="followups" — отправка готовых напоминаний (в той же ветке)."""
    output_folder: Path = parameters["outputFileDirectory"]
    store = CampaignStore(output_folder)
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    book = ContactBook(output_folder)
    campaign = store.get(campaign_id)
    if campaign is None:
        raise ValueError("Рассылка не найдена")

    if kind == "prepare":
        positions = parameters.get("positions") or []
        # Порциями по дневному лимиту: 3000 писем разом — 3000 запросов к
        # ИИ и письма, которые уйдут через месяцы. Следующую порцию
        # готовит _prepare_campaign_batches на следующий день.
        limit = mail_guard.plan(parameters, output_folder)["limit"]
        ready = sum(
            1
            for item in campaign["items"].values()
            if item["status"] == "draft"
        )

        def freshness(email: str) -> str:
            # Свежие компании Базы — первыми: они актуальнее.
            card = book.get(campaign["items"][email]["key"]) or {}
            found = next(
                (
                    c.get("found_at", "")
                    for c in card.get("contacts", [])
                    if c["value"].lower() == email
                ),
                "",
            )
            return found or card.get("created_at", "")

        pending = [
            e
            for e, item in campaign["items"].items()
            if item["status"] == "pending"
        ]
        emails = sorted(pending, key=freshness, reverse=True)[
            : max(0, limit - ready)
        ]
        # Новая порция ждёт вашего «Отправить все» (Рассылка / Главная) — если
        # только вы не включили «отправлять новые порции сам» и эта
        # рассылка уже отправляла (первую порцию вы смотрите всегда).
        auto_send = bool(
            (parameters.get("direct") or {}).get("auto_send")
        ) and any(
            item["status"] in ("sent", "replied", "bounced")
            for item in campaign["items"].values()
        )
        store.update(
            campaign_id,
            batch_day=datetime.now().astimezone().date().isoformat(),
            sending=auto_send,
        )

        def step(email: str) -> Optional[str]:
            item = campaign["items"][email]
            if _emailed_directly(book, email):
                store.update_item(
                    campaign_id, email, status="skipped", reason=_EMAILED
                )
                return None
            if _company_already_written(book, store, email):
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason=_COMPANY_WRITTEN,
                )
                return None
            card = book.get(item["key"]) or {"company": item["company"]}
            contact: dict = next(
                (
                    c
                    for c in card.get("contacts", [])
                    if c["value"].lower() == email
                ),
                {},
            )
            vacancy = (card.get("vacancies") or [{}])[-1]
            russian = company_uses_russian(card)
            resume_pdf = resolve_resume(parameters, "email", russian)
            if resume_pdf is None:
                store.update_item(
                    campaign_id,
                    email,
                    status="failed",
                    reason="Не найдено резюме для вложения",
                )
                return None
            name = candidate_name(parameters, resume_pdf)
            try:
                letter = generate_company_email(
                    resume_pdf,
                    name,
                    vacancy.get("title")
                    or (positions[0] if positions else "Python Developer"),
                    card,
                    contact.get("name", ""),
                    llm_api_key,
                    parameters,
                )
            except Exception as e:
                store.update_item(
                    campaign_id,
                    email,
                    status="failed",
                    reason=f"LLM: {e}"[:200],
                )
                return None
            code = drafts.add(
                email,
                letter["text"],
                "email",
                vacancy.get("link", ""),
                channel="email",
                subject=letter["subject"],
                campaign=campaign_id,
                russian=russian,
                resume=resume_relative_name(parameters, resume_pdf),
            )
            store.update_item(
                campaign_id, email, status="draft", code=code, reason=""
            )
            return None

        job = CampaignJob(
            campaign_id,
            "prepare",
            emails,
            step,
            pause=False,
        )
    elif kind == "followups":
        emails = [
            e
            for e, item in campaign["items"].items()
            if item.get("follow_up_code")
            and not item.get("followed_up_at")
            and drafts.get(item["follow_up_code"]) is not None
        ]

        def step(email: str) -> Optional[str]:
            live_item = _live_campaign_item(store, campaign_id, email)
            if (
                live_item is None
                or not live_item.get("follow_up_code")
                or book.get(live_item["key"]) is None
            ):
                logger.info(
                    f"Напоминание: {email} удалён из кампании — пропускаю."
                )
                return None
            result = send_hr_draft(parameters, live_item["follow_up_code"])
            if not result.startswith("Отправлено"):
                logger.warning(f"Напоминание {email}: {result}")
            return None

        job = CampaignJob(campaign_id, "followups", emails, step, pause=True)
    else:
        emails = [
            e
            for e, item in campaign["items"].items()
            if item["status"] == "draft"
        ]
        # «Отправлять» — режим рассылки, а не разовый прогон: что не ушло
        # сегодня (лимит, вечер, выходные), check_campaign_sending
        # продолжит в следующее время отправки.
        store.update(
            campaign_id,
            sending=True,
            resume=str(resume_path or ""),
            alerted="",
        )

        def step(email: str) -> Optional[str]:
            guard = mail_guard.plan(parameters, output_folder)
            if not guard["can_send"]:
                return guard["reason"]
            live_item = _live_campaign_item(store, campaign_id, email)
            if live_item is None or live_item["status"] != "draft":
                logger.info(
                    f"Рассылка: {email} удалён из кампании или уже не "
                    "черновик — пропускаю."
                )
                return None
            code = live_item["code"]
            if book.get(live_item["key"]) is None:
                # Контакт удалили из базы, пока шла отправка.
                drafts.remove(code)
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason="контакт удалён из базы",
                )
                return None
            if drafts.get(code) is None:
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason="черновик удалён в «Общении»",
                )
                return None
            if _emailed_directly(book, email):
                drafts.remove(code)
                store.update_item(
                    campaign_id, email, status="skipped", reason=_EMAILED
                )
                return None
            if _company_already_written(book, store, email):
                drafts.remove(code)
                store.update_item(
                    campaign_id,
                    email,
                    status="skipped",
                    reason=_COMPANY_WRITTEN,
                )
                return None
            sent_draft = drafts.get(code) or {}
            result = send_hr_draft(parameters, code, attachment=resume_path)
            if _gmail_auth_failed(result):
                # Пароль приложения отозван/сменён — все письма упадут так же.
                # Стоп и один сигнал; снимется, когда сохраните новый пароль.
                store.update(
                    campaign_id,
                    error="Gmail не принял пароль приложения — создайте "
                    "новый в Настройках → Почта и письма",
                )
                return "Gmail не принял пароль приложения"
            if is_network_error(result):
                # Почта недоступна (VPN, обрыв) — упадут и остальные письма.
                # Стоп до следующей проверки, письмо остаётся черновиком.
                return GMAIL_UNREACHABLE_HINT
            if result.startswith("Отправлено"):
                store.update_item(
                    campaign_id,
                    email,
                    status="sent",
                    sent_at=datetime.now().astimezone().isoformat(),
                    reason="",
                    subject=sent_draft.get("subject", ""),
                    text=sent_draft.get("text", ""),
                )
                return None
            if result.startswith("⏸"):
                return result[2:]  # остальные останутся черновиками до завтра
            store.update_item(
                campaign_id, email, status="failed", reason=result[:200]
            )
            return None

        job = CampaignJob(
            campaign_id,
            "send",
            emails,
            step,
            pause=lambda: mail_guard.human_pause(
                mail_guard.plan(parameters, output_folder)
            ),
        )
    job.start()
    return job


def _check_campaign_mail(parameters: dict, credentials: dict) -> None:
    """Ответы и возвраты по письмам из рассылок."""
    output_folder: Path = parameters["outputFileDirectory"]
    store = CampaignStore(output_folder)
    sent = {
        email: (cid, c["name"], item["company"])
        for cid, c in store.all().items()
        for email, item in c["items"].items()
        if item["status"] == "sent"
    }
    if not sent:
        return
    for email in bounced_addresses(credentials, list(sent)):
        store.update_item(
            sent[email][0],
            email,
            status="bounced",
            reason="адрес не существует (возврат)",
            bounced_at=datetime.now().astimezone().isoformat(),
        )
    replied = senders_replied(credentials, [e for e in sent])
    for email in replied:
        cid, name, company = sent[email]
        store.update_item(
            cid,
            email,
            status="replied",
            replied_at=datetime.now().astimezone().isoformat(),
        )
    _draft_campaign_follow_ups(parameters, store, set(replied))


def _mark_contact_mail(
    output_folder: Path, draft: dict, message_id: str
) -> None:
    now_iso = datetime.now().astimezone().isoformat()
    fields = (
        {"followed_up_at": now_iso}
        if draft["kind"] == "follow_up"
        else {
            "sent_at": now_iso,
            "message_id": message_id,
            "subject": draft.get("subject", ""),
            "job_link": draft.get("job_link", ""),
        }
    )
    book = ContactBook(output_folder)
    if not book.update_contact(draft["contact"], **fields):
        book.add(
            "",
            [
                {
                    "kind": "email",
                    "value": draft["contact"],
                    "source": "письмо HR",
                    **fields,
                }
            ],
        )


def _check_contact_book_mail(
    parameters: dict, credentials: dict, llm_api_key: str = ""
) -> None:
    """Ответы, возвраты и напоминания по письмам, отмеченным на контактах
    Базы (не из рассылок и не к откликам) — так же, как у рассылок."""
    output_folder: Path = parameters["outputFileDirectory"]
    book = ContactBook(output_folder)
    sent = {
        c["value"].lower(): (card.get("company") or c["value"], c, key)
        for key, card in book.all().items()
        for c in card["contacts"]
        if c["kind"] == "email"
        and c.get("sent_at")
        and not c.get("replied_at")
        and not c.get("bounced_at")
    }
    if not sent:
        return
    now = datetime.now().astimezone()
    bounced = {a.lower() for a in bounced_addresses(credentials, list(sent))}
    for email in bounced:
        book.update_contact(email, bounced_at=now.isoformat())
    replied = {
        a.lower() for a in senders_replied(credentials, list(sent))
    } - bounced
    # "Не пишите нам больше" — компания есть, но текст ответа никогда
    # не читался, только факт "ответили" — do_not_contact выставлялся
    # исключительно вручную чипом в Базе. Смотрим только тех, кто уже
    # найден отвечавшим (не весь sent) и только если есть ключ ИИ —
    # без него просто помечаем "ответили", как раньше.
    opted_out: set[str] = set()
    if replied and llm_api_key:
        try:
            for email, body in reply_texts(credentials, list(replied)).items():
                if body.strip() and looks_like_opt_out(body, llm_api_key):
                    opted_out.add(email)
        except Exception as e:
            logger.warning(f"Не удалось разобрать ответы на 'не писать': {e}")
    for email in replied:
        book.update_contact(email, replied_at=now.isoformat())
        if email in opted_out:
            book.update([sent[email][2]], do_not_contact=True)
    days = int((parameters.get("direct") or {}).get("follow_up_days", 7))
    if days <= 0:
        return
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    for email, (company, c, _key) in sent.items():
        if (
            email in bounced
            or email in replied
            or c.get("follow_up_code")
            or c.get("followed_up_at")
            or now - datetime.fromisoformat(c["sent_at"])
            < timedelta(days=days)
        ):
            continue
        subject = c.get("subject") or ""
        code = drafts.add(
            c["value"],
            FOLLOW_UP_TEXT if _looks_russian(subject) else FOLLOW_UP_TEXT_EN,
            "follow_up",
            c.get("job_link", ""),
            channel="email",
            subject=subject if subject.startswith("Re:") else f"Re: {subject}",
            in_reply_to=c.get("message_id", ""),
        )
        book.update_contact(email, follow_up_code=code)


def _gmail_auth_failed(result: str) -> bool:
    return result.startswith("Не удалось отправить") and any(
        m in result
        for m in (
            "535",
            "Username and Password",
            "Authentication",
            "BadCredentials",
        )
    )


def check_campaign_sending(parameters: dict, llm_api_key: str) -> None:
    """Раз в 5 минут, пока открыт дашборд (не зависит от «▶ Запустить»):
    следующая порция писем (раз в день) и продолжение начатых рассылок,
    когда снова можно — время отправки, лимит, нет волны возвратов."""
    output_folder: Path = parameters["outputFileDirectory"]
    if is_paused(output_folder):
        return  # «Пауза на всё»: ни новых порций, ни отправки
    _prepare_campaign_batches(parameters, llm_api_key)
    if not mail_guard.plan(parameters, output_folder)["can_send"]:
        return
    for cid, campaign in CampaignStore(output_folder).all().items():
        if (
            campaign.get("sending")
            and not campaign.get("error")
            and not CampaignJob.RUNNING.get(cid)
            and any(
                item["status"] == "draft"
                for item in campaign["items"].values()
            )
        ):
            resume = (
                Path(campaign["resume"]) if campaign.get("resume") else None
            )
            start_campaign_job(parameters, llm_api_key, cid, "send", resume)
            return  # по одной рассылке за раз — лимит общий


def stop_campaign_sending(output_folder: Path) -> int:
    """«Пауза на всё»: идущие отправки писем останавливаются после текущего
    письма. Рассылки остаются «в отправке» и продолжат сами, когда пауза
    снята (check_campaign_sending). Возвращает, сколько остановили."""
    stopped = 0
    for job in list(CampaignJob.RUNNING.values()):
        if job.kind in ("send", "followups") and job.is_alive():
            job.stop()
            stopped += 1
    return stopped


def _prepare_campaign_batches(parameters: dict, llm_api_key: str) -> None:
    """Раз в день — следующая порция писем начатой рассылки: когда прошлая
    порция отправлена (черновиков нет), а в очереди ещё есть адреса.
    Готовые письма ждут отправки во вкладке «Рассылка»."""
    store = CampaignStore(parameters["outputFileDirectory"])
    today = datetime.now().astimezone().date().isoformat()
    for cid, campaign in store.all().items():
        statuses = [item["status"] for item in campaign["items"].values()]
        if (
            campaign.get("batch_day")
            and campaign["batch_day"] != today
            and "pending" in statuses
            and "draft" not in statuses
            and not CampaignJob.RUNNING.get(cid)
        ):
            start_campaign_job(parameters, llm_api_key, cid, "prepare")


def _draft_campaign_follow_ups(
    parameters: dict, store: CampaignStore, replied: set
) -> None:
    """Кто молчит direct.follow_up_days (7) дней после письма рассылки —
    одно короткое напоминание в той же ветке, черновиком на просмотр
    (вкладка «Рассылка»). Язык — как у исходного письма."""
    days = int((parameters.get("direct") or {}).get("follow_up_days", 7))
    if days <= 0:
        return
    drafts = DraftStore(parameters["outputFileDirectory"] / HR_DRAFTS_FILE)
    now = datetime.now().astimezone()
    for cid, campaign in store.all().items():
        created = 0
        for email, item in campaign["items"].items():
            if (
                item["status"] != "sent"
                or email in replied
                or item.get("follow_up_code")
                or item.get("followed_up_at")
                or not item.get("sent_at")
                or now - datetime.fromisoformat(item["sent_at"])
                < timedelta(days=days)
            ):
                continue
            subject = item.get("subject") or ""
            code = drafts.add(
                email,
                (
                    FOLLOW_UP_TEXT
                    if _looks_russian(subject)
                    else FOLLOW_UP_TEXT_EN
                ),
                "follow_up",
                "",
                channel="email",
                campaign=cid,
                subject=(
                    subject if subject.startswith("Re:") else f"Re: {subject}"
                ),
                in_reply_to=item.get("message_id", ""),
            )
            store.update_item(cid, email, follow_up_code=code)
            created += 1


def check_email_replies(parameters: dict, llm_api_key: str) -> None:
    """Кто из HR, которым ушло письмо, ответил (IMAP, только чтение) —
    этап "ответили". Кто молчит direct.follow_up_days
    (по умолчанию 7) — одно напоминание в той же ветке черновиком."""
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    credentials = secrets.get("email") or {}
    if not credentials.get("address") or not credentials.get("app_password"):
        return
    output_folder: Path = parameters["outputFileDirectory"]
    try:
        _check_campaign_mail(parameters, credentials)
    except Exception as e:
        logger.warning(f"Не удалось проверить ответы по рассылкам: {e}")
    try:
        _check_contact_book_mail(parameters, credentials, llm_api_key)
    except Exception as e:
        logger.warning(f"Не удалось проверить ответы на письма из Базы: {e}")
    applied_log = AppliedLog(output_folder / "applied_log.json")
    waiting = [
        e
        for e in applied_log.find_by_company("")
        if e.get("outreach_email") and not e.get("email_replied")
    ]
    replied = senders_replied(
        credentials, sorted({e["outreach_email"] for e in waiting})
    )
    days = int((parameters.get("direct") or {}).get("follow_up_days", 7))
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    now = datetime.now().astimezone()
    for entry in waiting:
        if entry["outreach_email"] in replied:
            applied_log.update_fields(
                entry["source"], entry["external_id"], email_replied=True
            )
            if not entry.get("stage"):
                applied_log.set_stage(
                    entry["source"], entry["external_id"], "replied"
                )
        elif (
            days > 0
            and not entry.get("email_followed_up")
            and now - datetime.fromisoformat(entry["outreach_sent_at"])
            >= timedelta(days=days)
        ):
            code = drafts.add(
                entry["outreach_email"],
                FOLLOW_UP_TEXT,
                "follow_up",
                entry["link"],
                channel="email",
                subject=f"Re: {entry['title']} — отклик",
                in_reply_to=entry.get("outreach_message_id", ""),
            )
            applied_log.update_fields(
                entry["source"], entry["external_id"], email_followed_up=True
            )


ALL_SOURCES: list[Tuple[str, Callable[..., Any]]] = [
    ("geekjob", search_geekjob),
    ("telegram", search_telegram),
    ("getmatch", search_getmatch),
    ("linkedin", search_and_apply_linkedin),
    ("habr_career", search_and_apply_habr_career),
    ("avito", search_and_apply_avito),
    ("direct", search_direct),
]


def run_selected_sources(
    names: list[str],
    parameters: dict,
    llm_api_key: str,
    dry_run: bool = False,
    on_source_start: Optional[Callable[[str], None]] = None,
    stop_event: Optional[threading.Event] = None,
) -> None:
    """Прогоняет выбранные источники подряд, изолированно друг от
    друга (падение одного не останавливает остальные), с небольшой
    паузой между источниками — чтобы переключение между
    площадками подряд не выглядело скриптованным. dry_run=True
    (дашборд — кнопка "Тестовый прогон") временно гасит auto_apply
    каждого выбранного источника в переданном parameters, не трогая
    сам файл work_preferences.yaml — каждый search_and_apply_* и так
    уже умеет работать без реальной отправки (см. "status = dry_run"
    в каждом из них), просто раньше это можно было включить только
    вручную сняв галочку "Автоотклик" в настройках самой площадки."""
    source_map = dict(ALL_SOURCES)
    selected = [
        (name, source_map[name]) for name in names if name in source_map
    ]
    if dry_run:
        parameters = dict(parameters)
        for name, _ in selected:
            override = {**(parameters.get(name) or {}), "auto_apply": False}
            if name == "telegram":
                # telegram не читает auto_apply вообще — реальную
                # отправку сообщений контактам гасит auto_message (см.
                # search_telegram), это его аналог auto_apply.
                override["auto_message"] = False
            parameters[name] = override
    set_cover_letter_options(parameters.get("limits") or {})
    set_selection_rules((parameters.get("limits") or {}).get("selection_rules", ""))
    output_folder = parameters.get("outputFileDirectory")
    for index, (name, search_fn) in enumerate(selected):
        if stop_event is not None and stop_event.is_set():
            logger.info(f"Stop requested — прерываю перед {name}.")
            break
        logger.info(f"=== {name} ===")
        if on_source_start:
            on_source_start(name)
        run_at = datetime.now()
        interval_hours = (parameters.get(name) or {}).get(
            "interval_hours", DEFAULT_INTERVAL_HOURS
        )
        next_run = run_at + timedelta(hours=interval_hours)
        try:
            search_fn(parameters, llm_api_key, stop_event=stop_event)
        except Exception as e:
            logger.exception(f"{name} failed, continuing with the rest: {e}")
            if output_folder:
                record_run_result(
                    output_folder,
                    name,
                    "error",
                    next_run,
                    run_at,
                    error=str(e),
                )
        else:
            # ponytail: без этого "Последний запуск"/статус на дашборде
            # обновлял только фоновый демон (Scheduler.run_once) — ручной
            # запуск ("Запустить выбранные") молча уходил мимо
            # .scheduler_state.json, и карточка площадки годами показывала
            # устаревший результат последнего planового тика, даже когда
            # ручные прогоны реально шли один за другим.
            if output_folder:
                record_run_result(output_folder, name, "ok", next_run, run_at)

        if index < len(selected) - 1:
            wait_between_sources()


def run_all_sources(parameters: dict, llm_api_key: str) -> None:
    run_selected_sources(
        [name for name, _ in ALL_SOURCES], parameters, llm_api_key
    )


def _is_own_hh_message(entry: dict, text: str) -> bool:
    """fetch_new_employer_messages берёт последний элемент чата с
    data-qa*="chat-message" — им бывает кусок нашего же письма (8.10, ТД
    ГраСС: приложение собралось «ответить» на своё сопроводительное). Своё
    узнаём по тексту. ponytail: письма старше cover_letter_retention_days
    вычищаются — тогда страхует только классификатор ниже; точнее —
    различать автора по разметке чата, когда её проверят вживую."""
    sample = " ".join(text.split())[:80]
    ours = [entry.get("cover_letter") or ""]
    if entry.get("reminder_sent_at"):
        ours.append(hh_reminder_text(entry))
    return bool(sample) and any(
        sample in " ".join(own.split()) for own in ours if own
    )


def _stored_hh_vacancy_url(
    applied_log: AppliedLog, external_id: str
) -> Optional[str]:
    """Возвращает проверенную ссылку вакансии из локального журнала HH."""
    entry = applied_log.find_by_source_and_external_id(
        "headhunter", external_id
    )
    vacancy_url = entry.get("link") if entry else None
    if isinstance(vacancy_url, str) and re.match(
        r"^https://(?:[a-z0-9-]+\.)?hh\.ru/vacancy/\d+", vacancy_url
    ):
        return vacancy_url
    return None


HH_REMINDERS_PER_RUN = 5


def _hh_chat_allowed(entry: dict) -> bool:
    """Можно ли сейчас писать в чат этого отклика из плановой проверки:
    не закрыт навсегда (архив/недоступна) и не в суточной паузе после
    неудачи — см. _hh_chat_send."""
    if entry.get("chat_closed"):
        return False
    retry_after = entry.get("chat_retry_after")
    return not retry_after or (
        datetime.fromisoformat(retry_after) <= datetime.now().astimezone()
    )


# Досылка письма — только к откликам последних суток (форма не открылась,
# вышло время, ИИ не ответил): к старым вакансиям письмо через дни не к
# месту, а 8.10 досылка по ~140 старым откликам держала круг площадок
# ~5 часов. Попыток (чат/генерация) за заход — не больше
# _MAX_LETTER_FOLLOWUPS_PER_CHECK.
HH_LETTER_FOLLOWUP_HOURS = 24
_MAX_LETTER_FOLLOWUPS_PER_CHECK = 5


def check_telegram_replies(parameters: dict, llm_api_key: str) -> None:
    """Проверяет личные диалоги, заведённые search_telegram
    (telegram.auto_message), на новые ответы контактов: записывает ответ
    в «Общение», обновляет этап и готовит черновик без автоответа."""
    flush_telegram_scheduled(parameters)
    if gateway_state()["alive"]:
        return  # ответы HR шлюз ловит сам, в момент прихода
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    tg_secrets = secrets.get("telegram") or {}
    api_id = tg_secrets.get("api_id")
    api_hash = tg_secrets.get("api_hash")
    if not api_id or not api_hash:
        return

    output_folder: Path = parameters["outputFileDirectory"]
    conversations = TelegramConversations(
        output_folder / "telegram_conversations.json"
    )
    active_conversations = conversations.all()
    if not active_conversations:
        return

    with TelegramSourceClient(
        int(api_id), api_hash, output_folder / ".telegram_session"
    ) as client:
        for conv in active_conversations:
            contact = conv["contact"]
            try:
                new_messages = client.new_incoming_messages(
                    contact, conv.get("last_incoming_id", 0)
                )
            except Exception as e:
                logger.warning(f"Failed to poll @{contact} on Telegram: {e}")
                continue
            for message in reversed(new_messages):
                text = (message.text or "").strip()
                if not text:
                    continue
                conversations.record_inbound(
                    contact, text, message.id, message.date
                )
                _react_to_hr_reply(parameters, llm_api_key, conv, text)

    _draft_follow_ups(parameters, conversations)


HR_DRAFTS_FILE = ".hr_reply_drafts.json"


def flush_telegram_scheduled(parameters: dict) -> None:
    """Отложенные сообщения Telegram («Утром, в 10:00» из «Общения»,
    автоотправка), когда шлюза нет: он, если работает, отправляет их сам.
    Зовётся из проверки ответов Telegram и из тикера окна."""
    output_folder: Path = parameters["outputFileDirectory"]
    if gateway_state()["alive"] or is_paused(output_folder):
        return
    now = datetime.now().astimezone()

    def due(entry: dict) -> bool:
        try:
            return datetime.fromisoformat(entry["send_after"]) <= now
        except (KeyError, ValueError):
            return True

    if not any(due(e) for e in pending_telegram_sends(output_folder).values()):
        return
    tg = (
        ConfigValidator.load_yaml(parameters["secretsFile"]).get("telegram")
        or {}
    )
    if not tg.get("api_id") or not tg.get("api_hash"):
        return
    # Без входа в Telegram (вышли кнопкой «Отключить») свежий клиент спросил
    # бы номер в консоли и подвесил поток — сначала проверка без вопросов.
    try:
        with TelegramStatusClient(
            int(tg["api_id"]),
            tg["api_hash"],
            output_folder / ".telegram_session",
        ) as status_client:
            if not status_client.is_authorized():
                return
    except Exception as e:
        logger.warning(f"Отложенные сообщения Telegram ждут: {e}")
        return
    tg_prefs = parameters.get("telegram") or {}
    start, end = tg_prefs.get("active_hours_start"), tg_prefs.get(
        "active_hours_end"
    )
    with _telegram_client(parameters) as client:
        flush_pending_telegram_sends(
            client.send_message,
            output_folder,
            (start, end) if start is not None and end is not None else None,
            send_file_fn=client.send_file,
            on_sent=lambda entry: remember_telegram_post_contact(
                output_folder,
                [{"kind": "telegram", "value": entry["contact"]}],
                entry.get("post") or {"link": entry.get("job_link", "")},
            ),
        )


def _telegram_client(parameters: dict) -> TelegramSourceClient:
    tg = (
        ConfigValidator.load_yaml(parameters["secretsFile"]).get("telegram")
        or {}
    )
    return TelegramSourceClient(
        int(tg["api_id"]),
        tg["api_hash"],
        parameters["outputFileDirectory"] / ".telegram_session",
    )


def _conversation_job(conv: dict, applied_log: AppliedLog) -> dict:
    """Запись applied_log вакансии, по которой завязан диалог (по
    ссылке на пост из первого исходящего сообщения), или {}."""
    job_link = next(
        (m.get("job_link") for m in conv["messages"] if m.get("job_link")),
        "",
    )
    if not job_link:
        return {}
    return next(
        (e for e in applied_log.find_by_company("") if e["link"] == job_link),
        {"link": job_link},
    )


def _react_to_hr_reply(
    parameters: dict, llm_api_key: str, conv: dict, text: str
) -> None:
    """Новый ответ HR в Telegram: разбирает его (интерес/вопрос/отказ),
    ставит этап отклика и метку диалога, на вопрос готовит черновик
    ответа на подтверждение. Без LLM-ключа или при сбое LLM черновик не
    создаётся."""
    contact = conv["contact"]
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    job = _conversation_job(conv, applied_log)
    company_title = " — ".join(
        filter(None, [job.get("company"), job.get("title")])
    )
    try:
        category = (
            classify_reply(text, llm_api_key) if llm_api_key else "other"
        )
    except Exception as e:
        logger.warning(f"Не удалось разобрать ответ @{contact}: {e}")
        category = "other"

    TelegramConversations(
        output_folder / "telegram_conversations.json"
    ).set_field(contact, "label", category)
    stage = CATEGORY_STAGE[category]
    if stage and job.get("external_id"):
        applied_log.set_stage(job["source"], job["external_id"], stage)
        if stage == "interview":
            prepare_interview(parameters, llm_api_key, job)

    if category == "question" and llm_api_key:
        try:
            draft = generate_reply(
                parameters["dataFolder"] / RESUME_PDF,
                text,
                job.get("title", ""),
                job.get("company", ""),
                build_preferences_summary(parameters),
                llm_api_key,
            )
            code = DraftStore(output_folder / HR_DRAFTS_FILE).add(
                contact, draft, "reply", job.get("link", "")
            )
            return
        except Exception as e:
            logger.warning(f"Не удалось подготовить ответ @{contact}: {e}")

    where = f" ({company_title})" if company_title else ""


def prepare_interview(parameters: dict, llm_api_key: str, entry: dict) -> str:
    """Справка к интервью по заявке: генерирует (или берёт уже готовую)
    и сохраняет в applied_log (interview_prep). Сбой LLM не мешает
    остальной обработке ответа — пустая строка."""
    if entry.get("interview_prep"):
        return entry["interview_prep"]
    if not llm_api_key:
        return ""
    data_folder: Path = parameters["dataFolder"]
    resume = data_folder / RESUME_PDF
    try:
        prep = generate_interview_prep(
            resume,
            entry.get("title", ""),
            entry.get("company", ""),
            entry.get("link", ""),
            entry.get("gaps") or [],
            llm_api_key,
        )
    except Exception as e:
        logger.warning(f"Не удалось подготовить справку к интервью: {e}")
        return ""
    output_folder: Path = parameters["outputFileDirectory"]
    AppliedLog(output_folder / "applied_log.json").update_fields(
        entry["source"], entry["external_id"], interview_prep=prep
    )
    return prep


def _draft_follow_ups(
    parameters: dict, conversations: TelegramConversations
) -> None:
    """Одно напоминание HR, который не ответил за
    telegram.follow_up_days дней (по умолчанию 7, 0 — выключено), —
    тоже только черновиком на подтверждение."""
    days = int((parameters.get("telegram") or {}).get("follow_up_days", 7))
    output_folder: Path = parameters["outputFileDirectory"]
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    for conv in due_follow_ups(conversations.all(), days):
        contact = conv["contact"]
        job_link = next(
            (m.get("job_link") for m in conv["messages"] if m.get("job_link")),
            "",
        )
        code = drafts.add(contact, FOLLOW_UP_TEXT, "follow_up", job_link)
        conversations.set_field(contact, "followed_up", True)


def send_hr_draft(
    parameters: dict,
    code: str,
    text: str = "",
    attachment: Optional[Path] = None,
) -> str:
    """Отправляет подтверждённый черновик из дашборда; text —
    отредактированный текст, если правили. Возвращает фразу для
    пользователя."""
    output_folder: Path = parameters["outputFileDirectory"]
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    draft = drafts.get(code)
    if draft is None:
        return f"Черновик {code} не найден (уже отправлен или пропущен)."
    if draft.get("post_id"):
        post = get_watch_post(output_folder, draft["post_id"])
        if post is not None and post.get("status", "new") != "new":
            return "Вакансия уже обработана или удалена в Telegram."
    message = text.strip() or draft["text"]
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    if draft.get("channel") == "email":
        return _send_email_draft(
            parameters, secrets, drafts, code, draft, message, attachment
        )
    tg_secrets = secrets.get("telegram") or {}
    if not tg_secrets.get("api_id") or not tg_secrets.get("api_hash"):
        return (
            "Нет telegram.api_id/api_hash в secrets.yaml — не могу отправить."
        )
    try:
        with TelegramSourceClient(
            int(tg_secrets["api_id"]),
            tg_secrets["api_hash"],
            output_folder / ".telegram_session",
        ) as client:
            sent_message = client.send_message(draft["contact"], message)
    except Exception as e:
        return f"Не удалось отправить @{draft['contact']}: {e}"
    message_id, sent_at = message_receipt(sent_message)
    TelegramConversations(
        output_folder / "telegram_conversations.json"
    ).record_outbound(
        draft["contact"],
        message,
        job_link=draft.get("job_link", ""),
        message_id=message_id,
        sent_at=sent_at,
    )
    if draft.get("post_id"):
        update_watch_post(
            output_folder,
            draft["post_id"],
            status="sent",
            contact=draft["contact"],
            sent_at=sent_at.isoformat(),
            remote_message_id=message_id,
        )
    _remember_draft_post(output_folder, draft)
    drafts.remove(code)
    return f"Отправлено @{draft['contact']}."


def _remember_draft_post(output_folder: Path, draft: dict) -> None:
    """Отправлен черновик с кнопки под постом Telegram-парсера — контакт в
    Базу (до отправки его там нет, см. remember_telegram_post_contact)."""
    if not draft.get("post_id"):
        return
    remember_telegram_post_contact(
        output_folder,
        [
            {
                "kind": draft.get("channel", "telegram"),
                "value": draft["contact"],
            }
        ],
        get_watch_post(output_folder, draft["post_id"])
        or {"link": draft.get("job_link", "")},
    )


def _send_email_draft(
    parameters: dict,
    secrets: dict,
    drafts: DraftStore,
    code: str,
    draft: dict,
    message: str,
    attachment: Optional[Path] = None,
) -> str:
    """Письмо HR только через Gmail (SMTP Google, пароль приложения), с
    резюме во вложении: выбранным на кнопке (attachment) или основным."""
    credentials = secrets.get("email") or {}
    if not credentials.get("address") or not credentials.get("app_password"):
        return (
            "Нет email.address/app_password в secrets.yaml — не могу "
            "отправить письмо."
        )
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    entries = applied_log.find_by_company("")
    # Лимит с разогревом и стоп при возвратах — для любых писем HR; время
    # отправки проверяет только рассылка (вручную вы отправляете сами).
    guard = mail_guard.plan(parameters, output_folder)
    if draft["kind"] != "follow_up" and (
        guard["left_today"] <= 0 or guard["bounce_stopped"]
    ):
        return "⏸ " + (
            guard["reason"]
            if guard["bounce_stopped"]
            else f"Дневной лимит писем ({guard['limit']}) исчерпан — "
            "отправлю завтра"
        )
    resume = attachment or resolve_resume_name(parameters, draft.get("resume"))
    if resume is None:
        russian = bool(
            draft.get("russian", _looks_russian(draft.get("subject", "")))
        )
        resume = resolve_resume(parameters, "email", russian)
    if draft["kind"] != "follow_up" and resume is None:
        return "Не найдено резюме для вложения."
    email_message = build_message(
        credentials["address"],
        draft["contact"],
        draft.get("subject", "Отклик на вакансию"),
        message,
        attachment=None if draft["kind"] == "follow_up" else resume,
        in_reply_to=draft.get("in_reply_to", ""),
    )
    try:
        message_id = send_email(credentials, email_message)
    except Exception as e:
        hint = f" {GMAIL_UNREACHABLE_HINT}" if is_network_error(str(e)) else ""
        return f"Не удалось отправить письмо {draft['contact']}: {e}.{hint}"
    _remember_draft_post(output_folder, draft)
    if draft.get("campaign"):
        # Для напоминания в той же ветке письма рассылки.
        now_iso = datetime.now().astimezone().isoformat()
        fields = (
            {"followed_up_at": now_iso}
            if draft["kind"] == "follow_up"
            else {
                "message_id": message_id,
                "subject": draft.get("subject", ""),
                "status": "sent",
                "sent_at": now_iso,
                "reason": "",
            }
        )
        CampaignStore(output_folder).update_item(
            draft["campaign"], draft["contact"], **fields
        )
    entry = next((e for e in entries if e["link"] == draft["job_link"]), None)
    if entry is not None and draft["kind"] != "follow_up":
        applied_log.update_fields(
            entry["source"],
            entry["external_id"],
            outreach_email=draft["contact"],
            outreach_sent_at=datetime.now().astimezone().isoformat(),
            outreach_message_id=message_id,
        )
    elif entry is None and not draft.get("campaign"):
        # Письмо не к рассылке и не к отклику (пост Telegram-парсера,
        # «Входящие») — отмечаем на контакте в Базе: статус «написали»,
        # рассылка ему второй раз не напишет, ответ/возврат ловится.
        _mark_contact_mail(output_folder, draft, message_id)
    drafts.remove(code)
    return f"Отправлено {draft['contact']}."


# ponytail: check_*_replies не входят в ALL_SOURCES (это не
# "поиск+отклик", а отдельные проверки чата/переговоров) — но
# демону/веб-планировщику нужно их видеть, иначе headhunter.auto_reply
# (и сама возможность увидеть новые ответы Telegram) никогда не
# срабатывает сам по себе, только вручную через --auto check_*_replies.
# У каждого свой schedule_enabled/interval_hours блок в
# work_preferences.yaml (toplevel, не внутри headhunter:/telegram:),
# т.к. Scheduler матчит по имени ключа словаря.
SCHEDULER_SOURCES: dict[str, Callable[..., Any]] = {
    **dict(ALL_SOURCES),
    "check_telegram_replies": check_telegram_replies,
    "check_email_replies": check_email_replies,
    "telegram_web": scan_web_channels,
}


def show_application_history(parameters: dict):
    """
    Спрашивает необязательную строку поиска по компании/названию
    и печатает подходящие отправленные заявки (компания, название,
    ссылка, дата, сопроводительное письмо).
    """
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")

    report_path = output_folder / "applications.html"
    if report_path.exists():
        print(f"Full report (open in a browser): {report_path}\n")

    answer = inquirer.prompt(
        [
            inquirer.Text(
                "query",
                message="Search by company/title (leave blank for all)",
            )
        ]
    )
    query = (answer or {}).get("query") or ""

    entries = applied_log.find_by_company(query)
    if not entries:
        print("No matching applications found.")
        return

    for entry in entries:
        print(
            f"\n{entry['applied_at']} [{entry['status']}] "
            f"{entry['company']} — {entry['title']}"
        )
        print(f"  {entry['link']}")
        print(f"  Cover letter: {entry['cover_letter'][:200]}...")


def export_application_history(parameters: dict):
    """Экспортирует всю историю заявок в TXT или PDF для
    оффлайн-архива — TXT это просто текстовый дамп, а PDF
    переиспользует уже отрендеренный HTML-отчёт через
    HTML_to_PDF на Selenium, вместо добавления новой
    зависимости."""
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    entries = applied_log.find_by_company("")
    if not entries:
        print("No applications to export.")
        return

    answer = inquirer.prompt(
        [
            inquirer.List(
                "format", message="Export format", choices=["TXT", "PDF"]
            ),
        ]
    )
    export_format = (answer or {}).get("format")
    if not export_format:
        return

    if export_format == "TXT":
        lines = [
            f"{e['applied_at']} [{e['status']}] {e['source']} — "
            f"{e['company']} — {e['title']}\n"
            f"  Salary: {e.get('salary') or '-'}\n"
            f"  Company site: {e.get('company_url') or '-'}\n"
            f"  Link: {e['link']}\n"
            for e in entries
        ]
        out_path = output_folder / "applications_export.txt"
        out_path.write_text("\n".join(lines), encoding="utf-8")
    else:
        html_content = (output_folder / "applications.html").read_text(
            encoding="utf-8"
        )
        driver = init_browser()
        try:
            pdf_base64 = HTML_to_PDF(html_content, driver)
        finally:
            driver.quit()
        out_path = output_folder / "applications_export.pdf"
        out_path.write_bytes(base64.b64decode(pdf_base64))

    print(f"Exported: {out_path}")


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
                (
                ),
                (
                ),
                (
                    "Avito (experimental, not verified live)",
                    "avito",
                ),
            ],
        ),
    ]
    answer = inquirer.prompt(questions)
    return (answer or {}).get("sources") or []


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
        "check_sj_replies",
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
        from src.job_sources.llm_provider import shared_primary_key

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
    except RuntimeError as re:
        logger.error(f"Runtime error: {re}")
        logger.debug(traceback.format_exc())
    except Exception as e:
        logger.exception(f"An unexpected error occurred: {e}")


if __name__ == "__main__":
    main()
