"""Агент LinkedIn на копии разметки живой формы и его память."""

import time
from unittest.mock import patch

import pytest

from backend.api import context
from backend.jobs.job import Job
from backend.platforms.linkedin import easy_apply as ea
from backend.platforms.linkedin.form_agent import (
    LinkedInFormAgent,
    _phone_country,
    _whole,
)
from backend.platforms.linkedin.form_memory import FormMemory
from tests.test_form_bench import BENCH, driver  # noqa: F401

RESUME = "Ivan Petrov\n+7 900 123-45-67\nivan@example.com\nPython, 2 years"
JOB = Job(
    role="Python Developer",
    company="Acme",
    location="Remote",
    link="https://www.linkedin.com/jobs/view/1/",
    description="Python",
    source="linkedin",
    external_id="1",
)
PYTHON = "How many years of experience do you have with Python?"
NOTICE = "Notice period in days"


def make(tmp_path, learned=None):
    return LinkedInFormAgent(
        tmp_path / "resume.pdf",
        RESUME,
        "profile",
        "letter",
        "key",
        FormMemory(tmp_path),
        learned,
    )


def ai(replies, asked):
    """ИИ-заглушка: подпись → ответы по очереди (последний повторяется)."""

    def ask(self, questions, job, notes):
        out = {}
        for q in questions:
            asked.append((q["label"], notes.get(q["i"], "")))
            left = replies.get(q["label"], [])
            value = left.pop(0) if len(left) > 1 else (left or [""])[0]
            if value:
                out[q["i"]] = (value, 90)
        return out

    return patch.object(LinkedInFormAgent, "_ask", ask)


def walk(driver, agent, dry_run=False):  # noqa: F811
    """run_easy_apply с шага формы: страница уже открыта."""
    page = (BENCH / "linkedin_steps.html").as_uri()
    job = Job(**{**JOB.__dict__, "link": page})
    sleep = time.sleep
    with patch.object(ea, "wait_before_request"), patch.object(
        ea, "EASY_APPLY_BUTTON_XPATH", "//h2"
    ), patch.object(time, "sleep", lambda s: sleep(min(s, 0.05))):
        assert ea.open_job(driver, job, [])
        return ea.run_easy_apply(driver, job, agent, dry_run=dry_run)


@pytest.fixture
def replies():
    return {
        PYTHON: ["1.5 years"],
        "Do you not mind a hybrid model? No is fine": ["No"],
        "Where did you hear about us?": ["LinkedIn post"],
        NOTICE: ["two weeks", "14"],
    }


def test_agent_fills_every_step_and_learns(
    driver, tmp_path, replies  # noqa: F811
):
    asked = []
    agent = make(tmp_path)
    with ai(replies, asked):
        assert walk(driver, agent) == (True, "")

    assert driver.execute_script("return document.body.dataset.sent") == "1"
    # «No» выбран, хотя это слово есть и в самом вопросе
    got = driver.execute_script("return document.body.dataset.hybrid")
    assert got == "No"
    memory = agent.memory.all()
    assert memory[PYTHON.lower().replace("?", "")]["answer"] == "1"
    # ошибку формы увидел, исправил именно это поле и запомнил
    assert (NOTICE, "") in asked
    assert any(
        label == NOTICE and "enter a number" in note for label, note in asked
    )
    notice = memory[NOTICE.lower()]
    assert notice["answer"] == "14"
    assert notice["bad"][0]["value"] == "two weeks"
    assert "enter a number" in agent.memory.lessons([])

    # вторая такая же форма: принятые ответы — из памяти, ИИ о них не спрашивают
    asked.clear()
    with ai(replies, asked):
        assert walk(driver, make(tmp_path)) == (True, "")
    # «about us» — про компанию, такое всегда решается заново
    assert [label for label, _ in asked] == ["Where did you hear about us?"]


def test_agent_reads_only_the_form_window(driver, tmp_path):  # noqa: F811
    driver.get((BENCH / "linkedin_steps.html").as_uri())
    questions = make(tmp_path).read(driver, ea._form(driver))
    assert [q["label"] for q in questions] == [
        "Phone country code",
        "Email address",
    ]


def test_dry_run_never_sends(driver, tmp_path, replies):  # noqa: F811
    with ai(replies, []):
        assert walk(driver, make(tmp_path), dry_run=True) == (True, "")
    assert not driver.execute_script("return document.body.dataset.sent")


def test_no_facts_stops_and_asks_the_person(
    driver, tmp_path, replies  # noqa: F811
):
    """Обязательный вопрос без ответа: не выдумываем, спрашиваем человека;
    его ответ дальше главнее всего."""
    replies.pop(NOTICE)
    agent = make(tmp_path)
    with ai(replies, []):
        assert walk(driver, agent) == (False, "need_answer")
    assert [q["question"] for q in agent.memory.open_questions({})] == [NOTICE]
    assert agent.memory.open_questions({NOTICE: "14"}) == []

    asked = []
    with ai(replies, asked):
        assert walk(driver, make(tmp_path, {NOTICE: "14"})) == (True, "")
    assert NOTICE not in [label for label, _ in asked]


def test_memory_does_not_repeat_answers_that_depend_on_the_job(tmp_path):
    memory = FormMemory(tmp_path)
    for label in (
        "What is your expected salary?",
        "Are you authorized to work in Poland?",
        "Why do you want to join us?",
    ):
        q = {"label": label, "kind": "text", "options": []}
        memory.accepted(q, "x", 100)
        assert memory.known(q) is None
        assert "принят: x" in memory.lessons([q])  # но как пример — да

    q = {"label": "English level", "kind": "select", "options": ["B2", "C1"]}
    memory.accepted(q, "B2", 90)
    assert memory.known(q)[0] == "B2"
    assert memory.known({**q, "options": ["Fluent", "Basic"]}) is None
    memory.rejected(q, "B2", "Invalid input")
    assert memory.known(q) is None


def test_number_and_phone_code_helpers():
    assert _whole("1.5 years") == "1"
    options = ["Kazakhstan (+7)", "Russia (+7)", "Poland (+48)"]
    assert _phone_country(options, "+7 900") == "Russia (+7)"
    assert _phone_country(options, "+48 500") == "Poland (+48)"
    assert _phone_country(options, "") == ""


def test_question_asking_not_to_use_ai_goes_to_the_person(tmp_path):
    q = {
        "i": 0,
        "kind": "text",
        "type": "textarea",
        "required": True,
        "had": False,
        "options": [],
        "name": "",
        "label": "Please answer in your own words, without using AI: why RAG?",
    }
    with patch.object(LinkedInFormAgent, "_ask") as ask:
        assert make(tmp_path)._answers([q], JOB, {}) == {}
    ask.assert_not_called()


def test_office_vacancy_is_skipped_when_only_remote_is_wanted(
    driver, tmp_path  # noqa: F811
):
    """Поиск LinkedIn отдаёт офисные и при «удалённо» — смотрим плашку."""
    page = tmp_path / "job.html"
    page.write_text("<h1>Python</h1><span>On-site</span><b>Remote</b>")
    job = Job(**{**JOB.__dict__, "link": page.as_uri()})
    with patch.object(ea, "wait_before_request"):
        assert not ea.open_job(driver, job, ["remote"])
        assert ea.open_job(driver, job, ["remote", "onsite"])


def test_open_questions_reach_the_settings_and_leave_after_the_answer(
    client,
):
    config = context.get_ctx().config
    q = {"label": NOTICE, "kind": "text", "options": []}
    FormMemory(config["outputFileDirectory"]).unknown(q, "Acme")
    got = client.get("/api/forms/setup").json()["questions"]
    assert got == [{"question": NOTICE, "options": [], "company": "Acme"}]
    body = {"question": NOTICE, "answer": "14"}
    after = client.post("/api/forms/learned", json=body).json()
    assert after["questions"] == []


def test_optional_field_stays_empty_on_a_guess(tmp_path):
    from backend.platforms.linkedin import form_agent as fa

    def field(i, required):
        return {
            "i": i,
            "kind": "text",
            "type": "text",
            "hint": "",
            "label": f"f{i}",
            "options": [],
            "required": required,
        }

    reply = fa._Answers(
        answers=[
            fa._Answer(i=0, answer="guess", confidence=50),
            fa._Answer(i=1, answer="guess", confidence=50),
            fa._Answer(i=2, answer="", confidence=90),
        ]
    )
    with patch.object(fa, "get_chat_llm") as llm:
        # первый запрос завис — форма из-за этого не теряется
        llm().with_structured_output().invoke.side_effect = [
            TimeoutError("Read timed out"),
            reply,
        ]
        got = make(tmp_path)._ask(
            [field(0, True), field(1, False), field(2, True)], JOB, {}
        )
    assert got == {0: ("guess", 50)}


@pytest.mark.parametrize("markup", ["", "#plain"])
def test_new_resume_is_uploaded_once(driver, tmp_path, markup):  # noqa: F811
    """Нового файла в профиле нет — загружаем и ждём, что отметят его."""
    page = (BENCH / "linkedin_resume.html").as_uri() + markup
    agent = make(tmp_path)
    name = "CV (EN).pdf"
    agent.resume_pdf = tmp_path / name
    agent.resume_pdf.write_bytes(b"%PDF-1.4")
    driver.get("about:blank")
    driver.get(page)
    assert agent.choose_resume(driver, ea._form(driver)) is True
    marks = driver.execute_script(
        "return [...document.querySelectorAll('[name=r]')]"
        ".map(r => [r.parentElement.firstChild.innerText, r.checked])"
    )
    assert marks == [[name, True], ["resume_linkedin.pdf", False]]


def test_saved_resume_is_reused_without_upload(driver, tmp_path):  # noqa: F811
    """Такой файл уже есть в профиле и отмечен — не загружаем второй раз."""
    page = (BENCH / "linkedin_resume.html").as_uri()
    agent = make(tmp_path)
    agent.resume_pdf = tmp_path / "resume_linkedin.pdf"
    agent.resume_pdf.write_bytes(b"%PDF-1.4")
    driver.get("about:blank")
    driver.get(page)
    assert agent.choose_resume(driver, ea._form(driver)) is True
    marks = driver.execute_script(
        "return [...document.querySelectorAll('[name=r]')]"
        ".map(r => [r.parentElement.firstChild.innerText, r.checked])"
    )
    assert marks == [["resume_linkedin.pdf", True]]
    assert (
        driver.execute_script(
            "return document.querySelectorAll('[role=alert]').length"
        )
        == 0
    )


def test_saved_resume_is_selected_instead_of_old_one(
    driver, tmp_path  # noqa: F811
):
    """Наш файл уже в профиле, но отмечен старый: переключаем кружок."""
    page = (BENCH / "linkedin_resume.html").as_uri() + "#saved"
    agent = make(tmp_path)
    agent.resume_pdf = tmp_path / "resume_linkedin.pdf"
    agent.resume_pdf.write_bytes(b"%PDF-1.4")
    driver.get("about:blank")
    driver.get(page)
    assert agent.choose_resume(driver, ea._form(driver)) is True
    marks = driver.execute_script(
        "return [...document.querySelectorAll('[name=r]')]"
        ".map(r => [r.parentElement.firstChild.innerText, r.checked])"
    )
    assert marks == [["resume_linkedin.pdf", True], ["old_resume.pdf", False]]
    assert (
        driver.execute_script(
            "return document.querySelectorAll('[role=alert]').length"
        )
        == 0
    )


def test_saved_resumes_without_ours_are_never_sent(
    driver, tmp_path  # noqa: F811
):
    """Кнопки загрузки нет, а наш файл не сохранён — отправлять чужое нельзя."""
    page = (BENCH / "linkedin_resume.html").as_uri() + "#locked"
    agent = make(tmp_path)
    agent.resume_pdf = tmp_path / "cv.pdf"
    agent.resume_pdf.write_bytes(b"%PDF-1.4")
    driver.get("about:blank")
    driver.get(page)
    assert agent.choose_resume(driver, ea._form(driver)) is False


def test_old_resume_is_never_sent(driver, tmp_path):  # noqa: F811
    from backend.platforms.linkedin import form_agent as fa

    agent = make(tmp_path)
    agent.resume_pdf.write_bytes(b"%PDF-1.4")
    page = (BENCH / "linkedin_resume.html").as_uri() + "#fail"
    job = Job(**{**JOB.__dict__, "link": page})
    driver.get("about:blank")
    driver.get(page)
    with patch.object(fa, "UPLOAD_SECONDS", 2), patch.object(
        ea, "EASY_APPLY_BUTTON_XPATH", "//h2"
    ), patch.object(ea, "_submit_once") as submit:
        result = ea.run_easy_apply(driver, job, agent, dry_run=False)
    assert result == (False, "resume_not_attached")
    submit.assert_not_called()


def test_invented_tools_are_asked_again_and_then_left_to_the_human(tmp_path):
    """Вживую 24.12: «пользуюсь Copilot и ChatGPT» — в резюме их нет."""
    from backend.platforms.linkedin import form_agent as fa

    label = "Which AI coding assistants do you use daily, and how?"
    q = {"i": 3, "kind": "text", "label": label, "options": []}
    q |= {"type": "", "hint": "", "required": True}
    bad = {3: ("I use GitHub Copilot and ChatGPT daily.", 100)}
    good = {3: ("I write Python tests with them daily.", 90)}
    for replies, expected in (([bad, bad], {}), ([bad, good], good)):
        with patch.object(fa.LinkedInFormAgent, "_ask") as ask:
            ask.side_effect = [dict(r) for r in replies]
            assert make(tmp_path)._answers([q], JOB, {}) == expected
        assert "Copilot" in ask.call_args.args[2][3]

    # то, что есть в резюме, вопросе или вакансии, — не выдумка
    honest = {3: ("Yes, I am Ivan and I know Python well.", 95)}
    with patch.object(
        fa.LinkedInFormAgent, "_ask", return_value=honest
    ) as ask:
        assert make(tmp_path)._answers([q], JOB, {}) == honest
        assert ask.call_count == 1
    # в немецком с заглавной все существительные
    assert (
        fa._names(
            "Ich habe zwei Jahre Erfahrung mit der Entwicklung von Diensten und "
            "der Integration von Systemen sowie Datenbanken im Team"
        )
        == []
    )


def test_city_linkedin_put_in_gives_way_to_the_resume(tmp_path):
    """Вживую 24.12: в форме стоял Бали, в резюме — Мурманск."""
    agent = make(tmp_path)
    agent.resume_text += "\nMurmansk, Russia"
    city = {"i": 1, "kind": "combo", "label": "Location (city)", "had": True}
    city |= {"options": [], "type": "", "hint": "", "required": True}
    job = {**city, "i": 2, "label": "Your title"}
    for shown, left in (("Bali, Indonesia", [city]), ("Murmansk, Russia", [])):
        with patch.object(LinkedInFormAgent, "shown", return_value=shown):
            assert agent._unanswered(None, [city, job], {}) == left
    # и прежний Бали из памяти форм не возвращается
    with patch.object(
        agent.memory, "known", return_value=("Bali, Indonesia", 100)
    ), patch.object(
        LinkedInFormAgent, "_ask", return_value={1: ("Murmansk", 95)}
    ):
        assert agent._answers([city], JOB, {}) == {1: ("Murmansk", 95)}


def test_react_city_and_follow_box_are_really_changed(
    driver, tmp_path  # noqa: F811
):
    """clear() React не видит: старый город склеивался с новым."""
    page = tmp_path / "city.html"
    page.write_text(
        """<!doctype html><meta charset="utf-8"><dialog open>
<label for="c">Location (city)</label>
<input id="c" aria-autocomplete="list" value="Bali, Indonesia">
<label><input type="checkbox" checked> Follow Acme to stay up to date</label>
</dialog><script>
const c = document.getElementById('c'); let state = c.value, typed = false;
c.onkeydown = () => { typed = true; };
c.oninput = () => { if (typed) state = c.value; c.value = state; typed = false; };
</script>""",
        encoding="utf-8",
    )
    driver.get(page.as_uri())
    agent = make(tmp_path)
    agent.resume_text += "\nMurmansk, Russia"
    form = driver.find_element("css selector", "dialog")
    asked = []
    with ai({"Location (city)": ["Murmansk, Russia"]}, asked):
        agent.fill_step(driver, form, JOB, [])
    # снятая галочка — не «поле не приняло ответ», ИИ о ней не спрашиваем
    assert [label for label, _ in asked] == ["Location (city)"]
    assert driver.execute_script(
        "return [document.getElementById('c').value,"
        " document.querySelector('[type=checkbox]').checked]"
    ) == ["Murmansk, Russia", False]


def test_answers_on_linkedin_are_only_in_english(tmp_path):
    """Русский ответ ИИ переписывает, ваш русский — переводит."""
    q = {"i": 3, "kind": "text", "label": "Why us?", "options": []}
    q |= {"type": "", "hint": "", "required": True}
    agent = make(tmp_path, learned={"Why us?": "Мне нравится Python"})
    bad, good = {3: ("Нравится Python", 95)}, {3: ("I like Python", 95)}
    for replies, expected in (([bad, good], good), ([bad, bad], {})):
        with patch.object(LinkedInFormAgent, "_ask") as ask:
            ask.side_effect = [dict(r) for r in replies]
            assert agent._answers([q], JOB, {}) == expected
        assert "English" in ask.call_args.args[2][3]


def test_city_linkedin_puts_in_late_is_replaced_too(
    driver, tmp_path  # noqa: F811
):
    """Вживую 24.12: свой город LinkedIn подставил уже после очистки."""
    from backend.browser import form_fields

    page = tmp_path / "late.html"
    page.write_text(
        """<!doctype html><meta charset="utf-8"><dialog open>
<label for="c">Location (city)</label>
<input id="c" role="combobox" aria-autocomplete="list"></dialog>
<script>let late = 0; const c = document.getElementById('c');
c.oninput = () => { if (!late++) c.value = 'Bali, Indonesia' + c.value; };
</script>""",
        encoding="utf-8",
    )
    driver.get(page.as_uri())
    agent = make(tmp_path)
    [city] = agent.read(driver, ea._form(driver))
    form_fields.put(driver, city, "Murmansk, Russia")
    assert agent.shown(driver, city["i"]) == "Murmansk, Russia"


def test_glued_city_is_never_accepted():
    from backend.browser.form_fields import stuck

    city = "Murmansk, Russia"
    assert not stuck(city, "Bali, IndonesiaMurmansk, Russia", "combo")
    assert stuck(city, "Murmansk, Murmansk Oblast, Russia", "combo")
    assert stuck(city, "City Murmansk, Russia", "combo")


def test_linkedin_memory_skips_document_numbers(tmp_path):
    memory = FormMemory(tmp_path)
    q = {"label": "Passport number", "kind": "text"}
    memory.accepted(q, "4010 123456", 100)
    memory.rejected(q, "4010 123456", "Invalid")
    assert memory.all() == {}


def test_linkedin_form_asking_for_documents_is_dropped(tmp_path):
    agent = make(tmp_path)
    q = {
        "i": 0,
        "kind": "text",
        "type": "",
        "label": "Passport number",
        "options": [],
        "required": True,
    }
    with patch.object(LinkedInFormAgent, "read", lambda *a: [q]):
        agent.fill_step(None, None, JOB, [])
    assert agent.documents == ["Passport number"] and not agent.step


def test_unknown_language_and_github_copilot_are_answered_honestly(tmp_path):
    """Вживую 25.12: «разговорный немецкий», которого нет в резюме, стоял в
    поле, а в «сколько лет с GitHub Copilot» ушла ссылка на профиль."""

    def level(i, label, had=True):
        options = ["None", "Conversational", "Professional"]
        return dict(
            i=i,
            kind="select",
            type="",
            label=label,
            options=options,
            required=True,
            hint="",
            had=had,
            max=0,
        )

    german = "What is your level of proficiency in German?"
    questions = [
        level(0, german),
        level(1, "What is your level of proficiency in English?"),
        level(2, "Do you live in Germany?"),
        {
            **level(3, "How many years with GitHub Copilot?", had=False),
            "kind": "text",
            "options": [],
        },
        {**level(4, "GitHub", had=False), "kind": "text", "options": []},
    ]
    agent = make(tmp_path)
    agent._person["github"] = "https://github.com/ivan"
    assert agent._own(questions) == {
        0: ("None", 100),
        4: ("https://github.com/ivan", 100),
    }
    with patch.object(LinkedInFormAgent, "shown", lambda *a: "Conversational"):
        todo = agent._unanswered(None, questions, {})
    assert [q["i"] for q in todo] == [0, 3, 4]  # и подставленное LinkedIn
    agent.resume_text += "\nGerman — B1"
    assert 0 not in agent._own(questions)
    mine = make(tmp_path, learned={german: "Professional"})
    assert mine._own(questions)[0] == ("Professional", 100)
