"""Стенд агента анкет: настоящий Chrome без интернета на своих HTML-формах
(tests/form_bench). Проверяет, что агент сам находит подписи и типы полей,
заполняет все виды полей, перечитывает их и не идёт дальше входа на сайт.
Без Chrome и chromedriver тест пропускается."""

import glob
import os
from pathlib import Path

import pytest

from backend.browser import form_fields
from backend.outreach import forms_agent as fa

BENCH = Path(__file__).parent / "form_bench"
PERSON = {
    "name": "Иван",
    "surname": "Петров",
    "email": "ivan@example.com",
    "phone": "+7 900 123-45-67",
    "linkedin": "https://linkedin.com/in/ivan-petrov",
    "github": "https://github.com/ivanp",
    "telegram": "t.me/ivanpetrov",
}
PROFILE = {
    "city": "Санкт-Петербург",
    "salary": "250000",
    "english": "B2",
    "relocate": "Да",
}


@pytest.fixture(scope="module")
def driver(tmp_path_factory):
    drivers = sorted(
        glob.glob(
            os.path.expanduser(
                "~/.wdm/drivers/chromedriver/*/*/*/chromedriver"
            )
        )
    )
    if not drivers:
        pytest.skip("нет chromedriver")
    from selenium import webdriver
    from selenium.webdriver.chrome.service import Service

    options = webdriver.ChromeOptions()
    options.add_argument("--headless=new")
    try:
        d = webdriver.Chrome(options=options, service=Service(drivers[-1]))
    except Exception as e:  # noqa: BLE001 — Chrome не той версии
        pytest.skip(f"Chrome не запустился: {e}")
    yield d
    d.quit()


@pytest.fixture
def resume(tmp_path):
    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF-1.4 bench")
    return str(pdf)


def run(driver, page, resume, ai):
    driver.get((BENCH / page).as_uri())
    seen, log, fields = [], {}, []

    def answer(questions):
        seen.extend(questions)
        return {
            q["i"]: (ai.get(q["label"], ""), 90, "inferred")
            for q in questions
            if ai.get(q["label"])
        }

    missing, _ = fa.fill_pages(
        driver,
        answer,
        log,
        fields=fields,
        own=lambda qs: form_fields.known_answers(
            qs,
            PERSON,
            PROFILE,
            {"Ссылка на тестовое (если есть)": "нет"},
            resume,
        ),
    )
    return missing, log, fields, seen


def value(driver, css):
    return driver.execute_script(
        "const e = document.querySelector(arguments[0]); return e.type === 'file' ? (e.files[0] || {}).name || '' : e.value",
        css,
    )


def test_every_field_kind_is_understood_and_filled(driver, resume):
    ai = {
        "Формат работы": "Удалённо",
        "Стек": "Python | PostgreSQL",
        "Почему хотите к нам?": "Нравится продукт",
        "Согласен на обработку персональных данных": "да",
        "Когда готовы приступить (дата)": "2027-01-15",
    }
    missing, log, fields, seen = run(driver, "all_fields.html", resume, ai)
    assert missing == 0, [f for f in fields if not f["value"]]
    # контакты, файл, город и английский — без ИИ: ИИ спросили только о том, чего нет в профиле
    assert {q["label"] for q in seen} == set(ai)
    assert value(driver, "#fn") == "Иван" and value(driver, "#ln") == "Петров"
    assert (
        value(driver, "[name=contact]") == "ivan@example.com"
    )  # подпись через aria-labelledby
    assert value(driver, "[name=tel]") == "+7 900 123-45-67"  # aria-label
    assert value(driver, "[name=li]").endswith(
        "ivan-petrov"
    )  # только placeholder
    assert (
        value(driver, "[name=gh]") == "https://github.com/ivanp"
    )  # <label> вокруг поля
    assert (
        value(driver, "#sal") == "250000"
        and value(driver, "#dt") == "2027-01-15"
    )
    assert value(driver, "#cv") == "resume.pdf"  # спрятанный выбор файла
    assert (
        driver.execute_script("return document.querySelector('#en').value")
        == "B2"
    )
    assert (
        driver.execute_script(
            "return document.querySelector('input[name=fmt]:checked').value"
        )
        == "remote"
    )
    assert driver.execute_script(
        "return [...document.querySelectorAll('input[name=st]:checked')].map(e => e.value)"
    ) == ["py", "pg"]
    assert (
        driver.find_element("id", "citySel").text == "Санкт-Петербург"
    )  # выпадающий список ATS
    assert (
        driver.execute_script("return document.querySelector('#ok').checked")
        is True
    )
    assert log["Ссылка на тестовое (если есть)"] == "нет"  # выученный ответ
    assert {f["page"] for f in fields} == {1, 2}
    src = {f["label"]: f["src"] for f in fields}
    assert (
        src["Резюме (PDF)"] == "resume"
        and src["Город"] == "profile"
        and src["Стек"] == "inferred"
    )


def test_ats_and_form_builder_markup(driver, resume):
    ai = {
        "Are you legally authorized to work in the country?": "Yes",
        "Current company": "Acme",
        "Summary": "Python-разработчик",
        "Опыт работы с Django, лет": "2",
    }
    missing, log, fields, seen = run(driver, "ats_patterns.html", resume, ai)
    labels = [f["label"] for f in fields]
    assert labels == [
        "First Name",
        "Last Name",
        "Are you legally authorized to work in the country?",
        "LinkedIn URL",
        "Current company",
        "Phone",
        "Summary",
        "Зарплатные ожидания",
        "Готовы к переезду?",
        "Опыт работы с Django, лет",
        "Telegram для связи",
    ]
    assert missing == 0
    assert (
        log["Зарплатные ожидания"] == "250000"
        and log["Telegram для связи"] == "t.me/ivanpetrov"
    )
    assert (
        log["Готовы к переезду?"] == "Да"
    )  # вариант Google Forms — из анкеты о себе, без ИИ
    assert value(driver, "#question_1") == "1"


def test_login_page_stops_the_agent(driver):
    driver.get((BENCH / "login_wall.html").as_uri())
    assert driver.execute_script(fa._LOGIN_JS) is True


def test_snapshot_reads_what_a_person_typed(driver, resume):
    run(driver, "ats_patterns.html", resume, {})
    rows = driver.execute_script(fa.SNAPSHOT_JS)
    assert any(r["value"] == "Иван" for r in rows)
    driver.execute_script(
        "const e = [...document.querySelectorAll('input')]"
        ".find(x => x.value === 'Иван'); e.value = 'Пётр'"
    )
    rows = driver.execute_script(fa.SNAPSHOT_JS)
    assert any(r["value"] == "Пётр" for r in rows)


def test_old_draft_is_checked_not_skipped(driver, resume):
    """Сайт сохранил прошлый черновик: неверное заменяем, свериться не с чем —
    оставляем человеку на проверку, верное не трогаем."""
    driver.get((BENCH / "ats_patterns.html").as_uri())
    before = driver.execute_script(fa.SNAPSHOT_JS)
    texts = [r["label"] for r in before if r["kind"] == "text"]
    first = next(x for x in texts if x.startswith("First Name"))
    last = next(x for x in texts if x.startswith("Last Name"))
    company = next(x for x in texts if x.startswith("Current company"))
    index = {r["label"]: n for n, r in enumerate(before)}
    for label, value in (
        (first, "Dmitry"),
        (last, "Петров"),
        (company, "Acme"),
    ):
        driver.execute_script(
            'document.querySelector(`[data-cj-q="${arguments[0]}"]`).value'
            " = arguments[1]",
            index[label],
            value,
        )
    log, fields = {}, []
    fa.fill_pages(
        driver,
        lambda qs: {},
        log,
        fields=fields,
        own=lambda qs: form_fields.known_answers(qs, PERSON, {}, {}, resume),
    )
    row = {f["label"]: f for f in fields}
    assert row[first]["value"] == "Иван" and row[first]["conf"] == 100
    assert row[last]["value"] == "Петров" and row[last]["conf"] == 100
    assert (row[company]["value"], row[company]["src"]) == ("Acme", "draft")
    now = {
        r["label"]: r["value"] for r in driver.execute_script(fa.SNAPSHOT_JS)
    }
    assert now[first] == "Иван" and now[company] == "Acme"
    prefs = {"form_mode": "sure", "form_conf": 80, "form_unknown": True}
    confidences = [f["conf"] for f in fields if f["value"]]
    assert fa.decide(prefs, 0, confidences, True) == "check"
