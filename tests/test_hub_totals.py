from datetime import date, timedelta

from backend.api.services.applications import hub_totals as _hub_totals


def test_hub_totals_one_time_scale():
    """H5: сводка, чипы и площадки за выбранный период — одно и то же число."""
    today = date(2026, 12, 23)
    at = (
        lambda d: (today - timedelta(days=d)).isoformat() + "T10:00:00"
    )  # noqa: E731
    entries = [
        {"source": "headhunter", "status": "applied", "applied_at": at(0)},
        {
            "source": "headhunter",
            "status": "applied",
            "applied_at": at(10),
            "stage": "interview",
        },
        {
            "source": "linkedin",
            "status": "applied",
            "applied_at": at(100),
            "stage": "rejected",
        },
        {
            "source": "linkedin",
            "status": "skipped_low_fit",
            "applied_at": at(2),
        },
        {
            "source": "linkedin",
            "status": "failed",
            "applied_at": at(1),
        },  # не отклик и не отсев
    ]
    t = _hub_totals(entries, today)
    assert t["week"]["all"] == {
        "sent": 1,
        "waiting": 1,
        "replied": 0,
        "invited": 0,
        "rejected": 0,
        "skipped": 1,
    }
    assert t["month"]["all"]["sent"] == 2 and t["month"]["all"]["invited"] == 1
    assert (
        t["all"]["all"]["sent"] == 3 and t["all"]["linkedin"]["rejected"] == 1
    )
    assert t["all"]["headhunter"]["sent"] == 2
