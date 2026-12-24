import pytest

from backend.platforms.linkedin.http_apply import apply_http


def test_linkedin_http_submission_does_not_claim_success():
    with pytest.raises(RuntimeError, match="LinkedIn"):
        apply_http("https://www.linkedin.com/jobs/view/123/", dry_run=False)


def test_linkedin_http_dry_run_does_not_claim_form_verified():
    with pytest.raises(RuntimeError, match="LinkedIn"):
        apply_http("https://www.linkedin.com/jobs/view/123/", dry_run=True)
