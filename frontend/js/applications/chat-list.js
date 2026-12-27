/* Список переписок. */

import { brand, esc, icon, sourceLabel } from './common.js';
import { CH, CHAT_KINDS, chatStatus, kindPred, loadChats, syncLive } from './chat-data.js';
import { paintAct } from './activity.js';
import { AG } from './agent-branches.js';
import { kase } from './buddy.js';
import { closePane, markOpenRow } from './chat-pane.js';
import { platformButton, platforms } from './platform-menu.js';
import { toast } from './toast.js';

export function chatTime(t) {
  if (!t) return '';
  const d = new Date(t);
  return isNaN(d) ? '' : d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// аватар компании со значком площадки в углу — как в мессенджерах
// площадку показывает полупрозрачный знак справа на карточке; в шапке чата и «Нужно действие» — значок на логотипе
export function avatar(c, size, plain) {
  const logo = typeof coLogo === 'function' ? coLogo(c.platform === 'telegram' ? c.title.replace(/^@/, '') : c.company || c.title, '', size, c.logo) : '';
  const name = c.platform === 'telegram' ? c.title : c.company || c.title || '';
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360; // цвет буквы, если нет фото
  const open = '<span class="ah-ava' + (c.platform === 'telegram' ? ' is-photo' : '') + '" style="--s:' + size + 'px;--h:' + h + '">';
  if (plain) return open + logo + '</span>';
  return open + logo + '<span class="ah-ava-plat" title="' + esc(sourceLabel(c.platform)) + '">' + brand(c.platform, Math.round(size * .42)) + '</span></span>';
}

function shortTime(t) {
  const d = t ? new Date(t) : null;
  if (!d || isNaN(d)) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
}

// последнее «наше» сообщение отправил автоответчик — по журналу агента (± 3 минуты)
function byAgent(c) {
  const key = c.platform + ':' + c.id, t = new Date(c.time).getTime();
  return !isNaN(t) && AG.events.some(e => e.kind === 'bot' && e.chat === key && Math.abs(new Date(e.at) - t) < 180e3);
}

function chatRowHtml(c, i) {
  const mark = brand(c.platform, 96);
  const logo = avatar(c, 42, !!mark);
  // непрочитанные — значком на правом верхнем углу самой карточки
  const unread = c.unread ? '<span class="ah-card-badge mono" aria-label="Непрочитанных: ' + c.unread + '">' + (c.unread > 99 ? '99+' : c.unread) + '</span>' : '';
  const sub = c.platform === 'telegram' ? sourceLabel(c.platform) : c.company;
  const st = chatStatus(c);
  return '<div class="ah-chat-item s-' + st.cls + ' p-' + esc(c.platform) + '" style="--d:' + Math.min(i, 10) * 24 + 'ms"><button type="button" class="ah-chat-row2" data-ah-chat="' + esc(c.platform + ':' + c.id) + '" aria-label="' + esc(sourceLabel(c.platform) + ': ' + c.title) + '">' +
    (mark ? '<span class="ah-wm-clip" aria-hidden="true"><span class="ah-wm">' + mark + '</span></span>' : '') + unread + logo +
    '<span class="ah-chat-t"><b>' + esc(c.title) + '</b><small>' + esc(sub) + '</small>' +
    '<span class="ah-st ah-st-' + st.cls + '">' + esc(st.label) + '</span>' +
    (c.last ? '<small class="ah-chat-last">' + (c.mine ? (byAgent(c) ? '<span class="ah-by-agent">' + kase('done') + 'Кейс:</span> ' : 'Вы: ') : '') + esc(c.last.slice(0, 110)) + '</small>' : '') + '</span>' +
    '<span class="ah-chat-side"><time class="mono">' + esc(shortTime(c.time)) + '</time></span></button>' +
    '</div>';
}

export function chatsListHtml() {
  if (!CH.loaded) {
    return CH.errors.all ? '<div class="ah-empty"><b>Не удалось загрузить переписку</b><p>' + esc(CH.errors.all) + '</p><button type="button" class="ah-btn outline" data-ah-action="chats-retry">Повторить</button></div>'
      : '<div class="ah-loading"><i class="ah-spin"></i><span>Собираю переписку с площадок…</span></div>';
  }
  const byPlat = CH.platform === 'all' ? CH.items : CH.items.filter(c => c.platform === CH.platform);
  const qv = CH.q.trim().toLowerCase();
  const scoped = qv ? byPlat.filter(c => (c.title + ' ' + c.company + ' ' + c.last).toLowerCase().includes(qv)) : byPlat;
  const list = scoped.filter(kindPred(CH.kind));
  // площадка — в списке у поиска, ниже один ряд статусов: два ряда чипов с двумя «Все» путались
  const tools = '<div class="ah-chat-tools"><label class="ah-search">' + icon('search', 15) + '<input type="search" id="ahChatQ" value="' + esc(CH.q) + '" placeholder="Поиск по чатам" aria-label="Поиск по переписке"></label>' +
    platformButton() + '</div>';
  const pick = platforms().find(p => p.id === CH.platform);
  if (pick && !(pick.connected && pick.chats)) {
    const go = pick.connected ? '' : '<button type="button" class="ah-btn primary" data-ah-connect="' + esc(pick.id) + '">' + icon('lock', 14) + '<span>Подключить ' + esc(sourceLabel(pick.id)) + '</span></button>';
    return tools + '<div class="ah-empty ah-plat-gate"><span class="ah-empty-art">' + brand(pick.id, 34) + '</span>' +
      '<b>' + (pick.connected ? 'Переписка ' + esc(sourceLabel(pick.id)) + ' — скоро' : esc(sourceLabel(pick.id)) + ' не подключена') + '</b>' +
      '<p>' + (pick.connected ? 'Отклики отсюда уходят, но сообщения работодателей придётся читать на сайте.' : 'Подключите площадку, и её переписка появится здесь.') + '</p>' + go + '</div>';
  }
  const kchips = '<div class="ah-status-chips" role="group" aria-label="Что с диалогом">' + CHAT_KINDS.map(k =>
    (n => k[0] === 'sent' && !n && CH.kind !== 'sent' ? '' : '<button type="button" class="ah-chip k-' + k[0] + (CH.kind === k[0] ? ' on' : '') + (k[0] === 'need' && n ? ' hot' : '') + '" data-ah-chat-kind="' + k[0] + '" aria-pressed="' + (CH.kind === k[0]) + '">' + k[1] + ' <span class="mono">' + n + '</span></button>')(scoped.filter(k[2]).length)).join('') + '</div>';
  const errs = Object.keys(CH.errors).filter(k => k !== 'all').map(k => '<div class="ah-d-note ah-err-note"><span>' + esc(sourceLabel(k)) + '</span><b>' + esc(CH.errors[k]) + '</b><button type="button" class="ah-btn outline" data-ah-action="chats-retry">' + icon('refresh', 13) + ' Повторить</button></div>').join('');
  const remind = CH.kind === 'silent' && typeof dueChats === 'function' && dueChats().length ? '<button type="button" class="ah-btn outline" data-ah-action="remind">' + icon('clock', 14) + '<span>Напомнить молчащим на hh · ' + dueChats().length + '</span></button>' : '';
  const rows = list.length ? list.map(chatRowHtml).join('') : '<div class="ah-empty"><span class="ah-empty-art">' + icon('chat', 30) + '</span><b>' + (CH.items.length ? 'Здесь пусто' : 'Переписок пока нет') + '</b><p>' + (CH.items.length ? 'Смените фильтр.' : 'Когда работодатель напишет на hh или в Telegram, диалог появится здесь.') + '</p></div>';
  return tools + kchips +
    errs + remind + '<div class="ah-chat-list" id="ahChatList">' + rows + '</div>' +
    (CH.loading ? '<div class="ah-more"><span class="ah-live"><i></i>загружаю ещё…</span></div>' : '');
}

// «Нужно действие» — один фильтр списка, без отдельного окна: колокольчик и значок раздела ведут сюда
export function openNeed() {
  if (typeof show === 'function') show('stats');
  CH.kind = 'need';
  renderChats();
  const list = document.getElementById('ahChatList');
  if (list) list.scrollTop = 0;
  if (!CH.loaded && !CH.loading) loadChats();
}

export function chatsHtml() {
  return '<div class="ah-chats" id="ahChats">' + chatsListHtml() + '</div>';
}

export function renderChats() {
  const box = document.getElementById('ahChats');
  if (box) {
    const onPlat = document.activeElement?.id === 'ahChatPlat';
    // список обновляется сам: курсор в поиске остаётся на месте
    const q = document.activeElement?.id === 'ahChatQ' ? document.activeElement.selectionStart : -1;
    box.classList.toggle('is-live', !!box.querySelector('.ah-chat-item'));
    box.innerHTML = chatsListHtml();
    if (q >= 0) { const f = document.getElementById('ahChatQ'); f?.focus({ preventScroll: true }); f?.setSelectionRange(q, q); }
    if (onPlat) document.getElementById('ahChatPlat')?.focus({ preventScroll: true });
    markOpenRow();
  }
  paintAct(false);
}

export function initChats() {
  if (!CH.loaded && !CH.loading) loadChats();
}

export function chatByKey(key) {
  const i = key.indexOf(':');
  return CH.items.find(c => c.platform === key.slice(0, i) && String(c.id) === key.slice(i + 1));
}

// ── правый клик по чату: удалить из приложения (и закрыть, если открыт) ──
let ctxMenu = null;
export function closeChatMenu() { if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; } }

export function openChatMenu(ev, c) {
  ev.preventDefault();
  closeChatMenu();
  const menu = document.createElement('div');
  menu.className = 'ah-ctx';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = '<button type="button" class="ah-ctx-item danger" role="menuitem" data-ah-chat-del="' + esc(c.platform + ':' + c.id) + '">' + icon('trash', 15) + '<span>Удалить чат</span></button>';
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(ev.clientX, innerWidth - r.width - 10)) + 'px';
  menu.style.top = Math.max(8, Math.min(ev.clientY, innerHeight - r.height - 10)) + 'px';
  ctxMenu = menu;
}

export async function deleteChat(key) {
  closeChatMenu();
  const c = chatByKey(key);
  if (!c) return;
  try {
    const r = await fetch('/api/chats/' + encodeURIComponent(c.platform) + '/' + encodeURIComponent(c.id) + (c.time ? '?time=' + encodeURIComponent(c.time) : ''), { method: 'DELETE', headers: { Accept: 'application/json' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail || 'Не удалось удалить чат');
    CH.items = CH.items.filter(x => !(x.platform === c.platform && String(x.id) === String(c.id)));
    if (CH.open === key) {
      if (document.getElementById('ahPane')?.querySelector('.ah-pane-in')) closePane();
      else if (typeof close === 'function') { close(); CH.open = ''; }
    }
    syncLive(); renderChats();
    toast('Чат удалён');
  } catch (e) { toast(e.message || 'Не удалось удалить чат'); }
}

document.addEventListener('click', e => { if (ctxMenu && !e.target.closest?.('.ah-ctx')) closeChatMenu(); });
document.addEventListener('contextmenu', e => { if (ctxMenu && !e.target.closest?.('.ah-ctx')) closeChatMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeChatMenu(); });
window.addEventListener('scroll', closeChatMenu, true);
window.addEventListener('blur', closeChatMenu);
window.addEventListener('resize', closeChatMenu);

export function chatForEntry(entry) {
  return CH.items.find(c => c.platform === entry.source && c.external_id && String(c.external_id) === String(entry.external_id));
}

export function bubble(m, c) {
  return '<div class="bw ' + (m.mine ? 'me' : '') + '"><div class="b ' + (m.mine ? 'me' : '') + '">' + esc(m.text) + '</div><div class="b-time">' +
    (m.mine ? (m.letter ? 'Ваш отклик · ' : '') : esc(m.who || c.company || c.title) + ' · ') + esc(chatTime(m.time)) + '</div></div>';
}
