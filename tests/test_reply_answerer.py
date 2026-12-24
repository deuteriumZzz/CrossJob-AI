from backend.outreach.reply_answerer import build_preferences_summary


def test_build_preferences_summary_includes_configured_fields():
    summary = build_preferences_summary(
        {
            "salary_expectations": "200000-250000 RUR",
            "remote": True,
            "hybrid": False,
            "onsite": False,
            "locations": ["Москва", "Санкт-Петербург"],
        }
    )
    assert "200000-250000 RUR" in summary
    assert "удалённо" in summary
    assert "Москва" in summary


def test_build_preferences_summary_handles_empty_parameters():
    assert build_preferences_summary({}) == "Не указаны."
