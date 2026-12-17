"""Чаты hh на коде операции reply-chats: запросы и ИИ-ответ — её."""

from __future__ import annotations

from typing import Any, Callable

from hh_applicant_tool.operations import reply_chats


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
    return op.get_ai_reply(processing) or ""


def run(
    config_dir: str,
    request: dict[str, Any],
    emit: Callable[..., None],
    tool: Any,
) -> None:
    action, chat_id = request["action"], int(request.get("chat_id") or 0)
    result: Any = True
    if action == "list":
        result = _list(_bare(tool), request.get("cursor") or "")
    elif action == "open":
        result = _open_chat(_bare(tool), chat_id)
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
