"""Мастер первого запуска в терминале."""

from pathlib import Path

import inquirer

from backend.core.data_folder import bootstrap_data_folder


def run_setup_wizard(data_folder: Path) -> bool:
    """Гостевой мастер первого запуска — вызывается из cli/app.py, когда
    data_folder или secrets.yaml ещё не существуют. Спрашивает только
    критичный минимум (llm_api_key для OpenAI) — площадки/резюме/
    переключение на другого LLM-провайдера (правка LLM_MODEL_TYPE в
    backend/core/config.py) пользователь заполняет вручную по docs/GUIDE.md:
    полный визард под все 8 площадок сразу и программная правка
    config.py — избыточны для одного захода и рискованны (Python-
    файл, не YAML). Возвращает False, если пользователь отказался —
    тогда запуск останавливается, не пытаясь продолжить с неполным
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
        "LLM_MODEL_TYPE/LLM_MODEL в backend/core/config.py\n"
    )
    return True
