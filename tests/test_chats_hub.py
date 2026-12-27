"""M3.1: одна переписка на все площадки — один формат диалога."""

import json

import fastapi

from backend.api import context
from backend.api.routers import chats as chats_routes
from backend.api.routers import forms as forms_routes
from backend.api.services import background as background_service
from backend.api.services import chats as chats_service
from backend.api.services import headhunter as headhunter_service
from backend.platforms.common import auth

HH_ITEM = {
    "id": 7,
    "title": "Python-разработчик",
    "company": "Ромашка",
    "logo": "",
    "salary": "200 000 ₽",
    "vacancy": "123",
    "last": "Когда удобно созвониться?",
    "time": "2026-12-22T10:00:00",
    "mine": False,
    "unread": 2,
    "state": "INVITATION",
}


def test_chats_merge_platforms_in_one_format(client, monkeypatch):
    (context.user_data_folder() / "hh").mkdir()
    (context.user_data_folder() / "hh" / "resumes.json").write_text("[]")
    calls = []

    def fake_hh(command, value=""):
        calls.append(json.loads(value))
        return {"items": [HH_ITEM], "next": "c2"}

    monkeypatch.setattr(chats_routes, "query_hh", fake_hh)
    monkeypatch.setattr(
        chats_routes,
        "get_telegram_conversations",
        lambda ctx: [
            {
                "contact": "hr_anna",
                "last_activity_at": "2026-12-21T09:00:00",
                "last_message": {"direction": "out", "text": "Добрый день!"},
                "unread": False,
            }
        ],
    )
    out = client.get("/api/chats").json()
    hh, tg = out["items"]
    assert (
        hh["platform"],
        hh["id"],
        hh["state"],
        hh["state_label"],
        hh["unread"],
    ) == ("headhunter", "7", "invited", "приглашение", 2)
    assert (
        hh["link"] == "https://hh.ru/vacancy/123"
        and hh["external_id"] == "123"
    )
    assert (tg["platform"], tg["id"], tg["title"], tg["mine"]) == (
        "telegram",
        "hr_anna",
        "@hr_anna",
        True,
    )
    assert out["next"] == "c2" and calls[0]["action"] == "list"
    # следующая страница — только hh, Telegram уже пришёл целиком
    assert [
        i["platform"]
        for i in client.get("/api/chats?cursor=c2").json()["items"]
    ] == ["headhunter"]
    assert calls[1]["cursor"] == "c2"


def test_chats_error_of_one_platform_does_not_hide_others(client, monkeypatch):
    (context.user_data_folder() / "hh").mkdir()
    (context.user_data_folder() / "hh" / "resumes.json").write_text("[]")

    def broken(command, value=""):
        raise fastapi.HTTPException(502, "hh не ответил")

    monkeypatch.setattr(chats_routes, "query_hh", broken)
    monkeypatch.setattr(
        chats_routes,
        "get_telegram_conversations",
        lambda ctx: [{"contact": "hr", "last_message": None}],
    )
    out = client.get("/api/chats").json()
    assert out["errors"] == {"headhunter": "hh не ответил"}
    assert [i["platform"] for i in out["items"]] == ["telegram"]


def test_delete_chat_hides_it_and_new_message_brings_it_back(
    client, monkeypatch
):
    (context.user_data_folder() / "hh").mkdir(exist_ok=True)
    (context.user_data_folder() / "hh" / "resumes.json").write_text("[]")
    item = dict(HH_ITEM)
    monkeypatch.setattr(
        chats_routes,
        "query_hh",
        lambda command, value="": {"items": [item], "next": ""},
    )
    monkeypatch.setattr(
        chats_routes, "get_telegram_conversations", lambda ctx: []
    )
    assert [i["id"] for i in client.get("/api/chats").json()["items"]] == ["7"]
    assert client.delete(
        "/api/chats/headhunter/7", params={"time": item["time"]}
    ).json() == {"ok": True}
    assert client.get("/api/chats").json()["items"] == []

    # работодатель написал позже — чат возвращается в список
    item["time"] = "2026-12-23T12:00:00"
    assert [i["id"] for i in client.get("/api/chats").json()["items"]] == ["7"]
    # у площадки без чатов удалять нечего
    assert client.delete("/api/chats/avito/1").status_code == 404


def test_chat_actions_route_to_platform(client, monkeypatch):
    sent = []
    monkeypatch.setattr(
        chats_routes,
        "query_hh",
        lambda c, v="": sent.append(json.loads(v))
        or "Готов созвониться завтра",
    )
    assert client.post("/api/chats/headhunter/7/draft").json() == {
        "drafts": ["Готов созвониться завтра"]
    }
    assert client.post(
        "/api/chats/headhunter/7/send", json={"text": "Добрый день"}
    ).json() == {"ok": True}
    assert sent[-1] == {
        **sent[-1],
        "action": "send",
        "chat_id": 7,
        "text": "Добрый день",
    }
    assert (
        client.post(
            "/api/chats/headhunter/7/send", json={"text": "  "}
        ).status_code
        == 400
    )
    assert (
        client.get("/api/chats/avito/1").status_code == 404
    )  # у площадки нет адаптера
    assert client.post("/api/chats/telegram/hr/leave").status_code == 400


def test_chat_platforms_mark_connected_and_readable(client, monkeypatch):
    from backend.api import context

    monkeypatch.setattr(
        auth,
        "status",
        lambda out: {
            "platforms": [
                {
                    "id": "habr_career",
                    "label": "Habr Career",
                    "connected": True,
                },
                {"id": "avito", "label": "Avito", "connected": False},
            ]
        },
    )
    rows = {
        r["id"]: r for r in chats_service.chat_platforms(context.get_ctx())
    }
    assert rows["headhunter"]["chats"] and rows["telegram"]["chats"]
    assert rows["habr_career"] == {
        "id": "habr_career",
        "label": "Habr Career",
        "connected": True,
        "chats": False,
    }
    assert rows["avito"]["connected"] is False


def test_form_run_one_link_queues_and_runs_only_it(client, monkeypatch):
    from backend.outreach import forms_agent, site_forms

    seen = {}
    monkeypatch.setattr(
        site_forms,
        "run_direct_forms",
        lambda cfg, stop=None, only="", chat=False: seen.setdefault(
            "only", only
        )
        and {},
    )
    link = "https://forms.yandex.ru/u/abc/"
    r = client.post(
        "/api/forms/run",
        json={
            "link": link,
            "company": "Электрострой",
            "title": "Python",
            "chat_id": "7",
            "platform": "telegram",
        },
    )
    assert r.status_code == 200
    forms_routes.FORMS_RUN["thread"].join(5)
    assert seen["only"] == link
    row = forms_agent.FormStore(
        context.get_ctx().config["outputFileDirectory"]
    ).all()[link]
    assert row["note"] == "Пришла в чат Telegram" and row["source"] == "chat"
    assert (
        client.post(
            "/api/forms/run", json={"link": "https://example.com/x"}
        ).status_code
        == 400
    )


def test_telegram_avatar_rejects_bad_names_and_404_without_login(client):
    assert client.get("/api/chats/telegram/..%2Fx/avatar").status_code in (
        400,
        404,
    )
    assert client.get("/api/chats/telegram/a!b/avatar").status_code == 400
    assert (
        client.get("/api/chats/telegram/good_name/avatar").status_code == 404
    )


def test_agent_journal_endpoint_returns_events(client):
    from backend.api import context
    from backend.core import agent_journal

    ctx = context.get_ctx()
    agent_journal.note(
        ctx.output_folder,
        "draft",
        "Написал ответ · hh",
        "черновик в поле — отправляете вы",
    )
    d = client.get("/api/agent/journal").json()
    assert d["events"][-1]["text"] == "Написал ответ · hh" and d["now"] is None


def test_form_answer_edit_saves_and_404s_unknown(client):
    from backend.api import context
    from backend.outreach import forms_agent

    link = "https://forms.yandex.ru/u/1/"
    store = forms_agent.FormStore(
        context.get_ctx().config["outputFileDirectory"]
    )
    store.set(
        link,
        state="need",
        answers={},
        fields=[{"label": "Город", "value": "", "kind": "text"}],
    )
    d = client.post(
        "/api/forms/answer",
        json={"link": link, "label": "Город", "value": " Москва "},
    ).json()
    assert (
        d["answers"] == {"Город": "Москва"} and d["fields"][0]["src"] == "you"
    )
    assert (
        client.post(
            "/api/forms/answer",
            json={"link": "https://x/", "label": "a", "value": "b"},
        ).status_code
        == 404
    )


def test_form_answer_is_learned_for_next_forms(client):
    from backend.api import context
    from backend.outreach import forms_agent
    from backend.platforms.headhunter import candidate_profile

    link = "https://forms.yandex.ru/u/2/"
    forms_agent.FormStore(context.get_ctx().config["outputFileDirectory"]).set(
        link, state="need", fields=[]
    )
    d = client.post(
        "/api/forms/answer",
        json={"link": link, "label": "Готовы к переезду?", "value": "Нет"},
    ).json()
    assert d["learned"] == 1
    hh = context.user_data_folder() / "hh"
    assert "Готовы к переезду?: Нет" in candidate_profile.profile_text(hh)
    ev = client.get("/api/agent/journal").json()["events"]
    assert ev[-1]["kind"] == "learn" and "переезду" in ev[-1]["text"]
    # тот же ответ ещё раз — без второй записи в журнале
    client.post(
        "/api/forms/answer",
        json={"link": link, "label": "Готовы к переезду?", "value": "Нет"},
    )
    assert len(client.get("/api/agent/journal").json()["events"]) == len(ev)


def test_learn_keeps_latest_and_forgets_empty(tmp_path):
    from backend.platforms.headhunter import candidate_profile

    assert candidate_profile.learn(tmp_path, "  Город  ", "Москва")
    assert not candidate_profile.learn(tmp_path, "Город", "Москва")
    candidate_profile.learn(tmp_path, "Зарплата", "200000")
    candidate_profile.learn(tmp_path, "Город", "Казань")
    assert list(candidate_profile.load_learned(tmp_path).items()) == [
        ("Зарплата", "200000"),
        ("Город", "Казань"),
    ]
    candidate_profile.learn(tmp_path, "Город", "")
    assert candidate_profile.load_learned(tmp_path) == {"Зарплата": "200000"}


def test_network_errors_read_like_people_talk():

    raw = "('Connection aborted.', RemoteDisconnected('Remote end closed connection without response'))"
    assert (
        headhunter_service.human_error("hh", raw)
        == "Связь с hh оборвалась — обычно это ненадолго, нажмите «Повторить» через минуту"
    )
    assert "капчу" in headhunter_service.human_error("hh", "Captcha required")
    assert (
        headhunter_service.human_error("hh", "frame 0x401f5 crashed")
        == "frame 0x401f5 crashed"
    )  # цифры в стеке — не «вход истёк»
    assert (
        headhunter_service.human_error("hh", "Вакансия в архиве")
        == "Вакансия в архиве"
    )  # своё понятное — без изменений


def test_auto_reply_is_reported_and_lands_in_agent_journal(
    client, monkeypatch
):
    from hh_applicant_tool.operations import reply_chats

    from backend.platforms.headhunter import commands

    op = reply_chats.Operation
    sent = []
    monkeypatch.setattr(
        op,
        "process_chat",
        lambda self, chat: self.send_chat_message(chat.chat_id, "200 000 ₽"),
    )
    monkeypatch.setattr(
        op,
        "send_chat_message",
        lambda self, chat_id, text, refer_url=None: sent.append(text) or {},
    )
    monkeypatch.setattr(
        op, "leave_chat", lambda self, chat_id, refer_url=None: {}
    )
    events = []
    commands._report_replies(lambda **m: events.append(m["event"]))

    class Chat:
        chat_id = 7
        vacancy = {"name": "Python", "company": {"name": "Ромашка"}}
        last_message_text = "Какая зарплата?"
        last_is_bot = False

    me = object.__new__(op)
    op.process_chat(me, Chat())
    assert sent == ["200 000 ₽"]
    assert events == [
        {
            "agent": "reply",
            "text": "200 000 ₽",
            "chat": "7",
            "company": "Ромашка",
            "vacancy": "Python",
            "asked": "Какая зарплата?",
        }
    ]

    background_service.reply_journal(events[0])
    ev = client.get("/api/agent/journal").json()["events"][-1]
    assert ev["kind"] == "bot" and ev["text"] == "Ответил чат-боту · Ромашка"
    assert "Какая зарплата?" in ev["why"] and ev["chat"] == "headhunter:7"


def test_documents_from_chat_card_are_not_remembered(client):
    """Номер документа уходит в эту анкету, но не в память и не к нейросети."""
    from backend.api import context
    from backend.outreach import forms_agent
    from backend.platforms.headhunter import candidate_profile

    link, label = "https://forms.yandex.ru/u/3/", "Серия и номер паспорта"
    forms_agent.FormStore(context.get_ctx().config["outputFileDirectory"]).set(
        link, state="need", fields=[{"label": label, "value": ""}]
    )
    d = client.post(
        "/api/forms/answer",
        json={"link": link, "label": label, "value": "4010 123456"},
    ).json()
    assert d["answers"][label] == "4010 123456" and not d["remembered"]
    hh = context.user_data_folder() / "hh"
    assert "123456" not in candidate_profile.profile_text(hh)
    assert "123456" not in str(client.get("/api/agent/journal").json())
    r = client.post(
        "/api/forms/learned", json={"question": label, "answer": "4010 123456"}
    )
    assert r.status_code == 400
