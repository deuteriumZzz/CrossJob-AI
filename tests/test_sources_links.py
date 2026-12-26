"""Добор контактов по ссылке из поста (пост без контакта, но со ссылкой)."""

from backend.contacts.contact_book import ContactBook
from backend.outreach.source_registry import SourceRegistry
from backend.platforms.telegram.watch_posts import (
    get_watch_post,
    save_watch_post,
)
from backend.sources import links


def test_enrich_watch_posts_finds_email_and_ats_and_adds_to_base(
    monkeypatch, tmp_path
):
    out = tmp_path / "out"
    out.mkdir()
    post_id = save_watch_post(
        out,
        {
            "channel": "job_python",
            "link": "https://t.me/job_python/1",
            "title": "Python-разработчик",
            "text": "Python-разработчик. Подробнее: https://acme.io/jobs/1",
            "contacts": [],
            "links": ["https://acme.io/jobs/1"],
        },
    )
    asked = []

    def fake_fetch(url):
        asked.append(url)
        return (
            "https://acme.io/jobs/1",
            "<p>Пишите: hr@acme.io</p>"
            '<a href="mailto:jobs@acme.io">mail</a>'
            '<script src="https://boards.greenhouse.io/embed/job_board'
            '?for=acme"></script>',
        )

    monkeypatch.setattr(links, "fetch_page", fake_fetch)
    params = {"outputFileDirectory": out, "telegram_web": {}}
    stats = links.enrich_watch_posts(params)
    assert stats == {
        "skipped": False,
        "checked": 1,
        "emails_found": 1,
        "ats_found": 1,
        "errors": 0,
    }
    assert asked == ["https://acme.io/jobs/1"]
    post = get_watch_post(out, post_id)
    assert post["contacts"] == [
        {"kind": "email", "value": "hr@acme.io", "source": "link"}
    ]
    assert post["recipient_options"] == [
        {"kind": "email", "value": "hr@acme.io", "source": "link"}
    ]
    assert post["link_checked_at"]
    cards = ContactBook(out).all().values()
    assert [c["value"] for card in cards for c in card["contacts"]] == [
        "hr@acme.io"
    ]
    registry = SourceRegistry(out)
    assert registry.find_company(ats="greenhouse", slug="acme") is not None

    # второй раз ту же ссылку не проверяем
    assert links.enrich_watch_posts(params)["checked"] == 0
    assert asked == ["https://acme.io/jobs/1"]


def test_enrich_watch_posts_marks_link_checked_without_email(
    monkeypatch, tmp_path
):
    out = tmp_path / "out"
    out.mkdir()
    post_id = save_watch_post(
        out,
        {
            "channel": "job_python",
            "link": "https://t.me/job_python/2",
            "text": "Python-разработчик: https://acme.io/jobs/2",
            "contacts": [],
            "links": ["https://acme.io/jobs/2"],
        },
    )
    monkeypatch.setattr(
        links,
        "fetch_page",
        lambda url: ("https://acme.io/jobs/2", "<p>Просто текст</p>"),
    )
    stats = links.enrich_watch_posts(
        {"outputFileDirectory": out, "telegram_web": {}}
    )
    assert stats["checked"] == 1 and stats["emails_found"] == 0
    post = get_watch_post(out, post_id)
    assert post["contacts"] == [] and post["link_checked_at"]
    assert ContactBook(out).all() == {}

    # посты с уже найденным контактом не трогаем
    other_id = save_watch_post(
        out,
        {
            "channel": "job_python",
            "link": "https://t.me/job_python/3",
            "text": "Python: @anna_hr https://acme.io/jobs/3",
            "contacts": [{"kind": "telegram", "value": "anna_hr"}],
            "links": ["https://acme.io/jobs/3"],
        },
    )
    asked = []
    monkeypatch.setattr(
        links,
        "fetch_page",
        lambda url: asked.append(url) or ("https://acme.io/jobs/3", ""),
    )
    assert (
        links.enrich_watch_posts(
            {"outputFileDirectory": out, "telegram_web": {}}
        )["checked"]
        == 0
    )
    assert asked == []
    assert get_watch_post(out, other_id).get("link_checked_at") is None
