"""Что ответил HR: интерес, вопрос, отказ, просьба не писать."""

from __future__ import annotations

from typing import Literal, cast

from langchain_core.language_models import BaseChatModel
from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel, Field

from backend.ai.provider import get_chat_llm
from backend.jobs.applied_log import Stage

Category = Literal["interest", "question", "rejection", "other"]
# Какой этап отклика означает ответ HR (None — этап не трогаем).
CATEGORY_STAGE: dict[str, Stage | None] = {
    "interest": "interview",
    "question": "replied",
    "rejection": "rejected",
    "other": None,
}
_CLASSIFY_PROMPT = ChatPromptTemplate.from_template(
    """
    Определи, что означает сообщение HR/работодателя кандидату в личной
    переписке по вакансии:
    - interest — зовут на интервью/созвон, просят прислать резюме или
      контакты, явно хотят продолжить;
    - question — задают вопрос, на который кандидату нужно ответить
      (зарплата, опыт, сроки выхода, формат работы…);
    - rejection — отказ, вакансия закрыта, "вы нам не подходите";
    - other — всё остальное (приветствие без сути, автоответ, спам).
    Если есть и приглашение, и вопрос — interest.

    Сообщение:
    {message_text}
    """
)


class _Classified(BaseModel):
    category: Category = Field(description="Тип ответа HR")


def classify_reply(message_text: str, llm_api_key: str) -> Category:
    llm = cast(BaseChatModel, get_chat_llm(llm_api_key, temperature=0))
    result = cast(
        _Classified,
        llm.with_structured_output(_Classified).invoke(
            _CLASSIFY_PROMPT.format(message_text=message_text)
        ),
    )
    return result.category


_OPT_OUT_PROMPT = ChatPromptTemplate.from_template(
    """
    Ответ на холодное письмо кандидата компании — просят ли здесь
    больше не писать/не присылать письма/убрать из рассылки (в любой
    форме, включая "это письмо не по адресу", "ошиблись адресатом",
    "не занимаемся наймом", жёсткое "перестаньте спамить")? Обычный
    отказ по вакансии ("сейчас нет позиций", "не подходите") — НЕ
    просьба прекратить писать, это true только для явного требования
    остановить переписку насовсем.

    Сообщение:
    {message_text}
    """
)


class _OptOut(BaseModel):
    stop_contact: bool = Field(
        description="Просят прекратить присылать письма"
    )


def looks_like_opt_out(message_text: str, llm_api_key: str) -> bool:
    """True — ответ на холодное письмо компании просит больше не
    писать. Отдельная (не classify_reply) бинарная проверка: та
    классифицирует ответ HR по уже идущей вакансии на 4 категории,
    здесь же нужен только один явный сигнал для базы компаний —
    смешивать их в одну функцию усложнило бы обе."""
    llm = cast(BaseChatModel, get_chat_llm(llm_api_key, temperature=0))
    result = cast(
        _OptOut,
        llm.with_structured_output(_OptOut).invoke(
            _OPT_OUT_PROMPT.format(message_text=message_text)
        ),
    )
    return result.stop_contact
