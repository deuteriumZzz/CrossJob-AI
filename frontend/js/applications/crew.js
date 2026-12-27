/* Агенты выходят с новостями: персонаж выезжает из-за правого края, говорит в облачке и уходит.
   Механик — сбои (лимиты ИИ, ключи, сеть, браузер), Кейс — анкеты и чаты, Линк — LinkedIn, Сыщик — находки;
   кто принялся за дело, тоже скажет. На Главной работающие стоят тут же рядом (troupe.js) и гостю уступают место.
   На Главной выходит целиком, в других разделах выглядывает одним глазом и спрашивает, можно ли отвлечь.
   На экране один, остальные ждут; одинаковые новости складываются в одну со счётчиком. */

import { esc, icon } from './common.js';
import { BUDDY, buddy } from './buddy.js';
import { CH, chatTaskOf, loadChats } from './chat-data.js';
import { openNeed } from './chat-list.js';
import { openChat } from './chat-pane.js';
import { AG, NAV_GO } from './agent-branches.js';
import { FOUND, scoutSays } from './scout.js';
import { makeRoom } from './troupe.js';

const STAY = 30000, STAY_BUSY = 12000; // за спиной очередь — говорит короче
const QUIET = 10 * 60e3;               // о том же снова не раньше, дальше пауза удваивается
const MAX_WAIT = 4;
const POLL = 10000;
const ROLE = { fix: 'следит за системой', bot: 'анкеты и чаты', linkedin: 'анкеты LinkedIn', search: 'каналы и сайты', form: 'анкеты на сайтах', mail: 'письма HR' };

const heard = new Map(); // ключ новости → { at, shown, n }
const queue = [];
let cur = null;

/* ── сцена ── */

function stage() {
  let n = document.getElementById('crew');
  if (!n) {
    n = document.createElement('div');
    n.id = 'crew'; n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite');
    document.getElementById('toasts').before(n);
  }
  return n;
}

function shownRect(e) {
  if (!e || !e.isConnected) return null;
  const cs = getComputedStyle(e);
  if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < .05) return null;
  const r = e.getBoundingClientRect();
  return r.width > 1 && r.height > 1 ? r : null;
}

// поле ответа в чате, кнопки шторки и агент-рекрутёр не перекрываем: гость встаёт над ними
function lift(n) {
  const host = document.getElementById('rsChatHost');
  const obstacles = [...document.querySelectorAll('.ah-pane .ah-bot, .ov:last-child .ah-bot, .ov:last-child .sh-foot')];
  if (host && !host.hidden) {
    const sel = host.classList.contains('is-chat-open')
      ? '.rs-chat-panel.is-open .rs-chat-foot'
      : '.rs-agent-fab';
    obstacles.push(...host.querySelectorAll(sel));
  }
  const foot = obstacles.map(e => shownRect(e)?.top).filter(v => typeof v === 'number');
  const box = n.offsetParent ? n.offsetParent.getBoundingClientRect() : { bottom: innerHeight };
  const up = foot.length ? Math.max(0, box.bottom - Math.min(...foot) - 4) : 0;
  makeRoom(cur && !busy() ? cur.who : '', n.offsetWidth + 20); // место держим, пока гость не ушёл совсем
  n.style.setProperty('--lift', up + 'px');
  // обычные плашки — над облачком, а не поверх него
  document.getElementById('toasts').style.bottom = box.bottom - n.getBoundingClientRect().top + 10 + 'px';
}

window.crewLift = () => {
  const n = document.getElementById('crew');
  if (n && cur && !cur.gone && n.classList.contains('on')) lift(n);
};

// человек занят: открыт не главный экран или поверх него шторка
const busy = () => document.getElementById('home').hidden || !!document.querySelector('.ov:not(.out)');

function pose() {
  const n = stage(), peek = !cur.wide && busy();
  if (n.classList.contains('peek') === peek && n.dataset.key === cur.key) return;
  n.dataset.key = cur.key;
  n.classList.toggle('peek', peek);
  n.querySelector('.crew-top small').textContent = peek ? 'можно на минутку?' : ROLE[cur.who];
  n.querySelector('.crew-who').setAttribute('aria-label', peek ? 'Выслушать: ' + cur.title : cur.label || 'Понятно');
}

// позвали — выходит целиком и говорит до конца
function come() { cur.wide = true; cur.left = STAY; pose(); lift(stage()); }

function show(a) {
  cur = a; a.left = STAY; a.t = Date.now();
  const n = stage();
  n.className = 'w-' + a.who;
  n.innerHTML = '<div class="crew-say"><div class="crew-top"><span>' + esc(BUDDY[a.who]) + '</span><small>' + ROLE[a.who] + '</small>' +
    '<button type="button" class="crew-x" aria-label="Закрыть">' + '×' + '</button></div>' +
    '<b>' + esc(a.title) + '<i class="crew-n"></i></b>' + (a.text ? '<p>' + esc(a.text) + '</p>' : '') +
    (a.act ? '<button type="button" class="crew-go">' + esc(a.label) + ' ' + icon('arrow', 13) + '</button>' : '') + '</div>' +
    '<button type="button" class="crew-who">' + buddy(a.who, a.mood || 'oops') + '</button>';
  count(a);
  const go = () => { leave(); a.act?.(); };
  n.querySelector('.crew-x').onclick = e => { e.stopPropagation(); leave(); };
  n.querySelector('.crew-go')?.addEventListener('click', go);
  n.querySelector('.crew-who').onclick = () => n.classList.contains('peek') ? come() : go();
  n.querySelector('.crew-say').onclick = () => { if (n.classList.contains('peek')) come(); };
  delete n.dataset.key; pose();
  lift(n);
  n.classList.add('on');
}

function count(a) {
  const i = document.querySelector('#crew .crew-n');
  if (i) i.textContent = a.n > 1 ? '×' + a.n : '';
}

function leave() {
  if (!cur || cur.gone) return;
  cur.gone = true;
  const n = stage();
  n.classList.remove('on'); n.classList.add('off');
  setTimeout(() => { n.className = ''; n.innerHTML = ''; document.getElementById('toasts').style.bottom = ''; cur = null; next(); if (!cur) makeRoom('', 0); }, 1000);
}

function next() { while (queue.length && queue[0].away && !busy()) queue.shift(); if (!cur && queue.length && !document.hidden) show(queue.shift()); }

setInterval(() => {
  const now = Date.now();
  if (!cur) { next(); return; }
  const n = stage(), held = document.hidden || n.matches(':hover') || n.querySelector(':focus-visible');
  if (!held) cur.left -= now - cur.t; // навели мышь или свернули окно — время стоит
  cur.t = now;
  if (cur.away && !cur.wide && !busy()) { leave(); return; } // ушли на Главную — там он уже на сцене
  if (!cur.gone) pose();
  lift(n);
  if (cur.left <= 0 || (queue.length && STAY - cur.left > STAY_BUSY && !held)) leave();
}, 500);

/* who: fix | bot | linkedin; key — о чём новость (одинаковые не повторяем) */
export function announce(a) {
  const now = Date.now(), h = heard.get(a.key) || { at: 0, shown: 0, n: 0 };
  heard.set(a.key, h);
  if (a.echo && now - h.last < 2 * POLL) return; // тот же сбой уже пришёл с экрана поиска
  h.last = now; h.n++;
  const live = cur && !cur.gone && cur.key === a.key ? cur : queue.find(q => q.key === a.key);
  if (live) { live.n = h.n; if (live === cur) count(live); return; }
  if (h.shown && now - h.at < QUIET * 2 ** (h.shown - 1)) return;
  h.at = now; h.shown++;
  if (queue.length >= MAX_WAIT) {
    const old = queue.findIndex(q => q.who === 'fix'); // сбои подождут, анкеты важнее
    if (old < 0) return;
    queue.splice(old, 1);
  }
  queue.push({ ...a, n: h.n });
  next();
}

/* ── Механик: что сломалось — человеческими словами ── */

const settingsAi = () => { window.show('set'); setTimeout(() => window.CJSettingsHub?.openSection('ai'), 80); };
const NET = /([^;:→—()]+): (лимит запросов|ключ не принят|закончились деньги на счёте|не отвечает|ошибка \d+)/g;
const BROKEN = /лимит запросов|ключ не принят|закончились деньги|\((?:4|5)\d\d\)|ошибка [45]\d\d|(?:сет[иь]|модель|сервер|нейросеть) не ответил|failed to fetch|load failed|networkerror|нет (?:связи|сети)|перегружен|chrome (?:не|закрыл)|браузер завис|не удалось подключиться|не принял api-ключ|закончилась квота|страница площадки не загрузилась/i;

export function diagnose(raw, sure) {
  const msg = String(raw || '').replace(/<[^>]+>/g, '').trim();
  if (!sure && !BROKEN.test(msg)) return null;
  const nets = [...msg.matchAll(NET)].map(m => [m[1].trim(), m[2]]);
  const saved = (msg.match(/→ ответила (.+)$/) || [])[1], wait = (msg.match(/жду (\d+) с/) || [])[1];
  const after = saved ? 'Подхватила ' + saved + ', работа идёт.' : wait ? 'Жду ' + wait + ' с и пробую снова.' : '';
  const pick = re => [...new Set(nets.filter(n => re.test(n[1])).map(n => n[0]))].join(', ');
  const key = pick(/ключ/), money = pick(/деньги/), limit = pick(/лимит/), down = pick(/отвечает|ошибка/);
  const ai = { label: 'Открыть нейросети', act: settingsAi };
  if (key) return { key: 'key:' + key, title: key + ': ключ не подошёл', text: 'Вставьте новый ключ в настройках. ' + after, ...ai };
  if (money) return { key: 'money:' + money, title: money + ': деньги на счёте кончились', text: 'Пополните счёт или поставьте первой другую нейросеть. ' + after, ...ai };
  if (limit) return { key: 'limit:' + limit, title: limit + ': лимит запросов', text: after || 'Бесплатный лимит обычно возвращается через несколько минут. Попробую сам.', ...(saved || wait ? {} : ai) };
  if (down) return { key: 'down:' + down, title: down + ' не отвечает', text: after || 'Попробую ещё раз чуть позже.' };
  if (/failed to fetch|load failed|networkerror|нет (?:связи|сети)/i.test(msg)) return { key: 'net', title: 'Пропала связь', text: 'Проверьте интернет. Как только появится, продолжу.' };
  if (/Жду до \d\d:\d\d/.test(msg)) return { key: 'wait', title: 'Просят подождать', text: msg };
  return { key: 'raw:' + msg.slice(0, 60), title: 'Что-то заело', text: msg.length > 180 ? msg.slice(0, 177) + '…' : msg };
}

// true — это сбой, и о нём скажет Механик; иначе покажется обычная плашка
window.crewFix = (msg, where, echo) => {
  const d = diagnose(msg, !!where);
  if (!d) return false;
  announce({ who: 'fix', echo, ...d, ...(where ? { key: where + '|' + d.key, title: where + ': ' + d.title[0].toLowerCase() + d.title.slice(1) } : {}) });
  return true;
};

/* ── Кейс и Линк: новости из журнала агента ── */

async function toChat(e) {
  if (!CH.loaded) { try { await loadChats(); } catch (err) { /* откроем список */ } }
  const c = e.link && CH.items.find(x => (chatTaskOf(x) || {}).url === e.link);
  if (!c) { if (e.chat) openNeed(); else window.show('co'); return; } // анкета с сайта компании живёт в «Компаниях»
  window.show('stats'); setTimeout(() => openChat(c), 80);
}

const NEWS = [
  [/^LinkedIn: нужен ваш ответ/, (e, co) => ({ who: 'linkedin', title: co + ' спрашивает то, чего я не знаю', text: e.why, label: 'Ответить', act: () => ACT['link-open']() })],
  [/^LinkedIn: отсеял/, (e, co) => ({ who: 'linkedin', title: co + ': отклик не отправил', text: e.why })],
  [/^Нужна ваша помощь/, (e, co) => ({ who: 'bot', title: co + ' ждёт ваших ответов', text: 'Заполнил, что знал. Допишите остальное, и я отправлю анкету.', label: 'Открыть анкету' })],
  [/^Форма просит войти/, (e, co) => ({ who: 'bot', title: 'Анкета просит войти в аккаунт', text: co + ': войдите один раз, дальше я сам.', label: 'Открыть анкету' })],
  [/^Сайт показал капчу/, (e, co) => ({ who: 'bot', title: co + ': сайт показал капчу', text: 'Её проходите вы, остальное за мной.', label: 'Открыть анкету' })],
  [/^(Не узнал форму|Не увидел вопросов|Не смог отправить|Не отправил анкету)/, (e, co) => ({ who: 'bot', title: co + ': анкета не поддалась', text: e.why, label: 'Посмотреть' })],
  [/^Отсеял анкету/, (e, co) => ({ who: 'bot', title: co + ': похоже на мошенников', text: 'Анкета ' + e.why + '. Не заполнял и не отправлял.', label: 'Посмотреть' })],
  [/^Заполнил анкету/, (e, co) => ({ who: 'bot', mood: 'done', title: co + ': анкета готова', text: 'Проверьте ответы и нажмите «Отправить».', label: 'Проверить' })],
  [/^Отправил анкету/, (e, co) => ({ who: 'bot', mood: 'done', title: co + ': анкета отправлена', text: 'Всё заполнил и отправил сам.', label: 'Посмотреть' })],
];

export function news(e) {
  const hit = NEWS.find(([re]) => re.test(e.text));
  if (!hit) return null;
  const co = e.text.split(' · ').slice(1).join(' · ').trim() || 'Анкета';
  const a = hit[1](e, co);
  if (a.label && !a.act) a.act = () => toChat(e);
  return { key: a.who + '|' + a.title, ...a };
}

// начал работать или что-то нашёл: на Главной это видно на сцене, в других разделах — выглянет и скажет
export function announceWork(was, fresh) {
  if (!was.length) return;
  const home = !busy();
  if (fresh.length && !(home && AG.branches.some(b => b.key === 'search' && b.state === 'on'))) {
    const x = fresh[0], more = fresh.length - 1;
    announce({ key: 'found:' + x.link, who: 'search', mood: 'done', title: FOUND[x.kind] + ': ' + x.name, text: [x.about, more ? 'и ещё находок: ' + more : ''].filter(Boolean).join(', '), label: 'Посмотреть', act: () => ACT.scout() });
  }
  if (home) return;
  AG.branches.forEach(b => {
    const old = was.find(x => x.key === b.key);
    if (b.state !== 'on' || !old || old.state === 'on' || queue.length > 1) return; // очередь: новости важнее
    const say = b.key === 'search' ? scoutSays(b) : [b.text, ''];
    announce({ away: true, key: 'work:' + b.key, who: b.key, mood: b.key === 'bot' ? 'think' : 'work', title: say[0], text: say[1], label: NAV_GO[b.key][0], act: NAV_GO[b.key][1] });
  });
}

let since = Date.now() * 1000; // о том, что было до открытия, не рассказываем
let alertsSince = Date.now() / 1000;
const get = async url => { const r = await fetch(url, { headers: { Accept: 'application/json' } }); return r.ok ? r.json() : null; };

async function listen() {
  try {
    const [j, al] = await Promise.all([get('/api/agent/journal?since=' + since), get('/api/agent/alerts?since=' + alertsSince)]);
    for (const e of (j && j.events) || []) {
      since = Math.max(since, e.id);
      const a = news(e);
      const open = CH.cur && CH.cur.task && CH.cur.task.url === e.link && document.getElementById('ahFormBox')?.offsetParent;
      if (a && !open) announce(a); // эта анкета и так перед глазами
    }
    for (const x of (al && al.items) || []) {
      alertsSince = Math.max(alertsSince, x.at);
      window.crewFix(x.text, x.source && window.CJBrandLabel ? window.CJBrandLabel(x.source) : '', true);
    }
  } catch (e) { /* нет связи — об этом говорит экран «Нет связи с приложением» */ }
  setTimeout(listen, POLL);
}
window.addEventListener('cj:live-ready', listen, { once: true });
