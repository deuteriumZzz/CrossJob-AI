"""Открытое приложение само ничего не отправляет: площадки запускает
«Отклики 24/7», агентов чатов и писем — их собственные кнопки. Агента
чатов включает ещё и запуск hh, если разрешено отвечать ботам."""

from types import SimpleNamespace

from backend.api import context
from backend.api.routers import runs
from backend.api.services import background, forms
from backend.outreach import forms_agent, site_forms, telegram_watcher
from backend.platforms.telegram import gateway


def test_nothing_is_sent_until_start(monkeypatch):
    sent = []
    for name in (
        "absorb_new_companies",
        "check_campaign_sending",
        "flush_telegram_scheduled",
        "fill_chat_forms",
        "fill_site_forms",
    ):
        monkeypatch.setattr(
            background, name, lambda *a, name=name: sent.append(name)
        )
    monkeypatch.setattr(background, "keep_parser", lambda ctx: None)
    collected = []
    monkeypatch.setattr(background, "_bg_due", lambda ctx, name: True)
    monkeypatch.setattr(
        background, "start_collect", lambda ctx, name: collected.append(name)
    )
    ctx = SimpleNamespace(
        config={}, llm_api_key="", scheduler_thread=None, agents=set()
    )
    monkeypatch.setattr(context, "_ctx", ctx)

    background.mail_tick(ctx)
    assert sent == []  # отправки нет, а сбор идёт
    assert collected == ["check_email_replies", "direct", "telegram_web"]

    ctx.scheduler_thread = SimpleNamespace(is_alive=lambda: True)
    background.mail_tick(ctx)
    assert sent == ["flush_telegram_scheduled"]  # 24/7 писем не шлёт

    sent.clear()
    ctx.scheduler_thread = None
    ctx.agents = {"mail"}
    background.mail_tick(ctx)
    assert sent == ["absorb_new_companies", "check_campaign_sending"]

    sent.clear()
    ctx.agents = {"bot"}
    background.mail_tick(ctx)
    assert sent == ["fill_chat_forms", "flush_telegram_scheduled"]

    sent.clear()
    ctx.agents = {"form"}
    background.mail_tick(ctx)
    assert sent == ["fill_site_forms"]


def test_agents_have_their_own_buttons(client, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(
        runs.hh_schedule,
        "replies",
        lambda folder, replier, now, on: calls.append(("bot", on)),
    )
    monkeypatch.setattr(
        runs, "stop_campaign_sending", lambda folder: calls.append("mail stop")
    )
    monkeypatch.setattr(runs.provider_chain, "load", lambda folder: ["ai"])
    # hh и почта не подключены — запускать нечего
    assert client.post("/api/agents/bot/start").status_code == 400
    assert client.post("/api/agents/mail/start").status_code == 400
    assert client.post("/api/agents/search/start").status_code == 422
    assert calls == []

    hh = runs.user_data_folder() / "hh"
    hh.mkdir(exist_ok=True)
    (hh / "resumes.json").write_text("[]")
    assert client.post("/api/agents/bot/start").json() == {"running": True}
    assert runs.hh_schedule.load(hh)["reply"] is True
    client.post("/api/daemon/start")
    client.post("/api/daemon/stop")  # 24/7 агентов не трогает
    assert context.agent_on("bot") and not context.agent_on("mail")
    assert calls == [("bot", True)]

    client.post("/api/agents/bot/stop")
    client.post("/api/agents/mail/stop")
    assert not context.agent_on("bot")
    assert calls == [("bot", True), ("bot", False), "mail stop"]


def test_chat_forms_are_filled_by_chat_agent_only(client, monkeypatch):
    ctx = context.get_ctx()
    store = forms_agent.FormStore(ctx.output_folder)
    link = "https://forms.yandex.ru/u/1"
    store.add_chat(link, "A", "Python", "1")
    assert forms_agent.queue({}, store) == []  # «Компании» их не берут
    runs_seen = []
    monkeypatch.setattr(
        site_forms,
        "run_direct_forms",
        lambda config, stop, only, chat: runs_seen.append((only, chat)) or {},
    )
    forms.fill_chat_forms(ctx)
    forms.FORMS_RUN["thread"].join(5)
    assert runs_seen == [("", True)]
    store.set(link, state="check")  # заполнена, решает человек
    forms.fill_chat_forms(ctx)
    assert runs_seen == [("", True)]


def test_parser_collects_without_start_but_sends_only_after(
    tmp_path, monkeypatch
):
    started = []
    monkeypatch.setattr(
        telegram_watcher,
        "start_telegram_watcher",
        lambda config, key: started.append(1),
    )
    logged_in = [False]
    monkeypatch.setattr(
        background, "telegram_logged_in", lambda ctx: logged_in[0]
    )
    ctx = SimpleNamespace(
        config={"telegram": {"watch_enabled": True}},
        llm_api_key="",
        telegram_login_session=None,
    )
    background.keep_parser(ctx)
    assert started == []  # не вошли — подключаться не к чему
    logged_in[0] = True
    background.keep_parser(ctx)
    assert started == [1]

    flushed = []
    monkeypatch.setattr(
        telegram_watcher,
        "flush_pending_telegram_sends",
        lambda *a, **k: flushed.append(1),
    )
    parser = telegram_watcher.TelegramWatcher(
        1,
        "h",
        tmp_path / "s",
        [],
        [],
        [],
        "me",
        {"outputFileDirectory": tmp_path},
    )
    monkeypatch.setattr(gateway, "_send_gate", lambda kind: False)
    parser._flush_pending_sends()
    assert flushed == []
    monkeypatch.setattr(gateway, "_send_gate", lambda kind: True)
    parser._flush_pending_sends()
    assert flushed == [1]


def test_form_agent_takes_new_site_forms_until_stopped(client, monkeypatch):
    ctx = context.get_ctx()
    resume = runs.user_data_folder() / runs.RESUME_PDF
    resume.unlink(missing_ok=True)
    assert client.post("/api/agents/form/start").status_code == 400
    resume.write_bytes(b"%PDF")
    assert client.post("/api/agents/form/start").json() == {"running": True}
    overview = client.get("/api/companies/overview").json()
    assert overview["agents"] == {"mail": False, "form": True}

    link = "https://boards.greenhouse.io/acme/jobs/1"
    monkeypatch.setattr(
        forms,
        "ContactBook",
        lambda output: SimpleNamespace(
            all=lambda: {
                "acme": {
                    "company": "Acme",
                    "vacancies": [{"source": "direct", "link": link}],
                }
            }
        ),
    )
    stops = []

    def run(config, stop, only, chat):
        stops.append(stop)
        stop.wait(5)
        return {}

    monkeypatch.setattr(site_forms, "run_direct_forms", run)
    forms.fill_site_forms(ctx)
    assert forms.site_forms_running()
    client.post("/api/agents/bot/stop")  # чужой заход не трогает
    assert not stops[0].is_set()
    client.post("/api/agents/form/stop")
    forms.FORMS_RUN["thread"].join(5)
    assert stops[0].is_set() and not context.agent_on("form")

    store = forms_agent.FormStore(ctx.output_folder)
    store.set(link, state="check")  # заполнена, решает человек
    forms.fill_site_forms(ctx)
    assert len(stops) == 1


def test_hh_start_turns_on_chat_agent(client, monkeypatch):
    replied, searched = [], []
    monkeypatch.setattr(
        runs.hh_schedule,
        "replies",
        lambda folder, replier, now, on=True: replied.append(on),
    )
    monkeypatch.setattr(runs.provider_chain, "load", lambda folder: ["ai"])
    monkeypatch.setattr(
        runs.hh_session, "search", lambda folder, params: searched.append(1)
    )
    monkeypatch.setattr(runs.Scheduler, "run_forever", lambda self: None)
    hh = runs.user_data_folder() / "hh"
    hh.mkdir(exist_ok=True)
    (hh / "resumes.json").write_text("[]")
    body = {"resume_id": "r", "queries": ["Python"], "limit": 1}

    def search(send):
        answer = client.post("/api/hh/search", json={**body, "send": send})
        assert answer.status_code == 200, answer.text

    runs.hh_schedule.save(hh, {"apply": True, "reply": False})
    search(True)
    client.post("/api/daemon/start")
    client.post("/api/daemon/stop")
    assert replied == []  # галочка снята: переписку ведёт человек

    runs.hh_schedule.save(hh, {"apply": True, "reply": True})
    search(False)
    assert replied == []  # только отбор, без откликов
    search(True)
    assert replied == [True] and context.agent_on("bot")

    client.post("/api/agents/bot/stop")
    client.post("/api/daemon/start")
    client.post("/api/daemon/stop")
    assert replied == [True, False, True, False] and not context.agent_on(
        "bot"
    )

    client.post("/api/agents/bot/stop")
    runs.hh_schedule.save(hh, {"apply": False, "reply": True})
    client.post("/api/daemon/start")  # hh в круге не участвует
    client.post("/api/daemon/stop")
    assert not context.agent_on("bot")
    assert len(searched) == 3


def test_manual_chat_agent_survives_daemon_stop(client, monkeypatch):
    """Агент чатов, запущенный своей кнопкой, остаётся после остановки 24/7;
    выключается только тот, которого включил сам запуск площадок."""
    replied = []
    monkeypatch.setattr(
        runs.hh_schedule,
        "replies",
        lambda folder, replier, now, on=True: replied.append(on),
    )
    monkeypatch.setattr(runs.provider_chain, "load", lambda folder: ["ai"])
    monkeypatch.setattr(runs.Scheduler, "run_forever", lambda self: None)
    hh = runs.user_data_folder() / "hh"
    hh.mkdir(exist_ok=True)
    (hh / "resumes.json").write_text("[]")
    runs.hh_schedule.save(hh, {"apply": True, "reply": True})
    assert client.post("/api/agents/bot/start").json() == {"running": True}
    client.post("/api/daemon/start")
    client.post("/api/daemon/stop")
    assert context.agent_on("bot")
    assert replied == [True, True]  # ручной запуск и запуск вместе с hh
