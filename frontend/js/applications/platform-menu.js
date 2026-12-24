/* Меню площадок в «Общении»: свой список вместо системного. */

import { brand, esc, icon, sourceLabel } from './common.js';
import { CH } from './chat-data.js';
import { renderChats } from './chat-list.js';

const PM = { el: null };
const trigger = () => document.getElementById('ahChatPlat');

export function platforms() {
  return CH.platforms.length ? CH.platforms
    : Array.from(new Set(CH.items.map(c => c.platform))).map(id => ({ id, connected: true, chats: true }));
}

export function platformButton() {
  const all = CH.platform === 'all';
  return '<button type="button" id="ahChatPlat" class="ah-plat' + (all ? '' : ' on') + '" aria-haspopup="listbox" aria-expanded="' + !!PM.el + '">' +
    (all ? icon('layers', 15) : brand(CH.platform, 16)) + '<span>' + esc(all ? 'Все площадки' : sourceLabel(CH.platform)) + '</span>' + icon('chev', 13) + '</button>';
}

function option(id, mark, label, side, cls) {
  const on = CH.platform === id;
  return '<button type="button" role="option" tabindex="-1" class="ah-pm-o ' + (cls || '') + (on ? ' on' : '') + '" data-ah-plat="' + esc(id) + '" aria-selected="' + on + '">' +
    '<span class="ah-pm-i">' + mark + '</span><span class="ah-pm-t">' + esc(label) + '</span>' + side + (on ? icon('check', 14) : '') + '</button>';
}

function html() {
  const count = n => '<span class="ah-pm-n mono">' + n + '</span>';
  const row = (p, side, cls) => option(p.id, brand(p.id, 18), sourceLabel(p.id), side, cls);
  const list = platforms(), group = (title, rows) => rows.length ? '<div class="ah-pm-g" role="presentation">' + title + '</div>' + rows.join('') : '';
  return option('all', icon('layers', 16), 'Все площадки', count(CH.items.length)) +
    list.filter(p => p.connected && p.chats).map(p => row(p, count(CH.items.filter(c => c.platform === p.id).length))).join('') +
    group('Не подключены', list.filter(p => !p.connected).map(p => row(p, '<span class="ah-pm-go">Подключить</span>', 'off'))) +
    group('Переписка появится позже', list.filter(p => p.connected && !p.chats).map(p => row(p, '', 'off')));
}

function closeMenu(focus) {
  if (!PM.el) return;
  PM.el.remove(); PM.el = null;
  trigger()?.setAttribute('aria-expanded', 'false');
  if (focus) trigger()?.focus({ preventScroll: true });
}

function openMenu() {
  const m = PM.el = document.createElement('div');
  m.className = 'ah-pm'; m.setAttribute('role', 'listbox'); m.setAttribute('aria-label', 'Площадка');
  m.innerHTML = html();
  document.body.append(m);
  const r = trigger().getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = r.bottom + 6 + 'px';
  m.style.maxHeight = innerHeight - r.bottom - 18 + 'px';
  trigger().setAttribute('aria-expanded', 'true');
  (m.querySelector('.on') || m.firstElementChild).focus({ preventScroll: true });
}

document.addEventListener('click', e => {
  if (!e.target.closest) return;
  const pick = e.target.closest('[data-ah-plat]');
  if (pick) { CH.platform = pick.dataset.ahPlat; closeMenu(true); renderChats(); return; }
  if (e.target.closest('#ahChatPlat')) { if (PM.el) closeMenu(true); else openMenu(); return; }
  if (!e.target.closest('.ah-pm')) closeMenu();
});
document.addEventListener('keydown', e => {
  if (!PM.el) {
    if (e.key === 'ArrowDown' && document.activeElement === trigger() && trigger()) { e.preventDefault(); openMenu(); }
    return;
  }
  const all = [...PM.el.querySelectorAll('[role=option]')], i = all.indexOf(document.activeElement);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1 + all.length, Home: 0, End: all.length - 1 }[e.key];
  if (to !== undefined) { e.preventDefault(); all[to % all.length].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
  else if (e.key === 'Tab') closeMenu(true);
}, true);
addEventListener('resize', () => closeMenu());
