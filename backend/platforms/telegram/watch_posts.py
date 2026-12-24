"""Найденные посты и их контакты."""

from __future__ import annotations

import hashlib
from datetime import datetime
from pathlib import Path
from typing import Optional

from backend.contacts.contact_book import ContactBook
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.file_lock import state_file_lock
from backend.platforms.telegram.contact import normalize_post_contacts


def remember_telegram_post_contact(
    output_folder: Path, contacts: list[dict], post: dict, sent: bool = True
) -> None:
    """Контакты из поста канала — в Базу, одной карточкой.

    Намеренно не на каждый прочитанный пост: @username или email в чужом
    посте ещё не значит, что это HR. Поводы: мы написали (sent=True —
    источник «отклик на пост»), ИИ выбрал email для отклика в проверенной
    вакансии или вы нажали «Не писать компании» (sent=False — «пост в»).
    post["company"] — если компания известна (поиск по расписанию разбирает
    пост ИИ): карточка называется по компании, а не по первому контакту.
    """
    contacts = [
        {"kind": c["kind"], "value": str(c["value"]).strip()}
        for c in contacts
        if str(c.get("value") or "").strip()
        and c.get("kind") in {"telegram", "email", "linkedin"}
    ]
    dismissed = TelegramConversations(
        output_folder / "telegram_conversations.json"
    )
    contacts = [
        contact
        for contact in contacts
        if contact["kind"] != "telegram"
        or not dismissed.is_dismissed(contact["value"])
    ]
    if not contacts:
        return
    channel = str(post.get("channel") or "").lstrip("@")
    link = str(post.get("link") or "")
    text = str(post.get("text") or "")
    title = str(post.get("title") or (text.splitlines()[0] if text else ""))
    source = ("отклик на пост в " if sent else "пост в ") + (
        f"@{channel}" if channel else "Telegram"
    )
    ContactBook(output_folder).add(
        str(post.get("company") or ""),
        [{**c, "source": source, "source_url": link} for c in contacts],
        vacancy=(
            {
                "title": title[:120],
                "link": link,
                "source": "telegram",
                "text": text[:4000],
            }
            if link
            else None
        ),
    )


# --- Кнопки под вакансией: посты, резюме и письма для Telegram ----------

WATCH_POSTS_FILE = ".watch_posts.json"


def save_watch_post(output_folder: Path, post: dict) -> str:
    """Запоминает пост парсера для «Общения» — id короткий и стабильный."""
    import json

    post_id = hashlib.sha1(post["link"].encode("utf-8")).hexdigest()[:10]
    path = output_folder / WATCH_POSTS_FILE
    # Под замком: посты доставляются параллельно (run_in_executor, досмотр
    # истории каналов) — два write_text разом склеивали файл, следующее
    # чтение падало в {} и старые посты терялись.
    with state_file_lock(path):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        # Поверх прежней записи: шлюз пересохраняет пост, уже записанный в
        # _handle_post, — статус из чата приложения и found_at не теряются.
        previous = data.get(post_id, {})
        fresh_contacts = (
            post.get("contacts") or []
            if "contacts" in post
            else previous.get("contacts") or []
        )
        manual_contacts = [
            contact
            for contact in previous.get("contacts") or []
            if isinstance(contact, dict) and contact.get("source") == "manual"
        ]
        manual_by_key = {
            (
                contact.get("kind"),
                str(contact.get("value", "")).lower(),
            ): contact
            for contact in manual_contacts
        }
        merged_contacts = [
            manual_by_key.get(
                (contact.get("kind"), str(contact.get("value", "")).lower()),
                contact,
            )
            for contact in fresh_contacts
        ]
        seen_contacts = {
            (contact.get("kind"), str(contact.get("value", "")).lower())
            for contact in merged_contacts
        }
        merged_contacts.extend(
            contact
            for key, contact in manual_by_key.items()
            if key not in seen_contacts
        )
        saved = {
            "found_at": datetime.now()
            .astimezone()
            .isoformat(timespec="seconds"),
            **previous,
            **post,
            "contacts": merged_contacts,
        }
        if previous.get("status") == "removed":
            saved["status"] = "removed"
        data[post_id] = saved
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return post_id


def get_watch_post(output_folder: Path, post_id: str) -> Optional[dict]:
    return list_watch_posts(output_folder).get(post_id)


_POSTS_CACHE: dict[Path, tuple[tuple[int, int], dict[str, dict]]] = {}


def list_watch_posts(output_folder: Path) -> dict[str, dict]:
    """Посты парсера с разобранными контактами. Разбор контактов — регулярки
    по каждому посту (~0,5 с на все), а читают список несколько запросов
    подряд: держим разобранное, пока файл не изменился. Наружу — копии постов.
    """
    import json

    path = output_folder / WATCH_POSTS_FILE
    try:
        st = path.stat()
        stamp = (st.st_mtime_ns, st.st_size)
        hit = _POSTS_CACHE.get(path)
        if not hit or hit[0] != stamp:
            with state_file_lock(path):
                posts = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(posts, dict):
                return {}
            hit = (
                stamp,
                {
                    post_id: normalize_post_contacts(post)
                    for post_id, post in posts.items()
                    if isinstance(post, dict)
                },
            )
            _POSTS_CACHE[path] = hit
        return {post_id: dict(post) for post_id, post in hit[1].items()}
    except (OSError, ValueError):
        return {}


def update_watch_post(
    output_folder: Path, post_id: str, **fields
) -> Optional[dict]:
    """Статус поста для чата в приложении: new / sent / later / hidden /
    blocked (+ contact, send_after). None — поста нет (вытеснен лимитом)."""
    import json

    path = output_folder / WATCH_POSTS_FILE
    with state_file_lock(path):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if post_id not in data:
            return None
        data[post_id].update(fields)
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data[post_id]


def block_post_contacts(
    output_folder: Path, contacts: list[dict], post: dict
) -> bool:
    """«Не писать компании»: карточка в Базе с пометкой «не писать», из
    рассылок выпадает. True — нашлась хотя бы одна карточка."""
    if post:
        # Контакты постов в Базу до отправки не попадают — «не писать»
        # единственный повод завести карточку без письма.
        remember_telegram_post_contact(
            output_folder, contacts, post, sent=False
        )
    book = ContactBook(output_folder)
    keys = sorted({k for c in contacts for k in book.keys_with(c["value"])})
    book.update(keys, do_not_contact=True)
    return bool(keys)
