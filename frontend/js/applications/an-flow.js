/* «Путь откликов»: письма летят с площадок в общий счётчик и дальше — к тому, чем закончились.
   Толщина потока = число откликов. Смена периода не перерисовывает сцену: потоки и числа перетекают в новые. */

import { REDUCE, brand, esc, icon, num, plural, sourceLabel } from './common.js';

const PER = { week: 'за неделю', month: 'за месяц', all: 'за всё время' };
const PREV = { week: 'на прошлой неделе', month: 'в прошлом месяце' };
const TINT = { headhunter: '#e5373f', linkedin: '#2f86de', habr_career: '#4fa8a4', getmatch: '#d9b92e', avito: '#8f6be8', geekjob: '#8d96a8', telegram: '#35a7e6' };
const OUT = [
  ['invited', 'Позвали дальше', '#00a888', 'собеседование, тест или оффер'],
  ['talk', 'Ответили', '#e76624', 'переписка идёт'],
  ['rejected', 'Отказали', '#d28e05', 'компания отказала'],
  ['seen', 'Открыли', '#338ced', 'посмотрели и пока молчат'],
  ['wait', 'Ждут ответа', '#8f98ab', 'просмотра пока не видно'],
];
const TOP = 6; // площадок по отдельности, остальные — одной строкой «Другие»
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

// шаги воронки вложены друг в друга (открыли ⊇ ответили ⊇ позвали), а исходы — нет: каждый отклик попадает в один
export function outcomes(d) {
  const n = k => (d.funnel.find(f => f.key === k) || {}).n || 0, rejected = d.kpi.rejected || 0;
  const v = { invited: n('invited'), talk: Math.max(0, n('replied') - n('invited') - rejected), rejected, seen: n('viewed') - n('replied'), wait: n('sent') - n('viewed') };
  return OUT.map(([key, label, color, hint]) => ({ key, label, color, hint, n: Math.max(0, v[key]) }));
}

function sources(d) {
  const all = d.platforms.filter(p => p.sent).map(p => ({ key: p.id, label: sourceLabel(p.id) || p.label, color: TINT[p.id] || '#8d96a8', n: p.sent, replied: p.replied }));
  if (all.length <= TOP + 1) return all;
  const rest = all.slice(TOP), sum = k => rest.reduce((s, p) => s + p[k], 0);
  return [...all.slice(0, TOP), { key: 'rest', label: 'Другие', color: '#8d96a8', n: sum('n'), replied: sum('replied') }];
}

export const flowHtml = () => '<section class="an-flow" aria-label="Путь откликов"><canvas aria-hidden="true"></canvas><div class="fl-nodes"></div>' +
  '<div class="fl-hub"><small>отклики</small><b class="mono">0</b><small class="fl-per"></small></div><p class="an-delta fl-delta"></p></section>';

export function mountFlow(root) {
  const cv = root.querySelector('canvas'), g = cv.getContext('2d'), wrap = root.querySelector('.fl-nodes');
  const hub = root.querySelector('.fl-hub'), big = hub.querySelector('b'), delta = root.querySelector('.fl-delta');
  const nodes = new Map(); // 'in:hh' → { el, side, color, cur, from, to, n }
  let data = null, sig = '', total = { cur: 0, from: 0, to: 0 }, t0 = 0, dur = 0, raf = 0, last = 0, hot = '', next = 0, seen = true, said = '';
  let W = 0, H = 0, R = 84, C = [0, 0], tall = false, ends = [0, 0];
  let mail = [], rings = [];

  const at = (u, v) => tall ? [v, u] : [u, v]; // u — вдоль потока, v — поперёк; на узком экране поток идёт сверху вниз
  const lerp = (a, b, k) => a + (b - a) * k;

  function place() {
    W = root.clientWidth; tall = W < 620;
    const src = sources(data), out = outcomes(data), sum = Math.max(1, data.kpi.sent);
    R = tall ? 66 : 84;
    const min = { in: tall ? 40 : 46, out: tall ? 60 : 56 }, len = tall ? W - 16 : 380;
    // места хватает всем: если толстый поток не помещается, все потоки становятся тоньше
    let span = tall ? 76 : 116, slots;
    const slot = (list, side) => list.map(x => Math.max(min[side], x.n / sum * span + 12));
    const add = a => a.reduce((s, x) => s + x, 0);
    for (; span > 20; span -= 6) { slots = { in: slot(src, 'in'), out: slot(out, 'out') }; if (add(slots.in) <= len && add(slots.out) <= len) break; }
    const cross = Math.max(len, add(slots.in), add(slots.out));
    H = tall ? 560 : cross + 24;
    root.style.height = H + 'px'; root.classList.toggle('is-tall', tall);
    C = tall ? [W / 2, 250] : [W * .48, H / 2];
    ends = tall ? [74, H - 92] : [188, W - 172];
    const left = new Set(nodes.keys());
    [['in', src], ['out', out]].forEach(([side, list]) => {
      const mid = tall ? W / 2 : H / 2, gap = (len - add(slots[side])) / (list.length || 1);
      let v = mid - len / 2, h = -list.reduce((s, x) => s + thick(x.n, sum, span), 0) / 2;
      list.forEach((x, i) => {
        const th = thick(x.n, sum, span), room = slots[side][i] + gap, id = side + ':' + x.key;
        const to = { v: v + room / 2, h: mid + h + th / 2, th, o: 1 };
        v += room; h += th; left.delete(id);
        let node = nodes.get(id);
        if (!node) nodes.set(id, node = { id, side, el: make(id, side, x), cur: { v: to.v, h: mid, th: 0, o: 0 } });
        node.from = { ...node.cur }; node.to = to; node.n = x.n; node.color = x.color;
        fill(node, x, sum);
      });
    });
    left.forEach(id => { const n = nodes.get(id); n.from = { ...n.cur }; n.to = { ...n.cur, th: 0, o: 0 }; n.n = 0; });
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    hub.style.cssText = 'left:' + C[0] + 'px;top:' + C[1] + 'px;width:' + R * 2 + 'px;height:' + R * 2 + 'px';
    delta.style.cssText = 'left:' + C[0] + 'px;top:' + (C[1] + R + 16) + 'px';
  }
  const thick = (n, sum, span) => n ? Math.max(2.5, n / sum * span) : 0;

  function make(id, side, x) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'fl-n fl-' + side; el.dataset.fl = id;
    el.innerHTML = side === 'in'
      ? '<i class="fl-logo">' + (brand(x.key, 20) || icon('layers', 17)) + '</i><span>' + esc(x.label) + '</span><b class="mono"></b>'
      : '<b class="mono"></b><span><i style="background:' + x.color + '"></i>' + esc(x.label) + '</span>';
    wrap.append(el);
    return el;
  }

  function fill(node, x, sum) {
    node.el.classList.toggle('is-zero', !x.n);
    node.el.dataset.tip = node.side === 'in'
      ? x.label + ': ' + plural(x.n, 'отклик', 'отклика', 'откликов') + ', ' + (x.replied ? 'ответили на ' + x.replied + ' (' + pct(x.replied, x.n) + '%)' : 'ответов пока нет')
      : x.label + ': ' + num(x.n) + ' из ' + num(data.kpi.sent) + (x.n ? ' (' + pct(x.n, sum) + '%)' : '') + ', ' + x.hint;
    node.el.setAttribute('aria-label', node.el.dataset.tip);
  }

  function update(d) {
    const s = JSON.stringify([d.period, d.kpi, d.funnel, d.platforms]);
    if (s === sig) return;
    sig = s; data = d;
    place();
    total = { cur: total.cur, from: total.cur, to: d.kpi.sent };
    hub.querySelector('.fl-per').textContent = PER[d.period];
    const diff = d.kpi.prev_sent == null ? null : d.kpi.sent - d.kpi.prev_sent;
    delta.className = 'an-delta fl-delta' + (diff > 0 ? ' up' : diff < 0 ? ' down' : '');
    said = diff == null ? '' : (diff ? (diff > 0 ? '↑ ' : '↓ ') + num(Math.abs(diff)) + (diff > 0 ? ' больше, чем ' : ' меньше, чем ') : 'столько же, сколько ') + PREV[d.period];
    delta.textContent = said;
    mail = mail.filter(m => nodes.get(m.id).n);
    t0 = performance.now(); dur = REDUCE ? 0 : 1200; next = 0;
    wake();
  }

  // точка на пути письма: от площадки к счётчику или от счётчика к исходу
  function point(node, t, off) {
    const c = node.cur, inn = node.side === 'in', axis = tall ? C[1] : C[0];
    const u0 = inn ? ends[0] : axis + R * .7, u1 = inn ? axis - R * .7 : ends[1], v0 = inn ? c.v : c.h, v1 = inn ? c.h : c.v;
    const k = 1 - t, a = k * k * k + 3 * k * k * t, um = (u0 + u1) / 2;
    return at(k * k * k * u0 + 3 * k * t * um + t * t * t * u1, a * v0 + (1 - a) * v1 + off * c.th);
  }

  function ribbon(node) {
    const c = node.cur; if (c.th < .2) return;
    const inn = node.side === 'in', axis = tall ? C[1] : C[0];
    const u0 = inn ? ends[0] : axis + R * .5, u1 = inn ? axis - R * .5 : ends[1], v0 = inn ? c.v : c.h, v1 = inn ? c.h : c.v, um = (u0 + u1) / 2, w = c.th / 2;
    const p = (u, v) => at(u, v), fade = g.createLinearGradient(...p(u0, 0), ...p(u1, 0));
    const dim = hot && hot !== node.id ? .3 : 1, far = Math.round(255 * .2 * dim), near = Math.round(255 * (hot === node.id ? .62 : .4) * dim);
    const hex = x => node.color + x.toString(16).padStart(2, '0');
    fade.addColorStop(0, hex(inn ? far : near)); fade.addColorStop(1, hex(inn ? near : far));
    g.fillStyle = fade; g.globalAlpha = c.o; g.beginPath();
    g.moveTo(...p(u0, v0 - w)); g.bezierCurveTo(...p(um, v0 - w), ...p(um, v1 - w), ...p(u1, v1 - w));
    g.lineTo(...p(u1, v1 + w)); g.bezierCurveTo(...p(um, v1 + w), ...p(um, v0 + w), ...p(u0, v0 + w));
    g.fill();
    // «причал» у площадки и у исхода
    const [x, y] = at(inn ? u0 : u1, inn ? v0 : v1); g.fillStyle = hex(Math.round(255 * dim));
    g.beginPath(); g.roundRect(x - (tall ? w : 1.5), y - (tall ? 1.5 : w), tall ? c.th : 3, tall ? 3 : c.th, 1.5); g.fill(); g.globalAlpha = 1;
  }

  function letter(m) {
    const node = nodes.get(m.id), [x, y] = point(node, m.t, m.off), [x2, y2] = point(node, Math.min(1, m.t + .02), m.off);
    const s = m.size, turn = tall ? 0 : Math.max(-.5, Math.min(.5, Math.atan2(y2 - y, x2 - x)));
    g.save(); g.translate(x, y); g.rotate(turn);
    g.globalAlpha = Math.min(1, m.t * 7, (1 - m.t) * 7) * (hot && hot !== m.id ? .25 : 1);
    g.fillStyle = node.color; g.beginPath(); g.roundRect(-s, -s * .7, s * 2, s * 1.4, 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(-s * .8, -s * .45); g.lineTo(0, s * .2); g.lineTo(s * .8, -s * .45); g.stroke();
    g.restore();
  }

  // крупные площадки шлют чаще, но и у маленьких письма видно: вес — корень из числа
  function pick(side) {
    const list = [...nodes.values()].filter(n => n.side === side && n.n), w = list.map(n => Math.sqrt(n.n));
    let r = Math.random() * w.reduce((s, x) => s + x, 0);
    return list.find((n, i) => (r -= w[i]) <= 0) || list[0];
  }
  function send(side) {
    const node = pick(side);
    if (node) mail.push({ id: node.id, side, t: 0, off: (Math.random() - .5) * Math.min(.8, node.to.th / 30), size: 4.6 + Math.random() * 1.2, sp: .3 + Math.random() * .12 });
  }

  function frame(now) {
    raf = 0;
    if (!root.isConnected || !seen || document.hidden) return;
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    const k = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 4);
    nodes.forEach((n, id) => {
      Object.keys(n.to).forEach(x => { n.cur[x] = lerp(n.from[x], n.to[x], e); });
      const [x, y] = at(0, n.cur.v);
      n.el.style.transform = tall ? 'translate(' + x + 'px,0) translateX(-50%)' : 'translate(0,' + y + 'px) translateY(-50%)';
      n.el.style.opacity = n.cur.o;
      n.el.querySelector('b').textContent = num(Math.round(n.to.o ? n.n * e : 0));
      if (k === 1 && !n.to.o) { n.el.remove(); nodes.delete(id); mail = mail.filter(m => m.id !== id); }
    });
    total.cur = lerp(total.from, total.to, e); big.textContent = num(Math.round(total.cur));
    g.clearRect(0, 0, W, H);
    nodes.forEach(ribbon);
    if (!REDUCE) {
      next -= dt;
      if (next <= 0 && total.to && mail.length < 20) { send('in'); next = k < 1 ? .12 : .55; }
      let came = 0;
      mail = mail.filter(m => {
        m.t += dt * m.sp;
        if (m.t < 1) return true;
        if (m.side === 'in') came++;
        return false;
      });
      if (came && rings.length < 2) rings.push(0);
      while (came--) send('out'); // долетело до счётчика — уходит к своему исходу
      mail.forEach(letter);
      rings = rings.map(r => r + dt * .9).filter(r => r < 1);
      rings.forEach(r => { g.strokeStyle = 'rgba(120,150,190,' + (.28 * (1 - r)).toFixed(3) + ')'; g.lineWidth = 1.4; g.beginPath(); g.arc(C[0], C[1], R + 3 + r * 20, 0, 7); g.stroke(); });
    }
    if (!REDUCE || k < 1) wake();
  }
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }

  // под курсором или фокусом горит один поток; подсказку показывает общая [data-tip]
  const lit = e => {
    const el = e.target.closest && e.target.closest('.fl-n');
    hot = el ? el.dataset.fl : '';
    delta.textContent = tall && el ? el.dataset.tip : said;
    wrap.querySelectorAll('.fl-n').forEach(n => n.classList.toggle('on', n === el));
    wake();
  };
  root.addEventListener('pointerover', lit); root.addEventListener('pointerleave', lit);
  root.addEventListener('focusin', lit); root.addEventListener('focusout', lit);
  new ResizeObserver(() => { if (data && root.clientWidth && root.clientWidth !== W) { place(); dur = 0; wake(); } }).observe(root);
  new IntersectionObserver(([x]) => { seen = x.isIntersecting; if (seen) { last = 0; wake(); } }).observe(root);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = 0; wake(); } });
  return { update };
}
