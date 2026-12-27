"""ИИ-собеседование в чате: вопросы по одному, разбор ответа и следующий
вопрос с учётом истории. В отличие от справки и тренажёра, диалог
адаптивный: следующий вопрос зависит от ответа кандидата."""

from __future__ import annotations

from pathlib import Path
from typing import Any, cast

from langchain_core.language_models import BaseChatModel
from pdfminer.high_level import extract_text
from pydantic import BaseModel, Field

from backend.ai.provider import get_chat_llm

MAX_QUESTIONS = 8

_CONTEXT = """Вакансия: {job_title} в {job_company}
Ссылка: {job_link}
Чего не хватает кандидату по оценке вакансии: {gaps}

Резюме кандидата:
{resume_text}"""

_FIRST_PROMPT = """Ты ИИ-интервьюер. Проводишь собеседование на вакансию.
{context}

Задай первый вопрос кандидату — один, по-русски, одним предложением,
по делу и по этой роли. Не нумеруй и не пиши ничего кроме вопроса."""

_TURN_PROMPT = """Ты ИИ-интервьюер. Проводишь собеседование на вакансию.
{context}

История вопросов и ответов:
{history}

Вопрос №{number}: {question}
Ответ кандидата: {answer}

Оцени ответ и задай следующий вопрос.
Правила:
- verdict: "right" — ответ верный и полный; "partly" — частично верно,
  чего-то не хватает; "wrong" — ошибка; "unknown" — кандидат не знает
  ответа или сомневается (например: «не знаю», «не уверен», «хз»,
  «затрудняюсь ответить», «не сталкивался»).
- comment — коротко по-русски (1–2 предложения): что верно, что неточно,
  чего не хватает и что добавить. Без markdown.
- better_answer — как ответить сильнее: 1–3 предложения, опирайся на
  факты резюме; для unknown — готовый ответ за кандидата, чтобы он
  понял, как отвечать. Не приписывай кандидату опыт, которого нет;
  если нужного факта в резюме нет, дай корректный общий ответ.
- next_question — следующий вопрос по вакансии с учётом ответа и
  истории: если ответ слабый или сомневается — можно уточнить или
  проверить соседнюю тему; если уверенно — переходи к другой теме.
  Не повторяй уже заданные вопросы. Один вопрос, одно предложение,
  по-русски. Если вопросов уже достаточно (всего {number} из
  {max_questions}) или темы исчерпаны — пустая строка и done=true.
"""

_VERDICT_WORDS = {
    "right": "верно",
    "partly": "частично верно",
    "wrong": "есть ошибка",
    "unknown": "не знает ответа",
}


class _First(BaseModel):
    question: str = Field(description="Первый вопрос собеседования")


class _Turn(BaseModel):
    verdict: str = Field(description="right | partly | wrong | unknown")
    comment: str = Field(description="Короткая оценка ответа")
    better_answer: str = Field("", description="Сильный ответ за кандидата")
    next_question: str = Field("", description="Следующий вопрос или пусто")
    done: bool = Field(False, description="Вопросов больше нет")


def _resume_text(path: Path | None) -> str:
    if path is None:
        return ""
    try:
        return extract_text(str(path))[:12000]
    except Exception:  # noqa: BLE001 — битый PDF не должен ронять диалог
        return ""


def _context(
    resume_pdf_path: Path | None,
    job_title: str,
    job_company: str,
    job_link: str,
    gaps: list[str],
) -> str:
    return _CONTEXT.format(
        job_title=job_title,
        job_company=job_company,
        job_link=job_link or "не указана",
        gaps="; ".join(gaps) or "не указано",
        resume_text=_resume_text(resume_pdf_path) or "не загружено",
    )


def _history_text(history: list[dict]) -> str:
    lines: list[str] = []
    for i, turn in enumerate(history or [], 1):
        if not isinstance(turn, dict):
            continue
        verdict = _VERDICT_WORDS.get(
            str(turn.get("verdict") or ""), str(turn.get("verdict") or "")
        )
        lines.append(
            f"{i}. Вопрос: {turn.get('question') or ''}\n"
            f"   Ответ: {turn.get('answer') or ''}\n"
            f"   Оценка: {verdict}"
        )
    return "\n".join(lines) or "пока нет"


def normalize_verdict(raw: Any) -> str:
    """Приводит вердикт модели к одному из четырёх значений."""
    value = str(raw or "").strip().lower()
    if value in _VERDICT_WORDS:
        return value
    if (
        "unknown" in value
        or "не зна" in value
        or "сомнев" in value
        or "затрудн" in value
    ):
        return "unknown"
    if "partly" in value or "частич" in value:
        return "partly"
    if (
        "wrong" in value
        or "неверн" in value
        or "ошиб" in value
        or "неточн" in value
    ):
        return "wrong"
    if "right" in value or "верн" in value or "правильн" in value:
        return "right"
    return "partly"


def start_interview(
    resume_pdf_path: Path | None,
    job_title: str,
    job_company: str,
    job_link: str,
    gaps: list[str],
    llm_api_key: str,
) -> str:
    """Первый вопрос собеседования."""
    llm = cast(BaseChatModel, get_chat_llm(llm_api_key, temperature=0.45))
    prompt = _FIRST_PROMPT.format(
        context=_context(
            resume_pdf_path, job_title, job_company, job_link, gaps
        )
    )
    result = cast(_First, llm.with_structured_output(_First).invoke(prompt))
    return " ".join(str(result.question or "").split()).strip()


def answer_interview(
    resume_pdf_path: Path | None,
    job_title: str,
    job_company: str,
    job_link: str,
    gaps: list[str],
    history: list[dict],
    question: str,
    answer: str,
    llm_api_key: str,
) -> dict:
    """Оценка ответа и следующий вопрос с учётом истории."""
    turns = [t for t in (history or []) if isinstance(t, dict)]
    number = len(turns) + 1
    llm = cast(BaseChatModel, get_chat_llm(llm_api_key, temperature=0.35))
    prompt = _TURN_PROMPT.format(
        context=_context(
            resume_pdf_path, job_title, job_company, job_link, gaps
        ),
        history=_history_text(turns),
        number=number,
        question=question,
        answer=answer,
        max_questions=MAX_QUESTIONS,
    )
    result = cast(_Turn, llm.with_structured_output(_Turn).invoke(prompt))
    verdict = normalize_verdict(result.verdict)
    next_question = " ".join(str(result.next_question or "").split()).strip()
    done = bool(result.done) or not next_question or number >= MAX_QUESTIONS
    if done:
        next_question = ""
    return {
        "verdict": verdict,
        "comment": str(result.comment or "").strip(),
        "better_answer": str(result.better_answer or "").strip(),
        "next_question": next_question,
        "done": done,
    }
