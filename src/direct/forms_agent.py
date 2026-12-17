"""Агент анкет на сайтах компаний (Greenhouse, Lever).

Заполняет форму (стандартные поля — form_fill, вопросы компании — ИИ с
оценкой уверенности) и по режиму пользователя либо жмёт «Отправить», либо
оставляет анкету человеку. Капчу не проходит: если сайт её показал, анкета
уходит человеку («Нужны вы»). Состояние анкет — output/forms.json по ссылке.

Режимы (direct.form_mode): me — только после человека (по умолчанию);
sure — сам, если уверенность ИИ не ниже direct.form_conf; agent — всегда
сам, если все обязательные поля заполнены."""

from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import urlparse

FILLABLE = ("greenhouse.io", "lever.co")
MODES = ("me", "sure", "agent")
DEFAULTS = {"form_mode": "me", "form_conf": 80, "form_unknown": True, "form_notify": True}
SUBMIT_WAIT_SECONDS = 15

# Обязательные незаполненные поля формы. Каждому ставим data-cj-q с номером,
# чтобы потом заполнить именно его. Радио и галочки агент не выбирает.
_QUESTIONS_JS = """
const out = [];
const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
const labelOf = e => {
  const byFor = e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`);
  const box = byFor || e.closest('label') || e.closest('.application-question, .field, fieldset');
  return ((box && box.innerText) || e.getAttribute('aria-label') || e.name || '').trim().slice(0, 300);
};
const required = e => e.required || e.getAttribute('aria-required') === 'true'
  || /\\*\\s*$/.test(labelOf(e).split('\\n')[0] || '');
const groups = new Set();
document.querySelectorAll('input, textarea, select').forEach(e => {
  if (!visible(e) || !required(e)) return;
  const type = (e.type || '').toLowerCase();
  if (['hidden', 'submit', 'button', 'file', 'search'].includes(type)) return;
  if (type === 'radio' || type === 'checkbox') {
    const g = e.name || e.id; if (groups.has(g)) return; groups.add(g);
    if (!document.querySelector(`input[name="${CSS.escape(g)}"]:checked`))
      out.push({ i: out.length, kind: 'choice', label: labelOf(e), options: [] });
    return;
  }
  if (e.value) return;
  e.setAttribute('data-cj-q', out.length);
  out.push({ i: out.length, kind: e.tagName === 'SELECT' ? 'select' : 'text', label: labelOf(e),
    options: e.tagName === 'SELECT' ? [...e.options].map(o => o.text.trim()).filter(Boolean) : [] });
});
return out;
"""

_FILL_JS = """
const [i, value] = arguments;
const e = document.querySelector(`[data-cj-q="${i}"]`); if (!e) return false;
if (e.tagName === 'SELECT') {
  const o = [...e.options].find(o => o.text.trim() === value); if (!o) return false;
  e.value = o.value;
} else {
  const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, value);
}
e.dispatchEvent(new Event('input', { bubbles: true }));
e.dispatchEvent(new Event('change', { bubbles: true }));
return true;
"""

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
)

ANSWER_PROMPT = (
    "Ты заполняешь анкету кандидата на сайте работодателя. Отвечай только "
    "по фактам из резюме и анкеты кандидата, ничего не выдумывай. Верни "
    "строго JSON-массив объектов {i, value, confidence}: i — номер вопроса, "
    "value — ответ (для select — точный текст одного из options), "
    "confidence — от 0 до 100, насколько ответ подтверждён фактами. Если "
    "фактов нет, value — пустая строка и confidence 0."
)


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


def parse_answers(text: str) -> dict[int, tuple[str, int]]:
    try:
        data = json.loads(text[text.index("[") : text.rindex("]") + 1])
    except ValueError:
        return {}
    out = {}
    for item in data if isinstance(data, list) else []:
        try:
            value = str(item.get("value") or "").strip()
            conf = max(0, min(100, int(item.get("confidence") or 0)))
            out[int(item["i"])] = (value, conf)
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


def queue(book_cards: dict, store: FormStore) -> list[dict]:
    """Вакансии из Базы с анкетой на Greenhouse/Lever, ещё не ушедшие."""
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
    return out


def submit(driver) -> str:
    """Жмёт «Отправить» и ждёт подтверждения: gone | captcha | unconfirmed | no-button."""
    from selenium.webdriver.common.by import By

    buttons = [
        b
        for b in driver.find_elements(By.CSS_SELECTOR, "button[type=submit], #btn-submit, input[type=submit]")
        if b.is_displayed()
    ]
    if not buttons:
        return "no-button"
    before = driver.current_url
    buttons[-1].click()
    deadline = time.time() + SUBMIT_WAIT_SECONDS
    while time.time() < deadline:
        time.sleep(1)
        if driver.execute_script(_CAPTCHA_JS):
            return "captcha"
        text = driver.find_element(By.TAG_NAME, "body").text.casefold()
        moved = driver.current_url != before and "confirmation" in driver.current_url
        if moved or any(w in text for w in _DONE_WORDS):
            return "gone"
    return "unconfirmed"


_SUBMIT_NOTES = {
    "captcha": "Сайт просит капчу — пройдите сами",
    "unconfirmed": "Сайт не подтвердил отправку — проверьте, ушла ли анкета",
    "no-button": "Не нашёл кнопку отправки — откройте сами",
}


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
    if not prefill(driver, link):
        return store.set(link, **base, state="need", note="Форма не распознана — откройте сами")
    questions = driver.execute_script(_QUESTIONS_JS) or []
    missing = sum(1 for q in questions if q["kind"] == "choice")
    asked = [q for q in questions if q["kind"] != "choice"]
    confidences: list[int] = []
    if asked:
        try:
            reply = ask(ANSWER_PROMPT, f"{facts}\n\nВопросы:\n{json.dumps(asked, ensure_ascii=False)}")
            answers = parse_answers(reply)
        except Exception:  # noqa: BLE001 — нейросеть недоступна: вопросы человеку
            answers = {}
        for q in asked:
            value, conf = answers.get(q["i"], ("", 0))
            if value and driver.execute_script(_FILL_JS, q["i"], value):
                confidences.append(conf)
            else:
                missing += 1
    confidence = min(confidences, default=100)
    verdict = decide(prefs, missing, confidences, site_of(link) in store.known_sites())
    if verdict == "need":
        note = f"Без вас не заполнить: вопросов — {missing}"
        return store.set(link, **base, state="need", confidence=confidence, note=note)
    if verdict == "check":
        note = f"Заполнено, уверенность {confidence}% — проверьте и отправьте"
        return store.set(link, **base, state="check", confidence=confidence, note=note)
    result = send(driver)
    if result == "gone":
        return store.set(link, **base, state="gone", by="agent", confidence=confidence, note="Агент отправил сам")
    return store.set(link, **base, state="need", confidence=confidence, note=_SUBMIT_NOTES[result])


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
