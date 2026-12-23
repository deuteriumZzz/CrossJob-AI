from src.hh_engine import interview


def test_quiz_is_split_into_questions(tmp_path, monkeypatch):
    monkeypatch.setattr(interview.ai_config, "ask", lambda *a: "- Первый?\n\n- Второй?")
    monkeypatch.setattr(interview.ai_config, "resume_text", lambda r: "cv")
    got = interview.run(tmp_path, "quiz", {}, "vac")
    assert got == ["Первый?", "Второй?"]
