from unittest.mock import Mock, patch

from backend.platforms.habr_career.client import HabrCareerClient
from backend.platforms.habr_career.source import HabrCareerSource


def test_habr_context_does_not_start_browser_for_search(tmp_path):
    with patch("backend.platforms.habr_career.client.init_browser") as browser:
        with HabrCareerClient(tmp_path):
            browser.assert_not_called()


def test_habr_sends_verified_filters():
    client = HabrCareerClient()
    client._client = Mock()
    client._client.get.return_value = Mock(status_code=200, text="ok")
    with patch("backend.platforms.common.request_pacing.wait_before_request"):
        assert (
            client.search_html(
                "Python",
                specialization_ids=["2", "3", "bad"],
                skill_ids=["1"],
                company_ids=["1000095773"],
                city_id="678",
                salary_min=100000,
                salary_currency="USD",
            )
            == "ok"
        )
    assert client._client.get.call_args.kwargs["params"] == {
        "q": "Python",
        "s[]": ["2", "3"],
        "skills[]": ["1"],
        "company_ids[]": ["1000095773"],
        "city_id": "678",
        "salary": "100000",
        "currency": "USD",
    }


def test_habr_budget_and_cleared_site_filters():
    client = Mock()
    client.search_html.return_value = ""
    preferences = {
        "positions": ["Python", "Go", "Java"],
        "habr_career": {
            "max_new_per_run": 2,
            "qualification": "senior",
            "employment_type": "full_time",
        },
    }
    with patch(
        "backend.platforms.habr_career.source.parse_search_results",
        return_value=[],
    ), patch(
        "backend.platforms.habr_career.source.parse_search_dates",
        return_value={},
    ), patch(
        "backend.platforms.habr_career.source.effective_list",
        return_value=["Python", "Go", "Java"],
    ):
        HabrCareerSource(client).search(preferences)
    assert client.search_html.call_count == 2
    for call in client.search_html.call_args_list:
        assert call.kwargs["qualification"] is None
        assert call.kwargs["employment_type"] is None
