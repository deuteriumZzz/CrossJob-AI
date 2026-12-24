from backend.outreach.campaign import CampaignStore


class _Ctx:
    def __init__(self, folder):
        self.output_folder = folder


def test_mark_written_manual_roundtrip(tmp_path):
    from backend.api.routers.companies import ContactsBulk, post_contacts_bulk
    from backend.contacts.contact_book import ContactBook

    book = ContactBook(tmp_path)
    key = book.add("Acme", [{"kind": "email", "value": "hr@acme.io"}])
    ctx = _Ctx(tmp_path)
    post_contacts_bulk(ContactsBulk(keys=[key], action="mark_written"), ctx)
    assert book.all()[key]["contacts"][0]["sent_at"]
    post_contacts_bulk(ContactsBulk(keys=[key], action="unmark_written"), ctx)
    assert not book.all()[key]["contacts"][0]["sent_at"]


def test_deleting_companies_closes_their_pending_letters(tmp_path):
    from backend.api.routers.companies import ContactsBulk, post_contacts_bulk
    from backend.contacts.contact_book import ContactBook

    book = ContactBook(tmp_path)
    keep = book.add("Keep", [{"kind": "email", "value": "a@keep.io"}])
    drop = book.add("Drop", [{"kind": "email", "value": "b@drop.io"}])
    store = CampaignStore(tmp_path)
    cid = store.create(
        "t",
        [
            {"key": keep, "email": "a@keep.io", "company": "Keep"},
            {"key": drop, "email": "b@drop.io", "company": "Drop"},
        ],
    )
    post_contacts_bulk(
        ContactsBulk(keys=[drop], action="delete"), _Ctx(tmp_path)
    )
    items = store.get(cid)["items"]
    assert items["a@keep.io"]["status"] == "pending"
    assert items["b@drop.io"]["status"] == "skipped"
    assert "Базе" in items["b@drop.io"]["reason"]


def test_orphan_check_keeps_letters_whose_email_is_still_in_the_base(tmp_path):

    store = CampaignStore(tmp_path)
    cid = store.create(
        "t",
        [
            {"key": "old-key", "email": "a@x.io", "company": "A"},
            {"key": "gone", "email": "b@y.io", "company": "B"},
        ],
    )
    count, _ = store.skip_orphans({"new-key"}, {"a@x.io"})
    items = store.get(cid)["items"]
    assert count == 1
    assert items["a@x.io"]["status"] == "pending"
    assert items["b@y.io"]["status"] == "skipped"


def test_company_already_written_blocks_other_addresses(tmp_path):
    from backend.contacts.contact_book import ContactBook
    from backend.outreach import campaign_sender

    book = ContactBook(tmp_path)
    book.add(
        "Alfa",
        [
            {"kind": "email", "value": "a@alfa.ru"},
            {"kind": "email", "value": "b@alfa.ru"},
        ],
    )
    book.add("Solo", [{"kind": "email", "value": "c@solo.io"}])
    store = CampaignStore(tmp_path)
    cid = store.create(
        "t",
        [
            {"key": "k1", "email": "a@alfa.ru", "company": "Alfa"},
            {"key": "k2", "email": "b@alfa.ru", "company": "Alfa"},
            {"key": "k3", "email": "c@solo.io", "company": "Solo"},
        ],
    )
    assert not campaign_sender._company_already_written(
        book, store, "b@alfa.ru"
    )
    store.update_item(cid, "a@alfa.ru", status="sent", sent_at="2026-10-01")
    assert campaign_sender._company_already_written(book, store, "b@alfa.ru")
    assert not campaign_sender._company_already_written(
        book, store, "c@solo.io"
    )
    assert not campaign_sender._company_already_written(
        book, store, "a@alfa.ru"
    )
