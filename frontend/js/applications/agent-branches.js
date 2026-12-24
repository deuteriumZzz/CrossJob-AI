/* Ветки работы агента и счётчики в меню. */

import { REDUCE, esc, icon } from './common.js';
import { POP, fillPop } from './popover.js';
import { BUDDY, buddy, buddyMood, kase } from './buddy.js';

// журнал агента: «что Кейс делает сейчас» в шапке и лента «что делал и почему»
export const AG = { events: [], now: null, since: 0, timer: 0, key: '', branches: [], seat: '' };

/* P5: дерево агентов. Каждая ветка — агент (чаты, поиск, анкеты, письма); огонёк горит, пока агент правда
   работает (по серверу: живой процесс, поток, рассылка). Кейс сидит на ветке, где сейчас дело или только что
   что-то случилось, и перепрыгивает, когда дело переходит на другую ветку. Тишина — Кейс у корня. */
const BR_IC = { bot: 'reply', search: 'search', form: 'paper', mail: 'send' };

export function seatOf() {
  const t = x => (x.at ? new Date(x.at).getTime() : 0) || 0;
  const on = AG.branches.filter(x => x.state === 'on');
  const pool = on.length ? on : AG.branches.filter(x => Date.now() - t(x) < 15 * 60e3);
  const best = pool.slice().sort((a, b) => t(b) - t(a))[0];
  return best ? best.key : '';
}

export function treeHtml(big) {
  const seat = AG.seat, i = AG.branches.findIndex(x => x.key === seat);
  const tips = AG.branches.map(x => '<span class="ag-tip b-' + x.key + ' s-' + x.state + (x.key === seat ? ' is-seat' : '') + '"' +
    (big ? '' : ' title="' + esc(x.label + ' — ' + x.text) + '"') + '><span class="ag-node"><i class="ag-light"></i>' + icon(BR_IC[x.key] || 'spark', big ? 15 : 11) + '</span>' +
    (big ? '<span class="ag-cap"><b>' + esc(x.label) + '</b><small>' + esc(x.text) + '</small></span>' : '') + '</span>').join('');
  const n = AG.branches.length || 4;
  const pos = i < 0 ? '0px' : 'calc(var(--root) + (100% - var(--root)) * ' + ((i + .5) / n).toFixed(4) + ' - var(--ks) / 2)';
  return '<span class="ag-tree' + (big ? ' big' : '') + (i < 0 ? ' at-root' : '') + '" style="--n:' + n + ';--pos:' + pos + '" role="img" aria-label="' +
    esc(AG.branches.map(x => x.label + ': ' + (x.state === 'on' ? 'работает' : x.state === 'armed' ? 'ждёт' : 'не запущен')).join('; ')) + '">' +
    '<span class="ag-trunk" aria-hidden="true"></span>' + tips + '<span class="ag-kase">' + (AG.branches[i] ? buddy(seat, buddyMood(AG.branches[i])) : kase('idle')) + '</span></span>';
}

// Кейс прыгает дугой с того места, где сидел, на новую ветку; без движения — просто пересаживается
export const kaseX = () => [...document.querySelectorAll('[data-ag-tree] .ag-kase')].map(el => el.getBoundingClientRect().left);

export function hop(old) {
  if (REDUCE) return;
  document.querySelectorAll('[data-ag-tree] .ag-kase').forEach((el, k) => {
    const dx = old[k] == null ? 0 : old[k] - el.getBoundingClientRect().left;
    if (Math.abs(dx) < 2) return;
    el.animate([{ transform: 'translate(' + dx + 'px, 0)' }, { transform: 'translate(' + dx / 2 + 'px, -16px) rotate(' + (dx > 0 ? -10 : 10) + 'deg)', offset: .45 },
      { transform: 'translate(0, 2px) scale(1.06, .92)', offset: .85 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3, .7, .4, 1)' });
  });
}

export function paintTrees() {
  document.querySelectorAll('[data-ag-tree]').forEach(box => { box.innerHTML = treeHtml(box.dataset.agTree === 'big'); });
  paintNav();
}

/* Агенты у разделов меню: у каждого агента свой персонаж рядом с разделом, где он работает (чаты — у «Общения»,
   поиск — у «Главной», анкеты и письма — у «Компаний»). Работает — живёт своей анимацией; без дела — спит прямо
   на названии. Наведение — карточка «что делает», клик закрепляет её с кнопками «туда» и «журнал». */
const NAV_HOST = { search: '[data-tab="home"]', bot: '[data-tab="stats"]', form: '[data-tab="co"]', mail: '[data-tab="co"]' };

export const NAV_GO = { bot: ['Открыть чаты', () => show('stats')], search: ['К поиску', () => show('home')], form: ['К анкетам', () => ACT.forms()], mail: ['К рассылке', () => ACT.forms()] };
export const NAV_SAY = { on: 'работает', armed: 'ждёт дела · дремлет', off: 'спит' };

const ART = {
  bot: '<path d="M6 4.5h12a3 3 0 0 1 3 3V14a3 3 0 0 1-3 3h-5.5L8 20.5V17H6a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3z"/><g class="p-dots" fill="currentColor" stroke="none"><circle cx="8.2" cy="10.8" r="1.3"/><circle cx="12" cy="10.8" r="1.3"/><circle cx="15.8" cy="10.8" r="1.3"/></g><path class="p-shut" d="M7 10.6q1.5 1.3 3 0M14 10.6q1.5 1.3 3 0"/>',
  search: '<g class="p-loupe"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/><path class="p-glint" d="M7.8 8.8a3.2 3.2 0 0 1 2.8-2.2"/><path class="p-shut" d="M8.2 11q2.3 1.7 4.6 0"/></g>',
  form: '<rect x="3.5" y="3" width="12.5" height="17" rx="2.2"/><path class="p-l p-l1" d="M6.5 8h6.5"/><path class="p-l p-l2" d="M6.5 11.5h6.5"/><path class="p-l p-l3" d="M6.5 15h3.5"/><g class="p-pen"><path d="M13.6 18.4l6.6-6.6a1.4 1.4 0 0 1 2 2l-6.6 6.6-2.6.6z"/></g>',
  mail: '<g class="p-env"><rect x="2.5" y="8" width="15" height="11" rx="2"/><path d="M3 9.2l7 5 7-5"/></g><path class="p-plane" d="M12.5 7.6L21.5 3l-2.7 9.2-2.5-3.3z"/>'
};

export const art = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ART[k] || '') + '</svg><b class="nag-z" aria-hidden="true">z</b>';

/* Агентов чатов, анкет и писем запускают отдельно от «Откликов 24/7». run: true — запущен, false — можно запустить,
   null — кнопки нет (не подключён, нечего делать или уже занят). Обработчик — ACT['agent-run'] в agent-feed.js. */
export function runBtn(b, what) {
  if (!b || typeof b.run !== 'boolean') return '';
  return '<button type="button" class="ah-btn ' + (b.run ? 'outline' : 'primary') + '" data-act="agent-run" data-agent="' + b.key + '" data-on="' + (b.run ? '' : 1) + '">' +
    icon(b.run ? 'stop' : 'play', 13) + '<span>' + (b.run ? 'Остановить' : 'Запустить') + (what ? ' ' + what : '') + '</span></button>';
}

function paintNav() {
  if (!AG.branches.length) return;
  AG.branches.forEach(b => {
    const host = document.querySelector('#tabs ' + (NAV_HOST[b.key] || '#none'));
    if (!host) return;
    const at = NAV_HOST[b.key];
    let box = [...document.querySelectorAll('#tabs .nags')].find(x => x.dataset.for === at);
    if (!box) { box = document.createElement('div'); box.className = 'nags side-only'; box.dataset.for = at; }
    if (host.nextElementSibling !== box) host.after(box); // меню дописывает разделы позже — держимся своего
    let n = box.querySelector('[data-nag="' + b.key + '"]');
    if (!n) { n = document.createElement('button'); n.type = 'button'; n.className = 'nag n-' + b.key; n.dataset.nag = b.key; n.innerHTML = art(b.key); box.append(n); }
    const was = n.dataset.state;
    if (was === b.state && n.dataset.text === b.text) return;
    n.dataset.state = b.state; n.dataset.text = b.text;
    ['on', 'armed', 'off'].forEach(x => n.classList.toggle('s-' + x, b.state === x));
    n.setAttribute('aria-label', b.label + ' — ' + NAV_SAY[b.state] + ': ' + b.text);
    // проснулся: подпрыгнул и встряхнулся
    if (was && was !== 'on' && b.state === 'on' && !REDUCE) n.animate([{ transform: 'scale(.7) rotate(-8deg)' }, { transform: 'translateY(-5px) scale(1.2) rotate(6deg)', offset: .5 }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.3, .7, .4, 1)' });
  });
  if (POP.key) fillPop();
  paintChips();
}

/* Агент внутри раздела — плашка как у Кейса в шапке «Общения»: свой персонаж, что делает сейчас; клик — журнал.
   Место под неё — любой [data-ag-chips="search"] или "form,mail". */
const CHIP_SUB = { on: 'работает · журнал', armed: 'ждёт дела', off: 'не запущен' };

function chipHtml(b) {
  return '<button type="button" class="ah-now ag-chip n-' + b.key + (b.state === 'on' ? ' is-on' : '') + '" data-ah-journal data-sig="' + esc(b.state + b.text) + '" title="' + esc(BUDDY[b.key] + ' — ' + b.label.toLowerCase()) + '">' +
    buddy(b.key, buddyMood(b), BUDDY[b.key]) + '<span><b>' + esc(b.text) + '</b><small>' + esc(BUDDY[b.key] + ' · ' + CHIP_SUB[b.state]) + '</small></span></button>';
}

function paintChips() {
  document.querySelectorAll('[data-ag-chips]').forEach(box => {
    box.dataset.agChips.split(',').forEach(key => {
      const b = AG.branches.find(x => x.key === key);
      if (!b) return;
      const c = box.querySelector('.n-' + key);
      if (!c) { box.insertAdjacentHTML('beforeend', chipHtml(b)); return; }
      if (c.dataset.sig === b.state + b.text) return;
      const k = c.querySelector('.kase'), mood = buddyMood(b);
      c.classList.toggle('is-on', b.state === 'on'); c.dataset.sig = b.state + b.text;
      c.querySelector('b').textContent = b.text; c.querySelector('small').textContent = BUDDY[b.key] + ' · ' + CHIP_SUB[b.state];
      if (k && k.dataset.mood !== mood) k.dataset.mood = mood; // меняется только настроение — анимация не перезапускается
    });
  });
}
