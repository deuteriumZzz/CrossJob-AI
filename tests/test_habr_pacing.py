from unittest.mock import Mock, patch

from backend.platforms.habr_career.client import HabrCareerClient


def test_habr_search_and_detail_wait_before_requests():
    response = Mock(status_code=200, text="ok")
    with patch(
        "backend.platforms.common.request_pacing.wait_before_request"
    ) as wait:
        client = HabrCareerClient()
        client._client = Mock()
        client._client.get.return_value = response
        assert client.search_html("Python") == "ok"
        assert client.get_vacancy_html("123") == "ok"
        assert wait.call_count == 2
        wait.assert_called_with("habr_career")
