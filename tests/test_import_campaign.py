import json
import tempfile
from pathlib import Path

from backend.api import context
from backend.api.services import campaigns as campaigns_service
from backend.api.services import companies as companies_service
from backend.contacts import drafts as drafts_module
from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import DraftStore
from backend.outreach import campaign as camp
from backend.outreach import (
    campaign_sender,
    draft_sender,
    mail_guard,
    mail_replies,
)
from backend.resume import plain_text


def test_full_campaign_from_base(client, monkeypatch):
    ctx = context.get_ctx()
    # компанию и адрес агент кладёт в базу сам (досье сайта, тексты вакансий)
    ContactBook(ctx.output_folder).add(
        "Acme",
        [
            {
                "kind": "email",
                "value": "hr@acme.io",
                "name": "Анна",
                "source": "сайт acme.io",
            }
        ],
        website="acme.io",
        emphasis="финтех, Python",
    )
    info = campaigns_service.get_campaigns(context.get_ctx())
    assert info["available"] == 1 and info["sources"] == {"Досье компаний": 1}
    campaign = client.post("/api/campaigns", json={}).json()
    cid = campaign["id"]
    assert campaign["stats"]["pending"] == 1

    # Фоновые задачи — синхронно и без пауз.
    monkeypatch.setattr(camp.CampaignJob, "start", lambda self: self.run())
    monkeypatch.setattr(camp, "PAUSE_SECONDS", (0, 0))
    monkeypatch.setattr(
        campaign_sender.mail_guard, "_in_window", lambda moment, s: True
    )  # тест не зависит от часа
    monkeypatch.setattr(
        campaign_sender.mail_guard, "human_pause", lambda p, now=None: 0
    )
    monkeypatch.setattr(
        campaign_sender,
        "generate_company_email",
        lambda resume, name, position, card, contact, key, parameters: {
            "subject": "Python Dev Application — Ann",
            "text": "Hello Acme",
        },
    )
    (ctx.config["dataFolder"] / "resume.pdf").write_bytes(b"%PDF")
    ctx.llm_api_key = "key"
    view = client.post(f"/api/campaigns/{cid}/prepare", json={}).json()
    assert view["stats"]["draft"] == 1
    draft = DraftStore(ctx.output_folder / drafts_module.HR_DRAFTS_FILE).get(
        view["items"][0]["code"]
    )
    assert draft["channel"] == "email" and draft["subject"].startswith(
        "Python Dev Application"
    )
    # Черновик виден во «Входящих» и статус контакта — «черновик».
    assert {
        c["company"]: c["status"]
        for c in companies_service.get_contacts(context.get_ctx())
    }["Acme"] == "draft"

    assert (
        client.post(f"/api/campaigns/{cid}/send", json={}).status_code == 400
    )  # почта не подключена
    ctx.secrets_file.write_text(
        ctx.secrets_file.read_text()
        + "\nemail:\n  address: me@gmail.com\n  app_password: p\n",
        encoding="utf-8",
    )
    sent = []
    monkeypatch.setattr(
        draft_sender, "send_email", lambda creds, m: sent.append(m) or "<id>"
    )
    view = client.post(f"/api/campaigns/{cid}/send", json={}).json()
    assert view["stats"]["sent"] == 1 and sent[0]["To"] == "hr@acme.io"
    assert sent[0].get_payload()[1].get_filename() == "resume.pdf"
    assert {
        c["company"]: c["status"]
        for c in companies_service.get_contacts(context.get_ctx())
    }["Acme"] == "written"

    # Ответ и возврат.
    monkeypatch.setattr(
        mail_replies, "bounced_addresses", lambda creds, emails: set()
    )
    monkeypatch.setattr(
        mail_replies, "senders_replied", lambda creds, emails: {"hr@acme.io"}
    )
    mail_replies._check_campaign_mail(
        ctx.config, {"address": "me@gmail.com", "app_password": "p"}
    )
    view = campaigns_service.get_campaigns(context.get_ctx())["campaigns"][0]
    assert view["stats"]["replied"] == 1


def test_daily_limit_stops_campaign_and_keeps_drafts(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        store = camp.CampaignStore(out)
        cid = store.create(
            "t",
            [
                {"key": "a", "email": "a@x.io", "company": "A"},
                {"key": "b", "email": "b@x.io", "company": "B"},
            ],
        )
        calls = []

        def step(email):
            calls.append(email)
            return (
                "Дневной лимит писем (20) исчерпан"
                if email == "a@x.io"
                else None
            )

        job = camp.CampaignJob(
            cid, "send", ["a@x.io", "b@x.io"], step, pause=False
        )
        job.run()
        assert calls == ["a@x.io"] and "лимит" in job.message


def test_edit_and_skip_campaign_letter(client):
    ctx = context.get_ctx()
    store = camp.CampaignStore(ctx.output_folder)
    cid = store.create("t", [{"key": "a", "email": "a@x.io", "company": "A"}])
    drafts = DraftStore(ctx.output_folder / drafts_module.HR_DRAFTS_FILE)
    code = drafts.add(
        "a@x.io",
        "old",
        "email",
        "",
        channel="email",
        subject="S",
        campaign=cid,
    )
    store.update_item(cid, "a@x.io", status="draft", code=code)

    assert (
        client.put(f"/api/hr-drafts/{code}", json={"text": "new"}).status_code
        == 200
    )
    item = campaigns_service.get_campaigns(context.get_ctx())["campaigns"][0][
        "items"
    ][0]
    assert item["text"] == "new" and item["subject"] == "S"

    client.post(f"/api/hr-drafts/{code}/skip")
    assert store.get(cid)["items"]["a@x.io"]["status"] == "skipped"
    assert (
        client.put(f"/api/hr-drafts/{code}", json={"text": "x"}).status_code
        == 404
    )


def test_campaign_follow_up_in_same_thread(client, monkeypatch):
    from datetime import datetime, timedelta

    ctx = context.get_ctx()
    store = camp.CampaignStore(ctx.output_folder)
    book = campaign_sender.ContactBook(
        ctx.output_folder
    )  # адресаты есть в базе контактов
    contact = {"kind": "email", "source": "t", "source_url": ""}
    key_a = book.add("A", [{**contact, "value": "a@x.io"}])
    key_b = book.add("B", [{**contact, "value": "b@x.io"}])
    cid = store.create(
        "t",
        [
            {"key": key_a, "email": "a@x.io", "company": "A"},
            {"key": key_b, "email": "b@x.io", "company": "B"},
        ],
    )
    old = (datetime.now().astimezone() - timedelta(days=8)).isoformat()
    store.update_item(
        cid,
        "a@x.io",
        status="sent",
        sent_at=old,
        message_id="<m1>",
        subject="Python Developer Application — Ann",
    )
    store.update_item(
        cid,
        "b@x.io",
        status="sent",
        sent_at=datetime.now().astimezone().isoformat(),
    )
    mail_replies._draft_campaign_follow_ups(ctx.config, store, replied=set())
    mail_replies._draft_campaign_follow_ups(
        ctx.config, store, replied=set()
    )  # второй раз — не дублирует

    items = {
        i["email"]: i
        for i in campaigns_service.get_campaigns(context.get_ctx())[
            "campaigns"
        ][0]["items"]
    }
    assert (
        items["a@x.io"]["follow_up_text"] == mail_replies.FOLLOW_UP_TEXT_EN
        and not items["b@x.io"]["follow_up_text"]
    )
    draft = DraftStore(ctx.output_folder / drafts_module.HR_DRAFTS_FILE).get(
        items["a@x.io"]["follow_up_code"]
    )
    assert (
        draft["in_reply_to"] == "<m1>"
        and draft["subject"] == "Re: Python Developer Application — Ann"
    )

    ctx.secrets_file.write_text(
        ctx.secrets_file.read_text()
        + "\nemail:\n  address: me@gmail.com\n  app_password: p\n",
        encoding="utf-8",
    )
    sent = []
    monkeypatch.setattr(
        draft_sender, "send_email", lambda creds, m: sent.append(m) or "<m2>"
    )
    monkeypatch.setattr(camp.CampaignJob, "start", lambda self: self.run())
    monkeypatch.setattr(camp, "PAUSE_SECONDS", (0, 0))
    view = client.post(f"/api/campaigns/{cid}/followups", json={}).json()
    assert (
        sent[0]["In-Reply-To"] == "<m1>" and not sent[0].is_multipart()
    )  # без вложения
    assert view["stats"]["followed_up"] == 1 and view["stats"]["sent"] == 2


def test_candidate_name_from_resume_pdf_not_template(tmp_path, monkeypatch):
    import pdfminer.high_level as hl

    pdf = tmp_path / "resume.pdf"
    pdf.write_bytes(b"%PDF")
    monkeypatch.setattr(
        hl,
        "extract_text",
        lambda *a, **k: "\nПетров Иван\nМужчина, 32 года\n",
    )
    template = tmp_path / "plain_text_resume.yaml"
    template.write_text(
        "personal_information:\n  name: '[Your Name]'\n  surname: '[Your "
        "Surname]'\n",
        encoding="utf-8",
    )
    params = {"dataFolder": tmp_path, "plainTextResumeFile": template}
    assert plain_text.is_template_resume(template)
    assert plain_text.candidate_name(params, pdf) == "Петров Иван"
    # PDF без узнаваемой строки-имени и шаблонный yaml — лучше пусто, чем
    # «[Your Name]».
    monkeypatch.setattr(
        hl, "extract_text", lambda *a, **k: "Резюме: +7 953 000"
    )
    assert plain_text.candidate_name(params, pdf) == ""


def test_daily_backup_keeps_a_week(tmp_path):
    from datetime import date, timedelta

    from backend.core.backup import daily_backup

    out = tmp_path / "output"
    out.mkdir()
    (out / "contact_book.json").write_text("{}", encoding="utf-8")
    start = date(2026, 9, 1)
    for i in range(10):
        daily_backup(out, start + timedelta(days=i))
    assert (
        daily_backup(out, start + timedelta(days=9)) is None
    )  # второй раз за день — не копируем
    days = sorted(p.name for p in (tmp_path / "backups").iterdir())
    assert len(days) == 7 and days[-1] == "2026-09-10"
    assert (tmp_path / "backups" / "2026-09-10" / "contact_book.json").exists()


def test_daily_backup_race_does_not_warn(tmp_path):
    """daily_backup() запускается и из планировщика, и из context.get_ctx()
    — на старте приложения оба могут почти одновременно пройти
    "target.exists() == False" и оба вызвать mkdir(); кто-то один
    выигрывает, второй должен молча уйти, а не пугать пользователя
    предупреждением про уже сделанную копию (наблюдалось в реальном
    логе: "File exists" при старте). loguru не ловится через caplog
    (это не stdlib logging) — патчим logger напрямую, как уже делает
    test_linkedin_easy_apply.py для того же logger."""
    from datetime import date
    from unittest.mock import patch

    from backend.core.backup import daily_backup

    out = tmp_path / "output"
    out.mkdir()
    (out / "contact_book.json").write_text("{}", encoding="utf-8")
    with patch("pathlib.Path.mkdir", side_effect=FileExistsError()), patch(
        "backend.core.backup.logger"
    ) as fake_logger:
        result = daily_backup(out, date(2026, 9, 1))
    assert result is None
    fake_logger.warning.assert_not_called()


def test_base_bulk_actions_and_domain_merge(client):
    ctx = context.get_ctx()
    book = ContactBook(ctx.output_folder)
    book.add(
        "Acme",
        [
            {
                "kind": "email",
                "value": "hr@acme.io",
                "source": "файл a.csv, строка 2",
            }
        ],
        website="acme.io",
    )
    book.add(
        "ACME LLC",
        [{"kind": "email", "value": "jobs@acme.io", "source": "пост в @chan"}],
    )  # тот же домен
    book.add(
        "Beta",
        [
            {
                "kind": "email",
                "value": "hr@beta.dev",
                "source": "текст вакансии",
            }
        ],
    )
    cards = {
        c["company"]: c
        for c in companies_service.get_contacts(context.get_ctx())
    }
    assert (
        set(cards) == {"Acme", "Beta"} and len(cards["Acme"]["contacts"]) == 2
    )
    assert cards["Acme"]["source_kinds"] == ["file", "telegram"] and cards[
        "Acme"
    ]["last"]["text"].startswith("добавлен")

    client.post(
        "/api/contacts/bulk",
        json={"keys": [cards["Beta"]["key"]], "action": "skip"},
    )
    assert {
        c["company"]: c["status"]
        for c in companies_service.get_contacts(context.get_ctx())
    }["Beta"] == "skip"
    assert (
        campaigns_service.get_campaigns(context.get_ctx())["available"] == 1
    )  # «не писать» в рассылку не идёт

    client.post(
        "/api/contacts/bulk",
        json={"keys": [cards["Acme"]["key"]], "action": "delete"},
    )
    assert [
        c["company"] for c in companies_service.get_contacts(context.get_ctx())
    ] == ["Beta"]

    book.add(
        "Acme", [{"kind": "email", "value": "hr@acme.io", "source": "файл"}]
    )
    campaign = client.post(
        "/api/campaigns", json={"keys": [cards["Acme"]["key"]]}
    ).json()
    assert campaign["stats"]["total"] == 1 and campaign["name"].startswith(
        "Выбранные (1)"
    )


def test_company_blacklist_applies_to_base(client):
    ctx = context.get_ctx()
    ContactBook(ctx.output_folder).add(
        "ООО Ромашка",
        [
            {
                "kind": "email",
                "value": "hr@romashka.ru",
                "source": "текст вакансии",
            }
        ],
    )
    ctx.config["company_blacklist"] = ["Ромашка"]
    assert (
        companies_service.get_contacts(context.get_ctx())[0]["status"]
        == "skip"
    )
    assert campaigns_service.get_campaigns(context.get_ctx())["available"] == 0


def test_ui_files_are_not_served_stale(client):
    assert client.get("/style.css").headers.get("cache-control") == "no-cache"


def test_company_sites_collect_into_base_for_campaign(client):
    """«Сайты компаний» кладут компании в Базу: с email — сразу в рассылку,
    без email — тоже видны под фильтром «sites»."""
    ctx = context.get_ctx()
    book = ContactBook(ctx.output_folder)
    vacancy = lambda n: {  # noqa: E731
        "title": "Python dev",
        "link": f"https://x/{n}",
        "source": "direct",
    }  # noqa: E731
    book.add(
        "Acme",
        [
            {
                "kind": "email",
                "value": "jobs@acme.io",
                "source": "Сайты компаний: текст вакансии",
            }
        ],
        vacancy=vacancy(1),
    )
    book.add("NoMail Inc", [], vacancy=vacancy(2))
    cards = {
        c["company"]: c
        for c in companies_service.get_contacts(context.get_ctx())
    }
    assert cards["Acme"]["source_kinds"] == ["sites"]
    assert cards["NoMail Inc"]["source_kinds"] == ["sites"]
    s = campaigns_service.get_direct_summary(context.get_ctx())
    assert (s["in_base"], s["added_week"], s["ready"]) == (2, 2, 1)
    created = client.post(
        "/api/campaigns", json={"source": "Сайты компаний"}
    ).json()
    assert len(created["items"]) == 1


def test_verified_telegram_email_joins_running_all_campaign(
    client,
):
    """Из постов в Базу теперь попадает только email, который ИИ
    подтвердил в вакансии (мусор отсекается до Базы) — такой адрес идёт в
    уже идущую рассылку «всем» сам, без отдельной галочки."""
    ctx = context.get_ctx()
    book = ContactBook(ctx.output_folder)
    book.add(
        "",
        [
            {
                "kind": "email",
                "value": "hr@example.com",
                "source": "пост в @somechannel",
            }
        ],
        vacancy={
            "title": "Python developer",
            "link": "https://t.me/somechannel/1",
            "source": "telegram",
        },
    )
    store = camp.CampaignStore(ctx.output_folder)
    campaign_id = store.create("Все источники", [])
    store.update(campaign_id, scope="all", batch_day="2026-01-01")

    assert campaigns_service.absorb_new_companies(ctx) == 1
    assert "hr@example.com" in store.get(campaign_id)["items"]


def test_campaign_prepares_in_daily_batches(monkeypatch):
    """3 адреса при лимите 2: сегодня — 2 письма, остальное ждёт; на
    следующий день, когда порция ушла, готовится следующая."""
    with tempfile.TemporaryDirectory() as tmp:
        out, data = Path(tmp) / "out", Path(tmp) / "data"
        out.mkdir()
        data.mkdir()
        (data / plain_text.RESUME_PDF).write_bytes(b"%PDF")
        params = {
            "outputFileDirectory": out,
            "dataFolder": data,
            "direct": {"email_daily_limit": 2},
        }
        monkeypatch.setattr(camp.CampaignJob, "start", lambda self: self.run())
        monkeypatch.setattr(
            campaign_sender, "candidate_name", lambda *a: "Ann"
        )
        monkeypatch.setattr(
            campaign_sender,
            "generate_company_email",
            lambda *a: {"subject": "s", "text": "t"},
        )
        store = camp.CampaignStore(out)
        cid = store.create(
            "t",
            [{"key": k, "email": f"{k}@x.io", "company": k} for k in "abc"],
        )

        campaign_sender.start_campaign_job(params, "key", cid, "prepare")
        stats = lambda: camp.campaign_stats(store.get(cid))  # noqa: E731
        assert (stats()["draft"], stats()["pending"]) == (2, 1)

        campaign_sender._prepare_campaign_batches(
            params, "key"
        )  # тот же день — ждём
        assert stats()["pending"] == 1
        for email in ("a@x.io", "b@x.io"):
            store.update_item(cid, email, status="sent")
        store.update(
            cid, batch_day="2000-01-01", sending=True
        )  # «вчера» нажали «Начать отправку»
        campaign_sender._prepare_campaign_batches(params, "key")
        assert (stats()["draft"], stats()["pending"]) == (1, 0)
        # Новая порция не уходит сама — ждёт «Отправить все».
        assert store.get(cid)["sending"] is False
        started = []
        monkeypatch.setattr(
            campaign_sender.mail_guard,
            "plan",
            lambda *a, **k: {"can_send": True},
        )
        monkeypatch.setattr(
            campaign_sender,
            "start_campaign_job",
            lambda *a, **k: started.append(a[3]),
        )
        campaign_sender.check_campaign_sending(params, "key")
        assert started == []


def test_campaign_skips_contact_already_written_from_bot(monkeypatch):
    """Письмо ушло кнопкой под постом Telegram-парсера — рассылка второе не
    шлёт: ни при подготовке, ни если её черновик уже был готов."""
    with tempfile.TemporaryDirectory() as tmp:
        out, data = Path(tmp) / "out", Path(tmp) / "data"
        out.mkdir()
        data.mkdir()
        (data / plain_text.RESUME_PDF).write_bytes(b"%PDF")
        params = {
            "outputFileDirectory": out,
            "dataFolder": data,
            "direct": {"email_daily_limit": 10},
        }
        monkeypatch.setattr(camp.CampaignJob, "start", lambda self: self.run())
        monkeypatch.setattr(
            campaign_sender, "candidate_name", lambda *a: "Ann"
        )
        monkeypatch.setattr(
            campaign_sender,
            "generate_company_email",
            lambda *a: {"subject": "s", "text": "t"},
        )
        book = ContactBook(out)
        for company, email in (("A", "hr@a.io"), ("B", "hr@b.io")):
            book.add(
                company, [{"kind": "email", "value": email, "source": "t"}]
            )
        book.update_contact("hr@a.io", sent_at="2026-09-01T10:00:00+03:00")
        store = camp.CampaignStore(out)
        cid = store.create(
            "t",
            [
                {"key": "a", "email": "hr@a.io", "company": "A"},
                {"key": "b", "email": "hr@b.io", "company": "B"},
            ],
        )

        campaign_sender.start_campaign_job(params, "key", cid, "prepare")
        items = store.get(cid)["items"]
        assert items["hr@a.io"]["status"] == "skipped"
        assert items["hr@b.io"]["status"] == "draft"

        # Пока черновик ждал «Отправить все», вы написали из бота.
        book.update_contact("hr@b.io", sent_at="2026-09-02T10:00:00+03:00")
        monkeypatch.setattr(
            campaign_sender.mail_guard,
            "plan",
            lambda *a, **k: {"can_send": True},
        )
        monkeypatch.setattr(
            campaign_sender.mail_guard, "human_pause", lambda *a: 0
        )
        sent = []
        monkeypatch.setattr(
            campaign_sender,
            "send_hr_draft",
            lambda *a, **k: sent.append(a) or "",
        )
        campaign_sender.start_campaign_job(params, "key", cid, "send")
        assert sent == []
        assert store.get(cid)["items"]["hr@b.io"]["status"] == "skipped"
        assert DraftStore(out / drafts_module.HR_DRAFTS_FILE).all() == {}


def test_campaign_uses_language_specific_resume_for_each_company(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        out, data = Path(tmp) / "out", Path(tmp) / "data"
        out.mkdir()
        data.mkdir()
        (data / "telegram").mkdir()
        ru_resume = data / "telegram" / "backend_ru.pdf"
        en_resume = data / "telegram" / "backend_en.pdf"
        ru_resume.write_bytes(b"%PDF")
        en_resume.write_bytes(b"%PDF")
        secrets = data / "secrets.yaml"
        secrets.write_text(
            "email:\n  address: me@gmail.com\n  app_password: p\n",
            encoding="utf-8",
        )
        params = {
            "outputFileDirectory": out,
            "dataFolder": data,
            "secretsFile": secrets,
            "direct": {"email_daily_limit": 10},
            "resume_routing": {
                "email_ru": "telegram/backend_ru.pdf",
                "email_en": "telegram/backend_en.pdf",
            },
        }
        book = ContactBook(out)
        book.add(
            "Ромашка",
            [{"kind": "email", "value": "hr@romashka.ru", "source": "t"}],
            website="https://romashka.ru",
        )
        book.add(
            "Acme",
            [{"kind": "email", "value": "jobs@acme.io", "source": "t"}],
            website="https://acme.io",
        )
        store = camp.CampaignStore(out)
        cid = store.create(
            "mixed",
            [
                {
                    "key": "ромашка",
                    "email": "hr@romashka.ru",
                    "company": "Ромашка",
                },
                {"key": "acme", "email": "jobs@acme.io", "company": "Acme"},
            ],
        )
        used = {}
        monkeypatch.setattr(camp.CampaignJob, "start", lambda self: self.run())
        monkeypatch.setattr(
            campaign_sender, "candidate_name", lambda *a: "Ann"
        )

        def fake_generate(
            resume, name, position, card, contact, key, parameters
        ):
            used[card["company"]] = Path(resume).name
            return {"subject": "s", "text": "t"}

        monkeypatch.setattr(
            campaign_sender, "generate_company_email", fake_generate
        )

        campaign_sender.start_campaign_job(params, "key", cid, "prepare")

        assert used == {
            "Ромашка": "backend_ru.pdf",
            "Acme": "backend_en.pdf",
        }
        drafts = DraftStore(out / drafts_module.HR_DRAFTS_FILE).all()
        assert {draft["resume"] for draft in drafts.values()} == {
            "telegram/backend_ru.pdf",
            "telegram/backend_en.pdf",
        }
        sent = {}
        monkeypatch.setattr(
            campaign_sender.mail_guard,
            "plan",
            lambda *a, **k: {
                "left_today": 10,
                "bounce_stopped": False,
                "limit": 10,
            },
        )

        def fake_send(credentials, message):
            sent[message["To"]] = message.get_payload()[1].get_filename()
            return "<id>"

        monkeypatch.setattr(draft_sender, "send_email", fake_send)
        for code in list(drafts):
            assert draft_sender.send_hr_draft(params, code).startswith(
                "Отправлено"
            )
        assert sent == {
            "hr@romashka.ru": "backend_ru.pdf",
            "jobs@acme.io": "backend_en.pdf",
        }


def test_mail_guard_warmup_window_and_bounces(tmp_path):
    """Разогрев: 15 в первый день, +5 за каждый день отправки; вне рабочих
    часов и в выходные — ждём; 3 возврата за сутки — стоп."""
    from datetime import datetime, timedelta, timezone

    from backend.outreach import mail_guard as g

    tz = timezone(timedelta(hours=3))
    monday_noon = datetime(2026, 9, 21, 12, tzinfo=tz)
    params = {"direct": {"email_daily_limit": 50}}
    p = g.plan(params, tmp_path, monday_noon)
    assert (p["limit"], p["can_send"]) == (15, True)

    sent = {
        f"a{i}@x.io": {
            "sent_at": (monday_noon - timedelta(days=d)).isoformat()
        }
        for i, d in enumerate([1, 2, 2])
    }
    (tmp_path / "campaigns.json").write_text(
        json.dumps({"c": {"items": sent}})
    )
    assert (
        g.plan(params, tmp_path, monday_noon)["limit"] == 25
    )  # два дня отправки
    assert (
        g.plan(
            {"direct": {"email_daily_limit": 50, "warmup": False}},
            tmp_path,
            monday_noon,
        )["limit"]
        == 50
    )

    evening, saturday = monday_noon.replace(hour=21), monday_noon + timedelta(
        days=5
    )
    assert not g.plan(params, tmp_path, evening)["can_send"]
    assert g.next_window(evening, g.settings(params)) == monday_noon.replace(
        day=22, hour=9
    )
    assert not g.plan(params, tmp_path, saturday)["can_send"]
    assert g.next_window(saturday, g.settings(params)).weekday() == 0
    no_hours = {
        "direct": {"email_daily_limit": 50, "send_hours_enabled": False}
    }
    assert g.plan(no_hours, tmp_path, evening)["can_send"]
    assert not g.plan(no_hours, tmp_path, saturday)["can_send"]
    all_time = {
        "direct": {
            "email_daily_limit": 50,
            "send_hours_enabled": False,
            "weekdays_only": False,
        }
    }
    assert g.plan(all_time, tmp_path, saturday)["can_send"]

    bounced = {
        f"b{i}@x.io": {
            "bounced_at": (monday_noon - timedelta(hours=1)).isoformat()
        }
        for i in range(3)
    }
    (tmp_path / "campaigns.json").write_text(
        json.dumps({"c": {"items": {**sent, **bounced}}})
    )
    p = g.plan(params, tmp_path, monday_noon)
    assert not p["can_send"] and "Возвратов" in p["reason"]
    # Порог настраивается: 5 — трёх возвратов уже мало для стопа.
    assert g.plan(
        {"direct": {"email_daily_limit": 50, "bounce_stop": 5}},
        tmp_path,
        monday_noon,
    )["can_send"]
    assert (
        g.settings({"direct": {"bounce_stop": 999}})["bounce_stop"]
        == g.BOUNCE_STOP_MAX
    )  # выключить нельзя
    assert (
        g.days_needed({"limit": 15, "daily_limit": 30, "warmup": True}, 100)
        == 5
    )  # 15+20+25+30+30


def test_mail_status_waiting_stopped_and_gmail_auth(client, monkeypatch):
    """Строка «Сейчас»: включённая рассылка вечером — «ждёт»; пароль Gmail
    не принят — «остановлено», новый пароль снимает стоп."""
    ctx = context.get_ctx()
    store = camp.CampaignStore(ctx.output_folder)
    cid = store.create("t", [{"key": "a", "email": "a@x.io", "company": "A"}])
    code = DraftStore(ctx.output_folder / drafts_module.HR_DRAFTS_FILE).add(
        "a@x.io", "Hi", "email", "", channel="email"
    )
    store.update_item(cid, "a@x.io", status="draft", code=code)
    status = lambda: campaigns_service.get_campaigns(context.get_ctx())[
        "mail_status"
    ]  # noqa: E731
    assert not (status() or {}).get("state")  # не включена

    store.update(cid, sending=True)
    monkeypatch.setattr(mail_guard, "_in_window", lambda moment, s: False)
    item = status()
    assert (
        item["state"] == "waiting" and "вне времени отправки" in item["text"]
    )

    assert campaign_sender._gmail_auth_failed(
        "Не удалось отправить письмо a@x.io: (535, b'5.7.8 Username and "
        "Password not accepted')"
    )
    store.update(cid, error="Gmail не принял пароль приложения")
    item = status()
    assert item["state"] == "stopped" and item["goto"] == "settings-outreach"
    assert item["waiting"] == 1

    client.post(
        "/api/settings/outreach",
        json={"email_app_password": "abcd efgh ijkl mnop"},
    )
    assert store.get(cid)["error"] == ""


def test_new_companies_join_queue_first_and_auto_send(client, monkeypatch):
    """Новые компании Базы встают в очередь идущей рассылки «всем» и
    пишутся первыми; с «отправлять самому» новая порция уходит без
    просмотра — но первую порцию рассылки человек смотрит всегда."""
    ctx = context.get_ctx()
    book = ContactBook(ctx.output_folder)
    book.add(
        "Old Co",
        [
            {
                "kind": "email",
                "value": "hr@old.io",
                "source": "файл a.csv, строка 2",
            }
        ],
    )
    cid = client.post("/api/campaigns", json={}).json()["id"]
    store = camp.CampaignStore(ctx.output_folder)
    assert store.get(cid)["scope"] == "all"
    assert (
        campaigns_service.absorb_new_companies(ctx) == 0
    )  # рассылка ещё не начата

    monkeypatch.setattr(camp.CampaignJob, "start", lambda self: self.run())
    monkeypatch.setattr(campaign_sender, "candidate_name", lambda *a: "Ann")
    monkeypatch.setattr(
        campaign_sender,
        "generate_company_email",
        lambda *a: {"subject": "s", "text": "t"},
    )
    (ctx.config["dataFolder"] / "resume.pdf").write_bytes(b"%PDF")
    params = {
        **ctx.config,
        "direct": {"email_daily_limit": 1, "warmup": False, "auto_send": True},
    }

    campaign_sender.start_campaign_job(
        params, "key", cid, "prepare"
    )  # первая порция
    assert store.get(cid)["sending"] is False  # первую — всегда на просмотр
    store.update_item(
        cid, "hr@old.io", status="sent", sent_at="2026-01-01T10:00:00+03:00"
    )

    # Позже в Базу пришли две компании — встают в очередь, свежая первой.
    book.add(
        "Mid Co",
        [
            {
                "kind": "email",
                "value": "hr@mid.io",
                "source": "файл b.csv, строка 2",
            }
        ],
    )
    book.add(
        "New Co",
        [
            {
                "kind": "email",
                "value": "hr@new.io",
                "source": "файл b.csv, строка 3",
            }
        ],
    )
    book.update_contact(
        "hr@mid.io", found_at="2026-01-01T10:00:00+03:00"
    )  # добавлена раньше
    assert campaigns_service.absorb_new_companies(ctx) == 2

    campaign_sender.start_campaign_job(params, "key", cid, "prepare")
    items = store.get(cid)["items"]
    assert (
        items["hr@new.io"]["status"] == "draft"
        and items["hr@mid.io"]["status"] == "pending"
    )
    assert store.get(cid)["sending"] is True  # уйдёт сама


def test_falsely_deleted_letter_comes_back_as_draft(client):
    """Черновик на месте, а адрес «письмо удалено» (файл черновиков
    прочитали посреди записи) — письмо возвращается в рассылку, а
    «Написать письма» говорит, что оно ждёт отправки, а не «уже писали»."""
    ctx = context.get_ctx()
    key = campaign_sender.ContactBook(ctx.output_folder).add(
        "A",
        [
            {
                "kind": "email",
                "source": "t",
                "source_url": "",
                "value": "a@x.io",
            }
        ],
    )
    store = camp.CampaignStore(ctx.output_folder)
    cid = store.create("t", [{"key": key, "email": "a@x.io", "company": "A"}])
    code = DraftStore(ctx.output_folder / drafts_module.HR_DRAFTS_FILE).add(
        "a@x.io", "t", "email", "", channel="email", campaign=cid
    )
    store.update_item(
        cid, "a@x.io", status="skipped", reason="письмо удалено", code=code
    )

    r = client.post("/api/campaigns", json={"keys": [key]})
    assert r.status_code == 400 and "ждут отправки" in r.json()["detail"]
    assert store.get(cid)["items"]["a@x.io"]["status"] == "draft"


def test_campaign_can_rewrite_company_back_in_base(client):
    """Компанию удалили из Базы (письмо закрылось «компании больше нет в
    Базе»), потом вернули — «Написать письма» снова берёт её адрес."""
    ctx = context.get_ctx()
    key = campaign_sender.ContactBook(ctx.output_folder).add(
        "A",
        [
            {
                "kind": "email",
                "source": "t",
                "source_url": "",
                "value": "a@x.io",
            }
        ],
    )
    store = camp.CampaignStore(ctx.output_folder)
    old = store.create(
        "old", [{"key": key, "email": "a@x.io", "company": "A"}]
    )
    store.update_item(
        old, "a@x.io", status="skipped", reason="компании больше нет в Базе"
    )

    r = client.post("/api/campaigns", json={"keys": [key]})
    assert r.status_code == 200, r.text


def test_gmail_unreachable_keeps_letter_as_draft():
    from backend.outreach.email_channel import is_network_error

    assert is_network_error(
        "Не удалось отправить письмо a@x.io: EOF occurred in violation of "
        "protocol (_ssl.c:1129)"
    )
    assert not is_network_error("535 Username and Password not accepted")
