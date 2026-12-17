from src.hh_engine import ai_config, worker


def test_letters_own_text_and_ai_prompt(tmp_path):
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})

    ai_config.set_letters(tmp_path, {"letter_mode": "own", "letter_own": "Рост 100%"})
    config = ai_config._read(tmp_path)
    assert config["general"]["cover_letter"] == "Рост 100%%"
    assert config["openai"]["cover_letter"]["enabled"] is False

    ai_config.set_letters(tmp_path, {"letter_tone": "lively"})
    config = ai_config._read(tmp_path)
    assert "cover_letter" not in config["general"]
    assert "живой" in config["openai"]["cover_letter"]["system_prompt"]


def test_letter_always_forces_cover_letter():
    assert "--force-cover-letter" in worker._search_argv({"letter_always": True}, "")
    assert "--force-cover-letter" not in worker._search_argv({}, "")


def test_letter_context_has_texts_and_is_template_safe():
    text = ai_config.letter_context(
        "Рост 100%, слово {маяк}",
        {"title": "Dev", "experience": [{"description": "FastAPI"}]},
    )
    assert "FastAPI" in text and "100%%" in text and "(маяк)" in text
    assert "{" not in text
