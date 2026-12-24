import json

from backend.ai import provider_chain
from backend.platforms.headhunter import candidate_profile, letters

RESUME = {
    "title": "Python-разработчик",
    "salary": {"amount": 250000},
    "relocation": {"type": {"id": "no_relocation"}},
    "business_trip_readiness": {"id": "sometimes"},
    "language": [{"id": "eng", "level": {"name": "B1 — Средний"}}],
    "citizenship": [{"name": "Россия"}],
    "area": {"name": "Мурманск"},
    "total_experience": {"months": 50},
    "education": {"level": {"name": "Высшее"}},
}


def test_autofill_from_resume_without_ai(tmp_path):
    # нейросеть не подключена: правила всё равно заполняют анкету
    candidate_profile.save_profile(tmp_path, {"city": "Москва"})
    result = candidate_profile.autofill(tmp_path, RESUME)
    saved = candidate_profile.load_profile(tmp_path)
    assert saved["salary"] == "250000"
    assert saved["relocate"] == "Нет"
    assert saved["trips"] == "Иногда"
    assert saved["english"] == "B1 — Средний"
    assert saved["citizenship"] == "Россия"
    assert saved["years"] == "4 года 2 мес."  # мест работы нет — общий стаж
    assert saved["city"] == "Москва"  # заполненное руками не трогаем
    assert "city" not in result["from_resume"]
    assert "salary" in result["from_resume"]
    assert result["queries"] == ["Python-разработчик"]


def test_autofill_takes_texts_and_queries_from_ai(tmp_path, monkeypatch):
    answer = {
        "reason": "Ищу продукт.",
        "queries": ["Backend Python", "Python-разработчик"],
    }
    monkeypatch.setattr(
        candidate_profile, "ask", lambda *a: "ок " + json.dumps(answer)
    )
    result = candidate_profile.autofill(tmp_path, RESUME)
    assert candidate_profile.load_profile(tmp_path)["reason"] == "Ищу продукт."
    assert result["queries"] == ["Python-разработчик", "Backend Python"]


def test_profile_reaches_tests_chats_and_letters(tmp_path):
    provider_chain.write_config(
        tmp_path,
        {"openai": {"default": {"base_url": "u", "api_key": "k"}}},
    )
    candidate_profile.save_profile(tmp_path, {"english": "B2", "salary": ""})
    letters.set_letters(tmp_path, {"letter_notes": "без зарплаты"})
    sections = provider_chain.read_config(tmp_path)["openai"]
    for name in ("test_solver", "reply_chat", "cover_letter"):
        assert "B2" in sections[name]["system_prompt"]
    assert "без зарплаты" in sections["cover_letter"]["system_prompt"]
    candidate_profile.save_profile(tmp_path, {})
    assert (
        "system_prompt"
        not in provider_chain.read_config(tmp_path)["openai"]["reply_chat"]
    )


def test_preview_with_own_text_calls_no_model(tmp_path):
    params = {
        "letter_mode": "own",
        "letter_own": "Привет",
        "letter_contacts": "@me",
    }
    assert letters.preview_letter(tmp_path, params, {}, {}) == "Привет\n\n@me"


def test_chat_texts_go_to_module_config(tmp_path):
    provider_chain.write_config(tmp_path, {"openai": {"api_key": "x"}})
    letters.set_chat_texts(
        tmp_path, "Всего доброго.", "коротко, 50% вежливости"
    )
    general = provider_chain.read_config(tmp_path)["general"]
    assert general["reply_chat_farewell_message"] == "Всего доброго."
    assert general["reply_chat_bump_prompt"].endswith(
        "коротко, 50%% вежливости"
    )
    letters.set_chat_texts(tmp_path, "", "")
    general = provider_chain.read_config(tmp_path)["general"]
    assert "reply_chat_farewell_message" not in general
    assert "reply_chat_bump_prompt" not in general
