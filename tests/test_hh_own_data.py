"""В ответы работодателям уходят контакты кандидата, а не автора модуля hh,
и его зарплата, а не ноль."""

from types import SimpleNamespace

from hh_applicant_tool.operations import apply_vacancies

from backend.platforms.headhunter import own_data
from backend.platforms.headhunter.candidate_profile import save_profile
from backend.platforms.headhunter.chat_prompt import reply_chats

RESUME = (
    "Иван Петров\nivan@mail.ru | Telegram: @ivan_dev\n"
    "github.com/ivan/shop github.com/ivan\n"
)


def _contacts():
    found = {
        (m.TELEGRAM_PERSONAL_ACCOUNT, m.GITHUB_PROFILE_URL)
        for m in (reply_chats, apply_vacancies)
    }
    assert len(found) == 1
    return found.pop()


def test_contacts_come_from_the_resume(tmp_path, monkeypatch):
    monkeypatch.setattr(
        "pdfminer.high_level.extract_text", lambda path: RESUME
    )
    own_data.use(tmp_path / "hh")
    assert _contacts() == ("@ivan_dev", "https://github.com/ivan")

    (tmp_path / "work_preferences.yaml").write_text(
        "direct:\n  candidate_telegram: https://t.me/ivan_work/\n", "utf-8"
    )
    own_data.use(tmp_path / "hh")
    assert _contacts()[0] == "@ivan_work"


def test_without_a_resume_nobody_elses_contacts_are_sent(tmp_path):
    own_data.use(tmp_path / "hh")
    assert _contacts() == (own_data.UNKNOWN, own_data.UNKNOWN)


def test_company_sites_do_not_see_the_module_author():
    assert apply_vacancies.GITHUB_REPO_URL is None


def test_salary_is_never_zero(tmp_path, monkeypatch):
    tool = SimpleNamespace(config_dir_path=tmp_path)

    def salary(from_resume):
        monkeypatch.setattr(
            own_data,
            "_resume_placeholders",
            lambda self, resume_id: {"resume_salary": from_resume},
        )
        found = own_data.HHApplicantTool.get_resume_placeholders(tool, "r1")
        return found["resume_salary"]

    assert salary("0") == own_data.NO_SALARY
    assert salary("90000 руб.") == "90000 руб."
    save_profile(tmp_path, {"salary": "от 150 000 ₽"})
    assert salary("0") == "от 150 000 ₽"


def test_salary_does_not_filter_vacancies():
    prompt = apply_vacancies.DEFAULT_AI_FILTER_PROMPT
    assert "resume_salary" not in prompt and "Навыки" in prompt
    assert "resume_salary" in apply_vacancies.DEFAULT_TEST_TEXT_PROMPT


def test_running_agent_sees_the_new_salary(tmp_path):
    chat = SimpleNamespace(system_prompt="старый")
    op = SimpleNamespace(
        reply_chat_ai=chat,
        reply_chat_options_ai=None,
        _resume_placeholders={"r1": {"resume_salary": "старая"}},
    )
    save_profile(
        tmp_path / "hh", {"salary": "150 000 ₽", "salary_abroad": "60000"}
    )
    own_data.refresh(op, tmp_path / "hh")
    assert "Ожидаемая зарплата, ₽: 150 000 ₽" in chat.system_prompt
    assert "USD gross: 60000 per year, 5000 per month" in chat.system_prompt
    assert not hasattr(op, "_resume_placeholders")
