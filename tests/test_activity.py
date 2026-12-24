"""Строка «что делаю сейчас» на карточках: шаги и причины приходят сами."""

from backend.jobs import activity
from backend.jobs.applied_log import AppliedLog
from backend.jobs.job import Job


def test_run_reports_steps_and_keeps_why_the_last_vacancy_was_rejected(
    tmp_path,
):
    log = AppliedLog(tmp_path / "applied_log.json")
    first = Job(role="Go Dev", company="Acme", source="avito", external_id="1")
    second = Job(role="Python", company="Foo", source="avito", external_id="2")
    with activity.running("avito"):
        assert activity.now()["avito"] == {"stage": "search"}
        activity.say("read", first)
        log.record(
            first, "", "", "skipped_low_fit", 2, ["Нет опыта с **Go**", "ещё"]
        )
        activity.say("letter", second)
        activity.say("pause")
        now = activity.now()["avito"]
        assert (now["stage"], now["role"]) == ("pause", "Python")
        assert now["last"]["stage"] == "skip"
        assert now["last"]["role"] == "Go Dev"
        assert now["last"]["reason"] == "Нет опыта с Go"
        log.record(second, "письмо", "", "applied", 9, ["мелочь"])
        assert activity.now()["avito"]["last"]["stage"] == "sent"
        assert activity.now()["avito"]["last"]["reason"] == ""
    assert activity.now() == {}
    activity.say("read", first)  # вне хода площадки ничего не показываем
    assert activity.now() == {}
