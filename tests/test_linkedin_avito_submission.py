from unittest.mock import Mock

import pytest

from src.job_sources.avito import apply as avito
from src.job_sources.linkedin import easy_apply as linkedin
from src.job_sources.http_session import SubmissionUncertain


def test_linkedin_submit_requires_confirmation(monkeypatch):
    button = Mock()
    button.is_displayed.return_value = True
    driver = Mock()
    driver.find_elements.return_value = [button]
    monkeypatch.setattr(linkedin, "_wait_for_submission", lambda _: False)
    with pytest.raises(SubmissionUncertain):
        linkedin._submit_once(driver)
    button.click.assert_called_once()


def test_linkedin_click_error_is_uncertain(monkeypatch):
    button = Mock()
    button.is_displayed.return_value = True
    button.click.side_effect = RuntimeError("connection lost")
    driver = Mock()
    driver.find_elements.return_value = [button]
    with pytest.raises(SubmissionUncertain):
        linkedin._submit_once(driver)
    button.click.assert_called_once()


def test_avito_dry_run_never_clicks(monkeypatch):
    button = Mock()
    button.is_displayed.return_value = True
    button.text = "Откликнуться"
    driver = Mock()
    driver.find_elements.return_value = [button]
    monkeypatch.setattr(avito, "_navigate_protected", lambda *args: None)
    assert avito.apply_to_job(driver, "https://www.avito.ru/example", dry_run=True)
    driver.execute_script.assert_not_called()


def test_avito_unconfirmed_click_is_uncertain(monkeypatch):
    button = Mock()
    button.is_displayed.return_value = True
    button.text = "Откликнуться"
    driver = Mock()
    driver.find_elements.return_value = [button]
    monkeypatch.setattr(avito, "_navigate_protected", lambda *args: None)
    monkeypatch.setattr(avito, "_wait_responded", lambda _: False)
    with pytest.raises(SubmissionUncertain):
        avito.apply_to_job(driver, "https://www.avito.ru/example")
    driver.execute_script.assert_called_once()


def test_avito_already_applied_does_not_click(monkeypatch):
    button = Mock()
    button.is_displayed.return_value = True
    button.text = "Вы откликнулись"
    driver = Mock()
    driver.find_elements.return_value = [button]
    monkeypatch.setattr(avito, "_navigate_protected", lambda *args: None)
    assert not avito.apply_to_job(driver, "https://www.avito.ru/example")
    driver.execute_script.assert_not_called()
