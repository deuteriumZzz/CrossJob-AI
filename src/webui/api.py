from __future__ import annotations

import random
import re
import smtplib
import socket
import subprocess
import sys
import threading
import time
import zipfile
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Mapping, Optional, cast

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pdfminer.high_level import extract_text as extract_pdf_text
from pdfminer.pdftypes import PDFException
from pydantic import BaseModel, Field, field_validator

from config import (
    APPLICATION_RETENTION_DAYS,
    DAILY_APPLICATION_LIMIT,
    JOB_MAX_APPLICATIONS,
    JOB_MIN_SCORE,
    JOB_SUITABILITY_SCORE,
    LINKEDIN_DAILY_APPLICATION_LIMIT,
    LLM_API_URL,
    LLM_MODEL,
    LLM_MODEL_TYPE,
    LOG_TO_FILE,
)
from main import (
    ALL_SOURCES,
    HR_DRAFTS_FILE,
    SCHEDULER_SOURCES,
    TELEGRAM_INTRO_TEMPLATE_DEFAULT,
    ConfigError,
    ConfigValidator,
    FileManager,
)
from main import _daily_limit as _effective_daily_limit
from main import _job_max_applications as _effective_job_max_applications
from main import _total_daily_limit as _effective_total_daily_limit
from main import append_to_company_blacklist as _append_to_blacklist
from main import (
    apply_llm_provider_override,
)
from main import bootstrap_data_folder as _bootstrap_data_folder
from main import (
    candidate_name,
)
from main import check_campaign_sending as _check_campaign_sending
from main import create_cover_letter as _create_cover_letter
from main import create_resume_audit as _create_resume_audit
from main import create_resume_pdf as _create_resume_pdf
from main import create_resume_pdf_job_tailored as _create_resume_tailored
from main import flush_telegram_scheduled as _flush_telegram_scheduled
from main import force_refresh_plain_text_resume as _refresh_plain_text
from main import generate_positions_from_resume as _generate_positions
from main import prefill_direct_application as _prefill_direct_application
from main import prepare_interview as _prepare_interview
from main import (
    run_selected_sources,
)
from main import send_hr_draft as _send_hr_draft
from main import start_campaign_job as _start_campaign_job
from src.config_patch import (
    ConfigWriteError,
    set_list_field,
    set_source_field,
    set_source_list_field,
    set_top_level_bool_field,
    set_top_level_field,
    stage_config_updates,
    unset_source_field,
)
from src.direct import mail_guard
from src.direct.ats import discover_ats, fetch_jobs
from src.direct.campaign import (
    CAMPAIGNS_FILE,
    CampaignJob,
    CampaignStore,
    campaign_stats,
)
from src.direct.companies import load_companies, save_companies
from src.direct.dossier import collect_dossier
from src.direct.email_channel import (
    build_message,
    is_network_error,
    send_email,
)
from src.direct.importer import FIELDS as IMPORT_FIELDS
from src.direct.importer import preview as import_preview
from src.direct.importer import read_file, rows_from_table, rows_from_text
from src.direct.importer import table_mapping as import_table_mapping
from src.hh_engine import ai_config as hh_ai
from src.hh_engine import interview as hh_interview
from src.hh_engine import journal as hh_journal
from src.hh_engine import schedule as hh_schedule
from src.hh_engine.session import HHSession, query_worker
from src.job_sources.applied_log import (
    STAGES,
    AppliedLog,
    Stage,
    effective_stage,
)
from src.job_sources.apply_pacing import (
    MAX_TELEGRAM_MESSAGE_DELAY_SECONDS,
    MIN_TELEGRAM_MESSAGE_DELAY_SECONDS,
)
from src.job_sources.block_detection import clear_blocked, is_still_blocked
from src.job_sources.contact_book import ContactBook, company_key
from src.job_sources.filters import (
    EMPLOYMENT,
    FILTER_SUPPORT,
    LEVELS,
    PERIOD_DAYS,
    posted_within_days,
)
from src.job_sources.filters import remote_only as remote_only_filter
from src.job_sources.filters import (
    work_formats,
)
from src.job_sources.hr_replies import (
    CATEGORY_LABELS,
    DraftStore,
    _looks_russian,
    company_uses_russian,
    due_hh_reminders,
    generate_first_message,
    hh_reminder_text,
)
from src.job_sources.interview_calendar import build_ics
from src.job_sources.interview_prep import evaluate_answer, generate_questions
from src.job_sources.llm_provider import (
    PROVIDER_MODELS,
)
from src.job_sources.llm_provider import get_active_provider as _active_llm
from src.job_sources.llm_provider import (
    set_fallback_base_urls as _set_llm_fallback_base_urls,
)
from src.job_sources.llm_provider import (
    set_fallback_keys as _set_llm_fallback_keys,
)
from src.job_sources.llm_usage import (
    llm_exhausted_today,
    provider_status_snapshot,
)
from src.job_sources.llm_usage import (
    set_output_folder as set_llm_usage_output_folder,
)
from src.job_sources.llm_usage import (
    summarize_usage,
)
from src.job_sources.market_stats import (
    REGION_LABELS,
    salary_stats,
    skill_demand,
)
from src.job_sources.offers import (
    add_offer,
    compare_with_market,
    load_offers,
    save_offers,
)
from src.job_sources.preferences import effective_list
from src.job_sources.resume_routing import (
    ROUTE_KEYS,
    ResumeChannel,
    available_resumes,
    resolve_resume,
    resolve_resume_name,
    resume_relative_name,
)
from src.job_sources.telegram.client import (
    TelegramLoginSession,
    TelegramSourceClient,
    TelegramStatusClient,
    message_receipt,
    normalize_channel,
)
from src.job_sources.telegram.watcher import (
    TELEGRAM_FOLDER,
    block_post_contacts,
    cancel_pending_telegram_send,
    contact_notes,
    gateway_state,
    get_watch_post,
    list_watch_posts,
    pending_telegram_sends_count,
    queue_telegram_send,
    remember_telegram_post_contact,
    update_watch_post,
)
from src.job_sources.telegram_connect import (
    get_bot_username,
    wait_for_group_added,
    wait_for_start,
)
from src.job_sources.telegram_control import HELP_TEXT as _TELEGRAM_HELP_TEXT
from src.job_sources.telegram_conversations import TelegramConversations
from src.job_sources.telegram_notify import (
    bot_credentials,
    notify_from_secrets,
    send_notification,
)
from src.libs.resume_and_cover_builder import StyleManager
from src.libs.resume_and_cover_builder.letter_styles import STYLE_LABELS
from src.logging import logger
from src.scheduler import (
    CONTINUOUS_CYCLE_SOURCES,
    DEFAULT_INTERVAL_HOURS,
    Scheduler,
)
from src.scheduler_state import load_state, record_run_result
from src.utils import autostart, daemon_service
from src.utils.constants import RESUME_PDF, RESUME_PDF_LINKEDIN, SECRETS_YAML
from src.utils.pause_all import pause_state, set_paused
from src.utils.vocabulary import error_kind

# В PyInstaller-сборке (desktop_app.spec) __file__ не указывает на
# реальную папку с забандленным src/webui/static — она распакована в
# sys._MEIPASS (тот же приём, что main._project_root() и другие
# места этого семейства). Ниже это только `if STATIC_DIR.exists()` —
# без фикса дашборд молча не смонтировал бы статику, без единой
# ошибки в логах: просто пустое окно.
_MEIPASS = getattr(sys, "_MEIPASS", None)
STATIC_DIR = (
    Path(_MEIPASS) if _MEIPASS else Path(__file__).resolve().parents[2]
) / "ui-next"
LOG_FILE = Path("log/app.log")


class AppContext:
    """Собирает то же, что main() делает при старте (валидация
    data_folder, парсинг work_preferences.yaml/secrets.yaml) — один
    раз на процесс, переиспользуется всеми запросами и планировщиком.
    Позиции (positions) НЕ выводятся автоматически из resume.pdf
    здесь, в отличие от main() — это нужно только интерактивным
    Generate/Search-действиям, для дашборда не критично; если
    positions пуст, соответствующий источник просто ничего не найдёт,
    пока их не заполнят вручную в work_preferences.yaml."""

    def __init__(self, data_folder: Path):
        (
            self.secrets_file,
            self.config_file,
            self.plain_text_resume_file,
            self.output_folder,
        ) = FileManager.validate_data_folder(data_folder)
        self.config = ConfigValidator.validate_config(self.config_file)
        self.config["outputFileDirectory"] = self.output_folder
        self.config["dataFolder"] = data_folder
        self.config["secretsFile"] = self.secrets_file
        self.config["plainTextResumeFile"] = self.plain_text_resume_file
        set_llm_usage_output_folder(self.output_folder)
        apply_llm_provider_override(self.config)
        _set_llm_fallback_keys(
            ConfigValidator.load_yaml(self.secrets_file).get("llm_api_keys")
        )
        _set_llm_fallback_base_urls(
            ConfigValidator.load_yaml(self.secrets_file).get("llm_provider_base_urls")
        )
        self.llm_api_key = self._resolve_llm_api_key()
        self.applied_log = AppliedLog(self.output_folder / "applied_log.json")
        self.scheduler: Optional[Scheduler] = None
        self.scheduler_thread: Optional[threading.Thread] = None
        self.daemon_started_at: Optional[str] = None
        self.run_now_thread: Optional[threading.Thread] = None
        self.run_now_sources: list[str] = []
        self.run_now_dry_run: bool = False
        self.run_now_current_source: Optional[str] = None
        self.run_now_stop_event: Optional[threading.Event] = None
        self.generate_thread: Optional[threading.Thread] = None
        self.generate_result: dict = {}
        self.telegram_connect_thread: Optional[threading.Thread] = None
        self.telegram_connect_status: dict = {"status": "idle"}
        self.telegram_group_connect_thread: Optional[threading.Thread] = None
        self.telegram_group_connect_status: dict = {"status": "idle"}
        self.telegram_login_session: Optional[TelegramLoginSession] = None
        self.hirify_login_driver = None

    def reload_config(self) -> None:
        fresh = ConfigValidator.validate_config(self.config_file)
        self.config.update(fresh)
        apply_llm_provider_override(self.config)
        _set_llm_fallback_keys(
            ConfigValidator.load_yaml(self.secrets_file).get("llm_api_keys")
        )
        _set_llm_fallback_base_urls(
            ConfigValidator.load_yaml(self.secrets_file).get("llm_provider_base_urls")
        )
        self.llm_api_key = self._resolve_llm_api_key()

    def _resolve_llm_api_key(self) -> str:
        """Ключ для активного провайдера (llm_api_keys.<provider> в
        secrets.yaml, с падением назад на общий llm_api_key) —
        отдельная функция, не только validate_secrets(), потому что
        здесь (в отличие от CLI-старта) отсутствие ключа для только
        что выбранного в дашборде провайдера не должно ронять весь
        процесс — пользователь ещё не успел вписать ключ для него."""
        try:
            return ConfigValidator.validate_secrets(self.secrets_file, _active_llm())
        except ConfigError:
            return ""


def _default_data_folder() -> Path:
    """Обычный `python main.py`/`uvicorn src.webui.api:app` всегда
    запускают из корня проекта (см. README) — там CWD-относительный
    "data_folder" предсказуем. У собранного PyInstaller `.app`/`.exe`
    (desktop_app.spec) это не так: Finder/двойной клик запускает
    процесс с произвольным CWD (обычно "/" — обычный пользователь
    туда даже не может писать), поэтому "data_folder" там уходил в
    случайное место при каждом запуске вместо стабильного —
    настройки/резюме/история откликов буквально терялись между
    запусками. Для собранной версии на macOS/Windows якорим на
    стандартную для ОС постоянную папку пользователя вместо CWD;
    для остального (в т.ч. Linux-сборки, которую сегодня не собирали)
    поведение не меняется — тот же Path("data_folder"), что и раньше."""
    if getattr(sys, "frozen", False):
        if sys.platform == "darwin":
            return (
                Path.home()
                / "Library"
                / "Application Support"
                / "CrossJob-AI"
                / "data_folder"
            )
        if sys.platform == "win32":
            import os

            appdata = os.environ.get("APPDATA")
            if appdata:
                return Path(appdata) / "CrossJob-AI" / "data_folder"
    return Path("data_folder")


_data_folder = _default_data_folder()
_ctx: Optional[AppContext] = None


def set_data_folder(path: Path) -> None:
    """Только для тестов — переключает, откуда get_ctx() строит
    AppContext, и сбрасывает кэш."""
    global _data_folder, _ctx
    _data_folder = path
    _ctx = None


def get_ctx() -> AppContext:
    global _ctx
    if _ctx is None:
        try:
            _ctx = AppContext(_data_folder)
            from src.utils.backup import daily_backup

            daily_backup(_ctx.output_folder)  # и без запущенного бота
        except (FileNotFoundError, ConfigError) as e:
            raise HTTPException(
                428,
                f"data_folder ещё не настроен: {e}. Используйте "
                "POST /api/setup/init или настройте data_folder "
                "вручную (см. docs/GUIDE.md).",
            )
    return _ctx


def _start_mail_ticker() -> None:
    """Рассылка идёт, пока открыт дашборд, — независимо от «▶ Запустить»
    (он про поиск вакансий): раз в 5 минут продолжаем начатые рассылки,
    когда снова можно отправлять. Один владелец — без двойной отправки."""
    import threading
    import time

    def loop() -> None:
        time.sleep(30)
        while True:
            try:
                ctx = get_ctx()
                _absorb_new_companies(ctx)
                _check_campaign_sending(ctx.config, ctx.llm_api_key)
                _flush_telegram_scheduled(ctx.config)
            except Exception as e:  # noqa: BLE001 — тикер не должен падать
                logger.warning(f"Рассылка: проверка продолжения не удалась: {e}")
            time.sleep(300)

    threading.Thread(target=loop, name="mail-ticker", daemon=True).start()


@asynccontextmanager
async def _lifespan(_app):
    _start_mail_ticker()
    hh_schedule.start(
        _data_folder / "hh", _hh, _hh_news, HHSession(log="reply.log")
    )
    yield


app = FastAPI(title="CrossJob-AI", lifespan=_lifespan)


@app.middleware("http")
async def _no_stale_ui(request, call_next):
    """Файлы интерфейса (HTML/JS/CSS) браузер обязан сверять при каждой
    загрузке — иначе после обновления бота он показывал старую
    сохранённую копию стилей/скриптов (найдено вживую: style.css?v=15)."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/setup/status")
def get_setup_status() -> dict:
    """Не зависит от get_ctx()/AppContext — им ещё нечего строить,
    пока data_folder не настроен. Фронтенд дергает это первым делом,
    до любого другого /api/*, чтобы показать визард вместо падающего
    дашборда."""
    needs_setup = not (_data_folder.exists() and (_data_folder / SECRETS_YAML).exists())
    return {"needs_setup": needs_setup}


class SetupInitRequest(BaseModel):
    api_key: Optional[str] = None


@app.post("/api/setup/init")
def post_setup_init(body: SetupInitRequest) -> dict:
    """Веб-эквивалент main.run_setup_wizard() — копирует data_folder
    из шаблона и опционально пишет llm_api_key, затем сбрасывает
    закэшированный AppContext, чтобы следующий запрос строил его
    заново. Площадки/резюме/провайдер LLM — по-прежнему вручную (см.
    docs/GUIDE.md), как и в CLI-визарде."""
    global _ctx
    result = _bootstrap_data_folder(_data_folder, body.api_key or None)
    _ctx = None
    try:
        get_ctx()
        result["ready"] = True
        result["error"] = None
    except HTTPException as e:
        result["ready"] = False
        result["error"] = e.detail
    return result


# Те же поля, что main.py уже требует при старте каждого источника
# (см. "Missing X.client_id/client_secret in secrets.yaml" и
# аналогичные ConfigError) — источник правды тот же, просто здесь
# это заранее показывается в дашборде, а не падает при запуске.
# None — источнику вообще не нужны секреты (скрейпинг без аккаунта,
# либо вход целиком вручную в открывшемся браузере — как headhunter,
# см. HeadHunterSession).
_CREDENTIAL_REQUIREMENTS: dict = {
    "headhunter": None,
    "geekjob": None,
    "telegram": ("api_id", "api_hash"),
    "getmatch": ("email",),
    "linkedin": None,
    "habr_career": None,
    "wellfound": None,
    "himalayas": None,
    "djinni": None,
    "avito": None,
    "talanto": None,
    "hirify": None,
}


# Площадки, где резюме уже есть прямо в личном кабинете (getmatch
# и т.д.) не требуют локального PDF для отклика — только
# HeadHunter и LinkedIn реально читают файл из data_folder перед
# откликом (см. RESUME_PDF/RESUME_PDF_LINKEDIN в main.py). Заявлять
# "резюме не найдено" для остальных площадок было бы ложной тревогой.
_RESUME_FILENAME_BY_SOURCE = {
    "headhunter": RESUME_PDF,
    "linkedin": RESUME_PDF_LINKEDIN,
    "wellfound": RESUME_PDF_LINKEDIN,
    "himalayas": RESUME_PDF_LINKEDIN,
    "djinni": RESUME_PDF_LINKEDIN,
}


def _resume_readiness(data_folder: Path, source: str) -> Optional[dict]:
    filename = _RESUME_FILENAME_BY_SOURCE.get(source)
    if filename is None:
        return None
    if (data_folder / filename).exists():
        return {"ready": True, "filename": filename}
    # LinkedIn/wellfound/himalayas молча падают назад на resume.pdf
    # (см. соответствующие search_and_apply_* в main.py) — не ложная
    # тревога, если общий файл всё же есть, просто предупреждаем про
    # язык/локацию.
    if (
        source in ("linkedin", "wellfound", "himalayas", "djinni")
        and (data_folder / RESUME_PDF).exists()
    ):
        return {
            "ready": True,
            "filename": RESUME_PDF,
            "warning": (
                f"{RESUME_PDF_LINKEDIN} не найден — используется общий "
                f"{RESUME_PDF} (проверьте язык/локацию для международных "
                "вакансий)."
            ),
        }
    return {"ready": False, "filename": filename}


# ponytail: узкий набор самых частых причин ошибки прогона (упирались
# в это вживую — Groq TPM 429 несколько раз за сессию), не общий
# парсер всех возможных исключений. Нераспознанное — просто обрезается
# до одной строки как summary, сырой текст всегда доступен целиком в
# detail (сворачиваемый <details> в дашборде), так что информация не
# теряется — ухудшается только читаемость нераспознанных случаев.
_ERROR_PATTERNS = (
    (
        ("timed out waiting for",),
        "Нужен вход: площадка ждала, пока вы войдёте, и время вышло. "
        "Нажмите «Войти» — откроется окно площадки, войдите там.",
    ),
    (
        ("timed out receiving message from renderer",),
        "Страница площадки не загрузилась — браузер завис на ней. Бот "
        "повторяет загрузку сам; если повторяется часто — площадка "
        "тормозит или ограничивает доступ.",
    ),
    (
        ("rate_limit_exceeded", "rate limit"),
        "Провайдер LLM временно перегружен — бот подождёт и повторит "
        "на следующем прогоне.",
    ),
    (
        # "401" только как HTTP-статус: голое "401" попадалось в
        # шестнадцатеричных адресах стека chromedriver, и зависшая
        # страница hh показывалась как "неверный API-ключ LLM".
        (
            "invalid_api_key",
            "incorrect api key",
            "error code: 401",
            "status code 401",
            "401 unauthorized",
        ),
        "Провайдер LLM не принял API-ключ — проверьте его в "
        "Настройки → Провайдер ИИ.",
    ),
    (
        ("insufficient_quota", "exceeded your current quota"),
        "У провайдера LLM закончилась квота/баланс — проверьте счёт "
        "или переключите провайдера в Настройках.",
    ),
    (
        ("connectionerror", "connect timeout", "connection refused"),
        "Не удалось подключиться к площадке/провайдеру — сеть или "
        "сервис недоступны, бот повторит позже.",
    ),
    (
        ("chrome instance exited", "chrome not reachable"),
        "Chrome не смог запуститься (упал при старте или завис) — "
        "бот повторит на следующем прогоне.",
    ),
    (
        ("cannot connect to chrome", "session not created"),
        "Не удалось подключиться к браузеру Chrome для этой площадки "
        "— бот повторит на следующем прогоне.",
    ),
    (
        # Реальный случай из лога: Chrome закрылся сам во время
        # прогона (упал/убит системой) — сессия Selenium теряется.
        ("invalid session id",),
        "Chrome закрылся во время работы — бот повторит на следующем " "прогоне.",
    ),
)


def _classify_error(raw: Optional[str]) -> Optional[dict]:
    """Сырое исключение (str(e), может быть многострочным JSON от
    LLM-провайдера с внутренними org_id и ссылками на чужой биллинг)
    → короткая фраза для человека + текст целиком под сворачиваемую
    деталь. None, если ошибки не было (last_error пуст)."""
    if not raw:
        return None
    lowered = raw.lower()
    # kind — статус из единого словаря: "login" (нужен вход) или "error".
    kind = error_kind(raw)
    for needles, summary in _ERROR_PATTERNS:
        if any(needle in lowered for needle in needles):
            return {"summary": summary, "detail": raw, "kind": kind}
    first_line = raw.strip().splitlines()[0]
    summary = first_line if len(first_line) <= 160 else first_line[:157] + "..."
    return {"summary": summary, "detail": raw, "kind": kind}


def _readiness(secrets: dict, data_folder: Path, source: str) -> dict:
    required = _CREDENTIAL_REQUIREMENTS.get(source)
    missing: list[str] = []
    if required is not None:
        block = secrets.get(source) or {}
        missing = [field for field in required if not block.get(field)]

    resume = _resume_readiness(data_folder, source)
    ready = not missing and (resume is None or resume["ready"])
    if resume is not None and not resume["ready"]:
        missing = [*missing, f"{resume['filename']} в data_folder"]
    return {"ready": ready, "missing": missing, "resume": resume}


def _last_run_summaries(ctx: AppContext) -> dict:
    """Итог последнего захода каждой площадки
    (main._record_last_run_summary)."""
    import json

    try:
        return json.loads(
            (ctx.output_folder / ".last_run_summary.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        return {}


@app.get("/api/status")
def get_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    state = load_state(ctx.output_folder)
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    sources = []
    for name, _ in ALL_SOURCES:
        source_config = ctx.config.get(name) or {}
        entry = state.get(name) or {}
        sources.append(
            {
                "name": name,
                "schedule_enabled": bool(source_config.get("schedule_enabled")),
                "auto_apply": bool(source_config.get("auto_apply")),
                # Только у telegram (auto_message) — остальные площадки
                # ключа не имеют, будет False, безвредно. Фронтенд
                # использует это + auto_apply, чтобы показать "только
                # поиск" вместо счётчика откликов там, где ничего не
                # отправляется (см. app.js source-grid).
                "auto_message": bool(source_config.get("auto_message")),
                # auto_reply/auto_bump_resume — HH-специфичные флаги
                # (чат-автоответ/бамп резюме), но приходят для каждого
                # источника: для остальных площадок просто останутся
                # false, фронтенд их там и не показывает (см. app.js).
                "auto_reply": bool(source_config.get("auto_reply")),
                "auto_bump_resume": bool(source_config.get("auto_bump_resume")),
                "chat_cover_letter_followup": bool(
                    source_config.get("chat_cover_letter_followup")
                ),
                "reminder_follow_up_days": source_config.get(
                    "reminder_follow_up_days", 7
                ),
                "auto_reminder": bool(source_config.get("auto_reminder")),
                "continuous_cycle_active": name in CONTINUOUS_CYCLE_SOURCES
                and bool(
                    (ctx.config.get("limits") or {}).get("continuous_cycle_enabled")
                ),
                "resume_id": source_config.get("resume_id") or "",
                "interval_hours": source_config.get(
                    "interval_hours", DEFAULT_INTERVAL_HOURS
                ),
                # Свои positions/locations площадки (пусто — используется
                # общий список из панели "Поиск") + что реально ищется
                # прямо сейчас с учётом фолбэка — для панели "Фильтры"
                # в дашборде (см. effective_list).
                "positions_override": source_config.get("positions") or [],
                "locations_override": source_config.get("locations") or [],
                # Площадко-специфичные фильтры сайта (Avito —
                # src/job_sources/avito/search.py, GetMatch —
                # src/job_sources/getmatch/client.py, Habr Career —
                # src/job_sources/habr_career/client.py) — для
                # остальных площадок просто останутся false/пусто,
                # безвредно.
                # Общий выбор «Формат работы» («Что ищу») главнее своего
                # флага площадки: см. src/job_sources/filters.py.
                "remote_only": remote_only_filter(ctx.config, name),
                "remote_only_managed": bool(work_formats(ctx.config)),
                "levels_managed": bool(ctx.config.get("levels")),
                "experience_level": source_config.get("experience_level") or [],
                "qualification": source_config.get("qualification") or "",
                "employment_type": source_config.get("employment_type") or "",
                "effective_positions": effective_list(ctx.config, name, "positions"),
                "effective_locations": effective_list(ctx.config, name, "locations"),
                "last_run": entry.get("last_run"),
                "last_summary": _last_run_summaries(ctx).get(name),
                "duration_seconds": entry.get("duration_seconds"),
                "idle_streak": entry.get("idle_streak") or 0,
                "next_run": entry.get("next_run"),
                "status": entry.get("status", "never_run"),
                "last_error": _classify_error(entry.get("last_error")),
                "applied_today": ctx.applied_log.applied_today_count(name),
                "daily_limit": _effective_daily_limit(ctx.config, name),
                "job_max_applications": _effective_job_max_applications(
                    ctx.config, name
                ),
                # True — площадка хранит своё явное значение (см.
                # override-чекбоксы в таблице настроек); False —
                # число выше вычислено из общего дефолта
                # (limits.daily_application_limit/job_max_applications)
                # и меняется вместе с ним.
                "daily_limit_override": "daily_application_limit" in source_config,
                "job_max_applications_override": "job_max_applications"
                in source_config,
                "readiness": _readiness(secrets, ctx.config["dataFolder"], name),
                # На паузе после капчи/блокировки — пока не /resume.
                "paused": is_still_blocked(ctx.output_folder, name),
            }
        )
    # Проверки чата/ответов — НЕ "площадка" (нет поиска/отклика), а
    # отдельное расписание поверх уже отправленных откликов/сообщений
    # (см. SCHEDULER_SOURCES в main.py). Раньше не было видно в
    # дашборде вообще — только правкой YAML — из-за чего непонятно,
    # включена ли реально проверка чата HH или нет.
    chat_checks: list[dict[str, Any]] = [
        {
            "name": "check_telegram_replies",
            "label": "Telegram — ответы HR в диалогах",
            "note": (
                "Разбирает ответ (интерес/вопрос/отказ), готовит черновик "
                "ответа в «Общение»."
            ),
        },
        {
            "name": "check_email_replies",
            "label": "Почта — ответы на письма HR",
            "note": "Нужна подключённая почта: Настройки → Почта и письма.",
        },
        {
            "name": "check_telegram_commands",
            "label": "Бот в Telegram — команды и утренняя сводка",
            "note": "/status, «отправить <код>», сводка в заданный час.",
        },
    ]
    for check in chat_checks:
        source_config = ctx.config.get(check["name"]) or {}
        entry = state.get(check["name"]) or {}
        check["schedule_enabled"] = bool(source_config.get("schedule_enabled"))
        check["interval_hours"] = source_config.get(
            "interval_hours", DEFAULT_INTERVAL_HOURS
        )
        check["last_run"] = entry.get("last_run")
        check["next_run"] = entry.get("next_run")
        check["status"] = entry.get("status", "never_run")
        check["last_error"] = _classify_error(entry.get("last_error"))

    daemon_running = (
        ctx.scheduler_thread is not None and ctx.scheduler_thread.is_alive()
    )
    return {
        "daemon_running": daemon_running,
        "daemon_started_at": ctx.daemon_started_at if daemon_running else None,
        "daemon_paused": bool(
            daemon_running and ctx.scheduler is not None and ctx.scheduler.paused
        ),
        "sources": sources,
        "pause_all": pause_state(ctx.output_folder),
        "telegram_gateway": gateway_state(),
        "chat_checks": chat_checks,
        "total_applied_today": ctx.applied_log.applied_today_count_all(),
        "total_daily_limit": _effective_total_daily_limit(ctx.config),
        # Пока включён (Настройки → Лимиты откликов), свой interval_hours
        # каждой площадки из CONTINUOUS_CYCLE_SOURCES игнорируется
        # планировщиком (см. scheduler.run_once) — фронтенд блокирует
        # это поле в карточке площадки, чтобы не создавать иллюзию, что
        # оно на что-то влияет.
        "continuous_cycle_enabled": bool(
            (ctx.config.get("limits") or {}).get("continuous_cycle_enabled")
        ),
        # Для карточек-счётчиков на Главной — чтобы не заходить в
        # «Общение» и «Входящие» каждый раз, только чтобы узнать, что
        # там скопилось.
        "pending_telegram_sends": pending_telegram_sends_count(ctx.output_folder),
        "hh_reminders_due": len(
            due_hh_reminders(
                ctx.applied_log.entries_by_source_and_status("headhunter", "applied"),
                int(
                    (ctx.config.get("headhunter") or {}).get(
                        "reminder_follow_up_days", 7
                    )
                ),
            )
        ),
    }


@app.get("/api/stats")
def get_stats(ctx: AppContext = Depends(get_ctx)) -> dict:
    return {
        "day": ctx.applied_log.count_in_period("day"),
        "week": ctx.applied_log.count_in_period("week"),
        "month": ctx.applied_log.count_in_period("month"),
        "prev_day": ctx.applied_log.count_in_previous_period("day"),
        "prev_week": ctx.applied_log.count_in_previous_period("week"),
        "prev_month": ctx.applied_log.count_in_previous_period("month"),
        "daily": ctx.applied_log.daily_counts(30),
    }


@app.get("/api/results")
def get_results(days: int = 7, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Главная цифра — ответы и интервью за days дней (по умолчанию 7) и
    столько же дней до них для сравнения, по источникам: площадки,
    Telegram, рассылка по почте. Ключи "week"/"prev" — текущий и прошлый
    период любой длины. Время ответа — когда сменился этап/статус
    заявки."""
    from datetime import timedelta

    days = min(max(days, 1), 3650)
    now = datetime.now().astimezone()
    week, prev = now - timedelta(days=days), now - timedelta(days=2 * days)
    by_source: dict[str, dict] = {}
    totals = {
        "week": {"applied": 0, "replies": 0, "interviews": 0},
        "prev": {"applied": 0, "replies": 0, "interviews": 0},
    }

    def add(source: str, kind: str, at: str) -> None:
        when = datetime.fromisoformat(at)
        period = "week" if when >= week else "prev" if when >= prev else None
        if period is None:
            return
        totals[period][kind] += 1
        if period == "week":
            row = by_source.setdefault(
                source,
                {
                    "source": source,
                    "applied": 0,
                    "replies": 0,
                    "interviews": 0,
                },
            )
            row[kind] += 1

    for e in ctx.applied_log.find_by_company(""):
        if e["status"] == "applied":
            add(e["source"], "applied", e["applied_at"])
        stage = effective_stage(e)
        if stage in ("replied", "interview", "offer"):
            at = e.get("stage_at") or e.get("state_at") or e["applied_at"]
            add(e["source"], "replies", at)
            if stage in ("interview", "offer"):
                add(e["source"], "interviews", at)
    for campaign in CampaignStore(ctx.output_folder).all().values():
        for item in campaign["items"].values():
            if item.get("sent_at"):
                add("email_campaign", "applied", item["sent_at"])
            if item["status"] == "replied" and item.get("replied_at"):
                add("email_campaign", "replies", item["replied_at"])
    return {
        **totals,
        "days": days,
        "by_source": sorted(
            by_source.values(), key=lambda r: (-r["replies"], -r["applied"])
        ),
    }


@app.get("/api/export/applied-log")
def get_export_applied_log(
    ctx: AppContext = Depends(get_ctx),
) -> FileResponse:
    """Бэкап сырого applied_log.json (не HTML-отчёт и не TXT/PDF-экспорт
    из меню — тот же самый файл, что бот использует для дедупликации
    по вакансиям, на случай если его нужно сохранить/перенести."""
    if not ctx.applied_log.path.exists():
        raise HTTPException(404, "applied_log.json ещё не создан.")
    today = datetime.now().strftime("%Y-%m-%d")
    return FileResponse(
        ctx.applied_log.path,
        filename=f"applied_log_backup_{today}.json",
        media_type="application/json",
    )


@app.get("/api/applications")
def get_applications(
    source: Optional[str] = None,
    status: Optional[str] = None,
    q: str = "",
    ctx: AppContext = Depends(get_ctx),
) -> list[dict]:
    entries = ctx.applied_log.find_by_company(q)
    if source:
        entries = [e for e in entries if e["source"] == source]
    if status:
        entries = [e for e in entries if e["status"] == status]
    return [{**e, "effective_stage": effective_stage(e)} for e in entries]


class StageUpdate(BaseModel):
    source: str
    external_id: str
    stage: str = ""  # "" — снять ручную отметку


@app.post("/api/applications/stage")
def post_application_stage(
    body: StageUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    if body.stage and body.stage not in STAGES:
        raise HTTPException(status_code=400, detail="Неизвестный этап")
    found = ctx.applied_log.set_stage(
        body.source,
        body.external_id,
        cast(Optional[Stage], body.stage or None),
    )
    if not found:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    return {"ok": True}


class FeedbackUpdate(BaseModel):
    source: str
    external_id: str
    # should_apply — бот пропустил зря, should_skip — откликнулся зря;
    # пусто — снять пометку.
    verdict: str = ""
    reason: str = ""


@app.post("/api/applications/feedback")
def post_application_feedback(
    body: FeedbackUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Это была ошибка» с причиной: пометка хранится в записи журнала и
    уходит в оценку следующих вакансий (job_fit.score_job_fit)."""
    if body.verdict and body.verdict not in ("should_apply", "should_skip"):
        raise HTTPException(400, "Неизвестная пометка")
    entry = ctx.applied_log.set_feedback(
        body.source, body.external_id, body.verdict or None, body.reason
    )
    if entry is None:
        raise HTTPException(404, "Заявка не найдена")
    return {**entry, "effective_stage": effective_stage(entry)}


class ApplyAnywayUpdate(BaseModel):
    source: str
    external_id: str
    on: bool = True


@app.post("/api/applications/apply-anyway")
def post_application_apply_anyway(
    body: ApplyAnywayUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Откликнуться всё равно» на пропущенную вакансию: площадка
    откликнется, когда снова её увидит, — без оценки ИИ, с обычным
    письмом и в пределах лимитов."""
    current = next(
        (
            e
            for e in reversed(ctx.applied_log.find_by_company(""))
            if e["source"] == body.source and e["external_id"] == body.external_id
        ),
        None,
    )
    if current is None:
        raise HTTPException(404, "Заявка не найдена")
    if body.on and current["status"] in ("applied", "dry_run"):
        raise HTTPException(409, "На эту вакансию уже откликнулись")
    entry = ctx.applied_log.set_apply_anyway(body.source, body.external_id, body.on)
    assert entry is not None
    return {**entry, "effective_stage": effective_stage(entry)}


class PauseAllUpdate(BaseModel):
    paused: bool


@app.post("/api/pause-all")
def post_pause_all(body: PauseAllUpdate, ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Пауза на всё»: отклики, рассылка и переписка от вашего имени разом.
    Флаг в файле — его видит и бот в фоне (служба автозапуска)."""
    from main import stop_campaign_sending

    state = set_paused(ctx.output_folder, body.paused)
    if body.paused:
        stop_campaign_sending(ctx.output_folder)
    return state


@app.get("/api/replies")
def get_replies(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    entries = [
        e for e in ctx.applied_log.find_by_company("") if e.get("last_known_state")
    ]
    return sorted(entries, key=lambda e: e["applied_at"], reverse=True)


@app.get("/api/inbox")
def get_inbox(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Единые "Входящие": ответы hh (статус переговоров) и Telegram-
    диалоги, где HR хоть раз ответил, — одним списком, новые сверху."""
    applications = ctx.applied_log.find_by_company("")
    by_link = {e["link"]: e for e in applications}
    items = [
        {
            "channel": e["source"],
            "source": e["source"],
            "external_id": e["external_id"],
            "company": e["company"],
            "title": e["title"],
            "link": e["link"],
            "applied_at": e.get("applied_at"),
            "state_at": e.get("state_at") or e.get("stage_at"),
            # Этап, поставленный вручную (LinkedIn и др.), бывает без
            # статуса переговоров с площадки.
            "text": e.get("last_known_state") or "",
            "at": e.get("state_at") or e.get("stage_at") or e["applied_at"],
            "unread": False,
            "contact": None,
            "stage": effective_stage(e),
        }
        for e in applications
        # "Просмотрен"/"не просмотрен" — не ответ, во "Входящие" не идёт.
        if effective_stage(e) is not None
    ]
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    draft_by_contact = {
        d["contact"]: {"code": code, **d}
        for code, d in DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all().items()
        if not d.get("starter")
    }
    for conv in conversations.all():
        inbound = [m for m in conv["messages"] if m["direction"] == "in"]
        draft = draft_by_contact.get(conv["contact"])
        if not inbound and not draft:
            continue
        job_link = next(
            (m.get("job_link") for m in conv["messages"] if m.get("job_link")),
            "",
        )
        entry = by_link.get(job_link) or {}
        last_outbound = next(
            (
                message
                for message in reversed(conv["messages"])
                if message["direction"] == "out"
            ),
            None,
        )
        items.append(
            {
                "channel": "telegram_dm",
                "source": entry.get("source", "telegram"),
                "external_id": entry.get("external_id"),
                "company": entry.get("company", ""),
                "title": entry.get("title", ""),
                "link": job_link,
                "applied_at": entry.get("applied_at"),
                "sent_at": last_outbound.get("at") if last_outbound else None,
                "replied_at": inbound[-1]["at"] if inbound else None,
                "text": (
                    inbound[-1]["text"]
                    if inbound
                    else "Нет ответа — предлагаю напоминание"
                ),
                "at": (inbound or conv["messages"])[-1]["at"],
                "unread": conv.get("unread", False),
                "contact": conv["contact"],
                "stage": effective_stage(entry) if entry else None,
                "label": CATEGORY_LABELS.get(conv.get("label", ""), ""),
                "draft": draft,
            }
        )
    # Ответы на письма рассылки — сам текст в Gmail, здесь ссылка на него.
    for campaign in CampaignStore(ctx.output_folder).all().values():
        for email, item in campaign["items"].items():
            if item["status"] != "replied":
                continue
            items.append(
                {
                    "channel": "email",
                    "source": "email_campaign",
                    "external_id": None,
                    "company": item["company"],
                    "title": "",
                    "contact": email,
                    "link": "https://mail.google.com/mail/u/0/"
                    f"#search/from%3A{email}",
                    "sent_at": item.get("sent_at"),
                    "replied_at": item.get("replied_at"),
                    "text": "Ответили на письмо из рассылки "
                    f"«{campaign['name']}» — откройте переписку в "
                    "Gmail",
                    "at": item.get("replied_at")
                    or item.get("sent_at")
                    or campaign["created_at"],
                    "unread": False,
                    "stage": "replied",
                }
            )
    return sorted(items, key=lambda i: i["at"], reverse=True)


class OutreachSettings(BaseModel):
    email_address: Optional[str] = None
    email_app_password: Optional[str] = None
    hunter_api_key: Optional[str] = None
    email_daily_limit: Optional[int] = None
    warmup: Optional[bool] = None
    auto_send: Optional[bool] = None
    bounce_stop: Optional[int] = None
    send_from: Optional[int] = None
    send_to: Optional[int] = None
    send_hours_enabled: Optional[bool] = None
    weekdays_only: Optional[bool] = None
    follow_up_days: Optional[int] = None
    digest_enabled: Optional[bool] = None
    digest_hour: Optional[int] = None
    digest_quiet: Optional[bool] = None
    notify_activity: Optional[bool] = None
    notify_failures: Optional[bool] = None
    letter_instructions: Optional[str] = None
    skip_us_only: Optional[bool] = None
    skip_europe_only: Optional[bool] = None
    candidate_telegram: Optional[str] = None
    candidate_whatsapp: Optional[str] = None
    candidate_linkedin: Optional[str] = None


@app.get("/api/settings/outreach")
def get_outreach_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Всё про контакты HR и письма в одном месте — вместо правки
    secrets.yaml/work_preferences.yaml руками. Пароль и ключ не
    отдаются, только маска."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    email = secrets.get("email") or {}
    digest = ctx.config.get("digest") or {}
    excluded = ctx.config.get("excluded_remote_regions", ["us_only"])
    hunter = secrets.get("hunter_api_key") or ""
    return {
        "email_address": email.get("address") or "",
        "email_connected": bool(email.get("address") and email.get("app_password")),
        "hunter_preview": _mask_api_key(hunter) if hunter else "",
        **{
            k: v
            for k, v in mail_guard.settings(ctx.config).items()
            if k != "daily_limit"
        },
        "email_daily_limit": mail_guard.settings(ctx.config)["daily_limit"],
        "mail_plan": mail_guard.plan(ctx.config, ctx.output_folder),
        "auto_send": bool((ctx.config.get("direct") or {}).get("auto_send")),
        "follow_up_days": int(
            (ctx.config.get("telegram") or {}).get("follow_up_days", 7)
        ),
        "digest_enabled": digest.get("enabled", True) is not False,
        "digest_hour": int(digest.get("hour", 9)),
        "digest_quiet": bool(digest.get("quiet")),
        "notify_activity": (ctx.config.get("notify") or {}).get("activity", True)
        is not False,
        "notify_failures": (ctx.config.get("notify") or {}).get("failures", True)
        is not False,
        "letter_instructions": (ctx.config.get("direct") or {}).get(
            "letter_instructions", ""
        )
        or "",
        "skip_us_only": "us_only" in (excluded or []),
        "skip_europe_only": "europe_only" in (excluded or []),
        "candidate_telegram": (ctx.config.get("direct") or {}).get(
            "candidate_telegram", ""
        ),
        "candidate_whatsapp": (ctx.config.get("direct") or {}).get(
            "candidate_whatsapp", ""
        ),
        "candidate_linkedin": (ctx.config.get("direct") or {}).get(
            "candidate_linkedin", ""
        ),
        # Тот же явный "автовыбор резюме", что уже показан на вкладке
        # Telegram-парсера — здесь его не было, хотя роутинг email_ru/
        # email_en настраивается в том же «Мои резюме» и работает
        # точно так же (resolve_resume).
        "resume_route_ru": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "email", True)
        ),
        "resume_route_en": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "email", False)
        ),
    }


@app.post("/api/settings/outreach")
def post_outreach_settings(
    body: OutreachSettings, ctx: AppContext = Depends(get_ctx)
) -> dict:
    prefs = ctx.config_file
    if body.email_address is not None:
        set_source_field(
            ctx.secrets_file,
            "email",
            "address",
            body.email_address.strip(),
            quote=True,
        )
    if body.email_app_password:
        # Пароль приложения Google показывается блоками с пробелами.
        set_source_field(
            ctx.secrets_file,
            "email",
            "app_password",
            body.email_app_password.replace(" ", ""),
            quote=True,
        )
        # Новый пароль — снимаем стоп «Gmail не принял пароль» с рассылок.
        store = CampaignStore(ctx.output_folder)
        for cid, campaign in store.all().items():
            if campaign.get("error"):
                store.update(cid, error="", alerted="")
    if body.hunter_api_key:
        set_top_level_field(
            ctx.secrets_file, "hunter_api_key", body.hunter_api_key.strip()
        )
    if body.email_daily_limit is not None:
        set_source_field(
            prefs,
            "direct",
            "email_daily_limit",
            min(300, max(1, body.email_daily_limit)),
        )
    if body.warmup is not None:
        set_source_field(prefs, "direct", "warmup", body.warmup)
    if body.auto_send is not None:
        set_source_field(prefs, "direct", "auto_send", body.auto_send)
    if body.bounce_stop is not None:
        set_source_field(
            prefs,
            "direct",
            "bounce_stop",
            min(mail_guard.BOUNCE_STOP_MAX, max(1, body.bounce_stop)),
        )
    if body.weekdays_only is not None:
        set_source_field(prefs, "direct", "weekdays_only", body.weekdays_only)
    if body.send_hours_enabled is not None:
        set_source_field(prefs, "direct", "send_hours_enabled", body.send_hours_enabled)
    if (
        body.send_from is not None
        and body.send_to is not None
        and 0 <= body.send_from < body.send_to <= 24
    ):
        set_source_field(prefs, "direct", "send_from", body.send_from)
        set_source_field(prefs, "direct", "send_to", body.send_to)
    if body.follow_up_days is not None:
        # Одна настройка на оба канала: Telegram-диалоги и письма.
        days = max(0, body.follow_up_days)
        set_source_field(prefs, "telegram", "follow_up_days", days)
        set_source_field(prefs, "direct", "follow_up_days", days)
    if body.digest_enabled is not None:
        set_source_field(prefs, "digest", "enabled", body.digest_enabled)
    if body.digest_hour is not None:
        set_source_field(prefs, "digest", "hour", min(23, max(0, body.digest_hour)))
    if body.digest_quiet is not None:
        set_source_field(prefs, "digest", "quiet", body.digest_quiet)
    if body.notify_activity is not None:
        set_source_field(prefs, "notify", "activity", body.notify_activity)
    if body.notify_failures is not None:
        set_source_field(prefs, "notify", "failures", body.notify_failures)
    if body.letter_instructions is not None:
        set_source_field(
            prefs,
            "direct",
            "letter_instructions",
            body.letter_instructions.strip()[:2000],
            quote=True,
        )
    if body.skip_us_only is not None or body.skip_europe_only is not None:
        current = get_outreach_settings(ctx)
        regions = [
            region
            for region, on in (
                (
                    "us_only",
                    (
                        body.skip_us_only
                        if body.skip_us_only is not None
                        else current["skip_us_only"]
                    ),
                ),
                (
                    "europe_only",
                    (
                        body.skip_europe_only
                        if body.skip_europe_only is not None
                        else current["skip_europe_only"]
                    ),
                ),
            )
            if on
        ]
        set_list_field(prefs, "excluded_remote_regions", regions)
    # Необязательные контакты кандидата для подписи писем компаниям —
    # только то, что человек сам вписал; LLM их не придумывает
    # (см. build_contact_footer в hr_replies.py).
    if body.candidate_telegram is not None:
        set_source_field(
            prefs,
            "direct",
            "candidate_telegram",
            body.candidate_telegram.strip(),
        )
    if body.candidate_whatsapp is not None:
        set_source_field(
            prefs,
            "direct",
            "candidate_whatsapp",
            body.candidate_whatsapp.strip(),
        )
    if body.candidate_linkedin is not None:
        set_source_field(
            prefs,
            "direct",
            "candidate_linkedin",
            body.candidate_linkedin.strip(),
        )
    ctx.reload_config()
    return get_outreach_settings(ctx)


@app.post("/api/settings/outreach/test-email")
def post_test_email(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Проверка почты: вход по паролю приложения и письмо самому себе."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    credentials = secrets.get("email") or {}
    if not credentials.get("address") or not credentials.get("app_password"):
        raise HTTPException(400, "Сначала укажите адрес и пароль приложения")
    try:
        send_email(
            credentials,
            build_message(
                credentials["address"],
                credentials["address"],
                "CrossJob-AI: проверка почты",
                "Почта подключена — письма HR будут уходить с этого адреса.",
            ),
        )
    # Раньше любая ошибка отдавалась текстом самого исключения — для
    # неверного пароля это был бы сырой ответ SMTP-сервера ("535, b'5.7.8
    # Username and Password not accepted...'"), для сети — traceback
    # socket. Оба самых частых случая — своим текстом, остальное (редкое)
    # — как раньше, тем же сообщением.
    except smtplib.SMTPAuthenticationError:
        raise HTTPException(
            401,
            "Gmail не принял пароль приложения — проверьте, что "
            "скопировали все 16 символов без пробелов и что это "
            "именно пароль приложения (myaccount.google.com/"
            "apppasswords), а не обычный пароль от почты.",
        )
    except (smtplib.SMTPConnectError, socket.gaierror, TimeoutError, OSError):
        raise HTTPException(
            502,
            "Не удалось подключиться к серверу Gmail — проверьте "
            "интернет-соединение и попробуйте ещё раз.",
        )
    except Exception as e:
        raise HTTPException(502, f"Не удалось отправить: {e}")
    return {"ok": True}


def _draft_resume_display(config: dict, draft: dict) -> dict:
    """Какой PDF реально уйдёт вложением при отправке и для какой аудитории
    (та же логика выбора, что в main._send_email_draft) — только для показа
    в очереди черновиков. Имя файла само по себе не всегда подсказывает
    "русская/зарубежная" (например resume.pdf vs CV.pdf без суффиксов),
    поэтому подпись считаем отдельно и отдаём вместе с именем."""
    if draft.get("channel") != "email" or draft.get("kind") == "follow_up":
        return {"name": "", "russian": None}
    russian = bool(draft.get("russian", _looks_russian(draft.get("subject", ""))))
    resume_path = resolve_resume_name(config, draft.get("resume"))
    if resume_path is None:
        resume_path = resolve_resume(config, "email", russian)
    return {
        "name": resume_path.name if resume_path else "",
        "russian": russian if resume_path else None,
    }


@app.get("/api/hr-drafts")
def get_hr_drafts(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Очередь «Ждут вашего решения»: все черновики (ответы и
    напоминания в Telegram, письма HR) с вакансией, к которой относятся."""
    by_link = {e["link"]: e for e in ctx.applied_log.find_by_company("")}
    drafts = {
        code: d
        for code, d in DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all().items()
        if not d.get("campaign") and not d.get("starter")
    }

    def _entry(code: str, draft: dict) -> dict:
        resume = _draft_resume_display(ctx.config, draft)
        return {
            "code": code,
            **draft,
            "channel": draft.get("channel", "telegram"),
            "company": by_link.get(draft["job_link"], {}).get("company", ""),
            "title": by_link.get(draft["job_link"], {}).get("title", ""),
            "resume_file": resume["name"],
            "resume_russian": resume["russian"],
        }

    return sorted(
        (_entry(code, draft) for code, draft in drafts.items()),
        key=lambda d: d["created_at"],
        reverse=True,
    )


def _backfill_contact_book(ctx: AppContext, book: ContactBook) -> None:
    """Один раз при первом открытии вкладки: контакты, найденные раньше
    (email из вакансий «Прямого поиска»), переносятся в книгу."""
    for e in ctx.applied_log.find_by_company(""):
        if e.get("contacts"):
            book.add(
                e["company"],
                [
                    {
                        "kind": "email",
                        "value": c,
                        "source": "текст вакансии",
                        "source_url": e["link"],
                    }
                    for c in e["contacts"]
                ],
                vacancy={
                    "title": e["title"],
                    "link": e["link"],
                    "source": e["source"],
                },
            )
    if not book.path.exists():
        book._save({"companies": {}})


def _contact_status(
    contact: dict,
    conversations,
    sent_by_email: dict,
    draft_contacts: set,
    campaign=None,
) -> str:
    """sent_by_email: email → отклики, где ему писали; draft_contacts —
    кому есть черновик (оба — заранее, иначе на тысячах компаний это
    перебор всех откликов для каждого контакта)."""
    value = contact["value"].lower()
    # Отметки на самом контакте — письма из Telegram-парсера и «Входящих».
    if contact.get("replied_at"):
        return "replied"
    if contact.get("bounced_at"):
        return "bounced"
    if campaign and value in campaign.get("replied", ()):
        return "replied"
    if campaign and value in campaign.get("bounced", ()):
        return "bounced"
    if value in draft_contacts:
        return "draft"
    if contact.get("sent_at") or (campaign and value in campaign.get("sent", ())):
        return "written"
    if contact["kind"] == "telegram":
        conv = conversations.get(contact["value"])
        if conv:
            if any(m["direction"] == "in" for m in conv["messages"]):
                return "replied"
            return "written"
    if contact["kind"] == "email":
        sent = sent_by_email.get(value, [])
        if any(e.get("email_replied") for e in sent):
            return "replied"
        if sent:
            return "written"
    return "new"


_STATUS_ORDER = ["new", "bounced", "draft", "written", "replied"]


def _contact_events(
    ctx: AppContext, conversations, entries, drafts
) -> dict[str, list[dict]]:
    """История по каждому контакту (email/@ник → [{at, text}]) — для
    «последнего действия» и истории в карточке компании."""
    events: dict[str, list[dict]] = {}

    def add(value: str, at: str, text: str) -> None:
        if value and at:
            events.setdefault(value.lower(), []).append({"at": at, "text": text})

    for campaign in CampaignStore(ctx.output_folder).all().values():
        for email, item in campaign["items"].items():
            add(email, item.get("sent_at", ""), "письмо отправлено")
            add(email, item.get("followed_up_at", ""), "напоминание отправлено")
            add(email, item.get("replied_at", ""), "ответили на письмо")
            if item["status"] == "bounced":
                add(email, item.get("sent_at", ""), "письмо не дошло (возврат)")
    for draft in drafts.values():
        add(
            draft["contact"],
            draft.get("created_at", ""),
            "черновик ждёт отправки",
        )
    for conv in conversations.all():
        for m in conv["messages"]:
            add(
                conv["contact"],
                m["at"],
                (
                    "ответ в Telegram"
                    if m["direction"] == "in"
                    else "написали в Telegram"
                ),
            )
    for e in entries:
        add(
            e.get("outreach_email", ""),
            e.get("outreach_sent_at", ""),
            "письмо HR по вакансии",
        )
    for history in events.values():
        history.sort(key=lambda ev: ev["at"])
    return events


def _source_kind(source: str) -> str:
    """Для фильтра и значка в базе: file / telegram / sites / talanto /
    hirify / dossier / vacancy."""
    group = _source_group(source)
    return {
        "Telegram-каналы": "telegram",
        "Сайты компаний": "sites",
        "Talanto": "talanto",
        "Hirify": "hirify",
        "Досье компаний": "dossier",
        "Тексты вакансий": "vacancy",
    }.get(group, "file")


@app.get("/api/contacts")
def get_contacts(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Вкладка «Контакты»: компании и люди, которым можно написать, со
    статусом по каждому контакту (не писали / черновик / написали /
    ответили) — статус считается из переписки и черновиков."""
    book = ContactBook(ctx.output_folder)
    if not book.path.exists():
        _backfill_contact_book(ctx, book)
    # Пересчёт базы (статусы, история) дорогой на тысячах компаний, а
    # Главная спрашивает часто — считаем заново, только если изменился
    # какой-то из файлов, из которых она складывается, или чёрный список.
    sources = [
        book.path,
        ctx.output_folder / CAMPAIGNS_FILE,
        ctx.output_folder / HR_DRAFTS_FILE,
        ctx.output_folder / "telegram_conversations.json",
        ctx.applied_log.path,
    ]
    cache_key = (
        str(ctx.output_folder),
        tuple(p.stat().st_mtime_ns if p.exists() else 0 for p in sources),
        tuple(ctx.config.get("company_blacklist") or []),
    )
    if _CONTACTS_CACHE.get("key") == cache_key:
        return _CONTACTS_CACHE["value"]
    result = _build_contacts(ctx, book)
    _CONTACTS_CACHE.update(key=cache_key, value=result)
    return result


_CONTACTS_CACHE: dict = {}


def _build_contacts(ctx: AppContext, book: ContactBook) -> list[dict]:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    entries = ctx.applied_log.find_by_company("")
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    campaigns = CampaignStore(ctx.output_folder)
    campaign = {
        "sent": campaigns.emails_with_status("sent", "failed"),
        "bounced": campaigns.emails_with_status("bounced"),
        "replied": campaigns.emails_with_status("replied"),
    }
    events = _contact_events(ctx, conversations, entries, drafts)
    sent_by_email: dict[str, list[dict]] = {}
    for e in entries:
        if e.get("outreach_email"):
            sent_by_email.setdefault(e["outreach_email"].lower(), []).append(e)
    draft_contacts = {d["contact"].lower() for d in drafts.values()}
    # Общий чёрный список из «Что ищу» действует и на рассылку.
    blacklist = {
        company_key(c)
        for c in ctx.config.get("company_blacklist") or []
        if company_key(c)
    }
    cards = []
    for key, card in book.all().items():
        contacts = [
            {
                **c,
                "status": _contact_status(
                    c, conversations, sent_by_email, draft_contacts, campaign
                ),
                "source_kind": _source_kind(c.get("source", "")),
            }
            for c in card["contacts"]
        ]
        status = max(
            (c["status"] for c in contacts),
            key=_STATUS_ORDER.index,
            default="new",
        )
        if (
            card.get("do_not_contact")
            or company_key(card.get("company") or "") in blacklist
        ):
            status = "skip"
        history = sorted(
            [
                {
                    "at": c.get("found_at", ""),
                    "text": f"добавлен {c['value']} — "
                    f"{c.get('source') or 'источник не указан'}",
                }
                for c in card["contacts"]
            ]
            + [
                ev
                for c in card["contacts"]
                for ev in events.get(c["value"].lower(), [])
            ]
            + [
                {"at": c[f], "text": f"{text} {c['value']}"}
                for c in card["contacts"]
                for f, text in (
                    ("sent_at", "письмо отправлено"),
                    ("followed_up_at", "напоминание отправлено"),
                    ("replied_at", "ответили"),
                    ("bounced_at", "возврат письма"),
                )
                if c.get(f)
            ],
            key=lambda ev: ev["at"],
        )
        primary = next(
            (c for c in contacts if c["kind"] == "email"),
            contacts[0] if contacts else None,
        )
        cards.append(
            {
                "key": key,
                **card,
                "contacts": contacts,
                "status": status,
                # Текст вакансии (до 4000 символов) интерфейсу не нужен — на
                # тысячах компаний это мегабайты на каждое открытие Базы.
                "vacancies": [
                    {k: v for k, v in vac.items() if k != "text"}
                    for vac in card["vacancies"]
                ],
                "primary": primary,
                "hr": next((c["name"] for c in contacts if c.get("name")), ""),
                # Компания из «Сайтов компаний» без найденного email — тоже
                # «sites».
                "files": sorted(
                    {
                        _source_group(c.get("source", ""))[len("файл ") :]
                        for c in card["contacts"]
                        if c.get("source", "").startswith("файл ")
                    }
                ),
                "source_kinds": sorted(
                    {c["source_kind"] for c in contacts}
                    | (
                        {"sites"}
                        if any(v.get("source") == "direct" for v in card["vacancies"])
                        else set()
                    )
                ),
                "history": history,
                "last": history[-1] if history else None,
                # Какое резюме уйдёт вложением, если написать этой
                # компании (см. Настройки → Почта и письма → маршруты
                # резюме) — видно прямо на карточке, не только в
                # отдельной вкладке настроек.
                "resume_hint": (lambda resume: resume.name if resume else "")(
                    resolve_resume(ctx.config, "email", company_uses_russian(card))
                ),
            }
        )
    return sorted(cards, key=lambda c: c.get("updated_at", ""), reverse=True)


class ContactsBulk(BaseModel):
    keys: list[str]
    action: str  # skip / unskip / delete


@app.post("/api/contacts/bulk")
def post_contacts_bulk(body: ContactsBulk, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Действия над выбранными компаниями базы. delete возвращает
    удалённые карточки — UI может «Отменить» через /api/contacts/restore."""
    book = ContactBook(ctx.output_folder)
    if body.action in ("skip", "unskip"):
        book.update(body.keys, do_not_contact=body.action == "skip")
        return {"ok": True}
    if body.action in ("mark_written", "unmark_written"):
        # «Писал сам» — письмо ушло мимо бота; ручная отметка снимается,
        # а настоящая отправка (с message_id) — нет.
        now = datetime.now().astimezone().isoformat()
        cards = book.all()
        for key in body.keys:
            for c in (cards.get(key) or {}).get("contacts", []):
                if body.action == "mark_written" and not c.get("sent_at"):
                    book.update_contact(c["value"], sent_at=now, manual_written=True)
                elif body.action == "unmark_written" and c.get("manual_written"):
                    book.update_contact(c["value"], sent_at="", manual_written=False)
        return {"ok": True}
    if body.action == "delete":
        removed = book.delete(body.keys)
        _close_orphan_letters(ctx)
        return {"removed": removed}
    raise HTTPException(400, "Неизвестное действие")


class ContactsRestore(BaseModel):
    cards: list[dict]


@app.post("/api/contacts/restore")
def post_contacts_restore(
    body: ContactsRestore, ctx: AppContext = Depends(get_ctx)
) -> dict:
    ContactBook(ctx.output_folder).restore(body.cards)
    return {"ok": True}


_STATUS_TEXT = {
    "new": "не писали",
    "bounced": "возврат",
    "draft": "черновик",
    "written": "написали",
    "replied": "ответили",
    "skip": "не писать",
}


@app.get("/api/contacts/export")
def get_contacts_export(ctx: AppContext = Depends(get_ctx)) -> Response:
    """База в CSV для Excel/Google Таблиц. Те же заголовки понимает импорт —
    можно поправить в Excel и загрузить обратно."""
    import csv
    import io

    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow(
        [
            "Компания",
            "Email",
            "Telegram",
            "Имя HR",
            "Сайт",
            "Упор",
            "Источник",
            "Статус",
            "Последнее действие",
            "Дата",
        ]
    )
    for card in get_contacts(ctx):

        def by_kind(kind: str, card: dict = card) -> str:
            return ", ".join(c["value"] for c in card["contacts"] if c["kind"] == kind)

        last = card["last"] or {}
        writer.writerow(
            [
                card.get("company", ""),
                by_kind("email"),
                by_kind("telegram"),
                card["hr"],
                card.get("website", ""),
                card.get("emphasis", ""),
                "; ".join(sorted({c.get("source", "") for c in card["contacts"]})),
                _STATUS_TEXT.get(card["status"], card["status"]),
                last.get("text", ""),
                (last.get("at") or "")[:10],
            ]
        )
    name = f"crossjob-companies-{datetime.now().strftime('%Y-%m-%d')}.csv"
    # utf-8-sig — чтобы Excel открыл кириллицу без «кракозябр».
    return Response(
        buf.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={name}"},
    )


class DossierRequest(BaseModel):
    key: str
    website: str = ""


@app.post("/api/contacts/dossier")
def post_contact_dossier(
    body: DossierRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Досье компании: контакты со страниц её сайта и из Hunter — сразу
    в карточку. website — если сайт ещё не известен (вводится в карточке)."""
    book = ContactBook(ctx.output_folder)
    card = book.get(body.key)
    if card is None:
        raise HTTPException(404, "Компания не найдена")
    if body.website.strip():
        card = {**card, "website": body.website.strip()}
    hunter = ConfigValidator.load_yaml(ctx.secrets_file).get("hunter_api_key") or ""
    dossier = collect_dossier(card, hunter)
    if not dossier["website"]:
        raise HTTPException(
            404,
            "Сайт компании не найден — укажите его в карточке и повторите.",
        )
    before = len(card["contacts"])
    book.add(card["company"], dossier["contacts"], website=dossier["website"])
    after = len((book.get(body.key) or card)["contacts"])
    return {
        "website": dossier["website"],
        "added": after - before,
        "hunter_error": dossier.get("hunter_error", ""),
    }


def _plural(n: int, one: str, few: str, many: str) -> str:
    """Слово под число (1 ответ, 2 ответа, 5 ответов) — число пишет UI."""
    n = abs(n) % 100
    if 10 < n < 20:
        return many
    return one if n % 10 == 1 else few if 2 <= n % 10 <= 4 else many


@app.get("/api/filters/support")
def get_filters_support() -> dict:
    """Какие общие фильтры («Что ищу») понимает каждая площадка — для
    пометок «не поддерживается» в интерфейсе."""
    return {"support": FILTER_SUPPORT}


@app.get("/api/todo")
def get_todo(ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Что сделать сейчас» на Главной: только то, что ждёт человека,
    каждое — со ссылкой на нужный подраздел. Пустой список = бот
    справляется сам."""
    from datetime import timedelta

    items: list[dict] = []
    all_drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    # Письма рассылки живут в «Рассылках», во «Входящих» — только личные ответы
    # HR.
    drafts = {
        k: d
        for k, d in all_drafts.items()
        if not d.get("campaign") and not d.get("starter")
    }
    # Считаем по самой рассылке, а не по файлу черновиков: там же лежат
    # заготовки первых сообщений в Telegram-постах (starter) и черновики
    # адресов, уже пропущенных/упавших, — живьём 2026-10-31 «32 письма
    # ждут», а в «Рассылке» ждало 0.
    _drop_lost_drafts(ctx)
    campaign_drafts = sum(
        1
        for c in CampaignStore(ctx.output_folder).all().values()
        for item in c["items"].values()
        if item["status"] == "draft" and item.get("code") in all_drafts
    )
    if campaign_drafts:
        items.append(
            {
                "id": "campaign_drafts",
                "count": campaign_drafts,
                "view": "outreach",
                "text": _plural(
                    campaign_drafts,
                    "письмо рассылки ждёт",
                    "письма рассылки ждут",
                    "писем рассылки ждут",
                )
                + " отправки",
            }
        )
    if drafts:
        items.append(
            {
                "id": "drafts",
                "count": len(drafts),
                "view": "replies",
                "text": _plural(
                    len(drafts),
                    "сообщение HR ждёт",
                    "сообщения HR ждут",
                    "сообщений HR ждут",
                )
                + " вашего «Отправить»",
            }
        )
    since = datetime.now().astimezone() - timedelta(days=3)
    entries = ctx.applied_log.find_by_company("")
    # Интервью и офферы — своей строкой ниже, здесь только «просто ответили»:
    # иначе одни и те же приглашения считались дважды.
    fresh = [
        e
        for e in entries
        if effective_stage(e) == "replied"
        and datetime.fromisoformat(
            e.get("state_at") or e.get("stage_at") or e["applied_at"]
        )
        >= since
    ]
    unread = [
        c
        for c in TelegramConversations(
            ctx.output_folder / "telegram_conversations.json"
        ).all()
        if c.get("unread")
    ]
    if fresh or unread:
        items.append(
            {
                "id": "replies",
                "count": len(fresh) + len(unread),
                "view": "replies",
                "text": _plural(
                    len(fresh) + len(unread),
                    "новый ответ",
                    "новых ответа",
                    "новых ответов",
                )
                + " от работодателей за 3 дня",
            }
        )
    interviews = [e for e in entries if effective_stage(e) == "interview"]
    if interviews:
        items.append(
            {
                "id": "interviews",
                "count": len(interviews),
                "view": "replies",
                "text": _plural(len(interviews), "интервью", "интервью", "интервью")
                + " — справка к интервью у каждого в «Общении»",
            }
        )
    # «Кому ещё не писали» — в карточке «Компании и рассылка» с кнопкой
    # «Написать письма»; второй раз в «Что сделать сейчас» не дублируем.
    paused = [
        name for name, _ in ALL_SOURCES if is_still_blocked(ctx.output_folder, name)
    ]
    if paused:
        items.append(
            {
                "id": "paused",
                "count": len(paused),
                "view": "overview",
                "text": _plural(
                    len(paused),
                    "площадка на паузе",
                    "площадки на паузе",
                    "площадок на паузе",
                )
                + " после капчи/блокировки: "
                + ", ".join(paused)
                + " — пройдите проверку на сайте и напишите боту /resume "
                f"{paused[0]}",
            }
        )
    items += _broken_later(ctx)
    items += _health_items(ctx)
    return {
        "items": items,
        "setup": _setup_checklist(ctx),
        # Счётчик — только там, где ждёт действие: черновики на подтверждение.
        # «Не писали» в Базе на тысячах компаний — шум, а не сигнал.
        "badges": {
            "replies": len(drafts),
        },
    }


def _setup_checklist(ctx: AppContext) -> list[dict]:
    """«Готовность» на Главной: что подключено и куда нажать, если нет.
    goto — подраздел дашборда или вкладка настроек (settings-*).
    Только дешёвые проверки (файлы/ключи) — Главная обновляется часто."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    data_folder: Path = ctx.config["dataFolder"]
    telegram = ctx.config.get("telegram") or {}
    tg_logged_in = (ctx.output_folder / ".telegram_session.session").exists()
    profile_file = data_folder / "job_application_profile.yaml"
    profile = ConfigValidator.load_yaml(profile_file) if profile_file.exists() else {}
    # Порядок — это порядок шагов мастера на Главной. Первые три — нужные:
    # без них бот бесполезен; остальные — дополнительные каналы. «Запустить
    # бота» — не шаг настройки, а состояние: оно видно по кнопке в меню.
    checks = [
        (
            "resume",
            "Резюме",
            (data_folder / RESUME_PDF).exists(),
            "загрузите PDF — по нему пишутся письма и отклики",
            "resume",
        ),
        (
            "llm",
            "Ключ ИИ",
            bool(ctx.llm_api_key),
            "нужен для писем и подбора вакансий — бесплатный ключ "
            "получается за минуту",
            "settings-llm",
        ),
        (
            "schedule",
            "Площадки",
            any(
                (ctx.config.get(n) or {}).get("schedule_enabled")
                for n, _ in ALL_SOURCES
            )
            or bool(telegram.get("watch_enabled")),
            "выберите режим «Откликается сам» или «Только ищет» на "
            "карточках площадок ниже",
            "",
        ),
        (
            "salary",
            "Зарплатные ожидания",
            bool(
                ctx.config.get("salary_expectations")
                or (profile.get("salary_expectations") or {}).get("salary_range_usd")
            ),
            "нужны для подбора вакансий и ответов на анкеты",
            "settings-table",
        ),
        (
            "bot",
            "Бот в Telegram",
            bot_credentials(ctx.config) is not None,
            "сюда приходят вакансии с кнопками и ответы HR",
            "settings-notifications",
        ),
        (
            "telegram",
            "Вход в Telegram",
            tg_logged_in,
            "чтобы читать каналы с вакансиями",
            # Вход — в Настройки → Подключения (раньше — в «Общении»).
            "settings-accounts",
        ),
    ]
    if tg_logged_in:
        checks.append(
            (
                "watch",
                "Telegram-парсер",
                bool(telegram.get("watch_enabled")) and bool(telegram.get("channels")),
                "включите и добавьте каналы — вакансии будут приходить за " "секунды",
                "settings-tg-quick",
            )
        )
    checks += [
        (
            "gmail",
            "Почта Gmail",
            bool((secrets.get("email") or {}).get("app_password")),
            "для рассылки компаниям с резюме во вложении",
            "settings-outreach",
        ),
    ]
    # "bot"/"telegram"/"watch" — три разных Telegram-подключения подряд
    # в одном списке; без подписи после того, как все три уже зелёные,
    # не видно, чем они отличаются. У остальных проверок подсказка —
    # инструкция "как исправить", которая после ok теряет смысл, а у
    # этих трёх — короткое постоянное описание роли.
    _ok_hint = {
        "bot": (
            "личный бот в Telegram — сюда приходят вакансии с кнопками " "и ответы HR"
        ),
        "telegram": ("вход в Telegram под вашим аккаунтом — им читаются каналы ниже"),
        "watch": "мониторит добавленные каналы по словам-фильтрам",
    }
    return [
        {
            "id": i,
            "label": label,
            "ok": ok,
            "hint": (_ok_hint.get(i, "") if ok else hint),
            "goto": goto,
            "required": i in _REQUIRED_SETUP,
        }
        for i, label, ok, hint, goto in checks
    ]


_REQUIRED_SETUP = ("resume", "llm", "schedule")


def _health_items(ctx: AppContext) -> list[dict]:
    """Шлюз молчит, мало места на диске, формы LinkedIn не пройдены."""
    import shutil
    import time

    from src.job_sources.applied_log import EASY_APPLY_MAX_ATTEMPTS
    from src.scheduler import MIN_FREE_DISK_BYTES

    items: list[dict] = []
    state = gateway_state()
    last_post = state["last_post_at"]
    if (
        (ctx.config.get("telegram") or {}).get("watch_enabled")
        and state["alive"]
        and last_post
        and time.time() - last_post > 6 * 3600
    ):
        items.append(
            {
                "id": "gateway_silent",
                "count": "!",
                "view": "telegram",
                "text": "Telegram-шлюз не получал постов больше 6 часов "
                "— проверьте каналы",
            }
        )
    try:
        free = shutil.disk_usage(ctx.output_folder).free
    except OSError:
        free = MIN_FREE_DISK_BYTES
    if free < MIN_FREE_DISK_BYTES:
        items.append(
            {
                "id": "low_disk",
                "count": "!",
                "view": "overview",
                "text": f"На диске осталось {free / 1024**3:.1f} ГБ — "
                "освободите место, иначе шлюз и браузеры падают",
            }
        )
    stuck = [
        e
        for e in ctx.applied_log.entries_by_source_and_status(
            "linkedin", "skipped_easy_apply_failed"
        )
        if e.get("retry_count", 1) >= EASY_APPLY_MAX_ATTEMPTS
    ]
    if stuck:
        items.append(
            {
                "id": "linkedin_forms",
                "count": len(stuck),
                "view": "history",
                "text": _plural(
                    len(stuck),
                    "форма LinkedIn не пройдена",
                    "формы LinkedIn не пройдены",
                    "форм LinkedIn не пройдено",
                )
                + f" за {EASY_APPLY_MAX_ATTEMPTS} попытки — откликнитесь "
                "вручную",
            }
        )
    return items


def _broken_later(ctx: AppContext) -> list[dict]:
    """Что было настроено, но перестало работать, — одной строкой в «Что
    сделать сейчас», а не возвратом мастера настройки."""
    from src.job_sources.telegram.watcher import active_watcher

    items = []
    telegram = ctx.config.get("telegram") or {}
    if (
        telegram.get("watch_enabled")
        and not (ctx.output_folder / ".telegram_session.session").exists()
    ):
        items.append(
            {
                "id": "tg_login",
                "count": "!",
                "view": "settings-accounts",
                "text": "Telegram-парсер включён, но вход в Telegram слетел "
                "— войдите снова",
            }
        )
    watcher = active_watcher()
    if watcher is not None and not watcher.connected:
        items.append(
            {
                "id": "watch_conn",
                "count": "!",
                "view": "logs",
                "text": "Telegram-парсер переподключается — если долго, "
                "подробности в «Логах»",
            }
        )
    return items


class ApplicationRef(BaseModel):
    source: str
    external_id: str


@app.post("/api/contacts/from-application")
def post_contact_from_application(
    body: ApplicationRef, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Найти HR» у любой вакансии из «Вакансий»: заводит компанию во
    вкладке «Контакты» (с этой вакансией) и сразу пробует досье. Если сайт
    компании неизвестен — карточка остаётся с полем «сайт компании»."""
    entry = _entry_or_404(ctx, body.source, body.external_id)
    if not entry["company"]:
        raise HTTPException(400, "У вакансии не указана компания")
    book = ContactBook(ctx.output_folder)
    contacts = [
        {
            "kind": "email",
            "value": c,
            "source": "текст вакансии",
            "source_url": entry["link"],
        }
        for c in entry.get("contacts") or []
    ]
    key = book.add(
        entry["company"],
        contacts,
        vacancy={
            "title": entry["title"],
            "link": entry["link"],
            "source": entry["source"],
        },
        website=entry.get("company_url") or "",
    )
    try:
        result = post_contact_dossier(DossierRequest(key=key), ctx)
    except HTTPException as e:
        return {"key": key, "added": 0, "message": e.detail}
    return {"key": key, "added": result["added"], "message": ""}


IMPORT_PREVIEW_FILE = ".import_preview.json"
MAX_CONTACT_IMPORT_BYTES = 25 * 1024 * 1024
CONTACT_IMPORT_EXTENSIONS = {
    ".csv",
    ".tsv",
    ".xlsx",
    ".md",
    ".txt",
    ".pdf",
    ".docx",
}


def _written_emails(ctx: AppContext) -> set[str]:
    written = {
        (e.get("outreach_email") or "").lower()
        for e in ctx.applied_log.find_by_company("")
        if e.get("outreach_email")
    }
    return written | CampaignStore(ctx.output_folder).emails_with_status(
        "sent", "replied", "bounced"
    )


# ponytail: задачи импорта живут в памяти процесса — после перезапуска
# дашборда незаконченный разбор надо запустить заново.
IMPORT_JOBS: dict[str, dict] = {}
IMPORT_TABLES: dict[str, tuple[str, list[list[str]]]] = {}


def _save_import_preview(
    ctx: AppContext,
    token: str,
    filename: str,
    rows: list[dict],
    metadata: Optional[dict] = None,
) -> None:
    import json as _json

    job = IMPORT_JOBS[token]
    if not rows:
        raise ValueError("Не нашёл в файле ни компаний, ни email.")
    job.update(stage=f"Проверяю адреса ({len(rows)})", done=0, total=0)
    known = {
        contact["value"].lower()
        for card in ContactBook(ctx.output_folder).all().values()
        for contact in card["contacts"]
        if contact["kind"] == "email"
    }
    result = import_preview(rows, known, _written_emails(ctx))
    payload = {
        "token": token,
        "filename": filename,
        **(metadata or {}),
        **result,
    }
    (ctx.output_folder / IMPORT_PREVIEW_FILE).write_text(
        _json.dumps(payload, ensure_ascii=False), encoding="utf-8"
    )
    job.update(state="done", stats=result["stats"], items=result["items"][:300])


def _run_table_import(
    ctx: AppContext,
    token: str,
    filename: str,
    table: list[list[str]],
    field_mapping: Optional[dict[str, Optional[int]]] = None,
) -> None:
    """Prepare a table preview using detected or user-selected columns."""
    job = IMPORT_JOBS[token]
    try:
        header_index, headers, suggested = import_table_mapping(table)
        selected: Mapping[str, Optional[int]] = suggested
        if field_mapping is not None:
            manual_mapping: dict[str, Optional[int]] = {}
            for field, column in field_mapping.items():
                if field in IMPORT_FIELDS:
                    manual_mapping[field] = column
            selected = manual_mapping
        job.update(
            header_row=header_index + 1,
            headers=headers,
            column_mapping=selected,
        )
        if not any(selected.get(field) is not None for field in ("company", "email")):
            job.update(
                state="needs_mapping",
                detail=("Выберите столбец компании или email, чтобы продолжить."),
            )
            return
        rows = rows_from_table(
            table,
            field_mapping=field_mapping if field_mapping is not None else None,
        )
        _save_import_preview(
            ctx,
            token,
            filename,
            rows,
            {
                "header_row": header_index + 1,
                "headers": headers,
                "column_mapping": selected,
            },
        )
    except (ValueError, KeyError, IndexError) as e:
        job.update(state="error", detail=str(e) or "Не удалось разобрать таблицу")
    except Exception as e:
        logger.exception("Сопоставление столбцов импорта упало")
        job.update(state="error", detail=f"Не удалось разобрать таблицу: {e}")


def _run_import(ctx: AppContext, token: str, filename: str, data: bytes) -> None:
    """Разбор файла в фоне: большой PDF идёт к LLM частями, адреса
    проверяются параллельно — дашборд при этом не замирает."""
    job = IMPORT_JOBS[token]
    try:
        job["stage"] = "Читаю файл"

        def ocr_progress(done: int, total: int) -> None:
            job.update(
                stage=f"Распознаю PDF (OCR): {done}/{total}",
                done=done,
                total=total,
            )

        table, text = read_file(filename, data, on_ocr_progress=ocr_progress)
        if table is not None:
            job["warnings"] = getattr(table, "warnings", [])
            IMPORT_TABLES[token] = (filename, table)
            _run_table_import(ctx, token, filename, table)
            return
        else:
            if not text.strip():
                raise ValueError(
                    "В файле нет текста для импорта. Возможно, PDF "
                    "отсканирован: "
                    "сначала распознайте его через OCR или сохраните список "
                    "как CSV/XLSX."
                )
            if not ctx.llm_api_key:
                raise ValueError(
                    "Для разбора свободного текста из TXT, MD, DOCX или PDF "
                    "нужен настроенный ключ ИИ. Таблицы XLSX, CSV и TSV "
                    "разбираются без него."
                )

            def progress(done: int, total: int) -> None:
                job.update(stage="Раскладываю по компаниям", done=done, total=total)

            rows = rows_from_text(text, ctx.llm_api_key, progress)
        _save_import_preview(ctx, token, filename, rows)
    except (ValueError, KeyError, IndexError, zipfile.BadZipFile) as e:
        job.update(state="error", detail=str(e) or "Не удалось разобрать файл")
    except Exception as e:
        logger.exception("Импорт файла упал")
        job.update(state="error", detail=f"Не удалось разобрать файл: {e}")


class ImportColumnMapping(BaseModel):
    mapping: dict[str, Optional[int]]


@app.post("/api/import/preview/{token}/mapping")
def post_import_column_mapping(
    token: str,
    body: ImportColumnMapping,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Rebuild a spreadsheet preview with columns selected in the UI."""
    import threading

    saved = IMPORT_TABLES.get(token)
    job = IMPORT_JOBS.get(token)
    if saved is None or job is None:
        raise HTTPException(404, "Разбор таблицы устарел — загрузите файл ещё раз")
    filename, table = saved
    width = len(table[job.get("header_row", 1) - 1])
    for field, column in body.mapping.items():
        if field not in IMPORT_FIELDS:
            raise HTTPException(422, f"Неизвестное поле: {field}")
        if column is not None and not 0 <= column < width:
            raise HTTPException(422, "Номер столбца выходит за границы таблицы")
    used_columns = [column for column in body.mapping.values() if column is not None]
    if len(used_columns) != len(set(used_columns)):
        raise HTTPException(422, "Один столбец нельзя назначить двум полям")
    job.update(state="running", stage="Применяю сопоставление", done=0, total=0)
    threading.Thread(
        target=_run_table_import,
        args=(ctx, token, filename, table, body.mapping),
        daemon=True,
    ).start()
    return {"token": token}


@app.post("/api/import/preview")
async def post_import_preview(
    file: UploadFile = File(...), ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 1 импорта: запустить разбор файла в фоне, ничего не сохраняя.
    Прогресс и результат — GET /api/import/preview/{token}, сохранение —
    /api/import/commit."""
    import secrets as _secrets
    import threading

    filename = Path((file.filename or "file.txt").replace("\\", "/")).name
    if Path(filename).suffix.casefold() not in CONTACT_IMPORT_EXTENSIONS:
        raise HTTPException(
            415,
            "Формат не поддерживается. Загрузите XLSX, CSV, TSV, MD, "
            "TXT, PDF или DOCX.",
        )
    data = await file.read(MAX_CONTACT_IMPORT_BYTES + 1)
    if not data:
        raise HTTPException(400, "Файл пустой.")
    if len(data) > MAX_CONTACT_IMPORT_BYTES:
        raise HTTPException(413, "Файл слишком большой. Максимальный размер — 25 МБ.")
    token = _secrets.token_hex(16)
    IMPORT_JOBS[token] = {
        "state": "running",
        "stage": "Загружаю",
        "done": 0,
        "total": 0,
        "filename": filename,
    }
    threading.Thread(
        target=_run_import, args=(ctx, token, filename, data), daemon=True
    ).start()
    return {"token": token}


@app.get("/api/import/preview/{token}")
def get_import_preview(token: str) -> dict:
    job = IMPORT_JOBS.get(token)
    if job is None:
        raise HTTPException(404, "Разбор не найден — загрузите файл ещё раз")
    return {"token": token, **job}


class ImportCommit(BaseModel):
    token: str
    include_unverified: bool = True


@app.post("/api/import/commit")
def post_import_commit(body: ImportCommit, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Шаг 2: сохранить разобранное в общую базу контактов. Адреса с
    ошибкой (нет почтового сервера, неверный формат) не добавляются."""
    import json as _json

    path = ctx.output_folder / IMPORT_PREVIEW_FILE
    try:
        saved = _json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise HTTPException(404, "Превью устарело — загрузите файл ещё раз")
    if saved.get("token") != body.token:
        raise HTTPException(409, "Превью устарело — загрузите файл ещё раз")
    book = ContactBook(ctx.output_folder)
    companies, contacts = set(), 0
    filename = saved.get("filename") or "файл"
    for item in saved["items"]:
        take_email = item["email"] and item["check"] in (
            ("ok", "unknown", "written")
            if body.include_unverified
            else ("ok", "written")
        )
        found = []
        source = f"файл {filename}, строка {item['row']}"
        if take_email:
            found.append(
                {
                    "kind": "email",
                    "value": item["email"],
                    "name": item.get("name", ""),
                    "position": item.get("position", ""),
                    "source": source,
                    "source_url": item.get("source_url", ""),
                }
            )
        if item.get("telegram"):
            found.append(
                {
                    "kind": "telegram",
                    "value": item["telegram"],
                    "name": item.get("name", ""),
                    "source": source,
                    "source_url": item.get("source_url", ""),
                }
            )
        if not item.get("company") and not found:
            continue
        key = book.add(
            item.get("company", ""),
            found,
            vacancy=(
                {
                    "title": item.get("title", ""),
                    "link": item.get("link", ""),
                    "source": "import",
                }
                if item.get("link")
                else None
            ),
            website=item.get("website", ""),
            emphasis=item.get("emphasis", ""),
        )
        if key:
            companies.add(key)
            contacts += len(found)
    path.unlink(missing_ok=True)
    IMPORT_TABLES.pop(body.token, None)
    IMPORT_JOBS.pop(body.token, None)
    return {
        "companies": len(companies),
        "contacts": contacts,
        "filename": filename,
    }


def _drop_lost_drafts(ctx: AppContext) -> None:
    """Письмо рассылки удалили в обход неё (во «Входящих», чисткой
    черновиков) — адрес остался «черновиком» без текста: карточка обещала
    «готово 1 письмо», а показать нечего. Такие — «пропущено».
    И обратно: «письмо удалено», а черновик на месте — пометка ложная
    (файл черновиков читался посреди записи и казался пустым, живьём
    2026-10-31: 11 писем рассылки пропали из «Рассылки», а в Базе висели
    «черновиком», и «Написать письма» отвечал «уже писали»)."""
    store = CampaignStore(ctx.output_folder)
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    for cid, campaign in store.all().items():
        for email, item in campaign["items"].items():
            if item["status"] == "draft" and item.get("code") not in drafts:
                store.update_item(cid, email, status="skipped", reason="письмо удалено")
            elif item.get("code") in drafts and (
                (item["status"] == "skipped" and item.get("reason") == "письмо удалено")
                # Gmail был недоступен (VPN) — письмо не виновато, повторим.
                or (
                    item["status"] == "failed"
                    and is_network_error(item.get("reason", ""))
                )
            ):
                store.update_item(cid, email, status="draft", reason="")


def _campaign_view(ctx: AppContext, campaign: Optional[dict]) -> dict:
    if campaign is None:  # удалили, пока шёл запрос
        raise HTTPException(404, "Рассылка не найдена")
    # Текст готовых писем — чтобы прочитать их прямо в рассылке.
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    return {
        "id": campaign["id"],
        "name": campaign["name"],
        "created_at": campaign["created_at"],
        "stats": {
            **campaign_stats(campaign),
            "followed_up": sum(
                1 for i in campaign["items"].values() if i.get("followed_up_at")
            ),
        },
        "progress": CampaignJob.progress(campaign["id"]),
        "sending": bool(campaign.get("sending")),
        "items": [
            {
                "email": email,
                **item,
                "subject": drafts.get(item["code"], {}).get("subject", ""),
                "text": drafts.get(item["code"], {}).get("text", ""),
                # Готовое напоминание (молчат N дней) — если его не убрали.
                "follow_up_text": (
                    drafts.get(item.get("follow_up_code", ""), {}).get("text", "")
                    if not item.get("followed_up_at")
                    else ""
                ),
            }
            for email, item in campaign["items"].items()
        ],
    }


@app.get("/api/outreach/sent")
def get_outreach_sent(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Журнал «Отправленные»: все письма рассылок, которые ушли (в том
    числе ответившие, возвраты и неудачи), новые сверху."""
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all()
    rows = []
    for campaign in CampaignStore(ctx.output_folder).all().values():
        for email, item in campaign["items"].items():
            if item["status"] not in ("sent", "replied", "bounced", "failed"):
                continue
            draft = drafts.get(item.get("code", ""), {})
            rows.append(
                {
                    "sent_at": item.get("sent_at") or "",
                    "email": email,
                    "company": item.get("company", ""),
                    "subject": item.get("subject") or draft.get("subject", ""),
                    "text": item.get("text") or draft.get("text", ""),
                    "status": item["status"],
                    "reason": item.get("reason", ""),
                    "campaign": campaign["name"],
                }
            )
    rows.sort(key=lambda r: r["sent_at"], reverse=True)
    return {"items": rows}


@app.get("/api/campaigns")
def get_campaigns(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Рассылки и сколько адресов из базы ещё можно в них взять."""
    in_campaigns = CampaignStore(ctx.output_folder).emails_taken()
    sources: dict[str, int] = {}
    available = 0
    for card in get_contacts(ctx):
        if card["status"] == "skip":
            continue  # «не писать» — в рассылки не попадает
        email = next(
            (
                c
                for c in card["contacts"]
                if c["kind"] == "email"
                and c["status"] == "new"
                and c["value"].lower() not in in_campaigns
            ),
            None,
        )
        if email:
            available += 1
            label = _source_group(email.get("source", ""))
            sources[label] = sources.get(label, 0) + 1
    _drop_lost_drafts(ctx)
    campaigns = sorted(
        CampaignStore(ctx.output_folder).all().values(),
        key=lambda c: c["created_at"],
        reverse=True,
    )
    plan = mail_guard.plan(ctx.config, ctx.output_folder)
    return {
        "available": available,
        "sources": sources,
        "campaigns": [_campaign_view(ctx, c) for c in campaigns],
        "daily_limit": plan["limit"],
        "mail_plan": plan,
        "mail_status": _mail_status(ctx),
        # Сколько дней отправки займёт всё, что можно написать, — с разогревом.
        "days_needed": mail_guard.days_needed(plan, available),
        "email_connected": bool(
            (ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}).get(
                "app_password"
            )
        ),
    }


def _source_group(source: str) -> str:
    """Группа источника для фильтра рассылки."""
    if source.startswith("Сайты компаний"):
        return "Сайты компаний"
    if source.startswith("Talanto"):
        return "Talanto"
    if source.startswith("Hirify"):
        return "Hirify"
    if source.startswith("файл "):
        return source.split(",")[0]
    # «пост в @канал» — найден в посте (email для отклика, «не писать»),
    # «отклик на пост в @канал» — мы ему написали
    # (remember_telegram_post_contact).
    if source.startswith(("пост в ", "отклик на пост в ")):
        return "Telegram-каналы"
    if source.startswith("сайт") or source.startswith("Hunter"):
        return "Досье компаний"
    return "Тексты вакансий"


class CampaignCreate(BaseModel):
    name: str = ""
    source: str = ""  # "" — все источники
    keys: list[str] = []  # выбранные в базе компании; пусто — все подходящие


def _campaign_targets(
    ctx: AppContext,
    source: str = "",
    keys: list[str] | None = None,
) -> list[dict]:
    """Кому можно написать: по одному новому email на компанию, которой ещё
    нет ни в одной рассылке и которую не отметили «не писать»."""
    store = CampaignStore(ctx.output_folder)
    in_campaigns = store.emails_taken()
    targets = []
    for card in get_contacts(ctx):
        if card["status"] == "skip":
            continue  # «не писать» — в рассылки не попадает
        email = next(
            (
                c
                for c in card["contacts"]
                if c["kind"] == "email"
                and c["status"] == "new"
                and c["value"].lower() not in in_campaigns
                and (not source or _source_group(c.get("source", "")) == source)
            ),
            None,
        )
        if email and (not keys or card["key"] in keys):
            targets.append(
                {
                    "key": card["key"],
                    "email": email["value"],
                    "company": card["company"] or email["value"],
                }
            )
    return targets


def _close_orphan_letters(ctx: AppContext) -> int:
    """Письма компаний, удалённых из Базы, закрываются: ни ожидающих адресов,
    ни черновиков в рассылке и во «Входящих» от них не остаётся."""
    cards = ContactBook(ctx.output_folder).all()
    emails = {
        c["value"].lower()
        for card in cards.values()
        for c in card["contacts"]
        if c["kind"] == "email"
    }
    count, codes = CampaignStore(ctx.output_folder).skip_orphans(set(cards), emails)
    if codes:
        drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
        for code in codes:
            drafts.remove(code)
    return count


def _absorb_new_companies(ctx: AppContext) -> int:
    """Новые компании Базы — в очередь идущей рассылки «всем» (не для
    выбранных вручную и не по одному источнику). Письма им пишутся первыми
    — см. сортировку по свежести в start_campaign_job.

    Telegram — наравне с остальными: из постов в Базу попадает только
    email для отклика, который ИИ подтвердил в проверенной вакансии
    (remember_telegram_post_contact). Раньше туда шли все контакты поста,
    и рассылка «всем» однажды написала кандидату из поста «Ищу работу» —
    поэтому Telegram держали за отдельной галочкой; теперь мусор
    отсекается до Базы, и галочка не нужна."""
    store = CampaignStore(ctx.output_folder)
    _close_orphan_letters(ctx)
    started = [
        c
        for c in store.all().values()
        if c.get("batch_day") and c.get("scope") == "all"
    ]
    if not started:
        return 0
    latest = max(started, key=lambda c: c["created_at"])
    targets = _campaign_targets(ctx)
    return store.add_items(latest["id"], targets) if targets else 0


@app.post("/api/campaigns")
def post_campaign(body: CampaignCreate, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Новая рассылка: по одному адресу на компанию, кому ещё не писали."""
    store = CampaignStore(ctx.output_folder)
    targets = _campaign_targets(ctx, body.source, body.keys)
    if not targets and body.keys:
        _drop_lost_drafts(ctx)  # ложное «письмо удалено» — снова черновик
        if any(
            card["status"] == "draft"
            for card in get_contacts(ctx)
            if card["key"] in body.keys
        ):
            raise HTTPException(
                400,
                "Письма выбранным уже написаны и ждут отправки — "
                "откройте «Рассылку» или «Общение → Ждут вашего решения»",
            )
    if not targets:
        raise HTTPException(
            400,
            (
                "Среди выбранных нет компаний с email, которым вы ещё не " "писали"
                if body.keys
                else "Нет компаний с email, которым вы ещё не писали"
            ),
        )
    label = (
        f"Выбранные ({len(targets)})" if body.keys else body.source or "Все источники"
    )
    name = body.name.strip() or f"{label} — {datetime.now().strftime('%d.%m %H:%M')}"
    campaign_id = store.create(name, targets)
    if not body.source and not body.keys:
        store.update(campaign_id, scope="all")  # сюда же пойдут новые компании Базы
    return _campaign_view(ctx, store.get(campaign_id))


class CampaignRun(BaseModel):
    resume: str = ""  # имя PDF из data_folder/telegram или "" — основное резюме


@app.post("/api/campaigns/{campaign_id}/{action}")
def post_campaign_action(
    campaign_id: str,
    action: str,
    body: CampaignRun = CampaignRun(),
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """prepare — написать письма; send — отправить черновики; stop."""
    store = CampaignStore(ctx.output_folder)
    if store.get(campaign_id) is None:
        raise HTTPException(404, "Рассылка не найдена")
    if action == "stop":
        job = CampaignJob.RUNNING.get(campaign_id)
        if job:
            job.stop()
        store.update(campaign_id, sending=False)  # и не продолжать завтра
        return _campaign_view(ctx, store.get(campaign_id))
    if CampaignJob.RUNNING.get(campaign_id):
        raise HTTPException(409, "По этой рассылке уже идёт работа")
    if action == "prepare":
        if not ctx.llm_api_key:
            raise HTTPException(400, "Нужен ключ ИИ (Настройки → Провайдер ИИ)")
        _absorb_new_companies(ctx)
        _start_campaign_job(ctx.config, ctx.llm_api_key, campaign_id, "prepare")
    elif action == "followups":
        if not (ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}).get(
            "app_password"
        ):
            raise HTTPException(400, "Подключите почту: Настройки → Контакты и письма")
        _start_campaign_job(ctx.config, ctx.llm_api_key, campaign_id, "followups")
    elif action == "send":
        if not (ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}).get(
            "app_password"
        ):
            raise HTTPException(400, "Подключите почту: Настройки → Контакты и письма")
        resume = None
        if body.resume:
            candidate = (
                ctx.config["dataFolder"] / TELEGRAM_FOLDER / body.resume
            ).resolve()
            if (
                candidate.parent
                == (ctx.config["dataFolder"] / TELEGRAM_FOLDER).resolve()
                and candidate.exists()
            ):
                resume = candidate
        _start_campaign_job(ctx.config, ctx.llm_api_key, campaign_id, "send", resume)
    else:
        raise HTTPException(400, "Неизвестное действие")
    return _campaign_view(ctx, store.get(campaign_id))


@app.delete("/api/campaigns/{campaign_id}")
def delete_campaign(campaign_id: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    if CampaignJob.RUNNING.get(campaign_id):
        raise HTTPException(409, "Сначала остановите рассылку")
    store = CampaignStore(ctx.output_folder)
    campaign = store.get(campaign_id)
    if campaign:
        drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
        for item in campaign["items"].values():
            if item["status"] == "draft" and item["code"]:
                drafts.remove(item["code"])
        store.delete(campaign_id)
    return {"ok": True}


class ContactDraftRequest(BaseModel):
    key: str
    kind: str
    value: str


@app.post("/api/contacts/draft")
def post_contact_draft(
    body: ContactDraftRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Черновик первого сообщения этому контакту — появится во
    «Входящих» в блоке «Ждут вашего решения»."""
    if body.kind not in ("telegram", "email"):
        raise HTTPException(400, "Написать можно в Telegram или на email")
    card = ContactBook(ctx.output_folder).get(body.key)
    if card is None:
        raise HTTPException(404, "Компания не найдена")
    vacancy = card["vacancies"][-1] if card["vacancies"] else {}
    # Было жёстко зашито на resume.pdf независимо от языка/площадки
    # компании — тот же баг, что уже чинил в тренажёре интервью и
    # кнопке "📎 Резюме" в Telegram-чате. company_uses_russian — та же
    # логика, что main._check_contact_book_mail уже использует для
    # рассылки этой же Базе компаний.
    resume = resolve_resume(
        ctx.config, cast(ResumeChannel, body.kind), company_uses_russian(card)
    )
    if resume is None:
        resume = ctx.config["dataFolder"] / RESUME_PDF
    if not resume.exists():
        raise HTTPException(404, "Резюме не найдено — загрузите в «Мои резюме»")
    name = candidate_name(ctx.config, resume)
    try:
        message = generate_first_message(
            resume,
            name,
            card["company"],
            vacancy.get("title", ""),
            vacancy.get("text", ""),
            body.kind,
            ctx.llm_api_key,
        )
    except Exception as e:
        raise HTTPException(502, f"ИИ не ответил: {e}")
    extra = (
        {"channel": "email", "subject": message["subject"]}
        if body.kind == "email"
        else {}
    )
    code = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        body.value,
        message["text"],
        "first" if body.kind == "telegram" else "email",
        vacancy.get("link", ""),
        russian=company_uses_russian(card),
        resume=resume_relative_name(ctx.config, resume),
        **extra,
    )
    return {"code": code, "text": message["text"]}


class DraftSend(BaseModel):
    text: str = ""
    # Резюме файлом («Резюме: …» под сообщением в «Общении»); None — как
    # раньше: в Telegram без файла, в письме — основное резюме.
    resume: Optional[str] = None


@app.post("/api/hr-drafts/{code}/send")
def post_send_hr_draft(
    code: str, body: DraftSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    draft = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).get(code) or {}
    resume = _resume_path_or_400(ctx, body.resume or "")
    is_email = draft.get("channel") == "email"
    result = _send_hr_draft(
        ctx.config, code, body.text, attachment=resume if is_email else None
    )
    if not result.startswith("Отправлено"):
        raise HTTPException(status_code=400, detail=result)
    if draft.get("post_id") and is_email:
        # Письмо на email из Telegram-поста не проходит через send_hr_draft
        # для личного Telegram; отметить его здесь после подтверждения.
        update_watch_post(
            ctx.output_folder,
            draft["post_id"],
            status="sent",
            contact=draft.get("contact", ""),
            sent_at=datetime.now().astimezone().isoformat(),
        )
    if resume is not None and not is_email and draft:
        creds = _telegram_secrets(ctx)
        try:
            assert creds is not None
            with TelegramSourceClient(
                int(creds[0]), creds[1], _telegram_session_path(ctx)
            ) as client:
                client.send_file(draft["contact"], resume)
            TelegramConversations(
                ctx.output_folder / "telegram_conversations.json"
            ).record_outbound(
                draft["contact"],
                f"Отправлено резюме ({resume.name})",
                counts_toward_limit=False,
            )
            result += " + резюме"
        except Exception as e:
            result += f" Резюме не ушло: {e}"
    return {"message": result}


@app.put("/api/hr-drafts/{code}")
def put_hr_draft(
    code: str, body: DraftSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Правка текста черновика до отправки (письмо рассылки)."""
    if not body.text.strip() or not DraftStore(
        ctx.output_folder / HR_DRAFTS_FILE
    ).update_text(code, body.text):
        raise HTTPException(status_code=404, detail="Черновик не найден")
    return {"ok": True}


@app.post("/api/hr-drafts/{code}/skip")
def post_skip_hr_draft(code: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    store = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    draft = store.get(code) or {}
    if draft.get("campaign") and draft["kind"] != "follow_up":
        # Письмо убрали из рассылки — адрес в ней «пропущен», счётчики честные.
        CampaignStore(ctx.output_folder).update_item(
            draft["campaign"], draft["contact"], status="skipped"
        )
    store.remove(code)
    return {"ok": True}


@app.get("/api/headhunter/reminders")
def get_headhunter_reminders(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Отклики HH, которые никто не просмотрел дольше
    headhunter.reminder_follow_up_days (0 — выключено) — с готовым
    текстом напоминания. Отправка — только по кнопке, вручную."""
    days = int((ctx.config.get("headhunter") or {}).get("reminder_follow_up_days", 7))
    entries = ctx.applied_log.entries_by_source_and_status("headhunter", "applied")
    return [
        {
            "external_id": e["external_id"],
            "company": e["company"],
            "title": e["title"],
            "link": e["link"],
            "applied_at": e["applied_at"],
            "text": hh_reminder_text(e),
        }
        for e in due_hh_reminders(entries, days)
    ]


class HeadhunterReminderSend(BaseModel):
    external_id: str
    text: str


class HeadhunterRemindersSend(BaseModel):
    reminders: list[HeadhunterReminderSend]


class CompanyAdd(BaseModel):
    name: str = ""
    website: str = ""
    ats: str = ""
    slug: str = ""


@app.get("/api/outreach/summary")
def get_outreach_summary(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Карточка «🏢 Компании и рассылка» на Главной — весь путь одним
    запросом: откуда пришли компании, скольким можно написать, текущая
    рассылка и состояние отправки. Следующий шаг выбирает интерфейс."""
    from datetime import timedelta

    campaigns = get_campaigns(ctx)
    cards = get_contacts(ctx)
    week_ago = (datetime.now().astimezone() - timedelta(days=7)).isoformat()
    added_week = {
        kind: 0 for kind in ("sites", "telegram", "file", "vacancy", "dossier")
    }
    added_week_total = 0
    for card in cards:
        if card.get("created_at", "") >= week_ago:
            added_week_total += 1
            for kind in card["source_kinds"]:
                added_week[kind] = added_week.get(kind, 0) + 1
    # Текущая рассылка — самая свежая, где ещё есть что писать или отправлять.
    current = next(
        (
            c
            for c in campaigns["campaigns"]
            if c["progress"] or c["stats"]["pending"] or c["stats"]["draft"]
        ),
        None,
    )
    totals = {
        k: sum(c["stats"].get(k, 0) for c in campaigns["campaigns"])
        for k in ("sent", "replied", "bounced")
    }
    return {
        "base_total": len(cards),
        "available": campaigns["available"],
        "added_week": added_week,
        "added_week_total": added_week_total,
        "sites_enabled": bool((ctx.config.get("direct") or {}).get("schedule_enabled")),
        "auto_send": bool((ctx.config.get("direct") or {}).get("auto_send")),
        "email_connected": campaigns["email_connected"],
        "current": (
            {
                "id": current["id"],
                "name": current["name"],
                "pending": current["stats"]["pending"],
                "draft": current["stats"]["draft"],
                "progress": current["progress"],
                # Для авторежима: сегодняшняя порция уже была? первую уже
                # смотрели?
                "batch_day": (
                    CampaignStore(ctx.output_folder).get(current["id"]) or {}
                ).get("batch_day", ""),
                "reviewed": any(
                    current["stats"].get(k) for k in ("sent", "replied", "bounced")
                ),
                "sending": current["sending"],
                "drafts": [
                    {
                        "code": i["code"],
                        "company": i.get("company") or i["email"],
                        "email": i["email"],
                        "subject": i.get("subject", ""),
                        "text": i.get("text", ""),
                    }
                    for i in current["items"]
                    if i["status"] == "draft"
                ],
            }
            if current
            else None
        ),
        "mail_status": campaigns["mail_status"],
        "plan": campaigns["mail_plan"],
        "days_needed": campaigns["days_needed"],
        **totals,
        "followups": sum(
            1
            for c in campaigns["campaigns"]
            for i in c["items"]
            if i.get("follow_up_text")
        ),
    }


@app.get("/api/direct/summary")
def get_direct_summary(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Карточка «Сайты компаний» на Главной: сколько компаний канал
    положил в Базу и скольким из них можно разослать письмо."""
    from datetime import timedelta

    from src.direct.companies import all_companies

    direct = ctx.config.get("direct") or {}
    week_ago = (datetime.now().astimezone() - timedelta(days=7)).isoformat()
    cards = [c for c in get_contacts(ctx) if "sites" in c["source_kinds"]]
    return {
        "enabled": bool(direct.get("schedule_enabled")),
        "companies": len(all_companies(ctx.config)),
        "wwr": direct.get("wwr", True) is not False,
        "hn": direct.get("hn", True) is not False,
        "talanto": bool((ctx.config.get("talanto") or {}).get("schedule_enabled")),
        "hirify": bool((ctx.config.get("hirify") or {}).get("schedule_enabled")),
        "in_base": len(cards),
        "added_week": sum(1 for c in cards if c.get("created_at", "") >= week_ago),
        "ready": sum(
            1
            for c in cards
            if c["status"] != "skip"
            and any(
                x["kind"] == "email" and x["status"] == "new" for x in c["contacts"]
            )
        ),
    }


class DirectSettings(BaseModel):
    wwr: Optional[bool] = None
    hn: Optional[bool] = None
    talanto: Optional[bool] = None
    hirify: Optional[bool] = None


@app.post("/api/direct/settings")
def post_direct_settings(
    body: DirectSettings, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Источники «Сайтов компаний»: We Work Remotely, HN «Who is hiring»
    и Talanto (вакансии и контакты HR в Базу, по своему расписанию)."""
    for field in ("wwr", "hn"):
        value = getattr(body, field)
        if value is not None:
            set_source_field(ctx.config_file, "direct", field, value)
    if body.talanto is not None:
        set_source_field(ctx.config_file, "talanto", "schedule_enabled", body.talanto)
    if body.hirify is not None:
        set_source_field(ctx.config_file, "hirify", "schedule_enabled", body.hirify)
    ctx.reload_config()
    return get_direct_summary(ctx)


@app.get("/api/direct/companies")
def get_direct_companies(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    return load_companies(ctx.config["dataFolder"])


@app.post("/api/direct/companies")
def post_direct_company(body: CompanyAdd, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Добавляет компанию: ATS определяется по сайту (или задаётся
    явно), сразу считаем её открытые вакансии — видно, что доска
    найдена и работает."""
    ats, slug = body.ats, body.slug
    if not (ats and slug):
        if not body.website:
            raise HTTPException(400, "Укажите сайт компании или ATS+slug")
        found = discover_ats(body.website)
        if found is None:
            raise HTTPException(
                404,
                "Не нашли систему найма (Greenhouse/Lever/Ashby/Workable) на "
                "сайте — укажите ATS и slug вручную или откликайтесь на "
                "сайте.",
            )
        ats, slug = found
    company = {
        "name": body.name or slug,
        "website": body.website,
        "ats": ats,
        "slug": slug,
    }
    try:
        count = len(fetch_jobs(company))
    except Exception as e:
        raise HTTPException(502, f"Доска {ats}/{slug} не отвечает: {e}")
    data_folder = ctx.config["dataFolder"]
    companies = [c for c in load_companies(data_folder) if c["slug"] != slug] + [
        company
    ]
    save_companies(data_folder, companies)
    return {**company, "jobs": count}


@app.delete("/api/direct/companies/{slug}")
def delete_direct_company(slug: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    data_folder = ctx.config["dataFolder"]
    save_companies(
        data_folder,
        [c for c in load_companies(data_folder) if c["slug"] != slug],
    )
    return {"ok": True}


class PrepRequest(BaseModel):
    source: str
    external_id: str


@app.post("/api/applications/prep")
def post_interview_prep(body: PrepRequest, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Справка к интервью: готовая из журнала или новая (~20 с на LLM)."""
    entry = ctx.applied_log.find_by_source_and_external_id(
        body.source, body.external_id
    )
    if entry is None:
        raise HTTPException(404, "Заявка не найдена")
    prep = _prepare_interview(ctx.config, ctx.llm_api_key, entry)
    if not prep:
        raise HTTPException(502, "Не удалось подготовить справку — ИИ не ответил")
    return {"prep": prep}


_FORMS_RUN: dict[str, Any] = {"thread": None, "last": {}}


class FormSettings(BaseModel):
    form_mode: Optional[Literal["me", "sure", "agent"]] = None
    form_conf: Optional[Literal[80, 90, 95]] = None
    form_unknown: Optional[bool] = None
    form_notify: Optional[bool] = None


class FormLink(BaseModel):
    link: str = Field(pattern=r"^https://")
    state: Literal["gone", "fail", ""] = ""


@app.get("/api/forms")
def get_forms(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Доска «Анкеты»: очередь из Базы и состояние каждой анкеты."""
    from src.direct import forms_agent

    output = ctx.config["outputFileDirectory"]
    store = forms_agent.FormStore(output)
    states = store.all()
    queued = forms_agent.queue(ContactBook(output).all(), store)
    items = [{"link": k, **v} for k, v in states.items()]
    items += [
        {**q, "state": "queued", "note": "В очереди"}
        for q in queued
        if q["link"] not in states
    ]
    thread = _FORMS_RUN["thread"]
    return {
        "settings": forms_agent.settings(ctx.config),
        "items": items,
        "running": bool(thread and thread.is_alive()),
        "last": _FORMS_RUN["last"],
    }


@app.post("/api/forms/settings")
def post_forms_settings(body: FormSettings, ctx: AppContext = Depends(get_ctx)) -> dict:
    for key, value in body.model_dump(exclude_none=True).items():
        set_source_field(ctx.config_file, "direct", key, value)
    ctx.reload_config()
    return get_forms(ctx)


@app.post("/api/forms/run")
def post_forms_run(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Запускает агента анкет в фоне; второй запуск, пока идёт первый, — нет."""
    from main import run_direct_forms

    thread = _FORMS_RUN["thread"]
    if thread and thread.is_alive():
        raise HTTPException(409, "Агент уже заполняет анкеты")

    def work() -> None:
        try:
            _FORMS_RUN["last"] = run_direct_forms(ctx.config)
        except Exception as e:  # noqa: BLE001 — показываем на доске
            _FORMS_RUN["last"] = {"error": str(e)[:200]}

    _FORMS_RUN["thread"] = threading.Thread(target=work, daemon=True)
    _FORMS_RUN["thread"].start()
    return get_forms(ctx)


@app.post("/api/forms/open")
def post_forms_open(body: FormLink, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Окно с предзаполненной анкетой — дозаполнить и отправить самому."""
    from main import open_direct_form

    return {"filled": open_direct_form(ctx.config, body.link)}


@app.post("/api/forms/mark")
def post_forms_mark(body: FormLink, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Человек отвечает «ушла / не ушла» на анкету, отправленную им самим."""
    from src.direct import forms_agent

    note = {"gone": "Вы проверили и отправили", "fail": "Не ушла"}.get(body.state, "")
    forms_agent.FormStore(ctx.config["outputFileDirectory"]).set(
        body.link, state=body.state or "need", by="you", note=note
    )
    return get_forms(ctx)


@app.post("/api/direct/prefill")
def post_direct_prefill(body: PrepRequest, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Открывает окно с формой отклика и заполняет, что можно."""
    try:
        filled = _prefill_direct_application(ctx.config, body.source, body.external_id)
    except ValueError as e:
        raise HTTPException(404, str(e))
    return {"filled": filled}


def _entry_or_404(ctx: AppContext, source: str, external_id: str) -> dict:
    entry = ctx.applied_log.find_by_source_and_external_id(source, external_id)
    if entry is None:
        raise HTTPException(404, "Заявка не найдена")
    return entry


@app.get("/api/applications/ics")
def get_interview_ics(
    source: str,
    external_id: str,
    start: str,
    duration: int = 60,
    ctx: AppContext = Depends(get_ctx),
) -> Response:
    """.ics для интервью — время вводится в дашборде (datetime-local,
    локальное время машины)."""
    entry = _entry_or_404(ctx, source, external_id)
    try:
        moment = datetime.fromisoformat(start)
    except ValueError:
        raise HTTPException(400, "Неверная дата")
    if moment.tzinfo is None:
        moment = moment.astimezone()
    title = f"Интервью — {entry['company']} — {entry['title']}"
    return Response(
        build_ics(moment, title, entry["link"], entry["link"], duration),
        media_type="text/calendar",
        headers={"Content-Disposition": 'attachment; filename="interview.ics"'},
    )


@app.post("/api/interview/questions")
def post_interview_questions(
    body: PrepRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Вопросы тренажёра — один раз генерируются и сохраняются."""
    entry = _entry_or_404(ctx, body.source, body.external_id)
    questions = entry.get("interview_questions")
    if not questions:
        try:
            questions = generate_questions(
                entry["title"],
                entry["company"],
                entry.get("gaps") or [],
                ctx.llm_api_key,
            )
        except Exception as e:
            raise HTTPException(502, f"ИИ не ответил: {e}")
        ctx.applied_log.update_fields(
            body.source, body.external_id, interview_questions=questions
        )
    return {"questions": questions}


class AnswerCheck(BaseModel):
    source: str
    external_id: str
    question: str
    answer: str


@app.post("/api/interview/feedback")
def post_interview_feedback(
    body: AnswerCheck, ctx: AppContext = Depends(get_ctx)
) -> dict:
    entry = _entry_or_404(ctx, body.source, body.external_id)
    if not body.answer.strip():
        raise HTTPException(400, "Пустой ответ")
    data_folder = ctx.config["dataFolder"]
    # Было захардкожено на resume.pdf независимо от площадки — тренажёр
    # оценивал ответы на международную вакансию (LinkedIn и т.п.) по
    # русскому резюме, а если resume.pdf вообще не было загружено (только
    # resume_linkedin.pdf), падало с "ИИ не ответил" — вводящей в
    # заблуждение ошибкой не про ИИ, а про отсутствующий файл. Тот же
    # выбор файла по площадке, что уже в _resume_readiness().
    resume = data_folder / _RESUME_FILENAME_BY_SOURCE.get(body.source, RESUME_PDF)
    if not resume.exists():
        resume = data_folder / RESUME_PDF
    if not resume.exists():
        raise HTTPException(404, "Резюме не найдено — загрузите в «Мои резюме»")
    try:
        feedback = evaluate_answer(
            resume, entry["title"], body.question, body.answer, ctx.llm_api_key
        )
    except Exception as e:
        raise HTTPException(502, f"ИИ не ответил: {e}")
    return {"feedback": feedback}


class OfferAdd(BaseModel):
    company: str
    amount: int
    currency: str = "RUB"
    remote: bool = True
    notes: str = ""


@app.get("/api/offers")
def get_offers(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    market = salary_stats(ctx.applied_log.find_by_company(""))
    return compare_with_market(load_offers(ctx.output_folder), market)


@app.post("/api/offers")
def post_offer(body: OfferAdd, ctx: AppContext = Depends(get_ctx)) -> dict:
    return add_offer(ctx.output_folder, body.dict())


@app.delete("/api/offers/{offer_id}")
def delete_offer(offer_id: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    save_offers(
        ctx.output_folder,
        [o for o in load_offers(ctx.output_folder) if o["id"] != offer_id],
    )
    return {"ok": True}


@lru_cache(maxsize=8)
def _market_resume_text(path: str, mtime_ns: int) -> str:
    """Кэшируем чтение PDF до следующего изменения файла резюме."""
    return extract_pdf_text(path)


@app.get("/api/analytics/market")
def get_market(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Срез рынка по собранным вакансиям: зарплаты (все записи) и спрос
    на навыки (записи, где навыки уже извлечены) против резюме."""
    entries = ctx.applied_log.find_by_company("")
    resume_path = ctx.config["dataFolder"] / RESUME_PDF
    try:
        resume_text = _market_resume_text(
            str(resume_path), resume_path.stat().st_mtime_ns
        )
    except (OSError, ValueError, PDFException) as e:
        logger.warning(f"Не удалось прочитать резюме для аналитики: {e}")
        resume_text = None
    regions: dict[str, int] = {}
    for entry in entries:
        if entry.get("remote_region"):
            label = REGION_LABELS[entry["remote_region"]]
            regions[label] = regions.get(label, 0) + 1
    by_source: dict[str, int] = {}
    for entry in entries:
        by_source[entry["source"]] = by_source.get(entry["source"], 0) + 1
    return {
        "salaries": salary_stats(entries),
        "skills": skill_demand(entries, resume_text)[:20],
        "regions": regions,
        "by_source": by_source,
    }


@app.get("/api/analytics/funnel")
def get_funnel(ctx: AppContext = Depends(get_ctx)) -> dict:
    return ctx.applied_log.funnel()


@app.get("/api/usage")
def get_usage(ctx: AppContext = Depends(get_ctx)) -> dict:
    return {
        **summarize_usage(ctx.output_folder),
        "llm_exhausted_today": llm_exhausted_today(ctx.output_folder),
    }


@app.get("/api/settings/llm/status")
def get_llm_provider_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    return provider_status_snapshot(ctx.output_folder)


@app.get("/api/analytics/gaps")
def get_gaps(ctx: AppContext = Depends(get_ctx)) -> list[list]:
    return [list(item) for item in ctx.applied_log.most_common_gaps()]


@app.get("/api/analytics/blacklist-candidates")
def get_blacklist_candidates(
    ctx: AppContext = Depends(get_ctx),
) -> list[str]:
    return ctx.applied_log.suggest_blacklist_candidates()


class BlockEmployerRequest(BaseModel):
    company: str


class BlacklistRequest(BaseModel):
    companies: list[str]


@app.post("/api/blacklist")
def post_blacklist(body: BlacklistRequest, ctx: AppContext = Depends(get_ctx)) -> dict:
    if body.companies:
        _append_to_blacklist(ctx.config_file, body.companies)
        ctx.reload_config()
    return {"added": body.companies}


class SourceSettingsUpdate(BaseModel):
    source: str
    auto_apply: Optional[bool] = None
    # HH-специфичные флаги (чат-автоответ/бамп резюме на HH) — для
    # остальных площадок set_source_field их просто запишет в
    # неиспользуемый блок конфига, безвредно, тот же паттерн, что уже
    # у resume_id для нерелевантных источников.
    auto_reply: Optional[bool] = None
    auto_bump_resume: Optional[bool] = None
    # Общий "только удалённые вакансии" флаг — Avito/GetMatch/Habr
    # Career сейчас читают его (см. соответствующие source.py), для
    # остальных площадок игнорируется тем же паттерном, что auto_reply
    # у HH.
    remote_only: Optional[bool] = None
    chat_cover_letter_followup: Optional[bool] = None
    reminder_follow_up_days: Optional[int] = None
    auto_reminder: Optional[bool] = None
    schedule_enabled: Optional[bool] = None
    interval_hours: Optional[float] = None
    resume_id: Optional[str] = None
    job_max_applications: Optional[int] = None
    daily_application_limit: Optional[int] = None
    # True — снять override для этой площадки, значение выше (если
    # пришло) игнорируется, площадка возвращается к общему дефолту
    # из limits.* (см. override-чекбоксы "своё значение" в таблице
    # настроек дашборда).
    clear_job_max_applications: bool = False
    clear_daily_application_limit: bool = False
    # Свои positions/locations для этой площадки — пусто/не задано
    # означает "используй общие из панели Поиск" (см. effective_list).
    positions: Optional[list[str]] = None
    locations: Optional[list[str]] = None
    # GetMatch-специфичный список ("Уровень вакансии" — junior/middle/
    # senior/lead, см. src/job_sources/getmatch/client.py). Для
    # остальных площадок игнорируется тем же паттерном, что positions.
    experience_level: Optional[list[str]] = None
    # Habr Career-специфичные фильтры сайдбара /vacancies ("Квалификация"
    # — одиночный выбор, не список, в отличие от GetMatch; "Тип
    # занятости"), см. src/job_sources/habr_career/client.py. Для
    # остальных площадок игнорируется тем же паттерном, что auto_reply.
    qualification: Optional[str] = None
    employment_type: Optional[str] = None


@app.post("/api/sources/{source}/resume")
def post_source_resume(source: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Снять паузу» в шторке площадки — то же, что /resume в боте:
    человек прошёл капчу или проверку на сайте сам. Включает площадку,
    снимает кулдаун block_detection и ставит её в очередь на ближайший
    тик планировщика."""
    if source not in dict(SCHEDULER_SOURCES):
        raise HTTPException(404, f"Unknown source: {source}")
    set_source_field(ctx.config_file, source, "schedule_enabled", True)
    clear_blocked(ctx.output_folder, source)
    now = datetime.now()
    record_run_result(ctx.output_folder, source, "ok", now, now)
    ctx.reload_config()
    return {"ok": True}


@app.post("/api/settings")
def post_settings(
    body: SourceSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    # SCHEDULER_SOURCES ⊃ ALL_SOURCES — включает ещё check_hh_replies/
    # check_sj_replies/check_telegram_replies, у
    # которых нет своей карточки в ALL_SOURCES (это не "поиск+отклик"),
    # но schedule_enabled/interval_hours переключаются тем же способом
    # (см. панель "Проверки ответов" в дашборде).
    if body.source not in dict(SCHEDULER_SOURCES):
        raise HTTPException(400, f"Unknown source: {body.source}")
    for field in (
        "auto_apply",
        "auto_reply",
        "auto_bump_resume",
        "remote_only",
        "qualification",
        "employment_type",
        "chat_cover_letter_followup",
        "reminder_follow_up_days",
        "auto_reminder",
        "schedule_enabled",
    ):
        value = getattr(body, field)
        if value is not None:
            set_source_field(ctx.config_file, body.source, field, value)
    if body.interval_hours is not None:
        # 3 минуты (0.05ч) — минимум, чтобы почти реалтайм не выглядел
        # ботом при агрессивных значениях ниже этого.
        set_source_field(
            ctx.config_file,
            body.source,
            "interval_hours",
            max(0.05, body.interval_hours),
        )

    # daily_application_limit/job_max_applications поддерживают
    # override-чекбокс в дашборде: чекбокс выключен → clear_* — поле
    # реально удаляется из блока площадки, а не просто перестаёт
    # обновляться, иначе старое явное значение продолжало бы
    # действовать в обход общего дефолта (см. unset_source_field).
    for field, clear in (
        ("daily_application_limit", body.clear_daily_application_limit),
        ("job_max_applications", body.clear_job_max_applications),
    ):
        if clear:
            unset_source_field(ctx.config_file, body.source, field)
            continue
        value = getattr(body, field)
        if value is not None:
            if value < 1:
                raise HTTPException(400, f"{field} must be >= 1")
            set_source_field(ctx.config_file, body.source, field, value)
    if body.resume_id is not None:
        # resume_id — ссылка на резюме, уже загруженное вручную на
        # самой площадке (hh.ru/superjob.ru) — бот его не
        # создаёт и не перезаписывает, только передаёт при отклике.
        # quote=True: id может содержать произвольные символы.
        set_source_field(
            ctx.config_file,
            body.source,
            "resume_id",
            body.resume_id,
            quote=True,
        )
    if body.positions is not None:
        set_source_list_field(ctx.config_file, body.source, "positions", body.positions)
    if body.locations is not None:
        set_source_list_field(ctx.config_file, body.source, "locations", body.locations)
    if body.experience_level is not None:
        set_source_list_field(
            ctx.config_file,
            body.source,
            "experience_level",
            body.experience_level,
        )
    ctx.reload_config()
    return {"source": body.source, "updated": True}


class LimitsSettingsUpdate(BaseModel):
    daily_application_limit: Optional[int] = None
    linkedin_daily_application_limit: Optional[int] = None
    total_daily_application_limit: Optional[int] = None
    job_max_applications: Optional[int] = None
    llm_daily_cost_alert_usd: Optional[float] = None
    llm_daily_token_limit: Optional[int] = None
    job_min_score: Optional[float] = None
    job_suitability_score: Optional[float] = None
    application_retention_days: Optional[int] = None
    cover_letter_style: Optional[str] = None
    continuous_cycle_enabled: Optional[bool] = None
    continuous_cycle_gap_minutes: Optional[int] = None


def _limits_snapshot(ctx: AppContext) -> dict:
    limits = ctx.config.get("limits") or {}
    return {
        "daily_application_limit": limits.get(
            "daily_application_limit", DAILY_APPLICATION_LIMIT
        ),
        "linkedin_daily_application_limit": limits.get(
            "linkedin_daily_application_limit",
            LINKEDIN_DAILY_APPLICATION_LIMIT,
        ),
        # None — общий лимит выключен (обратная совместимость, см.
        # main._total_daily_limit()): площадки по-прежнему считают
        # свой дневной лимит независимо, без единого бюджета на всех.
        "total_daily_application_limit": limits.get("total_daily_application_limit"),
        "job_max_applications": limits.get(
            "job_max_applications", JOB_MAX_APPLICATIONS
        ),
        "llm_daily_cost_alert_usd": limits.get("llm_daily_cost_alert_usd"),
        # $-порог выше почти бесполезен на бесплатных провайдерах
        # (estimate_cost_usd умеет считать $ только для OpenAI) — этот
        # лимит на токенах реально останавливает бота, а не только
        # уведомляет, и работает для любого провайдера.
        "llm_daily_token_limit": limits.get("llm_daily_token_limit"),
        # Порог фита вакансии (score_job_fit, 0-10): ниже job_min_score
        # — skipped_low_fit, письмо не генерируется; между
        # job_min_score и job_suitability_score — weak, но отклик всё
        # равно уходит (см. main.classify_fit).
        "job_min_score": limits.get("job_min_score", JOB_MIN_SCORE),
        "job_suitability_score": limits.get(
            "job_suitability_score", JOB_SUITABILITY_SCORE
        ),
        # 0 — хранить историю откликов бессрочно (по умолчанию).
        "application_retention_days": limits.get(
            "application_retention_days", APPLICATION_RETENTION_DAYS
        ),
        # Стиль сопроводительного письма — только для откликов на
        # площадках (HH и т.п.), не затрагивает email/Telegram.
        "cover_letter_style": limits.get("cover_letter_style", "memorable"),
        "cover_letter_style_labels": STYLE_LABELS,
        # Постоянный цикл вместо расписания — см. src/scheduler.py,
        # CONTINUOUS_CYCLE_SOURCES: пока включён, у площадок игнорируется
        # их собственный interval_hours, все идут по общему кругу.
        "continuous_cycle_enabled": bool(limits.get("continuous_cycle_enabled")),
        "continuous_cycle_gap_minutes": limits.get("continuous_cycle_gap_minutes", 3),
    }


@app.get("/api/settings/limits")
def get_limits_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _limits_snapshot(ctx)


@app.post("/api/settings/limits")
def post_limits_settings(
    body: LimitsSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """limits — такой же плоский top-level блок в
    work_preferences.yaml, как headhunter:/superjob:, поэтому пишется
    той же текстовой правкой (set_source_field), не yaml.safe_dump
    всего файла — чтобы не терять комментарии пользователя."""
    for field in (
        "daily_application_limit",
        "linkedin_daily_application_limit",
        "total_daily_application_limit",
        "job_max_applications",
    ):
        value = getattr(body, field)
        if value is not None:
            if value < 1:
                raise HTTPException(400, f"{field} must be >= 1")
            set_source_field(ctx.config_file, "limits", field, value)

    if body.llm_daily_cost_alert_usd is not None:
        if body.llm_daily_cost_alert_usd <= 0:
            raise HTTPException(400, "llm_daily_cost_alert_usd must be > 0")
        set_source_field(
            ctx.config_file,
            "limits",
            "llm_daily_cost_alert_usd",
            body.llm_daily_cost_alert_usd,
        )

    if body.llm_daily_token_limit is not None:
        if body.llm_daily_token_limit <= 0:
            raise HTTPException(400, "llm_daily_token_limit must be > 0")
        set_source_field(
            ctx.config_file,
            "limits",
            "llm_daily_token_limit",
            body.llm_daily_token_limit,
        )

    if body.cover_letter_style is not None:
        if body.cover_letter_style not in ("memorable", "neutral", "classic"):
            raise HTTPException(400, "Неизвестный стиль письма")
        set_source_field(
            ctx.config_file,
            "limits",
            "cover_letter_style",
            body.cover_letter_style,
            quote=True,
        )

    if body.continuous_cycle_enabled is not None:
        set_source_field(
            ctx.config_file,
            "limits",
            "continuous_cycle_enabled",
            body.continuous_cycle_enabled,
        )
    if body.continuous_cycle_gap_minutes is not None:
        set_source_field(
            ctx.config_file,
            "limits",
            "continuous_cycle_gap_minutes",
            max(1, body.continuous_cycle_gap_minutes),
        )

    if body.application_retention_days is not None:
        if body.application_retention_days < 0:
            raise HTTPException(400, "application_retention_days must be >= 0")
        set_source_field(
            ctx.config_file,
            "limits",
            "application_retention_days",
            body.application_retention_days,
        )

    if body.job_min_score is not None or body.job_suitability_score is not None:
        for field in ("job_min_score", "job_suitability_score"):
            value = getattr(body, field)
            if value is not None and not (0 <= value <= 10):
                raise HTTPException(400, f"{field} must be between 0 and 10")
        # Валидация ДО записи на диск — иначе при невалидном сочетании
        # (min > suitability) одно из полей уже сохранится раньше, чем
        # долетит ошибка. current — то, что уже эффективно действует
        # (ctx.config ещё не тронут set_source_field ниже), подставляем
        # его как дефолт для поля, не переданного в этом запросе.
        current = _limits_snapshot(ctx)
        min_score = (
            body.job_min_score
            if body.job_min_score is not None
            else current["job_min_score"]
        )
        suitability = (
            body.job_suitability_score
            if body.job_suitability_score is not None
            else current["job_suitability_score"]
        )
        if min_score > suitability:
            raise HTTPException(
                400, "job_min_score must not exceed job_suitability_score"
            )
        for field in ("job_min_score", "job_suitability_score"):
            value = getattr(body, field)
            if value is not None:
                set_source_field(ctx.config_file, "limits", field, value)

    ctx.reload_config()
    return _limits_snapshot(ctx)


def _distribute_total_limit(total: int, sources: list[str]) -> dict[str, int]:
    """Раскидывает total между sources случайными долями (LinkedIn и
    Himalayas — вдвое меньший вес по умолчанию, см. risk-banner в
    дашборде: банят автоматизацию агрессивнее остальных площадок,
    подтверждено вживую анти-бот интерстишлом на himalayas.app). Сумма
    долей после округления вниз почти всегда меньше total — остаток
    раздаётся по одной штуке в случайном порядке, чтобы сумма сошлась
    ровно."""
    weights = {
        s: (0.5 if s in ("linkedin", "himalayas") else 1.0) * random.uniform(0.6, 1.4)
        for s in sources
    }
    weight_sum = sum(weights.values())
    shares = {s: int(total * w / weight_sum) for s, w in weights.items()}
    remainder = total - sum(shares.values())
    order = list(sources)
    random.shuffle(order)
    i = 0
    while remainder > 0:
        shares[order[i % len(order)]] += 1
        remainder -= 1
        i += 1
    return shares


@app.post("/api/settings/limits/distribute")
def post_distribute_limits(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Кнопка "Распределить" — то же самое, что раньше приходилось
    делать руками (вписать число в каждую строку таблицы площадок),
    одним кликом: берёт уже заданный общий дневной лимит и раскидывает
    его по площадкам в расписании (schedule_enabled), с уклоном против
    LinkedIn."""
    total = _limits_snapshot(ctx)["total_daily_application_limit"]
    if not total:
        raise HTTPException(400, "Сначала задайте общий дневной лимит (поле выше).")
    sources = [
        name
        for name, _ in ALL_SOURCES
        if (ctx.config.get(name) or {}).get("schedule_enabled")
    ]
    if not sources:
        sources = [name for name, _ in ALL_SOURCES]
    shares = _distribute_total_limit(total, sources)
    for source, value in shares.items():
        set_source_field(ctx.config_file, source, "daily_application_limit", value)
    ctx.reload_config()
    return {"shares": shares}


_SEARCH_LIST_FIELDS = (
    "positions",
    "locations",
    "company_blacklist",
    "title_blacklist",
    "location_blacklist",
    "levels",
    "employment_types",
)
# "Формат работы" hh.ru (см. HeadHunterSource/HeadHunterBrowserSource) —
# top-level булевы флаги, а не список, поэтому отдельный кортеж со своей
# ветвью сохранения ниже (set_top_level_bool_field, не set_list_field).
_SEARCH_BOOL_FIELDS = (
    "remote",
    "hybrid",
    "onsite",
    "only_with_salary",
    # «Один отклик в одну компанию»: остальные вакансии компании, куда
    # уже откликнулись, пропускаются (main.py, apply_once_at_company).
    "apply_once_at_company",
)


class SearchSettingsUpdate(BaseModel):
    positions: Optional[list[str]] = None
    locations: Optional[list[str]] = None
    company_blacklist: Optional[list[str]] = None
    title_blacklist: Optional[list[str]] = None
    location_blacklist: Optional[list[str]] = None
    remote: Optional[bool] = None
    hybrid: Optional[bool] = None
    onsite: Optional[bool] = None
    only_with_salary: Optional[bool] = None
    apply_once_at_company: Optional[bool] = None
    levels: Optional[list[str]] = None
    employment_types: Optional[list[str]] = None
    posted_within_days: Optional[int] = None


def _search_snapshot(ctx: AppContext) -> dict:
    snapshot = {field: ctx.config.get(field) or [] for field in _SEARCH_LIST_FIELDS}
    snapshot.update(
        {field: bool(ctx.config.get(field)) for field in _SEARCH_BOOL_FIELDS}
    )
    snapshot["posted_within_days"] = posted_within_days(ctx.config)
    return snapshot


@app.get("/api/settings/search")
def get_search_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _search_snapshot(ctx)


@app.post("/api/settings/search")
def post_search_settings(
    body: SearchSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """positions/locations/*_blacklist — top-level списки в
    work_preferences.yaml, раньше правились только руками; пишутся
    той же текстовой техникой (set_list_field), что и остальные
    настройки дашборда, — не yaml.safe_dump всего файла, чтобы не
    терять комментарии пользователя."""
    if body.levels is not None:
        body.levels = [lvl for lvl in LEVELS if lvl in body.levels]
    if body.employment_types is not None:
        body.employment_types = [e for e in EMPLOYMENT if e in body.employment_types]
    for field in _SEARCH_LIST_FIELDS:
        value = getattr(body, field)
        if value is not None:
            set_list_field(ctx.config_file, field, value)
    if body.posted_within_days is not None:
        days = body.posted_within_days
        set_top_level_bool_field(
            ctx.config_file,
            "posted_within_days",
            days if days in PERIOD_DAYS else 0,
        )
    for field in _SEARCH_BOOL_FIELDS:
        value = getattr(body, field)
        if value is not None:
            set_top_level_bool_field(ctx.config_file, field, value)
    ctx.reload_config()
    if any(
        getattr(body, field) is not None
        for field in ("positions", "remote", "hybrid", "onsite")
    ):
        from src.job_sources.telegram.watcher import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.update_role_filter(
                target_roles=effective_list(ctx.config, "telegram", "positions"),
                allowed_formats=work_formats(ctx.config),
            )
    return _search_snapshot(ctx)


class TelegramSettingsUpdate(BaseModel):
    # Каналы живут отдельно от общих positions/locations (см.
    # _search_snapshot выше) — это не площадка поиска, а свой раздел в
    # UI, см. обсуждение "площадки это одно, а телеграм канал уже
    # другое". channels принимает как @username/username, так и полные
    # ссылки https://t.me/username — нормализуется в
    # telegram.client.normalize_channel при поиске.
    channels: Optional[list[str]] = None
    max_post_age_days: Optional[int] = None
    auto_message: Optional[bool] = None
    daily_message_limit: Optional[int] = None
    active_hours_start: Optional[int] = None
    active_hours_end: Optional[int] = None
    intro_message_template: Optional[str] = None
    smart_greeting: Optional[bool] = None
    llm_vacancy_filter: Optional[bool] = None
    message_delay_min_seconds: Optional[int] = None
    message_delay_max_seconds: Optional[int] = None


def _normalize_telegram_channels(channels: list[str]) -> list[str]:
    """Принимает username, @username и t.me-ссылки из интерфейса.

    Пустые строки и повторы не должны попадать в конфиг: иначе один и тот
    же канал обрабатывается несколько раз, а сохранённые варианты ссылок
    выглядят как разные значения в UI.
    """
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in channels:
        channel = normalize_channel(raw)
        if not channel:
            continue
        if not re.fullmatch(r"[A-Za-z0-9_]{5,32}", channel):
            raise HTTPException(
                422,
                "Канал должен быть публичным username Telegram " "(5–32 символа).",
            )
        key = channel.casefold()
        if key not in seen:
            normalized.append(channel)
            seen.add(key)
    return normalized


def _telegram_settings_snapshot(ctx: AppContext) -> dict:
    tg = ctx.config.get("telegram") or {}
    return {
        "channels": tg.get("channels") or [],
        "max_post_age_days": tg.get("max_post_age_days", 7),
        "auto_message": tg.get("auto_message", False),
        "daily_message_limit": tg.get("daily_message_limit", 15),
        "active_hours_start": tg.get("active_hours_start"),
        "active_hours_end": tg.get("active_hours_end"),
        "intro_message_template": tg.get(
            "intro_message_template", TELEGRAM_INTRO_TEMPLATE_DEFAULT
        ),
        # По умолчанию включено — кнопка "👋" раньше была единственным
        # из трёх способов написать HR (она сама, "✍️ письмо",
        # автоотправка), который не использовал LLM вообще.
        "smart_greeting": tg.get("smart_greeting", True),
        # Один запрос после быстрого keyword/stop-word фильтра независимо
        # проверяет вакансию и соответствие целевой должности.
        "llm_vacancy_filter": bool(tg.get("llm_vacancy_filter", True)),
        "message_delay_min_seconds": tg.get(
            "message_delay_min_seconds", MIN_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "message_delay_max_seconds": tg.get(
            "message_delay_max_seconds", MAX_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "pending_sends": pending_telegram_sends_count(ctx.output_folder),
    }


@app.get("/api/settings/telegram")
def get_telegram_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _telegram_settings_snapshot(ctx)


@app.post("/api/settings/telegram")
def post_telegram_settings(
    body: TelegramSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    try:
        with stage_config_updates(ctx.config_file) as staged:
            if body.channels is not None:
                set_source_list_field(
                    staged,
                    "telegram",
                    "channels",
                    _normalize_telegram_channels(body.channels),
                )
            for field in (
                "max_post_age_days",
                "auto_message",
                "smart_greeting",
                "llm_vacancy_filter",
                "daily_message_limit",
                "active_hours_start",
                "active_hours_end",
                "message_delay_min_seconds",
                "message_delay_max_seconds",
            ):
                value = getattr(body, field)
                if value is not None:
                    set_source_field(staged, "telegram", field, value)
            if body.intro_message_template is not None:
                set_source_field(
                    staged,
                    "telegram",
                    "intro_message_template",
                    body.intro_message_template,
                    quote=True,
                )
    except ConfigWriteError as exc:
        raise HTTPException(422, str(exc)) from exc
    ctx.reload_config()
    return _telegram_settings_snapshot(ctx)


class TelegramWatchUpdate(BaseModel):
    greeting: Optional[str] = None
    enabled: Optional[bool] = None
    keywords: Optional[list[str]] = None
    stop_words: Optional[list[str]] = None
    forward_to: Optional[str] = None
    auto_message: Optional[bool] = None
    smart_greeting: Optional[bool] = None
    llm_vacancy_filter: Optional[bool] = None
    role_bonus: Optional[str] = None
    daily_message_limit: Optional[int] = None
    active_hours_start: Optional[int] = None
    active_hours_end: Optional[int] = None
    message_delay_min_seconds: Optional[int] = None
    message_delay_max_seconds: Optional[int] = None
    channel_backfill_days: Optional[int] = None
    # «Показывать текст перед отправкой» — автоотправка готовит черновик
    # вместо отправки; «Ночные вакансии — утром» — в бот в начале дня.
    preview_before_send: Optional[bool] = None
    night_to_morning: Optional[bool] = None


def _telegram_watch_snapshot(ctx: AppContext) -> dict:
    from src.job_sources.telegram.watcher import (
        CANDIDATE_SELF_POST_MARKERS,
        active_watcher,
        default_keywords,
    )

    telegram = ctx.config.get("telegram") or {}
    watcher = active_watcher()
    return {
        "enabled": bool(telegram.get("watch_enabled")),
        "keywords": telegram.get("watch_keywords") or [],
        "default_keywords": default_keywords(
            telegram.get("positions") or ctx.config.get("positions") or []
        ),
        "target_roles": effective_list(ctx.config, "telegram", "positions"),
        "role_bonus": telegram.get("role_bonus") or "",
        "stop_words": telegram.get("watch_stop_words") or [],
        "builtin_stop_words": list(CANDIDATE_SELF_POST_MARKERS),
        "forward_to": telegram.get("watch_forward_to") or "me",
        "running": watcher is not None,
        "last_post_at": gateway_state()["last_post_at"],
        "channels": len(telegram.get("channels") or []),
        "matched": watcher.matched_count if watcher else 0,
        # Сколько контактов HR парсер уже положил в «Базу компаний».
        "contacts_collected": sum(
            1
            for card in ContactBook(ctx.output_folder).all().values()
            for c in card.get("contacts") or []
            if (c.get("source") or "").startswith("пост в @")
        ),
        "daemon_running": ctx.scheduler_thread is not None
        and ctx.scheduler_thread.is_alive(),
        "bot_connected": bot_credentials(ctx.config) is not None,
        "greeting": telegram.get("intro_message_template") or "",
        "smart_greeting": bool(telegram.get("smart_greeting", True)),
        "llm_vacancy_filter": bool(telegram.get("llm_vacancy_filter", True)),
        "resumes": _telegram_resume_list(ctx),
        "resume_route_ru": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "telegram", True)
        ),
        "resume_route_en": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "telegram", False)
        ),
        "channel_backfill_days": telegram.get("channel_backfill_days", 14),
        "auto_message": bool(telegram.get("auto_message")),
        "daily_message_limit": telegram.get("daily_message_limit", 15),
        "active_hours_start": telegram.get("active_hours_start"),
        "active_hours_end": telegram.get("active_hours_end"),
        "message_delay_min_seconds": telegram.get(
            "message_delay_min_seconds", MIN_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "message_delay_max_seconds": telegram.get(
            "message_delay_max_seconds", MAX_TELEGRAM_MESSAGE_DELAY_SECONDS
        ),
        "pending_sends": pending_telegram_sends_count(ctx.output_folder),
        "preview_before_send": bool(telegram.get("preview_before_send")),
        "night_to_morning": bool(telegram.get("night_to_morning")),
    }


def _telegram_resume_list(ctx: AppContext) -> list[dict]:
    folder = ctx.config["dataFolder"] / TELEGRAM_FOLDER
    own = sorted(folder.glob("*.pdf")) if folder.exists() else []
    return [{"name": p.name, "size": p.stat().st_size} for p in own]


@app.post("/api/telegram/resumes")
async def post_telegram_resume(
    file: UploadFile = File(...), ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Резюме для кнопки «👋 + 📎» — сохраняется в data_folder/telegram/
    под своим именем (оно же подпись на кнопке)."""
    content = await file.read()
    if not content.startswith(b"%PDF-"):
        raise HTTPException(400, "Файл не похож на PDF.")
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(400, "Файл больше 20 МБ — Telegram такой не примет.")
    stem = (
        re.sub(r"[^\w\-]+", "_", Path(file.filename or "resume").stem).strip("_")
        or "resume"
    )
    folder = ctx.config["dataFolder"] / TELEGRAM_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{stem[:60]}.pdf").write_bytes(content)
    return {"resumes": _telegram_resume_list(ctx)}


@app.delete("/api/telegram/resumes/{name}")
def delete_telegram_resume(name: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    folder = ctx.config["dataFolder"] / TELEGRAM_FOLDER
    target = (folder / name).resolve()
    if target.parent != folder.resolve() or target.suffix != ".pdf":
        raise HTTPException(400, "Неверное имя файла")
    target.unlink(missing_ok=True)
    return {"resumes": _telegram_resume_list(ctx)}


@app.get("/api/settings/telegram-watch")
def get_telegram_watch(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _telegram_watch_snapshot(ctx)


@app.post("/api/settings/telegram-watch")
def post_telegram_watch(
    body: TelegramWatchUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Telegram-парсер. Слова применяются на ходу; включение и выключение —
    сразу, если бот запущен (иначе — при «Запустить»)."""
    prefs = ctx.config_file
    if body.enabled is not None:
        set_source_field(prefs, "telegram", "watch_enabled", body.enabled)
    if body.keywords is not None:
        set_source_list_field(
            prefs,
            "telegram",
            "watch_keywords",
            [k.strip() for k in body.keywords if k.strip()],
        )
    if body.stop_words is not None:
        set_source_list_field(
            prefs,
            "telegram",
            "watch_stop_words",
            [k.strip() for k in body.stop_words if k.strip()],
        )
    if body.forward_to is not None:
        set_source_field(
            prefs,
            "telegram",
            "watch_forward_to",
            body.forward_to.strip().lstrip("@") or "me",
            quote=True,
        )
    if body.greeting is not None and body.greeting.strip():
        set_source_field(
            prefs,
            "telegram",
            "intro_message_template",
            body.greeting.strip(),
            quote=True,
        )
    if body.auto_message is not None:
        set_source_field(prefs, "telegram", "auto_message", body.auto_message)
    if body.smart_greeting is not None:
        set_source_field(prefs, "telegram", "smart_greeting", body.smart_greeting)
    if body.llm_vacancy_filter is not None:
        set_source_field(
            prefs, "telegram", "llm_vacancy_filter", body.llm_vacancy_filter
        )
    if body.role_bonus is not None:
        set_source_field(
            prefs,
            "telegram",
            "role_bonus",
            body.role_bonus.strip()[:500],
            quote=True,
        )
    for flag in ("preview_before_send", "night_to_morning"):
        if getattr(body, flag) is not None:
            set_source_field(prefs, "telegram", flag, getattr(body, flag))
    for field in (
        "daily_message_limit",
        "active_hours_start",
        "active_hours_end",
        "message_delay_min_seconds",
        "message_delay_max_seconds",
        "channel_backfill_days",
    ):
        value = getattr(body, field)
        if value is not None:
            set_source_field(prefs, "telegram", field, value)
    ctx.reload_config()
    if body.llm_vacancy_filter is not None:
        from src.job_sources.telegram.watcher import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.update_llm_vacancy_filter(body.llm_vacancy_filter)
    if body.role_bonus is not None:
        from src.job_sources.telegram.watcher import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.update_role_filter(role_bonus=body.role_bonus.strip()[:500])
    daemon_running = (
        ctx.scheduler_thread is not None and ctx.scheduler_thread.is_alive()
    )
    if body.enabled is not None and daemon_running:
        from src.job_sources.telegram.watcher import (
            active_watcher,
            start_telegram_watcher,
        )

        watcher = active_watcher()
        if body.enabled and watcher is None:
            start_telegram_watcher(ctx.config, ctx.llm_api_key)
        elif not body.enabled and watcher is not None:
            watcher.stop()
    return _telegram_watch_snapshot(ctx)


def _telegram_session_path(ctx: AppContext) -> Path:
    return ctx.output_folder / ".telegram_session"


def _telegram_secrets(ctx: AppContext) -> tuple[str, str] | None:
    tg_secrets = ConfigValidator.load_yaml(ctx.secrets_file).get("telegram") or {}
    api_id, api_hash = tg_secrets.get("api_id"), tg_secrets.get("api_hash")
    return (api_id, api_hash) if api_id and api_hash else None


@app.get("/api/telegram/status")
def get_telegram_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Бейдж подключения в UI: настроен ли api_id/api_hash и
    авторизована ли сессия (человек уже один раз ввёл код входа) — без
    попытки залогиниться самой (см. TelegramStatusClient: connect(), а
    не start(), иначе запрос из вебui завис бы в ожидании
    интерактивного ввода, которому неоткуда прийти)."""
    from src.job_sources.telegram.watcher import active_watcher

    creds = _telegram_secrets(ctx)
    if creds is None:
        return {"configured": False, "connected": False}
    if active_watcher() is not None:
        # Парсер держит сессию открытой — значит, вход выполнен.
        return {"configured": True, "connected": True}
    try:
        with TelegramStatusClient(
            int(creds[0]), creds[1], _telegram_session_path(ctx)
        ) as client:
            connected = client.is_authorized()
    except Exception as e:
        if "locked" in str(e):
            # Сессией прямо сейчас пользуется поиск/отправка — вход есть.
            return {"configured": True, "connected": True}
        logger.warning(f"Failed to check Telegram session status: {e}")
        return {"configured": True, "connected": False}
    return {"configured": True, "connected": connected}


@app.post("/api/telegram/logout")
def post_telegram_logout(ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Отключить» Telegram-аккаунт (Настройки → Подключения): парсер
    останавливается, сеанс закрывается в Telegram. Ключи api_id/api_hash,
    переписка и База остаются — подключить снова можно по номеру и коду.
    Не вышло закрыть сеанс на сервере (нет сети) — файл сессии убирается
    в сторону, а не удаляется: сеанс можно завершить в самом Telegram."""
    from src.job_sources.telegram.watcher import active_watcher

    watcher = active_watcher()
    if watcher is not None:
        watcher.stop()
        watcher.join(timeout=10)
    creds = _telegram_secrets(ctx)
    session = _telegram_session_path(ctx)
    session_file = session.with_name(session.name + ".session")
    logged_out = False
    if creds is not None and session_file.exists():
        try:
            with TelegramStatusClient(int(creds[0]), creds[1], session) as c:
                logged_out = c.is_authorized() and c.log_out()
        except Exception as e:
            logger.warning(f"Telegram: выход из аккаунта не удался: {e}")
    if session_file.exists():
        session_file.replace(
            session_file.with_name(session_file.name + ".disconnected")
        )
    return {"connected": False, "logged_out": logged_out}


class TelegramLoginPhone(BaseModel):
    phone: str


class TelegramLoginCode(BaseModel):
    code: str


class TelegramLoginPassword(BaseModel):
    password: str


class TelegramKeys(BaseModel):
    api_id: str
    api_hash: str


@app.post("/api/telegram/keys")
def post_telegram_keys(body: TelegramKeys, ctx: AppContext = Depends(get_ctx)) -> dict:
    """api_id/api_hash с my.telegram.org — из дашборда, без правки
    secrets.yaml руками. Нужны один раз, дальше — вход по коду."""
    api_id, api_hash = body.api_id.strip(), body.api_hash.strip()
    if not api_id.isdigit() or not re.fullmatch(r"[0-9a-f]{32}", api_hash):
        raise HTTPException(
            400,
            "api_id — это число, api_hash — 32 символа (буквы a–f и цифры). "
            "Скопируйте их с my.telegram.org → API development tools.",
        )
    set_source_field(ctx.secrets_file, "telegram", "api_id", int(api_id))
    set_source_field(ctx.secrets_file, "telegram", "api_hash", api_hash, quote=True)
    return {"ok": True}


@app.post("/api/telegram/login/start")
def post_telegram_login_start(
    body: TelegramLoginPhone, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 1 веб-визарда входа (вместо консольного): подключается,
    просит Telegram выслать код на указанный номер. Держит живой
    TelegramLoginSession в ctx между запросами — code/password должны
    прийти на ТОТ ЖЕ клиент, Telethon хранит phone_code_hash на нём."""
    creds = _telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400,
            "Сначала подключите Telegram-аккаунт: Настройки → Подключения "
            "→ «Telegram-аккаунт».",
        )
    if ctx.telegram_login_session is not None:
        ctx.telegram_login_session.close()
        ctx.telegram_login_session = None
    session = TelegramLoginSession(int(creds[0]), creds[1], _telegram_session_path(ctx))
    try:
        session.send_code(body.phone.strip())
    except Exception as e:
        session.close()
        raise HTTPException(400, f"Не удалось отправить код: {e}")
    ctx.telegram_login_session = session
    return {"sent": True}


@app.post("/api/telegram/login/code")
def post_telegram_login_code(
    body: TelegramLoginCode, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 2: код, присланный Telegram. True — сразу вошли; иначе
    needs_password (включена 2FA) — фронт показывает третье поле."""
    session = ctx.telegram_login_session
    if session is None:
        raise HTTPException(400, "Сначала запросите код (шаг 1).")
    try:
        signed_in = session.submit_code(body.code.strip())
    except Exception as e:
        raise HTTPException(400, f"Неверный код: {e}")
    if signed_in:
        session.close()
        ctx.telegram_login_session = None
        return {"connected": True, "needs_password": False}
    return {"connected": False, "needs_password": True}


@app.post("/api/telegram/login/password")
def post_telegram_login_password(
    body: TelegramLoginPassword, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг 3 (только если включена 2FA)."""
    session = ctx.telegram_login_session
    if session is None:
        raise HTTPException(400, "Сначала пройдите шаги 1 и 2.")
    try:
        session.submit_password(body.password)
    except Exception as e:
        raise HTTPException(400, f"Неверный пароль: {e}")
    session.close()
    ctx.telegram_login_session = None
    return {"connected": True}


class AutostartUpdate(BaseModel):
    enabled: bool


@app.get("/api/settings/autostart")
def get_autostart() -> dict:
    supported = autostart.is_supported()
    return {
        "supported": supported,
        "enabled": autostart.is_enabled() if supported else False,
    }


@app.post("/api/settings/autostart")
def post_autostart(body: AutostartUpdate) -> dict:
    if not autostart.is_supported():
        raise HTTPException(400, f"Автозапуск не поддерживается на {sys.platform}.")
    try:
        autostart.set_enabled(body.enabled)
    except Exception as e:
        raise HTTPException(500, f"Не удалось изменить автозапуск: {e}")
    return {"supported": True, "enabled": autostart.is_enabled()}


class DaemonServiceUpdate(BaseModel):
    enabled: bool


@app.get("/api/settings/daemon_service")
def get_daemon_service() -> dict:
    supported = daemon_service.is_supported()
    return {
        "supported": supported,
        "enabled": daemon_service.is_enabled() if supported else False,
    }


@app.post("/api/settings/daemon_service")
def post_daemon_service(body: DaemonServiceUpdate) -> dict:
    if not daemon_service.is_supported():
        raise HTTPException(400, f"Фоновый демон не поддерживается на {sys.platform}.")
    try:
        daemon_service.set_enabled(body.enabled)
    except Exception as e:
        raise HTTPException(500, f"Не удалось изменить фоновый демон: {e}")
    return {"supported": True, "enabled": daemon_service.is_enabled()}


@app.post("/api/telegram/login/cancel")
def post_telegram_login_cancel(ctx: AppContext = Depends(get_ctx)) -> dict:
    if ctx.telegram_login_session is not None:
        ctx.telegram_login_session.close()
        ctx.telegram_login_session = None
    return {"cancelled": True}


_telegram_dialog_cache: dict[tuple, tuple[float, list[dict]]] = {}


def _telegram_relevant_contacts(ctx: AppContext) -> set[str]:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    return {
        str(contact.get("value", "")).lower().lstrip("@")
        for post in list_watch_posts(ctx.output_folder).values()
        for contact in post.get("contacts") or []
        if contact.get("kind") == "telegram"
        and contact.get("value")
        and not conversations.is_dismissed(str(contact["value"]))
    }


@app.get("/api/telegram/conversations")
def get_telegram_conversations(ctx: AppContext = Depends(get_ctx)) -> list:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    local = [
        {
            "contact": conv["contact"],
            "last_activity_at": conv["last_activity_at"],
            "last_message": (conv["messages"][-1] if conv["messages"] else None),
            "message_count": len(conv["messages"]),
            "unread": conv.get("unread", False),
        }
        for conv in conversations.all()
    ]
    relevant = _telegram_relevant_contacts(ctx) | {
        row["contact"].lower() for row in local
    }
    creds = _telegram_secrets(ctx)
    if not relevant or creds is None:
        return local
    if not _telegram_session_path(ctx).with_suffix(".session").exists():
        return local
    key = (str(ctx.output_folder), tuple(sorted(relevant)))
    cached = _telegram_dialog_cache.get(key)
    if cached is not None and time.monotonic() - cached[0] < 30:
        remote = cached[1]
    else:
        try:
            with TelegramSourceClient(
                int(creds[0]),
                creds[1],
                _telegram_session_path(ctx),
                interactive=False,
            ) as telegram:
                remote = telegram.dialog_summaries(relevant)
            _telegram_dialog_cache[key] = (time.monotonic(), remote)
        except Exception as exc:
            logger.warning(f"Не удалось получить диалоги Telegram: {exc}")
            return local
    remote = [
        row for row in remote if not conversations.is_dismissed(row.get("contact", ""))
    ]
    conversations.mark_contacted(
        [row["contact"] for row in remote if row.get("last_message")]
    )
    remote_contacts = {row["contact"].lower() for row in remote}
    for row in local:
        if row["contact"].lower() not in remote_contacts:
            conversations.delete(row["contact"])
    merged = {}
    local_by_contact = {row["contact"].lower(): row for row in local}
    for row in remote:
        key_contact = row["contact"].lower()
        existing = local_by_contact.get(key_contact) or {}
        merged[key_contact] = {
            **existing,
            **row,
            "unread": existing.get("unread", False) or row.get("unread", False),
        }
    return sorted(
        merged.values(),
        key=lambda row: row.get("last_activity_at", ""),
        reverse=True,
    )


@app.get("/api/telegram/conversations/{contact}")
def get_telegram_conversation(contact: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Открытие треда в UI автоматически гасит его "непрочитано" —
    как в любом мессенджере, отдельной кнопки "прочитано" не нужно."""
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    if conversations.is_dismissed(contact):
        raise HTTPException(404, f"No conversation with @{contact}")
    conv = conversations.get(contact)
    if conv is None:
        if contact.lower().lstrip("@") in _telegram_relevant_contacts(ctx):
            return {
                "contact": contact,
                "messages": [],
                "last_activity_at": "",
                "unread": False,
            }
        raise HTTPException(404, f"No conversation with @{contact}")
    if conv.get("unread"):
        conversations.mark_read(contact)
        conv = conversations.get(contact)
        if conv is None:
            raise HTTPException(404, f"No conversation with @{contact}")
    return conv


@app.get("/api/telegram/history/{contact}")
def get_telegram_history(
    contact: str,
    before_id: int = 0,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Переписка из авторизованной сессии Telegram, с постраничной
    загрузкой старых сообщений. При недоступном аккаунте — локальный
    журнал приложения; вход в аккаунт никогда не запрашивается здесь."""
    contact = contact.strip().lstrip("@")
    if TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    ).is_dismissed(contact):
        raise HTTPException(404, f"No conversation with @{contact}")
    if before_id < 0:
        raise HTTPException(400, "Неверная позиция в истории Telegram")
    creds = _telegram_secrets(ctx)
    if (
        creds is not None
        and _telegram_session_path(ctx).with_suffix(".session").exists()
    ):
        try:
            with TelegramSourceClient(
                int(creds[0]),
                creds[1],
                _telegram_session_path(ctx),
                interactive=False,
            ) as client:
                messages = (
                    client.dialog_history(contact, limit=200, before_id=before_id)
                    if before_id
                    else client.dialog_history(contact, limit=200)
                )
                return {
                    "messages": messages,
                    "source": "telegram",
                    "has_more": len(messages) == 200,
                }
        except Exception as e:
            logger.warning(f"История @{contact} из Telegram недоступна: {e}")
    conv = (
        TelegramConversations(ctx.output_folder / "telegram_conversations.json").get(
            contact
        )
        or {}
    )
    messages = conv.get("messages", [])
    if before_id:
        messages = [m for m in messages if m.get("id", 0) < before_id]
    return {"messages": messages, "source": "local", "has_more": False}


class TelegramMessageSend(BaseModel):
    text: str


@app.post("/api/telegram/conversations/{contact}/send")
def post_telegram_message(
    contact: str,
    body: TelegramMessageSend,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Ручная отправка из чата в дашборде — в отличие от холодного
    первого сообщения (search_telegram), это осознанное действие
    пользователя прямо сейчас, поэтому без pacing/лимитов: он и так не
    будет печатать сотню сообщений в секунду руками."""
    creds = _telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400,
            "Сначала подключите Telegram-аккаунт: Настройки → Подключения "
            "→ «Telegram-аккаунт».",
        )
    if not body.text.strip():
        raise HTTPException(400, "Message text is empty")
    try:
        with TelegramSourceClient(
            int(creds[0]), creds[1], _telegram_session_path(ctx)
        ) as client:
            sent_message = client.send_message(contact, body.text)
    except Exception as e:
        raise HTTPException(502, f"Failed to send Telegram message: {e}")

    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    message_id, sent_at = message_receipt(sent_message)
    conversations.record_outbound(
        contact,
        body.text,
        message_id=message_id,
        sent_at=sent_at,
    )
    _telegram_dialog_cache.clear()
    conv = conversations.get(contact)
    if conv is None:
        raise HTTPException(500, "Conversation vanished after send")
    return conv


@app.post("/api/telegram/conversations/{contact}/send-resume")
def post_telegram_send_resume(contact: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Кнопка "📎 Резюме" в чате — отправляет резюме файлом, только по
    явному нажатию (не автоматически с первым сообщением, см.
    риск-баннер на вкладке Telegram про то, почему). Было жёстко зашито
    на resume.pdf независимо от языка переписки — теперь определяем
    язык по уже отправленным сообщениям в этом диалоге (та же логика,
    что для Telegram-роутинга в resume_routing.py) и откатываемся на
    resume.pdf, если языкового резюме нет — тот же fallback, что и в
    _resume_readiness()."""
    creds = _telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400,
            "Сначала подключите Telegram-аккаунт: Настройки → Подключения "
            "→ «Telegram-аккаунт».",
        )
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    conv = conversations.get(contact)
    sample = " ".join(m["text"] for m in (conv or {}).get("messages", []))
    russian = _looks_russian(sample) if sample else True
    resume_path = resolve_resume(ctx.config, "telegram", russian)
    if resume_path is None:
        resume_path = ctx.config["dataFolder"] / RESUME_PDF
    if not resume_path.exists():
        raise HTTPException(400, "Резюме не найдено — загрузите в «Мои резюме»")
    try:
        with TelegramSourceClient(
            int(creds[0]), creds[1], _telegram_session_path(ctx)
        ) as client:
            client.send_file(contact, resume_path)
    except Exception as e:
        raise HTTPException(502, f"Failed to send resume: {e}")

    conversations.record_outbound(
        contact,
        f"📎 Отправлено резюме ({resume_path.name})",
        counts_toward_limit=False,
    )
    conv = conversations.get(contact)
    if conv is None:
        raise HTTPException(500, "Conversation vanished after send")
    return conv


@app.delete("/api/telegram/conversations/{contact}")
def delete_telegram_conversation(
    contact: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    known = conversations.get(contact) is not None or contact.lower().lstrip(
        "@"
    ) in _telegram_relevant_contacts(ctx)
    if not known:
        raise HTTPException(404, f"No conversation with @{contact}")
    creds = _telegram_secrets(ctx)
    if creds and _telegram_session_path(ctx).with_suffix(".session").exists():
        try:
            with TelegramSourceClient(
                int(creds[0]),
                creds[1],
                _telegram_session_path(ctx),
                interactive=False,
            ) as telegram:
                telegram.delete_dialog(contact)
        except Exception as exc:
            raise HTTPException(502, f"Не удалось удалить диалог: {exc}")
    conversations.delete(contact)
    _telegram_dialog_cache.clear()
    return {"deleted": contact}


@app.delete("/api/telegram/contacts/{contact}/local")
def delete_telegram_contact_local(
    contact: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Remove a parser contact locally without deleting its Telegram DM."""
    contact = contact.strip().lstrip("@")
    if not contact or len(contact) > 128 or any(c.isspace() for c in contact):
        raise HTTPException(400, "Неверный контакт Telegram")
    conversations = TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    book = ContactBook(ctx.output_folder)
    normalized = contact.lower()
    related_posts = [
        post
        for post in list_watch_posts(ctx.output_folder).values()
        if any(
            str(item.get("value", "")).lower().lstrip("@") == normalized
            for item in post.get("contacts") or []
            if item.get("kind") == "telegram"
        )
    ]
    if (
        not related_posts
        and conversations.get(contact) is None
        and not book.has_telegram_contact(contact)
    ):
        raise HTTPException(404, f"No contact @{contact}")
    from src.job_sources.telegram.watcher import cancel_telegram_send

    for post in related_posts:
        if str(post.get("contact", "")).lower().lstrip("@") != normalized:
            continue
        if post.get("send_id"):
            cancel_telegram_send(ctx.output_folder, post["send_id"])
        else:
            cancel_pending_telegram_send(
                ctx.output_folder, contact, post.get("link", "")
            )
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    for code, draft in drafts.all().items():
        if str(draft.get("contact", "")).lower().lstrip("@") == normalized:
            drafts.remove(code)
    conversations.dismiss_local(contact)
    book.remove_telegram_contact(contact)
    _telegram_dialog_cache.clear()
    return {"removed": contact}


# --- Telegram в «Общении»: вакансии из каналов, черновики, «Утром» -------
# Пост из Telegram-парсера — разговор в «Общении»: черновик от ИИ,
# отправка с вашего аккаунта, ответ HR приходит в тот же диалог (входящие
# пишет шлюз, см. watcher._on_private_message). Кнопки в боте остаются
# копией: что отправлено там, отсюда пропадает (update_watch_post).
# Статус поста — в самой записи, включая ожидание и подтверждение отправки.

TELEGRAM_INBOX_DAYS = 7


def _telegram_post_or_404(ctx: AppContext, post_id: str) -> dict:
    post = get_watch_post(ctx.output_folder, post_id)
    if post is None:
        raise HTTPException(404, "Пост устарел — откройте его по ссылке")
    return post


def _telegram_post_actionable(post: dict) -> None:
    if post.get("status", "new") != "new":
        raise HTTPException(409, "Эта вакансия уже обработана или удалена в Telegram")


def _telegram_resume_options(ctx: AppContext) -> list[dict]:
    """Резюме для выбора под сообщением: по маршруту Telegram (рус./англ.)
    из «Мои резюме». Один файл на оба языка — одна кнопка."""
    options: list[dict] = []
    for russian, lang in ((True, "рус."), (False, "англ.")):
        path = resolve_resume(ctx.config, "telegram", russian)
        name = resume_relative_name(ctx.config, path)
        if not name:
            continue
        same = next((o for o in options if o["name"] == name), None)
        if same is not None:
            same["label"] = path.stem if path else name
            same["russian"] = None
            continue
        options.append(
            {
                "name": name,
                "label": f"{path.stem if path else name} · {lang}",
                "russian": russian,
            }
        )
    return options


def _draft_view(ctx: AppContext, code: str, draft: dict) -> dict:
    resume = _draft_resume_display(ctx.config, draft)
    return {
        "code": code,
        **draft,
        "channel": draft.get("channel", "telegram"),
        "resume_file": resume["name"],
    }


def _post_draft(ctx: AppContext, post_id: str) -> tuple[str, dict]:
    """Черновик к посту из DraftStore: (код, черновик) или ("", {})."""
    for code, draft in DraftStore(ctx.output_folder / HR_DRAFTS_FILE).all().items():
        if draft.get("post_id") == post_id:
            return code, draft
    return "", {}


def _telegram_recipient_options(
    ctx: AppContext,
    post: dict,
    conversations: Optional[TelegramConversations] = None,
) -> list[dict]:
    conversations = conversations or TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    )
    return [
        option
        for option in post.get("recipient_options") or []
        if option.get("kind") != "telegram"
        or not conversations.is_dismissed(str(option.get("value", "")))
    ]


def _prepare_telegram_starter_draft(ctx: AppContext, post: dict) -> tuple[str, dict]:
    """Сохранить первый редактируемый текст без отправки в Telegram."""
    if post.get("status") != "new":
        return "", {}
    options = _telegram_recipient_options(ctx, post)
    if len(options) != 1 or options[0].get("kind") != "telegram":
        return "", {}
    contact = options[0]
    tg = ctx.config.get("telegram") or {}
    template = tg.get("intro_message_template") or TELEGRAM_INTRO_TEMPLATE_DEFAULT
    try:
        text = template.format(
            role=post.get("title") or "вакансия", link=post.get("link") or ""
        )
    except (KeyError, ValueError):
        text = TELEGRAM_INTRO_TEMPLATE_DEFAULT.format(
            role=post.get("title") or "вакансия", link=post.get("link") or ""
        )
    russian = _looks_russian(post.get("text") or post.get("title", ""))
    resume = resolve_resume(ctx.config, "telegram", russian)
    DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        contact["value"],
        text,
        "first",
        post.get("link", ""),
        russian=russian,
        resume=resume_relative_name(ctx.config, resume),
        post_id=post["id"],
        source="template",
        starter=True,
    )
    update_watch_post(ctx.output_folder, post["id"], draft_prepared=True)
    return _post_draft(ctx, post["id"])


@app.get("/api/telegram/posts")
def get_telegram_posts(
    limit: int = 50,
    offset: int = 0,
    scope: str = "waiting",
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Вакансии парсера в «Общении». scope=all включает всю сохранённую
    историю, включая старые посты без даты; scope=waiting сохраняет
    прежний короткий список новых вакансий. Ответ постраничный."""
    from datetime import timedelta

    from src.job_sources.hirify.workspace import backfill_hirify_vacancies
    from src.job_sources.telegram.watcher import night_posts_count

    if scope not in ("waiting", "all"):
        raise HTTPException(400, "Неизвестный раздел истории Telegram")
    if offset < 0:
        raise HTTPException(400, "Неверная позиция в истории Telegram")
    out = ctx.output_folder
    backfill_hirify_vacancies(out)
    tg = ctx.config.get("telegram") or {}
    conversations = TelegramConversations(out / "telegram_conversations.json")
    now = datetime.now().astimezone()
    cutoff = now - timedelta(days=TELEGRAM_INBOX_DAYS)
    waiting = []
    for index, (post_id, post) in enumerate(list_watch_posts(out).items()):
        status = post.get("status", "new")
        if status in ("source_deleted", "removed"):
            continue
        telegram_contacts = [
            item
            for item in post.get("contacts") or []
            if item.get("kind") == "telegram" and item.get("value")
        ]
        if telegram_contacts and all(
            conversations.is_dismissed(str(item["value"])) for item in telegram_contacts
        ):
            continue
        found_at = post.get("found_at") or ""
        try:
            found = datetime.fromisoformat(found_at)
        except ValueError:
            found = None
        if found is not None and found.tzinfo is None:
            found = found.replace(tzinfo=now.tzinfo)
        if scope == "waiting" and (
            found is None or found < cutoff or status not in ("new", "later")
        ):
            continue
        if (
            scope == "waiting"
            and status == "later"
            and post.get("send_after", "") <= now.isoformat()
            and conversations.already_contacted(post.get("contact", ""))
        ):
            continue  # отложенное уже ушло — дальше это обычный диалог
        waiting.append((found_at, index, {**post, "id": post_id, "status": status}))
    # Новые сверху; найденные в одну секунду — в порядке появления.
    waiting.sort(key=lambda item: (item[0], item[1]), reverse=True)
    total = len(waiting)
    posts = [post for _, _, post in waiting[offset : offset + max(1, min(200, limit))]]
    notes = contact_notes(out, [c for p in posts for c in p.get("contacts") or []])
    drafts = {
        d.get("post_id"): _draft_view(ctx, code, d)
        for code, d in DraftStore(out / HR_DRAFTS_FILE).all().items()
        if d.get("post_id")
    }
    for p in posts:
        if (
            scope == "all"
            and p["status"] == "new"
            and p["id"] not in drafts
            and not p.get("draft_prepared")
        ):
            code, draft = _prepare_telegram_starter_draft(ctx, p)
            if code:
                drafts[p["id"]] = _draft_view(ctx, code, draft)
        elif scope == "all" and p["id"] in drafts and not p.get("draft_prepared"):
            update_watch_post(ctx.output_folder, p["id"], draft_prepared=True)
        visible_contacts = [
            c
            for c in p.get("contacts") or []
            if c.get("kind") != "telegram"
            or not conversations.is_dismissed(str(c.get("value", "")))
        ]
        p["notes"] = {
            c["value"]: notes[c["value"].lower()]
            for c in visible_contacts
            if c["value"].lower() in notes
        }
        p["contacts"] = [
            {**c, "note": notes.get(str(c.get("value", "")).lower(), "")}
            for c in visible_contacts
        ]
        p["recipient_options"] = _telegram_recipient_options(ctx, p, conversations)
        p["russian"] = _looks_russian(p.get("text") or p.get("title", ""))
        p["draft"] = drafts.get(p["id"])
        p["scheduled"] = (
            {
                "id": p.get("send_id", ""),
                "send_after": p.get("send_after", ""),
                "contact": p.get("contact", ""),
            }
            if p["status"] == "later"
            else None
        )
    return {
        "posts": posts,
        "total": total,
        "sent_today": conversations.sent_today_count(),
        "daily_limit": tg.get("daily_message_limit", 15),
        "resumes": available_resumes(ctx.config),
        "resume_options": _telegram_resume_options(ctx),
        # Очередь разбирает шлюз, а без него — проверка ответов и окно
        # приложения (main.flush_telegram_scheduled): бот не обязателен.
        "can_schedule": True,
        # «Утром, в N:00» — начало рабочих часов парсера, без них — 10:00.
        "morning_hour": int(tg.get("active_hours_start") or 10),
        "night_waiting": night_posts_count(out),
    }


class PostDraftRequest(BaseModel):
    contact: str = ""  # пусто — только если адресат однозначен
    rewrite: bool = False  # явная перегенерация: только результат ИИ


class PostContactRequest(BaseModel):
    kind: str
    value: str


@app.post("/api/hirify/login")
def open_hirify_login(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Reveal the app's browser so the user can sign in to Hirify."""
    from src.utils.chrome_utils import init_browser, is_driver_dead
    from src.utils.shared_browser import reveal_shared_browser

    try:
        driver = getattr(ctx, "hirify_login_driver", None)
        if driver is None or is_driver_dead(driver):
            driver = init_browser(ctx.output_folder / ".chrome_profile_hirify")
            ctx.hirify_login_driver = driver
        driver.get("https://hirify.me/")
        reveal_shared_browser()
    except Exception as exc:
        logger.warning(f"Hirify: не удалось открыть окно входа: {exc}")
        raise HTTPException(502, "Не удалось открыть окно входа Hirify") from exc
    return {"message": "Войдите в Hirify в открывшемся окне браузера"}


@app.post("/api/telegram/posts/{post_id}/hirify-contacts")
def refresh_hirify_contacts(post_id: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Read the Hirify contact dialog with the app's signed-in browser."""
    from src.job_sources.hirify.client import HirifyClient
    from src.job_sources.hirify.workspace import refresh_hirify_post_contacts

    try:
        login_driver = getattr(ctx, "hirify_login_driver", None)
        if login_driver is not None:
            login_driver.quit()
            ctx.hirify_login_driver = None
        with HirifyClient(ctx.output_folder / ".chrome_profile_hirify") as client:
            result = refresh_hirify_post_contacts(ctx.output_folder, post_id, client)
        if result["channels"]:
            try:
                from src.job_sources.talanto.channels import (
                    route_telegram_handles,
                )

                added = route_telegram_handles(ctx.config, result["channels"])
                if added:
                    ctx.reload_config()
            except Exception as exc:
                logger.warning(f"Hirify: каналы не добавлены в парсер: {exc}")
        return result
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    except Exception as exc:
        logger.warning(f"Hirify: не удалось получить контакты {post_id}: {exc}")
        raise HTTPException(
            502, "Не удалось прочитать контакты Hirify. Попробуйте ещё раз"
        ) from exc


@app.post("/api/telegram/posts/{post_id}/contacts")
def post_telegram_post_contact(
    post_id: str, body: PostContactRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Добавить проверенный вручную адресат к сохранённой вакансии."""
    from email_validator import EmailNotValidError, validate_email

    post = _telegram_post_or_404(ctx, post_id)
    if post.get("status") in ("removed", "source_deleted"):
        raise HTTPException(409, "Эта вакансия удалена")
    kind = body.kind.strip().lower()
    raw = body.value.strip()
    if kind == "telegram":
        value = raw.removeprefix("@")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{4,31}", value):
            raise HTTPException(400, "Укажите Telegram-контакт вида @username")
    elif kind == "email":
        try:
            value = validate_email(raw, check_deliverability=False).normalized
        except EmailNotValidError:
            raise HTTPException(400, "Укажите корректный адрес электронной почты")
    else:
        raise HTTPException(400, "Допустимы Telegram или email")
    contacts = post.get("contacts") or []
    if not any(
        c.get("kind") == kind
        and str(c.get("value", "")).lower().lstrip("@") == value.lower().lstrip("@")
        for c in contacts
    ):
        contacts = [
            *contacts,
            {"kind": kind, "value": value, "source": "manual"},
        ]
        updated = update_watch_post(ctx.output_folder, post_id, contacts=contacts)
        if updated is None:
            raise HTTPException(404, "Пост устарел — откройте его по ссылке")
    return {"contacts": contacts}


@app.post("/api/telegram/posts/{post_id}/draft")
def post_telegram_post_draft(
    post_id: str,
    body: Optional[PostDraftRequest] = None,
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Создать черновик первого сообщения. Явное «Переписать с ИИ»
    возвращает ошибку при сбое генерации и сохраняет прежний черновик.
    Без rewrite Telegram допускает шаблон из настроек парсера."""
    post = _telegram_post_or_404(ctx, post_id)
    _telegram_post_actionable(post)
    options = [
        c
        for c in _telegram_recipient_options(ctx, post)
        if c.get("kind") in ("telegram", "email")
    ]
    wanted = (body.contact if body else "").strip().lstrip("@").lower()
    if wanted:
        contact = next(
            (
                c
                for c in options
                if str(c.get("value", "")).lower().lstrip("@") == wanted
            ),
            None,
        )
        if contact is None:
            raise HTTPException(400, "Этого контакта нет среди адресатов поста")
    else:
        contact = options[0] if len(options) == 1 else None
    if contact is None:
        raise HTTPException(
            409, "Выберите адресата для отклика или добавьте его вручную"
        )
    tg = ctx.config.get("telegram") or {}
    rewrite = bool(body and body.rewrite)
    if rewrite and not ctx.llm_api_key:
        raise HTTPException(400, "Нет ключа ИИ — Настройки → Провайдер ИИ")
    russian = _looks_russian(post.get("text") or post.get("title", ""))
    is_email = contact["kind"] == "email"
    resume = resolve_resume(ctx.config, "email" if is_email else "telegram", russian)
    text, subject, source = "", "", "template"
    if not is_email:
        template = tg.get("intro_message_template") or TELEGRAM_INTRO_TEMPLATE_DEFAULT
        text = template.format(role=post.get("title", ""), link=post.get("link", ""))
    if ctx.llm_api_key and (rewrite or is_email or tg.get("smart_greeting", True)):
        resume_for_llm = resume or ctx.config["dataFolder"] / RESUME_PDF
        try:
            message = generate_first_message(
                resume_for_llm,
                candidate_name(ctx.config, resume_for_llm),
                "",
                post.get("title", ""),
                post.get("text", ""),
                "email" if is_email else "telegram",
                ctx.llm_api_key,
            )
            if message.get("text", "").strip():
                text, subject, source = (
                    message["text"],
                    message.get("subject", ""),
                    "ai",
                )
        except Exception as e:
            logger.warning(f"Черновик для поста {post_id}: ИИ недоступен: {e}")
            if rewrite:
                raise HTTPException(502, "ИИ не ответил — попробуйте ещё раз")
    if rewrite and source != "ai":
        raise HTTPException(502, "ИИ не создал текст — попробуйте ещё раз")
    if not text:
        raise HTTPException(
            502 if ctx.llm_api_key else 400,
            (
                "ИИ не ответил — попробуйте ещё раз"
                if ctx.llm_api_key
                else "Нет ключа ИИ — Настройки → Провайдер ИИ"
            ),
        )
    extra = {"channel": "email", "subject": subject} if is_email else {}
    store = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    code = store.add(
        contact["value"],
        text,
        "email" if is_email else "first",
        post.get("link", ""),
        russian=russian,
        resume=resume_relative_name(ctx.config, resume),
        post_id=post_id,
        source=source,
        **extra,
    )
    return {
        **_draft_view(ctx, code, store.get(code) or {}),
        "source": source,
        "rewritten": rewrite,
    }


class SendLater(BaseModel):
    text: str = ""
    resume: str = ""  # имя файла резюме из «Мои резюме»; пусто — без него
    at: str = ""  # ISO-время; пусто — ближайшие 10:00


def _send_at(value: str, ctx: Optional[AppContext] = None) -> datetime:
    """Время отложенной отправки: явное или ближайшее начало рабочих часов
    Telegram-парсера (без них — 10:00)."""
    from src.job_sources.telegram.watcher import next_morning

    if not value:
        tg = (ctx.config.get("telegram") or {}) if ctx else {}
        return next_morning(hour=int(tg.get("active_hours_start") or 10))
    try:
        moment = datetime.fromisoformat(value)
    except ValueError:
        raise HTTPException(400, "Неверное время отправки")
    return moment if moment.tzinfo else moment.astimezone()


def _resume_path_or_400(ctx: AppContext, name: str) -> Optional[Path]:
    if not name:
        return None
    path = resolve_resume_name(ctx.config, name)
    if path is None or not path.exists():
        raise HTTPException(400, "Резюме не найдено — загрузите в «Мои резюме»")
    return path


@app.post("/api/hr-drafts/{code}/later")
def post_hr_draft_later(
    code: str, body: SendLater, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Утром, в 10:00»: черновик Telegram уходит в очередь на утро — ночью
    HR не беспокоим. Отменить можно до отправки (черновик вернётся)."""
    store = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    draft = store.get(code)
    if draft is None:
        raise HTTPException(404, "Черновик не найден")
    if draft.get("channel") == "email":
        raise HTTPException(400, "Отложить можно только сообщение в Telegram")
    resume = _resume_path_or_400(ctx, body.resume)
    send_at = _send_at(body.at, ctx)
    text = body.text.strip() or draft["text"]
    entry_id = queue_telegram_send(
        ctx.output_folder,
        draft["contact"],
        text,
        draft.get("job_link", ""),
        0,
        0,
        str(resume or ""),
        post=get_watch_post(ctx.output_folder, draft.get("post_id", ""))
        or {"link": draft.get("job_link", "")},
        send_at=send_at,
        draft={**draft, "text": text},
    )
    store.remove(code)
    if draft.get("post_id"):
        update_watch_post(
            ctx.output_folder,
            draft["post_id"],
            status="later",
            contact=draft["contact"],
            send_after=send_at.isoformat(timespec="seconds"),
            send_id=entry_id,
        )
    return {"id": entry_id, "send_after": send_at.isoformat()}


@app.post("/api/telegram/conversations/{contact}/later")
def post_telegram_message_later(
    contact: str, body: SendLater, ctx: AppContext = Depends(get_ctx)
) -> dict:
    if not body.text.strip():
        raise HTTPException(400, "Message text is empty")
    resume = _resume_path_or_400(ctx, body.resume)
    send_at = _send_at(body.at, ctx)
    entry_id = queue_telegram_send(
        ctx.output_folder,
        contact,
        body.text.strip(),
        "",
        0,
        0,
        str(resume or ""),
        send_at=send_at,
    )
    return {"id": entry_id, "send_after": send_at.isoformat()}


@app.get("/api/telegram/scheduled")
def get_telegram_scheduled(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    from src.job_sources.telegram.watcher import pending_telegram_sends

    return sorted(
        (
            {
                "id": sid,
                "contact": e.get("contact", ""),
                "text": e.get("text", ""),
                "send_after": e.get("send_after", ""),
                "job_link": e.get("job_link", ""),
                "resume": (Path(e["resume_path"]).name if e.get("resume_path") else ""),
                "scheduled": bool(e.get("scheduled")),
            }
            for sid, e in pending_telegram_sends(ctx.output_folder).items()
        ),
        key=lambda x: x["send_after"],
    )


@app.post("/api/telegram/conversations/{contact}/suggest")
def post_telegram_suggest(contact: str, ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Ответ от ИИ»: до трёх вариантов на последнее сообщение HR. Вариант
    только подставляется в поле ввода — отправляете вы."""
    from src.job_sources.reply_answerer import (
        build_preferences_summary,
        suggest_replies,
    )

    conv = TelegramConversations(ctx.output_folder / "telegram_conversations.json").get(
        contact
    )
    if conv is None:
        raise HTTPException(404, f"No conversation with @{contact}")
    if not ctx.llm_api_key:
        raise HTTPException(400, "Нет ключа ИИ — Настройки → Провайдер ИИ")
    messages = conv.get("messages") or []
    sample = " ".join(str(m.get("text") or "") for m in messages)
    resume_pdf = (
        resolve_resume(
            ctx.config, "telegram", _looks_russian(sample) if sample else True
        )
        or ctx.config["dataFolder"] / RESUME_PDF
    )
    job_link = next((m.get("job_link") for m in messages if m.get("job_link")), "")
    job = next(
        (
            e
            for e in ctx.applied_log.find_by_company("")
            if job_link and e.get("link") == job_link
        ),
        {},
    )
    try:
        suggestions = suggest_replies(
            resume_pdf,
            messages,
            " — ".join(filter(None, [job.get("title"), job.get("company")]))
            or job_link,
            build_preferences_summary(ctx.config),
            ctx.llm_api_key,
        )
    except Exception as e:
        raise HTTPException(502, f"ИИ не ответил: {e}")
    return {"suggestions": suggestions}


class TelegramPostSend(BaseModel):
    contact: str
    text: str
    resume: str = ""


def _telegram_post_send_args(
    ctx: AppContext, post: dict, body: TelegramPostSend
) -> tuple[str, str, Optional[Path]]:
    wanted = body.contact.strip().lstrip("@").lower()
    recipient = next(
        (
            c
            for c in _telegram_recipient_options(ctx, post)
            if c.get("kind") == "telegram"
            and str(c.get("value", "")).lower().lstrip("@") == wanted
        ),
        None,
    )
    if recipient is None:
        raise HTTPException(400, "Этого контакта нет среди адресатов поста")
    contact = str(recipient["value"]).lstrip("@")
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "Текст сообщения пустой")
    resume = resolve_resume_name(ctx.config, body.resume) if body.resume else None
    if body.resume and (resume is None or not resume.exists()):
        raise HTTPException(400, "Резюме не найдено — загрузите в «Мои резюме»")
    return contact, text, resume


@app.post("/api/telegram/posts/{post_id}/send")
def post_telegram_post_send(
    post_id: str, body: TelegramPostSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Отправить сейчас с вашего аккаунта (+ резюме файлом). Текст и
    резюме — раздельно: упало резюме после ушедшего текста — пост всё
    равно «отправлен», иначе повтор задублирует сообщение HR."""
    post = _telegram_post_or_404(ctx, post_id)
    _telegram_post_actionable(post)
    contact, text, resume = _telegram_post_send_args(ctx, post, body)
    creds = _telegram_secrets(ctx)
    if creds is None:
        raise HTTPException(
            400, "Сначала подключите Telegram-аккаунт: шаг 1 на этой вкладке."
        )
    session = (int(creds[0]), creds[1], _telegram_session_path(ctx))
    warning = ""
    resume_name = resume_relative_name(ctx.config, resume)
    resume_status = "none" if resume is None else "pending"
    try:
        with TelegramSourceClient(*session) as client:
            try:
                sent_message = client.send_message(contact, text)
            except Exception as e:
                raise HTTPException(502, f"Не удалось отправить: {e}")
            conversations = TelegramConversations(
                ctx.output_folder / "telegram_conversations.json"
            )
            message_id, sent_at = message_receipt(sent_message)
            conversations.record_outbound(
                contact,
                text,
                job_link=post.get("link", ""),
                message_id=message_id,
                sent_at=sent_at,
            )
            _telegram_dialog_cache.clear()
            remember_telegram_post_contact(
                ctx.output_folder,
                [{"kind": "telegram", "value": contact}],
                post,
            )
            update_watch_post(
                ctx.output_folder,
                post_id,
                status="sent",
                contact=contact,
                sent_at=sent_at.isoformat(),
                remote_message_id=message_id,
                resume_name=resume_name,
                resume_status=resume_status,
            )
            code, _ = _post_draft(ctx, post_id)
            if code:  # черновик к этому посту больше не нужен
                DraftStore(ctx.output_folder / HR_DRAFTS_FILE).remove(code)
            if resume is not None:
                try:
                    sent_file = client.send_file(contact, resume)
                    file_id, file_at = message_receipt(sent_file)
                    update_watch_post(
                        ctx.output_folder,
                        post_id,
                        resume_status="sent",
                        resume_message_id=file_id,
                    )
                    conversations.record_outbound(
                        contact,
                        f"Отправлено резюме ({resume.name})",
                        message_id=file_id,
                        sent_at=file_at,
                        counts_toward_limit=False,
                    )
                    resume_status = "sent"
                except Exception as e:
                    resume_status = "failed"
                    warning = f"Текст ушёл, резюме — нет: {e}"
                    update_watch_post(
                        ctx.output_folder,
                        post_id,
                        resume_status="failed",
                    )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, f"Не удалось подключиться к Telegram: {e}")
    return {
        "contact": contact,
        "warning": warning,
        "resume_name": resume_name,
        "resume_status": resume_status,
    }


@app.post("/api/telegram/posts/{post_id}/later")
def post_telegram_post_later(
    post_id: str, body: TelegramPostSend, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Утром»: в очередь к началу рабочих часов (без них — к 10:00) —
    пост пришёл ночью, а HR не будим. Очередь разбирает шлюз, а без него —
    проверка ответов и окно приложения. Черновик к посту, если был,
    вернётся при отмене."""
    post = _telegram_post_or_404(ctx, post_id)
    _telegram_post_actionable(post)
    contact, text, resume = _telegram_post_send_args(ctx, post, body)
    send_at = _send_at("", ctx)
    code, draft = _post_draft(ctx, post_id)
    entry_id = queue_telegram_send(
        ctx.output_folder,
        contact,
        text,
        post.get("link", ""),
        0,
        0,
        str(resume or ""),
        post=post,
        send_at=send_at,
        draft={**draft, "text": text} if draft else None,
    )
    if code:
        DraftStore(ctx.output_folder / HR_DRAFTS_FILE).remove(code)
    update_watch_post(
        ctx.output_folder,
        post_id,
        status="later",
        contact=contact,
        send_after=send_at.isoformat(timespec="seconds"),
        send_id=entry_id,
    )
    return {
        "id": entry_id,
        "send_after": send_at.isoformat(timespec="seconds"),
    }


def _restore_scheduled_draft(ctx: AppContext, entry: dict) -> str:
    """Отменённое отложенное сообщение из черновика — черновик обратно,
    с тем текстом, что стоял в очереди. Код нового черновика или ""."""
    draft = entry.get("draft")
    if not draft:
        return ""
    fields = {
        k: v
        for k, v in draft.items()
        if k not in ("contact", "text", "kind", "job_link", "created_at")
    }
    return DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        draft["contact"],
        entry.get("text") or draft.get("text", ""),
        draft.get("kind", "first"),
        draft.get("job_link", ""),
        **fields,
    )


def _cancel_post_send(ctx: AppContext, post: dict) -> None:
    """«Отменить» у поста «утром»: снять сообщение с очереди. Записи,
    поставленные прежней версией (без send_id), — по контакту и ссылке."""
    from src.job_sources.telegram.watcher import cancel_telegram_send

    if post.get("send_id"):
        entry = cancel_telegram_send(ctx.output_folder, post["send_id"])
        if entry is not None:
            _restore_scheduled_draft(ctx, entry)
        return
    cancel_pending_telegram_send(
        ctx.output_folder, post.get("contact", ""), post.get("link", "")
    )


@app.delete("/api/telegram/scheduled/{entry_id}")
def delete_telegram_scheduled(
    entry_id: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Отменить отложенное сообщение. Если оно пришло из черновика —
    черновик возвращается в «Общение» с тем же текстом; пост снова ждёт."""
    from src.job_sources.telegram.watcher import cancel_telegram_send

    entry = cancel_telegram_send(ctx.output_folder, entry_id)
    if entry is None:
        raise HTTPException(404, "Уже отправлено или отменено")
    code = _restore_scheduled_draft(ctx, entry)
    for post_id, post in list_watch_posts(ctx.output_folder).items():
        if post.get("send_id") == entry_id:
            update_watch_post(ctx.output_folder, post_id, status="new", send_id="")
    return {"cancelled": entry_id, "code": code, "text": entry.get("text")}


class TelegramPostStatus(BaseModel):
    status: str


@app.delete("/api/telegram/posts/{post_id}")
def delete_telegram_post_local(
    post_id: str, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Remove a parsed post locally, leaving its source message intact."""
    post = _telegram_post_or_404(ctx, post_id)
    from src.job_sources.telegram.watcher import cancel_telegram_send

    if post.get("send_id"):
        cancel_telegram_send(ctx.output_folder, post["send_id"])
    elif post.get("status") == "later":
        cancel_pending_telegram_send(
            ctx.output_folder, post.get("contact", ""), post.get("link", "")
        )
    drafts = DraftStore(ctx.output_folder / HR_DRAFTS_FILE)
    for code, draft in drafts.all().items():
        if draft.get("post_id") == post_id:
            drafts.remove(code)
    update_watch_post(ctx.output_folder, post_id, status="removed", send_id="")
    return {"removed": post_id}


@app.post("/api/telegram/posts/{post_id}/status")
def post_telegram_post_status(
    post_id: str, body: TelegramPostStatus, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """hidden — скрыть; blocked — «Не писать компании» (как в боте);
    new — вернуть (у «утром» заодно снимает сообщение с очереди)."""
    if body.status not in ("hidden", "blocked", "new"):
        raise HTTPException(400, "Неизвестный статус")
    post = _telegram_post_or_404(ctx, post_id)
    if post.get("status") == "removed":
        raise HTTPException(409, "Эта вакансия удалена из приложения")
    if body.status == "new" and post.get("status") in (
        "sent",
        "queued",
        "source_deleted",
    ):
        raise HTTPException(409, "Эту вакансию нельзя вернуть к отправке")
    found = True
    if body.status == "blocked":
        found = block_post_contacts(ctx.output_folder, post.get("contacts") or [], post)
    if body.status == "new" and post.get("status") == "later":
        _cancel_post_send(ctx, post)
    elif body.status in ("hidden", "blocked") and post.get("send_id"):
        from src.job_sources.telegram.watcher import cancel_telegram_send

        cancel_telegram_send(ctx.output_folder, post["send_id"])
    fields = {"status": body.status}
    if body.status == "new" or (
        body.status in ("hidden", "blocked") and post.get("send_id")
    ):
        fields["send_id"] = ""
    update_watch_post(ctx.output_folder, post_id, **fields)
    return {"status": body.status, "in_base": found}


class DoNotContact(BaseModel):
    value: str
    on: bool = True
    post_id: str = ""


@app.post("/api/contacts/do-not-contact")
def post_contacts_do_not_contact(
    body: DoNotContact, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """«Не писать компании» из разговора: в Базе — «не писать», из рассылок
    выпадает. Контакта в Базе ещё нет — заводим карточку (как кнопка в
    боте). on=false — снова можно писать."""
    value = body.value.strip().lstrip("@")
    if not value:
        raise HTTPException(400, "Нет контакта")
    book = ContactBook(ctx.output_folder)
    if body.on:
        post = get_watch_post(ctx.output_folder, body.post_id) if body.post_id else None
        kind = "email" if "@" in value else "telegram"
        block_post_contacts(
            ctx.output_folder,
            [{"kind": kind, "value": value}],
            post or {"link": ""},
        )
    keys = book.keys_with(value)
    if not keys:
        raise HTTPException(404, "Такого контакта нет в Базе")
    book.update(keys, do_not_contact=body.on)
    return {"keys": keys, "do_not_contact": body.on}


@app.post("/api/settings/generate-positions")
def post_generate_positions(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Кнопка "Сгенерировать из резюме" — один LLM-вызов (не Selenium),
    как /api/resume/refresh-plain-text, поэтому тоже синхронно, без
    фонового потока. Сразу сохраняет результат в positions: — та же
    логика, что автовывод positions на старте CLI при пустом
    work_preferences.yaml (main.generate_positions_from_resume)."""
    try:
        positions = _generate_positions(ctx.config, ctx.llm_api_key)
    except FileNotFoundError as e:
        raise HTTPException(400, str(e))
    set_list_field(ctx.config_file, "positions", positions)
    ctx.reload_config()
    return {"positions": positions}


_JOB_APPLICATION_PROFILE_YAML = "job_application_profile.yaml"


class SalarySettingsUpdate(BaseModel):
    hh_salary_expectations: Optional[str] = None
    linkedin_salary_range_usd: Optional[str] = None


def _profile_file(ctx: AppContext) -> Path:
    return ctx.config["dataFolder"] / _JOB_APPLICATION_PROFILE_YAML


def _salary_snapshot(ctx: AppContext) -> dict:
    profile_file = _profile_file(ctx)
    profile = (
        (ConfigValidator.load_yaml(profile_file) or {}) if profile_file.exists() else {}
    )
    return {
        # HH: подсказка для LLM в автоответе чата (reply_answerer.py),
        # рубли/месяц — российский рынок.
        "hh_salary_expectations": ctx.config.get("salary_expectations") or "",
        # LinkedIn: ответ на скрининговые вопросы Easy Apply,
        # доллары/год — международный рынок, намеренно отдельное поле
        # (см. комментарий в job_application_profile.yaml).
        "linkedin_salary_range_usd": (profile.get("salary_expectations") or {}).get(
            "salary_range_usd"
        )
        or "",
    }


@app.get("/api/settings/salary")
def get_salary_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _salary_snapshot(ctx)


@app.post("/api/settings/salary")
def post_salary_settings(
    body: SalarySettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    if body.hh_salary_expectations is not None:
        set_top_level_field(
            ctx.config_file, "salary_expectations", body.hh_salary_expectations
        )
        ctx.reload_config()
    if body.linkedin_salary_range_usd is not None:
        profile_file = _profile_file(ctx)
        if not profile_file.exists():
            raise HTTPException(
                400,
                f"{_JOB_APPLICATION_PROFILE_YAML} not found: {profile_file}",
            )
        set_source_field(
            profile_file,
            "salary_expectations",
            "salary_range_usd",
            body.linkedin_salary_range_usd,
            quote=True,
        )
    return _salary_snapshot(ctx)


_KNOWN_LLM_PROVIDERS = {
    "openai",
    "groq",
    "gemini",
    "deepseek",
    "nvidia",
    "openrouter",
    "mistral",
    "cohere",
    "huggingface",
    "ollama_cloud",
    "llm7",
    "cloudflare",
    "vercel",
    "ollama",
}


def _mask_api_key(key: str) -> str:
    if len(key) <= 8:
        return "•" * len(key)
    return f"{key[:4]}…{key[-4:]}"


def _llm_snapshot(ctx: AppContext) -> dict:
    llm_config = ctx.config.get("llm") or {}
    provider = llm_config.get("provider") or LLM_MODEL_TYPE
    # Дефолты из config.py (LLM_MODEL/LLM_API_URL) относятся к
    # LLM_MODEL_TYPE — показывать их для другого провайдера вводило
    # бы в заблуждение (например "gpt-4o-mini" рядом с активным
    # Groq, хотя реально используется openai/gpt-oss-120b).
    is_config_default = provider == LLM_MODEL_TYPE
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    stored_keys = secrets.get("llm_api_keys") or {}
    key_previews = {
        p: _mask_api_key(stored_keys[p])
        for p in _KNOWN_LLM_PROVIDERS
        if stored_keys.get(p)
    }
    # Легаси-ключ всегда относится к LLM_MODEL_TYPE (тому единственному
    # провайдеру, для которого он заводился раньше) — вне зависимости
    # от того, какой провайдер сейчас активен, чтобы карточка openai
    # в UI показывала свой ключ, даже когда выбран, например, groq.
    legacy_key = secrets.get("llm_api_key")
    if legacy_key and LLM_MODEL_TYPE not in key_previews:
        key_previews[LLM_MODEL_TYPE] = _mask_api_key(legacy_key)
    # Не секрет как ключ (это адрес, не пароль) — показывается в
    # дашборде как есть, без маскировки.
    provider_base_urls = secrets.get("llm_provider_base_urls") or {}
    return {
        "provider": provider,
        "model": llm_config.get("model") or (LLM_MODEL if is_config_default else None),
        "base_url": llm_config.get("base_url")
        or (LLM_API_URL or None if is_config_default else None),
        "models": PROVIDER_MODELS,
        "api_key_previews": key_previews,
        "provider_base_urls": provider_base_urls,
        "mode": llm_config.get("mode") or "auto",
        "fallback_enabled": llm_config.get("fallback_enabled", True),
        "fallback_order": [
            p
            for p in (llm_config.get("fallback_order") or [])
            if p in _KNOWN_LLM_PROVIDERS
        ],
    }


@app.get("/api/settings/llm")
def get_llm_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return _llm_snapshot(ctx)


_KNOWN_LLM_MODES = {"free", "paid", "auto"}


class LLMProviderUpdate(BaseModel):
    provider: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
    mode: Optional[str] = None
    fallback_enabled: Optional[bool] = None
    # «Запасные — пробуются по порядку»: провайдеры с ключами, первым —
    # тот, к кому уходить при лимите или ошибке основного.
    fallback_order: Optional[list[str]] = None


@app.post("/api/settings/llm")
def post_llm_settings(
    body: LLMProviderUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """llm: — тот же плоский top-level блок в work_preferences.yaml,
    что limits:/headhunter:, применяется сразу через
    apply_llm_provider_override() внутри ctx.reload_config() — без
    перезапуска процесса."""
    if body.provider is not None:
        if body.provider not in _KNOWN_LLM_PROVIDERS:
            raise HTTPException(400, f"Unknown provider: {body.provider}")
        set_source_field(ctx.config_file, "llm", "provider", body.provider)
    if body.model is not None:
        set_source_field(ctx.config_file, "llm", "model", body.model)
    if body.mode is not None:
        if body.mode not in _KNOWN_LLM_MODES:
            raise HTTPException(400, f"Unknown mode: {body.mode}")
        set_source_field(ctx.config_file, "llm", "mode", body.mode)
    if body.fallback_enabled is not None:
        set_source_field(
            ctx.config_file, "llm", "fallback_enabled", body.fallback_enabled
        )
    if body.base_url is not None:
        set_source_field(ctx.config_file, "llm", "base_url", body.base_url)
    if body.fallback_order is not None:
        unknown = [p for p in body.fallback_order if p not in _KNOWN_LLM_PROVIDERS]
        if unknown:
            raise HTTPException(400, f"Unknown provider: {unknown[0]}")
        set_source_list_field(
            ctx.config_file,
            "llm",
            "fallback_order",
            list(dict.fromkeys(body.fallback_order)),
        )
    ctx.reload_config()
    return _llm_snapshot(ctx)


class LLMKeyUpdate(BaseModel):
    provider: str
    api_key: str


@app.post("/api/settings/llm-key")
def post_llm_key(body: LLMKeyUpdate, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Пишет ключ в llm_api_keys.<provider> — не в общий legacy
    llm_api_key — чтобы ключи разных провайдеров не перезаписывали
    друг друга (у каждого свой: OpenAI/Groq/Gemini/DeepSeek/...)."""
    if body.provider not in _KNOWN_LLM_PROVIDERS:
        raise HTTPException(400, f"Unknown provider: {body.provider}")
    key = body.api_key.strip()
    if not key:
        raise HTTPException(400, "api_key must not be empty")
    set_source_field(ctx.secrets_file, "llm_api_keys", body.provider, key, quote=True)
    if _active_llm() == body.provider:
        ctx.llm_api_key = key
    return {"provider": body.provider, "api_key_preview": _mask_api_key(key)}


class LLMProviderBaseUrlUpdate(BaseModel):
    provider: str
    base_url: str


@app.post("/api/settings/llm-provider-base-url")
def post_llm_provider_base_url(
    body: LLMProviderBaseUrlUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Пишет llm_provider_base_urls.<provider> — только для
    провайдеров без единого статического эндпоинта (сейчас — только
    Cloudflare Workers AI, у которого account_id зашит в URL). Тот же
    приём, что post_llm_key(), но для второго секрета вместо ключа."""
    if body.provider not in _KNOWN_LLM_PROVIDERS:
        raise HTTPException(400, f"Unknown provider: {body.provider}")
    url = body.base_url.strip()
    if not url:
        raise HTTPException(400, "base_url must not be empty")
    set_source_field(
        ctx.secrets_file,
        "llm_provider_base_urls",
        body.provider,
        url,
        quote=True,
    )
    ctx.reload_config()
    return {"provider": body.provider, "base_url": url}


@app.get("/api/logs")
def get_logs(lines: int = 200, source: Optional[str] = None) -> dict:
    if not LOG_TO_FILE or not LOG_FILE.exists():
        return {
            "lines": [],
            "note": (
                "File logging is disabled (config.LOG_TO_FILE = False) "
                "or log/app.log does not exist yet."
            ),
        }
    tail = LOG_FILE.read_text(encoding="utf-8").splitlines()[-lines:]
    if source:
        tail = [line for line in tail if source.lower() in line.lower()]
    return {"lines": tail, "note": None}


@app.get("/api/backups")
def get_backups(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Резервные копии из daily_backup() (src/utils/backup.py) — раньше
    были видны только по одной строке в подсказке "Где хранятся мои
    данные?", восстановить можно было только руками в файлах."""
    root = ctx.output_folder.parent / "backups"
    if not root.exists():
        return {"backups": []}
    backups = []
    for day_dir in sorted(
        (p for p in root.iterdir() if p.is_dir() and p.name != "_before_restore"),
        reverse=True,
    ):
        files = [f for f in day_dir.iterdir() if f.is_file()]
        if not files:
            continue
        backups.append(
            {
                "date": day_dir.name,
                "files": len(files),
                "size_bytes": sum(f.stat().st_size for f in files),
                # Ручная копия («Сделать копию сейчас») — папка с временем.
                "manual": len(day_dir.name) > 10,
            }
        )
    return {"backups": backups}


@app.post("/api/backups/now")
def post_backups_now(ctx: AppContext = Depends(get_ctx)) -> dict:
    from src.utils.backup import backup_now

    try:
        target = backup_now(ctx.output_folder)
    except FileNotFoundError as e:
        raise HTTPException(409, str(e))
    except OSError as e:
        raise HTTPException(500, f"Копия не сделана: {e}")
    return {"date": target.name, **get_backups(ctx)}


class BackupRestoreRequest(BaseModel):
    date: str


@app.post("/api/backups/restore")
def post_backups_restore(
    body: BackupRestoreRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    import shutil

    from src.utils.backup import BACKUP_FILES, is_backup_name

    if not is_backup_name(body.date):
        raise HTTPException(400, "Неизвестная резервная копия")
    root = ctx.output_folder.parent / "backups"
    source = root / body.date
    if not source.is_dir():
        raise HTTPException(404, f"Резервной копии за {body.date} нет")
    # Снимок текущего состояния перед восстановлением — единственный
    # слот "до отката", не через daily_backup() (та привязана к
    # календарной дате и сегодня наверняка уже отработала), чтобы
    # неверно выбранную дату можно было тут же отменить.
    safety = root / "_before_restore"
    shutil.rmtree(safety, ignore_errors=True)
    safety.mkdir(parents=True)
    restored = []
    for name in BACKUP_FILES:
        current = ctx.output_folder / name
        if current.exists():
            shutil.copy2(current, safety / current.name)
        backed_up = source / Path(name).name
        if backed_up.exists():
            current.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(backed_up, current)
            restored.append(name)
    return {"restored": restored}


@app.post("/api/daemon/start")
def start_daemon(ctx: AppContext = Depends(get_ctx)) -> dict:
    if ctx.scheduler_thread is not None and ctx.scheduler_thread.is_alive():
        return {"running": True}
    stop_event = threading.Event()
    ctx.scheduler = Scheduler(
        SCHEDULER_SOURCES,
        ctx.config,
        ctx.llm_api_key,
        ctx.output_folder,
        stop_event=stop_event,
    )
    ctx.scheduler_thread = threading.Thread(
        target=ctx.scheduler.run_forever, daemon=True
    )
    ctx.scheduler_thread.start()
    ctx.daemon_started_at = datetime.now(timezone.utc).isoformat()
    return {"running": True}


@app.post("/api/daemon/stop")
def stop_daemon(ctx: AppContext = Depends(get_ctx)) -> dict:
    if ctx.scheduler is not None:
        ctx.scheduler.stop()
    if ctx.scheduler_thread is not None:
        ctx.scheduler_thread.join(timeout=5)
    ctx.scheduler = None
    ctx.scheduler_thread = None
    ctx.daemon_started_at = None
    return {"running": False}


@app.post("/api/daemon/pause")
def pause_daemon(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Пауза = планировщик продолжает тикать (run_forever жив), но
    due_sources() перестаёт отдавать источники — уже идущий ручной
    запуск (run-now) это не трогает, только новые плановые запуски."""
    if ctx.scheduler is None:
        raise HTTPException(409, "Daemon is not running.")
    ctx.scheduler.paused = True
    return {"paused": True}


@app.post("/api/daemon/resume")
def resume_daemon(ctx: AppContext = Depends(get_ctx)) -> dict:
    if ctx.scheduler is None:
        raise HTTPException(409, "Daemon is not running.")
    ctx.scheduler.paused = False
    return {"paused": False}


class RunNowRequest(BaseModel):
    sources: list[str]
    # Дашборд — кнопка "Тестовый прогон": форсирует dry-run для всех
    # выбранных площадок независимо от их auto_apply/auto_message в
    # work_preferences.yaml, ничего в самом файле не меняя (см.
    # run_selected_sources в main.py).
    dry_run: bool = False


@app.post("/api/run-now")
def post_run_now(body: RunNowRequest, ctx: AppContext = Depends(get_ctx)) -> dict:
    """Мультивыбор источников, как уже есть в CLI (меню "Search
    selected sources") — запускает выбранные источники один раз,
    сейчас, а не по расписанию демона. Переиспользует
    run_selected_sources() из main.py как есть."""
    if ctx.run_now_thread is not None and ctx.run_now_thread.is_alive():
        raise HTTPException(409, "A manual run is already in progress.")
    if not body.sources:
        raise HTTPException(400, "No sources selected.")
    unknown = [s for s in body.sources if s not in dict(ALL_SOURCES)]
    if unknown:
        raise HTTPException(400, f"Unknown source(s): {', '.join(unknown)}")

    stop_event = threading.Event()

    def _run() -> None:
        try:
            run_selected_sources(
                body.sources,
                ctx.config,
                ctx.llm_api_key,
                dry_run=body.dry_run,
                on_source_start=lambda name: setattr(
                    ctx, "run_now_current_source", name
                ),
                stop_event=stop_event,
            )
        finally:
            ctx.run_now_sources = []
            ctx.run_now_current_source = None
            ctx.run_now_stop_event = None

    ctx.run_now_sources = body.sources
    ctx.run_now_dry_run = body.dry_run
    ctx.run_now_stop_event = stop_event
    ctx.run_now_thread = threading.Thread(target=_run, daemon=True)
    ctx.run_now_thread.start()
    return {"started": True, "sources": body.sources, "dry_run": body.dry_run}


@app.post("/api/run-now/stop")
def post_run_now_stop(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Мягкий стоп: помечает stop_event, который search_and_apply_*
    проверяет между вакансиями (main.py), а run_selected_sources — между
    источниками. Текущая уже начатая заявка досылается, следующая не
    начинается — жёсткого прерывания посреди клика "Откликнуться" нет,
    чтобы не оставлять форму в неопределённом состоянии на площадке."""
    running = ctx.run_now_thread is not None and ctx.run_now_thread.is_alive()
    if running and ctx.run_now_stop_event is not None:
        ctx.run_now_stop_event.set()
    return {"stopping": running}


@app.get("/api/run-now/status")
def get_run_now_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    running = ctx.run_now_thread is not None and ctx.run_now_thread.is_alive()
    stopping = running and bool(
        ctx.run_now_stop_event is not None and ctx.run_now_stop_event.is_set()
    )
    return {
        "running": running,
        "sources": ctx.run_now_sources if running else [],
        "dry_run": ctx.run_now_dry_run if running else False,
        "current_source": ctx.run_now_current_source if running else None,
        "stopping": stopping,
    }


def _mail_status(ctx: AppContext) -> Optional[dict]:
    """Одно состояние отправки писем для строки «Сейчас» и карточки на
    Главной: active — отправляю, waiting — ждёт (вечер/выходные/лимит),
    stopped — нужны вы (пароль Gmail, волна возвратов). None — рассылка
    не включена."""
    campaigns = CampaignStore(ctx.output_folder).all()
    sending = [
        (cid, c)
        for cid, c in campaigns.items()
        if c.get("sending") and any(i["status"] == "draft" for i in c["items"].values())
    ]
    if not sending:
        return None
    plan = mail_guard.plan(ctx.config, ctx.output_folder)
    sent = [
        (i.get("sent_at"), i.get("company") or e)
        for c in campaigns.values()
        for e, i in c["items"].items()
        if i.get("sent_at")
    ]
    last = max(sent) if sent else None
    waiting = sum(
        1 for _, c in sending for i in c["items"].values() if i["status"] == "draft"
    )
    base = {
        "campaign": sending[0][0],
        "sent_today": plan["sent_today"],
        "limit": plan["limit"],
        "waiting": waiting,
        "last": {"at": last[0], "company": last[1]} if last else None,
    }
    error = next((c["error"] for _, c in sending if c.get("error")), "")
    if error:
        return {
            **base,
            "state": "stopped",
            "text": f"Отправка остановлена: {error}",
            "goto": "settings-outreach",
        }
    if plan["bounce_stopped"]:
        return {
            **base,
            "state": "stopped",
            "text": f"Отправка остановлена: {plan['reason']}. Проверьте "
            "адреса в Базе",
            "goto": "contacts",
        }
    job = next(
        (CampaignJob.RUNNING[cid] for cid, _ in sending if cid in CampaignJob.RUNNING),
        None,
    )
    if job is not None and job.kind == "send":
        progress = CampaignJob.progress(job.campaign_id) or {}
        minutes = round(progress.get("next_in", 0) / 60)
        return {
            **base,
            "state": "active",
            "goto": "outreach",
            # «из» — сколько реально уйдёт сегодня: лимит, если писем
            # больше, иначе отправленные + оставшиеся (а не «0 из 50» при 8).
            "text": f"Отправляю письма: {plan['sent_today']} из "
            f"{min(plan['limit'], plan['sent_today'] + waiting)} сегодня"
            + (f" · следующее через ~{minutes} мин" if minutes else ""),
        }
    reason = plan["reason"] or "продолжу в ближайшие минуты"
    return {
        **base,
        "state": "waiting",
        "goto": "outreach",
        "text": f"Рассылка ждёт ({waiting}): {reason[0].lower() + reason[1:]}",
    }


@app.get("/api/activity")
def get_activity(ctx: AppContext = Depends(get_ctx)) -> list[dict]:
    """Что бот делает прямо сейчас — для индикатора в меню (лёгкий опрос,
    без чтения базы): рассылки, разбор файла, «Запустить сейчас»."""
    items = []
    mail = _mail_status(ctx)
    if mail:
        items.append(
            {
                "text": mail["text"],
                "state": mail["state"],
                "view": "outreach",
                "goto": mail["goto"],
                "done": 0,
                "total": 0,
            }
        )
    campaigns = CampaignStore(ctx.output_folder).all()
    kind_text = {
        "prepare": "Пишу письма",
        "send": "Отправляю письма",
        "followups": "Отправляю напоминания",
    }
    for cid, job in list(CampaignJob.RUNNING.items()):
        if mail and job.kind == "send":
            continue  # уже в строке состояния отправки
        name = (campaigns.get(cid) or {}).get("name", "")
        items.append(
            {
                "text": f"{kind_text.get(job.kind, job.kind)} — {name}",
                "done": job.done,
                "total": len(job.emails),
                "view": "outreach",
            }
        )
    for imp in IMPORT_JOBS.values():
        if imp["state"] == "running":
            items.append(
                {
                    "text": f"Разбираю {imp['filename']}",
                    "done": imp["done"],
                    "total": imp["total"],
                    "view": "contacts",
                }
            )
    if (
        ctx.run_now_thread is not None
        and ctx.run_now_thread.is_alive()
        and ctx.run_now_current_source
    ):
        items.append(
            {
                "text": "Проверяю площадку",
                "source": ctx.run_now_current_source,
                "done": 0,
                "total": 0,
                "view": "overview",
            }
        )
    return items


@app.get("/api/notifications")
def get_notifications(limit: int = 100, ctx: AppContext = Depends(get_ctx)) -> dict:
    """История уведомлений (колокольчик): что бот сообщал и куда это ушло —
    в Telegram, в утреннюю сводку или только сюда (бот не подключён или
    этот вид уведомлений выключен)."""
    from src.job_sources.telegram_notify import notification_history

    return {"items": notification_history(ctx.output_folder, max(1, min(300, limit)))}


@app.post("/api/notifications/test")
def post_test_notification(ctx: AppContext = Depends(get_ctx)) -> dict:
    """В отличие от main.notify() (best-effort, глотает ошибки) — эта
    ручка нужна, чтобы пользователь сразу узнал, настроен ли бот
    правильно, а не по факту первого реального события."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    notifications = secrets.get("notifications") or {}
    bot_token = notifications.get("telegram_bot_token")
    chat_id = notifications.get("telegram_chat_id")
    if not bot_token or not chat_id:
        raise HTTPException(
            400,
            "Бот уведомлений не подключён — Настройки → «Уведомления».",
        )
    try:
        send_notification(bot_token, chat_id, "CrossJob-AI: тестовое уведомление.")
    except Exception as e:
        raise HTTPException(502, f"Не удалось отправить: {e}")
    return {"sent": True}


class TelegramTokenUpdate(BaseModel):
    bot_token: str


@app.post("/api/settings/telegram/token")
def post_telegram_token(
    body: TelegramTokenUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Сохраняет только bot_token и проверяет его через getMe — chat_id
    достаётся отдельным шагом (POST .../connect), автоматически, без
    похода в браузер за getUpdates вручную."""
    token = body.bot_token.strip()
    if not token:
        raise HTTPException(400, "bot_token must not be empty")
    try:
        username = get_bot_username(token)
    except Exception as e:
        raise HTTPException(400, f"Неверный токен бота: {e}")
    set_source_field(
        ctx.secrets_file,
        "notifications",
        "telegram_bot_token",
        token,
        quote=True,
    )
    return {
        "username": username,
        "connect_url": f"https://t.me/{username}?start=connect",
    }


@app.post("/api/settings/telegram/connect")
def post_telegram_connect(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Запускает фоновый поллинг getUpdates в ожидании /start от
    пользователя (см. wait_for_start) — пишет chat_id и шлёт
    приветствие сам, без ручного копипаста id из JSON."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    bot_token = (secrets.get("notifications") or {}).get("telegram_bot_token")
    if not bot_token:
        raise HTTPException(400, "Сначала сохраните bot_token.")
    if (
        ctx.telegram_connect_thread is not None
        and ctx.telegram_connect_thread.is_alive()
    ):
        return ctx.telegram_connect_status

    ctx.telegram_connect_status = {"status": "waiting"}

    def _poll() -> None:
        chat_id = wait_for_start(bot_token, timeout_seconds=180)
        if chat_id is None:
            ctx.telegram_connect_status = {"status": "timeout"}
            return
        set_source_field(
            ctx.secrets_file,
            "notifications",
            "telegram_chat_id",
            chat_id,
            quote=True,
        )
        try:
            send_notification(
                bot_token,
                chat_id,
                "✅ CrossJob-AI подключён! Сюда будут приходить уведомления "
                "о статусе площадок, лимитах и подтверждения нестандартных "
                "анкет.\n\n" + _TELEGRAM_HELP_TEXT,
            )
        except Exception:
            pass
        ctx.telegram_connect_status = {
            "status": "connected",
            "chat_id": chat_id,
        }

    ctx.telegram_connect_thread = threading.Thread(target=_poll, daemon=True)
    ctx.telegram_connect_thread.start()
    return ctx.telegram_connect_status


@app.get("/api/settings/telegram/connect/status")
def get_telegram_connect_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    # idle (свежий процесс, ещё не запускали /connect в этом сеансе)
    # не значит "не подключено" — secrets.yaml мог быть настроен в
    # прошлом запуске приложения; проверяем файл, чтобы UI сразу
    # показал "подключено", а не заставлял проходить шаги заново.
    if ctx.telegram_connect_status.get("status") == "idle":
        secrets = ConfigValidator.load_yaml(ctx.secrets_file)
        notifications = secrets.get("notifications") or {}
        chat_id = notifications.get("telegram_chat_id")
        if notifications.get("telegram_bot_token") and chat_id:
            return {"status": "connected", "chat_id": chat_id}
    return ctx.telegram_connect_status


@app.post("/api/settings/telegram/connect-group")
def post_telegram_connect_group(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Как /connect, но для группы с Темами — открывается через
    ?startgroup= deep-link (нативный выбор группы у пользователя, без
    ручного инвайта), детектится через my_chat_member (см.
    wait_for_group_added). chat_id группы заменяет прежний (личный
    чат с ботом), т.к. вся эта настройка — переезд уведомлений в
    группу с темами, не дополнение к личке."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    bot_token = (secrets.get("notifications") or {}).get("telegram_bot_token")
    if not bot_token:
        raise HTTPException(400, "Сначала сохраните bot_token.")
    if (
        ctx.telegram_group_connect_thread is not None
        and ctx.telegram_group_connect_thread.is_alive()
    ):
        return ctx.telegram_group_connect_status
    try:
        username = get_bot_username(bot_token)
    except Exception as e:
        raise HTTPException(400, f"Неверный токен бота: {e}")

    ctx.telegram_group_connect_status = {
        "status": "waiting",
        "username": username,
    }

    def _poll() -> None:
        chat_id = wait_for_group_added(bot_token, timeout_seconds=180)
        if chat_id is None:
            ctx.telegram_group_connect_status = {"status": "timeout"}
            return
        set_source_field(
            ctx.secrets_file,
            "notifications",
            "telegram_chat_id",
            chat_id,
            quote=True,
        )
        try:
            send_notification(
                bot_token,
                chat_id,
                "✅ CrossJob-AI подключён к этой группе!\n\n"
                "Осталось два шага вручную (Telegram Bot API не может "
                "сделать их сам за вас):\n"
                "1. Включите «Темы» в настройках группы.\n"
                "2. Сделайте CrossJob-AI администратором с правом "
                "«Управление темами».\n\n"
                "После этого бот сам создаст темы по площадкам "
                "(Avito, HeadHunter, Ошибки, Ответы HR и т.д.) и "
                "будет раскладывать уведомления по ним. Подробности — "
                "в GUIDE.md.",
            )
        except Exception:
            pass
        ctx.telegram_group_connect_status = {
            "status": "connected",
            "chat_id": chat_id,
        }

    ctx.telegram_group_connect_thread = threading.Thread(target=_poll, daemon=True)
    ctx.telegram_group_connect_thread.start()
    return ctx.telegram_group_connect_status


@app.get("/api/settings/telegram/connect-group/status")
def get_telegram_connect_group_status(
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    return ctx.telegram_group_connect_status


@app.post("/api/resume/refresh-plain-text")
def post_refresh_plain_text_resume(
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """plain_text_resume.yaml генерируется из resume.pdf один раз и
    дальше переиспользуется (ensure_plain_text_resume) — если
    пользователь заменил resume.pdf, кэш иначе остаётся старым.
    Один LLM-вызов (не Selenium) — достаточно быстрый, чтобы не
    заводить фоновый поток/поллинг, как у /api/generate/*."""
    try:
        path = _refresh_plain_text(ctx.config, ctx.llm_api_key)
    except FileNotFoundError as e:
        raise HTTPException(400, str(e))
    return {"refreshed": True, "path": str(path)}


@app.get("/api/generate/styles")
def get_generate_styles() -> list[str]:
    return list(StyleManager().get_styles().keys())


@app.get("/api/generate/styles/ats-report")
def get_generate_styles_ats_report() -> dict[str, list[str]]:
    """Риски ATS по каждому стилю (пустой список — риск не найден),
    см. StyleManager.get_ats_report()/analyze_ats_risks — статическая
    проверка CSS-шаблона, не требует реальной генерации PDF."""
    return StyleManager().get_ats_report()


class GenerateRequest(BaseModel):
    style_name: Optional[str] = None
    job_url: Optional[str] = None


_GENERATORS = {
    "resume": lambda ctx, body: _create_resume_pdf(
        ctx.config, ctx.llm_api_key, style_name=body.style_name
    ),
    "resume-tailored": lambda ctx, body: _create_resume_tailored(
        ctx.config,
        ctx.llm_api_key,
        style_name=body.style_name,
        job_url=body.job_url,
    ),
    "cover-letter": lambda ctx, body: _create_cover_letter(
        ctx.config,
        ctx.llm_api_key,
        style_name=body.style_name,
        job_url=body.job_url,
    ),
    "resume-audit": lambda ctx, body: _create_resume_audit(
        ctx.config,
        ctx.llm_api_key,
        job_url=body.job_url or "",
    ),
}
# resume-audit возвращает dict (текст 3 шагов аудита), а не путь к PDF —
# единственный генератор, для которого /api/generate/download не имеет
# смысла; сам /api/generate/{kind}+status ниже это отличие не знает,
# просто кладёт "result" вместо "path" в ctx.generate_result.
_TEXT_RESULT_GENERATORS = {"resume-audit"}


@app.post("/api/generate/{kind}")
def post_generate(
    kind: str, body: GenerateRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Резюме/сопроводительное под конкретную вакансию — тот же
    ResumeFacade+Selenium, что и в консольном меню (Generate Resume /
    Generate Resume Tailored / Generate Tailored Cover Letter), но
    вызывается с явными style_name/job_url вместо inquirer-промптов,
    т.к. дашборд не может отвечать на вопросы в терминале. Рендер PDF
    через Selenium небыстрый — гоняем в фоновом потоке, как run-now."""
    if kind not in _GENERATORS:
        raise HTTPException(404, f"Unknown generator: {kind}")
    # Аудит без ссылки — общая проверка под ваши должности из «Что ищу».
    if kind in ("resume-tailored", "cover-letter") and not body.job_url:
        raise HTTPException(400, "job_url is required for this generator.")
    if ctx.generate_thread is not None and ctx.generate_thread.is_alive():
        raise HTTPException(409, "A generation is already in progress.")

    def _run() -> None:
        try:
            output = _GENERATORS[kind](ctx, body)
            if kind in _TEXT_RESULT_GENERATORS:
                ctx.generate_result = {"ready": True, "result": output}
            else:
                ctx.generate_result = {"ready": True, "path": str(output)}
        except Exception as e:
            ctx.generate_result = {"ready": True, "error": str(e)}

    ctx.generate_result = {}
    ctx.generate_thread = threading.Thread(target=_run, daemon=True)
    ctx.generate_thread.start()
    return {"started": True, "kind": kind}


@app.get("/api/generate/status")
def get_generate_status(ctx: AppContext = Depends(get_ctx)) -> dict:
    running = ctx.generate_thread is not None and ctx.generate_thread.is_alive()
    return {"running": running, **ctx.generate_result}


@app.get("/api/generate/download")
def get_generate_download(ctx: AppContext = Depends(get_ctx)) -> FileResponse:
    path = ctx.generate_result.get("path")
    if not path or not Path(path).exists():
        raise HTTPException(404, "No generated file available.")
    return FileResponse(path, filename=Path(path).name)


# kind="primary" — HeadHunter/geekjob/GetMatch/Хабр Карьера/Telegram
# (RESUME_PDF). kind="linkedin" — LinkedIn/Wellfound/Himalayas,
# опционально (RESUME_PDF_LINKEDIN, см. main.py) — без него эти три
# площадки сами откатываются на resume.pdf.
_RESUME_UPLOAD_FILENAME = {
    "primary": RESUME_PDF,
    "linkedin": RESUME_PDF_LINKEDIN,
}


@app.get("/api/resumes")
def get_resumes(ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Мои резюме»: основное, для международных площадок и дополнительные —
    есть ли файл, размер, когда обновлён."""

    def info(path: Path) -> dict:
        if not path.exists():
            return {"exists": False}
        stat = path.stat()
        return {
            "exists": True,
            "name": path.name,
            "size": stat.st_size,
            "updated_at": datetime.fromtimestamp(stat.st_mtime)
            .astimezone()
            .isoformat(),
        }

    data_folder: Path = ctx.config["dataFolder"]
    return {
        "primary": info(data_folder / RESUME_PDF),
        "linkedin": info(data_folder / RESUME_PDF_LINKEDIN),
        "extra": [
            info(data_folder / TELEGRAM_FOLDER / r["name"])
            for r in _telegram_resume_list(ctx)
        ],
        **_resume_routing_view(ctx),
    }


def _resume_routing_view(ctx: AppContext) -> dict:
    routing = {}
    for key in ROUTE_KEYS:
        channel, language = key.split("_", 1)
        routing[key] = resume_relative_name(
            ctx.config,
            resolve_resume(ctx.config, cast(ResumeChannel, channel), language == "ru"),
        )
    return {"routing": routing, "available": available_resumes(ctx.config)}


class ResumeRoutingUpdate(BaseModel):
    email_ru: str
    email_en: str
    telegram_ru: str
    telegram_en: str


@app.put("/api/resumes/routing")
def put_resume_routing(
    body: ResumeRoutingUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    values = body.model_dump()
    for key in ROUTE_KEYS:
        if resolve_resume_name(ctx.config, values[key]) is None:
            raise HTTPException(400, f"Недоступный PDF для {key}")
    for key in ROUTE_KEYS:
        set_source_field(
            ctx.config_file,
            "resume_routing",
            key,
            values[key],
            quote=True,
        )
    ctx.reload_config()
    return _resume_routing_view(ctx)


@app.post("/api/resume/upload")
async def post_resume_upload(
    kind: str,
    file: UploadFile = File(...),
    ctx: AppContext = Depends(get_ctx),
) -> dict:
    """Кнопка загрузки резюме в дашборде — заменяет ручное копирование
    PDF в data_folder через Finder/Проводник."""
    filename = _RESUME_UPLOAD_FILENAME.get(kind)
    if filename is None:
        raise HTTPException(400, "kind must be 'primary' or 'linkedin'")
    content = await file.read()
    if not content.startswith(b"%PDF-"):
        raise HTTPException(400, "Файл не похож на PDF.")
    (ctx.config["dataFolder"] / filename).write_bytes(content)
    return {"filename": filename, "size": len(content)}


_hh = HHSession()


class HHLoginRequest(BaseModel):
    username: str


class HHAnswerRequest(BaseModel):
    value: str


class HHSearchRequest(BaseModel):
    resume_id: str = ""
    queries: list[str] = []
    salary: Optional[int] = None
    only_with_salary: bool = False
    fmt: list[str] = []
    emp: str = ""
    stop: list[str] = []
    city: list[str] = []
    city_any: bool = False
    reloc: list[str] = []
    excl: list[str] = []
    accr: bool = False
    mode: str = "normal"
    rules: list[str] = []
    rule_text: str = ""
    letter_always: bool = False
    letter_mode: Literal["ai", "own"] = "ai"
    letter_tone: str = "natural"
    letter_contacts: str = Field("", max_length=300)
    letter_prompt: str = Field("", max_length=8000)
    letter_own: str = Field("", max_length=5000)
    letter_notes: str = Field("", max_length=2000)
    letter_links: str = Field("", max_length=3000)
    industry: str = Field("", max_length=500)
    metro: str = Field("", max_length=500)
    email_employer: bool = False
    send: bool = False
    limit: int = Field(10, ge=1, le=200)
    careful: bool = False
    experience: str = Field("", pattern=r"^[a-zA-Z0-9]*$")
    period: int = Field(0, ge=0, le=30)
    # флаги apply-vacancies модуля: --search-field name, --skip-tests,
    # --label (справочник hh vacancy_label), --order-by
    title_only: bool = False
    skip_tests: bool = False
    labels: list[
        Literal[
            "not_from_agency",
            "low_performance",
            "with_address",
            "accept_labor_contract",
            "internship",
        ]
    ] = []
    order_by: Literal["", "relevance", "publication_time", "salary_desc"] = ""


def _hh_news(text: str) -> None:
    """Новость от работодателя: на рабочий стол и в вашего бота, если он есть."""
    hh_journal.desktop_notify("CrossJob: ответ работодателя", text)
    notify_from_secrets(get_ctx().config, text, "Ответы HR")


@app.get("/api/hh/skipped")
def get_hh_skipped(days: int = 1) -> list[dict]:
    return hh_journal.skipped(_data_folder / "hh", min(max(days, 1), 30))


@app.get("/api/hh/applied-companies")
def get_hh_applied_companies(ctx: AppContext = Depends(get_ctx)) -> list[str]:
    rows = ctx.applied_log.find_by_company("")
    return sorted({r["company"] for r in rows if r["status"] == "applied"})


class HHSchedule(BaseModel):
    notify: bool = False
    apply: bool = False
    bump: bool = False
    reply: bool = False
    per_day: int = Field(30, ge=1, le=200)
    days: list[int] = Field([0, 1, 2, 3, 4, 5, 6], max_length=7)
    hours: list[int] = Field(list(hh_schedule.SLOTS), min_length=1, max_length=24)
    params: HHSearchRequest = HHSearchRequest()
    chat_farewell: str = Field("", max_length=300)
    chat_bump: str = Field("", max_length=1000)

    @field_validator("days", "hours")
    @classmethod
    def _in_range(cls, v: list[int], info) -> list[int]:
        top = 7 if info.field_name == "days" else 24
        if any(not 0 <= x < top for x in v):
            raise ValueError("вне диапазона")
        return sorted(set(v))


@app.get("/api/hh/schedule")
def get_hh_schedule() -> dict:
    return hh_schedule.load(_data_folder / "hh")


@app.post("/api/hh/schedule")
def post_hh_schedule(body: HHSchedule) -> dict:
    folder = _data_folder / "hh"
    if body.reply and not hh_ai.load(folder):
        raise HTTPException(400, "Для автоответа подключите нейросеть")
    # отметки о прошлых запусках сохраняются
    data = {**hh_schedule.load(folder), **body.model_dump()}
    hh_schedule.save(folder, data)
    if hh_ai.load(folder):
        hh_ai.set_chat_texts(folder, body.chat_farewell, body.chat_bump)
    return data


class HHAIRequest(BaseModel):
    api_key: str = ""
    model: str = ""
    provider: Literal["claude", "openai", "gemini", "groq"] = "gemini"
    proxy: str = Field("", pattern=r"^$|^(https?|socks5h?)://\S+$", max_length=300)


@app.get("/api/hh/ai")
def get_hh_ai() -> dict:
    config = hh_ai.load(_data_folder / "hh")
    return {
        "configured": bool(config),
        "model": config.get("model", hh_ai.MODEL),
        "provider": hh_ai.provider(config),
        "proxy": config.get("proxy_url", ""),
        "letter_prompt": hh_ai.LETTER_PROMPT,
    }


@app.post("/api/hh/ai")
def post_hh_ai(body: HHAIRequest) -> dict:
    try:
        hh_ai.save(
            _data_folder / "hh",
            body.api_key.strip(),
            body.model.strip(),
            body.provider,
            body.proxy,
        )
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return get_hh_ai()


class HHRunRequest(BaseModel):
    name: str
    args: dict[str, Any] = {}
    common: dict[str, Any] = {}
    confirm: bool = False


_HH_READ_ONLY = ("whoami", "list-resumes", "log")


@app.get("/api/hh/commands")
def get_hh_commands() -> dict:
    try:
        return query_worker(_data_folder / "hh", "schema")
    except (ValueError, subprocess.TimeoutExpired) as e:
        raise HTTPException(502, str(e)) from e


@app.post("/api/hh/run")
def post_hh_run(body: HHRunRequest) -> dict:
    """Всё, что что-то меняет, запускается только с confirm=true."""
    names = [c["name"] for c in get_hh_commands()["commands"]]
    if body.name not in names:
        raise HTTPException(400, "Нет такой команды")
    safe = body.name in _HH_READ_ONLY and not body.args.get("clear")
    if not (safe or body.confirm):
        raise HTTPException(400, "Нужно подтверждение")
    _hh.run(_data_folder / "hh", body.model_dump())
    return get_hh_status(0)


class HHChatRequest(BaseModel):
    action: Literal[
        "list",
        "open",
        "draft",
        "send",
        "leave",
        "stats",
        "roast",
        "questions",
        "rewrite",
        "autofill",
        "preview",
        "prep",
        "quiz",
        "check",
        "report",
        "market",
    ]
    chat_id: int = 0
    resume_id: str = Field("", pattern=r"^[0-9a-f]*$")
    text: str = Field("", max_length=4000)
    cursor: str = ""
    params: Optional[HHSearchRequest] = None
    vacancy: str = Field("", pattern=r"^\d{0,15}$")


class HHStage(BaseModel):
    chat_id: int
    stage: Literal["", "test_task", "interview", "offer", "rejected"] = ""
    when: str = Field("", pattern=r"^(\d{4}-\d\d-\d\dT\d\d:\d\d)?$")


@app.get("/api/hh/stages")
def get_hh_stages() -> dict:
    return hh_interview.stages(_data_folder / "hh")


@app.post("/api/hh/stages")
def post_hh_stage(body: HHStage) -> dict:
    hh_interview.set_stage(
        _data_folder / "hh", str(body.chat_id), body.stage, body.when
    )
    return get_hh_stages()


@app.get("/api/hh/ics")
def get_hh_ics(start: str, title: str, chat_id: int) -> Response:
    try:
        moment = datetime.fromisoformat(start).astimezone()
    except ValueError:
        raise HTTPException(400, "Неверная дата")
    link = f"https://hh.ru/chat/{chat_id}"
    return Response(
        build_ics(moment, title[:200], link, link, 60),
        media_type="text/calendar",
        headers={"Content-Disposition": 'attachment; filename="interview.ics"'},
    )


@app.get("/api/hh/profile")
def get_hh_profile() -> dict:
    return {
        "fields": hh_ai.PROFILE,
        "values": hh_ai.load_profile(_data_folder / "hh"),
    }


@app.post("/api/hh/profile")
def post_hh_profile(body: dict[str, str]) -> dict:
    hh_ai.save_profile(_data_folder / "hh", body)
    return get_hh_profile()


@app.post("/api/hh/chat")
def post_hh_chat(body: HHChatRequest) -> Any:
    if (
        body.action
        not in (
            "list",
            "stats",
            "roast",
            "questions",
            "rewrite",
            "autofill",
            "preview",
            "prep",
            "quiz",
            "check",
            "report",
            "market",
        )
        and not body.chat_id
    ):
        raise HTTPException(400, "Не выбран чат")
    if body.action == "preview" and not body.text.isdigit():
        raise HTTPException(400, "Нужна ссылка на вакансию hh.ru")
    if body.action == "send" and not body.text.strip():
        raise HTTPException(400, "Пустое сообщение")
    return _query_hh("chat", body.model_dump_json())


@app.get("/api/hh/status")
def get_hh_status(since: int = 0) -> dict:
    return _hh.status(_data_folder / "hh", since)


@app.post("/api/hh/login")
def post_hh_login(body: HHLoginRequest) -> dict:
    try:
        _hh.login(_data_folder / "hh", body.username)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return get_hh_status(0)


@app.post("/api/hh/search")
def post_hh_search(body: HHSearchRequest) -> dict:
    """Отбор вакансий; настоящие отклики — только с send=true."""
    try:
        _hh.search(_data_folder / "hh", body.model_dump())
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return get_hh_status(0)


def _query_hh(command: str, value: str = "") -> Any:
    if not (_data_folder / "hh" / "resumes.json").exists():
        raise HTTPException(400, "Сначала подключите hh")
    try:
        return query_worker(_data_folder / "hh", command, value)
    except (ValueError, subprocess.TimeoutExpired) as e:
        raise HTTPException(502, str(e)) from e


@app.get("/api/hh/areas")
def get_hh_areas() -> list[str]:
    return _query_hh("areas")


@app.post("/api/hh/counts")
def post_hh_counts(body: HHSearchRequest) -> dict:
    return _query_hh("counts", body.model_dump_json())


@app.post("/api/hh/answer")
def post_hh_answer(body: HHAnswerRequest) -> dict:
    try:
        _hh.answer(body.value)
    except (ValueError, OSError) as e:
        raise HTTPException(409, str(e)) from e
    return get_hh_status(0)


@app.post("/api/hh/cancel")
def post_hh_cancel() -> dict:
    _hh.cancel()
    return get_hh_status(0)


if STATIC_DIR.exists():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
