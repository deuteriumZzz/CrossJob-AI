from types import SimpleNamespace

import pytest

from src.direct import forms_agent as fa


@pytest.fixture(autouse=True)
def fast_forms_clock(monkeypatch):
    now = [0.0]

    def sleep(seconds):
        now[0] += seconds

    monkeypatch.setattr(fa, "time", SimpleNamespace(time=lambda: now[0], sleep=sleep))

LINK = "https://boards.greenhouse.io/acme/jobs/1"
ITEM = {"link": LINK, "company": "Acme", "title": "Backend"}


class FakeDriver:
    """Форма из страниц с вопросами; _FILL_JS «заполняет», «Далее» листает."""

    def __init__(self, *pages, url="https://forms.yandex.ru/u/1"):
        self.pages = list(pages) or [[]]
        self.page = 0
        self.filled = {}
        self.current_url = url

    def execute_script(self, script, *args):
        if script is fa._QUESTIONS_JS:
            return self.pages[self.page]
        if script is fa._FILL_JS:
            self.filled[(self.page, args[0])] = args[1]
            return True
        if script is fa._READ_JS:
            return self.filled.get((self.page, args[0]), "")
        if script in (fa._LOGIN_JS, fa._CAPTCHA_JS):
            return False
        if script is fa._CLICK_JS:  # «Далее», пока есть страницы
            if self.page + 1 < len(self.pages):
                self.page += 1
                return True
            return False
        raise AssertionError("неожиданный скрипт")


def prefs(mode="sure", conf=80, unknown=True):
    return {"form_mode": mode, "form_conf": conf, "form_unknown": unknown}


def filled_ok(driver, link):
    return ["email"]


def never_send(driver):
    raise AssertionError("не должен отправлять")


def test_decide_modes():
    assert fa.decide(prefs("agent"), 1, [], True) == "need"
    assert fa.decide(prefs("me"), 0, [99], True) == "check"
    assert fa.decide(prefs("sure", 90), 0, [85], True) == "check"
    assert fa.decide(prefs("sure", 80), 0, [85], True) == "submit"
    assert fa.decide(prefs("agent"), 0, [10], True) == "submit"
    # незнакомый сайт при выключенном «тоже сам» — человеку
    assert fa.decide(prefs("agent", unknown=False), 0, [], False) == "check"


def test_parse_answers_tolerates_noise():
    text = 'Вот: [{"i": 0, "value": "Да", "confidence": 120, "source": "resume"}, {"i": 1, "value": "2", "source": "чушь"}, {"i": "x"}, {"value": 1}]'
    assert fa.parse_answers(text) == {0: ("Да", 100, "resume"), 1: ("2", 0, "")}
    assert fa.parse_answers("нет json") == {}


def test_submits_when_sure(tmp_path):
    store = fa.FormStore(tmp_path)
    driver = FakeDriver([{"i": 0, "kind": "text", "label": "Years of Python *", "options": []}])

    def ask(system, user):
        return '[{"i": 0, "value": "6", "confidence": 90}]'

    rec = fa.process(driver, ITEM, prefs(), store, filled_ok, ask, "", send=lambda d: "gone")
    assert rec["state"] == "gone" and rec["by"] == "agent"
    assert driver.filled == {(0, 0): "6"}
    assert rec["answers"] == {"Years of Python *": "6"}
    assert fa.site_of(LINK) in store.known_sites()


def test_captcha_goes_to_human(tmp_path):
    store = fa.FormStore(tmp_path)
    rec = fa.process(FakeDriver([]), ITEM, prefs("agent"), store, filled_ok, None, "", send=lambda d: "captcha")
    assert rec["state"] == "need" and "капчу" in rec["note"]


def test_low_confidence_and_choices_wait_for_human(tmp_path):
    store = fa.FormStore(tmp_path)
    q = [{"i": 0, "kind": "text", "label": "Salary *", "options": []}]

    def ask(system, user):
        return '[{"i": 0, "value": "200000", "confidence": 40}]'

    rec = fa.process(FakeDriver(q), ITEM, prefs(), store, filled_ok, ask, "", send=never_send)
    assert rec["state"] == "check" and rec["confidence"] == 40
    choice = [{"i": 0, "kind": "one", "required": True, "label": "Sponsorship", "options": ["Да", "Нет"]}]
    rec = fa.process(FakeDriver(choice), ITEM, prefs("agent"), store, filled_ok, lambda s, u: "[]", "", send=never_send)
    assert rec["state"] == "need"


def test_mode_me_never_submits(tmp_path):
    store = fa.FormStore(tmp_path)
    rec = fa.process(FakeDriver([]), ITEM, prefs("me"), store, filled_ok, None, "", send=never_send)
    assert rec["state"] == "check"


def test_unrecognized_form_and_no_ai(tmp_path):
    store = fa.FormStore(tmp_path)
    rec = fa.process(FakeDriver([]), ITEM, prefs(), store, lambda d, l: [], None, "", send=never_send)
    assert rec["state"] == "need"

    def no_ai(system, user):
        raise ValueError("Сначала подключите нейросеть")

    q = [{"i": 0, "kind": "text", "label": "Why us? *", "options": []}]
    rec = fa.process(FakeDriver(q), ITEM, prefs("agent"), store, filled_ok, no_ai, "", send=never_send)
    assert rec["state"] == "need"


def test_queue_takes_only_fillable_not_sent(tmp_path):
    store = fa.FormStore(tmp_path)
    cards = {
        "a": {
            "company": "Acme",
            "vacancies": [
                {"source": "direct", "link": LINK, "title": "Backend"},
                {"source": "direct", "link": "https://acme.com/careers/2", "title": "Ops"},
                {"source": "hh", "link": "https://jobs.lever.co/acme/3", "title": "QA"},
                {"source": "direct", "link": "https://jobs.lever.co/acme/4", "title": "Data"},
            ],
        },
    }
    store.set("https://jobs.lever.co/acme/4", state="gone")
    assert [q["link"] for q in fa.queue(cards, store)] == [LINK]


def test_settings_defaults_are_safe():
    assert fa.settings({})["form_mode"] == "me"
    assert fa.settings({"direct": {"form_mode": "bogus"}})["form_mode"] == "me"


def test_multi_page_form_from_chat_is_filled_then_submitted(tmp_path, monkeypatch):
    store = fa.FormStore(tmp_path)
    link = "https://forms.yandex.ru/u/abc"
    assert store.add_chat(link, "Электрострой", "Python", "42")
    assert not store.add_chat(link, "Электрострой", "Python", "42")  # второй раз не добавляем
    assert [q["link"] for q in fa.queue({}, store)] == [link]
    pages = (
        [{"i": 0, "kind": "text", "required": True, "label": "ФИО", "options": []}],
        [{"i": 0, "kind": "one", "required": True, "label": "Воинский статус", "options": ["Годен", "Не годен"]},
         {"i": 1, "kind": "text", "required": False, "label": "Комментарий", "options": []}],
    )
    replies = iter(['[{"i": 0, "value": "Иванов Иван", "confidence": 95}]', '[{"i": 0, "value": "Не годен", "confidence": 90}]'])
    driver = FakeDriver(*pages)
    item = {"link": link, "company": "Электрострой", "title": "Python"}
    rec = fa.process(driver, item, prefs(), store, filled_ok, lambda s, u: next(replies), "", send=lambda d: "gone")
    assert rec["state"] == "gone"  # необязательный «Комментарий» без ответа не мешает
    assert driver.filled == {(0, 0): "Иванов Иван", (1, 0): "Не годен"}
    assert fa.queue({}, store) == []


def test_login_wall_goes_to_human(tmp_path):
    store = fa.FormStore(tmp_path)
    driver = FakeDriver(url="https://accounts.google.com/signin")
    rec = fa.process(driver, ITEM, prefs("agent"), store, filled_ok, None, "", send=never_send)
    assert rec["state"] == "need" and "войти" in rec["note"]


def test_saved_answers_refill_for_review(monkeypatch):
    monkeypatch.setattr(fa, "open_page", lambda d, link: ["page"])
    driver = FakeDriver([{"i": 0, "kind": "text", "required": True, "label": "ФИО", "options": []},
                         {"i": 1, "kind": "text", "required": True, "label": "Новое", "options": []}])
    fa.fill_saved(driver, "https://forms.gle/x", {"ФИО": "Иванов Иван"})
    assert driver.filled == {(0, 0): "Иванов Иван"}


def test_chat_forms_collected_from_employer_messages(tmp_path):
    store = fa.FormStore(tmp_path)
    chats = [
        {"id": 1, "company": "Электрострой", "title": "Python", "mine": False, "state": "INTERVIEW",
         "last": "Заполните анкету: https://forms.yandex.ru/u/6acc."},
        {"id": 2, "company": "A", "title": "B", "mine": True, "last": "https://forms.gle/mine"},
        {"id": 3, "company": "C", "title": "D", "mine": False, "state": "DISCARD", "last": "https://forms.gle/x"},
        {"id": 4, "company": "E", "title": "F", "mine": False, "last": "https://teamspace.live/v?ID=20"},
    ]
    assert fa.collect_chat_forms(chats, store) == 1
    assert list(store.all()) == ["https://forms.yandex.ru/u/6acc"]
    assert store.all()["https://forms.yandex.ru/u/6acc"]["chat_id"] == "1"


def test_fill_reports_progress_and_answers_as_it_goes():
    notes, log = [], {}
    q = [{"i": 0, "label": "Имя", "required": True}, {"i": 1, "label": "Опыт", "required": True}]
    fa.fill_pages(FakeDriver(q, [q[0]]), lambda qs: {x["i"]: ("ответ", 90) for x in qs}, log,
                  lambda note: notes.append((note, len(log))))
    assert notes == [("Подбираю ответы на 2 вопр.", 0), ("Заполнил ответов: 2", 2),
                     ("Подбираю ответы на 1 вопр. · страница 2", 2), ("Заполнил ответов: 2", 2)]


def test_decisions_go_to_agent_journal_with_reason(tmp_path):
    from src import agent_journal

    store = fa.FormStore(tmp_path)
    fa.process(FakeDriver([]), ITEM, prefs("me"), store, filled_ok, None, "", send=never_send)
    events = agent_journal.recent(tmp_path)
    assert [e["text"] for e in events] == ["Заполняю анкету · Acme", "Заполнил анкету · Acme"]
    assert events[-1]["why"] == "режим «только после меня» — отправляете вы"
    assert agent_journal.recent(tmp_path, since=events[0]["id"]) == events[1:]


def test_live_form_copy_has_questions_sources_and_edits(tmp_path):
    store = fa.FormStore(tmp_path)
    q = [{"i": 0, "label": "Имя", "kind": "text", "required": True},
         {"i": 1, "label": "Переезд", "kind": "one", "options": ["Да", "Нет"], "required": True}]
    ask = lambda prompt, body: '[{"i": 0, "value": "Дмитрий", "confidence": 95, "source": "resume"}]'
    rec = fa.process(FakeDriver(q), ITEM, prefs("me"), store, filled_ok, ask, "")
    assert rec["state"] == "need"  # на «Переезд» ответа нет
    assert [(f["label"], f["value"], f["src"], f["kind"]) for f in rec["fields"]] == [
        ("Имя", "Дмитрий", "resume", "text"), ("Переезд", "", "", "one")]
    rec = fa.set_answer(store, LINK, "Переезд", "Нет")
    assert rec["answers"] == {"Имя": "Дмитрий", "Переезд": "Нет"}
    assert rec["fields"][1] == {**rec["fields"][1], "value": "Нет", "src": "you", "conf": 100}
    assert rec["state"] == "check"  # на всё обязательное ответ есть


def test_applicant_from_pdf_text_and_answers_without_ai():
    text = "Иван Петров\nPython-разработчик\nivan@example.com · +7 (900) 123-45-67\nlinkedin.com/in/ivan · github.com/ivanp\n"
    person = fa.applicant(text, {"city": "Казань"})
    assert person == {"city": "Казань", "email": "ivan@example.com", "phone": "+7 (900) 123-45-67", "name": "Иван",
                      "surname": "Петров", "linkedin": "https://linkedin.com/in/ivan", "github": "https://github.com/ivanp"}
    qs = [{"i": 0, "kind": "text", "label": "Имя", "type": "text"},          # одно поле «Имя» — имя и фамилия
          {"i": 1, "kind": "text", "label": "Контакт", "type": "email"},     # тип поля важнее подписи
          {"i": 2, "kind": "one", "label": "Английский", "options": ["B1", "B2 — Upper"]},
          {"i": 3, "kind": "one", "label": "Готовы к переезду?", "options": ["Да", "Нет"]},
          {"i": 4, "kind": "file", "label": "Cover letter", "accept": ".pdf"},
          {"i": 5, "kind": "text", "label": "Откуда узнали о нас?"}]
    got = fa.known_answers(qs, person, {"english": "B2", "relocate": "нет, только удалённо"}, {"откуда узнали о нас": "hh.ru"}, "/r.pdf")
    assert got == {0: ("Иван Петров", 100, "resume"), 1: ("ivan@example.com", 100, "resume"),
                   2: ("B2 — Upper", 100, "profile"), 3: ("Нет", 100, "profile"),  # «нет, только удалённо» → «Нет»
                   5: ("hh.ru", 100, "learned")}  # сопроводительное — не место для резюме
