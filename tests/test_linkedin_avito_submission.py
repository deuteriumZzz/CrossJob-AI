from unittest.mock import Mock

import pytest

from backend.platforms.avito import apply as avito
from backend.platforms.common.http_session import SubmissionUncertain
from backend.platforms.linkedin import easy_apply as linkedin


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
    assert avito.apply_to_job(
        driver, "https://www.avito.ru/example", dry_run=True
    )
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


def test_avito_letter_is_sent_once_and_confirmed(monkeypatch):
    monkeypatch.setattr(avito.time, "sleep", lambda _: None)
    driver = Mock()
    driver.execute_script.side_effect = [False, True, False, True, False, True]
    assert avito.send_letter(driver, " Здравствуйте! ")
    scripts = [call.args[0] for call in driver.execute_script.call_args_list]
    assert scripts[-1] == avito._LETTER_SENT_JS
    assert scripts.index(avito._LETTER_SENT_JS) == 4
    assert {c.args[1] for c in driver.execute_script.call_args_list} == {
        "Здравствуйте!"
    }


def test_avito_letter_without_chat_is_not_sent(monkeypatch):
    monkeypatch.setattr(avito, "CHAT_WAIT_SECONDS", -1)
    driver = Mock()
    driver.execute_script.return_value = False
    assert not avito.send_letter(driver, "Здравствуйте!")
    driver.execute_script.assert_called_once()
    assert not avito.send_letter(Mock(), "")


def test_avito_long_letter_ends_on_a_sentence():
    letter = avito.fit_letter("Пишу код на Python. " * 80)
    assert len(letter) <= avito.LETTER_LIMIT and letter.endswith("Python.")
    assert avito.fit_letter("Коротко.") == "Коротко."
