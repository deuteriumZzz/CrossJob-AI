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

import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import urlparse

from src import agent_journal

FILLABLE = ("greenhouse.io", "lever.co")
CHAT_FORMS = ("docs.google.com/forms", "forms.gle", "forms.yandex.ru")
MODES = ("me", "sure", "agent")
DEFAULTS = {"form_mode": "me", "form_conf": 80, "form_unknown": True}
SUBMIT_WAIT_SECONDS = 15

# Незаполненные вопросы страницы: текст, список, один вариант (one), несколько
# (many), одна галочка (check). Обычные поля и ARIA (Google Forms) одинаково.
# Подпись вопроса — текст самого большого блока вокруг поля, где нет полей
# других вопросов (у Яндекс и Google Форм подпись не в <label>).
# Поля помечаем data-cj-q (номер вопроса), варианты — ещё и data-cj-o.
_QUESTIONS_JS = """
const FIELD = 'input,textarea,select,[role=radio],[role=checkbox]';
const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
const skip = e => ['hidden', 'submit', 'button', 'file', 'search', 'password'].includes((e.type || '').toLowerCase());
const fields = [...document.querySelectorAll(FIELD)].filter(e => visible(e) && !skip(e));
const isChoice = e => ['radio', 'checkbox'].includes(e.type) || e.matches('[role=radio],[role=checkbox]');
const optText = e => (e.getAttribute('aria-label') || e.getAttribute('data-value') || e.getAttribute('data-answer-value')
  || (e.closest('label') || {}).innerText || (e.id && (document.querySelector(`label[for="${CSS.escape(e.id)}"]`) || {}).innerText) || '').trim();
const groups = [], seen = new Set();
for (const e of fields) {
  if (seen.has(e)) continue;
  let members = [e];
  if (isChoice(e)) {
    const box = e.name ? null : e.closest('[role=radiogroup],[role=group],[role=list],[role=listitem],fieldset');
    members = fields.filter(f => isChoice(f) && (e.name ? f.name === e.name : box && box.contains(f)));
    if (!members.length) members = [e];
  }
  members.forEach(m => seen.add(m));
  groups.push(members);
}
const out = [];
groups.forEach(members => {
  const e = members[0];
  let block = e;
  while (block.parentElement && block.parentElement !== document.body
    && fields.every(f => members.includes(f) || !block.parentElement.contains(f))) block = block.parentElement;
  const options = members.filter(isChoice).map(optText);
  let label = (block.innerText || '');
  options.forEach(o => { if (o && members.length > 1) label = label.replace(o, ''); });
  label = label.replace(/Обязательное поле|This is a required question|Обязательный вопрос/gi, '')
    .replace(/\\s+/g, ' ').trim().replace(/^\\*\\s*|\\s*\\*$/g, '');
  const required = members.some(m => m.required || m.getAttribute('aria-required') === 'true')
    || !!block.querySelector('[aria-required=true]') || /(^|\\s)\\*(\\s|$)/.test(block.innerText || '');
  const checked = m => m.checked || m.getAttribute('aria-checked') === 'true';
  let kind;
  if (!isChoice(e)) {
    if (e.value) return;
    kind = e.tagName === 'SELECT' ? 'select' : 'text';
  } else {
    if (members.some(checked) && !(members.length === 1)) return;
    kind = members.length === 1 ? 'check' : (e.type === 'checkbox' || e.matches('[role=checkbox]')) ? 'many' : 'one';
    if (kind === 'check' && checked(e)) return;
  }
  const i = out.length;
  members.forEach(m => { m.setAttribute('data-cj-q', i); if (isChoice(m)) m.setAttribute('data-cj-o', optText(m)); });
  out.push({ i, kind, required, label: (label || optText(e) || e.name || '').slice(0, 400),
    options: kind === 'select' ? [...e.options].map(o => o.text.trim()).filter(Boolean) : kind === 'check' ? ['да', 'нет'] : options });
});
return out;
"""

_FILL_JS = """
const [i, value] = arguments;
const all = [...document.querySelectorAll(`[data-cj-q="${i}"]`)]; if (!all.length) return false;
const e = all[0], norm = s => (s || '').trim().toLowerCase().replace(/\\s+/g, ' ');
const click = m => { (m.closest('label') || m).click(); return true; };
const on = m => m.checked || m.getAttribute('aria-checked') === 'true';
if (all.length > 1 || e.type === 'radio' || e.type === 'checkbox' || e.matches('[role=radio],[role=checkbox]')) {
  if (all.length === 1 && !e.matches('[role=radio]') && e.type !== 'radio') {  // одна галочка: да/нет
    const yes = /^(да|yes|true|есть)/i.test(value.trim());
    if (yes !== on(e)) click(e);
    return true;
  }
  const wanted = value.split(/\\s*[|;]\\s*/).map(norm).filter(Boolean);
  const hit = all.filter(m => wanted.includes(norm(m.getAttribute('data-cj-o'))));
  if (!hit.length) return false;
  hit.forEach(m => { if (!on(m)) click(m); });
  return true;
}
if (e.tagName === 'SELECT') {
  const o = [...e.options].find(o => norm(o.text) === norm(value)); if (!o) return false;
  e.value = o.value;
} else {
  const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, value);
}
e.dispatchEvent(new Event('input', { bubbles: true }));
e.dispatchEvent(new Event('change', { bubbles: true }));
e.dispatchEvent(new Event('blur', { bubbles: true }));
return true;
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
    "ответ отправлен",
    "форма отправлена",
)
_LOGIN_HOSTS = ("accounts.google.com", "passport.yandex", "id.yandex")

ANSWER_PROMPT = (
    "Ты заполняешь анкету кандидата на сайте работодателя. Отвечай только "
    "по фактам из резюме и анкеты кандидата, ничего не выдумывай. Верни "
    "строго JSON-массив объектов {i, value, confidence}: i — номер вопроса, "
    "value — ответ. Для kind select и one — точный текст одного из options; "
    "для many — точные тексты options через « | »; для check — «да» или "
    "«нет». "
    "confidence — от 0 до 100, насколько ответ подтверждён фактами. Если "
    "фактов нет, value — пустая строка и confidence 0. Добавь source: "
    "«resume» — ответ прямо из резюме, «profile» — из анкеты кандидата, "
    "«learned» — кандидат сам отвечал на такой вопрос раньше, "
    "«inferred» — вывел из фактов, сказано не прямо."
)
SOURCES = ("resume", "profile", "learned", "inferred")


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


def decide(prefs: dict, missing: int, confidences: list[int], known_site: bool) -> str:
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
    return "submit" if min(confidences, default=100) >= prefs["form_conf"] else "check"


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
        return json.loads(self.path.read_text(encoding="utf-8"))

    def set(self, link: str, **fields: Any) -> dict:
        data = self.all()
        now = datetime.now().astimezone().isoformat(timespec="seconds")
        data[link] = {**data.get(link, {}), **fields, "at": now}
        self.path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        return data[link]

    def known_sites(self) -> set[str]:
        return {site_of(k) for k, r in self.all().items() if r.get("state") == "gone"}

    def add_chat(self, link: str, company: str, title: str, chat_id: str,
                 note: str = "Пришла в чат hh") -> bool:
        """Форма из чата в очередь; уже известную не трогаем."""
        if link in self.all():
            return False
        self.set(link, company=company, title=title, chat_id=chat_id, source="chat",
                 state="queued", note=note)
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
                added += store.add_chat(link, c.get("company", ""), c.get("title", ""), str(c.get("id", "")))
    return added


def queue(book_cards: dict, store: FormStore) -> list[dict]:
    """Вакансии из Базы с анкетой на Greenhouse/Lever и формы из чатов hh,
    ещё не ушедшие и не отданные человеку."""
    done = store.all()
    out = []
    for card in book_cards.values():
        for v in card.get("vacancies") or []:
            link = v.get("link") or ""
            if v.get("source") != "direct" or not any(h in link for h in FILLABLE):
                continue
            if (done.get(link) or {}).get("state") in ("gone", "fail"):
                continue
            out.append({"link": link, "title": v.get("title", ""), "company": card.get("company", "")})
    out += [
        {"link": k, "title": r.get("title", ""), "company": r.get("company", "")}
        for k, r in done.items()
        if r.get("source") == "chat" and r.get("state") in ("queued", "fill")
    ]
    return out


def open_page(driver, link: str) -> list[str]:
    """Формы из чатов: стандартных полей нет — просто открыть и дождаться."""
    driver.get(link)
    time.sleep(3)
    return ["page"]


def _click(driver, pattern: str) -> bool:
    if not driver.execute_script(_CLICK_JS, pattern):
        return False
    time.sleep(2)
    return True


def submit(driver) -> str:
    """Жмёт «Отправить» и ждёт подтверждения: gone | captcha | unconfirmed | no-button."""
    from selenium.webdriver.common.by import By

    before = driver.current_url
    buttons = [
        b
        for b in driver.find_elements(By.CSS_SELECTOR, "button[type=submit], #btn-submit, input[type=submit]")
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
        moved = driver.current_url != before and ("confirmation" in driver.current_url or "formResponse" in driver.current_url)
        if moved or any(w in text for w in _DONE_WORDS):
            return "gone"
    return "unconfirmed"


_SUBMIT_NOTES = {
    "captcha": "Сайт просит капчу — пройдите сами",
    "unconfirmed": "Сайт не подтвердил отправку — проверьте, ушла ли анкета",
    "no-button": "Не нашёл кнопку отправки — откройте сами",
}


def fill_pages(driver, answer: Callable[[list[dict]], dict[int, tuple]], log: dict[str, str],
               progress: Callable[[str], None] = lambda note: None,
               fields: Optional[list[dict]] = None) -> tuple[int, list[int]]:
    """Заполняет страницу за страницей до последней (с «Отправить»).
    Возвращает (сколько обязательных без ответа, уверенности ответов);
    ответы пишет в log: подпись вопроса → ответ; progress — текущий шаг;
    fields — копия формы для чата: вопрос, тип, варианты, ответ, уверенность, откуда."""
    missing, confidences = 0, []
    fields = [] if fields is None else fields
    for page in range(MAX_PAGES):
        questions = driver.execute_script(_QUESTIONS_JS) or []
        rows = [{"label": q["label"], "kind": q.get("kind", "text"), "options": q.get("options") or [],
                 "required": q.get("required", True), "value": "", "conf": 0, "src": "", "page": page + 1} for q in questions]
        fields.extend(rows)
        if questions:
            progress(f"Подбираю ответы на {len(questions)} вопр." + (f" · страница {page + 1}" if page else ""))
        answers = answer(questions) if questions else {}
        for q, row in zip(questions, rows):
            value, conf, *rest = answers.get(q["i"], ("", 0))
            if value and driver.execute_script(_FILL_JS, q["i"], value):
                confidences.append(conf)
                log[q["label"]] = value
                row.update(value=value, conf=conf, src=rest[0] if rest else "")
            elif q.get("required", True):
                missing += 1
        progress(f"Заполнил ответов: {len(log)}")
        if missing or not _click(driver, _NEXT_RE):
            break
    return missing, confidences


def process(
    driver,
    item: dict,
    prefs: dict,
    store: FormStore,
    prefill: Callable[[Any, str], list[str]],
    ask: Callable[[str, str], str],
    facts: str,
    send: Callable[[Any], str] = submit,
) -> dict:
    """Одна анкета: заполнить, решить, при необходимости отправить."""
    link = item["link"]
    base = {"company": item["company"], "title": item["title"]}
    who = item["company"] or site_of(link)

    def said(text: str, why: str = "", conf: Optional[int] = None) -> None:
        agent_journal.note(store.path.parent, "form", text, why, conf, link=link, chat=item.get("chat_id", ""))

    said(f"Заполняю анкету · {who}")
    store.set(link, note="Открываю форму")
    if not prefill(driver, link):
        said(f"Не узнал форму · {who}", "это не Google и не Яндекс Форма, или страница не открылась")
        return store.set(link, **base, state="need", note="Форма не распознана — откройте сами")
    if any(h in (driver.current_url or "") for h in _LOGIN_HOSTS):
        said(f"Форма просит войти · {who}", "входить в ваш аккаунт агент не будет — откройте сами")
        return store.set(link, **base, state="need", note="Форма просит войти в аккаунт — откройте сами")

    def by_ai(questions: list[dict]) -> dict[int, tuple[str, int]]:
        try:
            return parse_answers(ask(ANSWER_PROMPT, f"{facts}\n\nВопросы:\n{json.dumps(questions, ensure_ascii=False)}"))
        except Exception:  # noqa: BLE001 — нейросеть недоступна: вопросы человеку
            return {}

    log: dict[str, str] = {}
    fields: list[dict] = []
    store.set(link, note="Читаю вопросы", answers={}, fields=[])
    # шаг, вопросы и ответы пишем по ходу — чат показывает живую копию формы
    missing, confidences = fill_pages(driver, by_ai, log,
                                      lambda note: store.set(link, note=note, answers=dict(log), fields=[dict(f) for f in fields]), fields)
    base["fields"] = fields
    confidence = min(confidences, default=100)
    base["answers"] = log  # для «Проверьте»: окно откроется уже с этими ответами
    verdict = decide(prefs, missing, confidences, site_of(link) in store.known_sites())
    if verdict == "need":
        note = f"Без вас не заполнить: вопросов — {missing}"
        said(f"Нужна ваша помощь · {who}", f"не нашёл ответа на обязательные вопросы: {missing}", confidence)
        return store.set(link, **base, state="need", confidence=confidence, note=note)
    if verdict == "check":
        note = f"Заполнено, уверенность {confidence}% — проверьте и отправьте"
        why = ("режим «только после меня» — отправляете вы" if prefs["form_mode"] == "me"
               else "первая анкета на этом сайте — по вашей настройке её проверяете вы"
               if site_of(link) not in store.known_sites() and not prefs["form_unknown"]
               else f"уверенность {confidence}% ниже вашего порога {prefs['form_conf']}%")
        said(f"Заполнил анкету · {who}", why, confidence)
        return store.set(link, **base, state="check", confidence=confidence, note=note)
    result = send(driver)
    if result == "gone":
        said(f"Отправил анкету · {who}", f"уверенность {confidence}% и ваш режим разрешает отправлять самому", confidence)
        return store.set(link, **base, state="gone", by="agent", confidence=confidence, note="Агент отправил сам")
    said(f"Не смог отправить · {who}", _SUBMIT_NOTES[result], confidence)
    return store.set(link, **base, state="need", confidence=confidence, note=_SUBMIT_NOTES[result])


def set_answer(store: FormStore, link: str, label: str, value: str) -> dict:
    """Правка ответа из чата: «Проверить» откроет форму уже с ним."""
    rec = store.all().get(link)
    if rec is None:
        raise KeyError(link)
    answers = {**(rec.get("answers") or {}), label: value}
    if not value:
        answers.pop(label, None)
    fields = [{**f, "value": value, "conf": 100, "src": "you"} if f.get("label") == label else f for f in rec.get("fields") or []]
    extra = {}
    if rec.get("state") == "need" and fields and not any(f.get("required", True) and not f.get("value") for f in fields):
        extra = {"state": "check", "note": "Все ответы есть — проверьте и отправьте"}  # человек ответил на всё
    return store.set(link, answers=answers, fields=fields, **extra)


def fill_saved(driver, link: str, answers: dict[str, str]) -> None:
    """Окно для человека: форма с ответами агента, «Отправить» жмёт он."""
    open_page(driver, link)
    fill_pages(driver, lambda qs: {q["i"]: (answers[q["label"]], 100) for q in qs if q["label"] in answers}, {})


def run(
    items: list[dict],
    prefs: dict,
    store: FormStore,
    new_driver: Callable[[], Any],
    prefill: Callable[[Any, str], list[str]],
    ask: Callable[[str, str], str],
    facts: str,
    stop: Optional[Callable[[], bool]] = None,
) -> dict[str, int]:
    counts: dict[str, int] = {}
    driver = new_driver()
    try:
        for item in items:
            if stop and stop():
                break
            store.set(item["link"], company=item["company"], title=item["title"], state="fill", note="Агент заполняет")
            try:
                state = process(driver, item, prefs, store, prefill, ask, facts)["state"]
            except Exception as e:  # noqa: BLE001 — одна анкета не валит остальные
                state = store.set(item["link"], state="need", note=f"Ошибка: {str(e)[:120]}")["state"]
            counts[state] = counts.get(state, 0) + 1
    finally:
        try:
            driver.quit()
        except Exception:  # noqa: BLE001
            pass
    return counts
