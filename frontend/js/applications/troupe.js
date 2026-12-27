/* На Главной работающие агенты выходят справа снизу, как Кейс с новостью, и остаются, пока заняты.
   Один работает и рассказывает; двое и больше встают рядом и танцуют, каждый своё движение, поэтому
   танец зависит от состава. В других разделах их не видно, там выглядывают по одному (crew.js). */

import { REDUCE } from './common.js';
import { BUDDY, buddy, buddyMood } from './buddy.js';
import { AG, NAV_GO } from './agent-branches.js';
import { FOUND, loadScout, scoutSays } from './scout.js';

const BEAT = 1200; // длина такта в css — та же
const BRAG = 6000; // столько Сыщик хвастается находкой
let brag = null, next = 0;

function line(b) {
  if (b.key === 'search') return brag ? [FOUND[brag.kind], brag.name] : scoutSays(b);
  if (b.key === 'linkedin' && b.now) { const t = doingText(b.now); return [t.title, t.job]; }
  const [title, ...rest] = b.text.split(' · ');
  return [title, rest.join(' · ')];
}

const mood = b => b.key === 'search' && brag ? 'done' : buddyMood(b);

function stage() {
  let n = document.getElementById('troupe');
  if (!n) {
    n = document.createElement('section');
    n.id = 'troupe'; n.setAttribute('aria-label', 'Агенты за работой');
    document.getElementById('toasts').before(n);
    n.addEventListener('click', e => { const m = e.target.closest('[data-tr]'); if (m) NAV_GO[m.dataset.tr][1](); });
  }
  return n;
}

function memberHtml(b) {
  // такт общий: вошедший позже подхватывает танец с того же места
  return '<button type="button" class="tr-m n-' + b.key + '" data-tr="' + b.key + '" style="--sync:' + -Math.round(performance.now() % (BEAT * 2)) + 'ms">' +
    '<span class="tr-say"><i>' + BUDDY[b.key] + '</i><b></b><small></small></span><span class="tr-body">' + buddy(b.key, mood(b)) + '</span></button>';
}

function dress(m, b) {
  const [title, sub] = line(b), k = m.querySelector('.kase'), now = mood(b), say = m.querySelector('.tr-say');
  if (k.dataset.mood !== now) k.dataset.mood = now; // меняется только настроение — танец не сбивается
  if (say.dataset.t === title + sub) return;
  say.dataset.t = title + sub;
  say.children[1].textContent = title; say.lastChild.textContent = sub;
  m.setAttribute('aria-label', BUDDY[b.key] + ': ' + title + (sub ? ', ' + sub : ''));
}

/* ── перестроение: выходят по одному; новенький плечом двигает соседа, тот — следующего ── */

const MOVE = 1400, LEAP = 1000, LAG = 50, EASE = 'cubic-bezier(.35, 0, .3, 1)';
let moving = 0, timer = 0;

const at = m => { const r = m.querySelector('.tr-body').getBoundingClientRect(); return r.left + r.width / 2; };
// облачко шире персонажа: пока все двигаются, его убирают, чтобы не задеть соседа
const hush = (m, ms, from) => m.querySelector('.tr-say').animate([{ opacity: from ?? 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px)', offset: .16 }, { opacity: 0, transform: 'translateY(4px)', offset: .84 }, { opacity: 1, transform: 'none' }], { duration: ms });
const key = (offset, x, y, turn) => ({ offset, transform: 'translate(' + x + 'px, ' + y + 'px) rotate(' + turn + 'deg)' });

function walkIn(m, shift) {
  // спокойно въезжает с края на своё место, без раскачки
  const from = shift ? shift + 70 : 150;
  m.animate([key(0, from, 0, 0), key(.45, shift * .35, -3, 0), key(1, 0, 0, 0)], { duration: MOVE, easing: EASE });
  m.querySelector('.tr-say').animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: MOVE - 300, fill: 'backwards', easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

// n — который по счёту от новенького: место освобождается чуть позже
function shoved(m, x, n) {
  hush(m, MOVE + n * LAG);
  m.animate([key(0, x, 0, 0), key(.35, x * .7, 0, 0), key(1, 0, 0, 0)], { duration: MOVE - n * LAG, delay: n * LAG, fill: 'backwards', easing: EASE });
}

const slide = (m, x) => { hush(m, 700); m.animate([key(0, x, 0, 0), key(1, 0, 0, 0)], { duration: 520, easing: EASE }); };

// закончил: спокойно уходит за край, не перепрыгивая соседей
function walkOut(m, box) {
  const gap = box.getBoundingClientRect().right - m.getBoundingClientRect().right, far = gap + 180;
  delete m.dataset.tr; m.inert = true; m.classList.add('is-leaving');
  Object.assign(m.style, { position: 'absolute', right: gap + 'px', bottom: '0' });
  m.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(' + far + 'px)', opacity: 0 }], { duration: LEAP, easing: EASE }).finished.finally(() => m.remove());
}

function paint() {
  const box = stage(), cast = AG.branches.filter(b => b.state === 'on'), old = [...box.querySelectorAll('[data-tr]')];
  cast.forEach(b => { const m = old.find(x => x.dataset.tr === b.key); if (m) dress(m, b); });
  const gone = old.find(m => !cast.some(b => b.key === m.dataset.tr)), come = cast.find(b => !old.some(m => m.dataset.tr === b.key));
  if (!gone && !come) return;
  const wait = moving - Date.now();
  clearTimeout(timer);
  if (wait > 0) { timer = setTimeout(paint, wait); return; } // один уже перестраивается
  const calm = REDUCE || box.classList.contains('has-guest') || getComputedStyle(box).visibility === 'hidden';
  const from = calm ? [] : old.map(m => [m, at(m)]);
  let fresh = null;
  if (gone) { if (calm) gone.remove(); else walkOut(gone, box); }
  else { box.insertAdjacentHTML('beforeend', memberHtml(come)); fresh = box.lastChild; dress(fresh, come); }
  box.classList.toggle('is-party', box.querySelectorAll('[data-tr]').length > 1);
  if (calm) { paint(); return; }
  const stay = from.filter(([m]) => m !== gone).reverse().map(([m, x]) => [m, x - at(m)]);
  stay.forEach(([m, x], n) => { if (fresh) shoved(m, x, n); else if (Math.abs(x) > 1) slide(m, x); });
  if (fresh) walkIn(fresh, stay.length ? stay[0][1] : 0);
  moving = Date.now() + (fresh ? MOVE + stay.length * LAG : LEAP + 200);
  timer = setTimeout(paint, moving - Date.now()); // следующий выходит, когда этот встал
}

// вызывается после каждого обновления агентов; возвращает новые компании и каналы
export async function troupe() {
  const on = AG.branches.some(b => b.key === 'search' && b.state === 'on');
  let fresh = [];
  if (!document.hidden && Date.now() >= next) {
    next = Date.now() + (on ? 3000 : 30000);
    try { fresh = await loadScout(); } catch (e) { /* без сервера сцена остаётся как есть */ }
    if (fresh.length) { brag = fresh[0]; setTimeout(() => { brag = null; paint(); }, BRAG); }
  }
  paint();
  return fresh;
}

// пришёл гость с новостью: остальные сдвигаются влево; кто вышел говорить, рядом с собой не стоит
export function makeRoom(who, width) {
  const box = stage(), sig = who + width;
  if ((box.dataset.sig || '0') === (who ? sig : '0')) { box.querySelectorAll('.tr-m').forEach(m => m.classList.toggle('is-away', !!who && m.dataset.tr === who)); return; }
  const from = [...box.querySelectorAll('[data-tr]')].map(m => [m, at(m), m.querySelector('.tr-body').offsetWidth]);
  box.dataset.sig = who ? sig : '0';
  box.classList.toggle('has-guest', !!who);
  box.style.setProperty('--guest', width + 'px');
  from.forEach(([m]) => m.classList.toggle('is-away', !!who && m.dataset.tr === who));
  if (!REDUCE) from.forEach(([m, x, w]) => {
    if (!x || m.classList.contains('is-away')) return;
    const dx = x - at(m), size = w / m.querySelector('.tr-body').offsetWidth;
    if (!who) hush(m, 700, 0);
    m.animate([{ transform: 'translateX(' + dx + 'px) scale(' + size + ')' }, { transform: 'none' }], { duration: 480, easing: EASE });
  });
}
