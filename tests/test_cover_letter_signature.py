from backend.resume.builder.letter_styles import (
    fact_check,
    finish_letter,
    gender_rule,
    strip_signature,
)


def test_strips_invented_sign_off_and_name():
    letter = "Первый абзац.\n\nГотов обсудить.  \n\nС уважением, Иван Иванов."
    assert strip_signature(letter) == "Первый абзац.\n\nГотов обсудить."


def test_strips_english_sign_off_on_separate_lines():
    assert strip_signature("Hello.\n\nBest regards,\nJohn") == "Hello."


def test_keeps_letter_without_sign_off():
    letter = (
        "С уважением к вашему продукту я хочу в команду.\n\nГотов к интервью."
    )
    assert strip_signature(letter) == letter


def test_finish_letter_enforces_greeting_dash_and_businesslike_end():
    """Живой случай 2026-12-24: на hh ушло письмо без приветствия и с
    подписью «Дмитрий»."""
    raw = (
        "Я перевёл учёт в CRM — ею пользуются 25 человек. "
        "Буду рад обсудить детали.\n\nДмитрий"
    )
    assert finish_letter(raw, "Дмитрий") == (
        "Здравствуйте! Я перевёл учёт в CRM - ею пользуются 25 человек."
    )


def test_finish_letter_keeps_a_good_letter():
    good = "Здравствуйте, Анна!\n\nДелаю API на FastAPI.\n\nАпельсин"
    # «Апельсин» — кодовое слово вакансии, а не подпись
    assert finish_letter(good, "Дмитрий") == good
    assert finish_letter("Hello. I build APIs.") == "Hello. I build APIs."


def test_gender_comes_from_the_resume():
    assert "мужской" in gender_rule("", "male")
    assert "мужской" in gender_rule("Разработал API, внедрил Redis")
    assert "женский" in gender_rule("Разработала API, внедрила Redis")
    assert gender_rule("Python, FastAPI") == ""


def test_fact_check_keeps_the_letter_when_ai_fails_or_rambles():
    letter = "Здравствуйте! Пишу API на FastAPI больше четырёх лет."

    def broken(system, user):
        raise RuntimeError("лимит")

    assert fact_check(letter, "Резюме", broken) == letter
    assert fact_check(letter, "Резюме", lambda s, u: "Ок") == letter
    fixed = "Здравствуйте! Пишу API на FastAPI."
    assert fact_check(letter, "Резюме", lambda s, u: fixed) == fixed
