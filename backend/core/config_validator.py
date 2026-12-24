"""Проверка config.yaml, secrets.yaml и папки с данными при старте."""

import re
from pathlib import Path
from typing import Optional, Tuple

import yaml

from backend.core.config import LLM_MODEL_TYPE
from backend.core.constants import (
    PLAIN_TEXT_RESUME_YAML,
    SECRETS_YAML,
    WORK_PREFERENCES_YAML,
)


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
        активный провайдер — см. ai/provider.get_active_provider())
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
