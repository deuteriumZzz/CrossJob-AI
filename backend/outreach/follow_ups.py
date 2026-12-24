"""Кому пора напомнить о себе."""

from __future__ import annotations

from datetime import datetime, timedelta

# Без тире и дежурных фраз — по правилам humanizer (anti_ai_rules.py).
FOLLOW_UP_TEXT = (
    "Здравствуйте! Хотел уточнить, актуальна ли ещё вакансия. "
    "Если да, с удовольствием созвонюсь и отвечу на вопросы."
)
FOLLOW_UP_TEXT_EN = (
    "Hello, I'm following up on my previous email. Is the role still open? "
    "If so, I'd be glad to have a short call."
)


def due_follow_ups(
    conversations: list[dict], days: int, now: datetime | None = None
) -> list[dict]:
    """Диалоги, где мы писали, HR ни разу не ответил, последнему
    сообщению больше days дней и напоминания ещё не было."""
    if days <= 0:
        return []
    now = now or datetime.now().astimezone()
    due = []
    for conv in conversations:
        messages = conv.get("messages") or []
        if not messages or conv.get("followed_up"):
            continue
        if any(m["direction"] == "in" for m in messages):
            continue
        last_at = datetime.fromisoformat(messages[-1]["at"])
        if now - last_at >= timedelta(days=days):
            due.append(conv)
    return due


def due_hh_reminders(
    entries: list[dict], days: int, now: datetime | None = None
) -> list[dict]:
    """Отклики HH, на которые работодатель молчит (не просмотрел или
    просмотрел, но не ответил — или статуса нет вовсе) дольше days дней, —
    кандидаты на напоминание в чате.
    Уже напомненные (reminder_sent_at) не повторяются — одно
    напоминание на отклик, не спам."""
    if days <= 0:
        return []
    now = now or datetime.now().astimezone()
    due = []
    for entry in entries:
        if entry.get("reminder_sent_at"):
            continue
        state = entry.get("last_known_state")
        # «Не просмотрен» и «Просмотрен» — работодатель молчит. Отказ,
        # приглашение, архив — не молчание, напоминать не нужно.
        if state not in (None, "", "Не просмотрен", "Просмотрен"):
            continue
        applied_at = entry.get("applied_at")
        if not applied_at:
            continue
        if now - datetime.fromisoformat(applied_at) >= timedelta(days=days):
            due.append(entry)
    return due
