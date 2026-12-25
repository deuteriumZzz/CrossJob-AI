import base64
import sys
import time
from datetime import datetime, timedelta, timezone

import pytest

from backend.platforms.headhunter import chats, commands, worker
from backend.platforms.headhunter.session import HHSession

FAKE_WORKER = """
import json, sys
def say(m): print(json.dumps(m), flush=True)
say({"ask": "code"})
code = sys.stdin.readline().strip()
if code == "1234":
    say({"done": True, "resumes": [{"id": "r1", "title": "Python"}]})
else:
    say({"error": "bad code"})
"""


def _wait(session, config_dir, stage):
    for _ in range(200):
        status = session.status(config_dir)
        if status["stage"] == stage:
            return status
        time.sleep(0.02)
    raise AssertionError(f"no stage {stage}: {status}")


def _session():
    return HHSession([sys.executable, "-c", FAKE_WORKER])


def test_login_flow(tmp_path):
    session = _session()
    session.login(tmp_path, "+79000000000")
    _wait(session, tmp_path, "code")
    session.answer("1234")
    status = _wait(session, tmp_path, "done")
    assert status["connected"] is True
    assert status["resumes"][0]["id"] == "r1"


def test_wrong_code(tmp_path):
    session = _session()
    session.login(tmp_path, "+79000000000")
    _wait(session, tmp_path, "code")
    session.answer("0000")
    assert _wait(session, tmp_path, "error")["connected"] is False


@pytest.mark.parametrize("value", ["", "--help", "12", "-a@b.ru"])
def test_bad_username_rejected(tmp_path, value):
    with pytest.raises(ValueError):
        _session().login(tmp_path, value)


def test_answer_without_question(tmp_path):
    with pytest.raises(ValueError):
        _session().answer("1")


def test_worker_prompts_go_to_ui(tmp_path):
    """Подмена ввода держится на внутреннем _solve_captcha пакета: тест
    падает, если после обновления метод исчезнет."""
    pytest.importorskip("hh_applicant_tool")
    assert hasattr(worker.HHApplicantTool, "_solve_captcha")

    class FakeTool:
        def run(self, argv):
            assert argv[-2:] == ["authorize", "+79000000000"]
            assert self._solve_captcha(b"img") == "abc"
            assert input("code?") == "1234"

        def get_resumes(self):
            return [{"id": "r1", "title": "T", "status": {"name": "ok"}}]

    answers = {"captcha": "abc ", "code": "1234"}
    sent = []
    worker.login(
        str(tmp_path),
        "+79000000000",
        lambda **m: sent.append(m),
        lambda kind, **_: answers[kind],
        FakeTool,
    )
    assert sent == [
        {
            "done": True,
            "resumes": [{"id": "r1", "title": "T", "status": "ok"}],
        }
    ]


def test_worker_captcha_is_solved_by_ai_without_ui(tmp_path):
    """Нейросеть сама читает капчу — окно приложения не беспокоим."""
    pytest.importorskip("hh_applicant_tool")
    seen = []

    class Chat:
        def recognize_text(self, image_data):
            seen.append(image_data)
            return " abcd \n"

    class FakeTool:
        ai_enabled = True
        captcha_ai = Chat()

        def run(self, argv):
            assert self._solve_captcha(b"img") == "abcd"
            assert input("code?") == "1234"
            return None

        def get_resumes(self):
            return [{"id": "r1", "title": "T", "status": {"name": "ok"}}]

    asked = []

    def ask(kind, **kwargs):
        asked.append((kind, kwargs))
        return "1234"

    worker.login(
        str(tmp_path), "+79000000000", lambda **_: None, ask, FakeTool
    )
    assert seen == [b"img"]
    assert [kind for kind, _ in asked] == ["code"]


def test_worker_captcha_falls_back_to_ui_when_ai_cannot_read(tmp_path):
    """ИИ не распознал (ошибка или пусто) — картинка уходит в окно."""
    pytest.importorskip("hh_applicant_tool")

    class Chat:
        def __init__(self, answer):
            self.answer = answer

        def recognize_text(self, image_data):
            if isinstance(self.answer, Exception):
                raise self.answer
            return self.answer

    for answer, enabled in (
        (ValueError("все сети не ответили"), True),
        ("   ", True),
        ("", False),
    ):
        asked = []

        class FakeTool:
            ai_enabled = enabled

            def run(self, argv):
                assert self._solve_captcha(b"img") == "wxyz"
                assert input("") == "1234"
                return None

            def get_resumes(self):
                return []

        FakeTool.captcha_ai = Chat(answer)

        def ask(kind, **kwargs):
            asked.append((kind, kwargs))
            return "wxyz" if kind == "captcha" else "1234"

        worker.login(
            str(tmp_path), "+79000000000", lambda **_: None, ask, FakeTool
        )
        captcha = [kw for kind, kw in asked if kind == "captcha"]
        assert captcha == [
            {"image": base64.b64encode(b"img").decode()}
        ], answer


def test_worker_open_captcha_also_tries_ai(tmp_path):
    """Короткие запросы (_open) идут через тот же выбор ИИ/окно."""
    pytest.importorskip("hh_applicant_tool")
    image = b"img"

    class Chat:
        def recognize_text(self, data):
            assert data == image
            return "qwerty"

    class FakeTool:
        ai_enabled = True
        captcha_ai = Chat()

        def _create_parser(self):
            class Parser:
                def parse_args(self, argv):
                    return None

            return Parser()

        def _assign_args(self, args):
            pass

        def setup(self):
            pass

    ask = lambda *a, **kw: pytest.fail("не должен спрашивать человека")
    tool = worker._open(str(tmp_path), ask, FakeTool)
    assert tool._solve_captcha(image) == "qwerty"


def _offline_search(tmp_path, **extra):
    """Настоящий apply-vacancies без сети: (сообщения, записи в hh, поиски)."""
    pytest.importorskip("hh_applicant_tool")
    (tmp_path / "config.toml").write_text(
        '[openai.default]\nbase_url = "http://ai.test"\napi_key = "k"\n'
    )

    def vacancy(vid, **extra):
        return {
            "id": vid,
            "name": f"Вакансия {vid}",
            "alternate_url": f"https://hh.ru/vacancy/{vid}",
            "employer": {"id": "e1", "name": "Acme"},
            "salary": {"from": 150000, "to": None, "currency": "RUR"},
            **extra,
        }

    items = [
        vacancy("1"),
        vacancy("2", relations=["got_response"]),
        vacancy("3", name="Стажёр 1С", snippet={}),
        vacancy("4", employer={"id": "e2", "name": "ООО Ромашка Плюс"}),
        vacancy("5", employer={"id": "e3", "name": "NoIT"}),
        vacancy("6", name="Java-разработчик"),
    ]
    for item in items[:3] + items[5:]:
        item["employer"]["accredited_it_employer"] = True
    items[3]["employer"]["accredited_it_employer"] = True
    searches = []

    class Chat:
        def complete(self, prompt):
            if "Подходит ли" in prompt:
                return (
                    "Нет, 22 — не тот язык" if "Java" in prompt else "да, 88"
                )
            return "Письмо от ИИ"

    writes = []

    class Api:
        def get(self, path, params=None, **_):
            if path == "me":
                return {"id": "u1", "first_name": "A", "last_name": "B"}
            if path == "/resumes/mine":
                status = {"id": "published", "name": "ok"}
                resume = {
                    "id": "r1",
                    "title": "Python",
                    "status": status,
                    "alternate_url": "https://hh.ru/resume/r1",
                }
                return {"items": [resume], "found": 1, "pages": 1}
            if path == "/areas":
                city = {"id": "1", "name": "Москва", "areas": []}
                return [{"id": "113", "name": "Россия", "areas": [city]}]
            if path.endswith("similar_vacancies"):
                searches.append(params)
                return {"items": items, "found": 3, "pages": 1}
            if path.startswith("/employers/"):
                return {"id": "e1", "name": "Acme"}
            return {"description": "", "items": []}

        def post(self, *args, **kwargs):
            writes.append(args)
            return {}

        put = delete = post

    class Offline(worker.HHApplicantTool):
        api_client = Api()

        def ai_chat_for(self, section, **_):
            return Chat()

        def check_updates(self):
            pass

        def save_cookies(self):
            pass

    sent = []
    worker.search(
        str(tmp_path),
        {
            "resume_id": "r1",
            "stop": ["1С"],
            "excl": ["ромашка"],
            "accr": True,
            "city": ["москва", "Нетакой"],
            "city_any": True,
            **extra,
        },
        lambda **m: sent.append(m),
        lambda *a, **k: "",
        Offline,
    )
    return sent, writes, searches


def test_search_is_dry_run(tmp_path):
    sent, writes, searches = _offline_search(tmp_path)
    events = [m["event"] for m in sent if "event" in m]
    cards = {e["t"]: e for e in events if "t" in e}
    assert events[0]["notice"] == "hh не знает: Нетакой"
    assert searches[0]["area"] == ["1"]
    assert "area" not in searches[1]  # удалёнка из любых городов
    assert searches[1]["work_format"] == ["REMOTE"]
    assert cards["Вакансия 4"]["reason"] == "компания в исключениях"
    assert cards["Вакансия 5"]["reason"] == "не аккредитованная IT-компания"
    assert cards["Java-разработчик"]["reason"] == "ИИ-фильтр"
    assert cards["Java-разработчик"]["why"] == "не тот язык"
    assert cards["Java-разработчик"]["fit"] == 22
    assert sent[-1] == {"done": True}
    assert cards["Вакансия 1"]["reason"] == ""
    assert cards["Вакансия 1"]["fit"] == 88
    assert cards["Вакансия 1"]["sal"] == "от 150 000 ₽"
    assert cards["Вакансия 2"]["reason"] == "уже откликались"
    assert cards["Стажёр 1С"]["reason"] == "стоп-слово"
    assert cards["Вакансия 1"]["letter"] == "Здравствуйте! Письмо от ИИ"
    assert not any(c["sent"] for c in cards.values())
    assert writes == []


def test_send_applies_with_ai_letter_up_to_limit(tmp_path, monkeypatch):
    delays = []
    monkeypatch.setattr(
        worker, "wait_before_apply", lambda: delays.append(True)
    )
    sent, writes, _ = _offline_search(
        tmp_path, send=True, limit=1, accr=False, excl=[], city=[]
    )
    applied = [w for w in writes if "negotiations" in w[0]]
    assert len(applied) == 1
    assert delays == [True]
    assert "Письмо от ИИ" in str(applied[0])
    cards = [m["event"] for m in sent if m.get("event", {}).get("sent")]
    assert len(cards) == 1


def test_hh_ai_response_score_parsing():
    class Base:
        @staticmethod
        def _parse_is_suitable_response(response):
            return (
                not response.strip()
                .lower()
                .startswith(("нет", "не", "no", "false"))
            )

    watched = worker._watched(Base, lambda **_: None, set(), {})()
    cases = {
        "да, 87": (True, 87, ""),
        "Да — 87%": (True, 87, ""),
        "нет, 23 — не хватает опыта": (False, 23, "не хватает опыта"),
        "Нет, не тот язык": (False, None, "не тот язык"),
        "подходит на 64%": (True, 64, "подходит на 64%"),
    }
    for response, expected in cases.items():
        suitable = watched._parse_is_suitable_response(response)
        assert (suitable, watched.fit, watched.why) == expected


def test_hh_fit_threshold_cuts_yes_below_limit():
    class Base:
        @staticmethod
        def _parse_is_suitable_response(response):
            return (
                not response.strip()
                .lower()
                .startswith(("нет", "не", "no", "false"))
            )

    watched = worker._watched(
        Base, lambda **_: None, set(), {"common_min_fit": 70}
    )()
    assert watched._parse_is_suitable_response("да, 69") is False
    assert (watched.fit, watched.why) == (69, "ниже порога 70%")
    assert watched._parse_is_suitable_response("да, 70") is True
    assert watched._parse_is_suitable_response("да, 92") is True
    # «нет» от ИИ порог не перебивает
    assert (
        watched._parse_is_suitable_response("нет, 95 — другая профессия")
        is False
    )

    zero = worker._watched(
        Base, lambda **_: None, set(), {"common_min_fit": 0}
    )()
    assert zero._parse_is_suitable_response("да, 12") is True
    bad = worker._watched(
        Base, lambda **_: None, set(), {"common_min_fit": "abc"}
    )()
    assert bad._parse_is_suitable_response("да, 12") is True


def test_hh_fit_threshold_skips_even_when_ai_said_yes(tmp_path):
    sent, _, _ = _offline_search(tmp_path, common_min_fit=90)
    cards = {
        m["event"]["t"]: m["event"] for m in sent if "t" in m.get("event", {})
    }
    # «да, 88» ниже порога 90 — отсев с понятной причиной
    assert cards["Вакансия 1"]["reason"] == "ИИ-фильтр"
    assert cards["Вакансия 1"]["why"] == "ниже порога 90%"
    assert cards["Вакансия 1"]["fit"] == 88
    # «нет» от ИИ порог не отменяет — причина остаётся от ИИ
    assert cards["Java-разработчик"]["why"] == "не тот язык"


def test_search_argv_cannot_send():
    argv = worker._search_argv(
        {"stop": ["a|b"], "fmt": ["remote"], "emp": "full"}, "--no-dry-run"
    )
    assert "--dry-run" in argv and "--no-dry-run" not in argv
    assert "--search=--no-dry-run" in argv
    assert "--excluded-filter=a\\|b" in argv


def test_search_argv_joins_common_stop_words():
    """Стоп-слова из «Общих» действуют и на hh, без повторов."""
    argv = worker._search_argv(
        {"stop": ["1С", "продажи"], "common_stop": ["продажи", "стажёр"]},
        "python",
    )
    assert "--excluded-filter=1С|продажи|стажёр" in argv


def test_search_events_reach_status(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    fake = (
        "import json\n"
        "print(json.dumps({'event': {'t': 'a'}}))\n"
        "print(json.dumps({'done': True}))\n"
    )
    session = HHSession([sys.executable, "-c", fake])
    session.search(tmp_path, {})
    _wait(session, tmp_path, "done")
    assert session.status(tmp_path)["events"] == [{"t": "a"}]
    assert session.status(tmp_path, since=1)["events"] == []


def test_command_values_become_argv():
    _, parsers = commands._parsers()
    flags, positional = commands._argv(
        parsers["apply-vacancies"]._actions,
        {"dry_run": True, "ai_filter": False, "area": "1, 2", "x": "--y"},
    )
    assert "--dry-run" in flags and "--no-ai-filter" in flags
    assert flags[flags.index("--area") + 1 :][:2] == ["1", "2"]
    assert "--y" not in flags and positional == []
    with pytest.raises(ValueError):
        commands._argv(
            parsers["apply-vacancies"]._actions, {"area": "1 --send-email"}
        )


def test_command_output_reaches_ui(tmp_path):
    def run_tool(argv, ask, tool_cls):
        assert argv[-1] == "whoami"
        print("\x1b[1mИмя\x1b[0m")
        assert input("Код? ") == "7"
        return None, ""

    sent = []
    commands.run(
        str(tmp_path),
        {"name": "whoami"},
        lambda **m: sent.append(m),
        lambda kind, **_: "7",
        run_tool,
    )
    assert sent == [{"event": {"line": "Имя"}}, {"done": True}]


def test_chats_list_and_send(tmp_path):
    calls = []
    page = {
        "items": [
            {
                "id": 5,
                "unreadCount": 1,
                "currentParticipantId": "me",
                "resources": {"VACANCY": ["v"]},
                "lastMessage": {"text": "Здравствуйте", "participantId": "hr"},
            }
        ]
    }
    vacancy = {"name": "Python", "company": {"name": "Acme"}}

    class Tool:
        hh_base_url = "https://hh.test"
        xsrf_token = "x"

        def get_initial_state(self, url):
            hosts = {"chatik": "https://chatik.test"}
            return {"config": {"externalMicroFrontendHosts": hosts}}

        class session:
            @staticmethod
            def get(url):
                class Page:
                    url = "https://chatik.test/"

                    def raise_for_status(self):
                        pass

                return Page()

        def xhr_request(self, method, url, **kwargs):
            calls.append((method, url, kwargs.get("json")))
            resources = {"vacancies": {"v": vacancy}}
            return {"chats": page, "resources": resources}

        def save_cookies(self):
            pass

    sent = []
    home = str(tmp_path)
    chats.run(home, {"action": "list"}, lambda **m: sent.append(m), Tool())
    item = sent[0]["result"]["items"][0]
    assert (item["title"], item["company"], item["mine"]) == (
        "Python",
        "Acme",
        False,
    )
    assert [c[0] for c in calls] == ["GET"]  # список ничего не меняет
    chats.run(
        home,
        {"action": "send", "chat_id": 5, "text": "Да"},
        lambda **m: sent.append(m),
        Tool(),
    )
    assert calls[-1][1].endswith("/chatik/api/send")
    assert calls[-1][2]["text"] == "Да"


def test_stats_counts_recent_negotiations():
    now = datetime.now(timezone.utc)

    def item(days, state):
        created = (now - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%S%z")
        return {"created_at": created, "state": {"id": state}}

    class Api:
        def get(self, path, params):
            assert path == "/negotiations"
            items = [
                item(0, "response"),
                item(3, "invitation"),
                item(30, "discard_by_employer"),
            ]
            return {"items": items, "pages": 1}

    assert chats._stats(Api()) == {"today": 1, "week": 2, "invitations": 1}


def test_search_flags_from_tool_options():
    from backend.platforms.headhunter import worker

    argv = worker._search_argv(
        {
            "title_only": True,
            "skip_tests": True,
            "labels": ["not_from_agency"],
            "order_by": "publication_time",
        },
        "python",
    )
    assert argv[-6:] == [
        "--search-field",
        "name",
        "--skip-tests",
        "--label",
        "not_from_agency",
        "--order-by=publication_time",
    ]
    assert "--skip-tests" not in worker._search_argv({}, "python")


def test_one_application_per_company_on_hh(tmp_path):
    """«Один отклик в компанию»: кому с hh уже писали — пропускаем."""
    from backend.jobs.applied_log import AppliedLog
    from backend.jobs.job import Job

    (tmp_path / "hh").mkdir()
    AppliedLog(worker._journal_path(tmp_path / "hh")).record(
        Job(role="A", company="Acme", link="l", source="headhunter"),
        "",
        "",
        "applied",
        None,
        [],
    )

    class Base:
        def _should_skip_vacancy(self, vacancy):
            return False

    def skipped(**params):
        op = worker._watched(
            Base,
            lambda **_: None,
            set(),
            {"folder": tmp_path / "hh", **params},
        )()
        return op._should_skip_vacancy({"employer": {"name": "ACME "}})

    assert skipped(common_once=True) is True
    assert skipped() is False
