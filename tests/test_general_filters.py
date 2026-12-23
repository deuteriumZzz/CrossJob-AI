"""M1: общие фильтры («Что ищу») доходят до запроса каждой площадки."""

from src.hh_engine.worker import _search_argv, _with_general
from src.job_sources.filters import hh_general

GENERAL = {
    "positions": ["Python developer", "Go developer"],
    "remote": True,
    "onsite": True,
    "levels": ["middle"],
    "employment_types": ["full", "internship"],
    "posted_within_days": 7,
    "only_with_salary": True,
}


def test_hh_takes_general_over_saved_params():
    saved = {
        "queries": ["python developer", "Backend"],
        "fmt": ["hybrid"],
        "experience": "moreThan6",
        "emp": "part",
        "period": 30,
        "only_with_salary": False,
    }
    p = _with_general({**saved, "general": hh_general(GENERAL)})
    assert p["queries"] == ["Python developer", "Go developer", "Backend"]
    assert p["fmt"] == ["remote", "onsite"]
    assert p["experiences"] == ["between1And3", "between3And6"]
    argv = _search_argv({**p, "experience": p["experiences"][0]}, "x")
    assert "--work-format" in argv and "ON_SITE" in argv and "REMOTE" in argv
    i = argv.index("--employment")
    assert argv[i + 1:i + 3] == ["full", "probation"]
    assert "--period=7" in argv and "--only-with-salary" in argv
    assert argv[argv.index("--experience") + 1] == "between1And3"


def test_hh_without_general_keeps_saved_params():
    saved = {"fmt": ["onsite"], "experience": "noExperience"}
    assert _with_general(saved) == saved
    assert "ON_SITE" in _search_argv(saved, "")


# ── Матрица: каждый общий фильтр, который площадка «умеет» по FILTER_SUPPORT,
# реально меняет её запрос (или отсев). Новая площадка или новый фильтр без
# перевода — тест падает.
from datetime import datetime, timedelta, timezone  # noqa: E402
from types import SimpleNamespace  # noqa: E402
from unittest.mock import MagicMock, patch  # noqa: E402

from src.job import Job  # noqa: E402
from src.job_sources import filters as F  # noqa: E402

OLD = (datetime.now(timezone.utc) - timedelta(days=20)).isoformat()


def _hh(prefs):
    p = _with_general({"general": hh_general(prefs)})
    return " ".join(_search_argv({**p, "experience": (p["experiences"] or [""])[0]}, "q"))


def _habr_kwargs(prefs):
    from src.job_sources.habr_career.source import HabrCareerSource

    client = MagicMock()
    client.search_html.return_value = ""
    HabrCareerSource(client).search({**prefs, "positions": ["python"]})
    return client.search_html.call_args.kwargs


def _getmatch_drops_unsalaried(prefs):
    from src.job_sources.getmatch.source import GetMatchSource

    client = MagicMock()
    client.search_vacancies_api.side_effect = [[Job(role="Python", external_id="1", link="x")], []]
    with patch("src.job_sources.getmatch.source.seen_ids_for", return_value=set()):
        return GetMatchSource(client).search({**prefs, "positions": ["python"]}) == []


def _telegram_llm(answer, prefs):
    from src.job_sources.telegram import watcher

    llm = SimpleNamespace(invoke=lambda _: SimpleNamespace(content=answer))
    with patch("src.job_sources.llm_provider.get_chat_llm", return_value=llm):
        return watcher._llm_check_post(
            "post", "key", (), ["Python"], "", F.work_formats(prefs), F.levels(prefs)
        )


def _telegram_dropped(prefs, text, age_days=0):
    from src.job_sources.telegram.source import TelegramSource

    msg = SimpleNamespace(id=1, text=text, date=datetime.now(timezone.utc) - timedelta(days=age_days))
    client = SimpleNamespace(iter_channel_messages=lambda channel, limit: [msg])
    return TelegramSource(client).search({**prefs, "positions": ["Python"], "telegram": {"channels": ["jobs"]}}) == []


PROBES = {
    "headhunter": {
        "formats": lambda: "--work-format REMOTE" in _hh({"remote": True}),
        "levels": lambda: "--experience moreThan6" in _hh({"levels": ["lead"]}),
        "employment": lambda: "--employment part" in _hh({"employment_types": ["part"]}),
        "period": lambda: "--period=3" in _hh({"posted_within_days": 3}),
        "salary": lambda: "--only-with-salary" in _hh({"only_with_salary": True}),
    },
    "linkedin": {
        "formats": lambda: F.linkedin_search_params({"hybrid": True})["f_WT"] == "3",
        "levels": lambda: F.linkedin_search_params({"levels": ["intern"]})["f_E"] == "1",
        "employment": lambda: F.linkedin_search_params({"employment_types": ["part"]})["f_JT"] == "P",
        "period": lambda: F.linkedin_search_params({"posted_within_days": 1})["f_TPR"] == "r86400",
    },
    "getmatch": {
        "formats": lambda: F.getmatch_locations({"remote": True}) == ["remote"],
        "levels": lambda: F.getmatch_seniority({"levels": ["senior"]}) == ["senior"],
        "period": lambda: F.getmatch_period({"posted_within_days": 7}) == "7d",
        "salary": lambda: _getmatch_drops_unsalaried({"only_with_salary": True}),
    },
    "habr_career": {
        "formats": lambda: _habr_kwargs({"remote": True})["remote_only"] is True,
        "levels": lambda: _habr_kwargs({"levels": ["middle"]})["qualification"] == "middle",
        "employment": lambda: _habr_kwargs({"employment_types": ["part"]})["employment_type"] == "part_time",
        "period": lambda: F.posted_too_old(OLD, {"posted_within_days": 7}),
        "salary": lambda: _habr_kwargs({"only_with_salary": True})["only_with_salary"] is True,
    },
    "geekjob": {
        "formats": lambda: F.geekjob_search_params({"remote": True}).get("rm") == "1",
        "employment": lambda: F.geekjob_search_params({"employment_types": ["part"]}).get("pt") == "1",
        "period": lambda: F.posted_too_old(OLD, {"posted_within_days": 7}),
        "salary": lambda: F.geekjob_search_params({"only_with_salary": True}).get("s") == "1",
    },
    "avito": {
        "formats": lambda: F.remote_only({"remote": True}) and F.avito_click_format({"onsite": True}) == "office",
        "levels": lambda: F.avito_experience({"levels": ["senior", "lead"]}) == "over_3_years",
        "employment": lambda: F.single_employment({"employment_types": ["full"]}) == "full_time",
    },
    "telegram": {
        "formats": lambda: _telegram_llm("vacancy: да\nrole: да\nformat: office", {"remote": True})[2] is False,
        "levels": lambda: _telegram_llm("vacancy: да\nrole: да\nformat: remote\nlevel: junior", {"levels": ["senior"]})[1] is False,
        "period": lambda: _telegram_dropped({"posted_within_days": 1}, "Python developer", age_days=3),
        "salary": lambda: _telegram_dropped({"only_with_salary": True}, "Python developer")
        and not _telegram_dropped({"only_with_salary": True}, "Python developer, 250к"),
    },
}


def test_every_supported_general_filter_changes_the_request():
    for source, support in F.FILTER_SUPPORT.items():
        assert set(support) == {"formats", "salary", "levels", "employment", "period"}, source
        for name, supported in support.items():
            probe = PROBES[source].get(name)
            if supported:
                assert probe is not None, f"{source}: {name} заявлен, но не переведён"
                assert probe(), f"{source}: {name} не дошёл до запроса"
            else:
                assert probe is None, f"{source}: {name} работает — отметьте в FILTER_SUPPORT"


def test_level_not_named_in_post_is_not_dropped():
    assert _telegram_llm("vacancy: да\nrole: да\nformat: remote", {"levels": ["senior"]})[1] is True


def test_profession_experience_not_total():
    """Моряк, ставший разработчиком: стаж в профессии — только IT-место."""
    from src.hh_engine import ai_config

    resume = {
        "title": "Python-разработчик",
        "total_experience": {"months": 66},
        "experience": [
            {"position": "Backend-разработчик (Python)", "start": "2024-12-01", "end": "2026-10-01"},
            {"position": "2-й помощник капитана", "start": "2022-06-01", "end": "2023-05-01"},
        ],
    }
    assert ai_config.profession_months(resume) == 22  # без ИИ: по заголовку резюме
    # профессия любая: ищем капитаном — считается морской стаж
    assert ai_config.profession_months(resume, positions=["Помощник капитана"]) == 11
    assert ai_config.months_text(22) == "1 год 10 мес."
    assert ai_config.parse_months("1 год 10 мес.") == 22 and ai_config.parse_months("6") == 72


def test_autofill_replaces_old_total_years(tmp_path):
    from src.hh_engine import ai_config

    ai_config.save_profile(tmp_path, {"years": "6"})  # раньше автозаполнялся общий стаж
    ai_config.autofill(tmp_path, {
        "title": "Python-разработчик", "total_experience": {"months": 66},
        "experience": [{"position": "Python developer", "start": "2024-12-01", "end": "2026-10-01"}],
    })
    assert ai_config.load_profile(tmp_path)["years"] == "1 год 10 мес."
    ai_config.save_profile(tmp_path, {"years": "3"})  # введено руками — не трогаем
    ai_config.autofill(tmp_path, {"total_experience": {"months": 66}, "experience": []})
    assert ai_config.load_profile(tmp_path)["years"] == "3"


def test_hh_experience_queue_follows_profession():
    junior_middle = {"levels": ["junior", "middle"]}
    assert F.hh_experience_queue(junior_middle, 22) == ["between1And3", "between3And6", "noExperience"]
    assert F.hh_experience_queue(junior_middle, None) == ["noExperience", "between1And3", "between3And6"]
    assert F.hh_experience_queue({}, 22) == []  # уровни не выбраны — все вакансии
    p = _with_general({"general": hh_general(junior_middle, 22)})
    assert p["experiences"][0] == "between1And3"


def test_profession_by_ai_follows_searched_positions(tmp_path, monkeypatch):
    from src.hh_engine import ai_config

    resume = {
        "title": "Python-разработчик", "total_experience": {"months": 66},
        "experience": [
            {"position": "Backend-разработчик (Python)", "start": "2024-12-01", "end": "2026-10-01"},
            {"position": "2-й помощник капитана", "start": "2022-06-01", "end": "2023-05-01"},
        ],
    }
    calls = []

    def fake_ask(_dir, _system, user):
        calls.append(user)
        return '{"relevant": [1]}' if "Капитан" in user else '{"relevant": [0]}'

    monkeypatch.setattr(ai_config, "ask", fake_ask)
    assert ai_config.profession(tmp_path, resume, ["Python Developer"]) == 22
    assert ai_config.profession(tmp_path, resume, ["Python Developer"]) == 22
    assert len(calls) == 1  # кэш до смены должностей
    assert ai_config.load_profile(tmp_path)["years"] == "1 год 10 мес."
    assert ai_config.profession(tmp_path, resume, ["Капитан"]) == 11
    assert ai_config.load_profile(tmp_path)["years"] == "11 мес."  # автозначение следует
    ai_config.save_profile(tmp_path, {"years": "5 лет"})  # руками — не трогаем
    ai_config.profession(tmp_path, resume, ["Python Developer"])
    assert ai_config.load_profile(tmp_path)["years"] == "5 лет"
