"""Вакансия со страницы любого сайта: у чужих страниц нет общей
структуры, поэтому поля достаёт LLM."""

from __future__ import annotations

from typing import cast

from langchain_core.language_models import BaseChatModel
from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel, Field

from backend.ai.provider import get_chat_llm
from backend.jobs.job import Job

_PROMPT = ChatPromptTemplate.from_template(
    """
    Это текст страницы с вакансией. Извлеки только то, что написано на
    странице явно; если чего-то нет — пустая строка. Меню, похожие
    вакансии и подвал сайта к вакансии не относятся.

    Страница:
    {text}
    """
)


class _Page(BaseModel):
    role: str = Field(default="", description="Должность")
    company: str = Field(default="", description="Компания-работодатель")
    location: str = Field(default="", description="Город или формат работы")
    description: str = Field(
        default="",
        description="Описание целиком: обязанности, требования, условия",
    )


def parse_job_page(text: str, url: str, llm_api_key: str) -> Job:
    llm = cast(BaseChatModel, get_chat_llm(llm_api_key, temperature=0))
    page = cast(
        _Page,
        llm.with_structured_output(_Page).invoke(
            # ponytail: первые 30 000 знаков; делить на части, если
            # попадётся вакансия, начинающаяся ниже
            _PROMPT.format(text=text[:30_000])
        ),
    )
    return Job(
        link=url, **{k: v.strip() for k, v in page.model_dump().items()}
    )
