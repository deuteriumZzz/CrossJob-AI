/* Ветки работы агента и плашки агентов в разделах. */

import { REDUCE, esc, icon } from './common.js';
import { BUDDY, buddy, buddyMood, kase } from './buddy.js';

// журнал агента: «что Кейс делает сейчас» в шапке и лента «что делал и почему»
export const AG = { events: [], now: null, since: 0, timer: 0, key: '', branches: [], seat: '' };

/* P5: дерево агентов. Каждая ветка — агент (чаты, поиск, анкеты, письма); огонёк горит, пока агент правда
   работает (по серверу: живой процесс, поток, рассылка). Кейс сидит на ветке, где сейчас дело или только что
   что-то случилось, и перепрыгивает, когда дело переходит на другую ветку. Тишина — Кейс у корня. */
const BR_IC = { bot: 'reply', search: 'search', form: 'paper', mail: 'send', linkedin: 'edit' };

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
  paintChips();
}

// куда ведёт нажатие на агента
export const NAV_GO = { bot: ['Открыть чаты', () => show('stats')], search: ['Что нашёл', () => ACT.scout()], linkedin: ['Меню Линка', () => ACT['link-open']()], form: ['К анкетам', () => coOpenAgent('form')], mail: ['К рассылке', () => coOpenAgent('mail')] };

/* Агентов чатов, анкет и писем запускают отдельно от «Откликов 24/7». run: true — запущен, false — можно запустить,
   null — кнопки нет (не подключён, нечего делать или уже занят). Обработчик — ACT['agent-run'] в agent-feed.js. */
export function runBtn(b, what) {
  if (!b || typeof b.run !== 'boolean') return '';
  return '<button type="button" class="ah-btn ' + (b.run ? 'outline' : 'primary') + '" data-act="agent-run" data-agent="' + b.key + '" data-on="' + (b.run ? '' : 1) + '">' +
    icon(b.run ? 'stop' : 'play', 13) + '<span>' + (b.run ? 'Остановить' : 'Запустить') + (what ? ' ' + what : '') + '</span></button>';
}

/* Агент внутри раздела — плашка как у Кейса в шапке «Общения»: свой персонаж, что делает сейчас; клик — журнал, у Линка — его меню.
   Место под неё — любой [data-ag-chips="search"] или "form,mail". */
const CHIP_SUB = { on: 'работает', armed: 'ждёт дела', off: 'не запущен' };
const chipSub = b => b.ask ? 'ждёт ваших ответов: ' + b.ask : CHIP_SUB[b.state];

function chipHtml(b) {
  return '<button type="button" class="ah-now ag-chip n-' + b.key + (b.state === 'on' ? ' is-on' : '') + '" ' + (b.key === 'linkedin' ? 'data-act="link-open"' : 'data-ah-journal') + ' data-sig="' + esc(b.state + b.text + b.ask) + '" title="' + esc(BUDDY[b.key] + ' — ' + b.label.toLowerCase()) + '">' +
    buddy(b.key, buddyMood(b), BUDDY[b.key]) + '<span><b>' + esc(b.text) + '</b><small>' + esc(BUDDY[b.key] + ' · ' + chipSub(b)) + '</small></span></button>';
}

function paintChips() {
  document.querySelectorAll('[data-ag-chips]').forEach(box => {
    box.dataset.agChips.split(',').forEach(key => {
      const b = AG.branches.find(x => x.key === key);
      if (!b) return;
      const c = box.querySelector('.n-' + key);
      if (!c) { box.insertAdjacentHTML('beforeend', chipHtml(b)); return; }
      if (c.dataset.sig === b.state + b.text + b.ask) return;
      const k = c.querySelector('.kase'), mood = buddyMood(b);
      c.classList.toggle('is-on', b.state === 'on'); c.dataset.sig = b.state + b.text + b.ask;
      c.querySelector('b').textContent = b.text; c.querySelector('small').textContent = BUDDY[b.key] + ' · ' + chipSub(b);
      if (k && k.dataset.mood !== mood) k.dataset.mood = mood; // меняется только настроение — анимация не перезапускается
    });
  });
}
