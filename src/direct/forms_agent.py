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

FILLABLE = ("greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "smartrecruiters.com", "recruitee.com",
            "teamtailor.com", "bamboohr.com", "breezy.hr", "personio", "huntflow", "jobs.workday", "myworkdayjobs.com")
CHAT_FORMS = ("docs.google.com/forms", "forms.gle", "forms.yandex.ru")
MODES = ("me", "sure", "agent")
DEFAULTS = {"form_mode": "me", "form_conf": 80, "form_unknown": True}
SUBMIT_WAIT_SECONDS = 15

# Незаполненные вопросы страницы. Виды (kind): text, select, one (один
# вариант), many (несколько), check (одна галочка), combo (выпадающий список
# ATS: role=combobox, react-select — варианты видны только после ввода),
# file (загрузка резюме). Подпись: aria-labelledby → <label for> → <label>
# вокруг → aria-label → самый большой блок вокруг поля без чужих полей (так
# подписаны вопросы Google и Яндекс Форм) → placeholder. type — тип поля
# (email, tel, url, number, date), auto — autocomplete, name — имя поля:
# по ним агент сам узнаёт почту, телефон и ссылки.
# Поля помечаем data-cj-q (номер вопроса), варианты — ещё и data-cj-o.
_QUESTIONS_JS = """
// метки прошлой страницы снимаем: у одностраничных сайтов прошлые шаги остаются в DOM скрытыми
document.querySelectorAll('[data-cj-q]').forEach(e => { e.removeAttribute('data-cj-q'); e.removeAttribute('data-cj-o'); });
const FIELD = 'input,textarea,select,[role=radio],[role=checkbox],[role=combobox]:not(input)';
const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
const type = e => (e.type || '').toLowerCase();
const skip = e => ['hidden', 'submit', 'button', 'search', 'password', 'reset', 'image'].includes(type(e));
const isFile = e => type(e) === 'file';
// файл часто спрятан под кнопкой «Прикрепить» — его берём и невидимым
const fields = [...document.querySelectorAll(FIELD)].filter(e => !skip(e) && !e.disabled && (visible(e) || isFile(e))
  && !(e.getAttribute('aria-hidden') === 'true' && !isFile(e)));
const isChoice = e => ['radio', 'checkbox'].includes(type(e)) || e.matches('[role=radio],[role=checkbox]');
const isCombo = e => e.getAttribute('role') === 'combobox' || e.getAttribute('aria-autocomplete') === 'list';
const clean = s => (s || '').replace(/\\s+/g, ' ').trim();
const comboBox = e => { let b = e; for (let k = 0; k < 5 && b.parentElement; k++) { b = b.parentElement; if (/select|combo|dropdown/i.test(b.className || '')) return b; } return e.parentElement; };
const byIds = ids => clean((ids || '').split(/\\s+/).map(id => (document.getElementById(id) || {}).innerText || '').join(' '));
const optText = e => clean(e.getAttribute('aria-label') || e.getAttribute('data-value') || e.getAttribute('data-answer-value')
  || (e.closest('label') || {}).innerText || (e.id && (document.querySelector(`label[for="${CSS.escape(e.id)}"]`) || {}).innerText) || '');
const own = e => {  // подпись самого поля, если сайт её дал
  const forL = e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`);
  const wrap = e.closest('label');
  return clean(byIds(e.getAttribute('aria-labelledby')) || (forL && forL.innerText) || (wrap && !isChoice(e) && wrap.innerText)
    || e.getAttribute('aria-label') || '');
};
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
  const many = members.length > 1;
  // у группы вариантов подпись — legend или текст блока без самих вариантов
  let label = many ? clean((e.closest('fieldset') || {}).querySelector?.('legend')?.innerText || '') : own(e);
  if (!label) {
    label = block.innerText || '';
    options.forEach(o => { if (o && many) label = label.replace(o, ''); });
  }
  label = clean(label.replace(/Обязательное поле|This is a required question|Обязательный вопрос|\\(required\\)|\\(обязательно\\)/gi, ''))
    .replace(/^\\*\\s*|\\s*\\*$/g, '');
  const required = members.some(m => m.required || m.getAttribute('aria-required') === 'true')
    || !!block.querySelector('[aria-required=true]') || /(^|\\s)\\*(\\s|$)/.test(block.innerText || '') || /\\*\\s*$/.test(own(e));
  const checked = m => m.checked || m.getAttribute('aria-checked') === 'true';
  let kind;
  if (isFile(e)) {
    if (e.files && e.files.length) return;
    kind = 'file';
  } else if (isCombo(e)) {
    const shown = clean((comboBox(e) || {}).innerText);
    if (e.value || (shown && shown !== clean(e.getAttribute('placeholder')) && !/^(select|выберите)/i.test(shown))) return;
    kind = 'combo';
  } else if (!isChoice(e)) {
    if (e.tagName === 'SELECT' ? e.selectedIndex > 0 && e.value : e.value) return;
    kind = e.tagName === 'SELECT' ? 'select' : 'text';
  } else {
    if (members.some(checked) && many) return;
    kind = many ? ((type(e) === 'checkbox' || e.matches('[role=checkbox]')) ? 'many' : 'one') : 'check';
    if (kind === 'check' && checked(e)) return;
  }
  const i = out.length;
  members.forEach(m => { m.setAttribute('data-cj-q', i); if (isChoice(m)) m.setAttribute('data-cj-o', optText(m)); });
  const hint = clean(e.getAttribute('placeholder'));
  out.push({ i, kind, required, label: (label || hint || optText(e) || e.name || '').slice(0, 400),
    type: e.tagName === 'TEXTAREA' ? 'textarea' : type(e) || e.tagName.toLowerCase(), auto: e.getAttribute('autocomplete') || '',
    name: (e.name || e.id || '').slice(0, 80), hint: hint !== label ? hint.slice(0, 120) : '', accept: e.getAttribute('accept') || '',
    options: kind === 'select' ? [...e.options].filter((o, k) => k || o.value).map(o => clean(o.text)).filter(Boolean)
      : kind === 'check' ? ['да', 'нет'] : options });
});
return out;
"""

# Ближайший вариант к ответу: точно → начинается с → содержит. Для списков
# и выпадающих ATS ответ ИИ и профиль не всегда совпадают буква в букву.
_PICK_JS_FN = """
const norm = s => (s || '').trim().toLowerCase().replace(/\\s+/g, ' ').replace(/[«»"']/g, '');
const pick = (items, text, value) => { const v = norm(value); if (!v) return null;
  return items.find(o => norm(text(o)) === v) || items.find(o => norm(text(o)).startsWith(v))
    || items.find(o => norm(text(o)).includes(v)) || items.find(o => norm(text(o)) && v.includes(norm(text(o)))) || null; };
"""

_FILL_JS = _PICK_JS_FN + """
const [i, value] = arguments;
const all = [...document.querySelectorAll(`[data-cj-q="${i}"]`)]; if (!all.length) return false;
const e = all[0];
const click = m => { (m.closest('label') || m).click(); return true; };
const on = m => m.checked || m.getAttribute('aria-checked') === 'true';
if (all.length > 1 || e.type === 'radio' || e.type === 'checkbox' || e.matches('[role=radio],[role=checkbox]')) {
  if (all.length === 1 && !e.matches('[role=radio]') && e.type !== 'radio') {  // одна галочка: да/нет
    const yes = /^(да|yes|true|есть|согласен|agree)/i.test(value.trim());
    if (yes !== on(e)) click(e);
    return true;
  }
  const hit = value.split(/\\s*[|;]\\s*/).map(v => pick(all, m => m.getAttribute('data-cj-o'), v)).filter(Boolean);
  if (!hit.length) return false;
  hit.forEach(m => { if (!on(m)) click(m); });
  return true;
}
if (e.tagName === 'SELECT') {
  const o = pick([...e.options].filter((o, k) => k || o.value), o => o.text, value); if (!o) return false;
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

# Выпадающий список ATS открыт и отфильтрован вводом — жмём лучший вариант.
_COMBO_PICK_JS = _PICK_JS_FN + """
const opts = [...document.querySelectorAll('[role=option],[class*=option]:not([class*=options])')]
  .filter(o => o.offsetWidth || o.offsetHeight);
const o = pick(opts, o => o.innerText, arguments[0]);
if (!o) return '';
o.scrollIntoView({ block: 'nearest' });
['mousedown', 'mouseup', 'click'].forEach(t => o.dispatchEvent(new MouseEvent(t, { bubbles: true })));
return (o.innerText || '').trim();
"""

# Что в поле стоит на самом деле — после заполнения агент перечитывает форму.
_READ_JS = """
const all = [...document.querySelectorAll(`[data-cj-q="${arguments[0]}"]`)]; if (!all.length) return '';
const e = all[0], on = m => m.checked || m.getAttribute('aria-checked') === 'true';
if ((e.type || '') === 'file') return e.files && e.files.length ? e.files[0].name : '';
if (all.length > 1 || ['radio', 'checkbox'].includes(e.type) || e.matches('[role=radio],[role=checkbox]'))
  return all.length === 1 ? (on(e) ? 'да' : 'нет') : all.filter(on).map(m => m.getAttribute('data-cj-o')).join(' | ');
if (e.tagName === 'SELECT') return e.selectedIndex >= 0 && e.value ? e.options[e.selectedIndex].text.trim() : '';
if (e.getAttribute('role') === 'combobox' || e.getAttribute('aria-autocomplete') === 'list') {
  const comboBox = e => { let b = e; for (let k = 0; k < 5 && b.parentElement; k++) { b = b.parentElement; if (/select|combo|dropdown/i.test(b.className || '')) return b; } return e.parentElement; };
  const box = comboBox(e);
  return (e.value || (box && box.innerText) || '').replace(/\\s+/g, ' ').trim();
}
return e.value || '';
"""

# Сайт просит войти: видимое поле пароля — агент в чужие аккаунты не входит.
_LOGIN_JS = "return [...document.querySelectorAll('input[type=password]')].some(e => e.offsetWidth || e.offsetHeight);"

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
    "«нет»; для combo — текст варианта, как он скорее всего называется. "
    "Учитывай type, hint и name поля: date — ГГГГ-ММ-ДД, number — только число. "
    "confidence — от 0 до 100, насколько ответ подтверждён фактами. Если "
    "фактов нет, value — пустая строка и confidence 0. Добавь source: "
    "«resume» — ответ прямо из резюме, «profile» — из анкеты кандидата, "
    "«learned» — кандидат сам отвечал на такой вопрос раньше, "
    "«inferred» — вывел из фактов, сказано не прямо."
)
SOURCES = ("resume", "profile", "learned", "inferred")


# Поля, которые агент заполняет сам — из резюме и анкеты, без ИИ, уверенность 100.
# Ключ → подписи на русском и английском; type и autocomplete поля важнее подписи.
_PROFILE_FIELDS = (
    ("email", r"e-?mail|почт|электронн"),
    ("phone", r"phone|mobile|телефон"),
    ("last", r"last.?name|surname|family.?name|фамили"),
    ("first", r"first.?name|given.?name|^имя$|^ваше имя$"),
    ("full", r"full.?name|^name$|^your name|^фио|имя и фамилия|фамилия,? имя"),
    ("linkedin", r"linkedin"),
    ("github", r"github"),
    ("telegram", r"telegram|телеграм"),
    ("city", r"\bcity\b|current location|^location|город|где вы (живете|живёте|находитесь)"),
    ("salary", r"salary|compensation|desired pay|зарплат|оклад|ожидания по доходу"),
    ("relocate", r"relocat|переезд"),
    ("english", r"english|английск"),
    ("start", r"notice period|start date|when can you start|приступить|выйти на работу"),
    ("citizenship", r"citizenship|гражданств|work authori[sz]|право (на )?работ|sponsorship"),
    ("years", r"years of (relevant )?experience|сколько лет опыта|опыт работы.*лет|стаж"),
)
_AUTO_FIELDS = {"email": "email", "tel": "phone", "given-name": "first", "family-name": "last",
                "name": "full", "address-level2": "city", "url": ""}
_TEXTUAL = ("text", "combo")  # варианты списков подбирает ИИ: профиль пишет своими словами
_RESUME_FILE = re.compile(r"resume|cv\b|резюме", re.I)
_COVER_FILE = re.compile(r"cover|сопровод|motivation", re.I)


def applicant(resume_text: str, person: Optional[dict] = None, email: str = "") -> dict:
    """Кто откликается: personal_information из резюме YAML, а чего там нет —
    из текста PDF-резюме (имя — первая строка, почта, телефон, ссылки)."""
    out = {k: str(v) for k, v in (person or {}).items() if v}
    text = resume_text or ""
    found = {
        "email": re.search(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", text),
        "phone": re.search(r"\+?\d[\d\s()\-]{9,}\d", text),
        "linkedin": re.search(r"(?:https?://)?(?:[\w-]+\.)?linkedin\.com/in/[\w\-%]+/?", text),
        "github": re.search(r"(?:https?://)?github\.com/[\w\-]+/?", text),
        "telegram": re.search(r"t\.me/[\w]{4,}", text),
    }
    for key, m in found.items():
        if m and not out.get(key):
            out[key] = m.group(0).strip()
    if out.get("phone") and out.get("phone_prefix") and not out["phone"].startswith("+"):
        out["phone"] = out.pop("phone_prefix") + out["phone"]
    if email and not out.get("email"):
        out["email"] = email
    first = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
    if not out.get("name") and re.fullmatch(r"[A-ZА-ЯЁ][a-zа-яё\-]+(\s[A-ZА-ЯЁ][a-zа-яё\-]+){1,2}", first):
        out["name"], out["surname"] = first.split()[0], first.split()[-1]
    for key in ("linkedin", "github"):
        if out.get(key) and not out[key].startswith("http"):
            out[key] = "https://" + out[key]
    return out


def _norm(text: str) -> str:
    return " ".join(re.sub(r"[*:?«»\"]", " ", text or "").lower().split())


def _option(options: list[str], value: str) -> str:
    v = _norm(value)
    for test in (lambda o: o == v, lambda o: o.startswith(v), lambda o: v.startswith(o) and len(o) > 1):
        hit = next((o for o in options if test(_norm(o))), "")
        if hit:
            return hit
    return ""


def known_answers(questions: list[dict], person: dict, profile: dict, learned: dict,
                  resume_pdf: str = "") -> dict[int, tuple[str, int, str]]:
    """Ответы без ИИ: резюме PDF в поле загрузки, контакты и анкета — в поля
    по их типу и подписи, ответы, которые человек уже давал, — слово в слово."""
    full = " ".join(filter(None, [person.get("name"), person.get("surname")]))
    values = {"email": person.get("email"), "phone": person.get("phone"), "first": person.get("name"),
              "last": person.get("surname"), "full": full, "linkedin": person.get("linkedin"),
              "github": person.get("github"), "telegram": person.get("telegram"),
              "city": profile.get("city") or person.get("city")}
    values.update({k: profile.get(k) for k in ("salary", "relocate", "english", "start", "citizenship", "years")})
    has_last = any(re.search(_PROFILE_FIELDS[2][1], _norm(q.get("label", ""))) for q in questions)
    files = [q for q in questions if q.get("kind") == "file"]
    by_label = {_norm(k): v for k, v in learned.items()}
    out = {}
    for q in questions:
        label = _norm(q.get("label", "") + " " + q.get("name", "").replace("_", " "))
        if q.get("kind") == "file":
            pdf_ok = not q.get("accept") or "pdf" in q["accept"].lower()
            resume_slot = _RESUME_FILE.search(label) or (len(files) == 1 and not _COVER_FILE.search(label))
            if resume_pdf and pdf_ok and resume_slot:
                out[q["i"]] = (resume_pdf, 100, "resume")
            continue
        if _norm(q.get("label", "")) in by_label:
            out[q["i"]] = (by_label[_norm(q["label"])], 100, "learned")
            continue
        key = _AUTO_FIELDS.get(q.get("auto", "")) or _AUTO_FIELDS.get(q.get("type", "")) or next(
            (k for k, pat in _PROFILE_FIELDS if re.search(pat, label)), "")
        if key == "first" and not has_last:
            key = "full"  # одно поле «Имя» на форме — это имя и фамилия
        value = str(values.get(key) or "").strip()
        if value and q.get("kind") not in _TEXTUAL:
            value = _option(q.get("options") or [], value)  # список: только если такой вариант есть
        if value:
            out[q["i"]] = (value, 100, "resume" if key in ("email", "phone", "first", "last", "full", "linkedin", "github", "telegram") else "profile")
    return out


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


def new_site_forms(items: list[dict], store: FormStore) -> list[dict]:
    """Из очереди — только анкеты с сайтов, которых агент ещё не касался:
    уже заполненные ждут человека, а формы из чатов hh ведёт «Общение»."""
    seen = store.all()
    return [i for i in items if i["link"] not in seen]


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


def _element(driver, i: int):
    from selenium.webdriver.common.by import By

    return driver.find_element(By.CSS_SELECTOR, f'[data-cj-q="{i}"]')


def put(driver, q: dict, value: str) -> bool:
    """Ставит ответ в поле: файл — через выбор файла, выпадающий список ATS —
    ввод и клик по найденному варианту, остальное — скриптом."""
    if q.get("kind") == "file":
        try:
            _element(driver, q["i"]).send_keys(value)
            return True
        except Exception:  # noqa: BLE001 — поле не принимает файл
            return False
    if q.get("kind") == "combo":
        try:
            box = _element(driver, q["i"])
            box.click()
            if box.tag_name == "input":
                box.send_keys(value[:60])
        except Exception:  # noqa: BLE001
            return False
        time.sleep(0.8)
        return bool(driver.execute_script(_COMBO_PICK_JS, value))
    return bool(driver.execute_script(_FILL_JS, q["i"], value))


def stuck(asked: str, shown: str, kind: str) -> bool:
    """Ответ встал в поле? Сайты меняют формат (телефон с пробелами, путь
    к файлу → имя файла), поэтому сравниваем мягко."""
    if not shown:
        return False
    if kind == "file":
        return Path(asked).name == shown or shown in asked
    if kind in ("check", "many", "one", "select", "combo"):
        return True  # вариант выбран — какой, решил подбор ближайшего
    digits = re.sub(r"\D", "", asked)
    return _norm(asked) == _norm(shown) or (len(digits) > 6 and digits == re.sub(r"\D", "", shown)) or _norm(shown).startswith(_norm(asked)[:20])


def fill_pages(driver, answer: Callable[[list[dict]], dict[int, tuple]], log: dict[str, str],
               progress: Callable[[str], None] = lambda note: None,
               fields: Optional[list[dict]] = None,
               own: Callable[[list[dict]], dict[int, tuple]] = lambda qs: {}) -> tuple[int, list[int]]:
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
        for q, row in zip(questions, rows):  # тип поля — для копии формы в чате
            row["type"] = q.get("type", "")
        fields.extend(rows)
        if questions:
            progress(f"Подбираю ответы на {len(questions)} вопр." + (f" · страница {page + 1}" if page else ""))
        mine = own(questions) if questions else {}
        rest = [q for q in questions if q["i"] not in mine and q.get("kind") != "file"]  # файл ИИ не выдумает
        answers = {**(answer(rest) if rest else {}), **mine}
        for q, row in zip(questions, rows):
            value, conf, *src = answers.get(q["i"], ("", 0))
            if value and put(driver, q, value):
                shown = driver.execute_script(_READ_JS, q["i"]) or ""
                if not stuck(value, shown, q.get("kind", "text")):
                    row.update(note="Сайт не принял ответ — проверьте поле")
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


def process(
    driver,
    item: dict,
    prefs: dict,
    store: FormStore,
    prefill: Callable[[Any, str], list[str]],
    ask: Callable[[str, str], str],
    facts: str,
    send: Callable[[Any], str] = submit,
    own: Optional[Callable[[list[dict]], dict[int, tuple]]] = None,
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
    if any(h in (driver.current_url or "") for h in _LOGIN_HOSTS) or driver.execute_script(_LOGIN_JS):
        said(f"Форма просит войти · {who}", "входить в ваш аккаунт агент не будет — откройте сами")
        return store.set(link, **base, state="need", note="Форма просит войти в аккаунт — откройте сами")

    if driver.execute_script(_CAPTCHA_JS):
        said(f"Сайт показал капчу · {who}", "капчу агент не проходит — откройте и пройдите сами")
        return store.set(link, **base, state="need", note="Сайт просит капчу — пройдите сами")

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
                                      lambda note: store.set(link, note=note, answers=dict(log), fields=[dict(f) for f in fields]), fields,
                                      own=own or (lambda qs: {}))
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


def fill_saved(driver, link: str, answers: dict[str, str],
               own: Optional[Callable[[list[dict]], dict[int, tuple]]] = None) -> None:
    """Окно для человека: форма с ответами агента, «Отправить» жмёт он."""
    open_page(driver, link)
    fill_pages(driver, lambda qs: {q["i"]: (answers[q["label"]], 100) for q in qs if q["label"] in answers}, {}, own=own or (lambda qs: {}))


def run(
    items: list[dict],
    prefs: dict,
    store: FormStore,
    new_driver: Callable[[], Any],
    prefill: Callable[[Any, str], list[str]],
    ask: Callable[[str, str], str],
    facts: str,
    stop: Optional[Callable[[], bool]] = None,
    own: Optional[Callable[[list[dict]], dict[int, tuple]]] = None,
) -> dict[str, int]:
    counts: dict[str, int] = {}
    driver = new_driver()
    try:
        for item in items:
            if stop and stop():
                break
            store.set(item["link"], company=item["company"], title=item["title"], state="fill", note="Агент заполняет")
            try:
                state = process(driver, item, prefs, store, prefill, ask, facts, own=own)["state"]
            except Exception as e:  # noqa: BLE001 — одна анкета не валит остальные
                state = store.set(item["link"], state="need", note=f"Ошибка: {str(e)[:120]}")["state"]
            counts[state] = counts.get(state, 0) + 1
    finally:
        try:
            driver.quit()
        except Exception:  # noqa: BLE001
            pass
    return counts
