"""Клиент любой сети с OpenAI-совместимым API."""

from __future__ import annotations

from typing import Any, Optional

from langchain_openai import ChatOpenAI


class CompatChat(ChatOpenAI):
    """structured_method — как эта сеть отдаёт ответ по схеме: не все знают
    json_schema, который ChatOpenAI просит по умолчанию."""

    structured_method: Optional[str] = None

    def with_structured_output(self, schema: Any = None, **kwargs: Any) -> Any:
        if self.structured_method:
            kwargs.setdefault("method", self.structured_method)
        return super().with_structured_output(schema, **kwargs)
