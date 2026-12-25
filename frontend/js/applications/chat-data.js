/* Переписка: загрузка, статусы и задачи по чатам. */

import { loadAgent } from './agent-feed.js';
import { renderChats } from './chat-list.js';
import { paintAct } from './activity.js';
import { takeFormSettings } from './kase-settings.js';
import { toast } from './toast.js';

// Диалоги с /api/chats в одном формате; у каждой площадки свой адаптер на
// сервере. Здесь только список, фильтры и один чат-лист.
export const CH = { items: [], next: '', loading: false, loaded: false, errors: {}, platforms: [], platform: 'all', kind: 'all', q: '', forms: {}, formsRunning: false, formRun: '', act: {}, cur: null };

// вкладка Настроек для «Подключить» (settings/platform-catalog.js)
export const SETTINGS_TAB = { headhunter: 'hh', telegram: 'telegram', habr_career: 'habr', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };

// категории Переписки: чей ход и чем кончилось. Фильтр по предикату — приглашение может быть и «Нужно действие»
export const CHAT_KINDS = [
  ['all', 'Все', () => true],
  ['need', 'Нужно действие', c => chatKind(c) === 'need'],
  ['invited', 'Приглашения', c => c.state === 'invited' || c.state === 'hired'],
  ['sent', 'Анкеты отправлены', c => formSent(c)],
  ['wrote', 'Ответили', c => chatKind(c) === 'wrote'],
  ['silent', 'Ждём ответа', c => chatKind(c) === 'silent'],
  ['discard', 'Отказы', c => chatKind(c) === 'discard']
];

export function kindPred(k) { return (CHAT_KINDS.find(x => x[0] === k) || CHAT_KINDS[0])[2]; }

// одна метка статуса на диалог — в строке списка и в шапке чата
export function chatStatus(c) {
  const days = c.time ? Math.floor((Date.now() - new Date(c.time)) / 864e5) : 0;
  if (c.state === 'hired') return { cls: 'offer', label: 'Приняли', note: 'Работодатель отметил, что вас приняли' };
  if (c.state === 'rejected') return { cls: 'rejected', label: 'Отказ', note: 'Работодатель отказал' };
  if (formSent(c)) return { cls: 'replied', label: 'Анкета отправлена', note: 'Анкета ушла — ждём ответа работодателя', url: (chatTaskOf(c) || {}).url };
  if (formScam(c)) return { cls: 'rejected', label: 'Похоже на мошенников', note: 'Анкета просит документы — Кейс её не заполнял' };
  if (c.state === 'invited') return { cls: 'invitation', label: c.state_label === 'собеседование' ? 'Собеседование' : 'Приглашение', note: 'Работодатель пригласил. Договоритесь о времени' };
  const task = chatTaskOf(c), fs = task ? formStateOf(task) : '';
  if (fs === 'check') return { cls: 'test', label: 'Анкета заполнена', note: 'проверьте и отправьте', url: task.url };
  if (fs === 'fill' || (fs === 'queued' && CH.formsRunning)) return { cls: 'test', label: 'Кейс заполняет', note: 'анкета на ' + new URL(task.url).host, url: task.url };
  if (task) return { cls: 'test', label: task.label, note: task.note, url: task.url };
  if (c.unread) return { cls: 'sent', label: 'Новое', note: '' };
  if (chatKind(c) === 'wrote') return { cls: 'replied', label: 'Ответили', note: '' };
  return { cls: 'wait', label: days > 0 ? 'Ждём · ' + days + ' дн.' : 'Ждём ответа', note: '' };
}

// L1: задача из письма работодателя — анкета по ссылке или «напишите в Telegram»
export function chatTaskOf(c) {
  if (c.mine || !c.last || c.state === 'rejected') return null;
  const link = (c.last.match(/https:\/\/(?!hh\.ru)[^\s)<>"]+[^\s)<>".,;]/) || [])[0];
  if (link && (!URL.canParse || URL.canParse(link))) return { label: 'Анкета', note: 'заполнить на ' + new URL(link).host, url: link };
  const nick = (c.last.match(/(?:t\.me\/|(?<![\w.])@)([A-Za-z]\w{4,})/) || [])[1];
  if (nick && c.platform !== 'telegram') return { label: 'Написать', note: 'написать в Telegram @' + nick, url: 'https://t.me/' + nick };
  return null;
}

// состояние анкеты из письма: отправленная (вами или агентом) дел больше не требует
export function formStateOf(task) { const f = task && CH.forms && CH.forms[task.url]; return CH.formRun === (task && task.url) ? 'fill' : f ? f.state || '' : ''; }

// анкета из этого чата ушла, и работодатель после неё ещё не писал
function formSent(c) {
  const task = chatTaskOf(c);
  if (task && formStateOf(task) === 'gone') return true;
  return !task && Object.values(CH.forms).some(f => f.state === 'gone' && f.chat_id === String(c.id) && new Date(f.at) >= new Date(c.time));
}

// просят паспорт, СНИЛС или карту: Кейс такую анкету отсеял, действий не ждём
function formScam(c) { const f = CH.forms[(chatTaskOf(c) || {}).url] || {}; return f.state === 'fail' && /мошенник/.test(f.note || ''); }

function chatKind(c) {
  if (c.state === 'rejected' || formScam(c)) return 'discard';
  if (formSent(c)) return 'silent'; // своё сделали — ждём работодателя, даже если это собеседование
  if (chatTaskOf(c) || c.unread || c.state === 'invited') return 'need';
  if (c.mine || !c.last) return 'silent';
  return 'wrote';
}

// headhunter/chats.js («Напомнить») и значок на вкладке читают CHAT.items
export function syncLive() {
  try {
    if (typeof CHAT !== 'undefined') CHAT.items = CH.items.filter(c => c.raw).map(c => c.raw);
    if (typeof sideNeed === 'function') sideNeed();
  } catch (e) { /* headhunter/chats.js не загрузился */ }
  const n = CH.items.filter(c => chatKind(c) === 'need').length;
  const tab = document.querySelector('#tabs [data-tab="stats"]');
  const badge = tab && tab.querySelector('.tbadge');
  if (badge) { badge.textContent = n > 99 ? '99+' : n; badge.hidden = !n; }
  document.querySelectorAll('[data-need]').forEach(x => { x.textContent = n; x.hidden = !n; });
}

// анкеты агента: состояние каждой формы по ссылке (/api/forms)
const FORM_HOSTS = ['docs.google.com/forms', 'forms.gle', 'forms.yandex.ru'];

export function isAgentForm(url) { return FORM_HOSTS.some(h => url.includes(h)); }

export async function loadForms() {
  try {
    const r = await fetch('/api/forms', { headers: { Accept: 'application/json' } });
    if (!r.ok) return;
    const d = await r.json();
    const was = CH.forms;
    CH.forms = {};
    (d.items || []).forEach(f => { CH.forms[f.link] = f; });
    CH.formsRunning = !!d.running;
    CH.formsWatching = !!d.watching;
    takeFormSettings(d.settings);
    const sent = (d.items || []).filter(f => f.source === 'chat' && f.state === 'gone' && was[f.link] && was[f.link].state !== 'gone');
    if (sent.length) { sent.forEach(sentAway); paintAct(false); await new Promise(r => setTimeout(r, 700)); }
  } catch (e) { /* без доски анкет карточка просто ведёт по ссылке */ }
  syncLive(); // отправленная анкета уходит из «Нужно действие» — и счётчики вместе с ней
  renderChats();
  clearTimeout(CH.formsTimer);
  if (CH.formsRunning || CH.formsWatching) CH.formsTimer = setTimeout(loadForms, 2000); // агент заполняет или вы проверяете анкету в Chrome — следим
}
window.addEventListener('focus', () => { if (CH.formsWatching) loadForms(); }); // вернулись из Chrome — сразу показываем итог

// анкета ушла: строка чата уезжает из «Нужно действие»
function sentAway(f) {
  toast('Анкета отправлена · ' + (f.company || f.title || 'чат') + ' теперь в «Ждём ответа»');
  if (CH.kind !== 'need') return;
  document.querySelectorAll('#ahChatList [data-ah-chat]').forEach(n => { if (n.dataset.ahChat.endsWith(':' + f.chat_id)) n.closest('.ah-chat-item').classList.add('is-leaving'); });
}

// анкета — ход агента прямо в ленте чата (как у ChatGPT): строка раскрывается, внутри — настоящие шаги и ответы
export function actOf(link) { return CH.act[link] || (CH.act[link] = { open: false, steps: [], seenA: 0, seenS: 0, t0: 0 }); }

export function actState(task) {
  const f = CH.forms[task.url] || {};
  if (CH.formRun === task.url) return 'fill';
  if (f.state !== 'queued' && f.state !== 'fill') return f.state || 'new';
  return CH.formsRunning && f.source === 'chat' ? 'fill' : 'new'; // агент стоит — человек запускает кнопкой
}
// форма за входом в аккаунт: чей вход нужен
export function formLogin(task) { const f = CH.forms[task.url] || {}; return f.state === 'need' && /просит войти/.test(f.note || '') ? (task.url.includes('yandex') ? 'yandex' : 'google') : ''; }

// форма могла прийти не последним сообщением — ищем её во всей переписке
export function formInMessages(msgs) {
  for (const m of [...msgs].reverse()) {
    const url = m.mine ? '' : (String(m.text || '').match(/https:\/\/[^\s)<>"]+[^\s)<>".,;]/g) || []).find(isAgentForm);
    if (url && (!URL.canParse || URL.canParse(url))) return { label: 'Анкета', note: 'заполнить на ' + new URL(url).host, url: url };
  }
  return null;
}
export function actKey(task) { const f = CH.forms[task.url] || {}; return actState(task) + '|' + (f.note || '') + '|' + Object.keys(f.answers || {}).length + '|' + (CH.formsRunning ? 1 : 0); }

export async function loadChats() {
  if (CH.loading) return;
  CH.loading = true;
  renderChats();
  loadForms(); // сразу, а не после всех страниц: открытый чат должен знать, что с его анкетой
  try {
    let cursor = '', items = [], errors = {};
    for (let i = 0; i < 5; i++) {
      const r = await fetch('/api/chats' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const page = await r.json();
      items = items.concat(page.items || []);
      errors = Object.assign(errors, page.errors || {});
      if (page.platforms) CH.platforms = page.platforms;
      items.sort(byTime);
      cursor = page.next || '';
      Object.assign(CH, { items: items, next: cursor, errors: errors, loaded: true });
      syncLive();
      renderChats();
      if (!cursor) break;
    }
  } catch (e) {
    CH.errors = { all: e.message || 'нет связи' };
  }
  CH.loading = false;
  liveAt = Date.now();
  renderChats();
  loadAgent();
}

/* Живая переписка: первая страница диалогов раз в 20 секунд, пока открыто «Общение», и раз в 90 — иначе
   (для значка на вкладке). Площадка ответила ошибкой, например капчей hh, — пауза 5 минут. */
const byTime = (a, b) => new Date(b.time || 0) - new Date(a.time || 0);
const LIVE_FIELDS = ['last', 'time', 'unread', 'state'];
let liveAt = 0, polling = false;

export async function refreshChats() {
  const shown = !document.hidden && document.getElementById('stats')?.hidden === false;
  if (!CH.loaded || CH.loading || polling || Date.now() - liveAt < (shown ? 20000 : 90000)) return;
  polling = true;
  let pause = 0;
  try {
    const r = await fetch('/api/chats', { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const page = await r.json();
    const had = Object.keys(CH.errors).join(), now = Object.keys(page.errors || {}).join();
    if (now) pause = 300000;
    CH.errors = page.errors || {};
    if (mergeChats(page.items || []) || had !== now) { syncLive(); renderChats(); }
    if (shown && CH.refreshOpen) await CH.refreshOpen();
  } catch (e) { pause = 60000; /* приложение не ответило — список остаётся, спросим позже */ }
  loadForms(); // Кейс мог отправить анкету в фоне
  liveAt = Date.now() + pause;
  polling = false;
}

function mergeChats(fresh) {
  let changed = false;
  fresh.forEach(n => {
    const o = CH.items.find(c => c.platform === n.platform && c.id === n.id);
    if (!o) { CH.items.push(n); changed = true; return; }
    // открыли у нас — прочитано, даже если площадка ещё считает новым
    if (o.readTime && new Date(n.time) <= new Date(o.readTime)) n.unread = 0;
    if (LIVE_FIELDS.some(k => o[k] !== n[k])) { Object.assign(o, n); changed = true; }
  });
  if (changed) CH.items.sort(byTime);
  return changed;
}
