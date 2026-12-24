"""Чаты hh на коде операции reply-chats: запросы и ИИ-ответ — её."""

from __future__ import annotations

import json
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from hh_applicant_tool.operations import apply_vacancies

from backend.platforms.headhunter import (
    analytics,
    candidate_profile,
    interview,
    letters,
    resume_review,
)
from backend.platforms.headhunter.chat_prompt import reply_chats


def _stats(api: Any) -> dict[str, int]:
    """Цифры для карточек по последним откликам (не больше 500)."""
    items = analytics.negotiations(api)
    result = {"today": 0, "week": 0, "invitations": 0}
    for item in items:
        state = (item.get("state") or {}).get("id") or ""
        # hh называет приглашение то invitation, то interview
        result["invitations"] += state.startswith(("invitation", "interview"))
        created = datetime.fromisoformat(item["created_at"])
        now = datetime.now(created.tzinfo)  # сутки по Москве, как у hh
        result["week"] += created > now - timedelta(days=7)
        result["today"] += created.date() == now.date()
    return result


def _operation(tool: Any, config_dir: str) -> Any:
    """Операция, настроенная как для запуска, но без самого автоответа."""

    class Quiet(reply_chats.Operation):
        def reply_chats(self) -> None:
            pass

    argv = ["--config-dir", config_dir, "--use-ai", "reply-chats"]
    op = Quiet()
    op.run(tool, tool._create_parser().parse_args(argv))
    return op


def _bare(tool: Any) -> Any:
    op = reply_chats.Operation()
    op.tool = tool
    return op


_CHAT_URLS_TTL = 24 * 3600


def _read(tool: Any, config_dir: str, call: Callable[[Any], Any]) -> Any:
    """Чтение чатов с запомненным адресом. Без него модуль перед каждым
    запросом грузит две страницы hh, а частые загрузки ведут к капче.
    Не подошёл — узнаём заново. Только для чтения: запрос повторяется."""
    cache = Path(config_dir) / "chat_urls.json"
    try:
        fresh = time.time() - cache.stat().st_mtime < _CHAT_URLS_TTL
        urls = json.loads(cache.read_text(encoding="utf-8")) if fresh else None
    except (OSError, ValueError):
        urls = None
    if urls:
        op = _bare(tool)
        op.chat_url, op.chat_page_url = urls
        try:
            return call(op)
        except Exception:  # noqa: BLE001 — ошибку покажет вторая попытка
            cache.unlink(missing_ok=True)
    op = _bare(tool)
    result = call(op)
    if "chat_page_url" in vars(op):
        cache.write_text(
            json.dumps([op.chat_url, op.chat_page_url]), encoding="utf-8"
        )
    return result


def _vacancy_text(tool: Any, vacancy_id: str) -> str:
    if not vacancy_id:
        return ""
    found = tool.api_client.get(f"/vacancies/{int(vacancy_id)}")
    text = apply_vacancies.strip_tags(found.get("description") or "")
    return f"{found.get('name') or ''}\n{text}"


def _salary(vacancy: dict[str, Any]) -> str:
    """«от 300 000 ₽», пусто — если работодатель не указал."""
    pay = vacancy.get("compensation") or vacancy.get("salary") or {}
    parts = [
        f"{word} {pay[key]:,}".replace(",", " ")
        for word, key in (("от", "from"), ("до", "to"))
        if pay.get(key)
    ]
    if not parts:
        return ""
    code = pay.get("currencyCode") or pay.get("currency") or "RUR"
    return " ".join(parts) + " " + ("₽" if code in ("RUR", "RUB") else code)


def _logo(company: dict[str, Any]) -> str:
    """Логотип работодателя из данных вакансии чата: company.logos —
    список {type, url} с путями вида /employer-logo-round/123.png."""
    urls = {
        x.get("type"): x.get("url") or "" for x in company.get("logos") or []
    }
    url = urls.get("medium") or urls.get("small") or urls.get("ORIGINAL") or ""
    if url.startswith("/"):
        url = "https://img.hhcdn.ru" + url
    return url if url.startswith("https://") else ""


def _list(op: Any, cursor: str) -> dict[str, Any]:
    data = op.get_chats(from_key=cursor or None, refer_url=op.chat_page_url)
    page, resources = data.get("chats") or {}, data.get("resources") or {}
    titles = data.get("chatsDisplayInfo") or {}
    topics = resources.get("negotiation_topics") or {}
    items = []
    for item in page.get("items") or []:
        refs = item.get("resources") or {}
        vacancy = op.get_vacancy(refs, resources) or {}
        title = titles.get(str(item["id"])) or {}
        last = item.get("lastMessage") or {}
        topic = (refs.get("NEGOTIATION_TOPIC") or [None])[0]
        items.append(
            {
                "id": item["id"],
                "title": vacancy.get("name") or title.get("title") or "Чат",
                "company": (vacancy.get("company") or {}).get("name")
                or title.get("subtitle")
                or "",
                "logo": _logo(vacancy.get("company") or {}),
                "salary": _salary(vacancy),
                "vacancy": str((refs.get("VACANCY") or [""])[0]),
                "last": last.get("text") or "",
                "time": last.get("creationTime") or "",
                "mine": str(last.get("participantId"))
                == str(item.get("currentParticipantId")),
                "unread": item.get("unreadCount") or 0,
                "state": (topics.get(topic) or {}).get(
                    "currentApplicantState", ""
                ),
            }
        )
    return {"items": items, "next": page.get("nextFrom") or ""}


def _data(op: Any, chat_id: int) -> dict[str, Any]:
    return op._xhr(
        "GET",
        "/chatik/api/chat_data",
        params={"chatId": chat_id, "do_not_track_session_events": "true"},
        referer_url=op.chat_referer(chat_id),
    )


def _open_chat(op: Any, chat_id: int) -> dict[str, Any]:
    data = _data(op, chat_id)
    chat = data["chat"]
    me = str(chat.get("currentParticipantId"))
    messages = chat["messages"]["items"]
    if messages and chat.get("unreadCount"):
        op.mark_chat_read(chat_id, messages[-1]["id"])
    write = (data.get("chatStates") or {}).get("writeMessageState") or {}
    return {
        "writable": write.get("allowed", True),
        "options": op.get_reply_options(messages[-1]) if messages else [],
        "messages": [
            {
                "text": m.get("text") or "",
                "mine": str(m.get("participantId")) == me,
                "who": (m.get("participantDisplay") or {}).get("name") or "",
                "time": m.get("creationTime") or "",
            }
            for m in messages
            if m.get("text")
        ],
    }


def _draft(op: Any, chat_id: int) -> str:
    """Черновик ответа — тем же get_ai_reply, что и у автоответчика."""
    data = _data(op, chat_id)
    chat, resources = data["chat"], data.get("resources") or {}
    refs = chat.get("resources") or {}
    vacancy = op.get_vacancy(refs, resources)
    resume_id = op.get_resume_id(refs, resources)
    messages = chat["messages"]["items"]
    if not (vacancy and resume_id and messages):
        raise ValueError("Для этого чата черновик не составить")
    last, me = messages[-1], str(chat.get("currentParticipantId"))
    processing = reply_chats.ProcessingChat(
        chat_id=chat_id,
        resume_id=resume_id,
        current_participant_id=me,
        vacancy=vacancy,
        applicant_state="",
        last_message=last,
        last_is_mine=str(last.get("participantId")) == me,
        viewed_by_me=True,
    )
    text = op.get_ai_reply(processing) or ""
    # «прощальный» ответ у модуля значит «выйти из чата», это не сообщение
    return "" if op.is_farewell(text) else text


def run(
    config_dir: str,
    request: dict[str, Any],
    emit: Callable[..., None],
    tool: Any,
) -> None:
    action, chat_id = request["action"], int(request.get("chat_id") or 0)
    result: Any = True
    if action == "list":
        result = _read(
            tool,
            config_dir,
            lambda op: _list(op, request.get("cursor") or ""),
        )
    elif action == "roast":
        resume = tool.api_client.get(f"/resumes/{request['resume_id']}")
        result = resume_review.roast(Path(config_dir), resume)
    elif action in ("questions", "rewrite"):
        resume = tool.api_client.get(f"/resumes/{request['resume_id']}")
        result = (
            resume_review.questions(Path(config_dir), resume)
            if action == "questions"
            else resume_review.rewrite(
                Path(config_dir),
                resume,
                request.get("text") or "",
                _vacancy_text(tool, request.get("vacancy") or ""),
            )
        )
    elif action == "autofill":
        resume = tool.api_client.get(f"/resumes/{request['resume_id']}")
        result = candidate_profile.autofill(Path(config_dir), resume)
    elif action == "preview":
        resume = tool.api_client.get(f"/resumes/{request['resume_id']}")
        vacancy = tool.api_client.get(f"/vacancies/{int(request['text'])}")
        result = letters.preview_letter(
            Path(config_dir), request.get("params") or {}, vacancy, resume
        )
    elif action in ("prep", "quiz", "check"):
        resume = tool.api_client.get(f"/resumes/{request['resume_id']}")
        result = interview.run(
            Path(config_dir),
            action,
            resume,
            _vacancy_text(tool, request.get("vacancy") or ""),
            request.get("text") or "",
        )
    elif action == "report":
        result = analytics.report(analytics.negotiations(tool.api_client))
    elif action == "market":
        resume = tool.api_client.get(f"/resumes/{request['resume_id']}")
        result = analytics.market(
            tool.api_client,
            Path(config_dir),
            resume,
            request.get("text") or "",
        )
    elif action == "stats":
        result = _stats(tool.api_client)
    elif action == "open":
        result = _read(tool, config_dir, lambda op: _open_chat(op, chat_id))
    elif action == "draft":
        result = _draft(_operation(tool, config_dir), chat_id)
    elif action == "send":
        op = _bare(tool)
        op.send_chat_message(
            chat_id, request["text"], refer_url=op.chat_referer(chat_id)
        )
    elif action == "leave":
        op = _bare(tool)
        op.leave_chat(chat_id, refer_url=op.chat_referer(chat_id))
    else:
        raise ValueError("Неизвестное действие")
    tool.save_cookies()
    emit(done=True, result=result)
