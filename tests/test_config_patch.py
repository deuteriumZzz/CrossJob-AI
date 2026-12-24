import tempfile
from pathlib import Path

import pytest
import yaml

from backend.core.config_editor import (
    ConfigWriteError,
    set_list_field,
    set_source_field,
    set_source_list_field,
    set_top_level_field,
    stage_config_updates,
    unset_source_field,
)


def test_set_source_field_updates_existing_value():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "positions:\n"
            "  - QA\n"
            "\n"
            "headhunter:\n"
            "  auto_apply: false\n"
            '  resume_id: "abc"\n'
            "\n"
            "getmatch:\n"
            "  auto_apply: false\n",
            encoding="utf-8",
        )

        set_source_field(config_file, "headhunter", "auto_apply", True)

        text = config_file.read_text(encoding="utf-8")
        lines = text.splitlines()
        hh_index = lines.index("headhunter:")
        assert lines[hh_index + 1] == "  auto_apply: true"
        # соседний блок и остальные поля не тронуты
        assert '  resume_id: "abc"' in text
        assert "getmatch:\n  auto_apply: false" in text


def test_set_source_field_adds_field_to_existing_block():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "headhunter:\n"
            "  auto_apply: false\n"
            "\n"
            "getmatch:\n"
            "  auto_apply: false\n",
            encoding="utf-8",
        )

        set_source_field(config_file, "headhunter", "interval_hours", 3)

        text = config_file.read_text(encoding="utf-8")
        hh_block = text.split("getmatch:")[0]
        assert "interval_hours: 3" in hh_block


def test_set_source_field_creates_block_if_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text("positions:\n  - QA\n", encoding="utf-8")

        set_source_field(config_file, "geekjob", "schedule_enabled", True)

        text = config_file.read_text(encoding="utf-8")
        assert "geekjob:" in text
        assert "schedule_enabled: true" in text


def test_unset_source_field_removes_existing_value():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "headhunter:\n"
            "  auto_apply: false\n"
            "  daily_application_limit: 40\n"
            "\n"
            "getmatch:\n"
            "  daily_application_limit: 12\n",
            encoding="utf-8",
        )

        unset_source_field(
            config_file, "headhunter", "daily_application_limit"
        )

        text = config_file.read_text(encoding="utf-8")
        hh_block = text.split("getmatch:")[0]
        assert "daily_application_limit" not in hh_block
        assert "auto_apply: false" in hh_block
        # соседний блок не тронут
        assert "getmatch:\n  daily_application_limit: 12" in text


def test_unset_source_field_noop_when_field_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        original = "headhunter:\n  auto_apply: false\n"
        config_file.write_text(original, encoding="utf-8")

        unset_source_field(
            config_file, "headhunter", "daily_application_limit"
        )

        assert config_file.read_text(encoding="utf-8") == original


def test_unset_source_field_noop_when_block_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        original = "positions:\n  - QA\n"
        config_file.write_text(original, encoding="utf-8")

        unset_source_field(config_file, "linkedin", "daily_application_limit")

        assert config_file.read_text(encoding="utf-8") == original


def test_set_top_level_field_updates_existing_value():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "secrets.yaml"
        config_file.write_text(
            "llm_api_key: 'old-key'\n\nheadhunter:\n  client_id: ''\n",
            encoding="utf-8",
        )

        set_top_level_field(config_file, "llm_api_key", "sk-new")

        text = config_file.read_text(encoding="utf-8")
        assert "llm_api_key: 'sk-new'" in text
        # остальной файл не тронут
        assert "headhunter:\n  client_id: ''" in text


def test_set_top_level_field_inserts_when_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "secrets.yaml"
        config_file.write_text(
            "headhunter:\n  client_id: ''\n", encoding="utf-8"
        )

        set_top_level_field(config_file, "llm_api_key", "sk-fresh")

        text = config_file.read_text(encoding="utf-8")
        assert text.splitlines()[0] == "llm_api_key: 'sk-fresh'"


def test_set_top_level_field_escapes_single_quotes():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "secrets.yaml"
        config_file.write_text("llm_api_key: ''\n", encoding="utf-8")

        set_top_level_field(config_file, "llm_api_key", "sk-o'brien")

        text = config_file.read_text(encoding="utf-8")
        assert "llm_api_key: 'sk-o''brien'" in text


def test_set_list_field_replaces_existing_list():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "positions:\n"
            "  - Software engineer\n"
            "\n"
            "locations:\n"
            "  - Germany\n",
            encoding="utf-8",
        )

        set_list_field(config_file, "positions", ["Backend developer"])

        text = config_file.read_text(encoding="utf-8")
        assert "Software engineer" not in text
        assert "  - 'Backend developer'" in text
        # соседний блок не тронут
        assert "locations:\n  - Germany" in text


def test_set_list_field_empty_list_writes_inline_brackets():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "company_blacklist:\n  - wayfair\n  - Crossover\n",
            encoding="utf-8",
        )

        set_list_field(config_file, "company_blacklist", [])

        text = config_file.read_text(encoding="utf-8")
        assert text.strip() == "company_blacklist: []"


def test_set_list_field_creates_block_if_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text("positions:\n  - QA\n", encoding="utf-8")

        set_list_field(config_file, "title_blacklist", ["intern"])

        text = config_file.read_text(encoding="utf-8")
        assert "title_blacklist:\n  - 'intern'" in text


def test_set_list_field_escapes_single_quotes():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text("positions:\n  - QA\n", encoding="utf-8")

        set_list_field(config_file, "positions", ["O'Brien Inc"])

        text = config_file.read_text(encoding="utf-8")
        assert "  - 'O''Brien Inc'" in text


def test_set_source_list_field_replaces_existing_nested_list():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "telegram:\n"
            "  channels:\n"
            "    - old_channel\n"
            "  messages_per_channel: 100\n"
            "\n"
            "linkedin:\n"
            "  auto_apply: false\n",
            encoding="utf-8",
        )

        set_source_list_field(
            config_file, "telegram", "channels", ["chan_one", "chan_two"]
        )

        text = config_file.read_text(encoding="utf-8")
        assert "old_channel" not in text
        assert "    - 'chan_one'" in text
        assert "    - 'chan_two'" in text
        # соседнее поле того же блока и другой блок не тронуты
        assert "  messages_per_channel: 100" in text
        assert "linkedin:\n  auto_apply: false" in text


def test_set_source_list_field_creates_key_if_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "telegram:\n  messages_per_channel: 100\n", encoding="utf-8"
        )

        set_source_list_field(config_file, "telegram", "channels", ["c1"])

        text = config_file.read_text(encoding="utf-8")
        assert "channels:\n    - 'c1'" in text
        assert "messages_per_channel: 100" in text


def test_set_source_list_field_creates_block_if_missing():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text("positions:\n  - QA\n", encoding="utf-8")

        set_source_list_field(config_file, "telegram", "channels", ["c1"])

        text = config_file.read_text(encoding="utf-8")
        assert "telegram:\n  channels:\n    - 'c1'" in text


def test_set_source_field_replaces_folded_scalar_without_orphaning_body():
    """Сохранение Telegram-настроек не должно оставлять тело `>-`.

    `intro_message_template` в шаблонном work_preferences.yaml задан
    folded scalar-ом. Дашборд сохраняет его как однострочную строку;
    старый редактор заменял только заголовок и оставлял старые строки
    тела, из-за чего YAML становился невалидным.
    """
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "telegram:\n"
            "  channels:\n"
            "    - old_channel\n"
            "  intro_message_template: >-\n"
            "    Здравствуйте! Заинтересовала вакансия «{role}».\n"
            "    Расскажу подробнее о себе.\n"
            "  auto_message: false\n",
            encoding="utf-8",
        )

        set_source_field(
            config_file,
            "telegram",
            "intro_message_template",
            "Новое сообщение для {role}",
            quote=True,
        )

        parsed = yaml.safe_load(config_file.read_text(encoding="utf-8"))
        assert parsed["telegram"] == {
            "channels": ["old_channel"],
            "intro_message_template": "Новое сообщение для {role}",
            "auto_message": False,
        }


def test_set_source_field_replaces_wrapped_plain_scalar():
    """Живой случай: приветствие записано обычной строкой с переносом на
    следующую строку. Старый редактор оставлял продолжение «сиротой» —
    YAML ломался, и падало сохранение всего раздела (в том числе тумблер
    ИИ-проверки «это вакансия?»)."""
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        config_file.write_text(
            "telegram:\n"
            "  intro_message_template: Здравствуйте! Увидел вашу\n"
            "    вакансию «{role}».\n"
            "\n"
            "  llm_vacancy_filter: false\n",
            encoding="utf-8",
        )

        set_source_field(
            config_file,
            "telegram",
            "intro_message_template",
            "Новое сообщение для {role}",
            quote=True,
        )
        set_source_field(config_file, "telegram", "llm_vacancy_filter", True)

        parsed = yaml.safe_load(config_file.read_text(encoding="utf-8"))
        assert parsed["telegram"] == {
            "intro_message_template": "Новое сообщение для {role}",
            "llm_vacancy_filter": True,
        }


def test_settings_write_creates_backup_and_keeps_yaml_valid():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        original = (
            "telegram:\n"
            "  channels:\n"
            "    - old_channel\n"
            "  intro_message_template: >-\n"
            "    Старый шаблон.\n"
        )
        config_file.write_text(original, encoding="utf-8")

        set_source_list_field(
            config_file, "telegram", "channels", ["new_channel"]
        )

        assert (
            config_file.with_suffix(".yaml.bak").read_text(encoding="utf-8")
            == original
        )
        assert yaml.safe_load(config_file.read_text(encoding="utf-8")) == {
            "telegram": {
                "channels": ["new_channel"],
                "intro_message_template": "Старый шаблон.",
            }
        }


def test_invalid_update_leaves_config_and_backup_untouched():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        original = "telegram:\n  auto_message: false\n"
        config_file.write_text(original, encoding="utf-8")

        with pytest.raises(ConfigWriteError, match="valid YAML"):
            set_source_field(
                config_file,
                "telegram",
                "bad_value",
                "[not closed",
            )

        assert config_file.read_text(encoding="utf-8") == original
        assert not config_file.with_suffix(".yaml.bak").exists()


def test_staged_updates_commit_once_and_support_multiline_text():
    with tempfile.TemporaryDirectory() as tmp:
        config_file = Path(tmp) / "work_preferences.yaml"
        original = "telegram:\n  channels: []\n"
        config_file.write_text(original, encoding="utf-8")

        with stage_config_updates(config_file) as staged:
            set_source_list_field(
                staged, "telegram", "channels", ["new_channel"]
            )
            set_source_field(
                staged,
                "telegram",
                "intro_message_template",
                "Первая строка\nВторая строка",
                quote=True,
            )

        assert (
            config_file.with_suffix(".yaml.bak").read_text(encoding="utf-8")
            == original
        )
        assert yaml.safe_load(config_file.read_text(encoding="utf-8")) == {
            "telegram": {
                "channels": ["new_channel"],
                "intro_message_template": "Первая строка\nВторая строка",
            }
        }


def test_top_level_list_ignores_same_key_inside_a_block(tmp_path):
    from backend.core.config_editor import set_list_field

    config = tmp_path / "c.yaml"
    config.write_text("geekjob:\n  positions:\n    - 'Go'\n")
    set_list_field(config, "positions", ["Python"])
    assert yaml.safe_load(config.read_text()) == {
        "geekjob": {"positions": ["Go"]},
        "positions": ["Python"],
    }


def test_parallel_edits_do_not_lose_each_other(tmp_path):
    from concurrent.futures import ThreadPoolExecutor

    from backend.core.config_editor import set_source_field

    config = tmp_path / "c.yaml"
    config.write_text("limits:\n  a: 1\n")
    with ThreadPoolExecutor(8) as pool:
        list(
            pool.map(
                lambda i: set_source_field(config, "limits", f"k{i}", i),
                range(24),
            )
        )
    assert len(yaml.safe_load(config.read_text())["limits"]) == 25
