from unittest.mock import MagicMock, patch

from backend.resume import job_page


def test_job_is_read_from_page_text_in_one_call():
    llm = MagicMock()
    structured = llm.with_structured_output.return_value
    structured.invoke.return_value = job_page._Page(
        role=" Python Developer ", company="Acme", description="FastAPI"
    )
    with patch.object(job_page, "get_chat_llm", return_value=llm):
        job = job_page.parse_job_page("текст " * 20_000, "https://a.b/1", "sk")
    assert (job.role, job.company, job.link) == (
        "Python Developer",
        "Acme",
        "https://a.b/1",
    )
    assert structured.invoke.call_count == 1
    assert len(structured.invoke.call_args.args[0]) < 31_000
