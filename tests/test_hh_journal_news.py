from backend.platforms.headhunter import journal


def test_skipped_is_deduplicated_and_suspicious_is_marked(tmp_path):
    card = {"t": "Dev", "c": "Acme", "reason": "ИИ-фильтр"}
    journal.add_skipped(tmp_path, card)
    journal.add_skipped(tmp_path, card)
    assert len(journal.skipped(tmp_path, 1)) == 1
    assert journal.suspicious("нужен вступительный взнос")
    assert not journal.suspicious("Python, FastAPI, обучение за счёт компании")


def test_news_is_silent_first_time_then_reports_only_new():
    item = {
        "company": "Acme",
        "title": "Dev",
        "last": "Приглашаем",
        "mine": False,
        "state": "INVITATION",
        "time": "2026-01-02",
    }
    texts, seen = journal.news([item], "")
    assert texts == [] and seen == "2026-01-02"
    assert journal.news([item], seen)[0] == []
    newer = {**item, "time": "2026-01-03"}
    assert journal.news([newer, item], seen)[0] == ["Acme · Dev\nПриглашаем"]
