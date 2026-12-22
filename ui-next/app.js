'use strict';
/* CrossJob — прототип нового интерфейса на заглушках (данные в data.js, сцена в scene.js).
   Раскладка, размеры и характер движения повторяют siziph.ru; код, графика и тексты свои. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, REDUCE ? 0 : ms));
const num = n => Number(n).toLocaleString('ru-RU');
const restart = (e, c) => { if (!e) return; e.classList.remove(c); void e.offsetWidth; e.classList.add(c); };
const DESK = matchMedia('(min-width:1024px)');

/* ---------- иконки ---------- */
const I = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/>',
  card: '<rect x="2.5" y="5.5" width="19" height="13" rx="3"/><path d="M2.5 10h19M6.5 14.5h4"/>',
  stats: '<path d="M4 19v-8M10 19V5M16 19v-6M21 19H3"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
  // шестерёнка разделов — рисунок Lucide «settings» (ISC)
  cog: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="m15 5-7 7 7 7"/>', chev: '<path d="m6 9 6 6 6-6"/>', right: '<path d="m9 5 7 7-7 7"/>',
  out: '<path d="M7 17 17 7M9 7h8v8"/>',
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  bag: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3 12.5h18"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3"/>',
  send: '<path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="m10 13 4.5-4.5"/>',
  linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4V8h4v2a6 6 0 0 1 2-2z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
  avito: '<circle cx="8.5" cy="8.5" r="3" fill="#00AAFF" stroke="none"/><circle cx="15.5" cy="8.5" r="3" fill="#965EEB" stroke="none"/><circle cx="8.5" cy="15.5" r="3" fill="#97CF26" stroke="none"/><circle cx="15.5" cy="15.5" r="3" fill="#FF6163" stroke="none"/>',
  geekjob: '<rect x="3" y="3" width="8" height="8" rx="2.2" fill="#65b762" stroke="none"/><rect x="13" y="3" width="8" height="8" rx="2.2" fill="#fc811e" stroke="none"/><rect x="3" y="13" width="8" height="8" rx="2.2" fill="#1987dd" stroke="none"/><rect x="13" y="13" width="8" height="8" rx="2.2" fill="#8b93a8" stroke="none"/>',
  getmatch: '<path d="M4.5 19.5c3.4-6.6 5.8-1.4 9.2-7.2 2-3.4 3.2-6.4 5.8-8" fill="none" stroke="#9B7AE8" stroke-width="3" stroke-linecap="round"/><circle cx="4.5" cy="19.5" r="2.6" fill="#ffc857" stroke="none"/><circle cx="19.5" cy="4.3" r="2.6" fill="#ffc857" stroke="none"/>',
  chat: '<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z"/>',
  task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  clip: '<path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  play: '<path d="M8 5v14l11-7z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  up: '<path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 3 2l-1 4h5.5a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 17 20H7"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  paper: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2M7.5 9h6M7.5 12.5h6M7.5 16h4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01"/>',
  clock: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5M5 4 2.5 6.5M19 4l2.5 2.5"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  cup: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
  doc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
};
const ic = (n, s = 20, cls = '') => `<svg class="i ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;

const RESPONSE_GLYPHS = {
  today: '<path d="M5 19 19 5m-8 0h8v8M5 12v7h7"/>',
  week: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M8 4v3m8-3v3M4 10h16m-11 5h6"/>',
  inv: '<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l1-3a7.5 7.5 0 1 1 13-4.5Z"/><path d="m9.5 11.4 2.1 2.1 4.1-4.1"/>',
  seen: '<path d="M3 12s3.2-5.8 9-5.8 9 5.8 9 5.8-3.2 5.8-9 5.8S3 12 3 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  pay: '<rect x="4" y="6.5" width="16" height="11" rx="2.5"/><circle cx="12" cy="12" r="2.4"/><path d="M6.5 12h.2m10.6 0h.2"/>',
  cut: '<path d="M4.5 5.5h15l-5.7 6.7v5.5l-3.6 1.5v-7zM18 15.5h3"/>',
  offers: '<rect x="4" y="7.5" width="16" height="12" rx="2.5"/><path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M4 12.5h16M11 12v2.5h2V12"/>',
  market: '<path d="M4.5 5v14h15m-12-5 3.5-3.5 3 2 4.5-5M15.5 7.5h3v3"/>',
  need: '<path d="M4 13.5h4.5l1.5 2h4l1.5-2H20M8 5H6l-2 8.5v4A1.5 1.5 0 0 0 5.5 19h13a1.5 1.5 0 0 0 1.5-1.5v-4L18 5h-2M12 5v4m0 2.5h.01"/>',
  wrote: '<rect x="4" y="6" width="16" height="12" rx="2.5"/><path d="m5 7.5 5.7 4.7a2 2 0 0 0 2.6 0L19 7.5"/>',
  silent: '<circle cx="12" cy="12" r="7.5"/><path d="M12 8.5V12l2.8 1.6"/>',
  discard: '<circle cx="12" cy="12" r="7.5"/><path d="m6.7 17.3 10.6-10.6"/>',
};
const responseGlyph = (name, size = 20) => `<svg class="i response-glyph" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${RESPONSE_GLYPHS[name] || ''}</svg>`;

/* ---------- состояние ---------- */
// Настройки. У Sizif каждое изменение сразу уходит в POST /api/app/settings, кнопки «Сохранить» нет.
const ST = {
  acct: 'hh', fpane: 'vac', min_salary: '', show_no_salary: true, city: [], city_any: false, reloc: [], fmt: ['remote'], emp: 'full',
  stop: [], title_only: false, skip_tests: false, labels: [], order_by: '', clr_block: false, clr_chat: false, clr_old: '', smart: false, rating: '0', unrated: true, accr: false, excl: [], mode: 'balance', rules: [], rule_text: '', min_fit: '0',
  model: 'base', letter_mode: 'ai', letter_style: 'neutral', letter_tone: 'natural', letter_contacts: 'Телеграм: @example\nGitHub: github.com/example', letter_notes: '', letter_prompt: '', letter_links: '', letter_own: '',
  reply: 'bots', theme: localStorage.getItem('cj-theme') || 'dark', profile: D.profile.map(p => p[2]), resume_mode: 'match',
  contacts_src: 'resume', files: D.files.map(f => ({ ...f })), res_r1: true, res_r2: false, form_send: 'me',
};
const APP = { src: 'hh', filter: 'all', loads: 0, deckAt: 0, saved: 0, evN: 0, autoReply: false, needF: 'all', skPer: 'week', si: 0, extra: [] };
const FMT = { any: 'Любой', remote: 'Удалёнка', office: 'Офис', hybrid: 'Гибрид', travel: 'Разъездной' }, EMP = { full: 'Полная', part: 'Подработка', all: 'Всё вместе' };
const TONE = { business: 'деловой', natural: 'естественный', lively: 'живой' };
// Структура письма; подписи дублируют бэкенд (hh_ai.LETTER_STYLE_LABELS),
// потому что сводка рисуется до ответа /api/hh/ai.
const LSTYLE = { memorable: 'запоминающийся', neutral: 'нейтральный', classic: 'классический' };
const MODES = [['normal', 'Как обычно', 'ИИ убирает только явные несовпадения'], ['balance', 'Баланс', 'строже: отсеивает всё, что не подходит по резюме', 'СОВЕТУЕМ']];
const REPLY = [['off', 'Не переписываться', 'ИИ только отправляет отклики, переписку ведёте вы'], ['drafts', 'Черновики', 'ИИ готовит ответ, вы отправляете одной кнопкой'], ['bots', 'Только с ботами', 'ИИ отвечает роботам и автоворонкам, людям — вы']];
const WHEN = ['всегда', 'если просят код', 'если просят портфолио', 'для вакансий с тестом'];
const STATUS = { sent: ['отправлен', ''], inv: ['приглашение', 'g'], msg: ['пишут', 'a'], no: ['отказ', ''] };
const KIND = { form: ['Анкета', 'task'], write: ['Написать', 'send'], reply: ['Ответить', 'chat'] };
const appById = id => D.apps.find(a => a.id == id) || APP.extra.find(a => a.id == id);

/* ---------- кирпичики разметки ---------- */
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
const fold = (k, t, v, body, o = {}) => `<div class="fold ${o.cls || ''}" data-fold="${k}"><button type="button" class="fh" aria-expanded="false"><span class="t">${t}${o.sub ? `<small>${o.sub}</small>` : ''}</span>${o.tag || ''}<span class="v" data-v="${k}">${v}</span><span class="chev">${ic('chev', 16)}</span></button><div class="fb"><div><div class="fbi">${body}</div></div></div></div>`;
const navRow = (act, t, v = '', s = '', tag = '') => `<button type="button" class="row tap" data-act="${act}"><span class="t">${t}${s ? `<small>${s}</small>` : ''}</span>${tag}<span class="v">${v}</span>${ic('right', 16, 't3')}</button>`;
const tagChips = k => ST[k].map((v, i) => `<button type="button" class="chip on x" data-act="tag-del" data-k="${k}" data-i="${i}" aria-label="Убрать ${esc(v)}">${esc(v)} ${ic('x', 12)}</button>`).join('');
const tagInput = (k, ph) => `<div class="tagbox"><div class="chips" data-tags="${k}">${tagChips(k)}</div><input class="field" data-tagin="${k}" placeholder="${ph}" autocomplete="off"></div>`;
const spinner = (t = '') => `<div class="spin-row"><i class="spin"></i>${t}</div>`;
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); };

/* ---------- сводки в строках настроек ---------- */
const SUM = {
  city: () => ST.city.length ? ST.city.join(', ') : 'Все города',
  reloc: () => ST.reloc.length ? plural(ST.reloc.length, 'страна', 'страны', 'стран') : 'нет',
  fmt: () => !ST.fmt.length || ST.fmt.includes('any') ? 'Любой' : ST.fmt.map(v => FMT[v]).join(', '),
  emp: () => EMP[ST.emp],
  stop: () => ST.stop.length ? plural(ST.stop.length, 'слово', 'слова', 'слов') : 'выключено',
  rating: () => ST.rating === '0' ? 'любой' : 'от ' + ST.rating.replace('.', ','),
  excl: () => ST.excl.length ? plural(ST.excl.length, 'компания', 'компании', 'компаний') : 'выключено',
  mode: () => MODES.find(m => m[0] === ST.mode)[1],
  filter: () => { const n = ST.rules.length + (ST.rule_text.trim() ? 1 : 0), fit = +ST.min_fit > 0 ? `от ${ST.min_fit}%` : ''; return [n ? plural(n, 'правило', 'правила', 'правил') : '', fit].filter(Boolean).join(' · ') || 'Не задан'; },
  model: () => D.models.find(m => m[0] === ST.model)[1],
  letter: () => ST.letter_mode === 'ai' ? `ИИ · ${LSTYLE[ST.letter_style] || LSTYLE.neutral}, ${TONE[ST.letter_tone] || TONE.natural} тон` : 'свой текст для всех',
  files: () => `${ST.files.length} из 10`,
  reply: () => REPLY.find(r => r[0] === ST.reply)[1],
  profile: () => `${ST.profile.filter(v => String(v).trim()).length} из 12`,
};
const SUMK = { rules: 'filter', rule_text: 'filter', min_fit: 'filter', letter_mode: 'letter', letter_style: 'letter', letter_tone: 'letter' };
const UIKEYS = new Set(['acct', 'fpane', 'filter', 'skper', 'needf', 'fseg', 'ob_resume']);
function updSum(k) { const f = SUM[k]; if (f) $$(`[data-v="${k}"]`).forEach(e => { e.textContent = f(); restart(e, 'flash'); }); }

let savedT;
function saved() {
  const s = $('#saved'); restart(s, 'show');
  clearTimeout(savedT); savedT = setTimeout(() => s.classList.remove('show'), 1400);
}
const RMH = { match: 'Для каждой вакансии ИИ выберет резюме, которое подходит лучше.', turn: 'Резюме чередуются: одно отклик, другое следующий.' };
const EFFECT = {
  theme: () => applyTheme(),
  smart: () => { if (ST.smart) { Scene.set('run'); toast('Умный отклик включён — агент снят с паузы и откликается ровно'); } },
  res_r1: () => { D.resumes[0].on = ST.res_r1; }, res_r2: () => { D.resumes[1].on = ST.res_r2; },
  resume_mode: () => { const h = $('#rmh'); if (h) h.textContent = RMH[ST.resume_mode]; },
  city: () => renderCity(),
};
function changed(k) {
  updSum(SUMK[k] || k);
  EFFECT[k]?.();
  if (!UIKEYS.has(k)) saved();
}

/* ---------- тема ---------- */
function applyTheme() {
  localStorage.setItem('cj-theme', ST.theme);
  const dark = ST.theme === 'dark' || (ST.theme === 'sys' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => ST.theme === 'sys' && applyTheme());

/* ---------- вкладки ---------- */
const TABS = [['home', 'Главная', 'home'], ['stats', 'Отклики', 'send'], ['set', 'Настройки', 'cog']];
let cur = null;
function renderTabs() {
  $('#tabs').innerHTML = `<div class="brand"><b>Cross</b>Job</div><i class="lens"></i>` + TABS.map(([k, n, i]) => `<button type="button" class="tab" data-tab="${k}" aria-label="${n}">${ic(i, 22)}<span>${n}</span><i class="tdot" data-dot="${k}"></i></button>`).join('');
}
function show(v) {
  closeAll();
  if (cur === v) { $('#' + v).scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' }); return; }
  cur = v;
  $$('.scr').forEach(s => { const on = s.id === v; s.hidden = !on; if (on) { s.scrollTop = 0; restart(s, 'in'); } });
  $$('.tab').forEach(b => { const on = b.dataset.tab === v; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  moveLens(true);
}
function moveLens(sweep) {
  const nav = $('#tabs'), lens = $('.lens', nav), tabs = $$('.tab', nav), i = tabs.findIndex(t => t.classList.contains('on'));
  if (DESK.matches || i < 0) return;
  const W = nav.clientWidth - 16, g = 2.26, u = W / (g + tabs.length - 1); // активная вкладка в 2,26 раза шире: 172 из 400 px
  lens.style.left = 8 + i * u + 'px'; lens.style.width = g * u + 'px';
  if (sweep) restart(lens, 'sweep');
}
addEventListener('resize', () => moveLens(false));

/* ---------- слои: шторки, страницы, полноэкранные ---------- */
const stack = [];
function open(html, o = {}) {
  const kind = o.kind || 'sheet';
  const ov = el(`<div class="ov k-${kind} ${o.cls || ''}"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(o.label || '')}">${kind === 'sheet' ? '<div class="grip" aria-hidden="true"></div>' : ''}${html}</div></div>`);
  $('#layer').append(ov);
  const item = { ov, onClose: o.onClose };
  stack.push(item);
  ov.addEventListener('pointerdown', e => { item.down = e.target === ov; });
  ov.addEventListener('click', e => { if (e.target === ov && item.down) close(); item.down = false; });
  if (kind === 'sheet') dragToClose(ov);
  setTimeout(() => $('[autofocus]', ov)?.focus({ preventScroll: true }), 320);
  return ov.firstElementChild;
}
function close() {
  const top = stack.pop(); if (!top) return;
  top.ov.classList.add('out'); top.onClose?.();
  setTimeout(() => top.ov.remove(), REDUCE ? 0 : 260);
}
function closeAll() { while (stack.length) close(); }
const headHtml = (title, o = {}) => `<div class="sh-head">${o.icon || ''}<div class="grow"><h3>${title}</h3>${o.sub ? `<div class="sub">${o.sub}</div>` : ''}</div>${o.right || ''}<button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div>`;
function sheet(title, body, o = {}) {
  return open(headHtml(title, o) + `<div class="sh-body">${body}</div>${o.foot ? `<div class="sh-foot">${o.foot}</div>` : ''}`, { ...o, label: title });
}
function page(title, body, o = {}) {
  return open(`<div class="pg-head"><button type="button" class="sq" data-close aria-label="Назад">${ic('back', 20)}</button><div class="grow"><h2>${title}</h2>${o.sub ? `<div class="sub">${o.sub}</div>` : ''}</div>${o.right || ''}</div><div class="sh-body">${body}</div>`, { ...o, kind: 'page', label: title });
}
// шторку можно стянуть вниз за ручку или шапку
function dragToClose(ov) {
  const sh = ov.firstElementChild; let y0 = null, dy = 0;
  sh.addEventListener('pointerdown', e => {
    if (DESK.matches || !e.target.closest('.grip,.sh-head') || e.target.closest('button')) return;
    y0 = e.clientY; dy = 0; sh.setPointerCapture(e.pointerId); sh.classList.add('drag');
  });
  sh.addEventListener('pointermove', e => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); sh.style.transform = `translateY(${dy}px)`; });
  const end = () => { if (y0 === null) return; y0 = null; sh.classList.remove('drag'); if (dy > 110) close(); else sh.style.transform = ''; };
  sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
}
function toast(msg, act) {
  const t = el(`<div class="toast" role="status">${esc(msg)}</div>`);
  if (act) { t.classList.add('tap'); t.addEventListener('click', () => { act(); t.remove(); }); }
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, act ? 4200 : 2600);
}
function shake(e) { restart(e, 'shake'); }

/* ---------- главная ---------- */
const ART = {
  news: '<rect x="10" y="16" width="52" height="56" rx="7" fill="currentColor"/><rect x="18" y="26" width="36" height="8" rx="2" fill="#0d0f16" opacity=".5"/><rect x="18" y="40" width="15" height="22" rx="2" fill="#0d0f16" opacity=".3"/><rect x="38" y="40" width="16" height="4" rx="2" fill="#0d0f16" opacity=".3"/><rect x="38" y="48" width="16" height="4" rx="2" fill="#0d0f16" opacity=".3"/><rect x="38" y="56" width="10" height="4" rx="2" fill="#0d0f16" opacity=".3"/>',
  funnel: '<path d="M6 12h68L46 44v24l-12 8V44z" fill="currentColor"/>',
  q: '<circle cx="40" cy="40" r="32" fill="currentColor"/><path d="M30 31a10 10 0 1 1 14 9c-3 1.5-4 3-4 7" stroke="#0d0f16" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="40" cy="60" r="4.5" fill="#0d0f16"/>',
  stack: '<rect x="22" y="8" width="44" height="54" rx="5" fill="currentColor" opacity=".4"/><rect x="15" y="15" width="44" height="54" rx="5" fill="currentColor" opacity=".7"/><rect x="8" y="22" width="44" height="54" rx="5" fill="currentColor"/>',
  play: '<circle cx="40" cy="40" r="32" fill="currentColor"/><path d="M33 26v28l22-14z" fill="#0d0f16"/>',
};
const PROMOS = [
  { act: 'digest', big: '+58', c: 'var(--money)', s: 'откликов за неделю', art: 'news' },
  { act: 'filter', big: 'ИИ-<br>фильтр', c: 'var(--red)', s: '', art: 'funnel', glow: 1 },
  { act: 'whynot', big: 'Почему', c: 'var(--queue)', s: 'не откликнулся?', art: 'q' },
  { act: 'archive', big: 'Архив', c: '#7FB6FF', s: 'откликов за неделю', art: 'stack' },
  { act: 'stories', big: 'Как это', c: '#F4F4F5', s: 'работает', art: 'play' },
];
const SRC = [['hh', 'hh.ru', 'search', 0, '#FF2E3D', 'rgba(255,46,61,.32)'], ['habr', 'Хабр', 'bag', 0, '#42DCC8', 'rgba(66,220,200,.32)'],
  ['linkedin', 'LinkedIn', 'linkedin', 0, '#2F8FFF', 'rgba(47,143,255,.32)'],
  ['sites', 'Сайты', 'globe', 0, '#E0A24C', 'rgba(224,162,76,.32)'], ['avito', 'Avito', 'avito', 0, '#00AAFF', 'rgba(0,170,255,.32)'],
  ['geekjob', 'GeekJob', 'geekjob', 0, '#2E8F5A', 'rgba(79,192,122,.32)'], ['getmatch', 'GetMatch', 'getmatch', 0, '#7A57C9', 'rgba(142,106,214,.32)'],
  ['tg', 'Каналы', 'send', 0, '#2AABEE', 'rgba(42,171,238,.32)']];
const SRC_BRAND = { hh: 'hh', habr: 'habr', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch', tg: 'telegram' };
const LOCK = {};
const SLABEL = { run: ['работает', 'g', ''], pause: ['на паузе', '', ''], limit: ['лимит на сегодня', 'a', 'до завтра'], night: ['давно на паузе', '', 'сплю…'], wait: ['ждёт капчу', 'a', 'нужна капча!'] };

function renderHome() {
  const promo = p => `<button type="button" class="promo ${p.glow ? 'glow' : ''}" data-act="${p.act}" style="--c:${p.c}"><b>${p.big}</b>${p.s ? `<small>${p.s}</small>` : ''}<svg class="art" viewBox="0 0 80 80" aria-hidden="true">${ART[p.art]}</svg></button>`;
  const swb = ([k, l, i, lock, c, g]) => `<button type="button" class="swb ${k === APP.src ? 'on' : ''} ${lock ? 'lock' : ''}" style="--c:${c};--g:${g}" data-src="${k}" role="tab" aria-selected="${k === APP.src}" aria-label="${l}"><span class="swi">${SRC_BRAND[k] && window.CJBrandIcon ? CJBrandIcon(SRC_BRAND[k], 20) : ic(i, 19)}${lock ? `<span class="swk">${ic('lock', 9)}</span>` : ''}</span><span class="swl"><span>${l}</span></span></button>`;
  const max = D.funnel[0][1];
  $('#home').innerHTML = `<div class="wrap home"><div class="colA">
    <div class="promos">${PROMOS.map(promo).join('')}</div>
    <div class="agsec">
      <div class="panes">
        <div class="pane" data-pane-src="hh">
          <div class="scene" id="scene" role="button" tabindex="0" aria-label="Агент. Нажмите, чтобы запустить или поставить на паузу">
            <div class="hud"><h2>Отклики на HH</h2><span class="st" id="st"><i></i><span>на паузе</span></span></div>
            <div class="cnt"><b id="sent">0</b><span>из ${D.limit} сегодня</span><span class="cut">✕ отсеяно ИИ: <i id="cut">0</i></span></div>
            <span class="caph" id="caph">на паузе</span>
            <span class="qbadge" id="qbadge" hidden></span>
          </div>
        </div>
        <div class="pane" data-pane-src="habr" hidden>${habrCard()}</div>
        <div class="pane" data-pane-src="linkedin" hidden>${linkedinCard()}</div>
        <div class="pane" data-pane-src="sites" hidden>${sitesCard()}</div>
        <div class="pane" data-pane-src="avito" hidden>${avitoCard()}</div>
        <div class="pane" data-pane-src="geekjob" hidden>${geekjobCard()}</div>
        <div class="pane" data-pane-src="getmatch" hidden>${getmatchCard()}</div>
        <div class="pane" data-pane-src="tg" hidden><div class="tgp"><div class="fan"><i class="f1"></i><i class="f2"></i><i class="f3"><b>Senior Python</b><span>280–350 тыс ₽ · удалённо</span></i></div><h3>Вакансии из Telegram</h3><p>4 новых поста под ваш профиль. Влево — пропустить, вправо — сохранить.</p><button type="button" class="btn red" data-act="deck">Смотреть вакансии</button></div></div>
      </div>
      <div class="sw" role="tablist" aria-label="Площадки">${SRC.map(swb).join('')}</div>
    </div>
    <div class="card plan qn" id="qn"><span class="cap">HH.RU · ПОИСКОВЫЕ ЗАПРОСЫ</span>
      <p class="qn-t"><button type="button" class="qn-q" data-act="queries">Поисковые запросы</button> приносят много неподходящих вакансий. Поправьте их, чтобы агент не тратил отклики впустую.</p>
      <p class="qn-d">Фильтры и ИИ отсеяли 456 из 522 вакансий за 7 дней (87%): по резюме они вам не подходят.</p>
      <button type="button" class="btn w" data-act="qn-ok">Хорошо</button></div>
  </div><div class="colB">
    <div class="hnav"><button type="button" class="rb" data-tab="set"><i>${ic('cog', 22)}</i>Настройки</button><button type="button" class="rb" data-tab="stats"><i>${ic('send', 22)}</i>Отклики</button><button type="button" class="rb" data-act="need"><i>${ic('bell', 22)}<b class="rbadge" data-need></b></i>Действия</button><button type="button" class="rb" data-act="forms"><i>${ic('doc', 22)}</i>Анкеты</button></div>
    <div class="card plan"><div class="ph"><span class="cap">СЕГОДНЯ · HH.RU</span><button type="button" class="pill" data-act="archive">${ic('paper', 14)} архив</button></div>
      <div class="hero-row"><b class="hero" id="left">${D.limit}</b><span class="t2 sm">откликов осталось<br>до суточного лимита</span></div>
      <div class="meter" aria-hidden="true"><i id="meter"></i></div>
      <p class="sm t3" id="leftNote">Лимит hh — ${D.limit} откликов в сутки, обнуляется в 00:00 по Москве.</p></div>
    <div class="card plan"><span class="cap">ВОРОНКА HH · 7 ДНЕЙ</span>
      <div class="fun" role="table" aria-label="Воронка вакансий за 7 дней">${D.funnel.map(([l, v], i) => `<div class="fr" role="row" tabindex="0" data-tip="${Math.round(v / max * 100)}% от найденного"><span class="fl" role="cell">${l}</span><span class="ft" role="cell"><i style="--w:${v / max};--d:${i * 90}ms"></i></span><b class="mono" role="cell">${v}</b></div>`).join('')}</div>
      <span class="cap">ЧТО СУЗИЛО ПОИСК</span>
      <div class="chips">${D.narrowed.map(([l, v]) => `<span class="chip static">${l} <b class="mono">−${v}</b></span>`).join('')}</div>
      <button type="button" class="btn w" data-act="skips">Посмотреть отсеянное</button></div>
    <button type="button" class="btn w dashed" data-act="demo">${ic('play', 16)} Сценарии прототипа</button>
  </div></div>`;
  Scene.mount($('#scene'));
  const homeBrand = (sel, key) => {
    const node = $(sel);
    if (node && window.CJBrandIcon && !$('.pane-brand', node)) {
      node.insertAdjacentHTML('afterbegin', `<span class="pane-brand">${CJBrandIcon(key, 19)}</span>`);
    }
  };
  homeBrand('#scene .hud h2', 'hh');
  homeBrand('.habr-card .hb-title h2', 'habr');
  homeBrand('.linkedin-card .li-title h2', 'linkedin');
  homeBrand('.avito-card .av-title h2', 'avito');
  homeBrand('.geekjob-card .gj-title h2', 'geekjob');
  homeBrand('.getmatch-card .gm-title h2', 'getmatch');
  homeBrand('.pane[data-pane-src="tg"] .tgp h3', 'telegram');
  if (typeof initHabrCard === 'function') initHabrCard();
  if (typeof initLinkedInCard === 'function') initLinkedInCard();
  if (typeof initSitesCard === 'function') initSitesCard();
  if (typeof initAvitoCard === 'function') initAvitoCard();
  if (typeof initGeekJobCard === 'function') initGeekJobCard();
  if (typeof initGetMatchCard === 'function') initGetMatchCard();
}
function switchSrc(k) {
  if (k === APP.src) return;
  const order = SRC.map(s => s[0]), dir = order.indexOf(k) > order.indexOf(APP.src) ? 'inR' : 'inL';
  APP.src = k;
  document.documentElement.dataset.src = k; // тема площадки меняется плавно (habr.css)
  $$('.swb').forEach(b => { const on = b.dataset.src === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $$('.pane').forEach(p => { const on = p.dataset.paneSrc === k; p.hidden = !on; if (on) restart(p, dir); });
  if (LOCK[k]) restart($(`.pane[data-pane-src="${k}"] .lk-ic`), 'nudge');
}

/* сцена: счётчики, подписи, поток событий */
let onLiveCount = null; // настоящий режим: карточки «Сегодня»/«Воронка» живут по событиям поиска
function setCount(sent, cut) {
  const s = $('#sent'); if (s.textContent !== String(sent)) { s.textContent = sent; restart(s, 'bump'); }
  const c = $('#cut'); if (c.textContent !== String(cut)) { c.textContent = cut; restart(c.parentElement, 'bump'); }
  $('#left').textContent = Math.max(0, D.limit - sent);
  $('#meter').style.setProperty('--v', Math.min(1, sent / D.limit));
}
let nightT;
function onState(st) {
  const [label, cls, caph] = SLABEL[st];
  const pill = $('#st'); pill.className = 'st ' + cls; $('span', pill).textContent = label;
  const c = $('#caph'); c.textContent = caph; c.hidden = !caph; if (caph) restart(c, 'in');
  clearTimeout(nightT);
  if (st === 'pause') nightT = setTimeout(() => Scene.state === 'pause' && Scene.set('night'), 30000); // долгий простой — ночь
}
function nextEv() { const [t, c, sal, reason, fit] = D.stream[APP.si++ % D.stream.length]; return { t, c, sal, reason, fit }; }
function sceneTap() {
  const st = Scene.state;
  if (st === 'run') Scene.set('pause');
  else if (st === 'limit') { toast('Лимит hh на сегодня исчерпан. Агент продолжит в 00:00'); shake($('#scene')); }
  else if (st === 'wait') openCaptcha();
  else Scene.set('run');
}
function replyArrive() {
  const a = appById(1); a.unread = true;
  if (!a.msgs.some(m => m[1].startsWith('Подскажите'))) a.msgs.push(['emp', 'Подскажите, какие у вас зарплатные ожидания?', 'только что']);
  Scene.envelope(1); updDots(); renderApps();
  toast(`${a.c} ответила на отклик`, () => openApp(1));
}

/* ---------- отклики ---------- */
const FILTERS = [['all', 'Все'], ['inv', 'Собес'], ['msg', 'Пишут'], ['no', 'Отказы']];
const allApps = () => D.apps.concat(APP.extra);
function renderStats() {
  const r = D.resumes[0];
  $('#stats').innerHTML = `<div class="wrap stats">
    <div class="top"><h1>Отклики</h1><span class="tools"><button type="button" class="circ" data-act="whynot" aria-label="Почему не откликнулся">${ic('search', 18)}</button><button type="button" class="pill amber" data-act="skips" aria-label="Отсеянное">${ic('filter', 16)}<span class="mono">456</span></button></span></div>
    <div class="card rcard"><div class="rt">${ic('doc', 16)} ${r.title}</div><div class="kpi"><div><b>${r.sent}</b><span>откликов</span></div><div><b class="red">${r.inv}</b><span>приглашений</span></div><div><b class="green">2,0%</b><span>в приглашение</span></div></div></div>
    <div class="ralign"><button type="button" class="pill" data-act="resumes">${ic('plus', 14, 'red')} Ещё резюме</button></div>
    <div class="two"><button type="button" class="btn red pill" data-act="need">${ic('chat', 18)} Нужно действие <span class="badge" data-need></span></button><button type="button" class="btn pill dim" data-act="forms">${ic('lock', 16)} Анкеты</button></div>
    <div id="afWrap"></div>
    <div class="card list" id="apps"></div>
    <button type="button" class="btn w ghost" id="moreBtn" data-act="more">Загрузить ещё</button>
  </div>`;
  renderApps();
}
function renderApps() {
  if (!$('#apps')) return;
  const list = allApps(), cnt = k => k === 'all' ? list.length : list.filter(a => a.st === k).length;
  const i = FILTERS.findIndex(f => f[0] === APP.filter);
  $('#afWrap').innerHTML = `<div class="seg glass" data-k="filter" data-ui style="--n:4;--i:${i}"><i class="lens"></i>${FILTERS.map(([k, n]) => `<button type="button" data-v="${k}" class="${k === APP.filter ? 'on' : ''}" aria-selected="${k === APP.filter}">${n} <span class="mono">${cnt(k)}</span></button>`).join('')}</div>`;
  renderAppList();
}
function renderAppList() {
  const shown = allApps().filter(a => APP.filter === 'all' || a.st === APP.filter);
  $('#apps').innerHTML = shown.length ? shown.map(appRow).join('') : `<div class="empty">${ic('bag', 28)}<p>Здесь пока пусто</p></div>`;
}
const appRow = (a, i) => `<button type="button" class="ar ${a.unread ? 'new' : ''}" data-act="app" data-id="${a.id}" style="--d:${Math.min(i, 9) * 28}ms"><span class="ai st-${a.st}">${coLogo(a.c, a.domain, 40, a.logo)}</span><span class="grow"><b class="at">${esc(a.t)}</b><span class="am">${esc(a.c)} · ${a.date}${a.tags.map(t => ' · ' + t).join('')}</span></span>${a.sal ? `<span class="money mono">от ${num(a.sal)} ₽</span>` : ''}${a.unread ? '<i class="udot"></i>' : ''}</button>`;
async function loadMore(b) {
  b.innerHTML = spinner(); b.disabled = true;
  await wait(700);
  const base = D.apps.slice(2, 6), date = APP.loads ? '10.12' : '11.12';
  base.forEach((a, k) => APP.extra.push({ ...a, id: 100 + APP.extra.length, date, unread: false, task: null, draft: null, msgs: a.st === 'no' ? a.msgs : [], c: a.c + (k % 2 ? ' Групп' : ' Лаб') }));
  APP.loads++; renderApps();
  b.disabled = false; b.textContent = 'Загрузить ещё';
  if (APP.loads >= 2) b.hidden = true;
}

/* карточка отклика с перепиской */
const bubble = (who, text, time, i = 0) => el(`<div class="bw ${who === 'me' ? 'me' : ''}" style="--d:${i * 90}ms"><div class="b ${who === 'me' ? 'me' : ''}">${esc(text)}</div><div class="b-time">${esc(time)}${who === 'me' ? ` ${ic('check', 12)}` : ''}</div></div>`);
async function openApp(id) {
  const a = appById(id); if (!a) return;
  a.unread = false; updDots(); renderApps();
  const [stl, stc] = STATUS[a.st];
  const s = open(`<div class="sh-head app-h"><span class="ai st-${a.st}">${coLogo(a.c, a.domain, 40, a.logo)}</span><div class="grow"><h3 class="ell">${esc(a.t)}</h3><button type="button" class="lnk sub" data-act="toast" data-msg="Откроется вакансия на hh.ru">${esc(a.c)} ${ic('out', 12)}</button></div><span class="tag ${stc}">${stl}</span><button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div>
    <div class="sh-body chat" id="chat"><div class="c-meta"><span class="pill">${ic('doc', 14)} Python-разработчик</span>${a.sal ? `<span class="pill money mono">от ${num(a.sal)} ₽</span>` : ''}</div>
      <div class="bw me"><button type="button" class="b me letter clamp" data-act="expand" aria-label="Показать письмо целиком">${esc(a.letter)}</button><div class="b-time">${a.date.replace('.12', ' дек')}, 13:29 · сопроводительное <span class="av">CJ</span></div></div>
      <div class="sk" aria-label="Загружаем переписку"><i></i><i class="r"></i><i></i></div></div>
    <form class="sh-foot chatbar" data-form="msg" data-id="${a.id}"><input class="field" name="m" placeholder="Сообщение работодателю" aria-label="Сообщение работодателю" autocomplete="off"><button class="send" aria-label="Отправить">${ic('send', 18)}</button></form>`, { cls: 'tall', label: a.t });
  await wait(650);
  const chat = $('#chat', s); if (!chat) return;
  $('.sk', chat)?.remove();
  (a.msgs || []).forEach((m, i) => chat.append(bubble(m[0], m[1], m[2], i)));
  if (!a.msgs?.length) chat.append(el(`<p class="c-note">Работодатель ещё не ответил. Агент сообщит, когда придёт ответ.</p>`));
  const t = a.task && D.tasks.find(x => x.id === a.task);
  if (t) chat.append(el(`<button type="button" class="btn amber w taskbtn" data-act="task" data-id="${t.id}">${ic(KIND[t.kind][1], 18)} ${esc(t.text)}</button>`));
  if (a.draft && !a.draftDone) chat.append(draftCard(a));
  chat.scrollTo({ top: chat.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' });
}
function draftCard(a) {
  a.dv = a.dv || 0;
  return el(`<div class="draft" id="draft" data-id="${a.id}"><div class="dh"><span class="cap red">${ic('spark', 12)} Ответ агента</span><span class="sm t3">черновик, ещё не отправлен</span></div>
    <p class="dt" id="dtext">${esc(a.draft[a.dv])}</p>
    <div class="vars" id="vars" hidden>${a.draft.map((d, i) => `<button type="button" class="var ${i === a.dv ? 'on' : ''}" data-act="d-pick" data-i="${i}">${esc(d)}</button>`).join('')}</div>
    <div class="da"><button type="button" class="btn red" data-act="d-send">Отправить</button><button type="button" class="btn" data-act="d-redo">${ic('refresh', 16)} Переписать</button><button type="button" class="btn" data-act="d-vars">Варианты ${a.draft.length}</button><button type="button" class="btn ghost" data-act="d-cancel">Отменить</button></div></div>`);
}
async function sendMine(a, text) {
  const chat = $('#chat'); if (!chat) return;
  (a.msgs = a.msgs || []).push(['me', text, 'только что']);
  $('.c-note', chat)?.remove();
  chat.append(bubble('me', text, 'только что'));
  chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
  if (a.st === 'no') return;
  await wait(1200);
  const typing = el(`<div class="bw"><div class="b typing" aria-label="Работодатель печатает"><i></i><i></i><i></i></div></div>`);
  chat.append(typing); chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
  await wait(1400);
  typing.remove();
  const ans = a.st === 'inv' ? 'Отлично, отправил приглашение в календарь. До встречи!' : 'Спасибо, передал команде. Вернусь с ответом.';
  a.msgs.push(['emp', ans, 'только что']);
  chat.append(bubble('emp', ans, 'только что'));
  chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
}

/* нужно действие */
const needNew = () => D.tasks.filter(t => t.isNew).length;
function updDots() {
  const n = needNew();
  $$('[data-need]').forEach(b => { b.textContent = n; b.hidden = !n; });
  const has = n > 0 || allApps().some(a => a.unread);
  $('[data-dot="stats"]')?.classList.toggle('on', has);
  const sub = $('#needSub'); if (sub) sub.innerHTML = needSub();
}
const needSub = () => `<span class="red">${plural(needNew(), 'новая', 'новых', 'новых')}</span> · всего ${D.tasks.length}`;
function openNeed() {
  page('Нужно действие', '<div id="needB"></div>', { sub: `<span id="needSub">${needSub()}</span>`, right: `<button type="button" class="circ" data-act="toast" data-msg="Поиск по задачам появится с API" aria-label="Поиск">${ic('search', 18)}</button>` });
  renderNeed();
}
function renderNeed() {
  const b = $('#needB'); if (!b) return;
  ST.needf = APP.needF;
  b.innerHTML = seg('needf', [['all', `Все <span class="mono">${D.tasks.length}</span>`], ['new', `Новые <span class="mono red">${needNew()}</span>`]], { cls: 'glass', ui: 1 }) + '<div id="needL" style="display:contents"></div>';
  renderNeedList();
}
function renderNeedList() {
  const l = $('#needL'); if (!l) return;
  const list = D.tasks.filter(t => APP.needF === 'all' || t.isNew), days = [...new Set(list.map(t => t.day))];
  l.innerHTML = (list.length ? days.map(d => `<div class="cap gcap">${d.toUpperCase()}</div><div class="card list">${list.filter(t => t.day === d).map(taskRow).join('')}</div>`).join('')
      : `<div class="empty">${ic('check', 30)}<p>Всё сделано. Новые задачи появятся здесь.</p></div>`);
}
const taskRow = (t, i) => { const a = appById(t.app); return `<button type="button" class="nt ${t.isNew ? 'new' : ''}" data-act="task" data-id="${t.id}" style="--d:${i * 40}ms"><span class="nic k-${t.kind}">${ic(KIND[t.kind][1], 18)}</span><span class="grow"><span class="nh"><b>${esc(t.c)}</b><span class="mono t3">${t.time}</span>${t.isNew ? '<i class="udot"></i>' : ''}</span><span class="nx">${esc(t.text)}</span><span class="nk"><b class="k-${t.kind}">${KIND[t.kind][0]}</b> · ${esc(a?.t || '')}</span></span></button>`; };
function openTask(id) {
  const t = D.tasks.find(x => x.id === id); if (!t) return;
  const a = appById(t.app);
  if (t.isNew) { t.isNew = false; updDots(); renderNeed(); }
  const primary = { form: `<button type="button" class="btn red w" data-act="toast" data-msg="Анкета откроется на сайте работодателя">Открыть анкету ${ic('out', 14)}</button>`,
    write: `<button type="button" class="btn tgb w" data-act="toast" data-msg="Откроется Telegram">Написать в Telegram ${ic('out', 14)}</button>`,
    reply: `<button type="button" class="btn red w" data-act="app" data-id="${a.id}">${ic('chat', 16)} Ответить в чате</button>` }[t.kind];
  sheet(`${KIND[t.kind][0]} · ${esc(t.c)}`, `<p class="lead">${esc(t.text)}</p>
    <div class="card pad vac"><span class="cap">ВАКАНСИЯ</span><b>${esc(a.t)}</b><span class="sm t2">${esc(a.c)} · ${a.date}${a.sal ? ` · от ${num(a.sal)} ₽` : ''}</span></div>
    <div class="stack">${primary}${t.kind !== 'reply' ? `<button type="button" class="btn w" data-act="app" data-id="${a.id}">${ic('chat', 16)} Открыть отклик</button>` : ''}<button type="button" class="btn w ghost" data-act="task-done" data-id="${t.id}">${ic('check', 16)} Готово, убрать из списка</button></div>`,
  { sub: `${t.day}, ${t.time}` });
}
async function taskDone(id) {
  close();
  const row = $(`.nt[data-id="${id}"]`);
  if (row) { row.classList.add('done'); await wait(380); }
  D.tasks = D.tasks.filter(t => t.id !== id);
  updDots(); renderNeed(); toast('Готово — задача убрана');
}

/* отсеянное, «почему не откликнулся», резюме, запросы */
function openSkips() { sheet('Отсеяно', '<div id="skB"></div>', { sub: 'что и почему агент пропустил' }); renderSkips(); }
function renderSkips() {
  const b = $('#skB'); if (!b) return;
  ST.skper = APP.skPer;
  b.innerHTML = seg('skper', [['day', '24 часа'], ['week', 'Неделя']], { cls: 'glass', ui: 1 }) + '<div id="skL" style="display:contents"></div>';
  renderSkipList();
}
function renderSkipList() {
  const l = $('#skL'); if (!l) return;
  const k = D.skips[APP.skPer], cut = k.ai + k.rules, groups = D.skips.groups.filter(g => APP.skPer === 'week' || g.day);
  l.innerHTML = `<div class="card pad sksum in"><div class="hero-row"><b class="hero">${cut}</b><span class="t2 sm">отсеяно из ${k.found}<br>найденных вакансий</span></div>
    <div class="split" role="img" aria-label="ИИ-фильтр ${k.ai}, правила ${k.rules}"><i class="s-ai" style="flex:${k.ai}"></i><i class="s-ru" style="flex:${k.rules}"></i></div>
    <div class="legend"><span><i class="s-ai"></i>ИИ-фильтр <b class="mono">${k.ai}</b></span><span><i class="s-ru"></i>Правила <b class="mono">${k.rules}</b></span></div></div>` +
    groups.map((g, gi) => `<div class="card skg" style="--d:${gi * 50}ms"><div class="skh"><b class="grow">${g.why}</b><span class="tag ${g.src === 'ai' ? 'r' : ''}">${g.src === 'ai' ? 'ИИ' : 'правило'}</span><span class="mono t2">${g.items.length}</span></div>${g.items.map(([t, c, fit]) => `<div class="ski"><span class="t">${t}<small>${c}</small></span>${fit != null ? fitBadge({ fit }) : ''}<button type="button" class="pill sm" data-act="skip-undo">Это ошибка</button></div>`).join('')}</div>`).join('') +
    `<button type="button" class="btn w ghost" data-act="toast" data-msg="Остальное подгрузим из API">Показать ещё</button>`;
}
function openWhy() {
  sheet('Почему не откликнулся?', `<p class="t2">Вставьте ссылку на вакансию с hh.ru — покажем, что с ней сделал агент.</p>
    <form class="inl" data-form="why"><input class="field" name="u" placeholder="hh.ru/vacancy/12345678" autocomplete="off" autofocus aria-label="Ссылка на вакансию"><button class="btn red">Проверить</button></form>
    <div class="chips ex"><span class="sm t3">Примеры:</span>${['hh.ru/vacancy/101', 'hh.ru/vacancy/202', 'hh.ru/vacancy/303'].map(u => `<button type="button" class="chip" data-act="why-ex" data-u="${u}">${u.split('/').pop()}</button>`).join('')}</div><div id="whyR"></div>`);
}
async function whyCheck(u) {
  const r = $('#whyR'); if (!r) return;
  if (!/\d/.test(u)) { shake($('[name=u]')); return; }
  r.innerHTML = `<div class="card pad">${spinner('Ищем вакансию в истории агента…')}</div>`;
  await wait(900);
  const v = Number(u.replace(/\D/g, '').slice(-1)) % 3;
  r.innerHTML = [
    `<div class="card pad res ok"><div class="rh">${ic('check', 18)} Отклик отправлен</div><p>14 декабря в 13:29, с письмом под вакансию. Senior Python-разработчик · Тестовая Лаборатория.</p><button type="button" class="btn w" data-act="app" data-id="1">Открыть отклик</button></div>`,
    `<div class="card pad res no"><div class="rh">${ic('x', 18)} Отсеял ИИ-фильтр</div><p>Причина: «Основной язык не Python». Java-разработчик · Демо Банк.</p><div class="two"><button type="button" class="btn red" data-act="toast" data-msg="Откликнемся в следующем круге">Всё равно откликнуться</button><button type="button" class="btn" data-act="filter">Поправить фильтр</button></div></div>`,
    `<div class="card pad res wait"><div class="rh">${ic('search', 18)} Не попала в поиск</div><p>Ваши запросы её не находят. Добавьте запрос с её названием: «Инженер платформы данных».</p><button type="button" class="btn w" data-act="queries">Добавить запрос</button></div>`][v];
}
function openResumes() {
  sheet('Настройка резюме', `<div class="card">${D.resumes.map(r => `<div class="row"><span class="ric">${ic('doc', 18)}</span><span class="t">${r.title}<small>${r.updated} · заполнено на ${r.pct}%</small></span>${tg('res_' + r.id, r.title)}</div>`).join('')}</div>
    ${cap('КАКИМ РЕЗЮМЕ ОТКЛИКАТЬСЯ')}${seg('resume_mode', [['match', 'Подходящим'], ['turn', 'По очереди']])}<p class="hint" id="rmh">${RMH[ST.resume_mode]}</p>
    ${cap('КОНТАКТЫ В ПИСЬМЕ')}${seg('contacts_src', [['resume', 'Из резюме'], ['own', 'Свои']])}
    <button type="button" class="btn w ghost" data-act="toast" data-msg="Новое резюме подтянем из hh, когда подключим API">${ic('plus', 16)} Добавить резюме</button>`);
}
function openQueries() {
  sheet('Поисковые запросы', `<form class="inl query-form" data-form="qadd"><input class="field" name="q" placeholder="Например, Python-разработчик" autocomplete="off" aria-label="Новый запрос"><button class="btn red">${ic('plus', 16)} Добавить запрос</button></form>
    ${hint('Каждый запрос — отдельный поиск на hh. Справа — сколько вакансий он находит сейчас.')}<div class="card" id="ql"></div>${cap('ПОДСКАЗКИ ИИ ПО РЕЗЮМЕ')}<div class="chips" id="qs"></div>`, { sub: 'фильтр отсеивает 87% — запросы слишком общие' });
  renderQ();
}
const qClass = n => n == null ? ' counting' : n < 100 ? ' low' : '';
function renderQ() {
  const l = $('#ql'); if (l) l.innerHTML = D.queries.map((q, i) => `<div class="row qrow"><span class="t">${esc(q.q)}${q.n > 2000 ? '<small class="a">слишком общий — много лишнего</small>' : q.n != null && q.n < 100 ? '<small>мало вакансий</small>' : ''}</span><span class="qnum mono${qClass(q.n)}">${q.n == null ? '…' : num(q.n)}</span><button type="button" class="sq sm" data-act="q-del" data-i="${i}" aria-label="Удалить запрос ${esc(q.q)}">${ic('x', 14)}</button></div>`).join('');
  const s = $('#qs'); if (s) s.innerHTML = D.suggest.map((x, i) => `<button type="button" class="chip" data-act="q-sug" data-i="${i}">${ic('plus', 12)} ${x[0]} <span class="mono t3">${x[1]}</span></button>`).join('');
  renderQChips();
}
async function addQuery(q) {
  q = q.trim(); if (!q) return;
  const item = { q, n: null }; D.queries.push(item); renderQ();
  await wait(800); item.n = 40 + (q.length * 97) % 900; renderQ();
}

/* капча: вводит человек, агент её не обходит */
const CAPL = 'абвгдежзклмнпрстуфхцч';
function captchaSvg() {
  const code = Array.from({ length: 5 }, () => CAPL[Math.floor(Math.random() * CAPL.length)]).join('');
  const r = (a, b) => a + Math.random() * (b - a);
  let s = `<svg viewBox="0 0 200 64" class="cap-img" role="img" aria-label="Картинка с символами"><rect width="200" height="64" rx="10" fill="#eef0f4"/>`;
  for (let i = 0; i < 6; i++) s += `<path d="M${r(0, 40)} ${r(8, 56)}Q${r(60, 140)} ${r(0, 64)} ${r(160, 200)} ${r(8, 56)}" stroke="#8a90a6" stroke-width="${r(.6, 1.6)}" fill="none" opacity=".7"/>`;
  [...code].forEach((ch, i) => { s += `<text x="${24 + i * 34}" y="${r(40, 48)}" transform="rotate(${r(-22, 22)} ${30 + i * 34} 38)" font-family="Georgia,serif" font-size="${r(28, 36)}" font-weight="700" fill="hsl(${r(210, 260)} 30% ${r(18, 32)}%)">${ch}</text>`; });
  return s + '</svg>';
}
function openCaptcha() {
  if (LIVE) return sheet('Нужна капча', `<p class="t2">Введите символы с картинки hh — поиск сразу продолжится.</p><div class="capbox"><span><img class="cap-img" src="data:image/png;base64,${esc(AG.image)}" alt="Картинка с символами от hh"></span></div><form data-form="captcha" class="stack"><input class="field mono" name="c" placeholder="Символы с картинки" autocomplete="off" autofocus aria-label="Символы с картинки"><button class="btn red w">Отправить</button></form>`);
  sheet('Нужна капча', `<p class="t2">hh попросил подтвердить, что вы человек. Введите символы с картинки — агент сразу продолжит.</p>
    <div class="capbox"><span id="capimg">${captchaSvg()}</span><button type="button" class="sq" data-act="cap-new" aria-label="Другая картинка">${ic('refresh', 18)}</button></div>
    <form data-form="captcha" class="stack"><input class="field mono" name="c" placeholder="Символы с картинки" autocomplete="off" autofocus maxlength="8" aria-label="Символы с картинки"><button class="btn red w">Отправить</button></form>
    ${hint('Капчу всегда вводите вы: обходить её автоматически мы не будем, иначе рискует ваш аккаунт.')}`);
}

/* ---------- настройки ---------- */
function renderCity() {
  const box = $('[data-tags="city"]'); if (box) box.innerHTML = tagChips('city');
  const any = $('#cityAny'); if (any) any.hidden = !ST.city.length;
}
const renderQChips = () => { const b = $('#qchips'); if (b) b.innerHTML = qChips(); };
const qChips = () => D.queries.map(q => `<span class="qc"><span class="qct">${esc(q.q)}</span><b class="qcn mono${qClass(q.n)}" title="Вакансий на hh сейчас">${q.n == null ? '…' : num(q.n)}</b></span>`).join('')
  || '<p class="query-empty">Запросов пока нет</p>';
const filesHtml = () => ST.files.map((f, i) => `<div class="frow"><span class="ric">${ic(f.kind === 'file' ? 'file' : 'link', 18)}</span><span class="t">${esc(f.name)}<small>когда: ${esc(f.when)}</small></span><button type="button" class="pill sm" data-act="file-when" data-i="${i}">условие</button><button type="button" class="sq sm" data-act="file-del" data-i="${i}" aria-label="Удалить ${esc(f.name)}">${ic('trash', 14)}</button></div>`).join('') || '<p class="hint">Файлов пока нет.</p>';
const profileBody = () => hint('Ответы уходят ИИ, когда работодатель задаёт вопросы в тесте или в чате.') + `<div class="meter"><i id="pmeter" style="--v:${ST.profile.filter(v => String(v).trim()).length / 12}"></i></div>` +
  D.profile.map(([l, fromRes, , ph, ta], i) => `<label class="pf"><span>${l}${fromRes ? '<em>из резюме</em>' : ''}</span>${ta ? `<textarea class="field" rows="2" data-k="profile.${i}" placeholder="${ph}">${esc(ST.profile[i])}</textarea>` : `<input class="field" data-k="profile.${i}" placeholder="${ph}" value="${esc(ST.profile[i])}">`}</label>`).join('');
const sec = (title, body, options = {}) => `<section class="sec${options.queries ? ' settings-queries' : ''}"><div class="sech"><h2 class="cap">${title}</h2>${options.ai ? '<span class="ai-b">AI</span>' : ''}${options.action || ''}</div><div class="card">${body}</div></section>`;

function renderSet() {
  const acct = `<div class="pad12">${seg('acct', [['hh', 'hh.ru'], ['habr', 'Хабр']], { ui: 1 })}</div>
    <div data-pane="acct:hh" ${ST.acct !== 'hh' ? 'hidden' : ''}>
      <div class="row"><span class="dot on"></span><span class="t">hh.ru подключён<small>${D.phone} · проверено сегодня в 09:12</small></span><button type="button" class="pill danger" data-act="logout">Выйти</button></div>
      ${navRow('resumes', 'Настройка резюме', `${D.resumes.filter(r => r.on).length} из ${D.resumes.length}`)}
      ${navRow('coach', 'Улучшить резюме с ИИ', '', 'разбор, вопросы, новая версия')}
      ${navRow('resedit', 'Редактор резюме', '', 'было → стало')}
      ${navRow('wizard', 'Мастер настройки', '5 шагов')}</div>
    <div data-pane="acct:habr" ${ST.acct !== 'habr' ? 'hidden' : ''}><button type="button" class="row tap" data-act="toast" data-msg="Хабр подключим после hh"><span class="dot"></span><span class="t">Хабр Карьера<small>Только вакансии в IT · подключим после hh</small></span>${ic('right', 16, 't3')}</button></div>`;
  const city = hint('Пусто — откликаемся во всех городах. Можно выбрать несколько.') + `<div class="tagbox"><div class="chips" data-tags="city">${tagChips('city')}</div><div class="sugwrap"><input class="field" id="cityIn" placeholder="Добавить город" autocomplete="off" aria-label="Добавить город"><div class="sug" id="citySug" role="listbox"></div></div></div>` +
    `<div id="cityAny" ${ST.city.length ? '' : 'hidden'}>${tgRow('city_any', '+ удалёнка из любых городов', 'вакансии без привязки к городу')}</div>`;
  const filters = `<div class="pad12">${seg('fpane', [['vac', 'Вакансия'], ['comp', 'Компания']], { ui: 1 })}</div>
    <div data-pane="fpane:vac" ${ST.fpane !== 'vac' ? 'hidden' : ''}>
      <label class="row"><span class="t">Минимальная зарплата</span><span class="sal"><input data-k="min_salary" inputmode="numeric" placeholder="любая" aria-label="Минимальная зарплата, ₽" value="${ST.min_salary ? num(ST.min_salary) : ''}"><i>₽</i></span></label>
      ${tgRow('show_no_salary', 'Зарплата не указана', 'откликаться на такие вакансии')}
      ${fold('city', 'Город', SUM.city(), city)}
      ${fold('reloc', 'Переезд', SUM.reloc(), chips('reloc', D.reloc.map(c => [c, c]), true) + hint('Откликаемся на вакансии с переездом в отмеченные страны.'))}
      ${fold('fmt', 'Формат работы', SUM.fmt(), chips('fmt', Object.entries(FMT), true) + hint('Можно выбрать несколько.'))}
      ${fold('emp', 'Занятость', SUM.emp(), chips('emp', Object.entries(EMP)))}
      ${fold('stop', 'Стоп-слова', SUM.stop(), hint('Не откликаться, если вакансия про эту технологию. Enter или запятая — добавить.') + tagInput('stop', 'Например, 1С'))}
      ${tgRow('smart', 'Умный отклик', 'ровный темп круглые сутки, без пачек')}</div>
    <div data-pane="fpane:comp" ${ST.fpane !== 'comp' ? 'hidden' : ''}>
      ${fold('rating', 'Рейтинг работодателя', SUM.rating(), chips('rating', [['0', 'Любой'], ['3', 'от 3,0'], ['3.5', 'от 3,5'], ['4', 'от 4,0'], ['4.5', 'от 4,5']]) + hint('Оценки сотрудников на hh.'))}
      ${tgRow('unrated', 'Компании без рейтинга', 'откликаться, если оценок ещё нет')}
      ${tgRow('accr', 'Только аккредитованные IT', 'по реестру Минцифры')}
      ${fold('excl', 'Компании-исключения', SUM.excl(), hint('Не откликаться в эти компании. Часть названия закроет все похожие.') + tagInput('excl', 'Введите компанию и нажмите Enter'))}</div>`;
  const filt = hint('Готовые правила — включите нужные.') + chips('rules', D.rules.map(r => [r, r]), true) +
    cap('ПОРОГ СОВПАДЕНИЯ') +
    chips('min_fit', [['0', 'Не режет'], ['50', 'от 50%'], ['60', 'от 60%'], ['70', 'от 70%'], ['80', 'от 80%'], ['90', 'от 90%']]) +
    hint('ИИ оценивает каждую вакансию в процентах — насколько она подходит резюме. Ниже порога бот не откликается, даже если ИИ ответил «да».') +
    cap('СВОИМИ СЛОВАМИ') +
    `<textarea class="field" rows="3" data-k="rule_text" placeholder="Например: не откликаться, если нужен переезд в другой город">${esc(ST.rule_text)}</textarea><button type="button" class="btn w" data-act="filter-test">${ic('spark', 16)} Проверить на трёх вакансиях</button><div id="ftest"></div>`;
  const letter = seg('letter_mode', [['ai', 'ИИ под вакансию'], ['own', 'Свой текст']]) +
    `<div data-pane="letter_mode:ai" ${ST.letter_mode !== 'ai' ? 'hidden' : ''} class="stack">${cap('СТИЛЬ ПИСЬМА')}${chips('letter_style', Object.entries(LSTYLE))}${cap('ТОН')}${chips('letter_tone', Object.entries(TONE))}${cap('КОНТАКТЫ')}
      <textarea class="field" rows="2" data-k="letter_contacts" placeholder="Например: Телеграм @nickname">${esc(ST.letter_contacts)}</textarea>${hint('Допишутся к каждому письму дословно, нейросеть их не переписывает.')}
      <div class="inset">${fold('instr', 'Инструкции для ИИ', ST.letter_notes ? 'заданы' : 'не заданы', `<textarea class="field" rows="3" data-k="letter_notes" placeholder="Например: упоминай опыт с платежами, если вакансия про финтех">${esc(ST.letter_notes)}</textarea>`, { sub: 'что важно сказать' })}
      ${fold('style', 'Ваш стиль', ST.letter_prompt ? 'задан' : 'заводской', `<textarea class="field" rows="3" data-k="letter_prompt" maxlength="4000" placeholder="Например: пиши сдержанно, без восклицаний, с лёгкой иронией">${esc(ST.letter_prompt)}</textarea><button type="button" class="btn ghost" data-act="style-reset">Очистить стиль</button>`, { sub: 'манера поверх заводских правил' })}</div></div>
    <div data-pane="letter_mode:own" ${ST.letter_mode !== 'own' ? 'hidden' : ''} class="stack"><textarea class="field" rows="5" data-k="letter_own" placeholder="Здравствуйте! Заинтересовала ваша вакансия…">${esc(ST.letter_own)}</textarea>${hint('Уйдёт во все отклики без изменений — ИИ его не трогает.')}</div>`;
  const files = `<div class="files" id="files">${filesHtml()}</div><div class="two"><button type="button" class="btn" data-act="file-add">${ic('clip', 16)} Добавить файл</button><button type="button" class="btn" data-act="link-add">${ic('link', 16)} Ссылка</button></div><div id="linkRow"></div>${hint('До 10 файлов или ссылок. ИИ прикладывает их, когда вакансия подходит под условие.')}`;

  $('#set').innerHTML = `<div class="wrap set"><h1 class="settings-title">Настройки</h1>
    ${sec('Аккаунт', acct)}
    ${sec('Ключевые слова', `<div class="qchips" id="qchips">${qChips()}</div>`, {
      queries: true,
      action: `<button type="button" class="query-add" data-act="queries">${ic('plus', 15)} Добавить запрос</button>`,
    })}
    ${sec('Фильтры', filters)}
    ${sec('Отбор вакансий', fold('mode', 'Режим отбора', SUM.mode(), radio('mode', MODES)) + fold('filter', 'ИИ-фильтр', SUM.filter(), filt), { ai: 1 })}
    ${sec('Общение с работодателем', navRow('calib', 'Калибровка писем', '', 'научим агента писать вашим стилем', '<span class="tag r">НОВОЕ</span>') +
      fold('model', 'Нейросеть писем', SUM.model(), radio('model', D.models)) +
      fold('letter', 'Сопроводительные письма', SUM.letter(), letter) +
      fold('files', 'Файлы к отклику', SUM.files(), files, { sub: 'резюме PDF, портфолио, ссылки' }) +
      fold('reply', 'Переписка', SUM.reply(), radio('reply', REPLY)), { ai: 1 })}
    ${sec('Профиль для ИИ', fold('profile', 'Анкета о себе', SUM.profile(), profileBody()), { ai: 1 })}
    ${sec('Оформление', `<div class="row"><span class="t">Тема</span></div><div class="pad12 pt0">${seg('theme', [['sys', 'Системная'], ['dark', 'Тёмная'], ['light', 'Светлая']])}</div>${navRow('tour', 'Обучение', '', 'покажем заново, где что в приложении')}${navRow('stories', 'Как это работает')}`)}
    <div class="card pad help"><b>Нужна помощь?</b><p class="t2 sm">Что-то не настраивается или агент ведёт себя странно — напишите, разберёмся.</p><button type="button" class="btn w" data-act="toast" data-msg="Откроется чат поддержки">Написать в поддержку</button></div>
    <button type="button" class="lnk danger c" data-act="delete">Удалить аккаунт и все данные</button>
  </div>`;
}

/* ---------- страницы «позже»: анкеты, ИИ-интервью, калибровка, редактор, архив, дайджест ---------- */
function openForms() {
  const w = D.forms.wait, s = D.forms.sent;
  page('Анкеты', `<div class="soon">${ic('lock', 14)} Раздел в разработке — так он будет выглядеть</div>
    ${seg('fseg', [['wait', `Ждут вас <span class="mono">${w.length}</span>`], ['sent', `Отправлено <span class="mono">${s.length}</span>`]], { cls: 'glass', ui: 1 })}
    <div data-pane="fseg:wait" class="stack" ${ST.fseg === 'sent' ? 'hidden' : ''}>${w.map(([c, t, all, done]) => `<div class="card pad fcard"><div class="nh"><b>${c}</b><span class="tag ${done === all ? 'g' : ''}">${done}/${all}</span></div><span class="t2 sm">${t}</span><div class="meter"><i style="--v:${done / all}"></i></div><button type="button" class="btn w" data-act="toast" data-msg="Анкета откроется на сайте работодателя">${done === all ? 'Проверить и отправить' : 'Дозаполнить'} ${ic('out', 14)}</button></div>`).join('')}</div>
    <div data-pane="fseg:sent" ${ST.fseg === 'sent' ? '' : 'hidden'} class="card list">${s.map(([c, t, d]) => `<div class="row"><span class="ric">${ic('check', 18)}</span><span class="t">${c}<small>${t}</small></span><span class="v mono">${d}</span></div>`).join('')}</div>
    ${cap('КОГДА ЖАТЬ «ОТПРАВИТЬ»')}${radio('form_send', [['me', 'Сам', 'агент заполняет, вы проверяете и отправляете'], ['agent', 'Агент, после проверки', 'отправит сам, если все поля заполнены']])}`);
}
async function coachRun(btn) {
  btn.hidden = true;
  const li = i => $(`#csteps li[data-i="${i}"]`), body = $('#cbody');
  const step = async (i, ms) => { li(i).className = 'run'; await wait(ms); li(i).className = 'done'; };
  await step(0, 900);
  li(1).className = 'run';
  body.innerHTML = `<div class="card pad in"><span class="cap red">ВОПРОС 1 ИЗ 3</span><p>Какой результат в последнем проекте вы считаете главным? Цифры приветствуются.</p><form data-form="coach-a" class="stack"><textarea class="field" name="a" rows="3" placeholder="Ответьте своими словами" aria-label="Ваш ответ"></textarea><button class="btn red w">Ответить</button></form></div>`;
  $('textarea', body).focus();
  await new Promise(r => { APP.coachAnswer = r; });
  body.innerHTML = ''; li(1).className = 'done';
  await step(2, 1000); await step(3, 1000);
  li(4).className = 'run';
  const facts = ['4 года коммерческой разработки на Python', 'Ускорил API с 800 до 120 мс', 'Вёл двух младших разработчиков'];
  facts.forEach((f, i) => { ST['fact' + i] = true; });
  body.innerHTML = `<div class="card pad in"><span class="cap">ПОДТВЕРДИТЕ ФАКТЫ</span>${facts.map((f, i) => `<div class="row"><span class="t">${f}</span>${tg('fact' + i, f)}</div>`).join('')}<button type="button" class="btn red w" data-act="coach-facts">Всё верно</button></div>`;
  await new Promise(r => { APP.coachFacts = r; });
  body.innerHTML = ''; li(4).className = 'done';
  await step(5, 900);
  body.innerHTML = `<div class="card pad res ok in"><div class="rh">${ic('check', 18)} Новая версия готова</div><p>Копия резюме создана на hh, исходное не тронуто. Можно сравнить «было → стало».</p><button type="button" class="btn w" data-act="resedit">Открыть редактор</button></div>`;
}
function openCoach() {
  page('Улучшить резюме с ИИ', `<p class="t2">ИИ разберёт резюме, задаст вопросы о вашем опыте и соберёт новую версию. Факты подтверждаете вы — выдуманного в резюме не будет.</p>
    <ol class="steps" id="csteps">${D.coach.map((s, i) => `<li data-i="${i}"><i class="sd"></i><span>${s}</span></li>`).join('')}</ol><div id="cbody"></div>
    <button type="button" class="btn red w" data-act="coach-go">Начать разбор</button>`);
}
function openCalib() {
  APP.calRound = 1;
  page('Калибровка писем', `<p class="t2">Покажите 2–3 своих письма — агент разберёт стиль и предложит варианты. Оцените их, до 5 кругов.</p><div id="calB" class="stack">
    <textarea class="field" rows="6" id="calIn" placeholder="Вставьте свои сопроводительные письма, каждое с новой строки" aria-label="Ваши письма"></textarea><button type="button" class="btn red w" data-act="cal-go">${ic('spark', 16)} Разобрать стиль</button></div>`);
}
async function calibGo() {
  const t = $('#calIn'); if (t && t.value.trim().length < 40) { shake(t); toast('Нужно хотя бы одно письмо целиком'); return; }
  const b = $('#calB'); b.innerHTML = `<div class="card pad">${spinner('Разбираем стиль…')}</div>`; await wait(1100);
  b.innerHTML = `${cap('ВАШ СТИЛЬ')}<div class="chips">${D.calib.traits.map((x, i) => `<span class="chip on static pop" style="--d:${i * 80}ms">${x}</span>`).join('')}</div>
    ${cap(`ВАРИАНТЫ · КРУГ ${APP.calRound} ИЗ 5`)}${D.calib.vars.map((v, i) => `<div class="card pad cvar in" style="--d:${i * 90}ms"><p>${v}</p><div class="rate"><button type="button" class="sq" data-act="cal-rate" aria-label="Нравится">${ic('up', 18)}</button><button type="button" class="sq down" data-act="cal-rate" aria-label="Не нравится">${ic('up', 18)}</button></div></div>`).join('')}
    <div class="two"><button type="button" class="btn" data-act="cal-next">Ещё круг</button><button type="button" class="btn red" data-act="cal-done">Готово</button></div>`;
}
function openResedit() {
  page('Редактор резюме', D.resedit.map((s, i) => `<div class="card pad rs" data-i="${i}"><b>${s.h}</b><p class="rs-t">${s.was}</p><div class="rs-diff"></div><div class="two rs-b"><button type="button" class="btn" data-act="rs" data-m="better" data-i="${i}">${ic('spark', 16)} Улучшить</button><button type="button" class="btn" data-act="rs" data-m="short" data-i="${i}">Сократить</button></div></div>`).join('') +
    hint('Цифры в примерах выдуманы. В рабочей версии ИИ спросит настоящие и не добавит того, чего вы не делали.'));
}
async function resEdit(b) {
  const i = +b.dataset.i, s = D.resedit[i], card = b.closest('.rs'), d = $('.rs-diff', card);
  $('.rs-b', card).hidden = true; d.innerHTML = spinner('Переписываем…'); await wait(800);
  d.innerHTML = `<div class="was">${s.was}</div><div class="now">${s[b.dataset.m]}</div><div class="two"><button type="button" class="btn red" data-act="rs-ok" data-i="${i}" data-m="${b.dataset.m}">Принять</button><button type="button" class="btn ghost" data-act="rs-no">Отменить</button></div>`;
  $('.rs-t', card).hidden = true;
}
function openArchive() {
  if (window.CJAppsHub && typeof window.CJAppsHub.openArchive === 'function') {
    window.CJAppsHub.openArchive();
  } else if (typeof window.show === 'function') {
    window.show('stats');
  }
}
function openDigest() {
  const max = Math.max(...D.week.map(w => w[1]));
  sheet('Дайджест недели', `<div class="tiles"><div class="tile"><b>58</b><span>откликов</span></div><div class="tile"><b class="red">2</b><span>приглашения</span></div><div class="tile"><b class="green">5</b><span>ответов</span></div></div>
    <div class="card pad"><span class="cap">ОТКЛИКИ ПО ДНЯМ</span><div class="bars" role="table" aria-label="Отклики по дням недели">${D.week.map(([d, v], i) => `<div class="bc" role="row" tabindex="0" data-tip="${d}: ${plural(v, 'отклик', 'отклика', 'откликов')}"><span class="bt"><i style="--h:${v / max};--d:${i * 50}ms" role="cell" aria-label="${v}">${v === max ? `<b class="mono">${v}</b>` : ''}</i></span><span class="bl" role="cell">${d}</span></div>`).join('')}</div></div>
    ${cap('ГЛАВНОЕ ЗА НЕДЕЛЮ')}<ul class="dl"><li>Тестовая Лаборатория позвала на созвон — ответ уже в черновике.</li><li>ИИ-фильтр отсеял 380 вакансий, чаще всего за «другую профессию».</li><li>Запрос «Backend разработчик» приносит больше всего лишнего.</li></ul>
    <button type="button" class="btn red w" data-act="queries">Поправить запросы</button>`, { sub: '8–14 декабря' });
}

/* ---------- Telegram: колода со свайпом ---------- */
function openDeck() {
  open(`<div class="pg-head"><button type="button" class="sq" data-close aria-label="Назад">${ic('back', 20)}</button><div class="grow"><h2>Telegram</h2><div class="sub">вакансии из каналов</div></div><span class="pill">${ic('star', 14)} <span id="savedN">${APP.saved}</span></span></div>
    <div id="deck" tabindex="0" aria-label="Стрелка влево — пропустить, вправо — сохранить"></div>
    <div class="two deckb"><button type="button" class="btn" data-act="swipe" data-d="-1">${ic('x', 16)} Пропустить</button><button type="button" class="btn" data-act="swipe" data-d="1">${ic('star', 16)} Сохранить</button></div>`, { kind: 'page', label: 'Telegram' });
  renderDeck(true);
}
function renderDeck(first) {
  const d = $('#deck'); if (!d) return;
  const rest = D.posts.slice(APP.deckAt, APP.deckAt + 2).reverse();
  if (!rest.length) { d.innerHTML = `<div class="post endp in">${ic('check', 30)}<b>На сегодня всё</b><p class="t2">Новые посты появятся, когда каналы опубликуют вакансии.</p></div>`; return; }
  d.innerHTML = '';
  for (const [ch, when, text, who] of rest) {
    const c = el(`<article class="post"><span class="stamp l">ПРОПУСК</span><span class="stamp r">СОХРАНИТЬ</span><div><b>${ch}</b><div class="sm t2">${when}</div></div><div class="text"></div><button type="button" class="btn red w" data-act="toast" data-msg="Откроется Telegram">Написать ${who}</button></article>`);
    $('.text', c).textContent = text; d.append(c);
  }
  const top = d.lastElementChild; drag(top);
  if (first && !REDUCE) restart(top, 'hintswipe');
  d.onkeydown = e => { if (e.key === 'ArrowLeft') swipe(-1); if (e.key === 'ArrowRight') swipe(1); };
  d.focus({ preventScroll: true });
}
function swipe(dir) {
  const c = $('#deck')?.lastElementChild; if (!c || c.dataset.gone || c.classList.contains('endp')) return;
  c.dataset.gone = 1; c.style.transform = `translateX(${dir * 130}%) rotate(${dir * 14}deg)`; c.style.opacity = 0;
  if (dir > 0) { APP.saved++; const n = $('#savedN'); n.textContent = APP.saved; restart(n.parentElement, 'bump'); }
  setTimeout(() => { APP.deckAt++; renderDeck(); }, 260);
}
function drag(c) {
  let x0 = null, y0, dx = 0;
  c.onpointerdown = e => { if (e.target.closest('button')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; };
  c.onpointermove = e => {
    if (x0 === null) return; dx = e.clientX - x0;
    if (!c.classList.contains('drag')) { if (Math.abs(dx) < 10 || Math.abs(e.clientY - y0) > Math.abs(dx)) return; c.classList.add('drag'); c.setPointerCapture(e.pointerId); }
    c.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
    c.style.setProperty('--l', Math.max(0, -dx / 120)); c.style.setProperty('--r', Math.max(0, dx / 120));
  };
  c.onpointerup = c.onpointercancel = e => { x0 = null; const was = c.classList.contains('drag'); c.classList.remove('drag'); c.style.setProperty('--l', 0); c.style.setProperty('--r', 0); if (was && e.type === 'pointerup' && Math.abs(dx) > 90) swipe(Math.sign(dx)); else c.style.transform = ''; };
}

/* ---------- истории «Как это работает» ---------- */
const STO = { i: 0, t: null };
function openStories() {
  open(`<div class="stories"><div class="sbars">${D.stories.map(() => '<i><b></b></i>').join('')}</div><button type="button" class="sq sclose" data-close aria-label="Закрыть">${ic('x', 18)}</button><div class="sstage" id="sst"></div><button type="button" class="snav l" data-act="st-go" data-d="-1" aria-label="Назад"></button><button type="button" class="snav r" data-act="st-go" data-d="1" aria-label="Дальше"></button></div>`, { kind: 'full', label: 'Как это работает', onClose: () => clearTimeout(STO.t) });
  STO.i = 0; storyGo();
}
function storyGo() {
  clearTimeout(STO.t);
  const [t, d, c] = D.stories[STO.i], arts = ['news', 'funnel', 'news', 'q'];
  $$('.sbars i').forEach((b, k) => { b.className = k < STO.i ? 'done' : k === STO.i ? 'run' : ''; });
  $('#sst').innerHTML = `<div class="slide" style="--c:${c}"><svg class="sart" viewBox="0 0 80 80" aria-hidden="true">${ART[arts[STO.i]]}</svg><span class="cap">${STO.i + 1} ИЗ ${D.stories.length}</span><h2>${t}</h2><p>${d}</p></div>`;
  STO.t = setTimeout(() => storyStep(1), 5000);
}
function storyStep(d) { const n = STO.i + d; if (n < 0) return; if (n >= D.stories.length) { close(); return; } STO.i = n; storyGo(); }

/* ---------- онбординг: телефон → капча → код → резюме → мастер из 5 шагов ---------- */
const OB = { i: 0, start: 0, phone: '', run: 0, image: '', resumes: [] };

/* Вход в hh настоящий, когда страницу отдаёт наш сервер (/next); иначе заглушки. */
let LIVE = false;
const liveReady = fetch('/api/hh/status').then(r => { LIVE = r.ok; }).catch(() => {});
async function hhApi(path, body) {
  const r = await fetch('/api/hh/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
  return j;
}
// отправить и ждать, пока воркер спросит следующее или закончит
async function hhSend(path, body) {
  const run = ++OB.run;
  $$('#obs input, #obs button.btn').forEach(e => { e.disabled = true; });
  const note = $('#obs button.btn') || $('#resend'); if (note) note.textContent = 'Связываемся с hh…';
  try {
    let st = await hhApi(path, body);
    while (st.stage === 'wait' && run === OB.run) { await wait(1000); st = await hhApi('status'); }
    if (run !== OB.run) return;
    if (st.stage === 'code') obShow('code');
    else if (st.stage === 'captcha') { OB.image = st.image; obShow('captcha'); }
    else if (st.stage === 'done') { OB.resumes = st.resumes; obShow('resume'); }
    else throw new Error(st.error || 'Вход прерван');
  } catch (e) { if (run === OB.run) { obShow('phone'); toast(e.message); } }
}
function obShow(k) { OB.i = OBS.indexOf(k); obRender(1); }
function obBack() {
  if (LIVE && ['captcha', 'code'].includes(OBS[OB.i])) { OB.run++; hhApi('cancel', {}).catch(() => {}); obShow('phone'); } else obGo(-1);
}
const OBS = ['hello', 'phone', 'captcha', 'code', 'resume', 'w1', 'w2', 'w3', 'w4', 'w5', 'done'];
const next = (t = 'Далее') => `<button type="button" class="btn red w obn" data-act="ob-next">${t}</button>`;
const OBV = {
  hello: () => `<div class="ob-art"><div class="mini-np"><i></i><i></i><i></i><i></i></div></div><h2>Подключите hh.ru</h2><p class="t2">Агент будет искать вакансии и откликаться за вас. Вход — по номеру телефона, как в приложении hh. Пароль мы не видим.</p>${next('Подключить по телефону')}${hint('Нажимая кнопку, вы соглашаетесь с условиями сервиса и обработкой данных.')}`,
  phone: () => `<h2>Номер телефона</h2><p class="t2">Тот, к которому привязан аккаунт hh.</p><form data-form="ob-phone" class="stack"><div class="phonef"><span class="mono">+7</span><input class="field mono" name="p" inputmode="tel" placeholder="900 000-00-00" autocomplete="tel-national" autofocus aria-label="Номер телефона"></div><button class="btn red w" disabled>Получить код</button></form>`,
  captcha: () => `<h2>Подтвердите, что вы человек</h2><p class="t2">hh просит ввести символы с картинки. Это делаете вы — агент капчу не обходит.</p><div class="capbox">${LIVE ? `<span><img class="cap-img" src="data:image/png;base64,${esc(OB.image)}" alt="Картинка с символами от hh"></span>` : `<span id="capimg">${captchaSvg()}</span><button type="button" class="sq" data-act="cap-new" aria-label="Другая картинка">${ic('refresh', 18)}</button>`}</div><form data-form="ob-captcha" class="stack"><input class="field mono" name="c" placeholder="Символы с картинки" autocomplete="off" autofocus aria-label="Символы с картинки"><button class="btn red w">Продолжить</button></form>`,
  code: () => `<h2>Код из SMS</h2><p class="t2">Отправили на +7 ${esc(OB.phone)}. <button type="button" class="lnk red" data-act="ob-back">Изменить номер</button></p><label class="cells"><span class="cellv">${'<i></i>'.repeat(4)}</span><input class="cells-in" inputmode="numeric" maxlength="4" autocomplete="one-time-code" autofocus aria-label="Код из SMS"></label><p class="hint c" id="resend">Отправить ещё раз через 0:59</p>`,
  resume: () => {
    const list = LIVE ? OB.resumes.map(r => [esc(r.id), esc(r.title), esc(r.status)]) : D.resumes.map(r => [r.id, r.title, `${r.updated} · заполнено на ${r.pct}%`]);
    if (!list.some(r => r[0] === ST.ob_resume)) ST.ob_resume = list[0]?.[0];
    return `<h2>Выберите резюме</h2><p class="t2">Им агент будет откликаться. Поменять можно в настройках.</p>${list.length ? radio('ob_resume', list) : '<p class="t2">В аккаунте нет резюме. Создайте его на hh.ru.</p>'}${next('Продолжить')}`;
  },
  w1: () => `<span class="cap red">ШАГ 1 ИЗ 5</span><h2>Что ищем</h2><p class="t2">Запросы для поиска на hh. Первые три ИИ предложил по вашему резюме.</p><div class="chips" id="obq">${D.queries.slice(0, 3).map(q => `<button type="button" class="chip on" data-act="ob-q">${esc(q.q)}</button>`).join('')}${D.suggest.map(s => `<button type="button" class="chip" data-act="ob-q">${s[0]}</button>`).join('')}</div><form class="inl" data-form="ob-qadd"><input class="field" name="q" placeholder="Свой запрос" autocomplete="off" aria-label="Свой запрос"><button class="btn" aria-label="Добавить">${ic('plus', 18)}</button></form>${next()}`,
  w2: () => `<span class="cap red">ШАГ 2 ИЗ 5</span><h2>Условия</h2><label class="pf"><span>Зарплата от, ₽</span><input class="field mono" data-k="min_salary" inputmode="numeric" placeholder="любая" value="${ST.min_salary ? num(ST.min_salary) : ''}"></label>${cap('ФОРМАТ')}${chips('fmt', Object.entries(FMT), true)}${cap('ЗАНЯТОСТЬ')}${chips('emp', Object.entries(EMP))}${next()}`,
  w3: () => `<span class="cap red">ШАГ 3 ИЗ 5</span><h2>Отбор</h2>${radio('mode', MODES)}${cap('НЕ ОТКЛИКАТЬСЯ')}${chips('rules', D.rules.slice(0, 6).map(r => [r, r]), true)}${next()}`,
  w4: () => `<span class="cap red">ШАГ 4 ИЗ 5</span><h2>Сопроводительное письмо</h2>${seg('letter_mode', [['ai', 'ИИ под вакансию'], ['own', 'Свой текст']])}${cap('СТИЛЬ ПИСЬМА')}${chips('letter_style', Object.entries(LSTYLE))}${cap('ТОН')}${chips('letter_tone', Object.entries(TONE))}${cap('КОНТАКТЫ')}<textarea class="field" rows="2" data-k="letter_contacts" aria-label="Контакты">${esc(ST.letter_contacts)}</textarea>${next()}`,
  w5: () => `<span class="cap red">ШАГ 5 ИЗ 5</span><h2>Переписка</h2><p class="t2">Что делать, когда работодатель пишет в чат.</p>${radio('reply', REPLY)}${next('Готово')}`,
  done: () => `<div class="okbig"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" pathLength="1"/><path d="M26 41l10 10 18-20" pathLength="1"/></svg></div><h2 class="c">Агент готов</h2><p class="t2 c">Запустим его сейчас. Остановить можно нажатием на сцену на главной.</p><button type="button" class="btn red w" data-act="ob-finish">Запустить агента</button>`,
};
const OBI = {
  phone: st => {
    const inp = $('[name=p]', st), b = $('button', st);
    inp.addEventListener('input', () => {
      const d = inp.value.replace(/\D/g, '').slice(0, 10), p = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10)];
      inp.value = p[0] + (d.length > 3 ? ' ' + p[1] : '') + (d.length > 6 ? '-' + p[2] : '') + (d.length > 8 ? '-' + p[3] : '');
      b.disabled = d.length < 10;
    });
  },
  code: st => {
    const inp = $('.cells-in', st), cells = $$('.cellv i', st); let left = 59;
    inp.addEventListener('input', async () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 4);
      cells.forEach((c, i) => { const ch = inp.value[i] || ''; if (c.textContent !== ch) { c.textContent = ch; if (ch) restart(c, 'pop'); } c.classList.toggle('cur', i === inp.value.length); });
      if (inp.value.length === 4) { await wait(350); LIVE ? hhSend('answer', { value: inp.value }) : obGo(1); }
    });
    cells[0].classList.add('cur');
    if (LIVE) { $('#resend').textContent = ''; return; }
    const t = setInterval(() => { const r = $('#resend'); if (!r) return clearInterval(t); left--; r.innerHTML = left > 0 ? `Отправить ещё раз через 0:${String(left).padStart(2, '0')}` : '<button type="button" class="lnk red" data-act="toast" data-msg="Код отправлен ещё раз">Отправить ещё раз</button>'; if (left <= 0) clearInterval(t); }, 1000);
  },
};
function onboarding(start = 0) {
  open(`<div class="ob"><div class="ob-top"><button type="button" class="sq" data-act="ob-back" aria-label="Назад">${ic('back', 20)}</button><div class="ob-prog"><i id="obp"></i></div><button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div><div class="ob-stage" id="obs"></div></div>`, { kind: 'full', label: 'Подключение hh', onClose: () => { if (LIVE) { OB.run++; hhApi('cancel', {}).catch(() => {}); } } });
  OB.i = start; OB.start = start; obRender(1);
}
function obGo(d) { const n = OB.i + d; if (n < OB.start) { close(); return; } if (n >= OBS.length) return; OB.i = n; obRender(d); }
function obRender(dir) {
  const k = OBS[OB.i], st = $('#obs'); if (!st) return;
  $('#obp').style.width = (OB.i / (OBS.length - 1) * 100) + '%';
  st.innerHTML = `<div class="ob-step ${dir > 0 ? 'inR' : 'inL'}">${OBV[k]()}</div>`;
  OBI[k]?.(st);
  setTimeout(() => $('[autofocus]', st)?.focus({ preventScroll: true }), 60);
}

/* ---------- обучение: подсветка по шагам ---------- */
const TOUR = [['#scene', 'Здесь видно, как агент обрабатывает вакансии: конвейер и штамп сортируют отклики в «Отправлено» и «Отсев». Нажмите на сцену — пауза или запуск.'],
  ['.sw', 'Площадки: hh.ru, Хабр Карьера, LinkedIn, Сайты компаний и Telegram-каналы. LinkedIn и Сайты пока заглушки.'],
  ['#tabs', 'Разделы приложения: главная, отклики с перепиской и настройки.']];
async function tour(i = 0) {
  if (i === 0) { closeAll(); show('home'); await wait(300); }
  const phone = $('.phone');
  let sp = $('#spot');
  if (!sp) { sp = el(`<div id="spot" role="dialog" aria-label="Обучение"><div class="hole"></div><div class="tip"><p></p><div class="tip-f"><span class="mono t3"></span><button type="button" class="btn red">Далее</button></div></div></div>`); phone.append(sp); }
  if (i >= TOUR.length) { sp.classList.add('out'); setTimeout(() => sp.remove(), 300); return; }
  const t = $(TOUR[i][0]); t.scrollIntoView({ block: 'center', behavior: REDUCE ? 'auto' : 'smooth' });
  await wait(420);
  const r = t.getBoundingClientRect(), p = phone.getBoundingClientRect(), pad = 6, h = $('.hole', sp), tip = $('.tip', sp);
  Object.assign(h.style, { left: r.left - p.left - pad + 'px', top: r.top - p.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px', borderRadius: getComputedStyle(t).borderRadius });
  const below = r.bottom - p.top + 170 < p.height;
  Object.assign(tip.style, { top: below ? r.bottom - p.top + 16 + 'px' : 'auto', bottom: below ? 'auto' : p.bottom - r.top + 16 + 'px' });
  $('p', tip).textContent = TOUR[i][1]; $('span', tip).textContent = `${i + 1} / ${TOUR.length}`;
  $('button', tip).textContent = i === TOUR.length - 1 ? 'Понятно' : 'Далее';
  restart(tip, 'in');
  sp.onclick = e => { e.stopPropagation(); tour(i + 1); };
}

/* ---------- сценарии прототипа ---------- */
const DEMO = [['run', 'Агент работает', 'play'], ['pause', 'Пауза', 'pause'], ['limit', 'Лимит на сегодня', 'clock'], ['night', 'Долгий простой — ночь', 'moon'],
  ['burst', 'Пачка из 12 вакансий', 'spark'], ['captcha', 'Нужна капча', 'task'], ['reply', 'Ответ работодателя', 'mail'], ['cold', 'Долгая сессия — чай остыл', 'cup'],
  ['onb', 'Онбординг заново', 'phone'], ['tour', 'Обучение', 'help']];
const DEMOF = {
  run: () => { if (Scene.state === 'limit') Scene.counts(0, Scene.cut); Scene.set('run'); }, pause: () => Scene.set('pause'), night: () => Scene.set('night'),
  limit: () => { Scene.counts(D.limit, Scene.cut); Scene.set('limit'); },
  burst: () => { if (Scene.state === 'limit') Scene.counts(0, Scene.cut); Scene.set('run'); Scene.burst(Array.from({ length: 12 }, nextEv)); toast('12 вакансий в очереди — сцена ускоряется'); },
  captcha: () => { Scene.set('wait'); Scene.note(true); toast('hh просит капчу — нажмите на записку', openCaptcha); },
  reply: () => replyArrive(), cold: () => Scene.cool(2), onb: () => onboarding(0), tour: () => tour(0),
};

/* ---------- действия по data-act ---------- */
const ACT = {
  toast: b => toast(b.dataset.msg),
  digest: openDigest, whynot: openWhy, archive: openArchive, stories: openStories, skips: openSkips, queries: openQueries,
  resumes: openResumes, need: openNeed, forms: openForms, coach: openCoach, calib: openCalib, resedit: openResedit,
  deck: openDeck, wizard: () => onboarding(5), tour: () => tour(0),
  filter: () => { closeAll(); show('set'); setTimeout(() => openFold('filter'), 380); },
  demo: () => sheet('Сценарии прототипа', `<p class="t2">Переключают состояния без сервера, чтобы посмотреть все анимации сцены и экранов.</p><div class="demo">${DEMO.map(([k, l, i]) => `<button type="button" class="dm" data-act="demo-run" data-k="${k}">${ic(i, 18)}<span>${l}</span></button>`).join('')}</div>`),
  'demo-run': async b => { close(); await wait(240); DEMOF[b.dataset.k](); },
  'qn-ok': async () => { const q = $('#qn'); q.style.height = q.offsetHeight + 'px'; void q.offsetWidth; q.classList.add('gone'); await wait(420); q.remove(); },
  app: b => openApp(+b.dataset.id), task: b => openTask(b.dataset.id), 'task-done': b => taskDone(b.dataset.id),
  more: b => loadMore(b), expand: b => b.classList.toggle('clamp'),
  'd-send': async b => { const d = b.closest('.draft'), a = appById(d.dataset.id); a.draftDone = true; d.classList.add('gone'); await wait(260); d.remove(); toast('Ответ отправлен'); sendMine(a, a.draft[a.dv]); },
  'd-redo': async b => { const d = b.closest('.draft'), a = appById(d.dataset.id), t = $('#dtext', d); t.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>'; await wait(900); a.dv = (a.dv + 1) % a.draft.length; t.textContent = a.draft[a.dv]; restart(t, 'in'); $$('.var', d).forEach((v, i) => v.classList.toggle('on', i === a.dv)); },
  'd-vars': b => { const v = $('#vars', b.closest('.draft')); v.hidden = !v.hidden; if (!v.hidden) restart(v, 'in'); },
  'd-pick': b => { const d = b.closest('.draft'), a = appById(d.dataset.id); a.dv = +b.dataset.i; $('#dtext', d).textContent = a.draft[a.dv]; $$('.var', d).forEach((v, i) => v.classList.toggle('on', i === a.dv)); $('#vars', d).hidden = true; },
  'd-cancel': async b => { const d = b.closest('.draft'), a = appById(d.dataset.id); a.draftDone = true; d.classList.add('gone'); await wait(260); d.remove(); toast('Черновик убран — ответите сами'); },
  'skip-undo': async b => { const r = b.closest('.ski'); r.classList.add('done'); await wait(380); r.remove(); toast('Вернули в очередь — откликнемся в следующем круге'); },
  'why-ex': b => { const f = $('[name=u]'); f.value = b.dataset.u; whyCheck(b.dataset.u); },
  'q-del': b => { D.queries.splice(+b.dataset.i, 1); renderQ(); saved(); },
  'q-sug': b => { const [q, n] = D.suggest.splice(+b.dataset.i, 1)[0]; D.queries.push({ q, n }); renderQ(); saved(); },
  'cap-new': () => { $('#capimg').innerHTML = captchaSvg(); },
  'tag-del': b => { const k = b.dataset.k; ST[k].splice(+b.dataset.i, 1); const box = $(`[data-tags="${k}"]`); if (box) box.innerHTML = tagChips(k); changed(k); },
  'filter-test': async () => {
    const f = $('#ftest'); f.innerHTML = spinner('Проверяем…'); await wait(1000);
    f.innerHTML = [['Python-разработчик · Тестовая Лаборатория', 1, 'подходит по резюме'], ['Тимлид бэкенда · Пробный Проект', 0, 'руководящая позиция'], ['Программист 1С · Черновик Учёт', 0, 'стоп-слово 1С']]
      .map(([t, ok, w], i) => `<div class="ftr ${ok ? 'ok' : 'no'}" style="--d:${i * 120}ms">${ic(ok ? 'check' : 'x', 16)}<span class="t">${t}<small>${w}</small></span></div>`).join('');
  },
  'style-reset': () => { ST.letter_prompt = ''; const ta = $('[data-k="letter_prompt"]'); if (ta) ta.value = ''; saved(); },
  'file-add': () => $('#fileIn').click(),
  'link-add': () => { $('#linkRow').innerHTML = `<form class="inl in" data-form="link"><input class="field" name="l" placeholder="https://…" aria-label="Ссылка"><button class="btn red">Добавить</button></form>`; $('#linkRow input').focus(); },
  'file-when': b => { const f = ST.files[+b.dataset.i]; f.when = WHEN[(WHEN.indexOf(f.when) + 1) % WHEN.length]; $('#files').innerHTML = filesHtml(); saved(); },
  'file-del': b => { ST.files.splice(+b.dataset.i, 1); $('#files').innerHTML = filesHtml(); changed('files'); },
  logout: () => sheet('Выйти из hh?', `<p class="t2">Агент остановится. Отклики и переписка сохранятся — войдёте снова, и всё продолжится.</p><div class="stack"><button type="button" class="btn red w" data-act="logout-ok">Выйти</button><button type="button" class="btn w" data-close>Отмена</button></div>`),
  'logout-ok': async () => { closeAll(); Scene.set('pause'); await wait(260); onboarding(0); },
  delete: () => sheet('Удалить аккаунт?', `<p class="t2">Удалим настройки, историю откликов и переписку. Это нельзя отменить. Аккаунт hh останется как был.</p><div class="stack"><button type="button" class="btn danger w" data-act="toast" data-msg="Это прототип — ничего не удалено">Удалить навсегда</button><button type="button" class="btn w" data-close>Отмена</button></div>`),
  'coach-go': b => coachRun(b), 'coach-facts': () => APP.coachFacts?.(),
  'cal-go': () => calibGo(),
  'cal-rate': b => { $$('.sq', b.parentElement).forEach(x => x.classList.toggle('on', x === b)); restart(b, 'pop'); },
  'cal-next': () => { if (APP.calRound >= 5) { toast('Пять кругов пройдено — стиль запомнили'); close(); return; } APP.calRound++; calibGo(); },
  'cal-done': () => { close(); toast('Стиль писем сохранён'); },
  rs: b => resEdit(b),
  'rs-ok': b => { const c = b.closest('.rs'), s = D.resedit[+b.dataset.i]; s.was = s[b.dataset.m]; const t = $('.rs-t', c); t.textContent = s.was; t.hidden = false; $('.rs-diff', c).innerHTML = ''; $('.rs-b', c).hidden = false; restart(t, 'flash'); toast('Принято — изменение уйдёт в копию резюме'); },
  'rs-no': b => { const c = b.closest('.rs'); $('.rs-diff', c).innerHTML = ''; $('.rs-t', c).hidden = false; $('.rs-b', c).hidden = false; },
  swipe: b => swipe(+b.dataset.d),
  'st-go': b => storyStep(+b.dataset.d),
  'ob-next': () => obGo(1), 'ob-back': () => obBack(),
  'ob-q': b => { b.classList.toggle('on'); restart(b, 'pop'); },
  'ob-finish': async () => { closeAll(); renderSet(); show('home'); await wait(300); Scene.counts(0, 0); Scene.set('run'); toast('Агент запущен'); },
};
function openFold(k) { const f = $(`[data-fold="${k}"]`); if (!f) return; if (!f.classList.contains('open')) toggleFold(f); f.scrollIntoView({ block: 'center', behavior: REDUCE ? 'auto' : 'smooth' }); restart(f, 'flash'); }
function toggleFold(f) { const on = !f.classList.contains('open'); f.classList.toggle('open', on); $('.fh', f).setAttribute('aria-expanded', on); }

/* ---------- формы ---------- */
const FORMS = {
  why: f => whyCheck(f.u.value.trim()),
  qadd: f => { addQuery(f.q.value); f.reset(); saved(); },
  captcha: f => { if (f.c.value.trim().length < 4) { shake(f.c); return; } close(); Scene.note(false); Scene.set('run'); toast('Капча принята — агент продолжает'); },
  msg: f => { const t = f.m.value.trim(); if (!t) { shake(f.m); return; } f.reset(); sendMine(appById(f.dataset.id), t); },
  link: f => { const v = f.l.value.trim(); if (!v) { shake(f.l); return; } if (ST.files.length >= 10) { toast('Можно до 10 файлов и ссылок'); return; } ST.files.push({ name: v.replace(/^https?:\/\//, ''), kind: 'link', when: 'всегда' }); $('#files').innerHTML = filesHtml(); $('#linkRow').innerHTML = ''; changed('files'); },
  'coach-a': f => { if (f.a.value.trim().length < 5) { shake(f.a); return; } APP.coachAnswer?.(); },
  'ob-phone': f => { OB.phone = f.p.value; LIVE ? hhSend('login', { username: '+7' + OB.phone.replace(/\D/g, '') }) : obGo(1); },
  'ob-captcha': f => { if (f.c.value.trim().length < 4) { shake(f.c); return; } LIVE ? hhSend('answer', { value: f.c.value.trim() }) : obGo(1); },
  'ob-qadd': f => { const v = f.q.value.trim(); if (!v) return; $('#obq').append(el(`<button type="button" class="chip on pop" data-act="ob-q">${esc(v)}</button>`)); f.reset(); },
};

/* ---------- общие обработчики ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-act]');
  if (!b || b.disabled) return;
  if (b.hasAttribute('data-close')) return close();
  if (b.dataset.tab) return show(b.dataset.tab);
  if (b.dataset.act) return ACT[b.dataset.act]?.(b, e);
  if (b.dataset.src) return switchSrc(b.dataset.src);
  if (b.classList.contains('tg')) { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', v); ST[b.dataset.k] = v; return changed(b.dataset.k); }
  if (b.classList.contains('fh')) return toggleFold(b.parentElement);
  const segEl = b.parentElement?.classList.contains('seg') ? b.parentElement : null;
  if (segEl) {
    const k = segEl.dataset.k, v = b.dataset.v, btns = $$('button', segEl);
    btns.forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    segEl.style.setProperty('--i', btns.indexOf(b)); ST[k] = v;
    const scope = segEl.closest('.card,.sheet') || document;
    $$(`[data-pane^="${k}:"]`, scope).forEach(p => { const on = p.dataset.pane === `${k}:${v}`; p.hidden = !on; if (on) restart(p, 'in'); });
    if (k === 'filter') { APP.filter = v; renderAppList(); return; }
    if (k === 'needf') { APP.needF = v; renderNeedList(); return; }
    if (k === 'skper') { APP.skPer = v; renderSkipList(); return; }
    return changed(k);
  }
  const box = b.closest('.chips[data-k]');
  if (box && b.classList.contains('chip')) {
    const k = box.dataset.k, v = b.dataset.v, multi = box.hasAttribute('data-multi');
    if (multi) {
      let a = (ST[k] || []).filter(x => x !== 'any');
      a = k === 'fmt' && v === 'any' ? ['any'] : a.includes(v) ? a.filter(x => x !== v) : [...a, v];
      ST[k] = a;
    } else ST[k] = v;
    $$('.chip', box).forEach(c => { const on = multi ? ST[k].includes(c.dataset.v) : ST[k] === c.dataset.v; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    restart(b, 'pop'); return changed(k);
  }
  const rg = b.closest('.radios[data-k]');
  if (rg && b.classList.contains('rc')) {
    ST[rg.dataset.k] = b.dataset.v;
    $$('.rc', rg).forEach(r => { r.classList.toggle('on', r === b); r.setAttribute('aria-checked', r === b); });
    restart($('.rd', b), 'pop'); return changed(rg.dataset.k);
  }
});
document.addEventListener('submit', e => { e.preventDefault(); FORMS[e.target.dataset.form]?.(e.target); });
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k;
  if (t.id === 'cityIn') return citySuggest(t);
  if (!k) return;
  if (k.startsWith('profile.')) { ST.profile[+k.split('.')[1]] = t.value; updSum('profile'); $('#pmeter')?.style.setProperty('--v', ST.profile.filter(v => String(v).trim()).length / 12); }
  else { ST[k] = k === 'min_salary' ? t.value.replace(/\D/g, '') : t.value; if (k === 'min_salary') t.value = ST[k] ? num(ST[k]) : ''; updSum(SUMK[k] || k); }
  clearTimeout(t._sv); t._sv = setTimeout(saved, 600);
});
document.addEventListener('keydown', e => {
  const t = e.target;
  if (t.dataset?.tagin && (e.key === 'Enter' || e.key === ',')) {
    e.preventDefault(); const v = t.value.trim().replace(/,$/, ''); if (!v) return;
    const k = t.dataset.tagin; if (!ST[k].includes(v)) ST[k].push(v); t.value = '';
    const box = $(`[data-tags="${k}"]`); box.innerHTML = tagChips(k); restart(box.lastElementChild, 'pop'); changed(k); return;
  }
  if (t.id === 'cityIn' && e.key === 'Enter') { e.preventDefault(); $('#citySug button')?.click(); return; }
  if (e.key === 'Escape') { if ($('#spot')) { $('#spot').remove(); return; } close(); }
  if ((e.key === 'Enter' || e.key === ' ') && t.id === 'scene') { e.preventDefault(); sceneTap(); }
});
function citySuggest(inp) {
  const q = inp.value.trim().toLowerCase(), s = $('#citySug');
  const list = q ? D.areas.filter(a => a.toLowerCase().startsWith(q) && !ST.city.includes(a)).slice(0, 5) : [];
  s.innerHTML = list.map(a => `<button type="button" role="option" data-city="${a}">${a}</button>`).join('');
  s.classList.toggle('on', !!list.length);
  $$('button', s).forEach(b => b.addEventListener('click', ev => {
    ev.stopPropagation(); ST.city.push(b.dataset.city); inp.value = ''; s.innerHTML = ''; s.classList.remove('on');
    changed('city'); restart($('[data-tags="city"]').lastElementChild, 'pop'); inp.focus();
  }));
}

/* ---------- запуск ---------- */
applyTheme();
document.documentElement.dataset.src = APP.src;
renderTabs(); renderHome(); renderStats(); renderSet();
$('#fileIn').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; if (ST.files.length >= 10) { toast('Можно до 10 файлов и ссылок'); return; } ST.files.push({ name: f.name, kind: 'file', when: 'всегда' }); $('#files').innerHTML = filesHtml(); e.target.value = ''; changed('files'); });
$('#scene').addEventListener('click', e => { if (!e.target.closest('button')) sceneTap(); });
Scene.on('state', onState);
Scene.on('count', (sent, cut, ev) => {
  if (LIVE) { $('#sent').textContent = sent; $('#cut').textContent = cut; onLiveCount?.(sent, cut, ev); return; } // живой режим: счёт ведёт поток событий поиска
  setCount(sent, cut);
  if (sent >= D.limit && Scene.state === 'run') Scene.set('limit');
  if (ev && ++APP.evN === 7 && !APP.autoReply) { APP.autoReply = true; setTimeout(replyArrive, 900); }
});
Scene.on('queue', n => { const q = $('#qbadge'); q.hidden = n < 3; q.textContent = `в очереди ${n} · ускоряюсь`; });
Scene.on('note', openCaptcha);
Scene.on('env', id => openApp(id));
setInterval(() => { if (!LIVE && Scene.state === 'run' && Scene.queue === 0) Scene.push(nextEv()); }, 400); // непрерывный цикл, пока агент работает
show('home'); updDots();
onState(Scene.state);
liveReady.then(() => { if (!LIVE) setTimeout(() => Scene.set('run'), 700); });
if (location.hash === '#onboarding') onboarding(0);
