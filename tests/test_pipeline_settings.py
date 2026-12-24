"""Что настройки откликов меняют в самом прогоне площадки (сеть подменена)."""

import importlib
from types import SimpleNamespace

import pytest

from backend.core.constants import RESUME_PDF
from backend.jobs.job import Job

PLATFORMS = {
    "geekjob": ("search_geekjob", "GeekjobSource", "GeekjobClient"),
    "getmatch": (
        "search_getmatch",
        "GetMatchSource",
        "GetMatchClient",
    ),
    "habr_career": (
        "search_and_apply_habr_career",
        "HabrCareerSource",
        "HabrCareerClient",
    ),
    "avito": ("search_and_apply_avito", "AvitoSource", "AvitoSession"),
}


@pytest.fixture(params=PLATFORMS)
def run(request, tmp_path, monkeypatch):
    source = request.param
    entry, source_cls, client_cls = PLATFORMS[source]
    module = importlib.import_module(f"backend.platforms.{source}.pipeline")
    (tmp_path / RESUME_PDF).write_bytes(b"%PDF-")
    sent: list[str] = []

    class Client:
        letter_attached = True
        driver = None

        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def apply(self, link, *args):
            sent.append(link)
            return True

        def close(self):
            pass

        def fresh(self):
            return self.driver

        ensure_logged_in = warm_up = quit = lambda self, *args: None

    jobs = [
        Job(
            role=f"Python {i}",
            company=company,
            link=f"https://site.test/{i}",
            source=source,
            external_id=str(i),
            description="d",
        )
        for i, company in enumerate(["Acme", "Acme", "Beta", "Gamma"])
    ]
    scores = {"Gamma": 3}
    monkeypatch.setattr(module, client_cls, Client)
    monkeypatch.setattr(
        module,
        source_cls,
        lambda *args: SimpleNamespace(search=lambda _: list(jobs)),
    )
    monkeypatch.setattr(
        module,
        "score_job_fit",
        lambda _, job, *args, **kwargs: SimpleNamespace(
            score=scores.get(job.company, 9), gaps=[]
        ),
    )
    monkeypatch.setattr(
        module, "generate_cover_letter_for_job", lambda *args: "письмо"
    )
    monkeypatch.setattr(module, "wait_before_apply", lambda: None)
    monkeypatch.setattr(module, "randomized_daily_limit", lambda n: n)
    monkeypatch.setattr(
        module, "has_saved_session", lambda *args: True, raising=False
    )
    if source == "avito":
        monkeypatch.setattr(
            module,
            "apply_to_avito_job",
            lambda driver, link, *args, **kwargs: Client().apply(link),
        )
        monkeypatch.setattr(module, "read_vacancy", lambda *args: "полный")
        monkeypatch.setattr(module, "send_letter", lambda *args: True)

    def go(own=None, limits=None, **common):
        sent.clear()
        getattr(module, entry)(
            {
                "dataFolder": tmp_path,
                "outputFileDirectory": tmp_path,
                "limits": {
                    "job_min_score": 5,
                    "job_suitability_score": 7,
                    **(limits or {}),
                },
                source: {"auto_apply": True, **(own or {})},
                **common,
            },
            "key",
        )
        return [int(link.rsplit("/", 1)[1]) for link in sent]

    return go


def test_sends_everything_above_the_score(run):
    assert run() == [0, 1, 2]


def test_sending_switch_off_means_search_only(run):
    assert run(own={"auto_apply": False}) == []


def test_one_application_per_company(run):
    assert run(apply_once_at_company=True) == [0, 2]


def test_platform_daily_limit(run):
    assert run(own={"daily_application_limit": 1}) == [0]


def test_total_daily_limit(run):
    assert run(limits={"total_daily_application_limit": 2}) == [0, 1]
