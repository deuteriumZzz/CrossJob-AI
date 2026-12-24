import tempfile
from pathlib import Path

from backend.jobs.applied_log import AppliedLog, effective_stage
from backend.jobs.job import Job


def _job(n: str, source: str = "headhunter") -> Job:
    return Job(
        role=f"Dev {n}",
        company=f"Co {n}",
        link=f"https://example.com/{n}",
        source=source,
        external_id=n,
    )


def test_effective_stage_from_hh_state_and_manual_override():
    assert effective_stage({}) is None
    assert effective_stage({"last_known_state": "Не просмотрен"}) is None
    assert effective_stage({"last_known_state": "Просмотрен"}) is None
    assert effective_stage({"last_known_state": "Вакансия в архиве"}) is None
    assert (
        effective_stage(
            {"last_known_state": "Вакансия недоступна для текущего аккаунта"}
        )
        is None
    )
    assert effective_stage({"last_known_state": "Отказ"}) == "rejected"
    assert effective_stage({"last_known_state": "Приглашение"}) == "interview"
    assert effective_stage({"last_known_state": "Есть ответ"}) == "replied"
    assert (
        effective_stage({"last_known_state": "Отказ", "stage": "offer"})
        == "offer"
    )


def test_set_and_clear_stage():
    with tempfile.TemporaryDirectory() as tmp:
        log = AppliedLog(Path(tmp) / "applied_log.json")
        for n in ("1", "2", "3"):
            log.record(_job(n), "", "", "applied", 8, [])
        log.record(_job("4"), "", "", "dry_run", 8, [])

        assert log.set_stage("headhunter", "1", "interview") is True
        assert log.set_stage("headhunter", "2", "rejected") is True
        assert log.set_stage("headhunter", "404", "offer") is False

        stage = lambda n: log.find_by_source_and_external_id("headhunter", n)[
            "stage"
        ]  # noqa: E731
        assert (stage("1"), stage("2")) == ("interview", "rejected")

        log.set_stage("headhunter", "1", None)
        entry = log.find_by_source_and_external_id("headhunter", "1")
        assert "stage" not in entry
