from backend.resume.builder.cover_letter_prompt.strings import (
    cover_letter_template,
)


def test_cover_letter_prompt_instructs_matching_job_language():
    """Резюме и вакансия могут быть на разных языках (например резюме
    на английском, вакансия на hh.ru на русском) — без явной
    инструкции LLM может ориентироваться на язык резюме и написать
    письмо не на том языке, на котором работодатель ждёт отклик."""
    assert "{job_description}" in cover_letter_template
    assert "{resume}" in cover_letter_template
    assert "SAME language as the Job Description" in cover_letter_template


def test_cover_letter_prompt_renders_without_error():
    rendered = cover_letter_template.format(
        job_description="Ищем Python-разработчика.", resume="Опыт: 5 лет."
    )
    assert "Ищем Python-разработчика." in rendered
    assert "Опыт: 5 лет." in rendered


def test_letter_style_override_renders_and_falls_back_to_memorable():
    from backend.resume.builder.letter_styles import cover_letter_template_for

    default_template = "memorable default {job_description} {resume}"

    # memorable — не подменяется, возвращается как есть.
    assert (
        cover_letter_template_for("memorable", "ru", default_template)
        == default_template
    )
    # Неизвестный стиль — тоже безопасный fallback на дефолтный шаблон.
    assert (
        cover_letter_template_for("bogus", "ru", default_template)
        == default_template
    )

    for style in ("neutral", "classic"):
        for language in ("ru", "en"):
            template = cover_letter_template_for(
                style, language, default_template
            )
            assert template != default_template
            rendered = template.format(
                job_description="Ищем Python-разработчика.",
                resume="Опыт: 5 лет.",
            )
            assert "Ищем Python-разработчика." in rendered
            assert "Опыт: 5 лет." in rendered


def test_cover_letter_style_setter_validates_and_defaults():
    from backend.resume import cover_letter as cl

    cl.set_cover_letter_options({"cover_letter_style": "classic"})
    assert cl._cover_letter_style == "classic"
    cl.set_cover_letter_options({"cover_letter_style": "not-a-real-style"})
    assert cl._cover_letter_style == "neutral"


def test_own_text_skips_ai_and_contacts_are_appended(tmp_path):
    """Свой текст уходит как есть, контакты дописываются дословно."""
    from types import SimpleNamespace

    from backend.resume import cover_letter as cl

    cl.set_cover_letter_options(
        {
            "cover_letter_mode": "own",
            "cover_letter_own": "Мой текст",
            "cover_letter_contacts": "Телеграм: @me",
        }
    )
    job = SimpleNamespace(role="Python", company="Компания", description="")
    try:
        assert (
            cl.generate_cover_letter_for_job(tmp_path / "x.pdf", job, "k")
            == "Мой текст\n\nТелеграм: @me"
        )
    finally:
        cl.set_cover_letter_options({})


def test_shared_prompt_is_literal_and_reset(monkeypatch, tmp_path):
    from types import SimpleNamespace

    from backend.resume import cover_letter as cl

    captured = []

    class FakeAnswerer:
        def __init__(self, key, strings):
            captured.append(strings.cover_letter_template)

        def set_resume(self, text):
            pass

        def set_job_description_from_text(self, text):
            pass

        def generate_cover_letter(self):
            return "Письмо"

    monkeypatch.setattr(cl, "extract_text", lambda _: "Резюме")
    monkeypatch.setattr(cl, "humanize", lambda text, key: text)
    monkeypatch.setattr(
        cl._llm_clj, "LLMCoverLetterJobDescription", FakeAnswerer
    )
    cl.set_cover_letter_options(
        {
            "cover_letter_prompt": "Упомяни {Python}",
            "cover_letter_tone": "lively",
            "cover_letter_notes": "без воды",
        }
    )
    job = SimpleNamespace(
        role="Python", company="Компания", description="Описание"
    )
    cl.generate_cover_letter_for_job(tmp_path / "resume.pdf", job, "test")
    rendered = captured[0].format(job_description="Вакансия", resume="Резюме")
    assert "Упомяни {Python}" in rendered
    assert "lively" in rendered and "без воды" in rendered
    cl.set_cover_letter_options({})
    assert cl._cover_letter_prompt == ""


def test_sample_contacts_never_reach_platform_letters(tmp_path):
    """Образец «@example» из настроек дописывался к письмам площадок."""
    from types import SimpleNamespace

    from backend.resume import cover_letter as cl

    cl.set_cover_letter_options(
        {
            "cover_letter_mode": "own",
            "cover_letter_own": "Мой текст",
            "cover_letter_contacts": (
                "Телеграм: @example\nGitHub: github.com/example"
            ),
        }
    )
    job = SimpleNamespace(role="Python", company="Компания", description="")
    try:
        assert (
            cl.generate_cover_letter_for_job(tmp_path / "x.pdf", job, "k")
            == "Мой текст"
        )
    finally:
        cl.set_cover_letter_options({})


def test_fit_score_prompt_knows_today():
    """Без даты «Дек 2024 — настоящее время» считалось «менее года»."""
    from backend.jobs import fit_scoring

    assert "today" in fit_scoring._SCORE_PROMPT.input_variables


def test_linkedin_letter_is_always_english(monkeypatch, tmp_path):
    """24.12: на русскую вакансию LinkedIn письмо выходило русским."""
    import pytest

    from backend.jobs.job import Job
    from backend.resume import cover_letter as cl

    prompts, letters = [], []

    class FakeAnswerer:
        def __init__(self, key, strings):
            prompts.append(strings.cover_letter_template)

        def set_resume(self, text):
            pass

        def set_job_description_from_text(self, text):
            pass

        def generate_cover_letter(self):
            return letters.pop(0)

    monkeypatch.setattr(cl, "extract_text", lambda _: "Python")
    monkeypatch.setattr(cl, "humanize", lambda text, key: text)
    monkeypatch.setattr(cl, "fact_check", lambda text, resume, ask: text)
    monkeypatch.setattr(
        cl._llm_clj, "LLMCoverLetterJobDescription", FakeAnswerer
    )
    job = Job(role="Разработчик", company="Ромашка", description="Ищем")

    def write():
        return cl.generate_cover_letter_for_job(
            tmp_path / "r.pdf", job, "k", template="en_plain"
        )

    try:
        for style in ("memorable", "neutral", "classic"):
            cl.set_cover_letter_options(
                {
                    "cover_letter_style": style,
                    "cover_letter_mode": "own",
                    "cover_letter_own": "Мой текст",
                    "cover_letter_notes": "пиши про Docker",
                    "cover_letter_contacts": "Телеграм: @me\nГород: Омск",
                }
            )
            letters[:] = ["Здравствуйте! Пишу на Python.", "I build APIs."]
            assert write() == "Hello! I build APIs.\n\nTelegram: @me"
            assert "ENGLISH ONLY" in prompts[-1]
            assert prompts[-1].rstrip().endswith("write in English only.")
        letters[:] = ["По-русски", "Опять по-русски"]
        with pytest.raises(RuntimeError):
            write()
    finally:
        cl.set_cover_letter_options({})
