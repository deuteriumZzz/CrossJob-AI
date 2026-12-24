"""Письма HR с вашей почты (Gmail): отправка через SMTP и проверка
ответов через IMAP — стандартной библиотекой, без новых зависимостей.
Нужен пароль приложения Google (https://myaccount.google.com/apppasswords)
в secrets.yaml: email: {address: ..., app_password: ...} — его вводит
сам пользователь, бот пароль не запрашивает и никуда не передаёт.
Идеи лимита/напоминания в той же ветке/проверки ответа — из
codesarthak/prospector (MIT)."""

from __future__ import annotations

import imaplib
import smtplib
from datetime import datetime, timedelta
from email.message import EmailMessage
from email.utils import make_msgid
from pathlib import Path

SMTP_HOST, SMTP_PORT = "smtp.gmail.com", 465
IMAP_HOST = "imap.gmail.com"


def build_message(
    sender: str,
    to: str,
    subject: str,
    body: str,
    attachment: Path | None = None,
    in_reply_to: str = "",
) -> EmailMessage:
    message = EmailMessage()
    message["From"] = sender
    message["To"] = to
    message["Subject"] = subject
    message["Message-ID"] = make_msgid()
    if in_reply_to:
        # Напоминание уходит в ту же ветку — у HR это одна переписка.
        message["In-Reply-To"] = in_reply_to
        message["References"] = in_reply_to
    message.set_content(body)
    if attachment is not None and attachment.exists():
        message.add_attachment(
            attachment.read_bytes(),
            maintype="application",
            subtype="pdf",
            filename=attachment.name,
        )
    return message


# Gmail недоступен из сети (VPN режет почтовые порты, обрыв связи) — письмо
# не виновато: остаётся черновиком до следующей попытки, а не «ошибкой».
_NETWORK_ERRORS = (
    "EOF occurred in violation of protocol",
    "Connection reset by peer",
    "Connection unexpectedly closed",
    "Network is unreachable",
    "timed out",
)
GMAIL_UNREACHABLE_HINT = (
    "Gmail недоступен из этой сети — похоже, VPN блокирует почту "
    "(smtp.gmail.com:465). Отключите VPN или смените его сервер."
)


def is_network_error(text: str) -> bool:
    return any(marker in text for marker in _NETWORK_ERRORS)


def check_login(credentials: dict) -> dict[str, str]:
    """Проверка без письма: вход на сервер отправки (SMTP) и в ящик (IMAP).
    Возвращает {"smtp": "", "imap": ""} — пустая строка значит «вошли»,
    иначе вид ошибки: auth (не принял пароль), imap_off, net."""
    out = {}
    for step in ("smtp", "imap"):
        try:
            if step == "smtp":
                with smtplib.SMTP_SSL(
                    SMTP_HOST, SMTP_PORT, timeout=20
                ) as smtp:
                    smtp.login(
                        credentials["address"], credentials["app_password"]
                    )
            else:
                with imaplib.IMAP4_SSL(IMAP_HOST, timeout=20) as imap:
                    imap.login(
                        credentials["address"], credentials["app_password"]
                    )
                    imap.select("INBOX", readonly=True)
            out[step] = ""
        except smtplib.SMTPAuthenticationError:
            out[step] = "auth"
        except imaplib.IMAP4.error as e:
            text = str(e).lower()
            out[step] = (
                "imap_off"
                if "imap" in text and ("disabled" in text or "enable" in text)
                else "auth"
            )
        except OSError:
            out[step] = "net"
    return out


def send_email(credentials: dict, message: EmailMessage) -> str:
    """Отправляет письмо, возвращает его Message-ID (для напоминания)."""
    with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=30) as smtp:
        smtp.login(credentials["address"], credentials["app_password"])
        smtp.send_message(message)
    return message["Message-ID"]


def senders_replied(
    credentials: dict, addresses: list[str], days: int = 60
) -> set[str]:
    """Кто из addresses написал нам за последние days дней (только
    чтение ящика, письма не помечаются прочитанными)."""
    if not addresses:
        return set()
    since = (datetime.now() - timedelta(days=days)).strftime("%d-%b-%Y")
    replied = set()
    with imaplib.IMAP4_SSL(IMAP_HOST) as imap:
        imap.login(credentials["address"], credentials["app_password"])
        imap.select("INBOX", readonly=True)
        for address in addresses:
            status, data = imap.search(
                None, f'(FROM "{address}" SINCE {since})'
            )
            if status == "OK" and data and data[0].split():
                replied.add(address)
    return replied


def reply_texts(
    credentials: dict, addresses: list[str], days: int = 60
) -> dict[str, str]:
    """Текст последнего письма от каждого из addresses, кто написал за
    days дней — только чтение, отдельный проход IMAP от
    senders_replied() (та лишь считает, этой нужен текст). Используется
    для автоопределения "не пишите нам больше" в
    main._check_contact_book_mail, не для полноценного чтения почты —
    поэтому только последнее письмо и обрезка до 2000 символов."""
    if not addresses:
        return {}
    since = (datetime.now() - timedelta(days=days)).strftime("%d-%b-%Y")
    texts: dict[str, str] = {}
    with imaplib.IMAP4_SSL(IMAP_HOST) as imap:
        imap.login(credentials["address"], credentials["app_password"])
        imap.select("INBOX", readonly=True)
        for address in addresses:
            status, data = imap.search(
                None, f'(FROM "{address}" SINCE {since})'
            )
            if status != "OK" or not data or not data[0]:
                continue
            last_num = data[0].split()[-1]
            status, parts = imap.fetch(last_num, "(BODY.PEEK[TEXT])")
            if status != "OK":
                continue
            body = b"".join(
                p[1] for p in parts if isinstance(p, tuple)
            ).decode("utf-8", "ignore")
            texts[address] = body[:2000]
    return texts


def bounced_addresses(
    credentials: dict, addresses: list[str], days: int = 30
) -> set[str]:
    """Какие из addresses вернулись с ошибкой доставки: ищем в ящике
    письма от mailer-daemon/postmaster и адрес внутри их текста."""
    if not addresses:
        return set()
    since = (datetime.now() - timedelta(days=days)).strftime("%d-%b-%Y")
    wanted = {a.lower() for a in addresses}
    bounced: set[str] = set()
    with imaplib.IMAP4_SSL(IMAP_HOST) as imap:
        imap.login(credentials["address"], credentials["app_password"])
        imap.select("INBOX", readonly=True)
        for sender in ("mailer-daemon", "postmaster"):
            status, data = imap.search(
                None, f'(FROM "{sender}" SINCE {since})'
            )
            if status != "OK" or not data or not data[0]:
                continue
            for num in data[0].split()[-200:]:
                status, parts = imap.fetch(num, "(BODY.PEEK[TEXT])")
                if status != "OK":
                    continue
                body = (
                    b"".join(p[1] for p in parts if isinstance(p, tuple))
                    .decode("utf-8", "ignore")
                    .lower()
                )
                bounced |= {a for a in wanted if a in body}
    return bounced
