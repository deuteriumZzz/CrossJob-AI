"""Отбор вакансий."""

from __future__ import annotations

import re
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx, user_data_folder
from backend.api.routers.headhunter import HHChatRequest
from backend.api.services.headhunter import (
    hh_letter_defaults,
    hh_resumes_public,
    query_hh,
)
from backend.core.config_editor import (
    set_list_field,
    set_source_field,
    set_source_list_field,
    set_top_level_bool_field,
)
from backend.jobs.filters import (
    EMPLOYMENT,
    LEVELS,
    PERIOD_DAYS,
    posted_within_days,
    work_formats,
)
from backend.jobs.fit_scoring import SCORING_UNAVAILABLE_GAP
from backend.jobs.preferences import effective_list
from backend.platforms.common.settings import (
    PLATFORM_FIELDS,
    platform_settings,
    validate_platform_settings,
)
from backend.platforms.headhunter import schedule as hh_schedule
from backend.resume.plain_text import generate_positions_from_resume

router = APIRouter()


_SEARCH_LIST_FIELDS = (
    "positions",
    "locations",
    "company_blacklist",
    "title_blacklist",
    "location_blacklist",
    "levels",
    "employment_types",
)
# "Формат работы" hh.ru (см. HeadHunterSource/HeadHunterBrowserSource) —
# top-level булевы флаги, а не список, поэтому отдельный кортеж со своей
# ветвью сохранения ниже (set_top_level_bool_field, не set_list_field).
_SEARCH_BOOL_FIELDS = (
    "remote",
    "hybrid",
    "onsite",
    "only_with_salary",
    # «Один отклик в одну компанию»: остальные вакансии компании, куда
    # уже откликнулись, пропускаются (main.py, apply_once_at_company).
    "apply_once_at_company",
)


class SearchSettingsUpdate(BaseModel):
    positions: Optional[list[str]] = None
    locations: Optional[list[str]] = None
    company_blacklist: Optional[list[str]] = None
    title_blacklist: Optional[list[str]] = None
    location_blacklist: Optional[list[str]] = None
    remote: Optional[bool] = None
    hybrid: Optional[bool] = None
    onsite: Optional[bool] = None
    only_with_salary: Optional[bool] = None
    apply_once_at_company: Optional[bool] = None
    levels: Optional[list[str]] = None
    employment_types: Optional[list[str]] = None
    posted_within_days: Optional[int] = None


def search_snapshot(ctx: AppContext) -> dict:
    snapshot = {
        field: ctx.config.get(field) or [] for field in _SEARCH_LIST_FIELDS
    }
    snapshot.update(
        {field: bool(ctx.config.get(field)) for field in _SEARCH_BOOL_FIELDS}
    )
    snapshot["posted_within_days"] = posted_within_days(ctx.config)
    return snapshot


@router.get("/api/settings/search")
def get_search_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return search_snapshot(ctx)


class PlatformSearchUpdate(BaseModel):
    values: dict[str, Any]


@router.get("/api/settings/platform-search")
def get_platform_search_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    return platform_settings(ctx.config)


@router.post("/api/settings/platform-search/{source}")
def post_platform_search_settings(
    source: str, body: PlatformSearchUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    try:
        values = validate_platform_settings(source, body.values)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    for key, value in values.items():
        if PLATFORM_FIELDS[source][key][0] in (
            "slugs",
            "strings",
            "ids",
            "levels",
            "employment",
            "options",
        ):
            set_source_list_field(ctx.config_file, source, key, value)
        else:
            set_source_field(
                ctx.config_file,
                source,
                key,
                value,
                quote=isinstance(value, str),
            )
    ctx.reload_config()
    return platform_settings(ctx.config)


@router.post("/api/settings/search")
def post_search_settings(
    body: SearchSettingsUpdate, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """positions/locations/*_blacklist — top-level списки в
    work_preferences.yaml, раньше правились только руками; пишутся
    той же текстовой техникой (set_list_field), что и остальные
    настройки дашборда, — не yaml.safe_dump всего файла, чтобы не
    терять комментарии пользователя."""
    if body.levels is not None:
        body.levels = [lvl for lvl in LEVELS if lvl in body.levels]
    if body.employment_types is not None:
        body.employment_types = [
            e for e in EMPLOYMENT if e in body.employment_types
        ]
    for field in _SEARCH_LIST_FIELDS:
        value = getattr(body, field)
        if value is not None:
            set_list_field(ctx.config_file, field, value)
    if body.posted_within_days is not None:
        days = body.posted_within_days
        set_top_level_bool_field(
            ctx.config_file,
            "posted_within_days",
            days if days in PERIOD_DAYS else 0,
        )
    for field in _SEARCH_BOOL_FIELDS:
        value = getattr(body, field)
        if value is not None:
            set_top_level_bool_field(ctx.config_file, field, value)
    ctx.reload_config()
    if any(
        getattr(body, field) is not None
        for field in ("positions", "remote", "hybrid", "onsite")
    ):
        from backend.platforms.telegram.gateway import active_watcher

        watcher = active_watcher()
        if watcher is not None:
            watcher.update_role_filter(
                target_roles=effective_list(
                    ctx.config, "telegram", "positions"
                ),
                allowed_formats=work_formats(ctx.config),
            )
    return search_snapshot(ctx)


@router.post("/api/settings/letter-preview")
def post_letter_preview(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Письмо на последнюю вакансию hh из журнала — никуда не уходит.
    Пишет движок hh с текущими общими настройками писем."""
    connected, resumes = hh_resumes_public(ctx)
    if not connected or not resumes:
        raise HTTPException(
            400, "Пример пишем на вакансии hh.ru — подключите hh.ru"
        )
    last = next(
        (
            e
            for e in reversed(ctx.applied_log.find_by_company(""))
            if e.get("source") == "headhunter"
            and re.search(r"/vacancy/(\d+)", e.get("link") or "")
        ),
        None,
    )
    if not last:
        raise HTTPException(
            400,
            "В журнале ещё нет вакансий hh.ru — пример появится после первого поиска",
        )
    params = {
        **hh_letter_defaults(),
        **(hh_schedule.load(user_data_folder() / "hh").get("params") or {}),
    }
    request = HHChatRequest(
        action="preview",
        resume_id=str(params.get("resume_id") or resumes[0].get("id") or ""),
        text=re.findall(r"/vacancy/(\d+)", last["link"])[0],
        params=params,
    )
    text = query_hh("chat", request.model_dump_json())
    return {
        "text": text,
        "title": last.get("title") or "",
        "company": last.get("company") or "",
    }


@router.get("/api/suggest")
def get_suggest(kind: str, q: str = "", ids: str = "") -> dict:
    """Подсказки фильтров площадок по названию; ids= — названия уже
    сохранённых ID справочников hh."""
    import httpx

    from backend.api.services import suggest

    if kind not in suggest.KINDS:
        raise HTTPException(400, "Неизвестный вид подсказки")
    try:
        if ids:
            return {
                "labels": suggest.labels(
                    kind, [i for i in ids.split(",") if i][:200]
                )
            }
        q = q.strip()[:80]
        return {"items": list(suggest.suggest(kind, q)) if len(q) >= 2 else []}
    except (httpx.HTTPError, ValueError, KeyError) as e:
        raise HTTPException(
            502, "Площадка не ответила на подсказку, попробуйте ещё раз"
        ) from e


@router.get("/api/settings/score-sample")
def get_score_sample(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Оценки ИИ (0–10) последних 100 вакансий из журнала — экран
    считает, сколько из них прошло бы при выбранной строгости."""
    scored = [
        float(e["score"])
        for e in ctx.applied_log.find_by_company("")
        if isinstance(e.get("score"), (int, float))
        and SCORING_UNAVAILABLE_GAP not in (e.get("gaps") or [])
    ]
    return {"scores": scored[-100:]}


@router.post("/api/settings/generate-positions")
def post_generate_positions(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Кнопка "Сгенерировать из резюме" — один LLM-вызов (не Selenium),
    как /api/resume/refresh-plain-text, поэтому тоже синхронно, без
    фонового потока. Сразу сохраняет результат в positions: — та же
    логика, что автовывод positions на старте CLI при пустом
    work_preferences.yaml (main.generate_positions_from_resume)."""
    try:
        positions = generate_positions_from_resume(ctx.config, ctx.llm_api_key)
    except FileNotFoundError as e:
        raise HTTPException(400, str(e))
    set_list_field(ctx.config_file, "positions", positions)
    ctx.reload_config()
    return {"positions": positions}
