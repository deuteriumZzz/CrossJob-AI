from __future__ import annotations

import json
import threading
import re
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable, Literal

from src.job import Job
from src.job_sources.contact_book import ContactBook, contacts_from_text
from src.job_sources.html_report import render_applications_html
from src.job_sources.market_stats import extract_skills, remote_region
from src.logging import logger
from src.utils.file_lock import atomic_write_text, state_file_lock

# Метка в gaps: оценку получить не удалось (сбой/лимит ИИ). Живёт здесь, а не
# в job_fit: тот тянет langchain, а журнал читают и короткие процессы hh.
SCORING_UNAVAILABLE_GAP = "оценка недоступна (сбой ИИ)"

Status = Literal[
    "applied",
    "dry_run",
    "submission_uncertain",
    "skipped_low_fit",
    "skipped_easy_apply_failed",
    "skipped_closed_posting",
    "skipped_requirements",
]
Period = Literal["day", "week", "month"]
EASY_APPLY_MAX_ATTEMPTS = 3
EASY_APPLY_RETRY_HOURS = 6
CONTACT_COLLECTION_STATUSES = {"applied", "dry_run"}
# These sources already have an explicit contact workflow with its own
# eligibility/verification rules. Keep the generic website-board extraction
# out of those paths.
SPECIAL_CONTACT_WORKFLOWS = {"direct", "telegram"}

# Организационно-правовые формы, из-за которых одна компания на разных
# площадках пишется по-разному ("ООО Яндекс" / "Яндекс", "Acme Inc." /
# "Acme").
_LEGAL_FORMS_RE = re.compile(
    r"\b(ооо|оао|зао|пао|ао|ип|llc|inc|ltd|gmbh|corp|co|plc|bv|ag|sa)\b"
)
_NON_WORD_RE = re.compile(r"[\W_]+")


Stage = Literal["replied", "interview", "test_task", "offer", "rejected"]
STAGES: tuple[Stage, ...] = (
    "replied",
    "interview",
    "test_task",
    "offer",
    "rejected",
)

# Статусы переговоров hh (last_known_state), которые означают не ответ
# работодателя, а просто движение отклика по воронке самой площадки.
_NO_REPLY_STATES = (
    "не просмотрен",
    "просмотрен",
    "отклик",
    "не найден",
    "вакансия в архиве",
    "вакансия недоступна",
)


def effective_stage(entry: dict) -> Stage | None:
    """Этап заявки: ручная/автоматическая отметка (stage) важнее, иначе
    выводится из статуса переговоров hh. ponytail: разбор по ключевым
    словам статуса — если hh переименует статусы, добавить слова сюда."""
    if entry.get("stage"):
        return entry["stage"]
    state = (entry.get("last_known_state") or "").casefold()
    if not state or any(state.startswith(s) for s in _NO_REPLY_STATES):
        return None
    if "отказ" in state:
        return "rejected"
    if "приглаш" in state or "интервью" in state or "собесед" in state:
        return "interview"
    return "replied"


def _normalize(text: str) -> str:
    text = _LEGAL_FORMS_RE.sub(" ", text.casefold())
    return _NON_WORD_RE.sub(" ", text).strip()


_READ_CACHE: dict[Path, tuple[tuple[int, int], dict]] = {}
_READ_LOCK = threading.Lock()


class AppliedLog:
    """История откликов: ключ дедупликации + что было отправлено,
    чтобы по ответу можно было восстановить контекст."""

    def __init__(self, path: Path):
        self.path = path

    @property
    def _data(self) -> dict:
        """Журнал с диска. Файл вырос до мегабайт, а за один запрос его
        читают по 5–9 раз: разобранную копию держим, пока файл не изменился
        (время изменения и размер). Пишут все через _write_locked —
        atomic_write_text меняет файл целиком, и следующее чтение берёт новый.
        Читатели копию не меняют: все правки — над свежим чтением в _mutate."""
        try:
            st = self.path.stat()
        except FileNotFoundError:
            return {"applications": []}
        stamp = (st.st_mtime_ns, st.st_size)
        hit = _READ_CACHE.get(self.path)
        if hit and hit[0] == stamp:
            return hit[1]
        with _READ_LOCK:  # при запуске десяток запросов разом: разбирает один, остальные ждут его
            hit = _READ_CACHE.get(self.path)
            if hit and hit[0] == stamp:
                return hit[1]
            data = json.loads(self.path.read_text(encoding="utf-8"))
            _READ_CACHE[self.path] = (stamp, data)
            return data

    def _key(self, job: Job) -> tuple[str, str]:
        return (job.source, job.external_id)

    def _write_locked(self, mutate: Callable[[dict], None]) -> None:
        """Читает актуальные данные с диска под блокировкой (self._data
        теперь всегда читает диск заново, но без блокировки — под ней
        нужна согласованная read-modify-write), применяет mutate() и
        пишет обратно."""
        with state_file_lock(self.path):
            fresh = (
                json.loads(self.path.read_text(encoding="utf-8"))
                if self.path.exists()
                else {"applications": []}
            )
            mutate(fresh)
            atomic_write_text(
                self.path, json.dumps(fresh, indent=2, ensure_ascii=False)
            )

    @staticmethod
    def _retryable(entry: dict) -> bool:
        """Сломанная форма Easy Apply — не приговор вакансии: пробуем ещё
        EASY_APPLY_MAX_ATTEMPTS раз с паузой. Записи старого формата (без
        retry_after) считаются готовыми к повтору."""
        if entry.get("status") == "skipped_low_fit" and SCORING_UNAVAILABLE_GAP in (
            entry.get("gaps") or []
        ):
            return True  # оценку не получили (сбой ИИ) — оценим заново
        if entry.get("status") == "submission_uncertain":
            return False
        if entry.get("apply_anyway") and entry.get("status") not in (
            "applied",
            "dry_run",
        ):
            return True  # «Откликнуться всё равно» — пройдём ещё раз
        if entry.get("status") != "skipped_easy_apply_failed":
            return False
        if entry.get("retry_count", 1) >= EASY_APPLY_MAX_ATTEMPTS:
            return False
        retry_after = entry.get("retry_after")
        return not retry_after or (
            datetime.fromisoformat(retry_after) <= datetime.now().astimezone()
        )

    def record_easy_apply_failure(
        self, job: Job, score: int | None, gaps: list[str], reason: str
    ) -> int:
        """Сбой формы Easy Apply: первая запись или счётчик попыток у
        существующей. Возвращает номер попытки; на последней вакансия
        закрывается насовсем (дальше _retryable даёт False)."""
        attempt = 1

        def _mutate(data: dict) -> None:
            nonlocal attempt
            key = self._key(job)
            retry_after = (
                datetime.now().astimezone() + timedelta(hours=EASY_APPLY_RETRY_HOURS)
            ).isoformat()
            for e in data["applications"]:
                if (e["source"], e["external_id"]) == key and e[
                    "status"
                ] == "skipped_easy_apply_failed":
                    e["retry_count"] = attempt = e.get("retry_count", 1) + 1
                    e["retry_after"] = retry_after
                    e["failure_reason"] = reason
                    return
            data["applications"].append(
                {
                    "source": job.source,
                    "external_id": job.external_id,
                    "company": job.company,
                    "title": job.role,
                    "link": job.link,
                    "salary": job.salary,
                    "company_url": job.company_url,
                    "cover_letter": "",
                    "resume_id": "",
                    "status": "skipped_easy_apply_failed",
                    "score": score,
                    "gaps": gaps,
                    "applied_at": datetime.now().astimezone().isoformat(),
                    "skills": extract_skills(job.description),
                    "remote_region": remote_region(
                        f"{job.location}\n{job.description}"
                    ),
                    "retry_count": 1,
                    "retry_after": retry_after,
                    "failure_reason": reason,
                }
            )

        self._write_locked(_mutate)
        return attempt

    def seen_ids(self, source: str) -> set[str]:
        """external_id всех вакансий площадки, что уже есть в журнале (любой
        статус) — чтобы поиск не открывал страницу вакансии, на которую
        already_applied() всё равно скажет «уже было»."""
        return {
            e["external_id"]
            for e in self._data["applications"]
            if e["source"] == source and not self._retryable(e)
        }

    def already_applied(self, job: Job) -> bool:
        """Та же вакансия на этой площадке (любой статус) — или та же
        компания+должность, на которую уже реально откликнулись с
        другой площадки: одна вакансия часто висит и на hh, и на Хабре,
        и на LinkedIn, и без этой проверки получала бы отклик с каждой.
        Вакансии без названия компании (посты Telegram) по второму
        правилу не сверяются — пустая компания совпала бы со всеми.
        ponytail: точное совпадение после нормализации; разные
        формулировки одной должности ("Python Dev" / "Python
        Developer") не ловятся — нечёткое сравнение, если понадобится."""
        key = self._key(job)
        company = _normalize(job.company)
        role = _normalize(job.role)
        for e in self._data["applications"]:
            if (e["source"], e["external_id"]) == key:
                if self._retryable(e):
                    continue  # форма сломалась раньше — пробуем снова
                return True
            if (
                company
                and e["status"] == "applied"
                and _normalize(e["company"]) == company
                and _normalize(e["title"]) == role
            ):
                return True
        return False

    def already_applied_to_company(self, job: Job) -> bool:
        """Только реальные (не dry-run) отклики — используется для
        apply_once_at_company, чтобы одна компания с несколькими
        подходящими вакансиями не получала отклики повторно."""
        company = job.company.strip().lower()
        return any(
            e["source"] == job.source
            and e["status"] == "applied"
            and e["company"].strip().lower() == company
            for e in self._data["applications"]
        )

    def applied_today_count(self, source: str) -> int:
        today = datetime.now().astimezone().date()
        return sum(
            1
            for e in self._data["applications"]
            if e["source"] == source
            and e["status"] == "applied"
            and datetime.fromisoformat(e["applied_at"]).date() == today
        )

    def applied_today_count_all(self) -> int:
        """Как applied_today_count(), но сумма по ВСЕМ площадкам —
        для общего дневного лимита на все площадки вместе (main.
        _total_daily_limit_reached()), а не по каждой независимо."""
        today = datetime.now().astimezone().date()
        return sum(
            1
            for e in self._data["applications"]
            if e["status"] == "applied"
            and datetime.fromisoformat(e["applied_at"]).date() == today
        )

    def entries_since(self, source: str, since: datetime) -> list[dict]:
        """Записи по площадке с applied_at >= since — используется для
        сводки воронки отбора за один прогон (main._log_funnel_summary),
        чтобы отличить "записано в этом прогоне" от всей истории."""
        return [
            e
            for e in self._data["applications"]
            if e["source"] == source
            and datetime.fromisoformat(e["applied_at"]) >= since
        ]

    def entries_by_source_and_status(self, source: str, status: Status) -> list[dict]:
        return [
            e
            for e in self._data["applications"]
            if e["source"] == source and e["status"] == status
        ]

    def find_by_source_and_external_id(
        self, source: str, external_id: str
    ) -> dict | None:
        for entry in self._data["applications"]:
            if entry["source"] == source and entry["external_id"] == (external_id):
                return entry
        return None

    def mark_replied(self, source: str, external_id: str, message_id: str) -> None:
        """Запоминает id последнего сообщения работодателя, на
        которое уже отправлен автоответ — чтобы не отвечать на одно
        и то же сообщение повторно на каждый прогон."""

        def _mutate(data: dict) -> None:
            for entry in data["applications"]:
                if entry["source"] == source and entry["external_id"] == external_id:
                    entry["last_replied_message_id"] = message_id
                    return

        self._write_locked(_mutate)

    def mark_reminder_sent(self, source: str, external_id: str) -> None:
        """Напоминание "молчите долго" отправлено в чат — одно на
        отклик, см. hr_replies.due_hh_reminders."""

        def _mutate(data: dict) -> None:
            for entry in data["applications"]:
                if entry["source"] == source and entry["external_id"] == external_id:
                    entry["reminder_sent_at"] = datetime.now().astimezone().isoformat()
                    return

        self._write_locked(_mutate)

    def mark_cover_letter_sent_via_chat(self, source: str, external_id: str) -> None:
        """Отклик ушёл без письма (форма его не приняла), письмо
        отправлено отдельным сообщением в чат — не повторяем на
        следующей проверке (см. main._send_missing_cover_letters)."""

        def _mutate(data: dict) -> None:
            for entry in data["applications"]:
                if entry["source"] == source and entry["external_id"] == external_id:
                    entry["cover_letter_sent_via_chat"] = True
                    return

        self._write_locked(_mutate)

    def update_reply_state(self, source: str, external_id: str, state: str) -> bool:
        """Запоминает последнее увиденное состояние переговоров по
        заявке — возвращает True, если состояние изменилось с
        прошлой проверки (в т.ч. первый раз, когда оно появилось),
        чтобы reply_check.py мог уведомлять только о НОВЫХ ответах, а
        не повторно на каждый запуск check_*_replies."""
        changed = False

        def _mutate(data: dict) -> None:
            nonlocal changed
            for entry in data["applications"]:
                if entry["source"] == source and entry["external_id"] == external_id:
                    if entry.get("last_known_state") == state:
                        return
                    entry["last_known_state"] = state
                    entry["state_at"] = datetime.now().astimezone().isoformat()
                    changed = True
                    return

        self._write_locked(_mutate)
        return changed

    def set_stage(self, source: str, external_id: str, stage: Stage | None) -> bool:
        """Ручная (из дашборда) или автоматическая (по ответу HR)
        отметка этапа после отклика. None снимает ручную отметку —
        дальше этап снова выводится из last_known_state
        (effective_stage). False — такой заявки нет."""
        found = False

        def _mutate(data: dict) -> None:
            nonlocal found
            for entry in data["applications"]:
                if entry["source"] == source and entry["external_id"] == external_id:
                    found = True
                    if stage is None:
                        entry.pop("stage", None)
                        entry.pop("stage_at", None)
                    else:
                        entry["stage"] = stage
                        entry["stage_at"] = datetime.now().astimezone().isoformat()
                    return

        self._write_locked(_mutate)
        return found

    def _latest(self, data: dict, source: str, external_id: str):
        matches = [
            e
            for e in data["applications"]
            if e["source"] == source and e["external_id"] == external_id
        ]
        return matches[-1] if matches else None

    def set_feedback(
        self,
        source: str,
        external_id: str,
        verdict: str | None,
        reason: str = "",
    ) -> dict | None:
        """«Это была ошибка» (Вакансии → шторка вакансии): verdict
        "should_apply" — бот пропустил зря, "should_skip" — откликнулся
        зря; None снимает пометку. Пометки уходят в оценку следующих
        вакансий (job_fit.score_job_fit). None — такой заявки нет."""
        result: dict | None = None

        def _mutate(data: dict) -> None:
            nonlocal result
            entry = self._latest(data, source, external_id)
            if entry is None:
                return
            if verdict is None:
                entry.pop("feedback", None)
            else:
                entry["feedback"] = {
                    "verdict": verdict,
                    "reason": reason.strip()[:300],
                    "at": datetime.now().astimezone().isoformat(),
                }
            result = dict(entry)

        self._write_locked(_mutate)
        return result

    def set_apply_anyway(self, source: str, external_id: str, on: bool) -> dict | None:
        """«Откликнуться всё равно» на пропущенную вакансию: когда площадка
        снова её увидит, оценка не помешает отклику (см. _retryable и
        job_fit.score_job_fit). None — такой заявки нет."""
        result: dict | None = None

        def _mutate(data: dict) -> None:
            nonlocal result
            entry = self._latest(data, source, external_id)
            if entry is None:
                return
            if on:
                entry["apply_anyway"] = True
                entry["apply_anyway_at"] = datetime.now().astimezone().isoformat()
            else:
                entry.pop("apply_anyway", None)
                entry.pop("apply_anyway_at", None)
            result = dict(entry)

        self._write_locked(_mutate)
        return result

    def apply_anyway_requested(self, job: Job) -> bool:
        return any(
            (e["source"], e["external_id"]) == self._key(job)
            and e.get("apply_anyway")
            and e["status"] not in ("applied", "dry_run")
            for e in self._data["applications"]
        )

    def decision_feedback(self, limit: int = 10) -> list[dict]:
        """Последние пометки «Это была ошибка», новые первыми."""
        marked = [e for e in self._data["applications"] if e.get("feedback")]
        marked.sort(key=lambda e: e["feedback"].get("at", ""), reverse=True)
        return marked[:limit]

    def update_fields(self, source: str, external_id: str, **fields) -> None:
        """Служебные поля заявки (письмо HR: outreach_email,
        outreach_sent_at, outreach_message_id, email_replied…)."""

        def _mutate(data: dict) -> None:
            for entry in data["applications"]:
                if entry["source"] == source and entry["external_id"] == external_id:
                    entry.update(fields)
                    return

        self._write_locked(_mutate)

    def funnel(self) -> dict[str, int]:
        """Воронка после отклика: сколько реальных откликов дошло до
        каждого этапа (по effective_stage)."""
        applied = [e for e in self._data["applications"] if e["status"] == "applied"]
        counts = Counter(effective_stage(e) for e in applied)
        return {
            "applied": len(applied),
            **{stage: counts.get(stage, 0) for stage in STAGES},
        }

    def count_in_period(self, period: Period, source: str | None = None) -> int:
        """Реальные (status=applied) отправки за сегодня/последние 7
        дней/последние 30 дней. Скользящие окна, а не календарные
        неделя/месяц — иначе в начале месяца календарная неделя может
        начинаться раньше 1-го числа, и "за неделю" в статистике
        выходит больше "за месяц"."""
        now = datetime.now().astimezone()
        if period == "day":
            since = now.replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "week":
            since = now - timedelta(days=7)
        else:
            since = now - timedelta(days=30)
        return sum(
            1
            for e in self._data["applications"]
            if e["status"] == "applied"
            and (source is None or e["source"] == source)
            and datetime.fromisoformat(e["applied_at"]) >= since
        )

    def daily_counts(self, days: int) -> list[int]:
        """Реальные (status=applied) отклики по дням за последние days
        дней, от самого старого к сегодняшнему — для мини-графиков в
        карточках Главной."""
        today = datetime.now().astimezone().date()
        counts = [0] * days
        for e in self._data["applications"]:
            if e["status"] != "applied":
                continue
            day = datetime.fromisoformat(e["applied_at"]).astimezone().date()
            index = days - 1 - (today - day).days
            if 0 <= index < days:
                counts[index] += 1
        return counts

    def count_in_previous_period(self, period: Period) -> int:
        """То же скользящее окно, что у count_in_period(), но сдвинутое
        на один период назад — для тренда "больше/меньше, чем в
        предыдущие N дней" под счётчиками на Главной."""
        now = datetime.now().astimezone()
        if period == "day":
            start_of_today = now.replace(hour=0, minute=0, second=0, microsecond=0)
            since, until = start_of_today - timedelta(days=1), start_of_today
        elif period == "week":
            since, until = now - timedelta(days=14), now - timedelta(days=7)
        else:
            since, until = now - timedelta(days=60), now - timedelta(days=30)
        return sum(
            1
            for e in self._data["applications"]
            if e["status"] == "applied"
            and since <= datetime.fromisoformat(e["applied_at"]) < until
        )

    def record(
        self,
        job: Job,
        cover_letter: str,
        resume_id: str,
        status: Status,
        score: int | None,  # None — не оценивали
        gaps: list[str],
        contacts: list[str] | None = None,
    ) -> None:
        entry = {
            "source": job.source,
            "external_id": job.external_id,
            "company": job.company,
            "title": job.role,
            "link": job.link,
            "salary": job.salary,
            "company_url": job.company_url,
            "cover_letter": cover_letter,
            "resume_id": resume_id,
            "status": status,
            "score": score,
            "gaps": gaps,
            "applied_at": datetime.now().astimezone().isoformat(),
            # Для аналитики "спрос на навыки" и метки региона —
            # описание вакансии целиком в журнал не пишется.
            "skills": extract_skills(job.description),
            "remote_region": remote_region(f"{job.location}\n{job.description}"),
        }
        vacancy_contacts = (
            [
                contact
                for contact in contacts_from_text(
                    job.description or "", bare_mentions=False
                )
                if contact["kind"] == "email"
            ]
            if (
                job.source not in SPECIAL_CONTACT_WORKFLOWS
                and status in CONTACT_COLLECTION_STATUSES
            )
            else []
        )
        vacancy_emails = [
            contact["value"]
            for contact in vacancy_contacts
            if contact["kind"] == "email"
        ]
        # Сохраняем старый аргумент contacts и дополняем адресами, которые
        # можно извлечь из описания любой площадки без отдельного запроса.
        recorded_emails = list(dict.fromkeys([*(contacts or []), *vacancy_emails]))
        if recorded_emails:
            entry["contacts"] = recorded_emails

        def _mutate(data: dict) -> None:
            # Прежняя запись «оценка недоступна» заменяется новой оценкой.
            data["applications"][:] = [
                e
                for e in data["applications"]
                if not (
                    (e["source"], e["external_id"]) == self._key(job)
                    and e["status"] == "skipped_low_fit"
                    and SCORING_UNAVAILABLE_GAP in (e.get("gaps") or [])
                )
            ]
            if status in ("applied", "dry_run"):
                # Повтор после сломанной формы удался — старую запись о
                # сбое убираем, чтобы она не раздувала статистику сбоев.
                data["applications"][:] = [
                    e
                    for e in data["applications"]
                    if not (
                        (e["source"], e["external_id"]) == self._key(job)
                        and e["status"] == "skipped_easy_apply_failed"
                    )
                ]
                # «Откликнуться всё равно» выполнено: пропуск заменяется
                # откликом, ваша пометка и просьба переезжают в новую запись.
                forced = [
                    e
                    for e in data["applications"]
                    if (e["source"], e["external_id"]) == self._key(job)
                    and e.get("apply_anyway")
                    and e["status"] not in ("applied", "dry_run")
                ]
                if forced:
                    entry["apply_anyway"] = True
                    if forced[-1].get("feedback"):
                        entry["feedback"] = forced[-1]["feedback"]
                    data["applications"][:] = [
                        e for e in data["applications"] if e not in forced
                    ]
            data["applications"].append(entry)

        self._write_locked(_mutate)

        periods: tuple[Period, Period, Period] = ("day", "week", "month")
        stats = {period: self.count_in_period(period) for period in periods}
        report_path = self.path.with_name("applications.html")
        report_path.write_text(
            render_applications_html(
                self._data["applications"], stats, self.most_common_gaps()
            ),
            encoding="utf-8",
        )

        if vacancy_contacts:
            try:
                ContactBook(self.path.parent).add(
                    job.company,
                    [
                        {
                            **contact,
                            "source": "описание вакансии",
                            "source_url": job.link,
                        }
                        for contact in vacancy_contacts
                    ],
                    vacancy={
                        "title": job.role,
                        "link": job.link,
                        "source": job.source,
                    },
                    website=job.company_url or "",
                )
            except Exception as e:
                # Запись контактов — дополнительный сбор данных и не должна
                # ломать журналирование уже обработанного отклика.
                logger.warning(
                    "Не удалось сохранить контакты из вакансии " f"{job.link}: {e}"
                )

    def find_by_company(self, query: str) -> list[dict]:
        needle = query.lower()
        return [
            e
            for e in self._data["applications"]
            if needle in e["company"].lower() or needle in e["title"].lower()
        ]

    def most_common_gaps(self, limit: int = 5) -> list[tuple[str, int]]:
        """Считает частоту повторяющихся формулировок пробелов по
        всем записям — простой Counter без ML, чтобы отчёт показывал
        не только "не подошло", но и почему именно чаще всего."""
        counter: Counter[str] = Counter()
        for entry in self._data["applications"]:
            counter.update(entry.get("gaps") or [])
        return counter.most_common(limit)

    def suggest_blacklist_candidates(self, min_attempts: int = 3) -> list[str]:
        """Компании с min_attempts+ реальными откликами (status=
        applied) и ни одного ответа за всё время — кандидаты для
        company_blacklist в work_preferences.yaml. Только предлагает,
        решение о добавлении — за пользователем.
        ponytail: "без ответа" как прокси для "без успеха" — статус
        переговоров у площадок это свободный текст, который не
        унифицирован настолько, чтобы надёжно отличать позитивный
        ответ от отказа; апгрейд — явная классификация статуса, если
        понадобится точнее."""
        attempts: dict[str, int] = {}
        replied: set[str] = set()
        for entry in self._data["applications"]:
            if entry["status"] != "applied":
                continue
            company = entry["company"]
            attempts[company] = attempts.get(company, 0) + 1
            if entry.get("last_known_state"):
                replied.add(company)
        return sorted(
            company
            for company, count in attempts.items()
            if count >= min_attempts and company not in replied
        )

    def purge_old_cover_letters(self, retention_days: int) -> int:
        """Письмо нужно только на время — свериться, не пишет ли LLM
        чушь (см. config.COVER_LETTER_RETENTION_DAYS) — хранить его
        бессрочно вместе с остальной записью (нужной для дедупликации/
        статистики значительно дольше) незачем. Чистит только сам
        текст cover_letter у старых записей, остальные поля не трогает.
        Возвращает число очищенных записей."""
        cutoff = datetime.now().astimezone() - timedelta(days=retention_days)

        def _is_stale(entry: dict) -> bool:
            return (
                bool(entry.get("cover_letter"))
                and datetime.fromisoformat(entry["applied_at"]) < cutoff
            )

        if not any(_is_stale(e) for e in self._data["applications"]):
            return 0

        purged = 0

        def _mutate(data: dict) -> None:
            nonlocal purged
            for entry in data["applications"]:
                if _is_stale(entry):
                    entry["cover_letter"] = ""
                    purged += 1

        self._write_locked(_mutate)
        return purged

    def purge_old_applications(self, retention_days: int) -> int:
        """Удаляет из истории целиком (не только письмо) записи
        старше retention_days — настраивается пользователем в
        Настройки → Лимиты откликов (см. config.APPLICATION_RETENTION_DAYS,
        0 = хранить бессрочно). В отличие от purge_old_cover_letters
        теряется и дедупликация по этим вакансиям, поэтому это
        отдельная, более редкая по умолчанию настройка. Возвращает
        число удалённых записей."""
        if retention_days <= 0:
            return 0
        cutoff = datetime.now().astimezone() - timedelta(days=retention_days)

        def _is_stale(entry: dict) -> bool:
            return datetime.fromisoformat(entry["applied_at"]) < cutoff

        if not any(_is_stale(e) for e in self._data["applications"]):
            return 0

        removed = 0

        def _mutate(data: dict) -> None:
            nonlocal removed
            kept = [e for e in data["applications"] if not _is_stale(e)]
            removed = len(data["applications"]) - len(kept)
            data["applications"] = kept

        self._write_locked(_mutate)
        return removed


def seen_ids_for(preferences: dict, source: str) -> set[str]:
    """seen_ids() по папке результатов из параметров прогона; без неё
    (тесты, ручной вызов) — ничего не пропускаем."""
    output_folder = preferences.get("outputFileDirectory")
    if not output_folder:
        return set()
    return AppliedLog(Path(output_folder) / "applied_log.json").seen_ids(source)


# Без лимита, как до 7.10: проходим всё, что нашёл поиск (просмотренные
# пропускаются, так что первый заход долгий, дальше — только новое).
# Лимит можно задать на площадку: <площадка>.max_new_per_run.
DEFAULT_MAX_NEW_PER_RUN = 50


def max_new_per_run(preferences: dict, source: str) -> int:
    """Сколько НОВЫХ вакансий (ещё не в журнале) поиск площадки открывает за
    один ход. Выдача по дате полна новых вакансий, и сотня открытых страниц
    подряд привела к капче на hh.ru (живьём 2026-10-07); остальные
    достанутся следующему ходу — в журнал они не попадают, пока не
    оценены."""
    return int(
        (preferences.get(source) or {}).get("max_new_per_run", DEFAULT_MAX_NEW_PER_RUN)
    )
