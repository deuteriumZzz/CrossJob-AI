import asyncio
import threading
from datetime import datetime
from pathlib import Path
from typing import Optional, Tuple

# telethon.sync (не просто telethon!) — иначе TelegramClient остаётся
# чисто async, и любой синхронный вызов метода (is_user_authorized(),
# send_message(), sign_in()...) молча возвращает неисполненную
# корутину вместо результата (у .start() есть отдельная встроенная
# self-driving логика, поэтому раньше "работало" только в объёме
# TelegramSourceClient.__enter__). Импорт telethon.sync патчит методы
# класса TelegramClient — но НЕ его __init__ (syncify() пропускает
# приватные имена), поэтому конструктор всё ещё падает без event loop
# в текущем потоке — см. _ensure_event_loop() ниже, вызывается
# отдельно перед каждым TelegramClient(...).
from telethon.sync import TelegramClient
from telethon.tl.custom.message import Message


def _ensure_event_loop() -> None:
    """TelegramClient.__init__ вызывает asyncio.Lock(), а тот —
    asyncio.get_event_loop() напрямую (не через telethon's
    syncify-обёртку, которая пропускает __init__) — в потоке без
    когда-либо заведённого event loop'а (FastAPI-воркер, поток
    демона) это падает с "There is no current event loop". Вызывать
    перед конструированием TelegramClient из любого не главного
    потока."""
    try:
        asyncio.get_event_loop()
    except RuntimeError:
        asyncio.set_event_loop(asyncio.new_event_loop())


# Один файл сессии (SQLite) не рассчитан на параллельный доступ сразу из
# нескольких клиентов — а в вебui это реально происходит: демон может в
# этот момент читать каналы, пока пользователь открывает статус
# подключения или пишет сообщение из чата. Простой process-wide лок
# вместо очереди задач: сериализует все обращения к Telegram ценой
# ожидания при наложении операций друг на друга.
# ponytail: один общий лок на всё вместо очереди/пула соединений —
# апгрейд, если задержки от последовательного доступа станут заметны.
_SESSION_LOCK = threading.Lock()


def normalize_channel(raw: str) -> str:
    """@username, голый username и полная ссылка (https://t.me/username,
    t.me/username) — приводим к тому виду, который принимает Telethon
    (голый username), чтобы в work_preferences.yaml можно было вставлять
    то, что реально скопировано из Telegram."""
    value = raw.strip()
    for prefix in ("https://t.me/", "http://t.me/", "t.me/", "@"):
        if value.lower().startswith(prefix):
            value = value[len(prefix) :]
            break
    return value.split("/")[0].strip()


def message_receipt(message: object) -> Tuple[Optional[int], datetime]:
    """Подтверждение Telethon: тестовые/старые клиенты могут вернуть None."""
    message_id = getattr(message, "id", None)
    sent_at = getattr(message, "date", None)
    return (
        message_id if isinstance(message_id, int) else None,
        (sent_at if isinstance(sent_at, datetime) else datetime.now().astimezone()),
    )


class TelegramSourceClient:
    """Обёртка над сессией Telethon. Первый запуск требует
    интерактивного ввода номера телефона + кода входа (и пароля 2FA,
    если включена) в консоли; файл сессии избавляет от этого при
    следующих запусках."""

    _watcher = None

    def __init__(
        self, api_id: int, api_hash: str, session_path: Path, *, interactive=True
    ):
        session_path.parent.mkdir(parents=True, exist_ok=True)
        _ensure_event_loop()
        self._client = TelegramClient(str(session_path), api_id, api_hash)
        self._interactive = interactive

    def __enter__(self) -> "TelegramSourceClient":
        # Пока работает постоянный шлюз, сессией владеет он — второе
        # подключение той же сессией конфликтует; действия идут через
        # его подключение (см. telegram/watcher.py).
        from src.job_sources.telegram.watcher import active_watcher

        self._watcher = active_watcher()
        if self._watcher is not None:
            return self
        _SESSION_LOCK.acquire()
        # Пока ждали замок, постоянный шлюз мог завершить подключение.
        # В этом случае используем уже открытое соединение вместо
        # второго клиента к тому же SQLite-файлу сессии.
        self._watcher = active_watcher()
        if self._watcher is not None:
            _SESSION_LOCK.release()
            return self
        try:
            if self._interactive:
                self._client.start()
            else:
                self._client.connect()
                if not self._client.is_user_authorized():
                    self._client.disconnect()
                    raise RuntimeError("Telegram session is not authorized")
        except Exception:
            _SESSION_LOCK.release()
            raise
        return self

    def __exit__(self, *exc_info) -> None:
        if self._watcher is not None:
            return
        self._client.disconnect()
        _SESSION_LOCK.release()

    def iter_channel_messages(self, channel: str, limit: int) -> list[Message]:
        if self._watcher is not None:
            return list(
                self._watcher.call(lambda c: c.get_messages(channel, limit=limit))
            )
        return list(self._client.iter_messages(channel, limit=limit))

    def entity_kind(self, username: str) -> Optional[str]:
        """«channel» — канал-рассылка (его посты можно слушать), «group» —
        группа, «person» — человек или бот, «missing» — такого адреса нет;
        None — не удалось узнать (сеть, флуд-лимит), спросить позже."""
        from telethon.errors import (
            UsernameInvalidError,
            UsernameNotOccupiedError,
        )
        from telethon.tl.types import Channel, User

        try:
            if self._watcher is not None:
                entity = self._watcher.call(lambda c: c.get_entity(username))
            else:
                entity = self._client.get_entity(username)
        except (UsernameNotOccupiedError, UsernameInvalidError, ValueError):
            return "missing"
        if isinstance(entity, Channel):
            return "channel" if entity.broadcast else "group"
        if isinstance(entity, User):
            return "person"
        return "missing"

    def send_message(self, contact: str, text: str) -> Message:
        if self._watcher is not None:
            return self._watcher.call(lambda c: c.send_message(contact, text))
        return self._client.send_message(contact, text)

    def send_file(self, contact: str, file_path: Path, caption: str = "") -> Message:
        if self._watcher is not None:
            return self._watcher.call(
                lambda c: c.send_file(contact, str(file_path), caption=caption)
            )
        return self._client.send_file(contact, str(file_path), caption=caption)

    def new_incoming_messages(self, contact: str, min_id: int) -> list[Message]:
        """Сообщения от contact'а после min_id (0 — вся история), новые
        первыми. Личный диалог содержит и наши исходящие, и его
        входящие — оставляем только входящие (m.out is False)."""
        if self._watcher is not None:
            messages = self._watcher.call(
                lambda c: c.get_messages(contact, min_id=min_id, limit=100)
            )
        else:
            messages = self._client.iter_messages(contact, min_id=min_id)
        return [m for m in messages if not m.out]

    def dialog_history(
        self, contact: str, limit: int = 200, before_id: int = 0
    ) -> list[dict]:
        """Личная переписка с contact'ом из самого Telegram, старые
        первыми: и то, что ушло через бота, и написанное вами руками в
        Telegram, — локальный журнал знает только первое."""
        if self._watcher is not None:
            messages = self._watcher.call(
                lambda c: c.get_messages(contact, limit=limit, offset_id=before_id)
            )
        else:
            messages = list(
                self._client.iter_messages(contact, limit=limit, offset_id=before_id)
            )
        return [
            {
                "direction": "out" if m.out else "in",
                "text": m.message or ("📎 файл" if m.media else ""),
                "at": m.date.astimezone().isoformat(),
                "id": m.id,
            }
            for m in reversed(list(messages))
        ]

    def profile_photo(self, contact: str, path: Path) -> bool:
        """Аватарка контакта (маленькая) в path; False — фото нет."""
        if self._watcher is not None:
            got = self._watcher.call(lambda c: c.download_profile_photo(contact, file=str(path), download_big=False))
        else:
            got = self._client.download_profile_photo(contact, file=str(path), download_big=False)
        return bool(got)

    def dialog_summaries(self, relevant_contacts: set[str]) -> list[dict]:
        """Только личные диалоги с контактами вакансий парсера."""
        if self._watcher is not None:
            dialogs = self._watcher.call(lambda c: c.get_dialogs(limit=None))
        else:
            dialogs = self._client.get_dialogs(limit=None)
        relevant = {contact.lower().lstrip("@") for contact in relevant_contacts}
        result = []
        for dialog in dialogs:
            if not getattr(dialog, "is_user", False):
                continue
            username = getattr(dialog.entity, "username", None)
            if not username or username.lower() not in relevant:
                continue
            message = dialog.message
            last = (
                {
                    "direction": "out" if message.out else "in",
                    "text": message.message or ("📎 файл" if message.media else ""),
                    "at": message.date.astimezone().isoformat(),
                    "id": message.id,
                }
                if message is not None
                else None
            )
            result.append(
                {
                    "contact": username,
                    "last_activity_at": last["at"] if last else "",
                    "last_message": last,
                    "message_count": 0,
                    "unread": bool(dialog.unread_count),
                }
            )
        return result

    def delete_dialog(self, contact: str) -> None:
        """Удалить личный диалог лишь у владельца аккаунта."""
        if self._watcher is not None:
            self._watcher.call(lambda c: c.delete_dialog(contact, revoke=False))
        else:
            self._client.delete_dialog(contact, revoke=False)


class TelegramStatusClient:
    """Отдельный тонкий контекст-менеджер для проверки статуса сессии
    без интерактивного логина: connect() (в отличие от start() у
    TelegramSourceClient) ничего не спрашивает в консоли, если сессия
    не авторизована — просто даёт is_user_authorized() вернуть False.
    Нужен отдельным классом, а не флагом на TelegramSourceClient,
    потому что вызывается из вебui-запроса, где интерактивный ввод
    физически негде показать."""

    def __init__(self, api_id: int, api_hash: str, session_path: Path):
        session_path.parent.mkdir(parents=True, exist_ok=True)
        _ensure_event_loop()
        self._client = TelegramClient(str(session_path), api_id, api_hash)

    def __enter__(self) -> "TelegramStatusClient":
        _SESSION_LOCK.acquire()
        self._client.connect()
        return self

    def __exit__(self, *exc_info) -> None:
        self._client.disconnect()
        _SESSION_LOCK.release()

    def is_authorized(self) -> bool:
        return self._client.is_user_authorized()

    def log_out(self) -> bool:
        """Выход из аккаунта (как «Завершить сеанс» в настройках Telegram):
        сеанс закрывается и на сервере, файл сессии удаляет Telethon."""
        return bool(self._client.log_out())


class TelegramLoginSession:
    """Многошаговый вход из вебui вместо интерактивного консольного —
    обычному пользователю неоткуда набрать код в терминале приложения.
    send_code()/submit_code()/submit_password() должны идти на ОДНОМ и
    том же экземпляре между HTTP-запросами (Telethon хранит
    phone_code_hash на самом клиенте) — вызывающий код (вебui) держит
    один такой объект в AppContext, пока пользователь не пройдёт все
    шаги или не отменит.
    ponytail: не берёт _SESSION_LOCK — это одноразовое ручное действие
    пользователя, а не горячий путь; апгрейд, если демон и вход из
    вебui реально столкнутся на одной сессии одновременно."""

    def __init__(self, api_id: int, api_hash: str, session_path: Path):
        session_path.parent.mkdir(parents=True, exist_ok=True)
        _ensure_event_loop()
        self._client = TelegramClient(str(session_path), api_id, api_hash)
        self._phone: str = ""
        self._client.connect()

    def send_code(self, phone: str) -> None:
        self._phone = phone
        self._client.send_code_request(phone)

    def submit_code(self, code: str) -> bool:
        """True — вошли сразу; False — включена 2FA, нужен
        submit_password()."""
        from telethon.errors import SessionPasswordNeededError

        try:
            self._client.sign_in(phone=self._phone, code=code)
            return True
        except SessionPasswordNeededError:
            return False

    def submit_password(self, password: str) -> None:
        self._client.sign_in(password=password)

    def close(self) -> None:
        self._client.disconnect()
