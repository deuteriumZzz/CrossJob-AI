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
document.querySelectorAll('[data-cj-q]').forEach(e => { e.removeAttribute('data-cj-q'); e.removeAttribute('data-cj-block'); e.removeAttribute('data-cj-o'); });
const PRESS = '[aria-pressed]', LIST = '[aria-haspopup=listbox]:not(input):not([role=combobox])';
const FIELD = 'input,textarea,select,[role=radio],[role=checkbox],[role=combobox]:not(input),[role=switch],[role=slider]:not(input),[contenteditable=true],' + PRESS + ',' + LIST;
const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
const type = e => (e.type || '').toLowerCase();
// кнопки-варианты и списки-кнопки — поля только внутри формы; кнопки редактора текста — нет
const inForm = e => near || !!e.closest('form,[role=form],[role=dialog],[role=listitem],.Question');
const odd = e => e.matches(PRESS) ? inForm(e) && !!e.closest('[role=group],[role=radiogroup],fieldset') && !e.closest('[role=toolbar]') : e.matches(LIST) ? inForm(e) : e.matches('[role=switch]');
const skip = e => e.matches(PRESS + ',' + LIST + ',[role=switch]') ? !odd(e) : ['hidden', 'submit', 'button', 'search', 'password', 'reset', 'image'].includes(type(e));
const isFile = e => type(e) === 'file';
// «Другое» у Google и его строка: ввод туда сам переключает выбор на «Другое».
// ponytail: свой вариант не вписываем, только готовые; понадобится — отдельный вид поля
const OTHER = '[data-value=__other_option__],[data-answer-value=__other_option__]';
const other = e => e.matches(OTHER) || (!e.matches('[role=radio],[role=checkbox]') && !!e.closest('[role=listitem]:has([role=heading])')?.querySelector(OTHER));
// файл часто спрятан под кнопкой «Прикрепить» — его берём и невидимым
// свои кружки и галочки: настоящий input спрятан, виден его <label>
const styled = e => ['radio', 'checkbox'].includes(type(e)) && [...(e.labels || [])].some(visible);
const fields = [...root.querySelectorAll(FIELD)].filter(e => !skip(e) && !e.disabled && (visible(e) || isFile(e) || styled(e))
  && !(e.getAttribute('aria-hidden') === 'true' && !isFile(e)) && !other(e));
const isChoice = e => ['radio', 'checkbox'].includes(type(e)) || e.matches('[role=radio],[role=checkbox],[role=switch],' + PRESS);
// календарь Яндекс Форм: пустое поле хранит в value шаблон «ДД.ММ.ГГГГ» с невидимыми знаками
const masked = e => /[\\u2066-\\u2069]/.test(e.value || '') || (e.matches('input[role=combobox]') && /^(ДД|ММ|DD|MM)[./-]/.test(e.placeholder || ''));
const bare = s => (s || '').replace(/[\\u2066-\\u2069]/g, '').trim();
const isCombo = e => !masked(e) && e.matches(LIST) || !masked(e) && (e.getAttribute('role') === 'combobox' && e.tagName !== 'SELECT') || e.getAttribute('aria-autocomplete') === 'list';
const clean = s => (s || '').replace(/\\s+/g, ' ').trim();
const comboBox = e => { let b = e; for (let k = 0; k < 5 && b.parentElement; k++) { b = b.parentElement; if (/select|combo|dropdown/i.test(b.className || '')) return b; } return e.parentElement; };
const byIds = ids => clean((ids || '').split(/\\s+/).map(id => (document.getElementById(id) || {}).innerText || '').join(' '));
// самый большой блок вокруг поля (или группы) без чужих полей
const blockOf = members => { let b = members[0];
  while (b.parentElement && b.parentElement !== document.body && b.parentElement !== root
    && fields.every(f => members.includes(f) || !b.parentElement.contains(f))) b = b.parentElement;
  return b; };
const alone = e => near ? blockOf([e]) : null;
// таблица «строка × столбец»: вариант — заголовок столбца
const column = e => { const td = e.closest('td'), head = td && td.closest('table').rows[0]; return head && !head.contains(td) ? (head.cells[td.cellIndex] || {}).innerText : ''; };
const optText = e => clean((near && (e.innerText || alone(e).innerText)) || e.getAttribute('aria-label') || e.getAttribute('data-value') || e.getAttribute('data-answer-value')
  || (e.closest('label') || {}).innerText || (e.id && (document.querySelector(`label[for="${CSS.escape(e.id)}"]`) || {}).innerText) || (alone(e) || {}).innerText || column(e) || (e.matches(PRESS) ? e.innerText : ''));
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
    let box = e.name ? null : e.closest('[role=radiogroup],[role=group],[role=list],[role=listitem],fieldset');
    // у Google каждая галочка — свой listitem внутри list вопроса: берём весь вопрос
    if (box && !near && box.matches('[role=listitem]')) { const list = box.closest('[role=list]'); if (list && list.closest('[role=listitem]')) box = list; }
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
  // Google: вопрос — в заголовке блока; дата, строка таблицы и одна галочка подписаны без него
  const head = !near && clean((e.closest('[role=listitem]:has([role=heading])')?.querySelector('[role=heading]') || {}).innerText).replace(/\\s*\\*$/, '');
  if (head) {
    const part = many ? clean(e.closest('[role=radiogroup],[role=group]')?.getAttribute('aria-label'))
      : isChoice(e) ? (e.matches('[role=radio]') ? '' : optText(e)) : type(e) === 'date' || label.includes(head) ? '' : label;
    label = head + (part && !head.includes(part) ? ' · ' + part : '');
  }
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
  const checked = m => m.checked || m.getAttribute('aria-checked') === 'true' || m.getAttribute('aria-pressed') === 'true';
  let kind, had = false;  // had — в поле уже что-то стоит: черновик сайта или прошлый заход
  if (isFile(e)) {
    had = !!(e.files && e.files.length);
    kind = 'file';
  } else if (isCombo(e)) {
    const shown = clean((e.matches(LIST) ? e : comboBox(e) || {}).innerText);
    had = !!(e.value || (shown && shown !== clean(e.getAttribute('placeholder')) && !/^(select|выберите)/i.test(shown)));
    kind = 'combo';
  } else if (!isChoice(e)) {
    // в окне LinkedIn первый пункт бывает и настоящим (единственная почта)
    had = !!(masked(e) ? /^[^a-zа-я]+$/i.test(bare(e.value)) : e.isContentEditable ? clean(e.innerText) : type(e) === 'range' || e.matches('[role=slider]') ? false : e.multiple ? e.selectedOptions.length : e.tagName === 'SELECT' ? (near ? !empty(e.options[e.selectedIndex]) : e.selectedIndex > 0) && e.value : e.value);
    kind = e.tagName === 'SELECT' ? (e.multiple ? 'many' : 'select') : 'text';
  } else {
    had = members.some(checked);
    kind = many ? ((type(e) === 'checkbox' || e.matches('[role=checkbox]')) ? 'many' : 'one') : head && e.matches('[role=radio]') ? 'one' : 'check';
  }
  const i = out.length;
  members.forEach(m => { m.setAttribute('data-cj-q', i); if (isChoice(m)) m.setAttribute('data-cj-o', optText(m)); });
  const slide = type(e) === 'range' ? [e.min || 0, e.max || 100] : e.matches('[role=slider]') ? [e.getAttribute('aria-valuemin') || 0, e.getAttribute('aria-valuemax') || 100] : null;
  const hint = slide ? slide.join('–') : masked(e) ? clean(e.placeholder) || bare(e.value) : clean(e.getAttribute('placeholder'));
  out.push({ i, kind, required, had, label: (label || hint || optText(e) || e.name || '').slice(0, 400),
    type: e.tagName === 'TEXTAREA' || e.isContentEditable ? 'textarea' : e.matches('[role=slider]') ? 'slider' : masked(e) ? 'mask' : type(e) || e.tagName.toLowerCase(), auto: e.getAttribute('autocomplete') || '',
    name: (e.name || e.id || '').slice(0, 80), hint: hint !== label ? hint.slice(0, 120) : '', accept: e.getAttribute('accept') || '', max: e.maxLength > 0 ? e.maxLength : 0,
    options: e.multiple && e.options ? [...e.options].map(o => clean(o.text)) : kind === 'select' ? [...e.options].filter((o, k) => near ? !empty(o) : k || o.value).map(o => clean(o.text)).filter(Boolean)
      : kind === 'check' ? ['да', 'нет'] : options });
});
return out;
"""

# Вопросы, в которых QUESTIONS_JS не нашёл поля: выпадающий список Google
# (role=listbox) и незнакомые виды. Метка data-cj-q стоит на всём блоке, ответ
# ставит _put_block. Есть варианты — kind select, нет — unread: спросим человека.
# ponytail: только Google и Яндекс Формы — у других сайтов нет общей разметки
UNREAD_JS = """
const clean = s => (s || '').replace(/\\s+/g, ' ').trim();
// у Яндекса вопрос — TextQuestion, DateQuestion…; просто Question — текст-пояснение
const isQuestion = e => e.matches('.Question') ? /[a-z]Question\\b/i.test(e.className) : !!e.querySelector('[data-params]');
return [...document.querySelectorAll('[role=listitem],.Question')]
  .filter(e => (e.offsetWidth || e.offsetHeight) && isQuestion(e) && !e.querySelector('[data-cj-q],input:disabled,textarea:disabled')
    && !(e.parentElement && e.parentElement.closest('[role=listitem],.Question')))
  .map((e, k) => { const title = e.querySelector('[role=heading],.QuestionLabel') || e, i = 1000 + k;
    const options = [...new Set([...e.querySelectorAll('[role=option]')].map(o => clean(o.hasAttribute('data-value') ? o.getAttribute('data-value') : o.textContent)).filter(Boolean))];
    e.setAttribute('data-cj-q', i); e.setAttribute('data-cj-block', '');
    return { i, options, kind: options.length ? 'select' : 'unread', block: true, type: '',
      label: clean(clean(title.innerText).replace(/Обязательное поле|Обязательный вопрос|This is a required question/gi, '')).replace(/^\\*\\s*|\\s*\\*$/g, '').slice(0, 400) || 'Вопрос без названия',
      required: /\\*\\s*$/.test(clean(title.innerText)) || !!e.querySelector('[aria-required=true],.QuestionLabel-Required') }; });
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
const on = m => m.checked || m.getAttribute('aria-checked') === 'true' || m.getAttribute('aria-pressed') === 'true';
if (e.isContentEditable) { e.focus(); document.execCommand('selectAll'); return document.execCommand('insertText', false, value); }
if (all.length > 1 || e.type === 'radio' || e.type === 'checkbox' || e.matches('[role=radio],[role=checkbox],[role=switch],[aria-pressed]')) {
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
  if (e.multiple) {
    const hit = value.split(/\\s*[|;]\\s*/).map(v => pick([...e.options], o => o.text, v)).filter(Boolean); if (!hit.length) return false;
    [...e.options].forEach(o => { o.selected = hit.includes(o); });
  } else {
    const o = pick([...e.options].filter((o, k) => k || o.value), o => o.text, value); if (!o) return false;
    e.value = o.value;
  }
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
const e = all[0], on = m => m.checked || m.getAttribute('aria-checked') === 'true' || m.getAttribute('aria-pressed') === 'true';
if (e.isContentEditable) return (e.innerText || '').trim();
if (/[\\u2066-\\u2069]/.test(e.value || '')) { const v = e.value.replace(/[\\u2066-\\u2069]/g, '').trim(); return /[a-zа-я]/i.test(v) ? '' : v; }
if (e.matches('[role=slider]:not(input)')) return e.getAttribute('aria-valuenow') || '';
if (e.hasAttribute('data-cj-block')) {
  const title = e.querySelector('[role=heading],.QuestionLabel'), o = e.querySelector('[role=option][aria-selected=true]');
  if (e.querySelector('[role=option]')) return o ? (o.hasAttribute('data-value') ? o.getAttribute('data-value') : o.textContent).trim() : '';
  return (e.innerText || '').replace(title ? title.innerText : '', '').replace(/\\s+/g, ' ').trim();
}
if ((e.type || '') === 'file') return e.files && e.files.length ? e.files[0].name : '';
if (all.length > 1 || ['radio', 'checkbox'].includes(e.type) || e.matches('[role=radio],[role=checkbox],[role=switch],[aria-pressed]'))
  return all.length === 1 ? (on(e) ? 'да' : 'нет') : [...new Set(all.filter(on).map(m => m.getAttribute('data-cj-o')))].join(' | ');
if (e.multiple && e.options) return [...e.selectedOptions].map(o => o.text.trim()).join(' | ');
if (e.tagName === 'SELECT') return e.selectedIndex >= 0 && e.value ? e.options[e.selectedIndex].text.trim() : '';
if (e.matches('[aria-haspopup=listbox]:not(input):not([role=combobox])')) { const t = (e.innerText || '').trim(); return /^(select|choose|выберите)/i.test(t) ? '' : t; }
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
# «Сколько лет опыта с GitHub Copilot» — вопрос об опыте, а не ссылка на
# профиль (вживую 25.12 в поле ушла ссылка).
_SITES = ("linkedin", "github", "telegram")
_ABOUT_SKILL = re.compile(
    r"how many|years|experience|copilot|github actions|сколько|опыт|стаж",
    re.I,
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


# Согласие на обработку персональных данных даём сами: без него анкету не
# отправить. Рассылки и реклама — нет, это решает человек.
_AGREE = re.compile(
    r"соглас|приним|ознаком|разреша|consent|agree|accept|acknowledge|"
    r"have read",
    re.I,
)
_DATA = re.compile(
    r"персональн\w* данн|политик\w* (?:обработ|конфиден|приват)|"
    r"personal data|personal information|privacy|data processing|gdpr",
    re.I,
)
_ADS = re.compile(r"рассыл|реклам|marketing|newsletter|promotion", re.I)
_YES = re.compile(
    r"^\W*(?:да\b|соглас|я соглас|приним|я приним|ознаком|даю|yes\b|"
    r"(?:i )?(?:agree|accept|consent|acknowledge))",
    re.I,
)


def _data_consent(q: dict) -> str:
    """Ответ «согласен» на обработку персональных данных; не она — пусто."""
    options = q.get("options") or []
    text = " ".join([q.get("label", ""), *options])
    if not (_AGREE.search(text) and _DATA.search(text)) or _ADS.search(text):
        return ""
    if q.get("kind") == "check":
        return "да"
    if q.get("kind") not in ("one", "many", "select"):
        return ""
    if len(options) == 1:
        return options[0]
    return next((o for o in options if _YES.search(o)), "")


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
        if agreed := _data_consent(q):
            out[q["i"]] = (agreed, 100, "consent")
            continue
        key = (
            _AUTO_FIELDS.get(q.get("auto", ""))
            or _AUTO_FIELDS.get(q.get("type", ""))
            or next(
                (k for k, pat in _PROFILE_FIELDS if re.search(pat, label)), ""
            )
        )
        if key in _SITES and _ABOUT_SKILL.search(label):
            continue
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


def _put_block(driver, q: dict, value: str) -> bool:
    """Поле без input: открывает список и выбирает вариант или печатает ответ.
    True — только если ответ правда появился в вопросе. Кнопки не нажимаем:
    «Добавить файл» открыл бы окно поверх формы."""
    from selenium.webdriver.common.by import By

    before = driver.execute_script(READ_JS, q["i"]) or ""
    try:
        box = element(driver, q["i"]).find_element(
            By.CSS_SELECTOR,
            "[role=listbox],[aria-haspopup=listbox],"
            "[role=textbox],[contenteditable=true]",
        )
        box.click()
        time.sleep(0.8)
        if not driver.execute_script(COMBO_PICK_JS, value):
            if q.get("options"):
                return False
            box.send_keys(value)
    except Exception:  # noqa: BLE001 — поле не открылось: спросим человека
        return False
    time.sleep(0.6)
    after = driver.execute_script(READ_JS, q["i"]) or ""
    return after != before and norm(value) in norm(after)


def _iso(value: str) -> str:
    """12.03.1995 → 1995-03-12, со временем — 1995-03-12T10:30, 06.2020 →
    2020-06: поля-календари понимают только такой вид. Косые черты не
    трогаем: 03/12 — это и 3 декабря, и 12 марта."""
    m = re.fullmatch(
        r"(?:(\d{1,2})[.-])?(\d{1,2})[.-](\d{4})(?:[ ,T]+(\d{1,2}):(\d\d))?",
        value.strip(),
    )
    if not m:
        return value
    day = f"-{int(m[1]):02}" if m[1] else ""
    clock = f"T{int(m[4]):02}:{m[5]}" if m[4] else ""
    return f"{m[3]}-{int(m[2]):02}{day}{clock}"


def _us(value: str) -> str:
    """12.03.1995 → 03/12/1995."""
    return re.sub(r"^(\d{4})-(\d\d)-(\d\d)$", r"\2/\3/\1", _iso(value))


_MASK = re.compile(r"ДД|DD|ММ|MM|ГГГГ|YYYY|чч|hh|HH|мм|mm|сс|ss")


def _type_mask(box, value: str) -> bool:
    """Календарь Яндекс Форм (Gravity UI): дату набирают по частям, а порядок
    частей — в шаблоне самого поля: ДД.ММ.ГГГГ или MM/DD/YYYY."""
    from selenium.webdriver.common.keys import Keys

    m = re.fullmatch(
        r"(?:(\d{4})-(\d\d)-(\d\d))?T?(?:(\d{1,2}):(\d\d))?",
        _iso(value).strip(),
    )
    if not m or not m[0]:
        return False
    year, month, day, hour, minute = m.groups()
    part = {"ДД": day, "DD": day, "ММ": month, "MM": month}
    part |= {"ГГГГ": year, "YYYY": year, "чч": hour, "hh": hour, "HH": hour}
    part |= {"мм": minute, "mm": minute, "сс": "00", "ss": "00"}
    box.click()
    # стоит прошлая дата — порядок берём из подсказки, цифры лягут поверх
    order = _MASK.findall(box.get_attribute("value") or "")
    if len(order) < 2:
        order = _MASK.findall(box.get_attribute("placeholder") or "")
    if not order or not all(part[p] for p in order):
        return False
    box.send_keys(Keys.ARROW_LEFT * len(order))
    for p in order:
        for digit in part[p].zfill(len(p)):
            box.send_keys(digit)
    box.send_keys(Keys.TAB)
    return True


def _slide(box, value: str) -> bool:
    """Ползунок без input: стрелками до нужного числа."""
    from selenium.webdriver.common.keys import Keys

    goal = re.search(r"\d+", value)
    if not goal:
        return False
    box.send_keys(Keys.HOME)
    for _ in range(200):
        now = float(box.get_attribute("aria-valuenow") or 0)
        if now >= int(goal[0]):
            return True
        box.send_keys(Keys.ARROW_RIGHT)
        if float(box.get_attribute("aria-valuenow") or 0) == now:
            return False
    return False


def read_options(driver, q: dict) -> list[str]:
    """Варианты списка-кнопки видны, только пока он открыт: открыть,
    прочитать и закрыть — тогда ИИ и человек выбирают из настоящих."""
    from selenium.webdriver.common.action_chains import ActionChains
    from selenium.webdriver.common.keys import Keys

    try:
        element(driver, q["i"]).click()
        time.sleep(0.5)
        found = driver.execute_script(
            "return [...document.querySelectorAll('[role=option]')]"
            ".filter(o => o.offsetWidth || o.offsetHeight)"
            ".map(o => o.innerText.trim()).filter(Boolean)"
        )
        ActionChains(driver).send_keys(Keys.ESCAPE).perform()
        return found or []
    except Exception:  # noqa: BLE001 — не открылся: останется без вариантов
        return []


def put(driver, q: dict, value: str) -> bool:
    """Ставит ответ в поле: файл — через выбор файла, выпадающий список ATS —
    ввод и клик по найденному варианту, остальное — скриптом."""
    if q.get("block"):
        return _put_block(driver, q, value)
    if q.get("type") in ("date", "datetime-local", "month"):
        value = _iso(value)
    if re.search(r"mm/dd/yyyy", q.get("hint", ""), re.I):
        # LinkedIn: дата обычной строкой, но в американском порядке
        value = _us(value)
    if q.get("type") == "mask":
        try:
            return _type_mask(element(driver, q["i"]), value)
        except Exception:  # noqa: BLE001 — поле закрыто: спросим человека
            return False
    if q.get("type") == "slider":
        return _slide(element(driver, q["i"]), value)
    if q.get("kind") == "file":
        try:
            element(driver, q["i"]).send_keys(value)
            return True
        except Exception:  # noqa: BLE001 — поле не принимает файл
            return False
    # часы и минуты у Google — тоже combobox, но без списка: просто ввод
    if q.get("kind") == "combo" and q.get("type") != "number":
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
    return norm(shown) in (
        norm(asked),
        norm(_iso(asked)),
        norm(_us(asked)),
    ) or (len(digits) > 6 and digits == re.sub(r"\D", "", shown))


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
    if kind in ("check", "many", "one", "select", "combo", "unread"):
        return True  # вариант выбран — какой, решил подбор ближайшего
    return same(asked, shown) or norm(shown).startswith(norm(asked)[:20])


# Не запоминаем: номера документов и согласия — на них человек отвечает сам,
# а память агента уходит в запросы к нейросети.
_SECRET = re.compile(
    r"паспорт|снилс|\bинн\b|карт[аы]\b|удостоверени|свидетельств|документ|"
    r"расч[её]тн\w* сч[её]т|passport|\bssn\b|social security|\bcard\b|"
    r"licen[sc]e|national id|tax id|\biban\b",
    re.I,
)
_NEVER = re.compile(
    r"кем выдан|код подразделени|согласи[еяю]\b|consent|"
    r"персональн\w* данн|политик\w* (?:обработ|конфиден)|privacy policy|"
    r"(?:соглас|\bagree).*(?:обработ|данны|услови|политик|правил|оферт|"
    r"рассылк|\bdata\b|terms|policy|processing)",
    re.I,
)


# Анкета до собеседования просит номер паспорта, СНИЛС, карту — так собирают
# данные мошенники. «Есть паспорт РФ?» с ответом да/нет — обычный вопрос.
_ASKS_ID = re.compile(
    r"паспортн\w* данн|"
    r"(?:номер|сери[яию]|скан|фото|копи[яию]|данные|разворот)[^?]{0,50}паспорт|"
    r"паспорт[^?]{0,30}(?:номер|сери[яию]|скан|фото|копи[яию])|"
    r"кем выдан|код подразделени|\bснилс\b|\bинн\b|"
    r"(?:номер|реквизит|данные)\w*[^?]{0,25}\bкарт[ыа]\b|"
    r"расч[её]тн\w* сч[её]т|\bcv[vc]2?\b|код из (?:смс|sms)|"
    r"passport (?:number|no\b|scan|copy)|\bssn\b|social security|"
    r"bank account|(?:credit|debit|bank) card|card number|national id",
    re.I,
)
_NOT_ID = re.compile(
    r"лояльност|бонусн|скидочн|^\W*(?:есть ли|наличие|имеется|у вас есть)",
    re.I,
)


def asks_documents(questions: list[dict]) -> list[str]:
    """Подписи полей, куда просят вписать документы или карту."""
    return [
        q["label"]
        for q in questions
        if q.get("kind") not in ("check", "one", "many", "select")
        and _ASKS_ID.search(q.get("label", ""))
        and not _NOT_ID.search(q["label"])
    ]


def worth_learning(label: str, kind: str, value: str) -> bool:
    if not label or not value or kind == "file" or _NEVER.search(label):
        return False
    return not (_SECRET.search(label) and len(re.sub(r"\D", "", value)) >= 4)
