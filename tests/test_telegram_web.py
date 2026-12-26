import json

from backend.contacts.contact_book import ContactBook
from backend.platforms.telegram import web
from backend.platforms.telegram.watch_posts import (
    list_watch_posts,
    save_watch_post,
)

PAGE = """
<div class="tgme_widget_message" data-post="back_rabota/101">
  <div class="tgme_widget_message_text js-message_text" dir="auto">Python Backend Developer<br/>Пишите: hr@acme.ru</div>
  <a class="tgme_widget_message_date"><time datetime="2026-12-23T10:50:00+00:00">10:50</time></a>
</div>
<div class="tgme_widget_message" data-post="back_rabota/102">
  <div class="tgme_widget_message_text js-message_text">Java разработчик, jobs@other.ru</div>
  <time datetime="2026-12-23T11:00:00+00:00"></time>
</div>
<div class="tgme_widget_message" data-post="back_rabota/103"><div class="photo"></div><time datetime="2026-12-23T12:00:00+00:00"></time></div>
"""


def test_parse_channel_page_reads_id_date_and_text():
    posts = web.parse_channel_page(PAGE)
    assert [(p["id"], bool(p["text"])) for p in posts] == [
        (101, True),
        (102, True),
        (103, False),
    ]  # пост-картинка без текста
    assert posts[0]["text"] == "Python Backend Developer\nПишите: hr@acme.ru"
    assert posts[0]["date"].startswith("2026-12-23T10:50")
    assert (
        web.channel_name("https://t.me/s/back_rabota/")
        == web.channel_name("@back_rabota")
        == "back_rabota"
    )


def test_scan_puts_only_verified_emails_into_base_once(monkeypatch, tmp_path):
    asked = []
    monkeypatch.setattr(
        web, "fetch_channel", lambda client, ch: web.parse_channel_page(PAGE)
    )
    monkeypatch.setattr(web, "PAUSE_SECONDS", 0)
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda text, key, emails, *a: asked.append(emails)
        or (True, True, True, emails[0]),
    )
    monkeypatch.setattr(
        web,
        "datetime",
        type(
            "D",
            (),
            {
                "now": staticmethod(
                    lambda tz=None: __import__("datetime").datetime(
                        2026, 12, 24, tzinfo=tz
                    )
                ),
                "fromisoformat": staticmethod(
                    __import__("datetime").datetime.fromisoformat
                ),
            },
        ),
    )
    params = {
        "outputFileDirectory": tmp_path,
        "telegram": {
            "watch_keywords": ["python"],
            "channels": ["back_rabota"],
            "watch_enabled": False,
        },
        "telegram_web": {
            "channels": ["@back_rabota", "https://t.me/back_rabota"]
        },
    }
    verdicts = {
        "hr@acme.ru": (True, True, True, "hr@acme.ru"),
        "jobs@other.ru": (True, False, True, "jobs@other.ru"),
    }
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda text, key, emails, *a: asked.append(emails)
        or verdicts[emails[0]],
    )
    assert web.scan_web_channels(params, "key") == 1
    assert asked == [["hr@acme.ru"]]
    # Java-пост не прошёл предфильтр по должности — до ИИ не дошёл
    [card] = ContactBook(tmp_path).all().values()
    assert [c["value"] for c in card["contacts"]] == ["hr@acme.ru"]
    assert json.loads((tmp_path / web.SEEN_FILE).read_text()) == {
        "back_rabota": 103
    }
    posts = list_watch_posts(tmp_path)
    assert len(posts) == 1
    post = next(iter(posts.values()))
    assert post["channel"] == "back_rabota"
    assert post["recipient_options"][0]["value"] == "hr@acme.ru"
    assert (
        web.scan_web_channels(params, "key") == 0 and len(asked) == 1
    )  # второй заход — посты уже видели
    params["telegram"][
        "watch_enabled"
    ] = True  # канал уже читает шлюз с подпиской — веб его не трогает
    (tmp_path / web.SEEN_FILE).unlink()
    assert web.scan_web_channels(params, "key") == 0 and len(asked) == 1


def test_scan_stops_at_the_ai_cap_and_resumes_next_pass(monkeypatch, tmp_path):
    asked = []
    monkeypatch.setattr(
        web, "fetch_channel", lambda client, ch: web.parse_channel_page(PAGE)
    )
    monkeypatch.setattr(web, "AI_CHECKS_PER_PASS", 1)
    monkeypatch.setattr(
        web,
        "datetime",
        type(
            "D",
            (),
            {
                "now": staticmethod(
                    lambda tz=None: __import__("datetime").datetime(
                        2026, 12, 24, tzinfo=tz
                    )
                ),
                "fromisoformat": staticmethod(
                    __import__("datetime").datetime.fromisoformat
                ),
            },
        ),
    )
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda text, key, emails, *a: asked.append(emails[0])
        or (False, False, False, ""),
    )
    params = {
        "outputFileDirectory": tmp_path,
        "telegram": {},
        "telegram_web": {"channels": ["back_rabota"]},
    }
    web.scan_web_channels(params, "key")
    assert asked == ["hr@acme.ru"] and json.loads(
        (tmp_path / web.SEEN_FILE).read_text()
    ) == {"back_rabota": 101}
    web.scan_web_channels(params, "key")
    assert asked == [
        "hr@acme.ru",
        "jobs@other.ru",
    ]  # следующий заход продолжил с места остановки


def test_silent_ai_leaves_the_post_for_the_next_pass(monkeypatch, tmp_path):
    asked, answers = [], [None, (False, False, False, "")]
    monkeypatch.setattr(
        web,
        "fetch_channel",
        lambda client, ch: [
            {"id": 7, "text": "Python: hr@acme.ru", "date": ""}
        ],
    )
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda text, *a: asked.append(text) or answers.pop(0),
    )
    params = {
        "outputFileDirectory": tmp_path,
        "telegram": {},
        "telegram_web": {"channels": ["back_rabota"]},
    }
    for _ in range(3):
        web.scan_web_channels(params, "key")
    assert len(asked) == 2  # молчание, потом ответ; третий заход — уже видели


def test_scan_saves_nickname_post_to_watch_posts_without_email_base(
    monkeypatch, tmp_path
):
    asked = []
    monkeypatch.setattr(
        web,
        "fetch_channel",
        lambda client, ch: [
            {
                "id": 11,
                "text": "Ищем Python-разработчика, пишите @anna_hr",
                "date": "",
            }
        ],
    )
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda text, key, emails, *a: asked.append(emails)
        or (True, True, True, ""),
    )
    params = {
        "outputFileDirectory": tmp_path,
        "telegram": {"watch_keywords": ["python"]},
        "telegram_web": {"channels": ["back_rabota"]},
    }
    assert web.scan_web_channels(params, "key") == 1
    assert asked == [[]]
    [post] = list_watch_posts(tmp_path).values()
    assert post["channel"] == "back_rabota"
    assert post["link"] == "https://t.me/back_rabota/11"
    assert post["contacts"] == [{"kind": "telegram", "value": "anna_hr"}]
    assert post["recipient_options"] == [
        {"kind": "telegram", "value": "anna_hr", "source": "explicit"}
    ]
    assert ContactBook(tmp_path).all() == {}


def test_scan_keeps_link_only_post_and_skips_post_without_any_action(
    monkeypatch, tmp_path
):
    posts = [
        {
            "id": 21,
            "text": "Ищем Python-разработчика, отклик: "
            "https://boards.greenhouse.io/acme/jobs/1",
            "date": "",
        },
        {"id": 22, "text": "Ищем Python-разработчика", "date": ""},
    ]
    monkeypatch.setattr(web, "fetch_channel", lambda client, ch: posts)
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda text, key, emails, *a: (True, True, True, ""),
    )
    params = {
        "outputFileDirectory": tmp_path,
        "telegram": {"watch_keywords": ["python"]},
        "telegram_web": {"channels": ["back_rabota"]},
    }
    assert web.scan_web_channels(params, "key") == 1
    [post] = list_watch_posts(tmp_path).values()
    assert post["contacts"] == []
    assert post["links"] == ["https://boards.greenhouse.io/acme/jobs/1"]
    assert ContactBook(tmp_path).all() == {}
    assert json.loads((tmp_path / web.SEEN_FILE).read_text()) == {
        "back_rabota": 22
    }


def test_scan_skips_same_post_already_saved_by_watcher(monkeypatch, tmp_path):
    text = "Ищем Python-разработчика, пишите @anna_hr"
    save_watch_post(
        tmp_path,
        {
            "channel": "geekjobs",
            "link": "https://t.me/geekjobs/5",
            "text": text,
            "contacts": [{"kind": "telegram", "value": "anna_hr"}],
        },
    )
    asked = []
    monkeypatch.setattr(
        web,
        "fetch_channel",
        lambda client, ch: [{"id": 7, "text": text, "date": ""}],
    )
    monkeypatch.setattr(
        web,
        "check_post_with_llm",
        lambda *a: asked.append(a) or (True, True, True, ""),
    )
    params = {
        "outputFileDirectory": tmp_path,
        "telegram": {"watch_keywords": ["python"]},
        "telegram_web": {"channels": ["back_rabota"]},
    }
    assert web.scan_web_channels(params, "key") == 0
    assert asked == []
    assert len(list_watch_posts(tmp_path)) == 1
