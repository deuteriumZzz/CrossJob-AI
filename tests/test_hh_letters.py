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


def test_own_prompt_is_style_on_top_of_factory_rules(tmp_path):
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    ai_config.set_letters(
        tmp_path,
        {
            "letter_tone": "business",
            "letter_prompt": "Пиши сдержанно, без восклицаний",
            "letter_notes": "упоминай Kubernetes",
        },
    )
    prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
    # заводские правила не затёрты своим промптом
    assert "Верни только текст письма." in prompt
    assert "Пиши сдержанно, без восклицаний" in prompt
    assert "Тон деловой." in prompt
    assert "упоминай Kubernetes" in prompt
    # порядок слоёв: правила → стиль → свой стиль → тон → пожелания
    assert (
        prompt.index("Верни только текст письма.")
        < prompt.index("Стиль — ")
        < prompt.index("Пиши сдержанно")
        < prompt.index("Тон деловой.")
        < prompt.index("упоминай Kubernetes")
    )


def test_default_letter_style_is_neutral_and_keeps_gaps_quiet(tmp_path):
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    ai_config.set_letters(tmp_path, {})
    prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
    assert ai_config.DEFAULT_LETTER_STYLE == "neutral"
    assert "Стиль — нейтральный" in prompt
    assert "О пробелах молчи" in prompt
    assert "Здравствуйте!" not in prompt


def test_memorable_style_asks_to_name_the_gap(tmp_path):
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    ai_config.set_letters(tmp_path, {"letter_style": "memorable"})
    prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
    assert "Стиль — запоминающийся" in prompt
    assert "назови его сам и переосмысли" in prompt
    # базовые правила и запрет на выдумки остаются
    assert "Верни только текст письма." in prompt
    assert "ничего не выдумывай" in prompt


def test_classic_style_allows_greeting_and_polite_close(tmp_path):
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    ai_config.set_letters(tmp_path, {"letter_style": "classic"})
    prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
    assert "«Здравствуйте!»" in prompt
    assert "вежливой готовностью обсудить" in prompt


def test_unknown_letter_style_falls_back_to_neutral(tmp_path):
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    ai_config.set_letters(tmp_path, {"letter_style": "что-то своё"})
    prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
    assert "Стиль — нейтральный" in prompt


def test_all_letter_styles_share_the_same_base_rules(tmp_path):
    """Стиль меняет структуру, но не отменяет запрет на выдумки и формат."""
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    for style in ai_config.LETTER_STYLES:
        ai_config.set_letters(tmp_path, {"letter_style": style})
        prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
        assert prompt.startswith(ai_config.LETTER_PROMPT)
        assert "Верни только текст письма." in prompt
        assert style in prompt or ai_config.LETTER_STYLES[style] in prompt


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


def test_hh_letters_get_the_same_human_rules_without_signature(tmp_path):
    """Правила «как человек» те же, что у остальных площадок; подпись на hh не нужна."""
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    ai_config.set_letters(tmp_path, {})
    prompt = ai_config._read(tmp_path)["openai"]["cover_letter"]["system_prompt"]
    assert "Пиши как живой человек" in prompt
    assert "подпись в письме уместны" not in prompt


def test_common_selection_rules_reach_hh_filter(tmp_path):
    """Свои правила из «Общих» (по строке) попадают в фильтр вакансий hh."""
    ai_config._write(tmp_path, {"openai": {"default": {"api_key": "x"}}})
    assert ai_config.set_rules(tmp_path, "Подходит?", {"common_rules": "без агентств\n\nне банки"})
    system = ai_config._read(tmp_path)["openai"]["vacancy_filter"]["system_prompt"]
    assert "- без агентств\n- не банки" in system
