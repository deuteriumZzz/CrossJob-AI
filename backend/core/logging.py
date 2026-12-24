import logging
import logging.handlers
import re
import sys

from loguru import logger
from selenium.webdriver.remote.remote_connection import (
    LOGGER as selenium_logger,
)

from backend.core.config import (
    LOG_LEVEL,
    LOG_SELENIUM_LEVEL,
    LOG_TO_CONSOLE,
    LOG_TO_FILE,
)
from backend.core.paths import app_home

# Токены лежат в адресе запросов (…/bot<id>:<токен>/…) и раньше
# попадали в журнал открытым текстом через INFO-логи httpx.
_TOKEN_RE = re.compile(r"\b(bot)?\d{6,12}:[A-Za-z0-9_-]{30,}")


def _mask_tokens(record) -> None:
    record["message"] = _TOKEN_RE.sub(
        lambda m: (m.group(1) or "") + "<скрыт>", record["message"]
    )


def remove_default_loggers():
    """Чистим обработчики стандартного logging. Лог-файл НЕ удаляем:
    раньше app.log стирался при каждом импорте (запуск бота, дашборда,
    тестов) — после падения и перезапуска причина пропадала вместе с
    логом. Размер и так ограничен ротацией (10 MB, хранение неделю)."""
    root_logger = logging.getLogger()
    if root_logger.hasHandlers():
        root_logger.handlers.clear()


def init_loguru_logger():
    """Файловый и консольный вывод включаются независимо друг от
    друга флагами LOG_TO_FILE/LOG_TO_CONSOLE — например, чтобы
    отключить вывод в консоль в CI, оставив файл."""

    log_file = app_home() / "log" / "app.log"
    log_file.parent.mkdir(parents=True, exist_ok=True)

    logger.remove()
    logger.configure(patcher=_mask_tokens)
    for noisy in ("httpx", "httpcore"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    # Файловый логгер добавляем, только если включён LOG_TO_FILE
    if LOG_TO_FILE:
        logger.add(
            log_file,
            level=LOG_LEVEL,
            rotation="10 MB",
            retention="1 week",
            compression="zip",
            format=(
                "<green>{time:YYYY-MM-DD HH:mm:ss.SSS}</green> | "
                "<level>{level: <8}</level> | "
                "<cyan>{name}</cyan>:<cyan>{function}</cyan>:"
                "<cyan>{line}</cyan> - <level>{message}</level>"
            ),
            backtrace=True,
            # diagnose=True includes local variables in exception traces;
            # scheduler parameters can contain API keys and other secrets.
            diagnose=False,
        )

    # Консольный логгер добавляем, только если включён LOG_TO_CONSOLE
    if LOG_TO_CONSOLE:
        logger.add(
            sys.stderr,
            level=LOG_LEVEL,
            format=(
                "<green>{time:YYYY-MM-DD HH:mm:ss.SSS}</green> | "
                "<level>{level: <8}</level> | "
                "<cyan>{name}</cyan>:<cyan>{function}</cyan>:"
                "<cyan>{line}</cyan> - <level>{message}</level>"
            ),
            backtrace=True,
            diagnose=False,
        )


def init_selenium_logger():
    """Selenium крайне многословен, поэтому его лог пишем в
    отдельный файл, не смешивая с логами приложения."""
    log_file = app_home() / "log" / "selenium.log"
    log_file.parent.mkdir(parents=True, exist_ok=True)

    selenium_logger.handlers.clear()

    selenium_logger.setLevel(LOG_SELENIUM_LEVEL)

    # Создаём файловый обработчик для логгера selenium
    file_handler = logging.handlers.TimedRotatingFileHandler(
        log_file, when="D", interval=1, backupCount=5
    )
    file_handler.setLevel(LOG_SELENIUM_LEVEL)

    # Задаём упрощённый формат записей для логгера selenium
    formatter = logging.Formatter("%(asctime)s - %(levelname)s - %(message)s")
    file_handler.setFormatter(formatter)

    # Подключаем файловый обработчик к логгеру selenium
    selenium_logger.addHandler(file_handler)


remove_default_loggers()
init_loguru_logger()
init_selenium_logger()
