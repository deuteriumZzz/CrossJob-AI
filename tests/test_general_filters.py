"""M1: общие фильтры («Что ищу») доходят до запроса каждой площадки."""

import pytest

from backend.jobs.filters import hh_general
from backend.platforms.headhunter.worker import _search_argv, _with_general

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
    assert argv[i + 1 : i + 3] == ["full", "probation"]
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

from backend.jobs import filters as F  # noqa: E402
from backend.jobs.job import Job  # noqa: E402

OLD = (datetime.now(timezone.utc) - timedelta(days=20)).isoformat()


def _hh(prefs):
    p = _with_general({"general": hh_general(prefs)})
    return " ".join(
        _search_argv({**p, "experience": (p["experiences"] or [""])[0]}, "q")
    )


def _habr_kwargs(prefs):
    from backend.platforms.habr_career.source import HabrCareerSource

    client = MagicMock()
    client.search_html.return_value = ""
    HabrCareerSource(client).search({**prefs, "positions": ["python"]})
    # первый запрос: с уровнем (последний идёт без него)
    return client.search_html.call_args_list[0].kwargs


def _getmatch_drops_unsalaried(prefs):
    from backend.platforms.getmatch.source import GetMatchSource

    client = MagicMock()
    client.search_vacancies_api.side_effect = [
        [Job(role="Python", external_id="1", link="x")],
        [],
    ]
    with patch(
        "backend.platforms.getmatch.source.seen_ids_for", return_value=set()
    ):
        return (
            GetMatchSource(client).search({**prefs, "positions": ["python"]})
            == []
        )


def _telegram_llm(answer, prefs):
    from backend.platforms.telegram import post_filter

    llm = SimpleNamespace(invoke=lambda _: SimpleNamespace(content=answer))
    with patch("backend.ai.provider.get_chat_llm", return_value=llm):
        return post_filter.check_post_with_llm(
            "post",
            "key",
            (),
            ["Python"],
            "",
            F.work_formats(prefs),
            F.levels(prefs),
        )


def _telegram_dropped(prefs, text, age_days=0):
    from backend.platforms.telegram.source import TelegramSource

    msg = SimpleNamespace(
        id=1,
        text=text,
        date=datetime.now(timezone.utc) - timedelta(days=age_days),
    )
    client = SimpleNamespace(
        iter_channel_messages=lambda channel, limit: [msg]
    )
    return (
        TelegramSource(client).search(
            {
                **prefs,
                "positions": ["Python"],
                "telegram": {"channels": ["jobs"]},
            }
        )
        == []
    )


PROBES = {
    "headhunter": {
        "formats": lambda: "--work-format REMOTE" in _hh({"remote": True}),
        "levels": lambda: "--experience moreThan6"
        in _hh({"levels": ["lead"]}),
        "employment": lambda: "--employment part"
        in _hh({"employment_types": ["part"]}),
        "period": lambda: "--period=3" in _hh({"posted_within_days": 3}),
        "salary": lambda: "--only-with-salary"
        in _hh({"only_with_salary": True}),
    },
    "linkedin": {
        "formats": lambda: F.linkedin_search_params({"hybrid": True})["f_WT"]
        == "3",
        "levels": lambda: F.linkedin_search_params({"levels": ["intern"]})[
            "f_E"
        ]
        == "1",
        "employment": lambda: F.linkedin_search_params(
            {"employment_types": ["part"]}
        )["f_JT"]
        == "P",
        "period": lambda: F.linkedin_search_params({"posted_within_days": 1})[
            "f_TPR"
        ]
        == "r86400",
    },
    "getmatch": {
        "formats": lambda: F.getmatch_locations({"remote": True})
        == ["remote"],
        "levels": lambda: F.getmatch_seniority({"levels": ["senior"]})
        == ["senior"],
        "period": lambda: F.getmatch_period({"posted_within_days": 7}) == "7d",
        "salary": lambda: _getmatch_drops_unsalaried(
            {"only_with_salary": True}
        ),
    },
    "habr_career": {
        "formats": lambda: _habr_kwargs({"remote": True})["remote_only"]
        is True,
        "levels": lambda: _habr_kwargs({"levels": ["middle"]})["qualification"]
        == "middle",
        "employment": lambda: _habr_kwargs({"employment_types": ["part"]})[
            "employment_type"
        ]
        == "part_time",
        "period": lambda: F.posted_too_old(OLD, {"posted_within_days": 7}),
        "salary": lambda: _habr_kwargs({"only_with_salary": True})[
            "only_with_salary"
        ]
        is True,
    },
    "geekjob": {
        "levels": lambda: F.title_breaks_filters(
            "Senior Backend Developer", {"levels": ["junior", "middle"]}
        ),
        "formats": lambda: F.geekjob_search_params({"remote": True}).get("rm")
        == "1",
        "employment": lambda: F.geekjob_search_params(
            {"employment_types": ["part"]}
        ).get("pt")
        == "1",
        "period": lambda: F.posted_too_old(OLD, {"posted_within_days": 7}),
        "salary": lambda: F.geekjob_search_params(
            {"only_with_salary": True}
        ).get("s")
        == "1",
    },
    "avito": {
        "formats": lambda: F.remote_only({"remote": True})
        and F.avito_click_format({"onsite": True}) == "office",
        "levels": lambda: F.avito_experience({"levels": ["senior"]})
        == "over_3_years"
        and F.avito_experience({"levels": ["junior", "middle"]}) == "",
        "employment": lambda: F.single_employment(
            {"employment_types": ["full"]}
        )
        == "full_time",
    },
    "telegram": {
        "formats": lambda: _telegram_llm(
            "vacancy: да\nrole: да\nformat: office", {"remote": True}
        )[2]
        is False,
        "levels": lambda: _telegram_llm(
            "vacancy: да\nrole: да\nformat: remote\nlevel: junior",
            {"levels": ["senior"]},
        )[1]
        is False,
        "period": lambda: _telegram_dropped(
            {"posted_within_days": 1}, "Python developer", age_days=3
        ),
        "salary": lambda: _telegram_dropped(
            {"only_with_salary": True}, "Python developer"
        )
        and not _telegram_dropped(
            {"only_with_salary": True}, "Python developer, 250к"
        ),
    },
}


def test_every_supported_general_filter_changes_the_request():
    for source, support in F.FILTER_SUPPORT.items():
        assert set(support) == {
            "formats",
            "salary",
            "levels",
            "employment",
            "period",
        }, source
        for name, supported in support.items():
            probe = PROBES[source].get(name)
            if supported:
                assert (
                    probe is not None
                ), f"{source}: {name} заявлен, но не переведён"
                assert probe(), f"{source}: {name} не дошёл до запроса"
            else:
                assert (
                    probe is None
                ), f"{source}: {name} работает — отметьте в FILTER_SUPPORT"


def test_level_not_named_in_post_is_not_dropped():
    assert (
        _telegram_llm(
            "vacancy: да\nrole: да\nformat: remote", {"levels": ["senior"]}
        )[1]
        is True
    )


def test_profession_experience_not_total():
    """Моряк, ставший разработчиком: стаж в профессии — только IT-место."""
    from backend.platforms.headhunter import candidate_profile

    resume = {
        "title": "Python-разработчик",
        "total_experience": {"months": 66},
        "experience": [
            {
                "position": "Backend-разработчик (Python)",
                "start": "2024-12-01",
                "end": "2026-10-01",
            },
            {
                "position": "2-й помощник капитана",
                "start": "2022-06-01",
                "end": "2023-05-01",
            },
        ],
    }
    assert (
        candidate_profile.profession_months(resume) == 22
    )  # без ИИ: по заголовку резюме
    # профессия любая: ищем капитаном — считается морской стаж
    assert (
        candidate_profile.profession_months(
            resume, positions=["Помощник капитана"]
        )
        == 11
    )
    assert candidate_profile.months_text(22) == "1 год 10 мес."
    assert (
        candidate_profile.parse_months("1 год 10 мес.") == 22
        and candidate_profile.parse_months("6") == 72
    )


def test_autofill_replaces_old_total_years(tmp_path):
    from backend.platforms.headhunter import candidate_profile

    candidate_profile.save_profile(
        tmp_path, {"years": "6"}
    )  # раньше автозаполнялся общий стаж
    candidate_profile.autofill(
        tmp_path,
        {
            "title": "Python-разработчик",
            "total_experience": {"months": 66},
            "experience": [
                {
                    "position": "Python developer",
                    "start": "2024-12-01",
                    "end": "2026-10-01",
                }
            ],
        },
    )
    assert candidate_profile.load_profile(tmp_path)["years"] == "1 год 10 мес."
    candidate_profile.save_profile(
        tmp_path, {"years": "3"}
    )  # введено руками — не трогаем
    candidate_profile.autofill(
        tmp_path, {"total_experience": {"months": 66}, "experience": []}
    )
    assert candidate_profile.load_profile(tmp_path)["years"] == "3"


def test_hh_experience_queue_follows_profession():
    junior_middle = {"levels": ["junior", "middle"]}
    assert F.hh_experience_queue(junior_middle, 22) == [
        "between1And3",
        "between3And6",
        "noExperience",
    ]
    assert F.hh_experience_queue(junior_middle, None) == [
        "noExperience",
        "between1And3",
        "between3And6",
    ]
    assert (
        F.hh_experience_queue({}, 22) == []
    )  # уровни не выбраны — все вакансии
    p = _with_general({"general": hh_general(junior_middle, 22)})
    assert p["experiences"][0] == "between1And3"


def test_profession_by_ai_follows_searched_positions(tmp_path, monkeypatch):
    from backend.platforms.headhunter import candidate_profile

    resume = {
        "title": "Python-разработчик",
        "total_experience": {"months": 66},
        "experience": [
            {
                "position": "Backend-разработчик (Python)",
                "start": "2024-12-01",
                "end": "2026-10-01",
            },
            {
                "position": "2-й помощник капитана",
                "start": "2022-06-01",
                "end": "2023-05-01",
            },
        ],
    }
    calls = []

    def fake_ask(_dir, _system, user):
        calls.append(user)
        return (
            '{"relevant": [1]}' if "Капитан" in user else '{"relevant": [0]}'
        )

    monkeypatch.setattr(candidate_profile, "ask", fake_ask)
    assert (
        candidate_profile.profession(tmp_path, resume, ["Python Developer"])
        == 22
    )
    assert (
        candidate_profile.profession(tmp_path, resume, ["Python Developer"])
        == 22
    )
    assert len(calls) == 1  # кэш до смены должностей
    assert candidate_profile.load_profile(tmp_path)["years"] == "1 год 10 мес."
    assert candidate_profile.profession(tmp_path, resume, ["Капитан"]) == 11
    assert (
        candidate_profile.load_profile(tmp_path)["years"] == "11 мес."
    )  # автозначение следует
    candidate_profile.save_profile(
        tmp_path, {"years": "5 лет"}
    )  # руками — не трогаем
    candidate_profile.profession(tmp_path, resume, ["Python Developer"])
    assert candidate_profile.load_profile(tmp_path)["years"] == "5 лет"


def test_title_that_names_another_level_or_format_is_dropped():
    want = {"levels": ["junior", "middle"], "remote": True}
    for title in (
        "Senior Python Developer",
        "Sr Python Engineer",
        "DevOps Team Lead",
        "Ведущий разработчик",
        "Python Developer (HYBRID @PORTO)",
    ):
        assert F.title_breaks_filters(title, want), title
    for title in (
        "Python Developer",
        "Middle/Senior Python Developer",
        "Python-разработчик (Middle+)",
    ):
        assert not F.title_breaks_filters(title, want), title
    assert not F.title_breaks_filters("Senior Python (hybrid)", {})


def test_vacancy_without_the_wanted_technology_is_dropped():
    assert F.misses_technology("Java Developer Spring", "Python Developer")
    assert F.misses_technology("JavaScript", "Java-разработчик")
    assert not F.misses_technology("Бэкенд Django Python", "Python Developer")
    assert not F.misses_technology("Golang", "Go developer")
    # в должности технологии нет — сравнивать не с чем
    assert not F.misses_technology("Java", "Backend разработчик")


def test_habr_skips_cards_of_another_technology(tmp_path):
    from backend.platforms.habr_career.source import HabrCareerSource

    card = (
        '<div class="vacancy-card"><a class="vacancy-card__backdrop-link" '
        'href="/vacancies/{0}"></a><div class="vacancy-card__title">{1}</div>'
        '<div class="vacancy-card__skills">{2}</div></div>'
    )
    client = MagicMock()
    client.search_html.return_value = card.format(
        1, "Java Developer", "Java, Spring"
    ) + card.format(2, "Backend разработчик", "Python, Django")
    client.get_vacancy_html.return_value = "<html></html>"

    HabrCareerSource(client).search(
        {
            "outputFileDirectory": tmp_path,
            "habr_career": {"positions": ["Python Developer"]},
        }
    )

    client.get_vacancy_html.assert_called_once_with("2")


def test_geekjob_drops_office_and_wrong_level_before_opening(tmp_path):
    from backend.platforms.geekjob.source import GeekjobSource

    def item(i, title, remote):
        return {"id": i, "title": title, "formats": {"remote": remote}}

    client = MagicMock()
    client.search_vacancies.side_effect = [
        [
            item("a", "Data Engineer", False),
            item("b", "Senior Python Developer", True),
            item("c", "Python Developer", True),
        ],
        [],
    ]
    client.get_vacancy_html.return_value = "<html></html>"

    GeekjobSource(client).search(
        {
            "outputFileDirectory": tmp_path,
            "remote": True,
            "levels": ["junior", "middle"],
            "geekjob": {"positions": ["Python Developer"]},
        }
    )

    client.get_vacancy_html.assert_called_once_with("c")


def test_geekjob_searches_each_tag_without_text(tmp_path):
    """Рядом с текстом сайт теги не смотрит, два тега ищет как «оба»."""
    from backend.platforms.geekjob.source import GeekjobSource

    client = MagicMock()
    client.search_vacancies.return_value = []
    GeekjobSource(client).search(
        {
            "outputFileDirectory": tmp_path,
            "positions": ["Python Developer"],
            "remote": True,
            "geekjob": {"search_tags": "5,13"},
        }
    )
    calls = client.search_vacancies.call_args_list
    assert [(c.args[0], c.kwargs["filters"]) for c in calls] == [
        ("", {"rm": "1", "t": "5"}),
        ("", {"rm": "1", "t": "13"}),
    ]


@pytest.mark.parametrize(
    "own, item, dropped",
    [
        ({"exclude_agencies": True}, {"company_type": "2"}, True),
        ({"exclude_agencies": True}, {"company_type": "1"}, False),
        ({"relocate": True}, {"formats": {"relocate": False}}, True),
        ({"min_salary": 200000}, {"salary": ""}, True),
        ({"min_salary": 200000}, {"salary": "85K — 168K ₽"}, True),
        ({"min_salary": 200000}, {"salary": "150K — 264K ₽"}, False),
        ({"min_salary": 200000}, {"salary": "от 150K ₽"}, False),
        ({"min_salary": 200000}, {"salary": "3.2K — 4K $"}, False),
        ({"min_salary": 200000}, {}, False),
        ({}, {"salary": "", "company_type": "2"}, False),
    ],
)
def test_geekjob_checks_what_the_site_lets_through(own, item, dropped):
    from backend.platforms.geekjob.source import _breaks_site_filters

    filters = F.geekjob_search_params({"geekjob": own})
    assert _breaks_site_filters(item, filters) is dropped


def test_avito_ip_page_is_a_block_not_an_empty_search():
    from backend.platforms.common.block_detection import (
        PlatformBlockedError,
        raise_if_blocked,
    )

    with pytest.raises(PlatformBlockedError):
        raise_if_blocked("Страница не загрузилась из-за проблем с IP")


def test_two_levels_reach_every_platform_in_its_own_way():
    """Правка одной площадки не должна менять другие: у каждой свой перевод."""
    both = {"levels": ["junior", "middle"]}
    hh = ["noExperience", "between1And3", "between3And6"]
    assert F.hh_experience_queue(both) == hh  # hh ищет по ним по очереди
    assert F.linkedin_search_params(both)["f_E"] == "2,3,4"
    assert F.getmatch_seniority(both) == ["junior", "middle"]
    assert F.habr_qualifications(both) == ["junior", "middle"]
    assert F.avito_experience(both) == ""  # сайт принимает только один
    # свой выбор на вкладке Avito остаётся только у Avito
    own = {**both, "avito": {"qualification": "over_1_year"}}
    assert F.avito_experience(own) == "over_1_year"
    assert F.hh_experience_queue(own) == hh
    assert F.linkedin_search_params(own) == F.linkedin_search_params(both)


@pytest.mark.parametrize(
    "text, why",
    [
        ("This role requires an in-office presence 2-3 days a week", "офис"),
        ("Location: Stamford, CT (4 Days Onsite)", "офис"),
        ("collaborate in a hybrid work environment", "офис"),
        ("This is not a remote role. Work onsite in Dallas", "офис"),
        ("6-9 years of software engineering experience", "от 6 лет"),
        ("5+ years of professional development experience", "от 5 лет"),
        ("Remote or hybrid work, you choose", ""),
        ("Fully remote. Optional hybrid schedule in Berlin", ""),
        ("Building RAG solutions (hybrid search, reranking, chunking)", ""),
        ("Python Developer | Princeton, NJ (Hybrid) We are", "офис"),
        ("Location: Dallas,TX(Onsite) Experience: Python", "офис"),
        ("Experience with hybrid cloud and hybrid workloads", ""),
        ("2–8 years of professional experience in backend", ""),
        ("Over the last 20+ years, our company grew. Experience Python", ""),
        ("Our team has 15 years of combined experience", ""),
        ("Preferred: 3+ years of Python experience", ""),
    ],
)
def test_plain_text_says_office_or_too_many_years(text, why):
    found = F.text_breaks_filters(text, {"remote": True}, 22)
    assert (why in found) if why else found == ""


def test_years_limit_follows_the_resume():
    text = "6+ years of professional experience"
    assert "около 2" in F.text_breaks_filters(text, {}, 22)
    assert not F.text_breaks_filters(text, {}, 48)  # четыре года — решит ИИ
    assert not F.text_breaks_filters(text, {}, None)  # стаж неизвестен


def test_office_is_fine_when_it_is_chosen():
    text = "collaborate in a hybrid work environment"
    assert not F.text_breaks_filters(text, {"remote": True, "hybrid": True})
