from unittest.mock import Mock

import pytest

from scripts import browser_login


@pytest.mark.parametrize(
    ("platform", "profile"),
    [("linkedin", ".linkedin_profile"), ("avito", ".chrome_profile_avito")],
)
def test_manual_login_opens_requested_profile_and_closes(
    monkeypatch, tmp_path, platform, profile
):
    driver = Mock()
    launch = Mock(return_value=driver)
    monkeypatch.setattr(browser_login, f"init_{platform}_browser", launch)
    monkeypatch.setattr(
        "sys.argv", ["browser_login", platform, "--output-dir", str(tmp_path)]
    )
    monkeypatch.setattr("builtins.input", lambda prompt: "")
    browser_login.main()
    launch.assert_called_once_with(tmp_path / profile, headless=False)
    driver.quit.assert_called_once()


def test_manual_login_closes_on_navigation_failure(monkeypatch, tmp_path):
    driver = Mock()
    driver.get.side_effect = RuntimeError("navigation failed")
    monkeypatch.setattr(
        browser_login, "init_linkedin_browser", Mock(return_value=driver)
    )
    monkeypatch.setattr(
        "sys.argv",
        ["browser_login", "linkedin", "--output-dir", str(tmp_path)],
    )
    with pytest.raises(RuntimeError, match="navigation failed"):
        browser_login.main()
    driver.quit.assert_called_once()
