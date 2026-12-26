"""Email в Вестнике: статус из Базы/рассылки и защита от второго письма."""

import pytest

from backend.api import context
from backend.api.routers import telegram_posts as telegram_posts_routes
from backend.api.services.telegram_posts import assert_email_draft_sendable
from backend.contacts.contact_book import ContactBook
from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.outreach.campaign import CampaignStore
from backend.platforms.telegram.watch_posts import (
    remember_telegram_post_contact,
    save_watch_post,
)

POST = {
    "channel": "job_python",
    "link": "https://t.me/job_python/1",
    "title": "Python-разработчик",
    "text": "Ищем Python-разработчика. Пишите: hr@acme.io",
    "contacts": [{"kind": "email", "value": "hr@acme.io"}],
}


def _post(ctx) -> str:
    return save_watch_post(ctx.output_folder, POST)


def _add_base(ctx, **fields) -> None:
    remember_telegram_post_contact(
        ctx.output_folder,
        [{"kind": "email", "value": "hr@acme.io"}],
        POST,
        sent=False,
    )
    if fields:
        ContactBook(ctx.output_folder).update_contact("hr@acme.io", **fields)


def _email_post(client, post_id):
    body = client.get("/api/telegram/posts?scope=all").json()
    post = next(p for p in body["posts"] if p["id"] == post_id)
    option = next(o for o in post["recipient_options"] if o["kind"] == "email")
    return post, option


def test_email_post_shows_state_from_contact_book(client):
    ctx = context.get_ctx()
    post_id = _post(ctx)
    _add_base(ctx)

    post, option = _email_post(client, post_id)

    assert option["state"] == "in_base"
    assert option["state_label"] == "в базе"
    assert option["can_send"] is True
    assert post["done"] is False


def test_email_in_campaign_is_queued_and_manual_draft_is_blocked(client):
    ctx = context.get_ctx()
    post_id = _post(ctx)
    _add_base(ctx)
    CampaignStore(ctx.output_folder).create(
        "Все источники",
        [{"key": "acme", "email": "hr@acme.io", "company": "Acme"}],
    )

    post, option = _email_post(client, post_id)
    assert option["state"] == "queued"
    assert option["state_label"] == "в рассылке"
    assert option["can_send"] is False
    assert post["done"] is True

    response = client.post(
        f"/api/telegram/posts/{post_id}/draft",
        json={"contact": "hr@acme.io"},
    )
    assert response.status_code == 409
    assert "рассылке" in response.json()["detail"]


@pytest.mark.parametrize(
    "fields,state,label",
    [
        (
            {"sent_at": "2026-12-25T10:00:00+00:00"},
            "sent",
            "отправлено",
        ),
        (
            {"replied_at": "2026-12-25T11:00:00+00:00"},
            "replied",
            "ответили",
        ),
        (
            {"bounced_at": "2026-12-25T11:00:00+00:00"},
            "bounced",
            "возврат",
        ),
    ],
)
def test_terminal_email_states_are_shown_and_block_manual_send(
    client, fields, state, label
):
    ctx = context.get_ctx()
    post_id = _post(ctx)
    _add_base(ctx, **fields)

    post, option = _email_post(client, post_id)
    assert (option["state"], option["state_label"]) == (state, label)
    assert option["can_send"] is False
    assert post["done"] is True

    response = client.post(
        f"/api/telegram/posts/{post_id}/draft",
        json={"contact": "hr@acme.io"},
    )
    assert response.status_code == 409


def test_own_email_draft_is_allowed_and_replaced(client, monkeypatch):
    ctx = context.get_ctx()
    post_id = _post(ctx)
    _add_base(ctx)
    monkeypatch.setattr(
        telegram_posts_routes,
        "generate_first_message",
        lambda *a, **k: {"subject": "Отклик", "text": "Здравствуйте!"},
    )

    first = client.post(
        f"/api/telegram/posts/{post_id}/draft",
        json={"contact": "hr@acme.io"},
    )
    assert first.status_code == 200, first.text
    post, option = _email_post(client, post_id)
    assert (option["state"], option["state_label"]) == (
        "draft",
        "готов к отправке",
    )
    assert option["can_send"] is True
    assert post["done"] is False

    second = client.post(
        f"/api/telegram/posts/{post_id}/draft",
        json={"contact": "hr@acme.io"},
    )
    assert second.status_code == 200, second.text


def test_campaign_draft_is_shown_as_ready_but_blocks_manual_draft(
    client,
):
    ctx = context.get_ctx()
    post_id = _post(ctx)
    _add_base(ctx)
    store = CampaignStore(ctx.output_folder)
    cid = store.create(
        "Все источники",
        [{"key": "acme", "email": "hr@acme.io", "company": "Acme"}],
    )
    code = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        "hr@acme.io",
        "Текст письма",
        "email",
        POST["link"],
        channel="email",
        subject="Тема",
        campaign=cid,
    )
    store.update_item(cid, "hr@acme.io", status="draft", code=code)

    post, option = _email_post(client, post_id)
    assert (option["state"], option["state_label"]) == (
        "draft",
        "готов к отправке",
    )
    assert option["can_send"] is False
    assert post["done"] is True

    response = client.post(
        f"/api/telegram/posts/{post_id}/draft",
        json={"contact": "hr@acme.io"},
    )
    assert response.status_code == 409
    assert "черновик" in response.json()["detail"].lower()


def test_hr_draft_send_blocked_when_email_already_sent(client):
    ctx = context.get_ctx()
    post_id = _post(ctx)
    _add_base(ctx, sent_at="2026-12-25T10:00:00+00:00")
    code = DraftStore(ctx.output_folder / HR_DRAFTS_FILE).add(
        "hr@acme.io",
        "Текст",
        "first",
        POST["link"],
        channel="email",
        subject="Тема",
        post_id=post_id,
    )

    response = client.post(f"/api/hr-drafts/{code}/send", json={})

    assert response.status_code == 409
    assert "отправлено" in response.json()["detail"]


def test_campaign_and_followup_drafts_are_not_blocked_as_duplicates(
    client,
):
    ctx = context.get_ctx()
    store = CampaignStore(ctx.output_folder)
    cid = store.create(
        "Все источники",
        [{"key": "acme", "email": "hr@acme.io", "company": "Acme"}],
    )
    # Свой черновик рассылки (статус draft) — не дубль, отправлять можно.
    store.update_item(cid, "hr@acme.io", status="draft", code="camp")
    assert_email_draft_sendable(
        ctx,
        {
            "contact": "hr@acme.io",
            "channel": "email",
            "kind": "email",
            "campaign": cid,
        },
        "camp",
    )

    # Напоминание к уже отправленному письму — тоже не дубль.
    _add_base(ctx, sent_at="2026-12-25T10:00:00+00:00")
    assert_email_draft_sendable(
        ctx,
        {
            "contact": "hr@acme.io",
            "channel": "email",
            "kind": "follow_up",
        },
        "fup",
    )
