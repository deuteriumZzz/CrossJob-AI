"""Агент анкет: формы на сайтах компаний (Greenhouse, Lever) и формы,
которые работодатель присылает в чат hh (Google Forms, Яндекс Формы).

Заполняет форму (стандартные поля — form_fill, вопросы компании — ИИ с
оценкой уверенности) и по режиму пользователя либо жмёт «Отправить», либо
оставляет анкету человеку. Капчу не проходит: если сайт её показал, анкета
уходит человеку («Нужны вы»). Состояние анкет — output/forms.json по ссылке.

Режимы (direct.form_mode): me — только после человека (по умолчанию);
sure — сам, если уверенность ИИ не ниже direct.form_conf; agent — всегда
сам, если все обязательные поля заполнены."""

from __future__ import annotations

import builtins
import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import urlparse

from backend.browser.form_fields import (
    QUESTIONS_JS,
    READ_JS,
    SNAPSHOT_JS,
    UNREAD_JS,
    put,
    read_options,
    same,
    stuck,
    asks_documents,
    worth_learning,
)
from backend.core import agent_journal

FILLABLE = (
    "greenhouse.io",
    "lever.co",
    "ashbyhq.com",
    "workable.com",
    "smartrecruiters.com",
    "recruitee.com",
    "teamtailor.com",
    "bamboohr.com",
    "breezy.hr",
    "personio",
    "huntflow",
    "jobs.workday",
    "myworkdayjobs.com",
)
CHAT_FORMS = ("docs.google.com/forms", "forms.gle", "forms.yandex.ru")
MODES = ("me", "sure", "agent")
DEFAULTS = {"form_mode": "me", "form_conf": 80, "form_unknown": True}
SUBMIT_WAIT_SECONDS = 15
PAGE_WAIT_SECONDS = 20

# Сайт просит войти: видимое поле пароля — агент в чужие аккаунты не входит.
# Поле пароля или окно Google «Войдите, чтобы продолжить» поверх серой формы.
_LOGIN_JS = """
const shown = e => e.offsetWidth || e.offsetHeight;
return [...document.querySelectorAll('input[type=password]')].some(shown)
  || [...document.querySelectorAll('[role=dialog]')].some(e => shown(e) && /^\\s*(войдите, чтобы продолжить|sign in to continue)/i.test(e.innerText));
"""

# Кнопки по тексту: у Google Forms это div[role=button], не <button>.
_CLICK_JS = """
const re = new RegExp(arguments[0], 'i');
const b = [...document.querySelectorAll('button,[role=button],input[type=submit]')]
  .filter(e => (e.offsetWidth || e.offsetHeight) && re.test((e.innerText || e.value || '').trim()));
if (!b.length) return false;
b[b.length - 1].click();
return true;
"""
# Кнопка есть и форма ожила: Google сначала рисует вопросы вместе с кнопкой, а
# поля держит закрытыми ещё 1–3 секунды (вживую 25.12: все 16 «не прочитались»).
_HAS_JS = (
    "if ([...document.querySelectorAll('input:disabled,textarea:disabled')]"
    ".some(e => e.offsetWidth || e.offsetHeight)) return false;"
    + _CLICK_JS.replace("b[b.length - 1].click();\n", "")
)
_NEXT_RE = r"^(далее|дальше|продолжить|next|continue)$"
_SUBMIT_RE = r"^(отправить|отправить ответ|отправить анкету|submit|submit application|send)$"
MAX_PAGES = 8

# Видимое окно с заданием капчи (reCAPTCHA или hCaptcha). Агент её не решает.
_CAPTCHA_JS = """
return [...document.querySelectorAll('iframe')].some(f =>
  /recaptcha\\/(api2|enterprise)\\/bframe|hcaptcha\\.com/.test(f.src || '')
  && f.offsetWidth > 100 && f.offsetHeight > 100
  && getComputedStyle(f).visibility !== 'hidden');
"""

_DONE_WORDS = (
    "thank you for applying",
    "thanks for applying",
    "application has been submitted",
    "application submitted",
    "application received",
    "we have received your application",
    "спасибо за отклик",
    "заявка отправлена",
    "ответ записан",
    "your response has been recorded",
    "спасибо за ответ",
    "спасибо за ваш ответ",
    "ответ отправлен",
    "форма отправлена",
)
_DONE_URLS = ("confirmation", "formResponse", "/success")
_LOGIN_HOSTS = ("accounts.google.com", "passport.yandex", "id.yandex")

ANSWER_PROMPT = (
    "Ты заполняешь анкету кандидата на сайте работодателя. Отвечай только "
    "по фактам из резюме и анкеты кандидата, ничего не выдумывай. Верни "
    "строго JSON-массив объектов {i, value, confidence}: i — номер вопроса, "
    "value — ответ. Для kind select и one — точный текст одного из options; "
    "для many — точные тексты options через « | »; для check — «да» или "
    "«нет»; для combo — текст варианта, как он скорее всего называется. "
    "Учитывай type, hint и name поля: date — ГГГГ-ММ-ДД, number — только число. "
    "confidence — от 0 до 100, насколько ответ подтверждён фактами. Если "
    "фактов нет, value — пустая строка и confidence 0. Добавь source: "
    "«resume» — ответ прямо из резюме, «profile» — из анкеты кандидата, "
    "«learned» — кандидат сам отвечал на такой вопрос раньше, "
    "«inferred» — вывел из фактов, сказано не прямо. "
    "Отвечай на языке вопроса, даже если факты на другом языке."
)
SOURCES = ("resume", "profile", "learned", "inferred")
# В поле стоял черновик, а подтвердить его нечем: сам агент такое не отправит
# в режиме «если уверен».
DRAFT_CONF = 50


def settings(config: dict) -> dict:
    direct = config.get("direct") or {}
    out = {k: direct.get(k, v) for k, v in DEFAULTS.items()}
    if out["form_mode"] not in MODES:
        out["form_mode"] = "me"
    out["form_conf"] = int(out["form_conf"])
    return out


def site_of(link: str) -> str:
    """Компания на ATS: boards.greenhouse.io/<slug>/…, jobs.lever.co/<slug>/…"""
    parsed = urlparse(link)
    return f"{parsed.hostname}/{parsed.path.strip('/').split('/')[0]}"


def decide(
    prefs: dict, missing: int, confidences: list[int], known_site: bool
) -> str:
    """submit — жать «Отправить»; check — заполнено, решает человек;
    need — без человека не заполнить."""
    if missing:
        return "need"
    if prefs["form_mode"] == "me":
        return "check"
    if not known_site and not prefs["form_unknown"]:
        return "check"  # первая анкета на незнакомом сайте — человеку
    if prefs["form_mode"] == "agent":
        return "submit"
    return (
        "submit"
        if min(confidences, default=100) >= prefs["form_conf"]
        else "check"
    )


def parse_answers(text: str) -> dict[int, tuple[str, int, str]]:
    """i → (ответ, уверенность, откуда: resume | profile | inferred | "")."""
    try:
        data = json.loads(text[text.index("[") : text.rindex("]") + 1])
    except ValueError:
        return {}
    out = {}
    for item in data if isinstance(data, list) else []:
        try:
            value = str(item.get("value") or "").strip()
            conf = max(0, min(100, int(item.get("confidence") or 0)))
            src = str(item.get("source") or "")
            out[int(item["i"])] = (value, conf, src if src in SOURCES else "")
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
    return out


class FormStore:
    def __init__(self, output_folder: Path):
        self.path = Path(output_folder) / "forms.json"

    def all(self) -> dict[str, dict]:
        if not self.path.exists():
            return {}
        data = json.loads(self.path.read_text(encoding="utf-8"))
        for rec in data.values():
            # раньше непрочитанная форма сохранялась как «заполнено на 100%»
            if rec.get("state") == "check" and not (
                rec.get("fields") or rec.get("answers")
            ):
                rec.update(state="need", note=_NO_QUESTIONS, confidence=0)
        return data

    def set(self, link: str, **fields: Any) -> dict:
        data = self.all()
        now = datetime.now().astimezone().isoformat(timespec="seconds")
        data[link] = {**data.get(link, {}), **fields, "at": now}
        self.path.write_text(
            json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        return data[link]

    def known_sites(self) -> builtins.set[str]:
        return {
            site_of(k)
            for k, r in self.all().items()
            if r.get("state") == "gone"
        }

    def add_chat(
        self,
        link: str,
        company: str,
        title: str,
        chat_id: str,
        note: str = "Пришла в чат hh",
    ) -> bool:
        """Форма из чата в очередь; уже известную не трогаем."""
        if link in self.all():
            return False
        self.set(
            link,
            company=company,
            title=title,
            chat_id=chat_id,
            source="chat",
            state="queued",
            note=note,
        )
        return True


def is_chat_form(link: str) -> bool:
    return any(h in link for h in CHAT_FORMS)


_LINK_RE = re.compile(r"https://[^\s)<>\"]+[^\s)<>\".,;]")


def collect_chat_forms(chats: list[dict], store: FormStore) -> int:
    """Google/Яндекс формы из последних сообщений работодателей в чатах hh
    (тот же список, что видят «Отклики») — в очередь агента."""
    added = 0
    for c in chats:
        if c.get("mine") or c.get("state") == "DISCARD":
            continue
        for link in _LINK_RE.findall(c.get("last") or ""):
            if is_chat_form(link):
                added += store.add_chat(
                    link,
                    c.get("company", ""),
                    c.get("title", ""),
                    str(c.get("id", "")),
                )
    return added


def chat_queue(store: FormStore) -> list[dict]:
    """Формы из чатов, до которых агент ещё не дошёл."""
    return [
        {
            "link": k,
            "title": r.get("title", ""),
            "company": r.get("company", ""),
        }
        for k, r in store.all().items()
        if r.get("source") == "chat" and r.get("state") in ("queued", "fill")
    ]


# Ушла, не вышла или ждёт человека — агент к анкете сам не возвращается.
_DECIDED = ("gone", "fail", "need", "check")


def queue(book_cards: dict, store: FormStore) -> list[dict]:
    """Вакансии из Базы с анкетой на Greenhouse/Lever, ещё не ушедшие и не
    отданные человеку."""
    done = store.all()
    out = []
    for card in book_cards.values():
        for v in card.get("vacancies") or []:
            link = v.get("link") or ""
            if v.get("source") != "direct" or not any(
                h in link for h in FILLABLE
            ):
                continue
            if (done.get(link) or {}).get("state") in _DECIDED:
                continue
            out.append(
                {
                    "link": link,
                    "title": v.get("title", ""),
                    "company": card.get("company", ""),
                }
            )
    return out


def _wait_questions(driver) -> None:
    """Короткая ссылка forms.gle сначала перенаправляет на форму: 3 секунд не
    хватало, и анкета без вопросов считалась заполненной на 100%. Ждём сами
    вопросы, вход или кнопку «Далее»/«Отправить»."""
    deadline = time.time() + PAGE_WAIT_SECONDS
    while time.time() < deadline:
        if (
            any(h in (driver.current_url or "") for h in _LOGIN_HOSTS)
            or driver.execute_script(_LOGIN_JS)
            or driver.execute_script(QUESTIONS_JS)
            or driver.execute_script(_HAS_JS, f"{_NEXT_RE}|{_SUBMIT_RE}")
        ):
            time.sleep(1)  # остальные поля дорисовываются следом
            return
        time.sleep(1)


def open_page(driver, link: str) -> list[str]:
    """Формы из чатов: стандартных полей нет — открыть и дождаться вопросов."""
    driver.get(link)
    _wait_questions(driver)
    return ["page"]


def _click(driver, pattern: str) -> bool:
    if not driver.execute_script(_CLICK_JS, pattern):
        return False
    time.sleep(2)
    _wait_questions(driver)
    return True


def submit(driver) -> str:
    """Жмёт «Отправить» и ждёт подтверждения: gone | captcha | unconfirmed | no-button."""
    from selenium.webdriver.common.by import By

    before = driver.current_url
    buttons = [
        b
        for b in driver.find_elements(
            By.CSS_SELECTOR,
            "button[type=submit], #btn-submit, input[type=submit]",
        )
        if b.is_displayed()
    ]
    if buttons:
        buttons[-1].click()
    elif not driver.execute_script(_CLICK_JS, _SUBMIT_RE):
        return "no-button"
    deadline = time.time() + SUBMIT_WAIT_SECONDS
    while time.time() < deadline:
        time.sleep(1)
        if driver.execute_script(_CAPTCHA_JS):
            return "captcha"
        text = driver.find_element(By.TAG_NAME, "body").text.casefold()
        moved = driver.current_url != before and any(
            part in driver.current_url for part in _DONE_URLS
        )
        if moved or any(w in text for w in _DONE_WORDS):
            return "gone"
    return "unconfirmed"


_NO_QUESTIONS = "Вопросы не загрузились — попробуйте ещё раз"
_SUBMIT_NOTES = {
    "captcha": "Сайт просит капчу — пройдите сами",
    "unconfirmed": "Сайт не подтвердил отправку — проверьте, ушла ли анкета",
    "no-button": "Не нашёл кнопку отправки — откройте сами",
}


def fill_pages(
    driver,
    answer: Callable[[list[dict]], dict[int, tuple]],
    log: dict[str, str],
    progress: Callable[[str], Any] = lambda note: None,
    fields: Optional[list[dict]] = None,
    own: Callable[[list[dict]], dict[int, tuple]] = lambda qs: {},
) -> tuple[int, list[int]]:
    """Заполняет страницу за страницей до последней (с «Отправить»).
    Возвращает (сколько обязательных без ответа, уверенности ответов);
    ответы пишет в log: подпись вопроса → ответ; progress — текущий шаг;
    fields — копия формы для чата: вопрос, тип, варианты, ответ, уверенность, откуда.
    """
    missing, confidences = 0, []
    fields = [] if fields is None else fields
    for page in range(MAX_PAGES):
        questions = [
            *(driver.execute_script(QUESTIONS_JS) or []),
            *(driver.execute_script(UNREAD_JS) or []),
        ]
        for q in questions:
            if q.get("kind") == "combo" and q.get("type") == "button":
                q["options"] = read_options(driver, q)
        # Сайт хранит черновик: заполненное поле сверяем со своим ответом, а не
        # пропускаем. Свои ответы с прошлого шага, что ещё на экране, — мимо.
        had = {q["i"] for q in questions if q.pop("had", False)}
        questions = [
            q for q in questions if q["i"] not in had or q["label"] not in log
        ]
        rows = [
            {
                "label": q["label"],
                "kind": q.get("kind", "text"),
                "options": q.get("options") or [],
                "required": q.get("required", True),
                "value": "",
                "conf": 0,
                "src": "",
                "page": page + 1,
            }
            for q in questions
        ]
        for q, row in zip(
            questions, rows
        ):  # тип поля — для копии формы в чате
            row["type"] = q.get("type", "")
        fields.extend(rows)
        if questions:
            progress(
                f"Подбираю ответы на {len(questions)} вопр."
                + (f" · страница {page + 1}" if page else "")
            )
        mine = own(questions) if questions else {}
        rest = [
            q
            for q in questions
            if q["i"] not in mine and q.get("kind") != "file"
        ]  # файл ИИ не выдумает
        answers = {**(answer(rest) if rest else {}), **mine}
        for q, row in zip(questions, rows):
            value, conf, *src = answers.get(q["i"], ("", 0))
            shown = (
                driver.execute_script(READ_JS, q["i"]) or ""
                if q["i"] in had
                else ""
            )
            kind = q.get("kind", "text")
            if shown and (kind == "file" or not value or same(value, shown)):
                if kind == "file":
                    conf, src = 100, ["resume"]
                elif not value:
                    conf, src = DRAFT_CONF, ["draft"]
                confidences.append(conf)
                log[q["label"]] = shown
                row.update(value=shown, conf=conf, src=src[0] if src else "")
                continue
            if value and not put(driver, q, value):
                row.update(note=f"Не смог вписать «{value[:60]}»")
                missing += q.get("required", True)
            elif value:
                shown = driver.execute_script(READ_JS, q["i"]) or ""
                if not shown:  # сайт отмечает выбор с задержкой
                    time.sleep(0.6)
                    shown = driver.execute_script(READ_JS, q["i"]) or ""
                if not stuck(value, shown, q.get("kind", "text")):
                    row.update(note=f"Сайт не принял «{value[:60]}»")
                    missing += q.get("required", True)
                    continue
                confidences.append(conf)
                value = Path(value).name if q.get("kind") == "file" else value
                log[q["label"]] = value
                row.update(value=value, conf=conf, src=src[0] if src else "")
            elif q.get("required", True):
                missing += 1
        progress(f"Заполнил ответов: {len(log)}")
        if missing or not _click(driver, _NEXT_RE):
            break
    return missing, confidences


class _Suspicious(Exception):
    """Анкета просит номера документов или карты: не заполняем и не шлём."""


def process(
    driver,
    item: dict,
    prefs: dict,
    store: FormStore,
    prefill: Callable[[Any, str], list[str]],
    ask: Callable[[str, str], str],
    facts: str | Callable[[], str],
    send: Callable[[Any], str] = submit,
    own: Optional[Callable[[list[dict]], dict[int, tuple]]] = None,
    resume: Callable[[], str] = lambda: "",
) -> dict:
    """Одна анкета: заполнить, решить, при необходимости отправить."""
    link = item["link"]
    base = {"company": item["company"], "title": item["title"]}
    who = item["company"] or site_of(link)

    def said(text: str, why: str = "", conf: Optional[int] = None) -> None:
        agent_journal.note(
            store.path.parent,
            "form",
            text,
            why,
            conf,
            link=link,
            chat=item.get("chat_id", ""),
        )

    said(f"Заполняю анкету · {who}")
    store.set(link, note="Открываю форму")
    if not prefill(driver, link):
        said(
            f"Не узнал форму · {who}",
            "это не Google и не Яндекс Форма, или страница не открылась",
        )
        return store.set(
            link,
            **base,
            state="need",
            note="Форма не распознана — откройте сами",
        )
    if any(
        h in (driver.current_url or "") for h in _LOGIN_HOSTS
    ) or driver.execute_script(_LOGIN_JS):
        said(
            f"Форма просит войти · {who}",
            "пароль вводите только вы: нажмите «Войти» на карточке анкеты",
        )
        return store.set(
            link,
            **base,
            state="need",
            note="Форма просит войти в аккаунт",
        )

    if driver.execute_script(_CAPTCHA_JS):
        said(
            f"Сайт показал капчу · {who}",
            "капчу агент не проходит — откройте и пройдите сами",
        )
        return store.set(
            link,
            **base,
            state="need",
            note="Сайт просит капчу — пройдите сами",
        )

    def by_ai(questions: list[dict]) -> dict[int, tuple[str, int, str]]:
        # незнакомое поле без вариантов — вопрос человеку, а не догадка ИИ
        questions = [q for q in questions if q.get("kind") != "unread"]
        if not questions:
            return {}
        about = facts() if callable(facts) else facts
        try:
            return parse_answers(
                ask(
                    ANSWER_PROMPT,
                    f"{about}\n\nВопросы:\n{json.dumps(questions, ensure_ascii=False)}",
                )
            )
        except (
            Exception
        ):  # noqa: BLE001 — нейросеть недоступна: вопросы человеку
            return {}

    def mine(questions: list[dict]) -> dict[int, tuple]:
        if asked := asks_documents(questions):
            raise _Suspicious("; ".join(asked)[:120])
        return own(questions) if own else {}

    log: dict[str, str] = {}
    fields: list[dict] = []
    store.set(link, note="Читаю вопросы", answers={}, fields=[])
    # шаг, вопросы и ответы пишем по ходу — чат показывает живую копию формы
    try:
        missing, confidences = fill_pages(
            driver,
            by_ai,
            log,
            lambda note: store.set(
                link,
                note=note,
                answers=dict(log),
                fields=[dict(f) for f in fields],
            ),
            fields,
            own=mine,
        )
    except _Suspicious as e:
        said(f"Отсеял анкету · {who}", f"просят документы: {e}")
        return store.set(
            link,
            **base,
            state="fail",
            answers={},
            fields=[],
            confidence=0,
            note=f"Похоже на мошенников, просят: {e}",
        )
    if not fields:
        said(f"Не увидел вопросов · {who}", "форма не загрузилась или закрыта")
        return store.set(
            link,
            **base,
            state="need",
            note=_NO_QUESTIONS,
        )
    base["fields"] = fields
    base["resume"] = resume()  # по какому резюме отвечал — видно в карточке
    confidence = min(confidences, default=100)
    base["answers"] = (
        log  # для «Проверьте»: окно откроется уже с этими ответами
    )
    verdict = decide(
        prefs, missing, confidences, site_of(link) in store.known_sites()
    )
    skipped = _skipped(fields)
    if verdict == "submit" and skipped:
        verdict = "check"
    if verdict == "need":
        note = f"Без вас не заполнить: вопросов — {missing}"
        said(
            f"Нужна ваша помощь · {who}",
            f"не нашёл ответа на обязательные вопросы: {missing}",
            confidence,
        )
        return store.set(
            link, **base, state="need", confidence=confidence, note=note
        )
    if verdict == "check":
        note = f"Заполнено, уверенность {confidence}% — проверьте и отправьте"
        if skipped:
            note = "Посмотрите поля без ответа: " + "; ".join(skipped)[:150]
        why = (
            f"не справился с полями: {'; '.join(skipped)[:300]}"
            if skipped
            else (
                "режим «только после меня» — отправляете вы"
                if prefs["form_mode"] == "me"
                else (
                    "первая анкета на этом сайте — по вашей настройке её проверяете вы"
                    if site_of(link) not in store.known_sites()
                    and not prefs["form_unknown"]
                    else f"уверенность {confidence}% ниже вашего порога {prefs['form_conf']}%"
                )
            )
        )
        said(f"Заполнил анкету · {who}", why, confidence)
        return store.set(
            link, **base, state="check", confidence=confidence, note=note
        )
    result = send(driver)
    if result == "gone":
        said(
            f"Отправил анкету · {who}",
            f"уверенность {confidence}% и ваш режим разрешает отправлять самому",
            confidence,
        )
        return store.set(
            link,
            **base,
            state="gone",
            by="agent",
            confidence=confidence,
            note="Агент отправил сам",
        )
    said(f"Не смог отправить · {who}", _SUBMIT_NOTES[result], confidence)
    return store.set(
        link,
        **base,
        state="need",
        confidence=confidence,
        note=_SUBMIT_NOTES[result],
    )


def set_answer(store: FormStore, link: str, label: str, value: str) -> dict:
    """Правка ответа из чата: «Отправить» отправит уже с ним."""
    rec = store.all().get(link)
    if rec is None:
        raise KeyError(link)
    answers = {**(rec.get("answers") or {}), label: value}
    if not value:
        answers.pop(label, None)
    fields = [
        (
            {**f, "value": value, "conf": 100, "src": "you"}
            if f.get("label") == label
            else f
        )
        for f in rec.get("fields") or []
    ]
    extra = {}
    if (
        rec.get("state") == "need"
        and fields
        and not any(
            f.get("required", True) and not f.get("value") for f in fields
        )
    ):
        extra = {
            "state": "check",
            "note": "Все ответы есть — проверьте и отправьте",
        }  # человек ответил на всё
    return store.set(link, answers=answers, fields=fields, **extra)


def _skipped(fields: list[dict]) -> list[str]:
    """Поля, которые агент не распознал или не смог вписать: даже необязательное
    такое поле он молча не пропускает — сначала его видит человек."""
    return [
        f["label"]
        for f in fields
        if not f.get("value") and (f.get("note") or f.get("kind") == "unread")
    ]


def _saved_first(
    answers: dict[str, str],
    own: Callable[[list[dict]], dict[int, tuple]],
) -> tuple[Callable, Callable]:
    """Ответы из карточки важнее своих: человек мог их поправить. Файл
    карточка знает только по имени — путь к нему даёт own."""

    def saved(questions: list[dict]) -> dict[int, tuple]:
        return {
            q["i"]: (answers[q["label"]], 100, "you")
            for q in questions
            if q["label"] in answers
        }

    def mine(questions: list[dict]) -> dict[int, tuple]:
        return own(
            [
                q
                for q in questions
                if q.get("kind") == "file" or q["label"] not in answers
            ]
        )

    return saved, mine


def fill_saved(
    driver,
    link: str,
    answers: dict[str, str],
    own: Optional[Callable[[list[dict]], dict[int, tuple]]] = None,
) -> dict[str, str]:
    """Окно для человека: форма с ответами агента, «Отправить» жмёт он.
    Возвращает, что агент вписал: остальное — ответы человека."""
    open_page(driver, link)
    log: dict[str, str] = {}
    fields: list[dict] = []
    saved, mine = _saved_first(answers, own or (lambda qs: {}))
    fill_pages(driver, saved, log, fields=fields, own=mine)
    drafts = {f["label"] for f in fields if f["src"] == "draft"}
    return {k: v for k, v in log.items() if k not in drafts}


def send_saved(
    driver,
    link: str,
    store: FormStore,
    own: Callable[[list[dict]], dict[int, tuple]],
    send: Callable[[Any], str] = submit,
) -> dict:
    """Человек нажал «Отправить» в карточке: вписывает ровно те ответы,
    которые он видел, и отправляет. Форма разошлась с карточкой — не шлёт."""

    def stop(state: str, note: str, **more: Any) -> dict:
        return store.set(link, state=state, note=note, **more)

    answers = (store.all().get(link) or {}).get("answers") or {}
    open_page(driver, link)
    if any(
        h in (driver.current_url or "") for h in _LOGIN_HOSTS
    ) or driver.execute_script(_LOGIN_JS):
        return stop("need", "Форма просит войти в аккаунт")
    if driver.execute_script(_CAPTCHA_JS):
        return stop("need", _SUBMIT_NOTES["captcha"])
    log: dict[str, str] = {}
    fields: list[dict] = []
    saved, _ = _saved_first(answers, own)
    # сам агент добавляет только файл: остальное человек видел в карточке
    missing, _ = fill_pages(
        driver,
        saved,
        log,
        fields=fields,
        own=lambda qs: own([q for q in qs if q.get("kind") == "file"]),
    )
    unseen = [f for f in fields if f["value"] and f["label"] not in answers]
    if not fields:
        return stop("check", "Вопросы не загрузились — попробуйте ещё раз")
    # ответ человека, который не встал в поле, молча не теряем
    lost = [f for f in fields if f.get("note") and not f["value"]]
    if missing or unseen or lost:
        return stop(
            "need" if missing else "check",
            (
                f"Не отправил: {lost[0]['note'].lower()} — {lost[0]['label'][:60]}"
                if lost
                else "Не отправил: анкета отличается от карточки — проверьте ответы"
            ),
            answers=log,
            fields=fields,
        )
    store.set(link, note="Отправляю")
    try:
        result = send(driver)
    except Exception:  # noqa: BLE001 — кнопка могла уже сработать
        result = "unconfirmed"
    if result != "gone":
        return stop("need", _SUBMIT_NOTES[result])
    return stop("gone", "Вы отправили из чата", by="you")


_EMPTY_COMBO = re.compile(r"select|choose|выберите", re.I)


def watch_sending(
    store: FormStore,
    link: str,
    known: dict[str, str],
    on_sent: Callable[[dict[str, str]], Any],
) -> Callable[[Any], bool]:
    """Следит за окном, где человек проверяет анкету: запоминает, что стоит в
    полях, и замечает отправку. on_sent получает ответы, которые вписал или
    исправил человек. Возвращает функцию для опроса: True — анкета ушла."""
    seen: dict[str, tuple[str, str]] = {}
    empty = [0]

    def look(driver: Any) -> bool:
        from selenium.webdriver.common.by import By

        url = driver.current_url or ""
        if any(h in url for h in _LOGIN_HOSTS) or driver.execute_script(
            _LOGIN_JS
        ):
            return False  # страница входа — не анкета, её поля не читаем
        rows = driver.execute_script(SNAPSHOT_JS) or []
        for r in rows:
            seen[r["label"]] = (r["kind"], r["value"])
        if rows or not seen:
            empty[0] = 0
            return False
        # полей больше нет: это подтверждение или просто другая страница?
        text = driver.find_element(By.TAG_NAME, "body").text.casefold()
        if not any(w in text for w in _DONE_WORDS):
            # адрес formResponse у Google бывает и между страницами анкеты,
            # поэтому одному адресу верим со второго взгляда
            empty[0] += any(p in url for p in _DONE_URLS)
            if empty[0] < 2:
                return False
        mine = {
            label: value
            for label, (kind, value) in seen.items()
            if value
            and not (kind == "check" and value == "нет")
            and not (kind == "combo" and _EMPTY_COMBO.match(value))
            and not (label in known and stuck(known[label], value, "text"))
        }
        rec = store.all().get(link) or {}
        fields = [
            (
                {**f, "value": mine[f["label"]], "conf": 100, "src": "you"}
                if f.get("label") in mine
                else f
            )
            for f in rec.get("fields") or []
        ]
        store.set(
            link,
            state="gone",
            by="you",
            note="Вы проверили и отправили",
            answers={**(rec.get("answers") or {}), **mine},
            fields=fields,
        )
        agent_journal.note(
            store.path.parent,
            "form",
            f"Анкета отправлена · {rec.get('company') or site_of(link)}",
            "вы проверили и отправили сами",
            link=link,
            chat=rec.get("chat_id", ""),
        )
        on_sent(
            {
                label: value
                for label, value in mine.items()
                if worth_learning(label, seen[label][0], value)
            }
        )
        return True

    return look


def run(
    items: list[dict],
    prefs: dict,
    store: FormStore,
    new_driver: Callable[[], Any],
    prefill: Callable[[Any, str], list[str]],
    ask: Callable[[str, str], str],
    facts: str | Callable[[], str],
    stop: Optional[Callable[[], bool]] = None,
    own: Optional[Callable[[list[dict]], dict[int, tuple]]] = None,
    resume: Callable[[], str] = lambda: "",
) -> dict[str, int]:
    counts: dict[str, int] = {}
    driver = new_driver()
    try:
        for item in items:
            if stop and stop():
                break
            store.set(
                item["link"],
                company=item["company"],
                title=item["title"],
                state="fill",
                note="Агент заполняет",
            )
            try:
                state = process(
                    driver,
                    item,
                    prefs,
                    store,
                    prefill,
                    ask,
                    facts,
                    own=own,
                    resume=resume,
                )["state"]
            except (
                Exception
            ) as e:  # noqa: BLE001 — одна анкета не валит остальные
                state = store.set(
                    item["link"], state="need", note=f"Ошибка: {str(e)[:120]}"
                )["state"]
            counts[state] = counts.get(state, 0) + 1
    finally:
        try:
            driver.quit()
        except Exception:  # noqa: BLE001
            pass
    return counts
