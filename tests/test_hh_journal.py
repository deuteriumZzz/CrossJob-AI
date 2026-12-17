from src.hh_engine import worker
from src.job_sources.applied_log import AppliedLog


def test_sent_application_reaches_the_journal(tmp_path):
    vacancy = {
        "id": "7",
        "name": "Python developer",
        "employer": {"name": "Acme"},
        "salary": {"from": 100000, "currency": "RUR"},
    }
    worker._journal(str(tmp_path / "hh"), {"resume_id": "ab"}, vacancy, "Привет")
    log = AppliedLog(tmp_path / "output" / "applied_log.json")
    assert log.funnel()
    entry = log.find_by_company("acme")[0]
    assert entry["source"] == "headhunter" and entry["cover_letter"] == "Привет"
