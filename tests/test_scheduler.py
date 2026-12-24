import tempfile
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

from backend.scheduling.scheduler import Scheduler
from backend.scheduling.state import load_state


def _make_scheduler(tmp, parameters, source_map, now=None):
    return Scheduler(
        source_map=source_map,
        parameters=parameters,
        llm_api_key="key",
        output_folder=Path(tmp),
        now_fn=lambda: now or datetime(2026, 8, 20, 10, 0, 0),
    )


def test_due_sources_skips_disabled_sources():
    with tempfile.TemporaryDirectory() as tmp:
        scheduler = _make_scheduler(
            tmp,
            parameters={
                "headhunter": {"schedule_enabled": True},
                "geekjob": {"schedule_enabled": False},
            },
            source_map={
                "headhunter": lambda p, k: None,
                "geekjob": lambda p, k: None,
            },
        )
        assert scheduler.due_sources() == ["headhunter"]


def test_due_sources_skips_telegram_search_while_live_watcher_is_enabled():
    """Постоянный watcher владеет Telethon-сессией; второй клиент из
    планового поиска иначе открывает ту же SQLite-сессию параллельно."""
    with tempfile.TemporaryDirectory() as tmp:
        scheduler = _make_scheduler(
            tmp,
            parameters={
                "telegram": {
                    "watch_enabled": True,
                    "schedule_enabled": True,
                }
            },
            source_map={"telegram": lambda p, k: None},
        )
        scheduler._telegram_watcher = SimpleNamespace(is_alive=lambda: True)

        assert scheduler.due_sources() == []


def test_due_sources_allows_telegram_search_when_live_watcher_is_off():
    with tempfile.TemporaryDirectory() as tmp:
        scheduler = _make_scheduler(
            tmp,
            parameters={
                "telegram": {
                    "watch_enabled": False,
                    "schedule_enabled": True,
                }
            },
            source_map={"telegram": lambda p, k: None},
        )

        assert scheduler.due_sources() == ["telegram"]


def test_due_sources_allows_telegram_search_after_watcher_stops():
    with tempfile.TemporaryDirectory() as tmp:
        scheduler = _make_scheduler(
            tmp,
            parameters={
                "telegram": {
                    "watch_enabled": True,
                    "schedule_enabled": True,
                }
            },
            source_map={"telegram": lambda p, k: None},
        )
        scheduler._telegram_watcher = SimpleNamespace(is_alive=lambda: False)

        assert scheduler.due_sources() == ["telegram"]


def test_due_sources_respects_next_run():
    with tempfile.TemporaryDirectory() as tmp:
        calls = []
        scheduler = _make_scheduler(
            tmp,
            parameters={"headhunter": {"schedule_enabled": True}},
            source_map={"headhunter": lambda p, k: calls.append(1)},
        )
        scheduler.run_once()
        assert calls == [1]

        # Тот же момент времени снова — уже не due, next_run в будущем.
        assert scheduler.due_sources() == []


def test_run_once_advances_next_run_by_interval_hours():
    with tempfile.TemporaryDirectory() as tmp:
        now = datetime(2026, 8, 20, 10, 0, 0)
        scheduler = _make_scheduler(
            tmp,
            parameters={
                "headhunter": {
                    "schedule_enabled": True,
                    "interval_hours": 5,
                }
            },
            source_map={"headhunter": lambda p, k: None},
            now=now,
        )
        scheduler.run_once()

        state = load_state(Path(tmp))
        assert state["headhunter"]["status"] == "ok"
        expected_next = now + timedelta(hours=5)
        assert state["headhunter"]["next_run"] == expected_next.isoformat()


def test_run_once_records_error_and_does_not_raise():
    with tempfile.TemporaryDirectory() as tmp:

        def boom(p, k):
            raise RuntimeError("network down")

        scheduler = _make_scheduler(
            tmp,
            parameters={"headhunter": {"schedule_enabled": True}},
            source_map={"headhunter": boom},
        )

        scheduler.run_once()

        state = load_state(Path(tmp))
        assert state["headhunter"]["status"] == "error"
        assert "network down" in state["headhunter"]["last_error"]


def test_reply_checks_on_by_default_but_hh_only_with_platform():
    noop = lambda p, k: None  # noqa: E731
    checks = {
        "check_email_replies": noop,
        "check_hh_replies": noop,
    }
    with tempfile.TemporaryDirectory() as tmp:
        off = _make_scheduler(tmp, {}, checks)
        assert off.due_sources() == [
            "check_email_replies"
        ]  # hh не в расписании — браузер не открываем
        on = _make_scheduler(
            tmp, {"headhunter": {"schedule_enabled": True}}, checks
        )
        assert sorted(on.due_sources()) == sorted(checks)


def test_continuous_cycle_runs_one_source_per_tick_round_robin():
    """limits.continuous_cycle_enabled: все площадки из ротации сначала
    due одновременно, но за один run_once() уходит только первая по
    порядку — следующий тик подхватывает следующую (round-robin), а не
    все разом. check_* задачи в ротацию не входят и идут как обычно."""
    with tempfile.TemporaryDirectory() as tmp:
        calls = []
        now = datetime(2026, 8, 20, 10, 0, 0)
        parameters = {
            "headhunter": {"schedule_enabled": True},
            "geekjob": {"schedule_enabled": True},
            "getmatch": {"schedule_enabled": True},
            "limits": {
                "continuous_cycle_enabled": True,
                "continuous_cycle_gap_minutes": 3,
            },
        }
        source_map = {
            name: (lambda p, k, n=name: calls.append(n))
            for name in ("headhunter", "geekjob", "getmatch")
        }
        scheduler = _make_scheduler(tmp, parameters, source_map, now=now)
        scheduler.run_once()
        assert calls == ["headhunter"]
        scheduler.run_once()
        assert calls == ["headhunter", "geekjob"]
        scheduler.run_once()
        assert calls == ["headhunter", "geekjob", "getmatch"]

        # Ещё виток раньше 3 минут — headhunter пока не due снова.
        scheduler.run_once()
        assert calls == ["headhunter", "geekjob", "getmatch"]

        from backend.scheduling.state import get_next_run

        assert get_next_run(Path(tmp), "headhunter") == now + timedelta(
            minutes=3
        )


def test_continuous_cycle_hh_chat_check_is_its_own_turn_in_the_round():
    """Постоянный цикл: чат HH (автоответ, досылка письма, напоминания) —
    отдельный ход в общем круге после площадок, а не прицеп к каждому
    ходу HH. Следует галочке самого HH, даже если у check_hh_replies свой
    флаг выключен (живой конфиг: check_hh_replies.schedule_enabled=false)."""
    with tempfile.TemporaryDirectory() as tmp:
        calls = []
        clock = [datetime(2026, 8, 20, 10, 0, 0)]
        names = ["headhunter", "geekjob", "check_hh_replies"]
        scheduler = Scheduler(
            source_map={
                n: (lambda n: lambda p, k: calls.append(n))(n) for n in names
            },
            parameters={
                "headhunter": {"schedule_enabled": True},
                "geekjob": {"schedule_enabled": True},
                "check_hh_replies": {"schedule_enabled": False},
                "limits": {
                    "continuous_cycle_enabled": True,
                    "continuous_cycle_gap_minutes": 3,
                },
            },
            llm_api_key="key",
            output_folder=Path(tmp),
            now_fn=lambda: clock[0],
        )
        for _ in range(3):
            scheduler.run_once()
            clock[0] += timedelta(seconds=30)
        assert sorted(calls) == sorted(names)  # каждый по разу за круг
        clock[0] += timedelta(minutes=5)
        for _ in range(3):
            scheduler.run_once()
            clock[0] += timedelta(seconds=30)
        assert calls[3:] == calls[:3]  # второй круг в том же порядке


def test_continuous_cycle_goes_round_in_the_shown_order():
    """Живой инцидент: прогон HH длиннее gap — к его концу HH снова due и
    первый по порядку, и getmatch/linkedin/… не запускались 4 дня. Ход —
    следующей по кругу после прошлой: порядок тот же, что в интерфейсе."""
    from backend.scheduling.state import record_run_result

    with tempfile.TemporaryDirectory() as tmp:
        calls = []
        now = datetime(2026, 10, 1, 23, 0, 0)
        names = ["headhunter", "geekjob", "getmatch", "linkedin"]
        parameters = {n: {"schedule_enabled": True} for n in names}
        parameters["limits"] = {
            "continuous_cycle_enabled": True,
            "continuous_cycle_gap_minutes": 3,
        }
        source_map = {
            n: (lambda n: lambda p, k: calls.append(n))(n) for n in names
        }
        out = Path(tmp)
        for name, waited in (
            ("headhunter", timedelta(minutes=1)),
            ("geekjob", timedelta(minutes=2)),
            ("getmatch", timedelta(days=4)),
            ("linkedin", timedelta(days=3)),
        ):
            record_run_result(out, name, "ok", now - waited, now - waited)
        clock = [now]
        scheduler = Scheduler(
            source_map=source_map,
            parameters=parameters,
            llm_api_key="key",
            output_folder=out,
            now_fn=lambda: clock[0],
        )
        for _ in range(5):
            scheduler.run_once()
            clock[0] += timedelta(minutes=5)  # HH к каждому ходу снова готов
        ring = ["linkedin", "geekjob", "getmatch", "headhunter"]
        assert calls == [*ring, "linkedin"]


def test_continuous_cycle_runs_platform_before_collectors():
    with tempfile.TemporaryDirectory() as tmp:
        calls = []
        parameters = {
            "headhunter": {"schedule_enabled": True},
            "company_sites": {"schedule_enabled": True},
            "limits": {"continuous_cycle_enabled": True},
        }
        source_map = {
            name: (lambda p, k, n=name: calls.append(n))
            for name in ("headhunter", "company_sites")
        }
        scheduler = _make_scheduler(
            tmp, parameters, source_map, now=datetime(2026, 10, 9, 10, 0)
        )
        scheduler.run_once()
        assert calls == ["headhunter", "company_sites"]


def test_scheduler_knows_which_source_is_on_turn_and_forgets_after():
    with tempfile.TemporaryDirectory() as tmp:
        seen = []
        holder = {}

        def hh(p, k):
            seen.append(holder["s"].current)

        def boom(p, k):
            seen.append(holder["s"].current)
            raise RuntimeError("x")

        holder["s"] = scheduler = _make_scheduler(
            tmp,
            parameters={
                "headhunter": {"schedule_enabled": True},
                "geekjob": {"schedule_enabled": True},
            },
            source_map={"headhunter": hh, "geekjob": boom},
        )
        scheduler.run_once()
        assert [c["source"] for c in seen] == ["headhunter", "geekjob"]
        assert (
            seen[0]["since"] == "2026-08-20T10:00:00"
            and seen[0]["cycle"] is False
        )
        assert (
            scheduler.current is None
        )  # ход закончился (и с ошибкой тоже) — никто не ходит


def test_stop_interrupts_current_turn_and_skips_the_rest(tmp_path):
    """«Остановить» действует сразу, а не когда доиграет ход площадки."""
    ran = []

    def first(p, k, stop_event=None):
        ran.append("first")
        scheduler.stop()
        ran.append(stop_event.is_set())

    scheduler = _make_scheduler(
        tmp_path,
        {
            "geekjob": {"schedule_enabled": True},
            "getmatch": {"schedule_enabled": True},
        },
        {"geekjob": first, "getmatch": lambda p, k: ran.append("second")},
    )
    scheduler.run_once()
    assert ran == ["first", True]
