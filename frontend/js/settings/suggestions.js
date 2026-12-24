/* Подсказки: пишешь название, сохраняется номер из справочника. */

import { shUI } from './icons.js';
import { HUB } from './state.js';
import { getPath, h, q, qa, restartClass, setPath } from './helpers.js';
import { api } from './api.js';
import { queuePathSave } from './saving.js';
import { fieldLabel } from './controls.js';
import { nearRadius, nearSet } from './nearby.js';

const SUG_LABELS = (() => { try { return JSON.parse(localStorage.getItem('cj-suggest-labels') || '{}'); } catch (e) { return {}; } })();
const SUG_DICTS = ['hh_role', 'hh_industry', 'hh_metro'];

function sugRemember(kind, id, title) {
  (SUG_LABELS[kind] = SUG_LABELS[kind] || {})[id] = title;
  try { localStorage.setItem('cj-suggest-labels', JSON.stringify(SUG_LABELS)); } catch (e) { /* ignore */ }
}

function sugValues(path, sep) {
  const v = getPath(HUB.snap, path);
  return Array.isArray(v) ? v.map(String) : String(v || '').split(sep).map(x => x.trim()).filter(Boolean);
}

function sugChips(path, kind, vals, tone) {
  return vals.map(id => '<span class="sh-tag ' + tone + '" data-sh-sug-item="' + h(id) + '">' + h((SUG_LABELS[kind] || {})[id] || id) +
    '<button type="button" data-sh-sug-remove="' + h(id) + '" aria-label="Убрать">' + shUI('close', 11) + '</button></span>').join('');
}

// sep задаёт хранение строкой (отрасли «;», метро «,»); без него — список
export function suggestField(path, kind, label, placeholder, o) {
  o = o || {};
  const sep = o.sep || ',';
  const vals = sugValues(path, sep);
  return '<div class="sh-field sh-suggest" data-sh-sug="' + h(path) + '" data-kind="' + h(kind) + '" data-sep="' + h(sep) + '" data-tone="' + (o.tone || 'info') + '">' +
    fieldLabel(label, sep === 'point' ? '' : '<span class="sh-count-badge" data-sh-sug-count>' + vals.length + '</span>') +
    '<div class="sh-chip-box">' + sugChips(path, kind, vals, o.tone || 'info') +
    '<input type="text" data-sh-sug-input placeholder="' + h(placeholder) + '" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="' + h(label) + '"></div>' +
    '<div class="sh-suggest-list" role="listbox" hidden></div></div>';
}

function sugSet(field, vals) {
  const path = field.dataset.shSug;
  const sep = field.dataset.sep;
  const cur = getPath(HUB.snap, path);
  setPath(HUB.snap, path, Array.isArray(cur) ? vals : vals.join(sep === ';' ? '; ' : ', '));
  qa('.sh-tag', field).forEach(t => t.remove());
  const input = q('[data-sh-sug-input]', field);
  input.insertAdjacentHTML('beforebegin', sugChips(path, field.dataset.kind, vals, field.dataset.tone));
  const count = q('[data-sh-sug-count]', field);
  count.textContent = String(vals.length);
  restartClass(count, 'sh-pop');
  if (field.dataset.sep === 'point') return;
  queuePathSave(path, 0);
}

export function sugClose(field) {
  const list = q('.sh-suggest-list', field);
  if (list) list.hidden = true;
  const input = q('[data-sh-sug-input]', field);
  if (input) input.setAttribute('aria-expanded', 'false');
}

function sugRender(field, items, note) {
  const list = q('.sh-suggest-list', field);
  HUB.ui.sugItems = items;
  list.innerHTML = items.length ? items.map((it, i) =>
    '<button type="button" class="sh-suggest-item" role="option" data-sh-sug-pick="' + i + '">' +
    (it.color ? '<i class="sh-suggest-dot" style="background:' + h(it.color) + '"></i>' : '') +
    '<span>' + h(it.title) + (it.sub ? '<small>' + h(it.sub) + '</small>' : '') + '</span></button>').join('')
    : '<div class="sh-suggest-empty">' + h(note || 'Ничего не нашлось') + '</div>';
  list.hidden = false;
  q('[data-sh-sug-input]', field).setAttribute('aria-expanded', 'true');
}

async function sugFetch(field, kind, text) {
  const seq = HUB.ui.sugSeq = (HUB.ui.sugSeq || 0) + 1;
  try {
    const res = await api('/api/suggest?kind=' + encodeURIComponent(kind) + '&q=' + encodeURIComponent(text));
    if (seq === HUB.ui.sugSeq) sugRender(field, res.items || []);
  } catch (e) {
    if (seq === HUB.ui.sugSeq) sugRender(field, [], e.message || 'Площадка не ответила');
  }
}

function sugPick(field, it) {
  const input = q('[data-sh-sug-input]', field);
  input.value = '';
  sugClose(field);
  if (field.dataset.sep === 'point') { nearSet(it.lat, it.lng, nearRadius(), it.title); return; }
  sugRemember(field.dataset.kind, String(it.id), it.title);
  const vals = sugValues(field.dataset.shSug, field.dataset.sep);
  if (!vals.includes(String(it.id))) vals.push(String(it.id));
  sugSet(field, vals);
  input.focus();
}

// названия уже сохранённых ID справочников hh — один запрос на поле
export function sugHydrate() {
  qa('[data-sh-sug]', HUB.root).forEach(field => {
    const kind = field.dataset.kind;
    if (!SUG_DICTS.includes(kind) || field.dataset.sep === 'point') return;
    const ids = sugValues(field.dataset.shSug, field.dataset.sep).filter(id => /^[0-9.]+$/.test(id) && !(SUG_LABELS[kind] || {})[id]);
    if (!ids.length) return;
    api('/api/suggest?kind=' + kind + '&ids=' + encodeURIComponent(ids.join(','))).then(res => {
      Object.entries(res.labels || {}).forEach(([id, title]) => sugRemember(kind, id, title));
      qa('[data-sh-sug-item]', field).forEach(tag => {
        const title = (SUG_LABELS[kind] || {})[tag.dataset.shSugItem];
        if (title) tag.firstChild.textContent = title;
      });
    }).catch(() => {});
  });
}

export function sugClick(target) {
  const pick = target.closest('[data-sh-sug-pick]');
  if (pick) { sugPick(pick.closest('[data-sh-sug]'), HUB.ui.sugItems[Number(pick.dataset.shSugPick)]); return true; }
  const rm = target.closest('[data-sh-sug-remove]');
  if (rm) {
    const field = rm.closest('[data-sh-sug]');
    sugSet(field, sugValues(field.dataset.shSug, field.dataset.sep).filter(v => v !== rm.dataset.shSugRemove));
    return true;
  }
  qa('.sh-suggest-list:not([hidden])', HUB.root).forEach(l => { if (!l.parentNode.contains(target)) sugClose(l.parentNode); });
  return false;
}

export function sugInput(t) {
  const field = t.closest('[data-sh-sug]');
  clearTimeout(HUB.ui.sugTimer);
  const text = t.value.trim();
  if (text.length < 2) { sugClose(field); return; }
  HUB.ui.sugTimer = setTimeout(() => sugFetch(field, field.dataset.kind, text), 300);
}

export function sugKeydown(e, t) {
  const field = t.closest('[data-sh-sug]');
  if (e.key === 'Escape') { sugClose(field); return; }
  if (e.key === 'ArrowDown') { const first = q('.sh-suggest-item', field); if (first) { e.preventDefault(); first.focus(); } return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const list = q('.sh-suggest-list', field);
  if (field.dataset.sep === 'point' && t.value.trim().length >= 3) {
    clearTimeout(HUB.ui.sugTimer);
    sugFetch(field, 'address', t.value.trim()); // адрес — только по Enter
  } else if (!list.hidden && HUB.ui.sugItems && HUB.ui.sugItems.length) {
    sugPick(field, HUB.ui.sugItems[0]);
  }
}
