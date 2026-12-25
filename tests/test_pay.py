"""Доход в зарубежных анкетах: валюта и период — из вопроса или страны."""

from dataclasses import replace

import httpx
import pytest

from backend.jobs import pay
from backend.platforms.headhunter import candidate_profile
from backend.platforms.linkedin.form_agent import LinkedInFormAgent
from tests.test_linkedin_form_agent import JOB, make

RANGE = "60000-80000"


@pytest.mark.parametrize(
    "label, location, expected",
    [
        ("What are your salary expectations?", "Austin, TX", "60000-80000"),
        # в вопросе ничего — валюта и период страны
        ("Salary expectations", "Berlin, Germany", "56000-75000"),
        ("Desired salary", "London, England, United Kingdom", "47000-63000"),
        ("Expected salary", "Warsaw, Poland", "20700-27600"),
        ("Expected salary", "Dubai, United Arab Emirates", "18400-24500"),
        # вопрос главнее страны
        ("Salary expectations (USD gross per month)?", "Spain", "5000-6700"),
        ("Annual salary expectation in EUR", "Warsaw, Poland", "56000-75000"),
        ("Expected hourly rate ($)", "New York, NY", "29-38"),
        ("Desired salary ($)", "Toronto, Ontario, Canada", "86000-115000"),
        # анкета на языке работодателя, вакансия «Remote»
        ("Oczekiwania finansowe brutto", "Remote", "20700-27600"),
        ("Oczekiwane wynagrodzenie roczne", "", "248000-331000"),
        ("Stawka godzinowa netto (B2B)", "Poland", "119-159"),
        ("Oczekiwane wynagrodzenie w EUR miesięcznie", "", "4700-6200"),
        ("Ihre Gehaltsvorstellung (brutto/Jahr)", "Remote", "56000-75000"),
        ("Gehaltsvorstellung", "Zürich, Switzerland", "52000-69000"),
        ("Wie hoch ist Ihr gewünschtes Monatsgehalt?", "", "4700-6200"),
        ("Quelles sont vos prétentions salariales ?", "", "56000-75000"),
        ("TJM souhaité", "Paris, France", "220-290"),
        ("Expectativa salarial anual", "Madrid, Spain", "56000-75000"),
        ("Sueldo mensual deseado", "Spain", "4700-6200"),
        ("RAL desiderata", "Milan, Italy", "56000-75000"),
        ("Löneanspråk per månad", "Stockholm, Sweden", "52600-70100"),
        ("Obecne wynagrodzenie", "Poland", ""),
        ("Gehaltsvorstellung und Kündigungsfrist", "Germany", ""),
        # не о желаемой сумме или не только о ней — решает ИИ
        ("What is your current salary?", "Austin, TX", ""),
        ("Are you comfortable with a salary of $50k?", "Austin, TX", ""),
        ("Salary expectations and notice period", "Austin, TX", ""),
        ("How many years of Python experience?", "Austin, TX", ""),
        ("Salary expectations, RUB", "Austin, TX", ""),
    ],
)
def test_sum_follows_question_and_country(tmp_path, label, location, expected):
    assert pay.answer(RANGE, label, tmp_path, location) == expected


def test_amounts_as_people_write_them():
    for text in ("60000-80000", "60k-80k", "60-80k", "$60,000 – $80,000"):
        assert pay.amounts(text) == [60000, 80000], text
    assert pay.amounts("от 60 000.00") == [60000]
    assert pay.amounts("") == []
    assert pay.amounts("5000") == [60000]  # явно за месяц
    assert pay.amounts("5000-6000 $") == [60000, 72000]


def test_rates_once_a_day_and_last_known_on_failure(tmp_path, monkeypatch):
    calls = []

    def get(url, timeout):
        calls.append(url)
        if len(calls) > 1:
            raise httpx.ConnectError("offline")
        return httpx.Response(
            200,
            text="<Cube currency='USD' rate='2.0'/>"
            "<Cube currency='GBP' rate='1.0'/>",
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(pay.httpx, "get", get)
    assert pay.rates(tmp_path)["EUR"] == 0.5
    assert pay.rates(tmp_path)["GBP"] == 0.5
    assert len(calls) == 1
    path = tmp_path / pay.CACHE
    path.write_text(path.read_text().replace('"day": "2', '"day": "1'))
    assert pay.rates(tmp_path)["EUR"] == 0.5  # сети нет — прошлые
    assert len(calls) == 2


def test_link_never_sees_rubles_and_shrinks_refused_range(
    tmp_path, monkeypatch
):
    hh = tmp_path / "hh"
    candidate_profile.save_profile(
        hh, {"salary": "от 80000", "salary_abroad": RANGE, "city": "Мурманск"}
    )
    candidate_profile.learn(hh, "Salary expectations", "150000 руб")
    ours = candidate_profile.profile_text(hh, abroad=True)
    assert "Мурманск" in ours
    assert "80000" not in ours and "150000" not in ours
    assert "60000" not in candidate_profile.profile_text(hh)  # Кейсу — рубли
    assert candidate_profile.salary_abroad(tmp_path) == RANGE

    agent = make(tmp_path, candidate_profile.load_learned(hh))
    agent.salary = RANGE
    asked = []
    monkeypatch.setattr(
        LinkedInFormAgent,
        "_ask",
        lambda self, qs, job, notes: asked.extend(qs) or {},
    )
    q = {
        "i": 0,
        "kind": "text",
        "type": "text",
        "label": "Salary expectations",
        "options": [],
        "hint": "",
        "required": True,
        "had": False,
    }
    job = replace(JOB, location="Berlin, Germany")
    assert agent._answers([q], job, {})[0] == ("56000-75000", 100)
    refused = {0: "'56000-75000' — Enter a decimal number"}
    assert agent._answers([q], job, refused)[0] == ("56000", 100)
    assert not asked  # ИИ сумму не считает
    agent._answers([q], job, {0: "'56000' — too high"})
    assert asked  # и число не подошло — тогда ИИ с таблицей сумм


def test_ai_gets_sums_in_the_currency_of_the_form(tmp_path):
    # список на польском, вакансия «Remote»: без злотых ИИ выберет наугад
    q = {
        "label": "Oczekiwania finansowe",
        "options": ["15 000 - 20 000 zł", "20 000 - 28 000 zł"],
    }
    text = pay.facts(RANGE, tmp_path, "Remote", "", [q])
    assert "PLN gross" in text and "20700-27600 per month" in text
    assert "PLN" not in pay.facts(RANGE, tmp_path, "Remote")


def test_company_site_form_answers_by_language(tmp_path, monkeypatch):
    from backend.outreach import site_forms

    candidate_profile.save_profile(
        tmp_path / "hh", {"salary": "от 80000", "salary_abroad": RANGE}
    )
    monkeypatch.setattr(
        site_forms,
        "_direct_applicant",
        lambda p, russian: ({}, tmp_path / "none.pdf", "Python"),
    )
    who = site_forms.Applicant(
        {"dataFolder": tmp_path, "outputFileDirectory": tmp_path}
    )

    def say(label):
        who.start()
        q = {"i": 0, "kind": "text", "type": "text", "label": label}
        return who.own([q]).get(0, ("",))[0]

    assert say("Expected salary") == "60000-80000 USD gross per year"
    assert "80000" not in who.facts().split("Доход, если")[0]
    assert say("Oczekiwane wynagrodzenie") == "20700-27600 PLN gross per month"
    assert say("Ожидаемая зарплата") == "от 80000"
    assert say("Ожидаемая зарплата в месяц, $") == "5000-6700"
    # по-русски, период не назван — за месяц
    for label in (
        "Желаемая зарплата в USD",
        "Укажите зарплатные ожидания в долларах",
        "Желаемый уровень дохода в долларах США",
        "Ваша ЗП в USD",
        "На какую сумму в долларах вы рассчитываете?",
        "Сколько хотите получать в USD?",
    ):
        assert say(label) == "5000-6700", label
    assert say("Зарплатные ожидания (в евро)") == "4700-6200"
    assert say("Заработная плата, $ в год") == "60000-80000"
    assert say("Ставка в час, $") == "29-38"
    assert say("Ожидаемая зарплата, руб.") == "от 80000"
    # не желаемая сумма или не только она — ИИ, но не рубли
    for label in (
        "Ваш текущий доход в долларах",
        "Устроит ли вас зарплата 3000$?",
        "Ожидаемая зарплата в долларах и срок выхода",
    ):
        assert say(label) == "", label
    assert "- USD gross: 60000-80000 per year, 5000-6700 per month" in (
        who.facts()
    )
