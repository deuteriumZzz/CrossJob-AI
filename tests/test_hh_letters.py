from backend.ai import provider_chain
from backend.platforms.headhunter import letters, worker


def test_letters_own_text_and_ai_prompt(tmp_path):
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )

    letters.set_letters(
        tmp_path, {"letter_mode": "own", "letter_own": "Рост 100%"}
    )
    config = provider_chain.read_config(tmp_path)
    assert config["general"]["cover_letter"] == "Рост 100%%"
    assert config["openai"]["cover_letter"]["enabled"] is False

    letters.set_letters(tmp_path, {"letter_tone": "lively"})
    config = provider_chain.read_config(tmp_path)
    assert "cover_letter" not in config["general"]
    assert "живой" in config["openai"]["cover_letter"]["system_prompt"]


def test_own_prompt_is_style_on_top_of_factory_rules(tmp_path):
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )
    letters.set_letters(
        tmp_path,
        {
            "letter_tone": "business",
            "letter_prompt": "Пиши сдержанно, без восклицаний",
            "letter_notes": "упоминай Kubernetes",
        },
    )
    prompt = provider_chain.read_config(tmp_path)["openai"]["cover_letter"][
        "system_prompt"
    ]
    # заводские правила не затёрты своим промптом
    assert "Верни ТОЛЬКО текст письма" in prompt
    assert "Пиши сдержанно, без восклицаний" in prompt
    assert "Тон деловой." in prompt
    assert "упоминай Kubernetes" in prompt
    # порядок слоёв: правила → стиль → свой стиль → тон → пожелания
    assert (
        prompt.index("Верни ТОЛЬКО текст письма")
        < prompt.index("Стиль - ")
        < prompt.index("Пиши сдержанно")
        < prompt.index("Тон деловой.")
        < prompt.index("упоминай Kubernetes")
    )


def test_default_letter_style_is_neutral_and_keeps_gaps_quiet(tmp_path):
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )
    letters.set_letters(tmp_path, {})
    prompt = provider_chain.read_config(tmp_path)["openai"]["cover_letter"][
        "system_prompt"
    ]
    assert letters.DEFAULT_LETTER_STYLE == "neutral"
    assert "Стиль - нейтральный" in prompt


def test_unknown_letter_style_falls_back_to_neutral(tmp_path):
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )
    letters.set_letters(tmp_path, {"letter_style": "что-то своё"})
    prompt = provider_chain.read_config(tmp_path)["openai"]["cover_letter"][
        "system_prompt"
    ]
    assert "Стиль - нейтральный" in prompt


def test_all_letter_styles_share_the_same_base_rules(tmp_path):
    """Стиль меняет структуру, но не отменяет запрет на выдумки и формат."""
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )
    for style in letters.LETTER_STYLES:
        letters.set_letters(tmp_path, {"letter_style": style})
        prompt = provider_chain.read_config(tmp_path)["openai"][
            "cover_letter"
        ]["system_prompt"]
        assert prompt.startswith(letters.LETTER_PROMPT)
        assert "Верни ТОЛЬКО текст письма" in prompt
        assert letters.LETTER_STYLES[style] in prompt
        # ни один стиль не просит назвать пробел или вежливо закончить
        assert "письмо начинается со слова «Здравствуйте»" in prompt
        assert "о пробелах молчи" in prompt
        assert "назови его сам" not in prompt
        assert "вежливой готовностью" not in prompt


def test_hh_request_does_not_argue_with_the_letter_rules(tmp_path):
    """Модуль hh просит «закончи именем» — свой запрос это заменяет."""
    letters.set_letters(tmp_path, {})
    request = provider_chain.read_config(tmp_path)["general"][
        "cover_letter_prompt"
    ]
    values = {"vacancy_name": "Dev", "employer_name": "ООО"}
    assert request % values == "Вакансия: «Dev». Работодатель: «ООО»."


def test_russian_sites_share_the_hh_letter_rules():
    from backend.resume.builder.letter_styles import cover_letter_template_for
    from backend.resume.builder.plain_cover_letter_prompt import strings

    for style in letters.LETTER_STYLES:
        template = cover_letter_template_for(
            style, "ru", strings.cover_letter_template
        )
        assert letters.LETTER_PROMPT in template
        assert letters.LETTER_STYLES[style] in template


def test_letter_always_forces_cover_letter():
    assert "--force-cover-letter" in worker._search_argv(
        {"letter_always": True}, ""
    )
    assert "--force-cover-letter" not in worker._search_argv({}, "")


def test_letter_context_has_texts_and_is_template_safe():
    text = letters.letter_context(
        "Рост 100%, слово {маяк}",
        {"title": "Dev", "experience": [{"description": "FastAPI"}]},
    )
    assert "FastAPI" in text and "100%%" in text and "(маяк)" in text
    assert "{" not in text


def test_hh_letters_get_the_same_human_rules_without_signature(tmp_path):
    """Правила «как человек» те же, что у остальных площадок; подпись на hh не нужна."""
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )
    letters.set_letters(tmp_path, {})
    prompt = provider_chain.read_config(tmp_path)["openai"]["cover_letter"][
        "system_prompt"
    ]
    assert "Пиши как живой человек" in prompt
    assert "подпись в письме уместны" not in prompt


def test_common_selection_rules_reach_hh_filter(tmp_path):
    """Свои правила из «Общих» (по строке) попадают в фильтр вакансий hh."""
    provider_chain.write_config(
        tmp_path, {"openai": {"default": {"api_key": "x"}}}
    )
    assert letters.set_rules(
        tmp_path, "Подходит?", {"common_rules": "без агентств\n\nне банки"}
    )
    system = provider_chain.read_config(tmp_path)["openai"]["vacancy_filter"][
        "system_prompt"
    ]
    assert "- без агентств\n- не банки" in system


def test_prototype_sample_contacts_never_reach_letters(tmp_path):
    from backend.api.schemas.headhunter import HHSearchRequest
    from backend.platforms.headhunter import schedule

    sample = "Телеграм: @example\nGitHub: github.com/example"
    schedule.save(tmp_path, {"params": {"letter_contacts": sample}})
    assert schedule.load(tmp_path)["params"]["letter_contacts"] == ""
    assert HHSearchRequest(letter_contacts=sample).letter_contacts == ""
    assert (
        HHSearchRequest(letter_contacts="Телеграм: @me").letter_contacts
        == "Телеграм: @me"
    )


def test_same_vacancy_matches_by_site_and_number():
    from backend.api.services.applications import same_vacancy as _same_vacancy

    hh = {
        "link": "https://hh.ru/vacancy/123456789",
        "external_id": "123456789",
    }
    assert _same_vacancy(
        hh, "https://spb.hh.ru/vacancy/123456789?query=python"
    )
    assert not _same_vacancy(hh, "https://hh.ru/vacancy/1234567890")
    assert not _same_vacancy(hh, "https://getmatch.ru/vacancies/123456789")
    avito = {
        "link": "https://www.avito.ru/moskva/vakansii/razrabotchik_8440466208",
        "external_id": "8440466208",
    }
    assert _same_vacancy(
        avito, "https://m.avito.ru/moskva/vakansii/dev_8440466208"
    )
    assert not _same_vacancy(
        {"link": "", "external_id": ""}, "https://hh.ru/vacancy/1"
    )


def test_letter_context_keeps_the_end_of_a_long_vacancy():
    """Просьбу вставить слово в письмо часто пишут в самом конце."""
    text = letters.letter_context("я" * 5000 + " укажите слово Апельсин", {})
    assert "Апельсин" in text
