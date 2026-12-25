from types import SimpleNamespace

import pytest

from backend.browser import form_fields
from backend.outreach import forms_agent as fa


@pytest.fixture(autouse=True)
def fast_forms_clock(monkeypatch):
    now = [0.0]

    def sleep(seconds):
        now[0] += seconds

    monkeypatch.setattr(
        fa, "time", SimpleNamespace(time=lambda: now[0], sleep=sleep)
    )


ASKED = [{"i": 0, "kind": "text", "label": "Why us?", "required": False}]
LINK = "https://boards.greenhouse.io/acme/jobs/1"
ITEM = {"link": LINK, "company": "Acme", "title": "Backend"}


class FakeDriver:
    """Форма из страниц с вопросами; _FILL_JS «заполняет», «Далее» листает."""

    def __init__(self, *pages, url="https://forms.yandex.ru/u/1"):
        self.pages = list(pages) or [[]]
        self.page = 0
        self.filled = {}
        self.current_url = url
        self.unread = []

    def execute_script(self, script, *args):
        if script is fa.QUESTIONS_JS:
            return self.pages[self.page]
        if script is form_fields.FILL_JS:
            self.filled[(self.page, args[0])] = args[1]
            return True
        if script is fa.READ_JS:
            return self.filled.get((self.page, args[0]), "")
        if script in (fa._LOGIN_JS, fa._CAPTCHA_JS, fa._HAS_JS):
            return False
        if script is fa.UNREAD_JS:
            return self.unread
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
    assert fa.parse_answers(text) == {
        0: ("Да", 100, "resume"),
        1: ("2", 0, ""),
    }
    assert fa.parse_answers("нет json") == {}


def test_submits_when_sure(tmp_path):
    store = fa.FormStore(tmp_path)
    driver = FakeDriver(
        [{"i": 0, "kind": "text", "label": "Years of Python *", "options": []}]
    )

    def ask(system, user):
        return '[{"i": 0, "value": "6", "confidence": 90}]'

    rec = fa.process(
        driver, ITEM, prefs(), store, filled_ok, ask, "", send=lambda d: "gone"
    )
    assert rec["state"] == "gone" and rec["by"] == "agent"
    assert driver.filled == {(0, 0): "6"}
    assert rec["answers"] == {"Years of Python *": "6"}
    assert fa.site_of(LINK) in store.known_sites()


def test_captcha_goes_to_human(tmp_path):
    store = fa.FormStore(tmp_path)
    rec = fa.process(
        FakeDriver(ASKED),
        ITEM,
        prefs("agent"),
        store,
        filled_ok,
        None,
        "",
        send=lambda d: "captcha",
    )
    assert rec["state"] == "need" and "капчу" in rec["note"]


def test_low_confidence_and_choices_wait_for_human(tmp_path):
    store = fa.FormStore(tmp_path)
    q = [{"i": 0, "kind": "text", "label": "Salary *", "options": []}]

    def ask(system, user):
        return '[{"i": 0, "value": "200000", "confidence": 40}]'

    rec = fa.process(
        FakeDriver(q),
        ITEM,
        prefs(),
        store,
        filled_ok,
        ask,
        "",
        send=never_send,
    )
    assert rec["state"] == "check" and rec["confidence"] == 40
    choice = [
        {
            "i": 0,
            "kind": "one",
            "required": True,
            "label": "Sponsorship",
            "options": ["Да", "Нет"],
        }
    ]
    rec = fa.process(
        FakeDriver(choice),
        ITEM,
        prefs("agent"),
        store,
        filled_ok,
        lambda s, u: "[]",
        "",
        send=never_send,
    )
    assert rec["state"] == "need"


def test_mode_me_never_submits(tmp_path):
    store = fa.FormStore(tmp_path)
    rec = fa.process(
        FakeDriver(ASKED),
        ITEM,
        prefs("me"),
        store,
        filled_ok,
        None,
        "",
        send=never_send,
    )
    assert rec["state"] == "check"


def test_form_without_questions_is_never_sent(tmp_path):
    """Форма не успела загрузиться: раньше выходило «заполнено на 100%»."""
    store = fa.FormStore(tmp_path)
    rec = fa.process(
        FakeDriver([]),
        ITEM,
        prefs("agent"),
        store,
        filled_ok,
        None,
        "",
        send=never_send,
    )
    assert rec["state"] == "need" and "не загрузились" in rec["note"]
    # такие же записи прошлых версий тоже не «заполнены»
    store.set(LINK, state="check", fields=[], answers={})
    assert store.all()[LINK]["state"] == "need"


def test_unread_fields_are_asked_in_chat_and_sent(tmp_path, monkeypatch):
    from backend.core import agent_journal

    store = fa.FormStore(tmp_path)
    driver = FakeDriver(
        [{"i": 0, "kind": "text", "label": "Имя", "required": True}]
    )
    driver.unread = [
        {
            "i": 1000,
            "kind": "unread",
            "block": True,
            "options": [],
            "label": "Загрузите резюме",
            "required": False,
        }
    ]
    rec = fa.process(
        driver,
        ITEM,
        prefs("agent"),
        store,
        filled_ok,
        lambda s, u: '[{"i": 0, "value": "Иван", "confidence": 100}]',
        "",
        send=never_send,
    )
    assert rec["state"] == "check" and "Загрузите резюме" in rec["note"]
    assert [(f["label"], f["kind"], f["value"]) for f in rec["fields"]] == [
        ("Имя", "text", "Иван"),
        ("Загрузите резюме", "unread", ""),
    ]
    assert "Загрузите резюме" in agent_journal.recent(tmp_path)[-1]["why"]

    # ответили в чате, но в поле ответ не встал — не отправляем и говорим какой
    fa.set_answer(store, LINK, "Загрузите резюме", "ссылка")
    monkeypatch.setattr(fa, "open_page", lambda d, link: ["page"])
    monkeypatch.setattr(form_fields, "_put_block", lambda d, q, v: False)
    rec = fa.send_saved(driver, LINK, store, lambda qs: {}, send=never_send)
    assert rec["state"] == "check" and "«ссылка»" in rec["note"]
    # а если встал — уходит из чата, на сайт идти не нужно
    fa.set_answer(store, LINK, "Загрузите резюме", "ссылка")
    monkeypatch.setattr(form_fields, "_put_block", lambda d, q, v: True)
    driver.filled[(0, 1000)] = "ссылка"
    rec = fa.send_saved(
        driver, LINK, store, lambda qs: {}, send=lambda d: "gone"
    )
    assert rec["state"] == "gone" and rec["by"] == "you"


def test_date_typed_the_usual_way_fits_a_calendar_field():
    assert form_fields._iso("12.03.1995") == "1995-03-12"
    assert form_fields._iso("через 2 недели") == "через 2 недели"
    assert form_fields._iso("03/12/1995") == "03/12/1995"  # не угадываем
    assert form_fields.stuck("12.3.1995", "1995-03-12", "text")
    assert form_fields.stuck("12.03.1995", "03/12/1995", "text")


def test_open_page_waits_for_the_short_link_redirect(monkeypatch):
    class Slow(FakeDriver):
        def get(self, link):
            self.opened = fa.time.time()

        def execute_script(self, script, *args):
            if script is fa._HAS_JS:
                return False
            if script is fa.QUESTIONS_JS:
                return ASKED if fa.time.time() - self.opened >= 7 else []
            return super().execute_script(script, *args)

    driver = Slow()
    fa.open_page(driver, "https://forms.gle/x")
    assert 7 <= fa.time.time() < fa.PAGE_WAIT_SECONDS


def test_unrecognized_form_and_no_ai(tmp_path):
    store = fa.FormStore(tmp_path)
    rec = fa.process(
        FakeDriver([]),
        ITEM,
        prefs(),
        store,
        lambda d, _: [],
        None,
        "",
        send=never_send,
    )
    assert rec["state"] == "need"

    def no_ai(system, user):
        raise ValueError("Сначала подключите нейросеть")

    q = [{"i": 0, "kind": "text", "label": "Why us? *", "options": []}]
    rec = fa.process(
        FakeDriver(q),
        ITEM,
        prefs("agent"),
        store,
        filled_ok,
        no_ai,
        "",
        send=never_send,
    )
    assert rec["state"] == "need"


def test_queue_takes_only_fillable_not_sent(tmp_path):
    store = fa.FormStore(tmp_path)
    cards = {
        "a": {
            "company": "Acme",
            "vacancies": [
                {"source": "direct", "link": LINK, "title": "Backend"},
                {
                    "source": "direct",
                    "link": "https://acme.com/careers/2",
                    "title": "Ops",
                },
                {
                    "source": "hh",
                    "link": "https://jobs.lever.co/acme/3",
                    "title": "QA",
                },
                {
                    "source": "direct",
                    "link": "https://jobs.lever.co/acme/4",
                    "title": "Data",
                },
            ],
        },
    }
    store.set("https://jobs.lever.co/acme/4", state="gone")
    assert [q["link"] for q in fa.queue(cards, store)] == [LINK]


def test_settings_defaults_are_safe():
    assert fa.settings({})["form_mode"] == "me"
    assert fa.settings({"direct": {"form_mode": "bogus"}})["form_mode"] == "me"


def test_multi_page_form_from_chat_is_filled_then_submitted(
    tmp_path, monkeypatch
):
    store = fa.FormStore(tmp_path)
    link = "https://forms.yandex.ru/u/abc"
    assert store.add_chat(link, "Электрострой", "Python", "42")
    assert not store.add_chat(
        link, "Электрострой", "Python", "42"
    )  # второй раз не добавляем
    assert [q["link"] for q in fa.chat_queue(store)] == [link]
    pages = (
        [
            {
                "i": 0,
                "kind": "text",
                "required": True,
                "label": "ФИО",
                "options": [],
            }
        ],
        [
            {
                "i": 0,
                "kind": "one",
                "required": True,
                "label": "Воинский статус",
                "options": ["Годен", "Не годен"],
            },
            {
                "i": 1,
                "kind": "text",
                "required": False,
                "label": "Комментарий",
                "options": [],
            },
        ],
    )
    replies = iter(
        [
            '[{"i": 0, "value": "Иванов Иван", "confidence": 95}]',
            '[{"i": 0, "value": "Не годен", "confidence": 90}]',
        ]
    )
    driver = FakeDriver(*pages)
    item = {"link": link, "company": "Электрострой", "title": "Python"}
    rec = fa.process(
        driver,
        item,
        prefs(),
        store,
        filled_ok,
        lambda s, u: next(replies),
        "",
        send=lambda d: "gone",
    )
    assert (
        rec["state"] == "gone"
    )  # необязательный «Комментарий» без ответа не мешает
    assert driver.filled == {(0, 0): "Иванов Иван", (1, 0): "Не годен"}
    assert fa.chat_queue(store) == []


def test_login_wall_goes_to_human(tmp_path):
    store = fa.FormStore(tmp_path)
    driver = FakeDriver(url="https://accounts.google.com/signin")
    rec = fa.process(
        driver,
        ITEM,
        prefs("agent"),
        store,
        filled_ok,
        None,
        "",
        send=never_send,
    )
    assert rec["state"] == "need" and "войти" in rec["note"]


def test_saved_answers_refill_for_review(monkeypatch):
    monkeypatch.setattr(fa, "open_page", lambda d, link: ["page"])
    driver = FakeDriver(
        [
            {
                "i": 0,
                "kind": "text",
                "required": True,
                "label": "ФИО",
                "options": [],
            },
            {
                "i": 1,
                "kind": "text",
                "required": True,
                "label": "Новое",
                "options": [],
            },
        ]
    )
    fa.fill_saved(driver, "https://forms.gle/x", {"ФИО": "Иванов Иван"})
    assert driver.filled == {(0, 0): "Иванов Иван"}


def test_chat_forms_collected_from_employer_messages(tmp_path):
    store = fa.FormStore(tmp_path)
    chats = [
        {
            "id": 1,
            "company": "Электрострой",
            "title": "Python",
            "mine": False,
            "state": "INTERVIEW",
            "last": "Заполните анкету: https://forms.yandex.ru/u/6acc.",
        },
        {
            "id": 2,
            "company": "A",
            "title": "B",
            "mine": True,
            "last": "https://forms.gle/mine",
        },
        {
            "id": 3,
            "company": "C",
            "title": "D",
            "mine": False,
            "state": "DISCARD",
            "last": "https://forms.gle/x",
        },
        {
            "id": 4,
            "company": "E",
            "title": "F",
            "mine": False,
            "last": "https://teamspace.live/v?ID=20",
        },
    ]
    assert fa.collect_chat_forms(chats, store) == 1
    assert list(store.all()) == ["https://forms.yandex.ru/u/6acc"]
    assert store.all()["https://forms.yandex.ru/u/6acc"]["chat_id"] == "1"


def test_fill_reports_progress_and_answers_as_it_goes():
    notes, log = [], {}
    q = [
        {"i": 0, "label": "Имя", "required": True},
        {"i": 1, "label": "Опыт", "required": True},
    ]
    fa.fill_pages(
        FakeDriver(q, [q[0]]),
        lambda qs: {x["i"]: ("ответ", 90) for x in qs},
        log,
        lambda note: notes.append((note, len(log))),
    )
    assert notes == [
        ("Подбираю ответы на 2 вопр.", 0),
        ("Заполнил ответов: 2", 2),
        ("Подбираю ответы на 1 вопр. · страница 2", 2),
        ("Заполнил ответов: 2", 2),
    ]


def test_decisions_go_to_agent_journal_with_reason(tmp_path):
    from backend.core import agent_journal

    store = fa.FormStore(tmp_path)
    fa.process(
        FakeDriver(ASKED),
        ITEM,
        prefs("me"),
        store,
        filled_ok,
        None,
        "",
        send=never_send,
    )
    events = agent_journal.recent(tmp_path)
    assert [e["text"] for e in events] == [
        "Заполняю анкету · Acme",
        "Заполнил анкету · Acme",
    ]
    assert events[-1]["why"] == "режим «только после меня» — отправляете вы"
    assert agent_journal.recent(tmp_path, since=events[0]["id"]) == events[1:]


def test_live_form_copy_has_questions_sources_and_edits(tmp_path):
    store = fa.FormStore(tmp_path)
    q = [
        {"i": 0, "label": "Имя", "kind": "text", "required": True},
        {
            "i": 1,
            "label": "Переезд",
            "kind": "one",
            "options": ["Да", "Нет"],
            "required": True,
        },
    ]
    ask = (
        lambda prompt, body: '[{"i": 0, "value": "Дмитрий", "confidence": 95, "source": "resume"}]'
    )
    rec = fa.process(
        FakeDriver(q), ITEM, prefs("me"), store, filled_ok, ask, ""
    )
    assert rec["state"] == "need"  # на «Переезд» ответа нет
    assert [
        (f["label"], f["value"], f["src"], f["kind"]) for f in rec["fields"]
    ] == [("Имя", "Дмитрий", "resume", "text"), ("Переезд", "", "", "one")]
    rec = fa.set_answer(store, LINK, "Переезд", "Нет")
    assert rec["answers"] == {"Имя": "Дмитрий", "Переезд": "Нет"}
    assert rec["fields"][1] == {
        **rec["fields"][1],
        "value": "Нет",
        "src": "you",
        "conf": 100,
    }
    assert rec["state"] == "check"  # на всё обязательное ответ есть


def test_applicant_from_pdf_text_and_answers_without_ai():
    text = "Иван Петров\nPython-разработчик\nivan@example.com · +7 (900) 123-45-67\nlinkedin.com/in/ivan · github.com/ivanp\n"
    person = form_fields.applicant(text, {"city": "Казань"})
    assert person == {
        "city": "Казань",
        "email": "ivan@example.com",
        "phone": "+7 (900) 123-45-67",
        "name": "Иван",
        "surname": "Петров",
        "linkedin": "https://linkedin.com/in/ivan",
        "github": "https://github.com/ivanp",
    }
    qs = [
        {
            "i": 0,
            "kind": "text",
            "label": "Имя",
            "type": "text",
        },  # одно поле «Имя» — имя и фамилия
        {
            "i": 1,
            "kind": "text",
            "label": "Контакт",
            "type": "email",
        },  # тип поля важнее подписи
        {
            "i": 2,
            "kind": "one",
            "label": "Английский",
            "options": ["B1", "B2 — Upper"],
        },
        {
            "i": 3,
            "kind": "one",
            "label": "Готовы к переезду?",
            "options": ["Да", "Нет"],
        },
        {"i": 4, "kind": "file", "label": "Cover letter", "accept": ".pdf"},
        {"i": 5, "kind": "text", "label": "Откуда узнали о нас?"},
    ]
    got = form_fields.known_answers(
        qs,
        person,
        {"english": "B2", "relocate": "нет, только удалённо"},
        {"откуда узнали о нас": "hh.ru"},
        "/r.pdf",
    )
    assert got == {
        0: ("Иван Петров", 100, "resume"),
        1: ("ivan@example.com", 100, "resume"),
        2: ("B2 — Upper", 100, "profile"),
        3: ("Нет", 100, "profile"),  # «нет, только удалённо» → «Нет»
        5: ("hh.ru", 100, "learned"),
    }  # сопроводительное — не место для резюме


def test_form_language_decides_whose_words_to_use():
    ru = {"i": 0, "kind": "text", "label": "Telegram"}
    en = {"i": 1, "kind": "text", "label": "Current location (city)"}
    assert not form_fields.is_russian([ru, en])
    assert form_fields.is_russian([ru, {"label": "Ваш город"}])
    # анкета о себе на русском: в английский вопрос слово в слово не пишем
    assert form_fields.known_answers([en], {}, {"city": "Казань"}, {}) == {}
    assert (
        form_fields.known_answers([en], {}, {"city": "Kazan"}, {})[1][0]
        == "Kazan"
    )


def test_worth_learning_skips_documents_consents_and_files():
    assert fa.worth_learning("Есть паспорт РФ?", "one", "Да")
    assert not fa.worth_learning("Серия и номер паспорта", "text", "4010 123")
    assert not fa.worth_learning("Согласие на обработку данных", "check", "да")
    assert not fa.worth_learning("Резюме", "file", "cv.pdf")
    assert not fa.worth_learning("Кем выдан паспорт", "text", "ГУ МВД")
    assert not fa.worth_learning(
        "С политикой обработки персональных данных ознакомлен", "check", "да"
    )
    assert fa.worth_learning("Согласны на командировки?", "one", "Да")


class ReviewWindow:
    """Окно, где анкету проверяет человек."""

    def __init__(self):
        self.current_url = "https://docs.google.com/forms/d/1/viewform"
        self.rows, self.text, self.password = [], "", False

    def execute_script(self, script, *args):
        if script is fa._LOGIN_JS:
            return self.password
        assert script is fa.SNAPSHOT_JS
        return self.rows

    def find_element(self, *args):
        return SimpleNamespace(text=self.text)


def test_sending_by_hand_is_noticed_and_own_answers_are_learned(tmp_path):
    store, link = fa.FormStore(tmp_path), "https://forms.gle/x"
    store.set(
        link,
        state="need",
        company="Acme",
        answers={"Город": "Казань"},
        fields=[{"label": "Возраст", "value": ""}],
    )
    sent, window = [], ReviewWindow()
    look = fa.watch_sending(
        store,
        link,
        {"Город": "Казань", "Телефон": "+79001234567"},
        sent.append,
    )
    window.password = True
    window.rows = [{"label": "Email", "kind": "text", "value": "a@b.c"}]
    assert not look(window)  # страница входа: чужие поля не читаем
    window.password = False
    window.rows = [
        {"label": "Город", "kind": "text", "value": "Казань"},
        {"label": "Телефон", "kind": "text", "value": "+7 900 123-45-67"},
        {"label": "Возраст", "kind": "text", "value": "30"},
        {"label": "Согласие", "kind": "check", "value": "да"},
        {"label": "Рассылка", "kind": "check", "value": "нет"},
    ]
    assert not look(window) and sent == []
    # между страницами Google-анкеты адрес уже formResponse, а полей ещё нет
    window.current_url = "https://docs.google.com/forms/d/1/formResponse"
    rows, window.rows = window.rows, []
    assert not look(window)
    window.rows = rows
    assert not look(window) and store.all()[link]["state"] == "need"
    window.rows, window.text = [], "Ответ записан"
    assert look(window)
    rec = store.all()[link]
    assert (rec["state"], rec["by"]) == ("gone", "you")
    assert rec["fields"] == [
        {"label": "Возраст", "value": "30", "conf": 100, "src": "you"}
    ]
    assert sent == [{"Возраст": "30"}]  # остальное вписал агент


def _card(tmp_path, **answers):
    store = fa.FormStore(tmp_path)
    store.set(LINK, state="check", company="Acme", answers=answers)
    return store


def test_send_button_sends_exactly_the_card(tmp_path, monkeypatch):
    monkeypatch.setattr(fa, "open_page", lambda d, link: ["page"])
    page = [{"i": 0, "label": "ФИО"}, {"i": 1, "label": "Возраст"}]
    store = _card(tmp_path, ФИО="Пётр", Возраст="30")
    driver, sent = FakeDriver(page), []

    def send(d):
        sent.append(dict(d.filled))
        return "gone"

    # свой ответ агента не подменяет исправленный человеком
    own = lambda qs: {
        q["i"]: ("Другой", 100, "resume") for q in qs
    }  # noqa: E731
    rec = fa.send_saved(driver, LINK, store, own, send)
    assert sent == [{(0, 0): "Пётр", (0, 1): "30"}]
    assert (rec["state"], rec["by"]) == ("gone", "you")


def test_send_button_stops_when_the_form_differs(tmp_path, monkeypatch):
    monkeypatch.setattr(fa, "open_page", lambda d, link: ["page"])
    # появился обязательный вопрос, которого человек не видел
    store = _card(tmp_path, ФИО="Пётр")
    page = [{"i": 0, "label": "ФИО"}, {"i": 1, "label": "Возраст"}]
    rec = fa.send_saved(
        FakeDriver(page), LINK, store, lambda qs: {}, never_send
    )
    assert rec["state"] == "need"
    # в поле стоит то, чего в карточке нет
    store = _card(tmp_path, ФИО="Пётр")
    page = [
        {"i": 0, "label": "ФИО"},
        {"i": 1, "label": "Город", "had": True, "required": False},
    ]
    driver = FakeDriver(page)
    driver.filled[(0, 1)] = "Омск"
    rec = fa.send_saved(driver, LINK, store, lambda qs: {}, never_send)
    assert rec["state"] == "check"
    # пустая страница и непонятный итог — не «отправлено»
    rec = fa.send_saved(FakeDriver([]), LINK, store, lambda qs: {}, never_send)
    assert rec["state"] == "check"
    store = _card(tmp_path, ФИО="Пётр")

    def broken(driver):
        raise RuntimeError("окно пропало после нажатия")

    rec = fa.send_saved(
        FakeDriver([{"i": 0, "label": "ФИО"}]),
        LINK,
        store,
        lambda qs: {},
        broken,
    )
    assert rec["state"] == "need" and "проверьте" in rec["note"]


@pytest.mark.parametrize(
    "template, typed",
    [("ДД.ММ.ГГГГ", "12031995"), ("MM/DD/YYYY", "03121995")],
)
def test_segment_calendar_takes_the_order_from_its_template(template, typed):
    """Календарь Яндекс Форм: дату набирают по частям, порядок — из шаблона."""

    class Box:
        keys = ""

        def click(self):
            pass

        def get_attribute(self, name):
            return template

        def send_keys(self, keys):
            self.keys += "".join(k for k in keys if k.isdigit())

    box = Box()
    assert form_fields._type_mask(box, "12.03.1995")
    assert box.keys == typed
    assert not form_fields._type_mask(Box(), "в марте")


@pytest.mark.parametrize(
    "kind, label, options, want",
    [
        ("check", "Согласен на обработку персональных данных", [], "да"),
        ("many", "Обработка персональных данных", ["Согласен(на)"], 0),
        ("one", "С политикой конфиденциальности ознакомлен", ["Нет", "Да"], 1),
        ("check", "I have read the Privacy Policy", [], "да"),
        ("one", "Согласие на персональные данные", ["Не согласен", "Да"], 1),
        (
            "check",
            "Согласен на обработку персональных данных и рассылку",
            [],
            "",
        ),
        ("one", "Опыт обработки персональных данных?", ["Да", "Нет"], ""),
        ("check", "Согласен на переезд", [], ""),
    ],
)
def test_agent_gives_personal_data_consent_itself(kind, label, options, want):
    q = {"i": 1, "kind": kind, "label": label, "options": options}
    got = form_fields.known_answers([q], {}, {}, {}).get(1, ("",))[0]
    assert got == (options[want] if isinstance(want, int) else want)


@pytest.mark.parametrize(
    "kind, label, bad",
    [
        ("text", "Серия и номер паспорта", True),
        ("text", "СНИЛС", True),
        ("text", "ИНН", True),
        ("file", "Скан паспорта (разворот)", True),
        ("text", "Номер банковской карты", True),
        ("text", "Passport number", True),
        ("check", "Есть паспорт гражданина РФ, номер готов назвать", False),
        ("text", "Есть ли у вас СНИЛС и ИНН?", False),
        ("text", "Номер карты лояльности Магнит", False),
        ("text", "Опишите опыт с картами Яндекса", False),
        ("text", "Номер телефона", False),
    ],
)
def test_requests_for_documents_are_recognised(kind, label, bad):
    q = {"i": 1, "kind": kind, "label": label}
    assert bool(form_fields.asks_documents([q])) is bad


def test_form_asking_for_passport_is_dropped(tmp_path):
    """Ни ИИ, ни поля, ни «Отправить» — и в карточке нечего заполнять."""
    store = fa.FormStore(tmp_path)
    driver = FakeDriver(
        [
            {"i": 0, "kind": "text", "label": "Имя", "options": []},
            {"i": 1, "kind": "text", "label": "СНИЛС", "options": []},
        ]
    )

    def never_ask(system, user):
        raise AssertionError("ИИ не спрашиваем")

    rec = fa.process(
        driver,
        ITEM,
        prefs(mode="agent"),
        store,
        filled_ok,
        never_ask,
        "",
        send=never_send,
    )
    assert rec["state"] == "fail" and "СНИЛС" in rec["note"]
    assert not driver.filled and rec["fields"] == []
