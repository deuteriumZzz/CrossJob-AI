"""Проверка ответов HR в Telegram и отложенные сообщения."""

from datetime import datetime
from pathlib import Path

from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.config_validator import ConfigValidator
from backend.core.constants import RESUME_PDF
from backend.core.logging import logger
from backend.core.pause import is_paused
from backend.interview.service import prepare_interview
from backend.jobs.applied_log import AppliedLog
from backend.outreach.follow_ups import FOLLOW_UP_TEXT, due_follow_ups
from backend.outreach.reply_answerer import (
    build_preferences_summary,
    generate_reply,
)
from backend.outreach.reply_classifier import CATEGORY_STAGE, classify_reply
from backend.platforms.telegram.client import (
    TelegramSourceClient,
    TelegramStatusClient,
)
from backend.platforms.telegram.gateway import gateway_state
from backend.platforms.telegram.send_queue import (
    flush_pending_telegram_sends,
    pending_telegram_sends,
)
from backend.platforms.telegram.watch_posts import (
    remember_telegram_post_contact,
)


def check_telegram_replies(parameters: dict, llm_api_key: str) -> None:
    """Проверяет личные диалоги, заведённые search_telegram
    (telegram.auto_message), на новые ответы контактов: записывает ответ
    в «Общение», обновляет этап и готовит черновик без автоответа."""
    flush_telegram_scheduled(parameters)
    if gateway_state()["alive"]:
        return  # ответы HR шлюз ловит сам, в момент прихода
    secrets = ConfigValidator.load_yaml(parameters["secretsFile"])
    tg_secrets = secrets.get("telegram") or {}
    api_id = tg_secrets.get("api_id")
    api_hash = tg_secrets.get("api_hash")
    if not api_id or not api_hash:
        return

    output_folder: Path = parameters["outputFileDirectory"]
    conversations = TelegramConversations(
        output_folder / "telegram_conversations.json"
    )
    active_conversations = conversations.all()
    if not active_conversations:
        return

    with TelegramSourceClient(
        int(api_id), api_hash, output_folder / ".telegram_session"
    ) as client:
        for conv in active_conversations:
            contact = conv["contact"]
            try:
                new_messages = client.new_incoming_messages(
                    contact, conv.get("last_incoming_id", 0)
                )
            except Exception as e:
                logger.warning(f"Failed to poll @{contact} on Telegram: {e}")
                continue
            for message in reversed(new_messages):
                text = (message.text or "").strip()
                if not text:
                    continue
                conversations.record_inbound(
                    contact, text, message.id, message.date
                )
                _react_to_hr_reply(parameters, llm_api_key, conv, text)

    _draft_follow_ups(parameters, conversations)


def flush_telegram_scheduled(parameters: dict) -> None:
    """Отложенные сообщения Telegram («Утром, в 10:00» из «Общения»,
    автоотправка), когда шлюза нет: он, если работает, отправляет их сам.
    Зовётся из проверки ответов Telegram и из тикера окна."""
    output_folder: Path = parameters["outputFileDirectory"]
    if gateway_state()["alive"] or is_paused(output_folder):
        return
    now = datetime.now().astimezone()

    def due(entry: dict) -> bool:
        try:
            return datetime.fromisoformat(entry["send_after"]) <= now
        except (KeyError, ValueError):
            return True

    if not any(due(e) for e in pending_telegram_sends(output_folder).values()):
        return
    tg = (
        ConfigValidator.load_yaml(parameters["secretsFile"]).get("telegram")
        or {}
    )
    if not tg.get("api_id") or not tg.get("api_hash"):
        return
    # Без входа в Telegram (вышли кнопкой «Отключить») свежий клиент спросил
    # бы номер в консоли и подвесил поток — сначала проверка без вопросов.
    try:
        with TelegramStatusClient(
            int(tg["api_id"]),
            tg["api_hash"],
            output_folder / ".telegram_session",
        ) as status_client:
            if not status_client.is_authorized():
                return
    except Exception as e:
        logger.warning(f"Отложенные сообщения Telegram ждут: {e}")
        return
    tg_prefs = parameters.get("telegram") or {}
    start, end = tg_prefs.get("active_hours_start"), tg_prefs.get(
        "active_hours_end"
    )
    with _telegram_client(parameters) as client:
        flush_pending_telegram_sends(
            client.send_message,
            output_folder,
            (start, end) if start is not None and end is not None else None,
            send_file_fn=client.send_file,
            on_sent=lambda entry: remember_telegram_post_contact(
                output_folder,
                [{"kind": "telegram", "value": entry["contact"]}],
                entry.get("post") or {"link": entry.get("job_link", "")},
            ),
        )


def _telegram_client(parameters: dict) -> TelegramSourceClient:
    tg = (
        ConfigValidator.load_yaml(parameters["secretsFile"]).get("telegram")
        or {}
    )
    return TelegramSourceClient(
        int(tg["api_id"]),
        tg["api_hash"],
        parameters["outputFileDirectory"] / ".telegram_session",
    )


def _conversation_job(conv: dict, applied_log: AppliedLog) -> dict:
    """Запись applied_log вакансии, по которой завязан диалог (по
    ссылке на пост из первого исходящего сообщения), или {}."""
    job_link = next(
        (m.get("job_link") for m in conv["messages"] if m.get("job_link")),
        "",
    )
    if not job_link:
        return {}
    return next(
        (e for e in applied_log.find_by_company("") if e["link"] == job_link),
        {"link": job_link},
    )


def _react_to_hr_reply(
    parameters: dict, llm_api_key: str, conv: dict, text: str
) -> None:
    """Новый ответ HR в Telegram: разбирает его (интерес/вопрос/отказ),
    ставит этап отклика и метку диалога, на вопрос готовит черновик
    ответа на подтверждение. Без LLM-ключа или при сбое LLM черновик не
    создаётся."""
    contact = conv["contact"]
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    job = _conversation_job(conv, applied_log)
    try:
        category = (
            classify_reply(text, llm_api_key) if llm_api_key else "other"
        )
    except Exception as e:
        logger.warning(f"Не удалось разобрать ответ @{contact}: {e}")
        category = "other"

    TelegramConversations(
        output_folder / "telegram_conversations.json"
    ).set_field(contact, "label", category)
    stage = CATEGORY_STAGE[category]
    if stage and job.get("external_id"):
        applied_log.set_stage(job["source"], job["external_id"], stage)
        if stage == "interview":
            prepare_interview(parameters, llm_api_key, job)

    if category == "question" and llm_api_key:
        try:
            draft = generate_reply(
                parameters["dataFolder"] / RESUME_PDF,
                text,
                job.get("title", ""),
                job.get("company", ""),
                build_preferences_summary(parameters),
                llm_api_key,
            )
            DraftStore(output_folder / HR_DRAFTS_FILE).add(
                contact, draft, "reply", job.get("link", "")
            )
            return
        except Exception as e:
            logger.warning(f"Не удалось подготовить ответ @{contact}: {e}")


def _draft_follow_ups(
    parameters: dict, conversations: TelegramConversations
) -> None:
    """Одно напоминание HR, который не ответил за
    telegram.follow_up_days дней (по умолчанию 7, 0 — выключено), —
    тоже только черновиком на подтверждение."""
    days = int((parameters.get("telegram") or {}).get("follow_up_days", 7))
    output_folder: Path = parameters["outputFileDirectory"]
    drafts = DraftStore(output_folder / HR_DRAFTS_FILE)
    for conv in due_follow_ups(conversations.all(), days):
        contact = conv["contact"]
        job_link = next(
            (m.get("job_link") for m in conv["messages"] if m.get("job_link")),
            "",
        )
        drafts.add(contact, FOLLOW_UP_TEXT, "follow_up", job_link)
        conversations.set_field(contact, "followed_up", True)
