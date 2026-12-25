"""hh.ru: вход, поиск, расписание, чаты."""

from __future__ import annotations

import json
import time
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend.ai import provider_chain
from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.schemas.headhunter import HHSchedule, HHSearchRequest
from backend.api.services.ai import refresh_shared_ai
from backend.api.services.headhunter import (
    hh_common_lists,
    hh_room,
    hh_session,
    query_hh,
    start_replies_with_hh,
)
from backend.core.config_editor import set_source_field
from backend.platforms.headhunter import candidate_profile
from backend.platforms.headhunter import journal as hh_journal
from backend.platforms.headhunter import letters
from backend.platforms.headhunter import schedule as hh_schedule

router = APIRouter()


class HHLoginRequest(BaseModel):
    username: str


class HHAnswerRequest(BaseModel):
    value: str


@router.get("/api/hh/skipped")
def get_hh_skipped(days: int = 1) -> list[dict]:
    return hh_journal.skipped(user_data_folder() / "hh", min(max(days, 1), 30))


@router.get("/api/hh/applied-companies")
def get_hh_applied_companies(ctx: AppContext = Depends(get_ctx)) -> list[str]:
    rows = ctx.applied_log.find_by_company("")
    return sorted({r["company"] for r in rows if r["status"] == "applied"})


@router.get("/api/hh/schedule")
def get_hh_schedule(ctx: AppContext = Depends(get_ctx)) -> dict:
    data = hh_schedule.load(user_data_folder() / "hh")
    # Стиль письма один на всё приложение: у hh-движка и у остальных
    # площадок (limits.cover_letter_style) он не должен расходиться.
    # В старых schedule.json ключа нет — подставляем действующий, чтобы
    # интерфейс показывал правду, а не модель по умолчанию.
    params = data.get("params") or {}
    limits = ctx.config.get("limits") or {}
    if params or "cover_letter_prompt" in limits:
        shared = {}
        if not params.get("letter_style"):
            shared["letter_style"] = limits.get(
                "cover_letter_style", letters.DEFAULT_LETTER_STYLE
            )
        if "cover_letter_prompt" in limits:
            shared["letter_prompt"] = limits["cover_letter_prompt"]
        data = {**data, "params": {**params, **shared}}
    return data


@router.get("/api/hh/today")
def get_hh_today(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Отклики на hh за сегодня и остаток дневного лимита — для карточки
    «Сегодня» на Главной. Лимит берём из расписания, отправленные — из
    журнала откликов (status=applied), поэтому число честное и после
    перезапуска приложения."""
    limit = max(
        1,
        min(
            200,
            int(
                hh_schedule.load(user_data_folder() / "hh").get("per_day")
                or 30
            ),
        ),
    )
    sent = ctx.applied_log.count_in_period("day", source="headhunter")
    return {"limit": limit, "sent": sent, "left": max(0, limit - sent)}


@router.post("/api/hh/schedule")
def post_hh_schedule(
    body: HHSchedule, ctx: AppContext = Depends(get_ctx)
) -> dict:
    folder = user_data_folder() / "hh"
    if body.reply and not provider_chain.load(folder):
        raise HTTPException(400, "Для автоответа подключите нейросеть")
    # отметки о прошлых запусках сохраняются
    data = {**hh_schedule.load(folder), **body.model_dump()}
    hh_schedule.save(folder, data)
    if provider_chain.load(folder):
        letters.set_chat_texts(folder, body.chat_farewell, body.chat_bump)
    # Тот же стиль письма — площадкам в limits: выбирается один раз, а
    # письма hh и отклики на getmatch/linkedin идут в одной манере.
    limits = ctx.config.get("limits") or {}
    if (
        "letter_prompt" in body.params.model_fields_set
        and limits.get("cover_letter_prompt", "")
        != body.params.letter_prompt.strip()
    ):
        set_source_field(
            ctx.config_file,
            "limits",
            "cover_letter_prompt",
            body.params.letter_prompt.strip(),
            quote=True,
        )
        ctx.reload_config()
    if limits.get("cover_letter_style") != body.params.letter_style:
        set_source_field(
            ctx.config_file,
            "limits",
            "cover_letter_style",
            body.params.letter_style,
            quote=True,
        )
        ctx.reload_config()
    return data


AIProvider = Literal["claude", "openai", "gemini", "deepseek", "groq"]


class HHAIRequest(BaseModel):
    api_key: str = Field("", max_length=500)
    # Сеть обычно определяется по самому ключу (provider_chain.connect);
    # явное значение — если клиент уже знает сеть.
    provider: Optional[AIProvider] = None
    proxy: str = Field(
        "", pattern=r"^$|^(https?|socks5h?)://\S+$", max_length=300
    )


@router.get("/api/hh/ai")
def get_hh_ai() -> dict:
    return {
        **provider_chain.status(user_data_folder() / "hh"),
        "letter_prompt": letters.LETTER_PROMPT,
        # Стили держим на бэкенде, чтобы интерфейс не дублировал тексты
        # правил: он рисует подписи и показывает свёрнутые заводские
        # правила выбранного стиля как есть.
        "letter_styles": {
            key: {
                "label": letters.LETTER_STYLE_LABELS[key],
                "hint": letters.LETTER_STYLE_HINTS[key],
                "rules": rules,
            }
            for key, rules in letters.LETTER_STYLES.items()
        },
        "letter_style_default": letters.DEFAULT_LETTER_STYLE,
    }


@router.post("/api/hh/ai")
def post_hh_ai(body: HHAIRequest) -> dict:
    try:
        detected = provider_chain.connect(
            user_data_folder() / "hh", body.api_key, body.provider, body.proxy
        )
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    refresh_shared_ai()
    return {**get_hh_ai(), "detected": detected}


class HHRunRequest(BaseModel):
    name: str
    args: dict[str, Any] = {}
    common: dict[str, Any] = {}
    confirm: bool = False


# Из интерфейса запускаются только эти команды модуля: выход из hh и
# «Очистить отказы». Остальное делают обычные настройки.
_HH_RUN_COMMANDS = ("logout", "clear-negotiations")


@router.post("/api/hh/run")
def post_hh_run(body: HHRunRequest) -> dict:
    """Обе команды что-то меняют, поэтому только с confirm=true."""
    if body.name not in _HH_RUN_COMMANDS:
        raise HTTPException(400, "Нет такой команды")
    if not body.confirm:
        raise HTTPException(400, "Нужно подтверждение")
    hh_session.run(user_data_folder() / "hh", body.model_dump())
    return get_hh_status(0)


class HHChatRequest(BaseModel):
    action: Literal[
        "list",
        "open",
        "draft",
        "send",
        "leave",
        "stats",
        "roast",
        "questions",
        "rewrite",
        "autofill",
        "preview",
        "prep",
        "quiz",
        "check",
        "report",
        "market",
    ]
    chat_id: int = 0
    resume_id: str = Field("", pattern=r"^[0-9a-f]*$")
    text: str = Field("", max_length=4000)
    cursor: str = ""
    params: Optional[HHSearchRequest] = None
    vacancy: str = Field("", pattern=r"^\d{0,15}$")


@router.get("/api/hh/profile")
def get_hh_profile() -> dict:
    return {
        "fields": candidate_profile.PROFILE,
        "values": candidate_profile.load_profile(user_data_folder() / "hh"),
    }


@router.post("/api/hh/profile")
def post_hh_profile(body: dict[str, str]) -> dict:
    candidate_profile.save_profile(user_data_folder() / "hh", body)
    return get_hh_profile()


@router.post("/api/hh/chat")
def post_hh_chat(
    body: HHChatRequest, ctx: AppContext = Depends(get_ctx)
) -> Any:
    if (
        body.action
        not in (
            "list",
            "stats",
            "roast",
            "questions",
            "rewrite",
            "autofill",
            "preview",
            "prep",
            "quiz",
            "check",
            "report",
            "market",
        )
        and not body.chat_id
    ):
        raise HTTPException(400, "Не выбран чат")
    if body.action == "preview" and not body.text.isdigit():
        raise HTTPException(400, "Нужна ссылка на вакансию hh.ru")
    if body.action == "send" and not body.text.strip():
        raise HTTPException(400, "Пустое сообщение")
    out = query_hh("chat", body.model_dump_json())
    if body.action == "list" and isinstance(out, dict):
        from backend.outreach import (
            forms_agent,  # формы из чатов — на доску «Анкеты»
        )

        store = forms_agent.FormStore(ctx.config["outputFileDirectory"])
        forms_agent.collect_chat_forms(out.get("items") or [], store)
    return out


@router.get("/api/hh/status")
def get_hh_status(since: int = 0) -> dict:
    return hh_session.status(user_data_folder() / "hh", since)


@router.post("/api/hh/login")
def post_hh_login(body: HHLoginRequest) -> dict:
    try:
        hh_session.login(user_data_folder() / "hh", body.username)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return get_hh_status(0)


@router.post("/api/hh/search")
def post_hh_search(
    body: HHSearchRequest, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Отбор вакансий; настоящие отклики — только с send=true."""
    params = {**body.model_dump(), **hh_common_lists()}
    left = hh_room() if body.send else None
    if left is not None:
        if not left:
            raise HTTPException(
                400, "Общий дневной лимит откликов исчерпан. Продолжу завтра"
            )
        params["limit"] = min(body.limit, left)
    try:
        hh_session.search(user_data_folder() / "hh", params)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    if body.send:
        start_replies_with_hh(ctx)
    return get_hh_status(0)


_AREAS_TTL = 7 * 24 * 3600


@router.get("/api/hh/areas")
def get_hh_areas() -> list[str]:
    """Города hh почти не меняются: список (~800 КБ с hh.ru) храним неделю,
    а не качаем при каждом открытии Настроек."""
    cache = user_data_folder() / "hh" / "areas.json"
    try:
        if time.time() - cache.stat().st_mtime < _AREAS_TTL:
            return json.loads(cache.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    areas = query_hh("areas")
    if areas:
        from backend.core.file_lock import atomic_write_text

        atomic_write_text(cache, json.dumps(areas, ensure_ascii=False))
    return areas


@router.post("/api/hh/counts")
def post_hh_counts(body: HHSearchRequest) -> dict:
    return query_hh(
        "counts", json.dumps({**body.model_dump(), **hh_common_lists()})
    )


@router.post("/api/hh/answer")
def post_hh_answer(body: HHAnswerRequest) -> dict:
    try:
        hh_session.answer(body.value)
    except (ValueError, OSError) as e:
        raise HTTPException(409, str(e)) from e
    return get_hh_status(0)


@router.post("/api/hh/cancel")
def post_hh_cancel() -> dict:
    hh_session.cancel()
    return get_hh_status(0)
