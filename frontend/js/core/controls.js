'use strict';
/* Кирпичики разметки: переключатели, чипы, выбор. */

const tg = (k, label = '') => `<button type="button" class="tg" role="switch" aria-checked="${!!ST[k]}" data-k="${k}" aria-label="${esc(label)}"><i></i></button>`;
const tgRow = (k, t, s = '') => `<div class="row"><span class="t">${t}${s ? `<small>${s}</small>` : ''}</span>${tg(k, t)}</div>`;
const hint = t => `<p class="hint">${t}</p>`;
const cap = t => `<div class="cap">${t}</div>`;
function seg(k, opts, o = {}) {
  if (ST[k] === undefined) ST[k] = opts[0][0];
  const cur = ST[k], i = Math.max(0, opts.findIndex(x => x[0] === cur));
  return `<div class="seg ${o.cls || ''}" data-k="${k}" ${o.ui ? 'data-ui' : ''} role="tablist" style="--n:${opts.length};--i:${i}"><i class="lens"></i>${opts.map(([v, l]) => `<button type="button" role="tab" data-v="${v}" aria-selected="${v === cur}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function chips(k, opts, multi) {
  const on = v => multi ? (ST[k] || []).includes(v) : ST[k] === v;
  return `<div class="chips" data-k="${k}" ${multi ? 'data-multi' : ''}>${opts.map(([v, l]) => `<button type="button" class="chip ${on(v) ? 'on' : ''}" data-v="${esc(v)}" aria-pressed="${on(v)}">${l}</button>`).join('')}</div>`;
}
const radio = (k, opts) => `<div class="radios" data-k="${k}" role="radiogroup">${opts.map(([v, t, s, tag]) => `<button type="button" class="rc ${ST[k] === v ? 'on' : ''}" data-v="${v}" role="radio" aria-checked="${ST[k] === v}"><i class="rd"></i><span class="t">${t}${s ? `<small>${s}</small>` : ''}</span>${tag ? `<span class="tag">${tag}</span>` : ''}</button>`).join('')}</div>`;
const spinner = (t = '') => `<div class="spin-row"><i class="spin"></i>${t}</div>`;
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); };

const UIKEYS = new Set(['ob_resume']);
let savedT;
function saved() {
  const s = $('#saved'); restart(s, 'show');
  clearTimeout(savedT); savedT = setTimeout(() => s.classList.remove('show'), 1400);
}
const EFFECT = {
  theme: () => applyTheme(),
};
function changed(k) {
  EFFECT[k]?.();
  if (!UIKEYS.has(k)) saved();
}
