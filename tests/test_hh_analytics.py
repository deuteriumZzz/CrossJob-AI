from backend.platforms.headhunter import analytics


def _item(state, company="Acme", pay=None, viewed=False):
    salary = pay and {"from": pay, "currency": "RUR"}
    return {
        "state": {"id": state},
        "viewed_by_opponent": viewed,
        "resume": {"title": "Python"},
        "vacancy": {
            "name": "Python developer",
            "salary": salary,
            "employer": {"name": company},
        },
    }


def test_report_counts_funnel_salary_and_refusers():
    items = [
        _item("invitation", "Good", 300000),
        _item("discard", "Bad", 100000, viewed=True),
        _item("discard", "Bad"),
        _item("response"),
    ]
    got = analytics.report(items)
    assert got["funnel"] == {
        "sent": 4,
        "viewed": 2,
        "invited": 1,
        "refused": 2,
    }
    assert (got["salary"], got["salary_invited"]) == (200000, 300000)
    assert got["refusers"] == [{"name": "Bad", "count": 2}]
    assert got["resumes"] == [{"name": "Python", "sent": 4, "invited": 1}]


def test_report_of_nothing_is_empty():
    assert analytics.report([])["funnel"]["sent"] == 0
