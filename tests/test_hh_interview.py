from src.hh_engine import interview


def test_stage_is_saved_and_removed(tmp_path):
    interview.set_stage(tmp_path, "7", "interview", "2026-12-20T15:00")
    assert interview.stages(tmp_path)["7"]["stage"] == "interview"
    interview.set_stage(tmp_path, "7", "", "")
    assert interview.stages(tmp_path) == {}


def test_quiz_is_split_into_questions(tmp_path, monkeypatch):
    monkeypatch.setattr(interview.ai_config, "ask", lambda *a: "- Первый?\n\n- Второй?")
    monkeypatch.setattr(interview.ai_config, "resume_text", lambda r: "cv")
    got = interview.run(tmp_path, "quiz", {}, "vac")
    assert got == ["Первый?", "Второй?"]
