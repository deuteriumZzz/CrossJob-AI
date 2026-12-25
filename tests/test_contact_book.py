import tempfile
from datetime import datetime
from pathlib import Path

from backend.api import context
from backend.api.services import companies as companies_service
from backend.api.services import errors as errors_service
from backend.contacts.contact_book import ContactBook, contacts_from_text
from backend.contacts.telegram_conversations import TelegramConversations
from backend.jobs.job import Job
from backend.platforms.telegram import pipeline as telegram_pipeline


def test_contacts_from_text():
    text = (
        "Пишите @anna_hr или на hr [at] acme [dot] ru, анкета: "
        "t.me/acme_jobs_bot. "
        "Профиль: https://www.linkedin.com/in/anna-k/ . Почта anna@acme.io. "
        "Канал @python_jobs_channel"
    )
    found = {
        (c["kind"], c["value"])
        for c in contacts_from_text(text, exclude=("python_jobs_channel",))
    }
    assert found == {
        ("email", "hr@acme.ru"),
        ("email", "anna@acme.io"),
        ("telegram", "anna_hr"),
        ("telegram", "acme_jobs_bot"),
        ("linkedin", "https://www.linkedin.com/in/anna-k"),
    }
    # "@acme" внутри адреса — не Telegram
    assert ("telegram", "acme") not in found


def test_contact_book_merges_by_company_and_dedupes():
    with tempfile.TemporaryDirectory() as tmp:
        book = ContactBook(Path(tmp))
        key = book.add(
            "ООО «Acme»",
            [{"kind": "email", "value": "HR@acme.ru", "source": "a"}],
            vacancy={"title": "Dev", "link": "https://j/1", "source": "hh"},
        )
        assert (
            book.add(
                "Acme",
                [
                    {"kind": "email", "value": "hr@acme.ru", "source": "b"},
                    {"kind": "telegram", "value": "anna_hr", "source": "b"},
                ],
                vacancy={
                    "title": "Dev",
                    "link": "https://j/1",
                    "source": "hh",
                },
            )
            == key
        )
        card = book.get(key)
        assert [c["value"] for c in card["contacts"]] == [
            "HR@acme.ru",
            "anna_hr",
        ]
        assert len(card["vacancies"]) == 1
        # пост без компании — отдельная карточка по контакту
        assert (
            book.add(
                "", [{"kind": "telegram", "value": "solo_hr", "source": "c"}]
            )
            == "@solo_hr"
        )
        assert book.add("", []) == ""


def test_collect_telegram_post_fills_job_and_book(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        monkeypatch.setattr(
            telegram_pipeline,
            "parse_post",
            lambda text, key: {
                "company": "Acme",
                "role": "Python Backend Developer",
                "salary": "от 250 000 ₽",
            },
        )
        job = Job(
            role="🔥 Вакансия!!!",
            source="telegram",
            link="https://t.me/geekjobs/5",
            description="Acme ищет Python Backend. Пишите @anna_hr или "
            "jobs@acme.ru. #geekjobs @geekjobs",
        )
        params = {
            "outputFileDirectory": Path(tmp),
            "telegram": {"llm_vacancy_filter": False},
        }
        # ИИ-проверка выключена — пост разобран, но в Базу ничего: контакты
        # из постов попадают туда только после проверки или отправки.
        assert telegram_pipeline._collect_telegram_post(
            params, "key", job, "geekjobs"
        )
        assert (job.company, job.role, job.salary) == (
            "Acme",
            "Python Backend Developer",
            "от 250 000 ₽",
        )
        assert ContactBook(Path(tmp)).all() == {}

        # Проверка включена: в Базу — только email, выбранный ИИ; @anna_hr
        # остаётся в посте до отправки сообщения.
        params["telegram"] = {"llm_vacancy_filter": True}
        checked = []
        monkeypatch.setattr(
            telegram_pipeline,
            "_llm_check_post",
            lambda text, key, emails, *_: checked.append(emails)
            or (True, "jobs@acme.ru"),
        )
        assert telegram_pipeline._collect_telegram_post(
            params, "key", job, "geekjobs"
        )
        assert checked == [["jobs@acme.ru"]]
        (card,) = ContactBook(Path(tmp)).all().values()
        assert card["company"] == "Acme"  # не по email, а по компании
        assert [c["value"] for c in card["contacts"]] == ["jobs@acme.ru"]
        assert card["contacts"][0]["source"] == "пост в @geekjobs"
        assert card["vacancies"][0]["text"].startswith("Acme ищет")

        # «Не вакансия» (резюме, реклама) — пост пропускается, База не растёт.
        monkeypatch.setattr(
            telegram_pipeline, "_llm_check_post", lambda *args: (False, "")
        )
        verdict = telegram_pipeline._collect_telegram_post(
            params, "key", job, "geekjobs"
        )
        assert verdict is False
        assert len(ContactBook(Path(tmp)).all()) == 1

        # ИИ недоступен — None: пост не теряем, но search_telegram не шлёт
        # по нему автосообщение (как шлюз с пометкой «не проверено ИИ»).
        monkeypatch.setattr(
            telegram_pipeline, "_llm_check_post", lambda *args: None
        )
        assert (
            telegram_pipeline._collect_telegram_post(params, "key", job, "x")
            is None
        )


def test_contacts_status_and_backfill(client):
    ctx = context.get_ctx()
    ctx.applied_log.record(
        Job(
            role="Dev",
            company="Multiply",
            link="https://j/m",
            source="direct",
            external_id="m",
        ),
        "",
        "",
        "dry_run",
        7,
        [],
        contacts=["jobs@multiply.cloud"],
    )
    cards = companies_service.get_contacts(
        context.get_ctx()
    )  # первый вызов переносит старые контакты
    assert [(c["company"], c["status"]) for c in cards] == [
        ("Multiply", "new")
    ]

    book = ContactBook(ctx.output_folder)
    book.add(
        "Acme",
        [{"kind": "telegram", "value": "anna_hr", "source": "пост"}],
        vacancy={
            "title": "Python Dev",
            "link": "https://t.me/x/1",
            "source": "telegram",
            "text": "Ищем Python-разработчика",
        },
    )
    TelegramConversations(
        ctx.output_folder / "telegram_conversations.json"
    ).record_outbound("anna_hr", "Привет", "https://t.me/x/1")
    statuses = {
        c["company"]: c["status"]
        for c in companies_service.get_contacts(context.get_ctx())
    }
    assert statuses == {"Multiply": "new", "Acme": "written"}


def test_dossier_collects_from_site_pages(monkeypatch):
    import httpx

    from backend.outreach import dossier

    pages = {
        "https://acme.io": "<style>@media x{}</style><a "
        'href="/careers">Careers</a>'
        '<a href="https://other.com/jobs">x</a>',
        "https://acme.io/careers": "Write jobs@acme.io or <a "
        'href="https://t.me/acme_hr">TG</a>'
        ' <a href="https://www.linkedin.com/in/anna-acme/">Anna</a>',
    }

    def fake_get(url, **kw):
        if url not in pages:
            raise httpx.ConnectError("nope")
        return httpx.Response(
            200, text=pages[url], request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(dossier.httpx, "get", fake_get)
    card = {
        "company": "Acme",
        "website": "",
        "contacts": [
            {"kind": "email", "value": "x@gmail.com"},
            {"kind": "email", "value": "old@acme.io"},
        ],
        "vacancies": [],
    }
    assert dossier.candidate_websites(card) == ["acme.io"]
    result = dossier.collect_dossier(card)
    assert result["website"] == "https://acme.io"
    found = {(c["kind"], c["value"], c["source"]) for c in result["contacts"]}
    assert found == {
        ("email", "jobs@acme.io", "сайт: /careers"),
        ("telegram", "acme_hr", "сайт: /careers"),
        (
            "linkedin",
            "https://www.linkedin.com/in/anna-acme",
            "сайт: /careers",
        ),
    }


def test_dossier_reports_hunter_api_errors(monkeypatch):
    """Раньше любая ошибка Hunter (неверный ключ, исчерпанный лимит,
    сеть) глушилась except httpx.HTTPError: pass — "+0 контактов"
    выглядело неотличимо от "у компании правда нет HR-почт в Hunter"."""
    import httpx

    from backend.outreach import dossier

    monkeypatch.setattr(
        dossier.httpx,
        "get",
        lambda url, **kw: httpx.Response(
            200, text="", request=httpx.Request("GET", url)
        ),
    )
    card = {
        "company": "Acme",
        "website": "https://acme.io",
        "contacts": [],
        "vacancies": [],
    }

    def raise_status(status):
        def _raise(domain, key):
            request = httpx.Request(
                "GET", "https://api.hunter.io/v2/email-count"
            )
            response = httpx.Response(status, request=request)
            raise httpx.HTTPStatusError(
                str(status), request=request, response=response
            )

        return _raise

    monkeypatch.setattr(dossier, "hunter_hr_contacts", raise_status(401))
    result = dossier.collect_dossier(card, hunter_key="bad-key")
    assert "ключ" in result["hunter_error"]

    monkeypatch.setattr(dossier, "hunter_hr_contacts", raise_status(429))
    result = dossier.collect_dossier(card, hunter_key="a-key")
    assert "лимит" in result["hunter_error"]

    monkeypatch.setattr(
        dossier,
        "hunter_hr_contacts",
        lambda domain, key: (_ for _ in ()).throw(httpx.ConnectError("nope")),
    )
    result = dossier.collect_dossier(card, hunter_key="a-key")
    assert "сеть" in result["hunter_error"]

    # Без ключа Hunter вообще не спрашиваем — не сообщать пустую ошибку.
    monkeypatch.setattr(dossier, "hunter_hr_contacts", raise_status(401))
    result = dossier.collect_dossier(card, hunter_key="")
    assert result["hunter_error"] == ""


def test_error_text_is_plain_words_without_addresses():
    url = "for url 'https://www.linkedin.com/jobs/search/?keywords=Python'"
    for raw, words in (
        (f"Redirect response '303 See Other' {url}", "перенаправила"),
        (f"Client error '403 Forbidden' {url}", "не пустил"),
        (f"Server error '502 Bad Gateway' {url}", "На стороне сайта"),
        ("The read operation timed out", "не ответил вовремя"),
        ("[Errno 8] nodename nor servname provided", "Нет связи"),
        ("'NoneType' object has no attribute 'text'", "Внутренний сбой"),
        ("GeekJob не ответил: https://geekjob.ru/x?a=1", "GeekJob не ответил"),
    ):
        got = errors_service.classify_error(raw)
        assert words in got["summary"], raw
        assert "http" not in got["summary"] and got["detail"] == raw


def test_rate_limit_says_until_when():
    raw = "LinkedIn returned HTTP 429, HTTP cooldown until 1798187520"
    got = errors_service.classify_error(raw)
    until = datetime.fromtimestamp(1798187520).astimezone()
    assert got["kind"] == "wait" and got["until"] == until.isoformat()
    assert f"Жду до {until:%H:%M}" in got["summary"]
    assert "подождать" in errors_service.classify_error("HTTP 429")["summary"]


def test_classify_error_does_not_mistake_stack_addresses_for_401():
    raw = (
        "Message: timeout: Timed out receiving message from renderer: 75.000\n"
        "Stacktrace:\n0   chromedriver   0x00000001072ac93a chromedriver + "
        "4098362\n"
        "1   chromedriver   0x0000000106f401f5 chromedriver + 442869"
    )
    assert "не загрузилась" in errors_service.classify_error(raw)["summary"]
    assert (
        "API-ключ"
        not in errors_service.classify_error("stack 0x0000000106f401f5")[
            "summary"
        ]
    )
    assert (
        "API-ключ"
        in errors_service.classify_error("Error code: 401 - invalid key")[
            "summary"
        ]
    )
    assert (
        "Chrome закрылся"
        in errors_service.classify_error(
            "Message: invalid session id: session deleted as the browser "
            "has closed the connection"
        )["summary"]
    )
