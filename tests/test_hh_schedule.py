from datetime import datetime

from backend.platforms.headhunter import schedule


class Session:
    def __init__(self, stage="idle"):
        self.stage, self.calls = stage, []

    def status(self, config_dir):
        return {"stage": self.stage}

    def search(self, config_dir, params):
        self.calls.append(("search", params))

    def run(self, config_dir, request):
        self.calls.append(("run", request["name"]))


def at(hour):
    return datetime(2026, 1, 5, hour, 30)


def test_day_is_split_exactly():
    for per_day in (1, 10, 30, 200):
        total = sum(schedule.batch(per_day, i) for i in range(7))
        assert total == per_day


def test_apply_once_per_slot_and_silent_at_night(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"apply": True, "per_day": 70, "params": {}})
    session = Session()
    assert schedule.tick(tmp_path, session, at(3)) is None
    assert schedule.tick(tmp_path, session, at(23)) is None
    assert schedule.tick(tmp_path, session, at(9)) == "apply"
    assert schedule.tick(tmp_path, session, at(10)) is None
    assert session.calls == [("search", {"send": True, "limit": 10})]


def test_saved_letter_style_wins_over_config_default(tmp_path):
    """Стиль письма один на всё приложение: плановый отклик пoдхватывает
    его из общего конфига, пока в расписании своего выбора нет, и не
    перебивает выбор пользователя, когда он уже сохранён."""
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"apply": True, "per_day": 7, "params": {}})
    session = Session()
    assert schedule.tick(
        tmp_path, session, at(9), {"letter_style": "memorable"}
    )
    assert session.calls[-1][1]["letter_style"] == "memorable"
    # сохранённый в интерфейсе выбор главнее значения из конфига
    schedule.save(
        tmp_path,
        {"apply": True, "per_day": 7, "params": {"letter_style": "classic"}},
    )
    assert schedule.tick(
        tmp_path, session, at(11), {"letter_style": "memorable"}
    )
    assert session.calls[-1][1]["letter_style"] == "classic"


def test_off_by_default_and_busy_session_is_left_alone(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    assert schedule.tick(tmp_path, Session(), at(12)) is None
    schedule.save(tmp_path, {"bump": True})
    assert schedule.tick(tmp_path, Session("captcha"), at(12)) is None
    session = Session()
    assert schedule.tick(tmp_path, session, at(12)) == "bump"
    assert schedule.tick(tmp_path, session, at(13)) is None
    assert session.calls == [("run", "update-resumes")]


def test_calendar_days_and_hours(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    # 5 января 2026 — понедельник; работаем только по вторникам в 10 и 18
    data = {"apply": True, "per_day": 9, "days": [1], "hours": [18, 10]}
    schedule.save(tmp_path, {**data, "params": {}})
    session = Session()
    assert schedule.tick(tmp_path, session, at(10)) is None
    tuesday = datetime(2026, 1, 6, 10, 5)
    assert schedule.tick(tmp_path, session, tuesday) == "apply"
    assert schedule.tick(tmp_path, session, tuesday.replace(hour=12)) is None
    assert (
        schedule.tick(tmp_path, session, tuesday.replace(hour=18)) == "apply"
    )
    assert [c[1]["limit"] for c in session.calls] == [4, 5]


class Replier(Session):
    def cancel(self):
        self.calls.append(("cancel",))
        self.stage = "idle"


def test_bot_replies_run_in_own_process_and_restart_rarely(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    replier = Replier()
    schedule.replies(tmp_path, replier, at(9))  # выключено — не трогаем
    assert replier.calls == []
    schedule.save(tmp_path, {"reply": True})
    schedule.replies(tmp_path, replier, at(9))
    assert replier.calls == [("run", "reply-chats")]
    replier.stage = "wait"  # цикл модуля работает — не мешаем
    schedule.replies(tmp_path, replier, at(10))
    replier.stage = "captcha"  # ответить некому: гасим, ждём 30 минут
    schedule.replies(tmp_path, replier, datetime(2026, 1, 5, 9, 40))
    assert replier.calls[-1] == ("cancel",)
    schedule.replies(tmp_path, replier, at(10))
    assert replier.calls[-1] == ("run", "reply-chats")
    schedule.save(tmp_path, {})  # выключили — останавливаем
    replier.stage = "wait"
    schedule.replies(tmp_path, replier, at(11))
    assert replier.calls[-1] == ("cancel",)


def test_bot_replies_start_at_once_after_app_restart(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    # прошлый запуск приложения стартовал автоответчик 5 минут назад
    schedule.save(
        tmp_path,
        {
            "reply": True,
            "reply_started": datetime(2026, 1, 5, 8, 55).isoformat(),
        },
    )
    fresh = Replier()  # новый процесс сервера — ещё ничего не запускал
    schedule.replies(tmp_path, fresh, at(9))
    assert fresh.calls == [("run", "reply-chats")]


def test_apply_stops_at_the_daily_limit(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"apply": True, "per_day": 70, "params": {}})
    session = Session()
    assert schedule.tick(tmp_path, session, at(9), room=lambda _: 0) is None
    assert schedule.tick(tmp_path, session, at(9), room=lambda _: 3) == "apply"
    assert session.calls == [("search", {"send": True, "limit": 3})]


def test_watch_keeps_settings_changed_during_the_request(
    tmp_path, monkeypatch
):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"notify": True, "per_day": 10})

    def slow_query(*_):
        schedule.save(tmp_path, {**schedule.load(tmp_path), "per_day": 50})
        return {"items": []}

    monkeypatch.setattr(schedule, "query_worker", slow_query)
    schedule.watch(tmp_path, schedule.load(tmp_path), at(12), print)
    assert schedule.load(tmp_path)["per_day"] == 50


def test_bot_replies_wait_for_start_button(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"reply": True})
    replier = Replier()
    schedule.replies(tmp_path, replier, at(9), started=False)
    assert replier.calls == []  # приложение только открыли
    schedule.replies(tmp_path, replier, at(9), started=True)
    replier.stage = "wait"
    schedule.replies(tmp_path, replier, at(9), started=False)
    assert replier.calls[-1] == ("cancel",)
    replier.stage = "idle"  # запустили снова — отвечает сразу, без паузы
    schedule.replies(tmp_path, replier, at(9), started=True)
    assert replier.calls[-1] == ("run", "reply-chats")


def test_stop_cancels_only_scheduled_run():
    session = Replier()
    session.scheduled = False  # начали кнопкой
    schedule.stop(session)
    assert session.calls == []
    session.scheduled = True
    schedule.stop(session)
    assert session.calls == [("cancel",)]


def test_cycle_turn_sends_what_gathered_since_the_last_one(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(
        tmp_path, {"apply": True, "bump": True, "per_day": 48, "params": {}}
    )
    session = Session()
    nonstop = lambda: (True, 3)

    def turn(now):
        return schedule.tick(tmp_path, session, now, None, nonstop, turn=True)

    # свой тикер hh в режиме 24/7 только поднимает резюме
    assert schedule.tick(tmp_path, session, at(9), None, nonstop) == "bump"
    assert schedule.tick(tmp_path, session, at(9), None, nonstop) is None
    assert turn(at(10)) == "apply"
    assert turn(at(10)) is None
    assert turn(at(12)) == "apply"
    assert turn(at(23)) == "apply"
    sent = [p["limit"] for name, p in session.calls if name == "search"]
    assert sent == [1, 4, 7]  # 2 в час; после долгой паузы — не больше захода


def test_stop_does_not_start_a_turn_after_shutdown(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"apply": True, "per_day": 30, "params": {}})
    session = Session()
    assert (
        schedule.tick(
            tmp_path, session, at(9), None, None, None, can_start=lambda: False
        )
        is None
    )
    assert session.calls == []


def test_force_cancel_stops_even_manual_run():
    session = Replier()
    session.scheduled = False  # как будто кнопка запустила
    schedule.cancel(session)
    assert session.calls == [("cancel",)]


def test_replies_checks_started_flag_under_lock(tmp_path):
    (tmp_path / "resumes.json").write_text("[]")
    schedule.save(tmp_path, {"reply": True})
    replier = Replier()
    schedule.replies(tmp_path, replier, at(9), started=lambda: False)
    assert replier.calls == []
