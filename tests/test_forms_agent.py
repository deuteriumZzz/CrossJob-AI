from src.direct import forms_agent as fa

LINK = "https://boards.greenhouse.io/acme/jobs/1"
ITEM = {"link": LINK, "company": "Acme", "title": "Backend"}


class FakeDriver:
    """Форма с вопросами; _FILL_JS «заполняет», если вопрос есть."""

    def __init__(self, questions):
        self.questions = questions
        self.filled = {}

    def execute_script(self, script, *args):
        if script is fa._QUESTIONS_JS:
            return self.questions
        if script is fa._FILL_JS:
            self.filled[args[0]] = args[1]
            return True
        raise AssertionError("неожиданный скрипт")


def prefs(mode="sure", conf=80, unknown=True):
    return {"form_mode": mode, "form_conf": conf, "form_unknown": unknown, "form_notify": False}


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
    text = 'Вот: [{"i": 0, "value": "Да", "confidence": 120}, {"i": "x"}, {"value": 1}]'
    assert fa.parse_answers(text) == {0: ("Да", 100)}
    assert fa.parse_answers("нет json") == {}


def test_submits_when_sure(tmp_path):
    store = fa.FormStore(tmp_path)
    driver = FakeDriver([{"i": 0, "kind": "text", "label": "Years of Python *", "options": []}])

    def ask(system, user):
        return '[{"i": 0, "value": "6", "confidence": 90}]'

    rec = fa.process(driver, ITEM, prefs(), store, filled_ok, ask, "", send=lambda d: "gone")
    assert rec["state"] == "gone" and rec["by"] == "agent"
    assert driver.filled == {0: "6"}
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
    choice = [{"i": 0, "kind": "choice", "label": "Sponsorship *", "options": []}]
    rec = fa.process(FakeDriver(choice), ITEM, prefs("agent"), store, filled_ok, ask, "", send=never_send)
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
