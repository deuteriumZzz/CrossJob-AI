"""Модуль «Резюме»: слоты, маршруты, разбор и пересборка PDF."""

from __future__ import annotations

import base64
import json
import re
import threading
from collections import Counter
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from loguru import logger

from backend.api.context import AppContext
from backend.api.services.headhunter import hh_resumes_public
from backend.api.services.resumes import (
    RESUME_SLOTS,
    check_slot,
    put_resume,
    resume_undo,
    slot_info,
    slot_path,
    telegram_resume_list,
)
from backend.core.language import looks_russian
from backend.outreach.telegram_watcher import TELEGRAM_FOLDER
from backend.platforms.headhunter import schedule as hh_schedule
from backend.resume import studio
from backend.resume.routing import (
    ResumeChannel,
    resolve_resume,
    resume_relative_name,
)

_TEXT_CACHE: dict[tuple[str, int, int], str] = {}
_VERSIONS_LOCK = threading.Lock()
MAX_RESUMES = 6  # столько листов помещается в веер
EXTRA = "extra:"  # «extra:имя.pdf» — файл сверх русского и английского


def _route(ctx: AppContext, channel: ResumeChannel, russian: bool) -> dict:
    path = resolve_resume(ctx.config, channel, russian)
    if path is None or not path.is_file():
        return {"name": "", "path": "", "exists": False}
    return {
        "name": path.name,
        "path": resume_relative_name(ctx.config, path),
        "exists": True,
    }


def _hh(ctx: AppContext) -> dict:
    folder = Path(ctx.config["dataFolder"]) / "hh"
    connected, resumes = hh_resumes_public(ctx)
    schedule = hh_schedule.load(folder)
    selected = str((schedule.get("params") or {}).get("resume_id") or "")
    return {
        "connected": connected,
        "resumes": [
            {
                "id": str(item.get("id") or ""),
                "title": str(item.get("title") or "Резюме"),
                "status": str(item.get("status") or ""),
            }
            for item in resumes
            if isinstance(item, dict)
        ],
        "selected": selected,
        "bump": bool(schedule.get("bump")),
    }


def _extra_lang(ctx: AppContext, name: str) -> str:
    """Язык запасного листа — на какое главное место он встанет."""
    try:
        text = slot_text(ctx, EXTRA + name)
    except HTTPException:
        return ""
    return "ru" if looks_russian(text) else "en"


def studio_snapshot(ctx: AppContext) -> dict:
    """Всё для экрана «Резюме»: слоты, файлы, маршруты и резюме hh."""
    slots = {kind: slot_info(ctx, kind) for kind in RESUME_SLOTS}
    names = _extra_names(ctx)
    extra = [
        {**item, "lang": _extra_lang(ctx, item["name"])}
        for item in telegram_resume_list(ctx)
        if item["name"] in names
    ]
    routes = {
        "email_ru": _route(ctx, "email", True),
        "email_en": _route(ctx, "email", False),
        "telegram_ru": _route(ctx, "telegram", True),
        "telegram_en": _route(ctx, "telegram", False),
    }
    route_slot = {}
    for name, kind in (
        (slots.get("primary", {}).get("name"), "primary"),
        (slots.get("linkedin", {}).get("name"), "linkedin"),
    ):
        if name:
            route_slot[name] = kind
    for item in routes.values():
        item["slot"] = route_slot.get(
            item.get("name"), "extra" if item.get("name") else ""
        )
    return {
        "slots": slots,
        "extra": extra,
        "routes": routes,
        "hh": _hh(ctx),
    }


def _extra_names(ctx: AppContext) -> list[str]:
    routes = set((ctx.config.get("resume_routing") or {}).values())
    return [
        item["name"]
        for item in telegram_resume_list(ctx)
        if f"{TELEGRAM_FOLDER}/{item['name']}" not in routes
    ]


def resume_file(ctx: AppContext, kind: str) -> Path:
    if not kind.startswith(EXTRA):
        check_slot(kind)
        return slot_path(ctx, kind)
    name = kind.removeprefix(EXTRA)
    if name not in _extra_names(ctx):  # только из списка, не любой путь
        raise HTTPException(404, "Резюме не найдено")
    return Path(ctx.config["dataFolder"]) / TELEGRAM_FOLDER / name


def cards(ctx: AppContext) -> dict:
    """Содержимое листов для веера. Битый PDF не мешает остальным."""
    out = {}
    kinds = [k for k in RESUME_SLOTS if slot_path(ctx, k).is_file()]
    kinds += [EXTRA + name for name in _extra_names(ctx)]
    versions = _versions(ctx)
    for kind in kinds:
        try:
            text = slot_text(ctx, kind)
            out[kind] = studio.resume_card(text)
            out[kind]["lang"] = "ru" if looks_russian(text) else "en"
        except HTTPException as e:
            out[kind] = {"error": e.detail}
        name = (
            kind.removeprefix(EXTRA)
            if kind.startswith(EXTRA)
            else slot_info(ctx, kind).get("name")
        )
        out[kind]["ai"] = versions.get(str(name))
    return {"cards": out, "max": MAX_RESUMES}


def _require_room(ctx: AppContext) -> int:
    """Сколько листов ещё поместится; нисколько — понятный отказ."""
    slots = [k for k in RESUME_SLOTS if slot_path(ctx, k).is_file()]
    room = MAX_RESUMES - len(slots) - len(_extra_names(ctx))
    if room <= 0:
        raise HTTPException(409, "Уже шесть резюме — уберите лишний лист.")
    return room


# Какие листы собрал ИИ и под какую роль — рядом с самими файлами.
def _versions_file(ctx: AppContext) -> Path:
    return Path(ctx.config["dataFolder"]) / TELEGRAM_FOLDER / ".versions.json"


def _versions(ctx: AppContext) -> dict:
    try:
        data = json.loads(_versions_file(ctx).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _set_version(ctx: AppContext, name: str, meta: dict | None) -> None:
    with _VERSIONS_LOCK:  # две версии собираются одновременно
        data = _versions(ctx)
        data.pop(name, None)
        if meta:
            data[name] = meta
        path = _versions_file(ctx)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8"
        )


def adjacent_roles(ctx: AppContext, kind: str) -> list[dict]:
    """Смежные роли, на которые хватает опыта: по одной на новый лист."""
    room = _require_room(ctx)
    text = slot_text(ctx, kind)
    try:
        roles = studio.adjacent_roles(ctx.llm_api_key, text, min(2, room))
    except Exception as e:  # noqa: BLE001 — покажем понятную ошибку
        raise _llm_error(e) from e
    if not roles:
        raise HTTPException(502, "ИИ не нашёл смежных ролей, попробуйте ещё")
    return roles


def build_version(ctx: AppContext, kind: str, role: str, focus: str) -> dict:
    """Новый лист из того же опыта под другую роль — сразу готовый PDF."""
    _require_room(ctx)
    text = slot_text(ctx, kind)
    try:
        doc, check = studio.resume_for_role(ctx.llm_api_key, text, role, focus)
    except Exception as e:  # noqa: BLE001
        raise _llm_error(e) from e
    try:
        pdf = studio.render_pdf_bytes(studio.render_resume_html(doc))
    except Exception as e:  # noqa: BLE001 — Chrome/печать не сработали
        raise HTTPException(502, f"Не удалось собрать PDF: {e}") from e
    title = re.sub(r"\s*[/\\]\s*", "-", role)  # «AI/LLM» — не папка
    name = _save_extra(ctx, pdf, f"{doc['name'] or 'CV'} — {title}.pdf")
    _set_version(ctx, name, {"role": role, "check": check})
    return {"kind": EXTRA + name, "role": role, "check": check}


def make_main(ctx: AppContext, kind: str) -> str:
    """Запасной лист становится рабочим, прежний рабочий — запасным."""
    if not kind.startswith(EXTRA):
        raise HTTPException(400, "Этот лист уже рабочий")
    path = resume_file(ctx, kind)
    slot = "primary" if looks_russian(slot_text(ctx, kind)) else "linkedin"
    before = slot_info(ctx, slot)
    old = slot_path(ctx, slot).read_bytes() if before["exists"] else b""
    put_resume(ctx, slot, path.read_bytes(), path.name)
    resume_undo.pop(slot, None)  # вернуть прежний — тем же действием
    versions = _versions(ctx)
    renamed = [(path.name, str(slot_info(ctx, slot)["name"]))]
    if path.name != renamed[0][1]:
        path.unlink()
    if old:
        renamed.append((before["name"], _save_extra(ctx, old, before["name"])))
    for was, now in renamed:
        if was != now and was in versions:
            _set_version(ctx, was, None)
            _set_version(ctx, now, versions[was])
    return slot


def delete_extra(ctx: AppContext, kind: str) -> None:
    path = resume_file(ctx, kind)
    path.unlink(missing_ok=True)
    _set_version(ctx, path.name, None)


def add_resume(ctx: AppContext, content: bytes, filename: str) -> str:
    """Кладёт новый файл на его место сам: по языку — в свободный русский
    или английский слот, иначе рядом, отдельным листом."""
    _require_room(ctx)
    free = [k for k in RESUME_SLOTS if not slot_path(ctx, k).is_file()]
    try:
        text = studio.pdf_bytes_text(content)
    except Exception as e:  # noqa: BLE001 — битый PDF
        raise HTTPException(
            400, "PDF не читается — сохраните его заново."
        ) from e
    kind = "primary" if looks_russian(text) else "linkedin"
    if kind in free and text:
        put_resume(ctx, kind, content, filename)
        return kind
    return EXTRA + _save_extra(ctx, content, filename)


def slot_text(ctx: AppContext, kind: str) -> str:
    """Текст PDF с кэшем по mtime — один и тот же файл не читаем дважды."""
    path = resume_file(ctx, kind)
    if not path.is_file():
        raise HTTPException(404, "Резюме не загружено")
    stat = path.stat()
    key = (str(path), stat.st_mtime_ns, stat.st_size)
    if key not in _TEXT_CACHE:
        try:
            _TEXT_CACHE[key] = studio.pdf_text(path)
        except Exception as e:  # noqa: BLE001 — битый PDF
            raise HTTPException(
                400,
                "PDF не читается — сохраните его заново и загрузите ещё раз.",
            ) from e
    return _TEXT_CACHE[key]


def _llm_error(e: Exception) -> HTTPException:
    if isinstance(e, ValueError):
        return HTTPException(400, str(e))
    logger.warning(f"Резюме: ИИ не ответил — {type(e).__name__}: {e}")
    return HTTPException(502, "ИИ не ответил — попробуйте ещё раз")


def roast(ctx: AppContext, kind: str) -> dict:
    text = slot_text(ctx, kind)
    metrics = studio.resume_metrics(text)
    try:
        analysis = studio.roast_resume(ctx.llm_api_key, text)
    except Exception as e:  # noqa: BLE001 — покажем понятную ошибку
        raise _llm_error(e) from e
    return {"kind": kind, "metrics": metrics, "analysis": analysis}


def questions(ctx: AppContext, kind: str) -> dict:
    text = slot_text(ctx, kind)
    try:
        items = studio.questions_for_resume(ctx.llm_api_key, text)
    except Exception as e:  # noqa: BLE001
        raise _llm_error(e) from e
    return {"kind": kind, "questions": items}


def rewrite(
    ctx: AppContext,
    kind: str,
    answers: list[dict] | str = "",
    vacancy: str = "",
) -> dict:
    text = slot_text(ctx, kind)
    try:
        result = studio.rewrite_resume(ctx.llm_api_key, text, answers, vacancy)
    except Exception as e:  # noqa: BLE001
        raise _llm_error(e) from e
    return {"kind": kind, **result}


def _analytics_gaps(ctx: AppContext, text: str = "") -> list[str]:
    """Чего не хватает по истории откликов: сначала пробелы из отказов,
    затем частые пробелы всех откликов — конкретные слова и навыки,
    которых нет в текущем резюме."""
    log = getattr(ctx, "applied_log", None)
    if log is None:
        return []
    find = getattr(log, "find_by_company", None)
    own = set(studio.extract_skills(text))
    if callable(find):
        try:
            entries = find("") or []
        except Exception:  # noqa: BLE001 — журнал может быть ещё не создан
            entries = []
        rejected: Counter[str] = Counter()
        overall: Counter[str] = Counter()
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            state = (
                f"{entry.get('last_known_state') or ''} "
                f"{entry.get('outcome') or ''}"
            ).lower()
            refused = "отказ" in state or "rejected" in state
            for raw in entry.get("gaps") or []:
                gap = str(raw or "").strip()
                if not gap:
                    continue
                for skill in studio.extract_skills(gap):
                    if skill in own:
                        continue
                    overall[skill] += 1
                    if refused:
                        rejected[skill] += 1
        out: list[str] = []
        for skill, _ in rejected.most_common(4):
            if skill not in out:
                out.append(skill)
        for skill, _ in overall.most_common(12):
            if len(out) >= 6:
                break
            if skill not in out:
                out.append(skill)
        if out:
            return out
    try:
        rows = log.most_common_gaps(limit=5)
    except Exception:  # noqa: BLE001 — журнал может быть ещё не создан
        return []
    result: list[str] = []
    for row in rows or []:
        gap = row[0] if isinstance(row, (list, tuple)) and row else row
        gap = str(gap or "").strip()
        if gap:
            result.append(gap)
    return result


def _has_answers(answers: list[dict] | str) -> bool:
    if isinstance(answers, list):
        return any(
            isinstance(item, dict) and str(item.get("answer", "")).strip()
            for item in answers
        )
    return bool(str(answers or "").strip())


def invent(
    ctx: AppContext,
    kind: str,
    mode: str = "auto",
    answers: list[dict] | str = "",
    vacancy: str = "",
    keywords: Any = "",
    issues: Any = "",
    quick_wins: Any = "",
    verdict: str = "",
) -> dict:
    """Режим агента: резюме с правдоподобно придуманными фактами.
    auto — по пробелам аналитики и отказов, manual — по ответам."""
    if mode not in ("auto", "manual"):
        raise HTTPException(400, "Неизвестный режим агента")
    text = slot_text(ctx, kind)
    gaps = _analytics_gaps(ctx, text) if mode == "auto" else []
    if mode == "manual" and not _has_answers(answers):
        raise HTTPException(
            400, "Ответьте на вопросы — агент дополнит резюме по ответам"
        )
    try:
        result = studio.invent_resume(
            ctx.llm_api_key,
            text,
            gaps,
            answers,
            vacancy,
            keywords,
            issues,
            quick_wins,
            verdict,
        )
    except Exception as e:  # noqa: BLE001
        raise _llm_error(e) from e
    return {"kind": kind, "mode": mode, "gaps": gaps, **result}


def _save_extra(ctx: AppContext, pdf: bytes, filename: str) -> str:
    stem = re.sub(r"[^\w\-—() ]+", "_", Path(filename or "resume").stem)
    stem = stem.strip("_ ")[:60] or "resume"
    folder = (ctx.config["dataFolder"] / TELEGRAM_FOLDER).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"{stem}.pdf"
    counter = 2
    while target.exists():
        target = folder / f"{stem} ({counter}).pdf"
        counter += 1
    target.write_bytes(pdf)
    return target.name


def rebuild(
    ctx: AppContext,
    kind: str = "primary",
    doc: dict | None = None,
    text: str = "",
    mode: str = "replace",
    filename: str = "",
) -> dict:
    if mode not in ("download", "replace", "save"):
        raise HTTPException(400, "Неизвестный режим сохранения")
    if mode == "replace":  # отдельный лист не заменяем, а кладём рядом
        check_slot(kind)
    clean = studio.normalize_doc(doc) if doc else None
    if clean is None:
        clean = studio.doc_from_text(text or "")
    if not studio.doc_to_text(clean):
        raise HTTPException(400, "Пустое резюме — нечего собирать")
    if mode == "replace" and not filename:
        filename = str(
            slot_info(ctx, kind).get("name") or f"resume_{kind}.pdf"
        )
    html = studio.render_resume_html(clean)
    try:
        pdf = studio.render_pdf_bytes(html)
    except Exception as e:  # noqa: BLE001 — Chrome/печать не сработали
        raise HTTPException(502, f"Не удалось собрать PDF: {e}") from e
    result: dict = {
        "mode": mode,
        "pdf_base64": base64.b64encode(pdf).decode("ascii"),
        "filename": filename
        or f"resume_{Path(kind.removeprefix(EXTRA)).stem}.pdf",
    }
    if mode == "download":
        if not result["filename"].lower().endswith(".pdf"):
            result["filename"] += ".pdf"
        return result
    if mode == "replace":
        name = result["filename"]
        if not name.lower().endswith(".pdf"):
            name += ".pdf"
        put_resume(ctx, kind, pdf, name)
        result["slot"] = slot_info(ctx, kind)
        result["can_undo"] = True
        result["filename"] = result["slot"].get("name") or name
    else:
        saved = _save_extra(ctx, pdf, result["filename"])
        result["saved"] = {"name": saved, "size": len(pdf)}
        result["filename"] = saved
    return result
