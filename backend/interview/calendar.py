"""Интервью в календарь без входа в Google: файл .ics (RFC 5545), который
открывается одним нажатием в любом календаре (Google, Apple, Outlook).
Дату и время из сообщения HR достаёт LLM ("завтра в 15:00" → точное
время) — если времени в сообщении нет, файл не создаётся."""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone


def _escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


def build_ics(
    start: datetime,
    title: str,
    description: str = "",
    url: str = "",
    duration_minutes: int = 60,
) -> str:
    def fmt(moment: datetime) -> str:
        return moment.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//CrossJob-AI//interview//RU",
        "BEGIN:VEVENT",
        f"UID:{secrets.token_hex(8)}@crossjob-ai",
        f"DTSTAMP:{fmt(datetime.now(timezone.utc))}",
        f"DTSTART:{fmt(start)}",
        f"DTEND:{fmt(start + timedelta(minutes=duration_minutes))}",
        f"SUMMARY:{_escape(title)}",
        f"DESCRIPTION:{_escape(description)}",
    ]
    if url:
        lines.append(f"URL:{url}")
    lines += [
        "BEGIN:VALARM",
        "TRIGGER:-PT30M",
        "ACTION:DISPLAY",
        f"DESCRIPTION:{_escape(title)}",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"
