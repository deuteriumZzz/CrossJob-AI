from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from backend.core.constants import RESUME_PDF
from backend.jobs.job import Job
from backend.platforms.avito import pipeline, vacancy


def test_letters_swapped_by_avito_are_restored():
    # «вaканcии» — с латинскими a и c, «Рythоn» — с русскими Р и о
    assert (
        vacancy.restore_letters("вaканcии oт, cо, Рythоn, АРI, FastAPI, ЕГЭ")
        == "вакансии от, со, Python, API, FastAPI, ЕГЭ"
    )


def test_vacancy_without_text_is_an_error(monkeypatch):
    monkeypatch.setattr(vacancy, "_navigate_protected", lambda *args: None)
    monkeypatch.setattr(vacancy, "TEXT_WAIT_SECONDS", -1)
    driver = Mock()
    driver.execute_script.return_value = ""
    with pytest.raises(RuntimeError):
        vacancy.read_vacancy(driver, "https://www.avito.ru/x")


@pytest.fixture
def run(tmp_path, monkeypatch):
    """Прогон с одной вакансией: по карточке 9/10, дальше — как задано."""
    (tmp_path / RESUME_PDF).write_bytes(b"%PDF-")
    events: list = []
    job = Job(
        role="Python",
        company="A",
        location="",
        link="https://www.avito.ru/1",
        description="начало",
        source="avito",
        external_id="1",
    )
    session = Mock()
    monkeypatch.setattr(pipeline, "AvitoSession", lambda *args: session)
    monkeypatch.setattr(
        pipeline,
        "AvitoSource",
        lambda *args: SimpleNamespace(search=lambda _: [job]),
    )
    monkeypatch.setattr(
        pipeline, "generate_cover_letter_for_job", lambda *args: "письмо"
    )
    monkeypatch.setattr(pipeline, "wait_before_apply", lambda: None)
    monkeypatch.setattr(
        pipeline,
        "apply_to_avito_job",
        lambda *args: events.append("отклик") or True,
    )
    log = Mock()
    log.already_applied.return_value = False
    log.applied_today_count.return_value = 0
    monkeypatch.setattr(pipeline, "AppliedLog", lambda *args: log)
    monkeypatch.setattr(
        pipeline, "total_daily_limit_reached", lambda *args: False
    )
    monkeypatch.setattr(pipeline, "log_funnel_summary", lambda *args: None)

    def go(full_text="полный", full_score=9, letter=True):
        monkeypatch.setattr(pipeline, "read_vacancy", lambda *args: full_text)
        monkeypatch.setattr(
            pipeline,
            "score_job_fit",
            lambda _, j, *args, **kwargs: SimpleNamespace(
                score=9 if j.description == "начало" else full_score, gaps=[]
            ),
        )
        monkeypatch.setattr(pipeline, "send_letter", Mock(side_effect=letter))
        if isinstance(letter, bool):
            monkeypatch.setattr(
                pipeline, "send_letter", Mock(return_value=letter)
            )
        pipeline.search_and_apply_avito(
            {
                "dataFolder": tmp_path,
                "outputFileDirectory": tmp_path,
                "limits": {"job_min_score": 5, "job_suitability_score": 7},
                "avito": {"auto_apply": True},
            },
            "key",
        )
        return events, log.record.call_args

    return go


def test_full_text_decides_the_score(run):
    events, record = run(full_score=3)
    assert events == [] and record.args[3] == "skipped_low_fit"


def test_suspicious_phrase_deep_in_the_text_stops_it(run):
    events, record = run(full_text="Лёгкий заработок")
    assert events == [] and record is None


@pytest.mark.parametrize("letter", [False, RuntimeError("чат")])
def test_failed_letter_keeps_the_application_record(run, letter):
    events, record = run(letter=letter)
    assert events == ["отклик"]
    assert record.args[1] == "" and record.kwargs["status"] == "applied"


def test_delivered_letter_is_recorded(run):
    events, record = run()
    assert events == ["отклик"] and record.args[1] == "письмо"


def test_silent_ai_on_the_full_text_leaves_it_for_later(run, monkeypatch):
    monkeypatch.setattr(pipeline, "not_scored", lambda fit: fit.score == 0)
    events, record = run(full_score=0)
    assert events == [] and record is None
