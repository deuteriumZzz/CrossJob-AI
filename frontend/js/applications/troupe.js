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

const MOVE = 1900, LEAP = 1200, LAG = 60, EASE = 'cubic-bezier(.35, 0, .3, 1)';
let moving = 0, timer = 0;

const at = m => { const r = m.querySelector('.tr-body').getBoundingClientRect(); return r.left + r.width / 2; };
// облачко шире персонажа: пока все двигаются, его убирают, чтобы не задеть соседа
const hush = (m, ms, from) => m.querySelector('.tr-say').animate([{ opacity: from ?? 1, transform: 'none' }, { opacity: 0, transform: 'scale(.7)', offset: 120 / ms }, { opacity: 0, transform: 'scale(.7)', offset: 1 - 200 / ms }, { opacity: 1, transform: 'none' }], { duration: ms });
const key = (offset, x, y, turn) => ({ offset, transform: 'translate(' + x + 'px, ' + y + 'px) rotate(' + turn + 'deg)' });

function walkIn(m, shift) {
  // стоит вплотную к соседу, почти весь за краем; дальше держит дистанцию в свой рост, пока сосед отъезжает
  const room = Math.max(0, shift - m.querySelector('.tr-body').offsetWidth * 1.2), by = k => Math.max(0, shift * k - room);
  m.animate(shift
    ? [key(0, shift + 60, 0, 0), key(.14, by(1), 0, -8), key(.2, by(1) + 14, 0, 7), key(.32, by(.8), 0, -8), key(.4, by(.8) + 12, 0, 7), key(.62, by(.25), 0, -8), key(.76, 0, -12, 5), key(1, 0, 0, 0)]
    : [key(0, 170, 0, 0), key(.18, 95, 0, -12), key(.42, 95, 0, -12), key(.58, 60, -10, 6), key(.74, 28, 0, -5), key(.88, 6, -9, 4), key(1, 0, 0, 0)], { duration: MOVE, easing: EASE });
  m.querySelector('.tr-say').animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: MOVE - 250, fill: 'backwards', easing: 'cubic-bezier(.3, 1.5, .5, 1)' });
}

// n — который по счёту от новенького: толчок доходит до него позже
function shoved(m, x, n) {
  hush(m, MOVE + n * LAG);
  m.animate([key(0, x, 0, 0), key(.16, x, 0, 0), key(.32, x * .8, 0, -13), key(.4, x * .8, 0, 5), key(.62, x * .25, -5, -15), key(.78, -12, 0, 8), key(.9, 4, 0, -3), key(1, 0, 0, 0)], { duration: MOVE, delay: n * LAG, fill: 'backwards', easing: EASE });
}

const slide = (m, x) => { hush(m, LEAP + 900); m.animate([key(0, x, 0, 0), key(.1, x, 0, 0), key(.6, x * .4, -8, x < 0 ? 6 : -6), key(1, 0, 0, 0)], { duration: 900, delay: LEAP, fill: 'backwards', easing: EASE }); };

// закончил: чехардой через тех, кто стоит между ним и краем, они приседают
function walkOut(m, box, right) {
  const gap = box.getBoundingClientRect().right - m.getBoundingClientRect().right, far = gap + 200;
  delete m.dataset.tr; m.inert = true; m.classList.add('is-leaving');
  Object.assign(m.style, { position: 'absolute', right: gap + 'px', bottom: '0' });
  const top = -152; // выше голов вместе с их танцем
  m.animate(right.length ? [key(0, 0, 0, 0), key(.14, 0, 5, -9), key(.36, 14, top, -4), key(.82, far * .85, top, 14), key(1, far, top, 24)]
    : [key(0, 0, 0, 0), key(.2, 0, 4, -9), key(.5, far * .4, -14, 7), key(1, far, 0, 14)], { duration: LEAP, easing: 'linear' }).finished.finally(() => m.remove());
  right.forEach((r, i) => {
    const passes = LEAP * (.4 + .4 * (i + 1) / (right.length + 1));
    r.querySelector('.tr-body').animate([{ transform: 'none' }, { transform: 'scale(1.12, .7)' }, { transform: 'none' }], { duration: 420, delay: passes - 210 });
    hush(r, LEAP + 900);
  });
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
  if (gone) { if (calm) gone.remove(); else walkOut(gone, box, old.slice(old.indexOf(gone) + 1)); }
  else { box.insertAdjacentHTML('beforeend', memberHtml(come)); fresh = box.lastChild; dress(fresh, come); }
  box.classList.toggle('is-party', box.querySelectorAll('[data-tr]').length > 1);
  if (calm) { paint(); return; }
  const stay = from.filter(([m]) => m !== gone).reverse().map(([m, x]) => [m, x - at(m)]);
  stay.forEach(([m, x], n) => { if (fresh) shoved(m, x, n); else if (Math.abs(x) > 1) slide(m, x); });
  if (fresh) walkIn(fresh, stay.length ? stay[0][1] : 0);
  moving = Date.now() + (fresh ? MOVE + stay.length * LAG : LEAP + 900);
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
