"""Поля веб-формы: прочитать, заполнить, перечитать, ответить без ИИ.

Общее для агентов: Кейс (Google, Яндекс, сайты компаний) и LinkedIn."""

from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Optional

# Незаполненные вопросы страницы. Виды (kind): text, select, one (один
# вариант), many (несколько), check (одна галочка), combo (выпадающий список
# ATS: role=combobox, react-select — варианты видны только после ввода),
# file (загрузка резюме). Подпись: aria-labelledby → <label for> → <label>
# вокруг → aria-label → самый большой блок вокруг поля без чужих полей (так
# подписаны вопросы Google и Яндекс Форм) → placeholder. type — тип поля
# (email, tel, url, number, date), auto — autocomplete, name — имя поля:
# по ним агент сам узнаёт почту, телефон и ссылки.
# Поля помечаем data-cj-q (номер вопроса), варианты — ещё и data-cj-o.
# arguments[0] — окно формы внутри страницы (Easy Apply у LinkedIn): берём поля
# только из него. Его разметка бедная: галочки одного вопроса ничем не связаны
# и не подписаны — такие собираем по соседству, а подпись берём из текста рядом.
QUESTIONS_JS = """
const root = arguments[0] || document, near = !!arguments[0];
// метки прошлой страницы снимаем: у одностраничных сайтов прошлые шаги остаются в DOM скрытыми
document.querySelectorAll('[data-cj-q]').forEach(e => { e.removeAttribute('data-cj-q'); e.removeAttribute('data-cj-o'); });
const FIELD = 'input,textarea,select,[role=radio],[role=checkbox],[role=combobox]:not(input)';
const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
const type = e => (e.type || '').toLowerCase();
const skip = e => ['hidden', 'submit', 'button', 'search', 'password', 'reset', 'image'].includes(type(e));
const isFile = e => type(e) === 'file';
// файл часто спрятан под кнопкой «Прикрепить» — его берём и невидимым
const fields = [...root.querySelectorAll(FIELD)].filter(e => !skip(e) && !e.disabled && (visible(e) || isFile(e))
  && !(e.getAttribute('aria-hidden') === 'true' && !isFile(e)));
const isChoice = e => ['radio', 'checkbox'].includes(type(e)) || e.matches('[role=radio],[role=checkbox]');
const isCombo = e => (e.getAttribute('role') === 'combobox' && e.tagName !== 'SELECT') || e.getAttribute('aria-autocomplete') === 'list';
const clean = s => (s || '').replace(/\\s+/g, ' ').trim();
const comboBox = e => { let b = e; for (let k = 0; k < 5 && b.parentElement; k++) { b = b.parentElement; if (/select|combo|dropdown/i.test(b.className || '')) return b; } return e.parentElement; };
const byIds = ids => clean((ids || '').split(/\\s+/).map(id => (document.getElementById(id) || {}).innerText || '').join(' '));
// самый большой блок вокруг поля (или группы) без чужих полей
const blockOf = members => { let b = members[0];
  while (b.parentElement && b.parentElement !== document.body && b.parentElement !== root
    && fields.every(f => members.includes(f) || !b.parentElement.contains(f))) b = b.parentElement;
  return b; };
const alone = e => near ? blockOf([e]) : null;
const optText = e => clean((near && (e.innerText || alone(e).innerText)) || e.getAttribute('aria-label') || e.getAttribute('data-value') || e.getAttribute('data-answer-value')
  || (e.closest('label') || {}).innerText || (e.id && (document.querySelector(`label[for="${CSS.escape(e.id)}"]`) || {}).innerText) || (alone(e) || {}).innerText || '');
const own = e => {  // подпись самого поля, если сайт её дал
  const forL = e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`);
  const wrap = e.closest('label');
  return clean(byIds(e.getAttribute('aria-labelledby')) || (forL && forL.innerText) || (wrap && !isChoice(e) && wrap.innerText)
    || e.getAttribute('aria-label') || '');
};
const empty = o => !o || !o.value || /^(select|choose|please|выберите|selec|sélec|wähle|bitte)/i.test(clean(o.text));
const groups = [], seen = new Set();
for (const e of fields) {
  if (seen.has(e)) continue;
  let members = [e];
  if (isChoice(e)) {
    const box = e.name ? null : e.closest('[role=radiogroup],[role=group],[role=list],[role=listitem],fieldset');
    members = fields.filter(f => isChoice(f) && (e.name ? f.name === e.name : box && box.contains(f)));
    if (!members.length) members = [e];
    if (near && members.length === 1) {
      const row = alone(e).parentElement;
      members = fields.filter(f => isChoice(f) && type(f) === type(e) && alone(f).parentElement === row);
    }
  }
  members.forEach(m => seen.add(m));
  groups.push(members);
}
const out = [];
groups.forEach(members => {
  const e = members[0];
  const block = blockOf(members);
  const options = members.filter(isChoice).map(optText);
  const many = members.length > 1;
  // у группы вариантов подпись — legend или текст блока без самих вариантов
  let label = many ? clean((e.closest('fieldset') || {}).querySelector?.('legend')?.innerText || '') : own(e);
  // LinkedIn пишет вопрос в aria-label каждого варианта
  const asked = many && near ? clean(e.getAttribute('aria-label')) : '';
  if (!label && asked && members.every(m => clean(m.getAttribute('aria-label')) === asked)) label = asked;
  if (!label) {
    label = clean(block.innerText);
    if (near) {  // заголовок шага, ошибка поля и счётчик знаков — не вопрос
      block.querySelectorAll('h1,h2,h3,[id*=error],[role=alert]').forEach(h => { label = label.replace(clean(h.innerText), ''); });
      label = label.replace(/This field is required|\\b\\d+\\s*\\/\\s*\\d+\\b/gi, '');
    }
    // варианты идут после вопроса: слово варианта в самом вопросе не трогаем
    options.slice().reverse().forEach(o => { const at = o && many ? label.lastIndexOf(o) : -1;
      if (at >= 0) label = label.slice(0, at) + label.slice(at + o.length); });
  }
  const starred = near && /\\*\\s*(\\n|$)/.test(block.innerText || '');
  label = clean(label.replace(/Обязательное поле|This is a required question|Обязательный вопрос|\\(required\\)|\\(обязательно\\)/gi, ''))
    .replace(/^\\*\\s*|\\s*\\*$/g, '');
  const required = starred || members.some(m => m.required || m.getAttribute('aria-required') === 'true')
    || !!block.querySelector('[aria-required=true]') || /(^|\\s)\\*(\\s|$)/.test(block.innerText || '') || /\\*\\s*$/.test(own(e));
  const checked = m => m.checked || m.getAttribute('aria-checked') === 'true';
  let kind, had = false;  // had — в поле уже что-то стоит: черновик сайта или прошлый заход
  if (isFile(e)) {
    had = !!(e.files && e.files.length);
    kind = 'file';
  } else if (isCombo(e)) {
    const shown = clean((comboBox(e) || {}).innerText);
    had = !!(e.value || (shown && shown !== clean(e.getAttribute('placeholder')) && !/^(select|выберите)/i.test(shown)));
    kind = 'combo';
  } else if (!isChoice(e)) {
    // в окне LinkedIn первый пункт бывает и настоящим (единственная почта)
    had = !!(e.tagName === 'SELECT' ? (near ? !empty(e.options[e.selectedIndex]) : e.selectedIndex > 0) && e.value : e.value);
    kind = e.tagName === 'SELECT' ? 'select' : 'text';
  } else {
    had = members.some(checked);
    kind = many ? ((type(e) === 'checkbox' || e.matches('[role=checkbox]')) ? 'many' : 'one') : 'check';
  }
  const i = out.length;
  members.forEach(m => { m.setAttribute('data-cj-q', i); if (isChoice(m)) m.setAttribute('data-cj-o', optText(m)); });
  const hint = clean(e.getAttribute('placeholder'));
  out.push({ i, kind, required, had, label: (label || hint || optText(e) || e.name || '').slice(0, 400),
    type: e.tagName === 'TEXTAREA' ? 'textarea' : type(e) || e.tagName.toLowerCase(), auto: e.getAttribute('autocomplete') || '',
    name: (e.name || e.id || '').slice(0, 80), hint: hint !== label ? hint.slice(0, 120) : '', accept: e.getAttribute('accept') || '', max: e.maxLength > 0 ? e.maxLength : 0,
    options: kind === 'select' ? [...e.options].filter((o, k) => near ? !empty(o) : k || o.value).map(o => clean(o.text)).filter(Boolean)
      : kind === 'check' ? ['да', 'нет'] : options });
});
return out;
"""

# Ближайший вариант к ответу: точно → начинается с → содержит. Для списков
# и выпадающих ATS ответ ИИ и профиль не всегда совпадают буква в букву.
PICK_JS_FN = """
const norm = s => (s || '').trim().toLowerCase().replace(/\\s+/g, ' ').replace(/[«»"']/g, '');
const pick = (items, text, value) => { const v = norm(value); if (!v) return null;
  return items.find(o => norm(text(o)) === v) || items.find(o => norm(text(o)).startsWith(v))
    || items.find(o => norm(text(o)).includes(v)) || items.find(o => norm(text(o)) && v.includes(norm(text(o)))) || null; };
"""

FILL_JS = (
    PICK_JS_FN
    + """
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
  all.forEach(m => { if (hit.includes(m) ? !on(m) : on(m) && (m.type === 'checkbox' || m.matches('[role=checkbox]'))) click(m); });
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
)

# Выпадающий список ATS открыт и отфильтрован вводом — жмём лучший вариант.
COMBO_PICK_JS = (
    PICK_JS_FN
    + """
const opts = [...document.querySelectorAll('[role=option],[class*=option]:not([class*=options])')]
  .filter(o => o.offsetWidth || o.offsetHeight);
const o = pick(opts, o => o.innerText, arguments[0]);
if (!o) return '';
o.scrollIntoView({ block: 'nearest' });
['mousedown', 'mouseup', 'click'].forEach(t => o.dispatchEvent(new MouseEvent(t, { bubbles: true })));
return (o.innerText || '').trim();
"""
)

# Что в поле стоит на самом деле — после заполнения агент перечитывает форму.
READ_JS = """
const all = [...document.querySelectorAll(`[data-cj-q="${arguments[0]}"]`)]; if (!all.length) return '';
const e = all[0], on = m => m.checked || m.getAttribute('aria-checked') === 'true';
if ((e.type || '') === 'file') return e.files && e.files.length ? e.files[0].name : '';
if (all.length > 1 || ['radio', 'checkbox'].includes(e.type) || e.matches('[role=radio],[role=checkbox]'))
  return all.length === 1 ? (on(e) ? 'да' : 'нет') : [...new Set(all.filter(on).map(m => m.getAttribute('data-cj-o')))].join(' | ');
if (e.tagName === 'SELECT') return e.selectedIndex >= 0 && e.value ? e.options[e.selectedIndex].text.trim() : '';
if (e.getAttribute('role') === 'combobox' || e.getAttribute('aria-autocomplete') === 'list') {
  const comboBox = e => { let b = e; for (let k = 0; k < 5 && b.parentElement; k++) { b = b.parentElement; if (/select|combo|dropdown/i.test(b.className || '')) return b; } return e.parentElement; };
  const box = comboBox(e);
  return (e.value || (box && box.innerText) || '').replace(/\\s+/g, ' ').trim();
}
return e.value || '';
"""

# Снимок формы: все вопросы страницы вместе с тем, что в них стоит сейчас.
SNAPSHOT_JS = (
    "const qs = (function () {"
    + QUESTIONS_JS
    + "})();\nconst read = function () {"
    + READ_JS
    + "};\nreturn qs.map(q => ({ label: q.label, kind: q.kind, value: read(q.i) }));"
)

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
    (
        "city",
        r"\bcity\b|current location|^location|город|где вы (живете|живёте|находитесь)",
    ),
    (
        "salary",
        r"salary|compensation|desired pay|зарплат|оклад|ожидания по доходу",
    ),
    ("relocate", r"relocat|переезд"),
    ("english", r"english|английск"),
    (
        "start",
        r"notice period|start date|when can you start|приступить|выйти на работу",
    ),
    (
        "citizenship",
        r"citizenship|гражданств|work authori[sz]|право (на )?работ|sponsorship",
    ),
    (
        "years",
        r"years of (relevant )?experience|сколько лет опыта|опыт работы.*лет|стаж",
    ),
)
_PROFILE_WORDS = (
    "city",
    "salary",
    "relocate",
    "english",
    "start",
    "citizenship",
    "years",
)
_AUTO_FIELDS = {
    "email": "email",
    "tel": "phone",
    "given-name": "first",
    "family-name": "last",
    "name": "full",
    "address-level2": "city",
    "url": "",
}
_TEXTUAL = (
    "text",
    "combo",
)  # варианты списков подбирает ИИ: профиль пишет своими словами
_RESUME_FILE = re.compile(r"resume|cv\b|резюме", re.I)
_COVER_FILE = re.compile(r"cover|сопровод|motivation", re.I)


def applicant(
    resume_text: str, person: Optional[dict] = None, email: str = ""
) -> dict:
    """Кто откликается: personal_information из резюме YAML, а чего там нет —
    из текста PDF-резюме (имя — первая строка, почта, телефон, ссылки)."""
    out = {k: str(v) for k, v in (person or {}).items() if v}
    text = resume_text or ""
    found = {
        "email": re.search(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", text),
        "phone": re.search(r"\+?\d[\d\s()\-]{9,}\d", text),
        "linkedin": re.search(
            r"(?:https?://)?(?:[\w-]+\.)?linkedin\.com/in/[\w\-%]+/?", text
        ),
        "github": re.search(r"(?:https?://)?github\.com/[\w\-]+/?", text),
        "telegram": re.search(r"t\.me/[\w]{4,}", text),
    }
    for key, m in found.items():
        if m and not out.get(key):
            out[key] = m.group(0).strip()
    if (
        out.get("phone")
        and out.get("phone_prefix")
        and not out["phone"].startswith("+")
    ):
        out["phone"] = out.pop("phone_prefix") + out["phone"]
    if email and not out.get("email"):
        out["email"] = email
    first = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
    if not out.get("name") and re.fullmatch(
        r"[A-ZА-ЯЁ][a-zа-яё\-]+(\s[A-ZА-ЯЁ][a-zа-яё\-]+){1,2}", first
    ):
        out["name"], out["surname"] = first.split()[0], first.split()[-1]
    for key in ("linkedin", "github"):
        if out.get(key) and not out[key].startswith("http"):
            out[key] = "https://" + out[key]
    return out


def is_russian(questions: list[dict]) -> bool:
    """Язык анкеты: в английской кириллицы нет, а в русской английские
    слова (Telegram, GitHub) бывают — поэтому хватает одного слова."""
    return any(
        re.search(
            "[а-яё]{2}",
            " ".join([q.get("label", ""), *(q.get("options") or [])]).lower(),
        )
        for q in questions
    )


def norm(text: str) -> str:
    return " ".join(re.sub(r"[*:?«»\"]", " ", text or "").lower().split())


def _option(options: list[str], value: str) -> str:
    v = norm(value)
    for test in (
        lambda o: o == v,
        lambda o: o.startswith(v),
        lambda o: v.startswith(o) and len(o) > 1,
    ):
        hit = next((o for o in options if test(norm(o))), "")
        if hit:
            return hit
    return ""


def known_answers(
    questions: list[dict],
    person: dict,
    profile: dict,
    learned: dict,
    resume_pdf: str = "",
) -> dict[int, tuple[str, int, str]]:
    """Ответы без ИИ: резюме PDF в поле загрузки, контакты и анкета — в поля
    по их типу и подписи, ответы, которые человек уже давал, — слово в слово.
    """
    full = " ".join(filter(None, [person.get("name"), person.get("surname")]))
    values = {
        "email": person.get("email"),
        "phone": person.get("phone"),
        "first": person.get("name"),
        "last": person.get("surname"),
        "full": full,
        "linkedin": person.get("linkedin"),
        "github": person.get("github"),
        "telegram": person.get("telegram"),
        "city": profile.get("city") or person.get("city"),
    }
    values.update({k: profile.get(k) for k in _PROFILE_WORDS if k != "city"})
    has_last = any(
        re.search(_PROFILE_FIELDS[2][1], norm(q.get("label", "")))
        for q in questions
    )
    files = [q for q in questions if q.get("kind") == "file"]
    by_label = {norm(k): v for k, v in learned.items()}
    out = {}
    for q in questions:
        label = norm(
            q.get("label", "") + " " + q.get("name", "").replace("_", " ")
        )
        if q.get("kind") == "file":
            pdf_ok = not q.get("accept") or "pdf" in q["accept"].lower()
            resume_slot = _RESUME_FILE.search(label) or (
                len(files) == 1 and not _COVER_FILE.search(label)
            )
            if resume_pdf and pdf_ok and resume_slot:
                out[q["i"]] = (resume_pdf, 100, "resume")
            continue
        if norm(q.get("label", "")) in by_label:
            out[q["i"]] = (by_label[norm(q["label"])], 100, "learned")
            continue
        key = (
            _AUTO_FIELDS.get(q.get("auto", ""))
            or _AUTO_FIELDS.get(q.get("type", ""))
            or next(
                (k for k, pat in _PROFILE_FIELDS if re.search(pat, label)), ""
            )
        )
        if key == "first" and not has_last:
            key = "full"  # одно поле «Имя» на форме — это имя и фамилия
        value = str(values.get(key) or "").strip()
        if (
            key in _PROFILE_WORDS
            and is_russian([{"label": value}])
            and not is_russian([q])
        ):
            continue  # анкета о себе на русском, вопрос — нет: переведёт ИИ
        if value and q.get("kind") not in _TEXTUAL:
            value = _option(
                q.get("options") or [], value
            )  # список: только если такой вариант есть
        if value:
            out[q["i"]] = (
                value,
                100,
                (
                    "resume"
                    if key
                    in (
                        "email",
                        "phone",
                        "first",
                        "last",
                        "full",
                        "linkedin",
                        "github",
                        "telegram",
                    )
                    else "profile"
                ),
            )
    return out


def element(driver, i: int):
    from selenium.webdriver.common.by import By

    return driver.find_element(By.CSS_SELECTOR, f'[data-cj-q="{i}"]')


def _retype(box, value: str) -> None:
    """Заменяет текст в поле с клавиатуры: clear() React не замечает. Сайт
    возвращает своё значение и с задержкой (вживую 24.12 дважды вышло «Bali,
    IndonesiaMurmansk, Russia») — печатаем заново, пока не встанет ровно
    наш ответ."""
    from selenium.webdriver.common.keys import Keys

    for _ in range(4):
        old = box.get_attribute("value") or ""
        box.send_keys(Keys.END + Keys.BACKSPACE * len(old) + value)
        time.sleep(0.4)
        if not (box.get_attribute("value") or "").endswith(value):
            return  # поле само меняет ввод (маска, выбор) — повтор не поможет
        if box.get_attribute("value") == value:
            return


def put(driver, q: dict, value: str) -> bool:
    """Ставит ответ в поле: файл — через выбор файла, выпадающий список ATS —
    ввод и клик по найденному варианту, остальное — скриптом."""
    if q.get("kind") == "file":
        try:
            element(driver, q["i"]).send_keys(value)
            return True
        except Exception:  # noqa: BLE001 — поле не принимает файл
            return False
    if q.get("kind") == "combo":
        try:
            box = element(driver, q["i"])
            box.click()
            if box.tag_name == "input":
                _retype(box, value[:60])
        except Exception:  # noqa: BLE001
            return False
        time.sleep(0.8)
        return bool(driver.execute_script(COMBO_PICK_JS, value))
    return bool(driver.execute_script(FILL_JS, q["i"], value))


def same(asked: str, shown: str) -> bool:
    """В поле уже стоит этот ответ (телефон — с любыми пробелами)."""
    digits = re.sub(r"\D", "", asked)
    return norm(asked) == norm(shown) or (
        len(digits) > 6 and digits == re.sub(r"\D", "", shown)
    )


def stuck(asked: str, shown: str, kind: str) -> bool:
    """Ответ встал в поле? Сайты меняют формат (телефон с пробелами, путь
    к файлу → имя файла), поэтому сравниваем мягко."""
    if not shown:
        return False
    if kind == "file":
        return Path(asked).name == shown or shown in asked
    if kind == "combo" and re.search(
        r"\w" + re.escape(norm(asked)), norm(shown)
    ):
        return False  # склеилось со старым значением
    if kind in ("check", "many", "one", "select", "combo"):
        return True  # вариант выбран — какой, решил подбор ближайшего
    return same(asked, shown) or norm(shown).startswith(norm(asked)[:20])
