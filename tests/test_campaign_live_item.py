from pathlib import Path

from backend.outreach import campaign_sender
from backend.outreach.campaign import CampaignStore


def test_live_item_is_gone_after_campaign_or_address_removed(tmp_path: Path):
    store = CampaignStore(tmp_path)
    campaign_id = store.create(
        "t",
        [
            {"key": "a", "email": "hr@a.com", "company": "A"},
            {"key": "b", "email": "hr@b.com", "company": "B"},
        ],
    )
    assert campaign_sender._live_campaign_item(store, campaign_id, "hr@a.com")

    store.delete(campaign_id)

    assert (
        campaign_sender._live_campaign_item(store, campaign_id, "hr@a.com")
        is None
    )
