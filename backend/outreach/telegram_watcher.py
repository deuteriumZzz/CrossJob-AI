"""Слежение за Telegram-каналами: новые посты, черновики, ответы HR."""

from __future__ import annotations

import asyncio
import threading
import time
from collections import OrderedDict
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Coroutine, Optional

from backend.contacts.contact_book import ContactBook, contacts_from_text
from backend.contacts.telegram_conversations import TelegramConversations
from backend.core.language import looks_russian as _looks_russian
from backend.core.logging import logger
from backend.core.pause import is_paused
from backend.jobs.filters import levels, work_formats
from backend.jobs.preferences import effective_list
from backend.outreach.message_writer import generate_first_message
from backend.platforms.telegram.channel_progress import (
    load_backfilled_channels,
    load_last_post_ids,
    mark_channel_backfilled,
    remember_last_post_id,
)
from backend.platforms.telegram.client import _SESSION_LOCK, normalize_channel
from backend.platforms.telegram.contact import post_recipient_options
from backend.platforms.telegram.gateway import (
    clear_active_watcher,
    may_send,
    set_active_watcher,
)
from backend.platforms.telegram.night_posts import (
    night_hold,
    queue_night_post,
    take_night_posts,
)
from backend.platforms.telegram.post_filter import (
    check_post_with_llm,
    default_keywords,
    match_keywords,
    post_fingerprint,
)
from backend.platforms.telegram.send_queue import (
    cancel_telegram_send,
    flush_pending_telegram_sends,
    pending_telegram_sends,
    queue_telegram_send,
)
from backend.platforms.telegram.source import passes_telegram_filters
from backend.platforms.telegram.watch_posts import (
    get_watch_post,
    list_watch_posts,
    remember_telegram_post_contact,
    save_watch_post,
    update_watch_post,
)
from backend.resume.routing import resolve_resume

RECONNECT_DELAY_SECONDS = 30
_SEEN_LIMIT = 3000
# ИИ не ответил на проверку поста — повторяем раз в 10 минут, до суток.
# ponytail: очередь в памяти, перезапуск приложения её теряет
RECHECK_SECONDS = 600
RECHECK_TIMES = 144


_UNVERIFIED_MARK = " · ⚠️ не проверено ИИ"


class TelegramWatcher(threading.Thread):
    def __init__(
        self,
        api_id: int,
        api_hash: str,
        session_path: Path,
        channels: list[str],
        keywords: list[str],
        stop_words: list[str],
        forward_to: str,
        parameters: dict,
        llm_api_key: str = "",
    ):
        super().__init__(name="telegram-watcher", daemon=True)
        self.llm_api_key = llm_api_key
        self.api_id, self.api_hash = api_id, api_hash
        self.session_path = session_path
        self.channels = [normalize_channel(c) for c in channels if c.strip()]
        self.keywords, self.stop_words = keywords, stop_words
        self.forward_to = forward_to or "me"
        self.parameters = parameters
        self.output_folder: Path = parameters["outputFileDirectory"]
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self.client: Any = None
        self.connected = False
        self.last_post_at: Optional[float] = None
        self.matched_count = 0
        self._settings_task: Optional[asyncio.Task] = None
        self._stopping = threading.Event()
        self._seen: OrderedDict[str, None] = OrderedDict()
        self._rechecks: set[asyncio.Task] = set()
        self._backfills_in_progress: set[str] = set()
        self._channel_names_by_chat_id: dict[int, str] = {}
        self._last_deleted_reconcile_at = 0.0
        self._reconcile_in_progress: set[str] = set()
        self._polls_in_progress: set[str] = set()
        # Закрытый/забанивший канал (@jobstash) иначе давал WARNING на
        # каждой переподписке, ~400 раз за двое суток; до перезапуска
        # больше не сверяем.
        self._unreadable_channels: set[str] = set()

    # --- запуск/остановка -------------------------------------------

    def _seed_seen(self) -> None:
        """Виденное хранится не только в памяти: после каждого перезапуска
        досмотр истории заново присылал одну вакансию из p_rabota,
        job_python и rabotapython (13 повторов с идентичным текстом на 310
        сохранённых постов). Дедуп по одной почте не годится — у Альфа-Банка
        и Альвенты одна почта у разных вакансий."""
        for post in list_watch_posts(self.output_folder).values():
            if post.get("text"):
                self._seen[post_fingerprint(post["text"])] = None
        while len(self._seen) > _SEEN_LIMIT:
            self._seen.popitem(last=False)

    def run(self) -> None:
        from telethon import TelegramClient

        self._seed_seen()
        self.loop = asyncio.new_event_loop()
        asyncio.set_event_loop(self.loop)
        self.client = TelegramClient(
            str(self.session_path), self.api_id, self.api_hash, loop=self.loop
        )
        set_active_watcher(self)
        threading.Thread(
            target=self._periodic_forever,
            name="telegram-parser-ticker",
            daemon=True,
        ).start()
        try:
            while not self._stopping.is_set():
                try:
                    self.loop.run_until_complete(self._serve())
                except Exception as e:
                    logger.warning(
                        f"Telegram-шлюз: обрыв ({e}), переподключаюсь…"
                    )
                self.connected = False
                if self._stopping.wait(RECONNECT_DELAY_SECONDS):
                    break
        finally:
            self.connected = False
            clear_active_watcher(self)
            logger.info("Telegram-шлюз остановлен.")

    def stop(self) -> None:
        self._stopping.set()
        if self.loop is not None and self.client is not None:
            self.loop.call_soon_threadsafe(
                lambda: asyncio.ensure_future(self.client.disconnect())
            )

    def update_llm_vacancy_filter(self, enabled: bool) -> None:
        """Применить LLM-фильтр к новым постам без перезапуска шлюза."""
        telegram = self.parameters.get("telegram") or {}
        self.parameters = {
            **self.parameters,
            "telegram": {
                **telegram,
                "llm_vacancy_filter": enabled,
            },
        }

    def update_role_filter(
        self,
        target_roles: Optional[list[str]] = None,
        role_bonus: Optional[str] = None,
        allowed_formats: Optional[list[str]] = None,
    ) -> None:
        """Apply role matching criteria to new Telegram posts immediately."""
        telegram = self.parameters.get("telegram") or {}
        updated_telegram = dict(telegram)
        if role_bonus is not None:
            updated_telegram["role_bonus"] = role_bonus
        updated_parameters = {**self.parameters, "telegram": updated_telegram}
        if target_roles is not None:
            updated_parameters["positions"] = list(target_roles)
        if allowed_formats is not None:
            updated_parameters.update(
                {
                    name: name in allowed_formats
                    for name in ("remote", "hybrid", "onsite")
                }
            )
        self.parameters = updated_parameters

    def _periodic_forever(self) -> None:
        """Фоновая очередь парсера: отложенная автоотправка HR и утренняя
        доставка ночных вакансий без Telegram-бота."""
        while not self._stopping.is_set():
            try:
                self._flush_pending_sends()
            except Exception as e:
                logger.warning(f"Telegram-парсер: очередь отправки: {e}")
            try:
                self._deliver_night_posts()
            except Exception as e:
                logger.warning(f"Telegram-парсер: ночные вакансии: {e}")
            self._stopping.wait(15)

    def _flush_pending_sends(self) -> None:
        if is_paused(self.output_folder) or not may_send("queue"):
            return  # пауза или ничего не запущено — очередь ждёт
        tg_prefs = self.parameters.get("telegram") or {}
        start, end = tg_prefs.get("active_hours_start"), tg_prefs.get(
            "active_hours_end"
        )
        active_hours = (
            (start, end) if start is not None and end is not None else None
        )
        flush_pending_telegram_sends(
            lambda contact, text: self.call(
                lambda c: c.send_message(contact, text)
            ),
            self.output_folder,
            active_hours,
            send_file_fn=lambda contact, path: self.call(
                lambda c: c.send_file(contact, path)
            ),
            on_sent=lambda entry: remember_telegram_post_contact(
                self.output_folder,
                [{"kind": "telegram", "value": entry["contact"]}],
                entry.get("post") or {"link": entry.get("job_link", "")},
            ),
        )

    def call(
        self,
        factory: Callable[[Any], Coroutine[Any, Any, Any]],
        timeout: float = 60,
    ) -> Any:
        """Выполнить действие через подключение шлюза из другого потока.
        factory вызывается уже внутри loop шлюза: telethon.sync (его
        импортирует telegram/client.py) делает методы клиента синхронными
        вне запущенного loop — вызванный здесь же, в потоке вызывающего,
        c.get_entity() сразу шёл в чужой loop и падал «The asyncio event
        loop must not change after connection» (8.10)."""
        assert self.loop is not None, "шлюз ещё не запущен"

        async def run() -> Any:
            return await factory(self.client)

        future = asyncio.run_coroutine_threadsafe(run(), self.loop)
        return future.result(timeout)

    # --- работа ---------------------------------------------------------

    async def _serve(self) -> None:
        from telethon import events

        # active_watcher() отдаёт вызовы через шлюз, только когда
        # self.connected уже True — а до этого момента (connect() +
        # подписка на десятки каналов, реально видено вживую до минуты)
        # сам шлюз пишет в тот же файл сессии SQLite, ничем не
        # защищённый. TelegramSourceClient.__enter__() в этом окне не
        # знает про шлюз и открывает вторую конкурентную сессию —
        # "database is locked". Держим тот же _SESSION_LOCK, что уже
        # сериализует остальные обращения к Telegram, на всё время
        # подключения — конкурирующий вызов подождёт вместо падения.
        _SESSION_LOCK.acquire()
        try:
            await self.client.connect()
            # _serve повторяется при переподключении — без снятия старых
            # обработчиков каждый пост приходил бы по несколько раз.
            self.client.remove_event_handler(self._on_channel_post)
            self.client.remove_event_handler(self._on_channel_deleted)
            self.client.remove_event_handler(self._on_private_message)
            if not await self.client.is_user_authorized():
                logger.error(
                    "Telegram-шлюз: сессия не авторизована — войдите во "
                    "вкладке «Общение → Telegram»."
                )
                self._stopping.set()
                return
            await self._subscribe()
            self.client.add_event_handler(
                self._on_channel_deleted, events.MessageDeleted()
            )
            self.client.add_event_handler(
                self._on_private_message,
                events.NewMessage(incoming=True, func=lambda e: e.is_private),
            )
            self.connected = True
        finally:
            _SESSION_LOCK.release()
        if self._settings_task is not None:
            self._settings_task.cancel()
        self._settings_task = asyncio.ensure_future(self._watch_settings())
        await self.client.run_until_disconnected()

    async def _subscribe(self) -> None:
        """Слушаем self.channels. Новые посты Telegram присылает только из
        каналов, где аккаунт состоит, — поэтому в новые каналы вступаем.
        Канал, который видим впервые, — досматриваем его историю за
        последние N дней (см. _backfill_channel): вакансия могла быть
        опубликована до того, как канал добавили, и всё ещё быть открыта."""
        from telethon import events, utils
        from telethon.tl.functions.channels import JoinChannelRequest

        backfilled = load_backfilled_channels(self.output_folder)
        chats = []
        self._channel_names_by_chat_id = {}
        reconcile_deleted = (
            time.monotonic() - self._last_deleted_reconcile_at > 300
        )
        for channel in self.channels:
            try:
                entity = await self.client.get_entity(channel)
                if getattr(entity, "left", False):
                    await self.client(JoinChannelRequest(entity))
                    logger.info(
                        f"Telegram-шлюз: вступил в @{channel}, чтобы "
                        "получать посты"
                    )
                chats.append(entity)
                try:
                    chat_id = utils.get_peer_id(entity)
                except (TypeError, ValueError):
                    chat_id = None
                if chat_id is not None:
                    self._channel_names_by_chat_id[chat_id] = channel
                if (
                    reconcile_deleted
                    and channel not in self._reconcile_in_progress
                    and channel not in self._unreadable_channels
                ):
                    self._reconcile_in_progress.add(channel)
                    asyncio.ensure_future(
                        self._reconcile_channel_deletions(entity, channel)
                    )
                if (
                    channel not in backfilled
                    and channel not in self._backfills_in_progress
                ):
                    self._backfills_in_progress.add(channel)
                    asyncio.ensure_future(
                        self._backfill_channel(entity, channel)
                    )
                elif (
                    channel in backfilled
                    and channel not in self._polls_in_progress
                    and channel not in self._unreadable_channels
                ):
                    self._polls_in_progress.add(channel)
                    asyncio.ensure_future(
                        self._poll_missed_posts(entity, channel)
                    )
            except Exception as e:
                logger.warning(
                    f"Telegram-шлюз: канал @{channel} недоступен: {e}"
                )
        self.client.remove_event_handler(self._on_channel_post)
        self.client.add_event_handler(
            self._on_channel_post, events.NewMessage(chats=chats)
        )
        if reconcile_deleted:
            self._last_deleted_reconcile_at = time.monotonic()
        logger.info(
            f"Telegram-шлюз: слушаю {len(chats)} каналов, слова: "
            f"{', '.join(self.keywords) or '—'}"
        )

    async def _backfill_channel(self, entity, channel: str) -> None:
        days = (self.parameters.get("telegram") or {}).get(
            "channel_backfill_days", 14
        )
        try:
            if not days:
                return
            from datetime import datetime, timedelta, timezone

            since = datetime.now(timezone.utc) - timedelta(days=days)
            found = 0
            async for message in self.client.iter_messages(entity, limit=300):
                if message.date is not None and message.date < since:
                    break
                await self._handle_post(channel, message)
                found += 1
        except Exception as e:
            logger.warning(
                f"Telegram-шлюз: не удалось досмотреть историю @{channel} "
                f"за {days} дн.: {e}"
            )
            return
        finally:
            self._backfills_in_progress.discard(channel)
        mark_channel_backfilled(self.output_folder, channel)
        logger.info(
            f"Telegram-шлюз: досмотрел @{channel} за {days} дн. "
            f"({found} постов проверено)"
        )

    async def _poll_missed_posts(self, entity, channel: str) -> None:
        """Telegram не гарантирует NewMessage по каждому посту: при
        десятках каналов и переподключениях живые обновления из спокойных
        каналов теряются (вживую: @p_rabota — 1 из ~15 вакансий за две
        недели, при этом 53 поста из сверхактивного @jobstash). Поэтому
        при каждой переподписке (~5 мин) дочитываем посты новее
        последнего обработанного id — заодно и вышедшие, пока приложение
        было выключено."""
        try:
            last_id = load_last_post_ids(self.output_folder).get(channel)
            if last_id is None:
                # Первый раз: историю уже досмотрел _backfill_channel,
                # просто запоминаем, откуда считать дальше.
                latest = await self.client.get_messages(entity, limit=1)
                if latest:
                    remember_last_post_id(
                        self.output_folder, channel, latest[0].id
                    )
                return
            missed = [
                m
                async for m in self.client.iter_messages(
                    entity, min_id=last_id, limit=MISSED_POSTS_LIMIT
                )
            ]
            for message in reversed(missed):
                await self._handle_post(channel, message)
            if missed:
                logger.info(
                    f"Telegram-шлюз: @{channel} — дочитал {len(missed)} "
                    "пропущенных постов"
                )
        except Exception as e:
            logger.warning(
                f"Telegram-шлюз: не удалось дочитать @{channel}: {e}"
            )
        finally:
            self._polls_in_progress.discard(channel)

    async def _watch_settings(self) -> None:
        """Каналы, ключевые и стоп-слова меняются в дашборде на ходу —
        раз в минуту перечитываем work_preferences.yaml, без перезапуска."""
        import yaml

        while self.client.is_connected():
            await asyncio.sleep(60)
            try:
                prefs = (
                    yaml.safe_load(
                        (
                            Path(self.parameters["dataFolder"])
                            / "work_preferences.yaml"
                        ).read_text(encoding="utf-8")
                    )
                    or {}
                )
            except (OSError, KeyError, yaml.YAMLError):
                continue
            telegram = prefs.get("telegram") or {}
            if "llm_vacancy_filter" in telegram:
                self.update_llm_vacancy_filter(
                    bool(telegram["llm_vacancy_filter"])
                )
            self.parameters = {
                **self.parameters,
                **{
                    name: list(prefs.get(name) or [])
                    for name in (
                        "positions",
                        "locations",
                        "levels",
                        "company_blacklist",
                        "title_blacklist",
                        "location_blacklist",
                    )
                },
                **{
                    name: bool(prefs.get(name))
                    for name in (
                        "remote",
                        "hybrid",
                        "onsite",
                        "only_with_salary",
                    )
                },
                "telegram": {
                    **(self.parameters.get("telegram") or {}),
                    # «—» в часах активности убирает ключ из файла
                    "active_hours_start": None,
                    "active_hours_end": None,
                    **telegram,
                },
                "resume_routing": dict(prefs.get("resume_routing") or {}),
            }
            self.keywords = telegram.get("watch_keywords") or default_keywords(
                telegram.get("positions") or prefs.get("positions") or []
            )
            self.stop_words = telegram.get("watch_stop_words") or []
            channels = [
                normalize_channel(c)
                for c in telegram.get("channels") or []
                if str(c).strip()
            ]
            if channels and channels != self.channels:
                self.channels = channels
                await self._subscribe()
            elif (
                self.channels
                and time.monotonic() - self._last_deleted_reconcile_at > 300
            ):
                await self._subscribe()

    async def _on_channel_post(self, event) -> None:
        self.last_post_at = time.time()
        chat = await event.get_chat()
        channel = (
            getattr(chat, "username", None)
            or self._channel_names_by_chat_id.get(event.chat_id)
            or str(event.chat_id)
        )
        await self._handle_post(channel, event.message)

    async def _on_channel_deleted(self, event) -> None:
        """Убрать из интерфейса пост, удалённый в подключённом канале."""
        channel = self._channel_names_by_chat_id.get(event.chat_id)
        if channel is None:
            return  # у личных чатов Telegram не всегда сообщает chat_id
        deleted = set(event.deleted_ids)
        for post_id, post in list_watch_posts(self.output_folder).items():
            if normalize_channel(post.get("channel", "")).lower() != (
                normalize_channel(channel).lower()
            ):
                continue
            try:
                message_id = int(post["link"].rstrip("/").rsplit("/", 1)[-1])
            except (KeyError, ValueError):
                continue
            if message_id in deleted:
                if post.get("send_id"):
                    cancel_telegram_send(self.output_folder, post["send_id"])
                update_watch_post(
                    self.output_folder,
                    post_id,
                    status="source_deleted",
                    deleted_at=datetime.now().astimezone().isoformat(),
                )

    async def _reconcile_channel_deletions(self, entity, channel: str) -> None:
        """Сверить старые сохранённые посты после простоя шлюза."""
        try:
            by_message_id: dict[int, str] = {}
            for post_id, post in list_watch_posts(self.output_folder).items():
                if (
                    normalize_channel(post.get("channel", "")).lower()
                    != normalize_channel(channel).lower()
                ):
                    continue
                if post.get("status") == "source_deleted":
                    continue
                try:
                    message_id = int(
                        post["link"].rstrip("/").rsplit("/", 1)[-1]
                    )
                except (KeyError, ValueError):
                    continue
                by_message_id[message_id] = post_id
            ids = list(by_message_id)
            for start in range(0, len(ids), 100):
                batch = ids[start : start + 100]
                try:
                    messages = await self.client.get_messages(
                        entity, ids=batch
                    )
                except Exception as exc:
                    self._unreadable_channels.add(channel)
                    logger.warning(
                        f"Не удалось сверить посты @{channel} с "
                        f"Telegram (больше не пробую до перезапуска): {exc}"
                    )
                    return
                if len(messages) != len(batch):
                    return  # неполный ответ — не считать посты удалёнными
                found = {m.id for m in messages if m is not None}
                for message_id in set(batch) - found:
                    post_id = by_message_id[message_id]
                    post = get_watch_post(self.output_folder, post_id) or {}
                    if post.get("send_id"):
                        cancel_telegram_send(
                            self.output_folder, post["send_id"]
                        )
                    update_watch_post(
                        self.output_folder,
                        post_id,
                        status="source_deleted",
                        deleted_at=datetime.now().astimezone().isoformat(),
                    )
        finally:
            self._reconcile_in_progress.discard(channel)

    async def _recheck_post(self, channel: str, message, tries: int) -> None:
        await asyncio.sleep(RECHECK_SECONDS)
        try:
            await self._handle_post(channel, message, tries)
        except Exception as e:
            logger.warning(f"Telegram-шлюз: @{channel}, повтор: {e}")

    async def _handle_post(
        self, channel: str, message, tries: int = 0
    ) -> None:
        """Общая логика для живого поста (_on_channel_post) и досмотра
        истории нового канала (_backfill_channel) — фильтр, дедуп,
        автоотправка/доставка на модерацию одинаковы в обоих случаях."""
        # Любой путь (живой, досмотр, дочитывание) сдвигает отметку — иначе
        # после перезапуска _poll_missed_posts повторил бы уже доставленное.
        remember_last_post_id(self.output_folder, channel, message.id)
        text = (message.message or "").strip()
        if not text:
            return
        matched = match_keywords(text, self.keywords, self.stop_words)
        # Те же «Общие», что у поиска по расписанию: чёрные списки, города,
        # «только с зарплатой».
        if not matched or not passes_telegram_filters(text, self.parameters):
            return
        fingerprint = post_fingerprint(text)
        if fingerprint in self._seen:
            return  # тот же пост, репостнутый в другой канал
        self._seen[fingerprint] = None
        if len(self._seen) > _SEEN_LIMIT:
            self._seen.popitem(last=False)

        link = f"https://t.me/{channel}/{message.id}"
        contacts = contacts_from_text(text, exclude=(channel,))
        recipient_options = post_recipient_options(text, channel)
        title = text.splitlines()[0][:120]
        post = {
            "channel": channel,
            "link": link,
            "title": title,
            "text": text[:4000],
        }
        tg_prefs = self.parameters.get("telegram") or {}
        # ИИ-проверка (тумблер): «не вакансия» — пост отброшен. ИИ
        # недоступен — пост всё равно пересылается с пометкой, но без
        # автоотправки и без Базы: потерянная вакансия дороже лишнего
        # поста, а автоматическое действие — только по проверенному.
        unverified = False
        selected_formats = work_formats(self.parameters)
        selected_levels = levels(self.parameters)
        if (
            tg_prefs.get("llm_vacancy_filter", True)
            or selected_formats
            or selected_levels
        ):
            verdict = await asyncio.get_event_loop().run_in_executor(
                None,
                check_post_with_llm,
                text,
                self.llm_api_key,
                [c["value"] for c in contacts if c["kind"] == "email"],
                effective_list(self.parameters, "telegram", "positions"),
                tg_prefs.get("role_bonus", ""),
                selected_formats,
                selected_levels,
            )
            if verdict is None:
                if selected_formats:
                    # Показать нельзя: офис не должен попадать в удалённую
                    # выдачу как «непроверенный». Терять тоже — ждём ИИ.
                    self._seen.pop(fingerprint, None)
                    if tries < RECHECK_TIMES:
                        task = asyncio.create_task(
                            self._recheck_post(channel, message, tries + 1)
                        )
                        self._rechecks.add(task)
                        task.add_done_callback(self._rechecks.discard)
                    return
                unverified = True
            else:
                if len(verdict) == 2:
                    is_vacancy, apply_email = verdict
                    role_matches = True
                    format_matches = True
                elif len(verdict) == 3:
                    is_vacancy, role_matches, apply_email = verdict
                    format_matches = True
                else:
                    (
                        is_vacancy,
                        role_matches,
                        format_matches,
                        apply_email,
                    ) = verdict
                if not is_vacancy or not role_matches or not format_matches:
                    return
                if apply_email:
                    # Email для отклика из проверенной вакансии — сразу в
                    # Базу, как адреса с сайтов компаний. Остальные
                    # контакты поста — только после отправки из приложения.
                    remember_telegram_post_contact(
                        self.output_folder,
                        [{"kind": "email", "value": apply_email}],
                        post,
                        sent=False,
                    )
        self.matched_count += 1

        telegram_contacts = [
            c for c in recipient_options if c["kind"] == "telegram"
        ]
        if (
            tg_prefs.get("auto_message")
            and may_send("auto")
            and not unverified
            and len(telegram_contacts) == 1
            # На паузе вакансия пересылается как без автоотправки, —
            # не копится очередью, которая уйдёт разом.
            and not is_paused(self.output_folder)
        ):
            from backend.platforms.common.apply_pacing import (
                MAX_TELEGRAM_MESSAGE_DELAY_SECONDS,
                MIN_TELEGRAM_MESSAGE_DELAY_SECONDS,
            )

            contact_value = telegram_contacts[0]["value"]
            conversations = TelegramConversations(
                self.output_folder / "telegram_conversations.json"
            )
            daily_limit = tg_prefs.get("daily_message_limit", 15)
            if (
                not conversations.already_contacted(contact_value)
                and conversations.sent_today_count() < daily_limit
            ):
                (
                    intro_text,
                    resume_path,
                ) = await asyncio.get_event_loop().run_in_executor(
                    None, self._auto_message_text, title, text, link
                )
                if tg_prefs.get("preview_before_send"):
                    # «Показывать текст перед отправкой»: тот же текст —
                    # черновиком в «Общение» на подтверждение.
                    await asyncio.get_event_loop().run_in_executor(
                        None,
                        self._draft_for_preview,
                        {**post, "contacts": contacts, "unverified": False},
                        contact_value,
                        intro_text,
                        resume_path,
                    )
                    return
                delivered = {
                    **post,
                    "contacts": [
                        {"kind": c["kind"], "value": c["value"]}
                        for c in contacts
                    ],
                    "unverified": False,
                }
                entry_id = queue_telegram_send(
                    self.output_folder,
                    contact_value,
                    intro_text,
                    link,
                    tg_prefs.get(
                        "message_delay_min_seconds",
                        MIN_TELEGRAM_MESSAGE_DELAY_SECONDS,
                    ),
                    tg_prefs.get(
                        "message_delay_max_seconds",
                        MAX_TELEGRAM_MESSAGE_DELAY_SECONDS,
                    ),
                    resume_path,
                    post=delivered,
                )
                send_after = pending_telegram_sends(self.output_folder)[
                    entry_id
                ]["send_after"]
                save_watch_post(
                    self.output_folder,
                    {
                        **delivered,
                        "status": "queued",
                        "contact": contact_value,
                        "send_id": entry_id,
                        "send_after": send_after,
                    },
                )
                logger.info(
                    f"Telegram auto_message: в очередь для @{contact_value}"
                )
                return

        delivered = {
            **post,
            "contacts": [
                {"kind": c["kind"], "value": c["value"]} for c in contacts
            ],
            "unverified": unverified,
        }
        # Всегда — для «Общения» в приложении: там пост ждёт ответа
        # с черновиком.
        post_id = await asyncio.get_event_loop().run_in_executor(
            None, save_watch_post, self.output_folder, delivered
        )
        if night_hold(tg_prefs):
            # «Ночные вакансии — утром»: перешлём в начале рабочих часов.
            # В «Общении» пост виден сразу.
            queue_night_post(self.output_folder, post_id, matched)
            return
        try:
            forwarded = await self.client.forward_messages(
                self.forward_to, message
            )
            header = [
                f"🎯 {', '.join(matched)} · @{channel}"
                + (_UNVERIFIED_MARK if unverified else "")
            ]
            if contacts:
                header.append(
                    "Контакты: "
                    + ", ".join(
                        (
                            f"@{c['value']}"
                            if c["kind"] == "telegram"
                            else c["value"]
                        )
                        for c in contacts
                    )
                )
            await self.client.send_message(
                self.forward_to,
                "\n".join(header),
                reply_to=forwarded.id,
                link_preview=False,
            )
        except Exception as e:
            logger.warning(f"Telegram-шлюз: не удалось переслать {link}: {e}")

    def _draft_for_preview(
        self, post: dict, contact: str, text: str, resume_path: str
    ) -> None:
        """Черновик автоотправки на подтверждение — в «Общение» (очередь
        черновиков приложения)."""
        from backend.contacts.drafts import HR_DRAFTS_FILE, DraftStore
        from backend.resume.routing import resume_relative_name

        post_id = save_watch_post(self.output_folder, post)
        DraftStore(self.output_folder / HR_DRAFTS_FILE).add(
            contact,
            text,
            "first",
            post["link"],
            russian=_looks_russian(post.get("text") or post.get("title", "")),
            resume=resume_relative_name(
                self.parameters, Path(resume_path) if resume_path else None
            ),
            post_id=post_id,
        )

    def _deliver_night_posts(self) -> None:
        """Утром — вакансии, пришедшие ночью, в «Избранное»/выбранный чат."""
        tg_prefs = self.parameters.get("telegram") or {}
        if night_hold(tg_prefs) or self.loop is None or self.client is None:
            return
        for item in take_night_posts(self.output_folder):
            post = get_watch_post(self.output_folder, item["post_id"])
            if post is None:
                continue
            contacts_line = (
                ", ".join(
                    f"@{c['value']}" if c["kind"] == "telegram" else c["value"]
                    for c in post.get("contacts") or []
                )
                or "не найдены — откройте пост"
            )
            body = post.get("text") or ""
            if len(body) > 3000:
                body = body[:3000] + "…"
            header = (
                f"🎯 {', '.join(item.get('matched') or [])} · @{post.get('channel', '')}"
                + (_UNVERIFIED_MARK if post.get("unverified") else "")
            )
            text = f"{header}\nКонтакты: {contacts_line}\n{post['link']}\n\n{body}"
            try:
                self.call(
                    lambda c, text=text: c.send_message(  # type: ignore[misc]
                        self.forward_to, text, link_preview=False
                    )
                )
            except Exception as e:
                logger.warning(
                    f"Telegram-шлюз: не удалось доставить ночную вакансию {post.get('link')}: {e}"
                )

    def _auto_message_text(
        self, title: str, post_text: str, link: str
    ) -> tuple[str, str]:
        """{текст, путь к резюме (пусто — не прикладывать)}. Текст —
        персонализированный под вакансию через ту же LLM-генерацию, что
        и ручное «написать первому», вместо одного и того же статичного
        текста всем подряд. Резюме — по маршруту telegram_ru/en,
        прикладывается отдельным файлом (см. flush_pending_telegram_sends),
        ссылку в тексте не даём. При любой ошибке (нет ключа LLM, сеть)
        — статичный шаблон без резюме, чтобы живой шлюз не падал."""
        from backend.platforms.telegram.pipeline import (
            TELEGRAM_INTRO_TEMPLATE_DEFAULT,
            render_intro,
        )
        from backend.resume.plain_text import candidate_name

        tg_prefs = self.parameters.get("telegram") or {}
        template = (
            tg_prefs.get("intro_message_template")
            or TELEGRAM_INTRO_TEMPLATE_DEFAULT
        )
        fallback = render_intro(template, title, link)
        if not tg_prefs.get("smart_greeting", True):
            # «ИИ-приветствие» выключено — ваш шаблон и резюме по языку поста
            resume = resolve_resume(
                self.parameters,
                "telegram",
                _looks_russian(post_text or title),
            )
            return fallback, str(resume or "")
        if not self.llm_api_key:
            return fallback, ""
        try:
            russian = _looks_russian(post_text or title)
            resume_pdf = resolve_resume(self.parameters, "telegram", russian)
            if resume_pdf is None:
                return fallback, ""
            message = generate_first_message(
                resume_pdf,
                candidate_name(self.parameters, resume_pdf),
                "",
                title,
                post_text,
                "telegram",
                self.llm_api_key,
            )
            return message["text"] or fallback, str(resume_pdf)
        except Exception as e:
            logger.warning(
                f"Telegram auto_message: LLM недоступна, "
                f"шаблон как есть: {e}"
            )
            return fallback, ""

    async def _on_private_message(self, event) -> None:
        """Ответ HR в личке — мгновенно, вместо проверки раз в час."""
        sender = await event.get_sender()
        username = getattr(sender, "username", None)
        if not username:
            return
        conversations = TelegramConversations(
            self.output_folder / "telegram_conversations.json"
        )
        if not conversations.already_contacted(username):
            return
        text = (event.message.message or "").strip()
        if not text:
            return
        conversations.record_inbound(
            username, text, event.message.id, event.message.date
        )


_started: Optional[TelegramWatcher] = None
_START_LOCK = threading.Lock()


def start_telegram_watcher(
    parameters: dict, llm_api_key: str = ""
) -> Optional[TelegramWatcher]:
    """Запускает шлюз, если telegram.watch_enabled и есть ключи API.
    None — шлюз выключен, не настроен или уже работает: сессия одна."""
    global _started
    import yaml

    telegram = parameters.get("telegram") or {}
    if not telegram.get("watch_enabled"):
        return None
    try:
        secrets = (
            yaml.safe_load(
                Path(parameters["secretsFile"]).read_text(encoding="utf-8")
            )
            or {}
        )
    except OSError:
        return None
    tg = secrets.get("telegram") or {}
    if not tg.get("api_id") or not tg.get("api_hash"):
        logger.warning(
            "Telegram-шлюз: нет telegram.api_id/api_hash в secrets.yaml."
        )
        return None
    keywords = telegram.get("watch_keywords") or default_keywords(
        telegram.get("positions") or parameters.get("positions") or []
    )
    with _START_LOCK:
        if _started is not None and _started.is_alive():
            return None
        _started = watcher = TelegramWatcher(
            int(tg["api_id"]),
            tg["api_hash"],
            parameters["outputFileDirectory"] / ".telegram_session",
            telegram.get("channels") or [],
            keywords,
            telegram.get("watch_stop_words") or [],
            telegram.get("watch_forward_to") or "me",
            parameters,
            llm_api_key,
        )
        watcher.start()
    return watcher


# ponytail: за один обход — не больше 50 постов на канал; при долгом
# простое старшие из пропущенных не дочитаются, поднять при надобности.
MISSED_POSTS_LIMIT = 50


def contact_notes(output_folder: Path, contacts: list[dict]) -> dict[str, str]:
    """Пометки для постов в «Общении»: кому уже писали (и когда) или кто
    ждёт в очереди рассылки — чтобы не написать одному HR дважды незаметно
    для вас. Ключ — value в нижнем регистре."""
    from backend.outreach.campaign import CampaignStore

    conversations = TelegramConversations(
        output_folder / "telegram_conversations.json"
    )
    emailed = {
        c["value"].lower(): c["sent_at"]
        for card in ContactBook(output_folder).all().values()
        for c in card["contacts"]
        if c.get("sent_at")
    }
    queued = {
        email: item
        for campaign in CampaignStore(output_folder).all().values()
        for email, item in campaign["items"].items()
    }
    notes = {}
    for contact in contacts:
        value = contact["value"].lower()
        if contact["kind"] == "telegram":
            conv = conversations.get(value) or {}
            sent_at = next(
                (
                    m["at"]
                    for m in reversed(conv.get("messages", []))
                    if m["direction"] == "out"
                ),
                "",
            )
        else:
            item = queued.get(value) or {}
            sent_at = emailed.get(value) or item.get("sent_at", "")
            if not sent_at and item.get("status") in ("pending", "draft"):
                notes[value] = "в очереди рассылки"
        if sent_at:
            notes[value] = f"писали {sent_at[8:10]}.{sent_at[5:7]}"
    return notes


TELEGRAM_FOLDER = (
    "telegram"  # data_folder/telegram — резюме и письма для Telegram
)
