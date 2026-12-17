// Сцена агента: человек у ночного окна читает светящуюся газету.
// Газета повёрнута к нему, мы видим её снаружи. Движение — спокойный неповторяющийся цикл:
// дыхание поднимает грудь, взгляд прыгает по строкам, правая рука перекидывает страницу.
// Состояние задаёт позу; части тела догоняют её волной (глаза → голова → корпус → руки).
// Корпус строится по гибкому позвоночнику, руки — двухзвенная IK с запястьем,
// газета — три листа в 3D (ближний, дальний и перелистываемый) из мягкой бумаги.
(function () {
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { sin, cos, PI, hypot, atan2, acos, min, max, abs, random, exp } = Math;
  const R = PI / 180, clamp = (x, a, b) => min(b, max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const wait = ms => new Promise(r => setTimeout(r, REDUCE ? 0 : ms));
  const f2 = p => p[0].toFixed(1) + ' ' + p[1].toFixed(1);
  // шум из несоизмеримых частот: покачивания никогда не повторяются точь-в-точь
  const nz = (t, s) => (sin(t + s) + .6 * sin(1.618 * t + 2.1 * s) + .3 * sin(2.718 * t + 3.3 * s)) / 1.9;
  const rotp = (p, o, a) => { const c = cos(a * R), s = sin(a * R), x = p[0] - o[0], y = p[1] - o[1]; return [o[0] + x * c - y * s, o[1] + x * s + y * c]; };
  const S = { st: 'pause', q: [], busy: false, sent: 0, cut: 0, steps: 0, envId: null, h: {}, tok: 0 };
  const emit = (n, ...a) => (S.h[n] || []).forEach(f => f(...a));
  const restart = (e, c) => { e.classList.remove(c); void e.getBoundingClientRect(); e.classList.add(c); };

  // ── поза: каждое значение — пружина (частота, демпфирование); глаза быстрые, как саккады ──
  const sp = (f, z = 1) => ({ x: 0, v: 0, t: 0, f, z });
  const K = {
    x0: sp(1.05), y0: sp(1.05), rot: sp(1.3, .7), yaw: sp(1.1), A: sp(1.1), flat: sp(1.05), sc: sp(1.1),
    lean: sp(.9, .85), bend: sp(1.1, .8), cx: sp(.8, .9), head: sp(1.6, .7), ex: sp(14), ey: sp(14), brow: sp(3, .6),
    nP: sp(1.8), nT: sp(1.8), nS: sp(1.5), nF: sp(3.2), fP: sp(1.6), fT: sp(1.6), fS: sp(1.4), glow: sp(1.1),
    leg: sp(.7, .9), nC: sp(1.4), nD: sp(1.5), cup: sp(.8, .9),
  };
  // газета: центр корешка, наклон, разворот к нам (yaw), угол раскрытия (A), «лежит на столе» (flat)
  // cx — насколько отъехал стул, lean — наклон всего корпуса от сиденья, bend — грудь относительно поясницы
  // near/far — к чему тянется рука: P газета, T стол, S сложены под головой; ex/ey — куда смотрит глаз
  // работа — откинулся на спинку и держит газету перед лицом; пауза — ссутулился над столом и смотрит в окно;
  // ночь — уснул на сложенных руках, как за партой
  const POSE = {
    run:   { x0: 204, y0: 166, rot: -8, yaw: 8, A: 140, flat: 1,  sc: 1.1,  cx: -24, lean: -20, bend: -2, head: 16,  ex: .3, ey: .3,  near: 'P', far: 'P', glow: 1 },
    pause: { cx: 0, x0: 252, y0: 233, rot: -2, yaw: 0, A: 0,   flat: .2, sc: .9,   lean: 8,   bend: 8,  head: -26, ex: .7, ey: -.9, near: 'T', far: 'T', glow: .2 },
    wait:  { cx: 0, x0: 250, y0: 233, rot: -1, yaw: 0, A: 0,   flat: .2, sc: .9,   lean: -3,  bend: 0,  head: -14, ex: .5, ey: -1,  near: 'T', far: 'T', glow: .22 },
    night: { cx: 0, x0: 252, y0: 233, rot: -1, yaw: 0, A: 0,   flat: .2, sc: .9,   lean: 14,  bend: 10, head: 56,  ex: 0,  ey: .5,  near: 'S', far: 'S', glow: .1 },
    limit: { cx: 0, x0: 250, y0: 233, rot: -2, yaw: 0, A: 0,   flat: .2, sc: .9,   lean: -6,  bend: -4, head: -4,  ex: .6, ey: -.4, near: 'T', far: 'T', glow: .18 },
  };
  const PAPER = ['x0', 'y0', 'rot', 'yaw', 'A', 'flat', 'sc'];
  function pose(st, snap) {
    const p = POSE[st], tok = ++S.tok;
    const put = keys => keys.forEach(k => { K[k].t = p[k]; if (snap) { K[k].x = p[k]; K[k].v = 0; } });
    const hands = () => ['P', 'T', 'S'].forEach(k => {
      K['n' + k].t = +(p.near === k); K['f' + k].t = +(p.far === k);
      if (snap) { K['n' + k].x = K['n' + k].t; K['f' + k].x = K['f' + k].t; }
      K.nC.t = K.nD.t = 0; if (snap) K.nC.x = K.nD.x = 0;
    });
    if (snap) { put([...PAPER, 'cx', 'lean', 'bend', 'head', 'ex', 'ey', 'glow']); hands(); return; }
    // волна: глаза → голова → корпус → руки; перед наклоном — короткий замах в обратную сторону
    const at = (ms, f) => setTimeout(() => tok === S.tok && f(), REDUCE ? 0 : ms);
    blink(); put(['ex', 'ey', 'glow']); K.brow.t = 0; K.cup.t = 0; K.leg.t = 0;
    at(st === 'wait' ? 520 : st === 'night' ? 650 : 110, () => put(['head'])); // капча: сперва глаза, потом голова; сон: сперва руки, потом голова
    K.lean.t = K.lean.x + (p.lean < K.lean.x ? 2.5 : -2.5);
    if (st === 'run') { // садится ровно → берёт газету со стола → поднимает → откидывается, отъезжая на стуле
      at(230, () => { K.lean.t = 0; K.bend.t = 2; });
      at(450, hands); at(850, () => put(PAPER)); at(1050, () => put(['lean', 'bend', 'cx']));
      at(1600, () => { K.leg.t = +(random() < .6); }); // устроившись, часто закидывает ногу на ногу
    } else { put(PAPER); at(230, () => put(['lean', 'bend', 'cx'])); at(st === 'night' ? 200 : 700, hands); } // кладёт газету, придвигается, отпускает
  }

  // ── фигура: пропорции сидящего взрослого (голова ≈ 38, плечо 50, предплечье 42, кисть 20; стол на y 236) ──
  const HIP = [130, 286], WAIST = [142, 240], NECK = [176, 183], SH_N = [169, 194], SH_F = [175, 191];
  const SPINE = [[128, 276], [142, 240], [158, 208], [173, 185]]; // таз, поясница, грудь, основание шеи
  const WB = [22, 15, 21, 8], WF = [20, 24, 27, 8];                 // толщина к спине и к груди
  const HEAD = 'M163.6 169.5C163.1 168.4 163 167.2 163 166C161 155 164 144 173 140C181 136 192 139 195.5 147C196.6 150 196.4 152.5 197.4 154.5C198.8 157 201 159 201.6 161C201 162.4 199.4 162.8 198.4 163C199 164.5 199.2 166 198.4 167C199 168.2 198.8 169.8 197.8 170.5C197.8 172.5 197.6 174.5 196 176C193.5 177.8 189.5 177.6 186.5 178C182 178.6 176.5 176.6 172 174.3C168.6 172.6 165.4 171.4 163.6 169.5Z';
  const JAW = [179, 170]; // сустав головы и шеи — под ухом
  const HO = [2, -1];   // голова чуть впереди плеч, не вжата в ворот
  const HAIR = 'M195 146.5C193 137 184 134.5 175 136C166 137.5 160.5 145 160.8 155C161 162 163 167 166 171C167.5 167 168.5 162 170.5 159C173 156 176.5 154.5 178 151C180 147.5 184 146 188 146.6C191 147 193.4 147.4 195 146.5Z';
  const THIGH = 'M112 272C114 260 130 257 150 258L206 261C216 262 222 269 221 277C220 285 214 291 204 291L122 292C112 292 109 283 112 272Z';
  const SHIN = 'M199 280C207 274 221 276 222 284L217 344H199Z', SHOE = 'M197 335H217C225 335 231 339 230 345H197Z';
  // кисть от запястья вдоль пальцев; большой палец со стороны читателя, пальцы обхватывают край
  const HAND = 'M-1 -4.6C3 -5.6 9 -5.8 13.5 -5C17.5 -4.3 20 -2.2 20 .6C20 3.4 17.6 5 14 5.1C9 5.3 3.5 5.2 -1 4.4Z';
  const FIST = 'M-1 -5C3 -6.4 7.5 -7 11 -6.4C14.6 -5.6 16 -3 16 .4C16 3.8 14.4 6 11 6.2C7.5 6.4 3.5 5.8 -1 4.8Z';
  const NUM = /-?\d*\.?\d+/g, HN = HAND.match(NUM).map(Number), FN = FIST.match(NUM).map(Number);
  const palm = t => { let i = 0; return HAND.replace(NUM, () => (HN[i] + (FN[i] - HN[i++]) * t).toFixed(2)); };
  const THUMB = 'M3 -4.4C5.5 -8.4 10 -10.4 13.2 -9.4C14.6 -9 14.2 -7.4 12.8 -6.9C10.6 -6.2 8.4 -5.2 6.8 -3.8Z';
  const KNK = 'M12.5 -1.8C15 -1.6 17.4 -1.1 19.2 -.3M12.5 1.6C15 1.8 17 2.3 18.6 3';
  const CLOCK = [316, 224], CUP = [268, 214];
  const ANG = { T: 6, S: 4 }; // куда смотрят пальцы на столе и под головой, градусы
  // сон за партой: локти упираются в стол под плечами, предплечья сложены вперёд (в ракурсе — короче),
  // голова лежит на них сверху; [локоть, запястье]
  const SLEEP_N = [[216, 231], [237, 228]], SLEEP_F = [[210, 227], [232, 224]];
  const knuck = (w, a) => [w[0] + 12 * cos(a * R), w[1] + 12 * sin(a * R)];

  const cr = (a, b, c, d, t) => [0, 1].map(i => .5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t));
  const crd = (a, b, c, d, t) => [0, 1].map(i => .5 * ((c[i] - a[i]) + 2 * (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t + 3 * (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t));
  function smooth(p) { // гладкая кривая через точки (Catmull-Rom → кубические Безье)
    let d = `M${f2(p[0])}`;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
      d += `C${f2([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${f2([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6])} ${f2(c)}`;
    }
    return d;
  }
  function torsoD(P, wf, lean) { // контур корпуса: спина и грудь по обе стороны изогнутого позвоночника
    const ext = [[2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]], ...P, [2 * P[3][0] - P[2][0], 2 * P[3][1] - P[2][1]]];
    const back = [], front = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < (i === 2 ? 5 : 4); j++) {
      const t = j / 4, [a, b, c, d] = ext.slice(i, i + 4), pt = cr(a, b, c, d, t), tg = crd(a, b, c, d, t), L = hypot(...tg) || 1;
      const nb = [tg[1] / L, -tg[0] / L], wb = lerp(WB[i], WB[i + 1], t), w2 = lerp(wf[i], wf[i + 1], t);
      back.push([pt[0] + nb[0] * wb, pt[1] + nb[1] * wb]); front.push([pt[0] - nb[0] * w2, pt[1] - nb[1] * w2]);
    }
    return smooth([[114, 291], ...back, ...front.reverse(), [148, 291]]) + 'Z';
  }
  function capsule(A, B, rA, rB) { // сегмент руки: сужается от одного сустава к другому
    const dx = B[0] - A[0], dy = B[1] - A[1], L = hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const p = (P, r, s) => f2([P[0] + nx * r * s, P[1] + ny * r * s]);
    return `M${p(A, rA, 1)}L${p(B, rB, 1)}A${rB} ${rB} 0 0 0 ${p(B, rB, -1)}L${p(A, rA, -1)}A${rA} ${rA} 0 0 0 ${p(A, rA, 1)}Z`;
  }

  // ── газета ──
  const PW = 46, PH = 68;
  const rnd = s => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const PG = {};
  function page(seed) { // внутренняя полоса: заголовок, иногда фото, строки с рваным краем
    if (PG[seed]) return PG[seed];
    const r = rnd(seed * 7919 + 13), b = r() < .55, tn = [];
    for (let v = -.23; v < .45; v += .062) tn.push(b && v < -.04 ? [.56, .92, v] : [.08, r() < .2 ? .4 + r() * .35 : .92, v]);
    return (PG[seed] = { m: [], th: [[.08, .5 + r() * .4, -.4], [.08, .3 + r() * .4, -.33]], tn, b: b ? [.08, .5, -.25, -.06] : null });
  }
  const COVER = { // первая полоса: шапка, заголовок, фото, колонки
    m: [[.08, .92, -.41]], th: [[.08, .86, -.29], [.08, .58, -.235]],
    tn: [[.08, .92, -.36], [.58, .92, -.16], [.58, .92, -.11], [.58, .82, -.06], [.58, .92, -.01],
      ...[.1, .16, .22, .28, .34, .4].map((v, i) => [.08, i % 3 === 2 ? .66 : .92, v])],
    b: [.08, .52, -.17, .03],
  };
  const BACK = { m: [], th: [[.08, .7, -.38]], tn: [-.3, -.22, -.14, -.06, .02, .1, .18, .26, .34].map(v => [.08, .92, v]), b: null };
  let PP = null; // проекция газеты на текущий кадр
  function proj(lx, ly, lz) {
    const f = 1 + lz * PP.sc / 230, px = lx * f * PP.sc, py = ly * f * PP.sc * PP.flat;
    return [PP.x0 + px * PP.c - py * PP.s, PP.y0 + px * PP.s + py * PP.c];
  }
  const dir = a => [-sin(a), cos(a)]; // направление листа в плоскости x/z: 0 — к нам, π/2 — к читателю
  function lpt(L, u, vf) {
    let a = L.a, bend = 0, lift = 0;
    if (L.turn) { // угол страницы ведёт, верх листа отстаёт и выгибается дугой
      const p = ease(clamp((L.ft - .13 * max(0, .1 - vf) / .6) / .87, 0, 1));
      a = lerp(L.a0, L.a1, p); bend = .45 * sin(PI * p); lift = 10 * sin(PI * p);
    }
    let x, z;
    if (!bend) { const d = dir(a); x = PW * u * d[0]; z = PW * u * d[1]; }
    else { const d1 = dir(a + bend), d2 = dir(a - bend), u1 = min(u, .5), u2 = max(u - .5, 0); x = PW * (u1 * d1[0] + u2 * d2[0]); z = PW * (u1 * d1[1] + u2 * d2[1]); }
    // газетная бумага мягкая: верхний внешний угол провисает
    return proj(x, vf * PH - lift * u + PP.dr * u * u * max(0, .1 - vf) / .6, z);
  }
  function leafD(L) {
    const q = (a, m, b) => `Q${f2([2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2])} ${f2(b)}`, p = (u, v) => lpt(L, u, v);
    const a = p(0, -.5), b = p(1, -.5), e = p(1, .5), d = p(0, .5);
    return `M${f2(a)}${q(a, p(.5, -.5), b)}${q(b, p(1, 0), e)}${q(e, p(.5, .5), d)}Z`;
  }
  function inkD(L, spec, mirror) {
    const u = t => mirror ? 1 - t : t;
    const line = ([t0, t1, v]) => `M${f2(lpt(L, u(t0), v))}L${f2(lpt(L, u((t0 + t1) / 2), v))}L${f2(lpt(L, u(t1), v))}`;
    let b = '';
    if (spec.b) { const [t0, t1, v0, v1] = spec.b; b = 'M' + [[t0, v0], [t1, v0], [t1, v1], [t0, v1]].map(([t, v]) => f2(lpt(L, u(t), v))).join('L') + 'Z'; }
    return { m: spec.m.map(line).join(''), h: spec.th.map(line).join(''), t: spec.tn.map(line).join(''), b };
  }

  // ── разметка ──
  const STARS = [[176, 76, 1], [204, 98, .8], [232, 72, 1.1], [262, 104, .7], [290, 80, .9], [300, 128, .7], [214, 136, .8],
    [250, 150, .6], [338, 74, .8], [376, 126, .9], [332, 150, .6], [384, 80, .7], [188, 120, .6], [274, 132, .7]];
  const star = ([x, y, r], i) => `<circle class="star" cx="${x}" cy="${y}" r="${r}" style="--tw:${2.4 + (i % 5) * .7}s;--td:${(i * .37) % 2}s"/>`;
  const spark = (x, y) => `<path class="star spark" d="M${x} ${y - 4}L${x + 1} ${y - 1}L${x + 4} ${y}L${x + 1} ${y + 1}L${x} ${y + 4}L${x - 1} ${y + 1}L${x - 4} ${y}L${x - 1} ${y - 1}Z"/>`;
  const leaf = n => `<g class="lf" data-l="${n}"><path class="pg"/><g class="ink"><path class="ink-b"/><path class="ink-m"/><path class="ink-h"/><path class="ink-t"/></g><path class="shade"/></g>`;
  const arm = n => `<path class="limb up ${n}"/><path class="limb fo ${n}"/><g class="hand ${n}"><path class="thumb" d="${THUMB}"/><path class="palm" d="${HAND}"/><path class="knk" d="${KNK}"/></g>`;
  const TICK = Array.from({ length: 61 }, (_, i) => i * 6).join(';');

  const SVG = `
<svg class="sc" data-s="pause" viewBox="0 0 408 340" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
 <defs>
  <linearGradient id="scSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="sk1"/><stop offset=".6" class="sk2"/><stop offset="1" class="sk3"/></linearGradient>
  <linearGradient id="scWall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#161a2c"/><stop offset="1" stop-color="#0a0c16"/></linearGradient>
  <linearGradient id="scOut" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="o1"/><stop offset="1" class="o2"/></linearGradient>
  <linearGradient id="scIn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="i1"/><stop offset="1" class="i2"/></linearGradient>
  <linearGradient id="scSkin" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="s0"/><stop offset=".55" class="s1"/><stop offset="1" class="s2"/></linearGradient>
  <linearGradient id="scSweat" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="w0"/><stop offset="1" class="w1"/></linearGradient>
  <radialGradient id="scGlow"><stop offset="0" stop-color="#ff5a44" stop-opacity=".6"/><stop offset=".5" stop-color="#ff5a44" stop-opacity=".16"/><stop offset="1" stop-color="#ff5a44" stop-opacity="0"/></radialGradient>
  <radialGradient id="scMoon"><stop offset="0" stop-color="#fff3df" stop-opacity=".45"/><stop offset="1" stop-color="#fff3df" stop-opacity="0"/></radialGradient>
  <radialGradient id="scVig" cx=".5" cy=".42" r=".78"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
  <filter id="scBlur" x="-40%" y="-20%" width="180%" height="140%"><feGaussianBlur stdDeviation="0"/></filter>
  <linearGradient id="scArmN" gradientUnits="userSpaceOnUse"><stop offset=".1" class="a0"/><stop offset=".65" class="a1"/></linearGradient>
  <linearGradient id="scRimN" gradientUnits="userSpaceOnUse"><stop offset=".15" class="r0" stop-opacity="0"/><stop offset=".6" class="r1"/></linearGradient>
  <clipPath id="scGlass"><rect x="162" y="62" width="228" height="138"/></clipPath>
  <clipPath id="scNear"><path/></clipPath>
 </defs>
 <rect width="408" height="340" fill="url(#scWall)"/>
 <ellipse class="wallglow" cx="232" cy="160" rx="200" ry="160" fill="url(#scGlow)"/>

 <rect class="frame" x="152" y="52" width="248" height="158" rx="3"/>
 <g clip-path="url(#scGlass)">
  <rect x="162" y="62" width="228" height="138" fill="url(#scSky)"/>
  <g class="stars">${STARS.map(star).join('')}${spark(196, 84)}${spark(370, 152)}</g>
  <path class="shoot" d="M262 70l-30 13" pathLength="1"/>
  <circle class="moonglow" cx="358" cy="96" r="26" fill="url(#scMoon)"/>
  <circle class="moon" cx="358" cy="96" r="9"/>
  <path class="cloud" d="M196 114c3-6 12-7 16-2c3-5 13-5 16 1c5-1 9 2 9 6h-48c0-3 3-5 7-5z"/>
  <path class="cloud c2" d="M300 136c3-5 10-6 13-2c3-4 11-4 13 1c4 0 7 2 7 5h-40c0-3 3-4 7-4z"/>
  <path class="town" d="M266 200V190L280 178H302L310 186V200ZM294 178V170H300V178Z"/>
  <path class="town" d="M322 200C324 188 334 186 340 190C344 180 358 182 360 190C368 186 382 188 390 196V200Z"/>
  <g class="lit"><rect x="284" y="188" width="4" height="4"/><rect x="296" y="190" width="4" height="4"/></g>
 </g>
 <path class="mull" d="M312 62H320V200H312Z"/>
 <rect class="inner" x="162" y="62" width="228" height="138"/>
 <rect class="sill" x="146" y="204" width="260" height="7" rx="1.5"/>
 <g class="plant" transform="translate(290 204)">
  <g class="pl-l"><path d="M0-11C-7-14-13-24-10-32C-4-28 0-20 0-11Z"/><path class="pl-2" d="M1-11C2-21 8-30 15-31C15-23 9-14 1-11Z"/><path d="M0-11C-1-20 1-30 4-36C7-28 5-18 0-11Z"/></g>
  <path class="pot" d="M-8-12H8L6 0H-6Z"/>
 </g>

 <g class="note" role="button" transform="translate(352 146) rotate(5)">
  <g class="note-i"><rect x="-17" y="-15" width="34" height="32" rx="1.5"/><text y="4" text-anchor="middle">капча</text><circle class="pin" cy="-12" r="2.4"/></g>
 </g>
 <g class="env" role="button" transform="translate(372 193)">
  <g class="env-i"><rect x="-17" y="-11" width="34" height="22" rx="2"/><path d="M-17-10L0 2L17-10"/><circle class="seal" cy="1" r="4"/></g>
 </g>

 <g class="chair"><path d="M98 188C92 228 93 266 100 294"/><path d="M88 293H172M100 297L92 340M164 297L172 340"/></g>
 <g class="table"><path class="leg" d="M206 243L200 340M398 243L404 340"/><rect x="192" y="236" width="230" height="7" rx="2"/><path class="tedge" d="M194 236.6H408"/></g>
 <ellipse class="spill" cy="237.5" rx="56" ry="5" fill="url(#scGlow)"/>

 <g class="arm far">${arm('far')}</g>
 <g transform="translate(1.5 -.3)"><path class="rim body"/><g class="chest"><path class="rim neck"/><g class="head"><path class="rim" d="${HEAD}"/><path class="rim" d="${HAIR}"/></g></g></g>
 <g class="pants"><path class="leg-f" d="${THIGH}"/><path class="leg-f" d="${SHIN}"/><path class="shoe" d="${SHOE}"/>
  <g class="leg"><path d="${THIGH}"/><g class="shin"><path d="${SHIN}"/><path class="shoe" d="${SHOE}"/></g></g></g>
 <path class="sweat body"/>
 <g class="chest">
  <path class="skin neck"/>
  <g class="head">
   <path class="skin" d="${HEAD}"/>
   <path class="ear" d="M174.5 156.5C178.5 155.5 180.5 159 180 162.5C179.6 165.5 177 167 174.6 166Z"/>
   <path class="hair" d="${HAIR}"/>
   <path class="brow" d="M189.8 152.2Q192.8 150.9 195.6 152"/>
   <ellipse class="eye" cx="192.5" cy="156" rx="1.25" ry="1.7"/>
   <path class="lid"/>
  </g>
  <path class="collar" d="M163.5 177.5C170 179 179 182.5 187.5 185C188.5 187.5 187.5 190 185.5 191C177 190 169 187.5 162.5 185.5C162 182.5 162.4 179.5 163.5 177.5Z"/>
 </g>
 <ellipse class="facelight" rx="34" ry="28" fill="url(#scGlow)"/>

 <ellipse class="pglow" rx="66" ry="72" fill="url(#scGlow)"/>
 <g class="paper"><g class="leaves">${leaf('far')}${leaf('turn')}${leaf('near')}</g><path class="tshadow" clip-path="url(#scNear)"/><path class="spine"/></g>

 <g transform="translate(${CLOCK})">
  <g class="clk">
   <path class="clk-leg" d="M-6 9L-8 12.5M6 9L8 12.5"/>
   <circle class="bell" cx="-6.5" cy="-9" r="3.6"/><circle class="bell" cx="6.5" cy="-9" r="3.6"/>
   <rect class="snz" x="-2.2" y="-15.4" width="4.4" height="3.2" rx="1"/>
   <circle class="face" r="10"/>
   <path class="hnd" d="M0 0V-5.6M0 0L4.2 1.6"/>
   <path class="sec" d="M0 1.8V-7.8"><animateTransform attributeName="transform" type="rotate" values="${TICK}" calcMode="discrete" dur="60s" repeatCount="indefinite"/></path>
   <circle class="pivot" r="1.1"/>
  </g>
  <g class="okc"><circle class="ok-b" r="20"/><circle class="ok-c" r="11"/><path class="ok-p" d="M-5 0L-1.3 3.8L5.4-3.8" pathLength="1"/></g>
 </g>
 <g class="ctr" transform="translate(330 236)"><rect y="-12" width="24" height="12" rx="2.5"/><text x="12" y="-3.4">000</text></g>
 <g class="cup" transform="translate(${CUP})">
  <g class="steam"><path d="M6-3c-5-7 5-10 0-18"/><path d="M14-5c-5-7 5-10 0-18"/></g>
  <path class="cup-h" d="M20 6h3a5 5 0 0 1 0 10h-3"/><path class="cup-b" d="M0 2H20V16A4 4 0 0 1 16 20H4A4 4 0 0 1 0 16Z"/>
 </g>
 <g class="pot" transform="translate(362 210)">
  <path d="M2 10C-6 10-6 22 1 21" class="pot-h"/><path d="M26 14L37 7L35 12L28 20Z"/><path d="M0 24C-2 12 4 6 14 6C24 6 30 12 28 24Z"/>
  <path d="M8 6C9 2 19 2 20 6Z"/><circle cx="14" cy="1.6" r="1.7"/>
 </g>

 <g class="arm near"><g class="rimg" transform="translate(1.5 -.3)"><path class="rims up"/><path class="rims fo"/></g>${arm('near')}</g>
 <g class="zzz"><text x="246" y="186">z</text><text x="256" y="174">z</text><text x="268" y="162">Z</text></g>
 <rect width="408" height="340" fill="url(#scVig)" pointer-events="none"/>
</svg>`;

  // ── кадр ──
  let svg, fx, E = {}, looping = false, last = 0, T = 0, G = null;
  const F = { on: false, t0: 0, dur: 600, a: 0, b: 0, prev: null }; // перелистывание
  const BL = { next: 2.5, t: -9, dbl: 0 };                           // моргание
  const BR = { ph: 0 };                                               // фаза дыхания
  const J = [];                                                       // затухающие толчки газеты
  const order = ['far', 'turn', 'near'];
  function blink() { BL.t = T; BL.dbl = random() < .2 ? T + .22 : 0; } // иногда моргает дважды
  function jolt(k, amp, f, d) { if (!REDUCE) J.push({ k, amp, f, d, t0: T }); }

  function step(s, dt) {
    if (REDUCE) { s.x = s.t; s.v = 0; return; }
    const w = 2 * PI * s.f;
    s.v += (-w * w * (s.x - s.t) - 2 * s.z * w * s.v) * dt;
    s.x += s.v * dt;
  }
  function ik(Sh, Tg, a, b) {
    const dx = Tg[0] - Sh[0], dy = Tg[1] - Sh[1], d = clamp(hypot(dx, dy), abs(a - b) + .5, a + b - .5);
    const base = atan2(dy, dx), ang = acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const El = [Sh[0] + a * cos(base + ang), Sh[1] + a * sin(base + ang)]; // локоть всегда вниз
    const fa = atan2(Tg[1] - El[1], Tg[0] - El[0]);
    return [El, [El[0] + b * cos(fa), El[1] + b * sin(fa)], fa];
  }
  function blend(pairs) { // смесь точек по весам + подъём руки по дуге на середине пути
    let sx = 0, sy = 0, sw = 0, mw = 0;
    for (const [w0, p] of pairs) { const w = max(0, w0); sx += w * p[0]; sy += w * p[1]; sw += w; mw = max(mw, w); }
    if (sw < 1e-3) return pairs[0][1];
    return [sx / sw, sy / sw - 26 * (1 - mw / sw)];
  }
  function angle(pairs) { let s = 0, w = 0; for (const [w0, a] of pairs) { const k = max(0, w0); s += k * a; w += k; } return (w ? s / w : 0) * R; }
  // руки, положенные на стол или под голову: локоть и запястье задаются прямо, предплечье в ракурсе.
  // pairs: [вес, [локоть, запястье]] → смесь точек и общий вес
  function pinOf(pairs) {
    let w = 0; const e = [0, 0], h = [0, 0];
    for (const [k0, [E, W]] of pairs) { const k = max(0, k0); w += k; e[0] += k * E[0]; e[1] += k * E[1]; h[0] += k * W[0]; h[1] += k * W[1]; }
    return w < 1e-3 ? null : [[e[0] / w, e[1] / w], [h[0] / w, h[1] / w], ease(min(1, w))];
  }
  // на столе: локоть у края чуть впереди плеча, предплечье наискосок по столу
  const onTable = (sh, k) => { const e = [sh[0] + clamp(Math.sqrt(max(0, 2500 - (230 - sh[1]) ** 2)), 18, 32) - k, 230 - k * .8]; return [e, [e[0] + 24, e[1] + 1]]; };
  function drawArm(g, sh, grip, want, r, hold, pn, fist) {
    const W = [grip[0] - 12 * cos(want), grip[1] - 12 * sin(want)];        // запястье; в точке хвата — костяшки
    let [El, H, fa] = ik(sh, W, 50, 42);
    if (pn) { const [pe, pw, k] = pn; El = [lerp(El[0], pe[0], k), lerp(El[1], pe[1], k)]; H = [lerp(H[0], pw[0], k), lerp(H[1], pw[1], k)]; fa = atan2(H[1] - El[1], H[0] - El[0]); }
    const ha = fa + clamp(((want - fa + PI * 3) % (PI * 2)) - PI, -.6, .6); // кисть гнётся в запястье, не больше ~35°
    const up = capsule(sh, El, r[0], r[1]), fo = capsule(El, H, r[1], r[2]);
    g.up.forEach(p => p.setAttribute('d', up)); g.fo.forEach(p => p.setAttribute('d', fo));
    (g.grad || []).forEach(e => { e.setAttribute('x1', sh[0]); e.setAttribute('y1', sh[1]); e.setAttribute('x2', El[0]); e.setAttribute('y2', El[1]); }); // плечо в цвет корпуса
    g.hand.setAttribute('transform', `translate(${f2(H)}) rotate(${(ha / R).toFixed(1)})`);
    g.thumb.style.opacity = (1 - clamp(max(hold, fist), 0, 1)).toFixed(2); // держит лист — большой палец по ту сторону
    const fk = Math.round(clamp(fist, 0, 1) * 20) / 20;
    if (fk !== g.fk) { g.fk = fk; g.palm.setAttribute('d', palm(fk)); g.knk.setAttribute('transform', `scale(${(1 - .2 * fk).toFixed(2)} 1)`); }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = min(.033, (now - last) / 1000 || 0); last = now; T += dt;
    if (document.hidden || !svg || !svg.isConnected || svg.closest('[hidden]')) return;
    for (let i = 0; i < 4; i++) for (const k in K) step(K[k], dt / 4); // мелкий шаг: жёсткие пружины глаз не разносит
    draw(now, dt);
    if (!REDUCE && S.idle && T > S.idle) idle();
  }

  function draw(now, dt) {
    const st = S.st, run = st === 'run', night = st === 'night', pause = st === 'pause';
    // толчки газеты: приземление страницы, встряхивание, отказ
    const jo = { y: 0, r: 0, a: 0 };
    for (let i = J.length; i--;) { const j = J[i], t = T - j.t0; if (t > j.d * 6) { J.splice(i, 1); continue; } jo[j.k] += j.amp * exp(-t / j.d) * sin(2 * PI * j.f * t); }

    // дыхание: темп плывёт; вдох поднимает грудь и плечи, а не растягивает всё тело
    BR.ph += dt * 2 * PI / (night ? 6.5 : pause ? 5 : 3.8) * (1 + .15 * nz(T * .2, 7));
    const br = sin(BR.ph) * (night ? 1.4 : 1);
    const lean = K.lean.x + .5 * nz(T * .45, 3), bend = K.bend.x + br * .6;
    const up = [.409 * br * .8, -.913 * br * .8].map(v => v * (1 - .75 * K.nS.x)); // во сне голова лежит на руках — дышит спина
    const ch0 = (p, k = 1) => rotp(rotp(p, WAIST, bend).map((v, i) => v + up[i] * k), HIP, lean);
    const off = K.cx.x, chest = (p, k) => { const q = ch0(p, k); return [q[0] + off, q[1]]; }; // с учётом стула
    const sx = `translate(${off.toFixed(2)} 0)`;
    E.seat.forEach(e => e.setAttribute('transform', sx));
    const P = [rotp(SPINE[0], HIP, lean), rotp(SPINE[1], HIP, lean), ch0(SPINE[2], .6), ch0(SPINE[3])];
    const torso = torsoD(P, [WF[0], WF[1], WF[2] + br * 1.1, WF[3]], lean);
    E.body.forEach(e => { e.setAttribute('d', torso); e.setAttribute('transform', sx); });
    const chT = `${sx} rotate(${lean.toFixed(2)} ${HIP}) translate(${up[0].toFixed(2)} ${up[1].toFixed(2)}) rotate(${bend.toFixed(2)} ${WAIST})`;
    E.chest.forEach(e => e.setAttribute('transform', chT));
    // шея держит взгляд, пока корпус ещё едет к новой позе
    const head = K.head.x - .7 * (K.lean.x - POSE[st].lean + K.bend.x - POSE[st].bend) + (run ? .5 * nz(T * 1.1, 1) : pause ? 2.2 * nz(T * .3, 2) : night ? .4 * sin(BR.ph) : .5 * nz(T * .6, 1));
    // шея всегда чуть наклонена вперёд и берёт треть поворота, остальное — кивок головы в суставе под ухом
    const hn = 5 + head * .3, hl = p => { const q = rotp(rotp(p, JAW, head - hn), NECK, hn); return [q[0] + HO[0], q[1] + HO[1]]; }; // точка головы → система груди
    const hr = `translate(${HO}) rotate(${hn.toFixed(2)} ${NECK}) rotate(${(head - hn).toFixed(2)} ${JAW})`;
    const hp = p => chest(hl(p)), nose = hp([201.6, 161]);                       // → сцена
    // шея не трубка: от затылка и из-под челюсти к вороту; затылок вогнут, горло чуть выпуклое,
    // поднял голову — горло тянется, а на затылке складка; опустил — наоборот
    const bow = (a, b, k) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = hypot(dx, dy) || 1; return [(a[0] + b[0]) / 2 - dy / L * k, (a[1] + b[1]) / 2 + dx / L * k]; };
    const Bb = [166, 182], Bf = [185.5, 189], Tb = hl([167, 171]), Tf = hl([186, 177]);
    const nd = `M${f2(Bb)}Q${f2(bow(Bb, Tb, 2.5))} ${f2(Tb)}L${f2(Tf)}Q${f2(bow(Tf, Bf, -1.5))} ${f2(Bf)}Z`;
    // нога на ногу: бедро поднимается на колено другой ноги, голень свисает и лениво покачивается
    const lg = K.leg.x;
    E.leg.setAttribute('transform', `rotate(${(-13 * lg).toFixed(2)} 124 276)`);
    E.shin.setAttribute('transform', `rotate(${(lg * (4 + 3 * sin(T * 1.4))).toFixed(2)} 209 279)`);
    E.head.forEach(e => e.setAttribute('transform', hr));
    E.neck.forEach(e => e.setAttribute('d', nd));

    // глаз: саккады по строкам, верхнее веко прикрывается при взгляде вниз, моргание (иногда двойное)
    if (T > BL.next) { blink(); BL.next = T + 2.2 + random() * 4; }
    if (BL.dbl && T > BL.dbl) { BL.t = T; BL.dbl = 0; }
    const bk = T - BL.t < .17 ? sin((T - BL.t) / .17 * PI) : 0;
    const open = night ? .06 : (1 - .32 * clamp(K.ey.x, 0, 1.2)) * (1 - .95 * bk);
    const ex = K.ex.x + (pause ? .35 * nz(T * .25, 8) : 0), ey = K.ey.x, lb = 157.7, ly = lb - 3.4 * open + ey;
    E.eye.setAttribute('transform', `translate(${ex.toFixed(2)} ${ey.toFixed(2)}) translate(192.5 ${lb}) scale(1 ${max(.04, open).toFixed(2)}) translate(-192.5 -${lb})`);
    E.lid.setAttribute('d', `M${(190.6 + ex).toFixed(2)} ${(ly + .3).toFixed(2)}Q${(192.5 + ex).toFixed(2)} ${(ly - .7).toFixed(2)} ${(194.3 + ex).toFixed(2)} ${(ly + .1).toFixed(2)}`);
    E.brow.setAttribute('transform', `translate(0 ${(K.brow.x * .5 - .4 * max(0, -ey)).toFixed(2)}) rotate(${(K.brow.x * 10).toFixed(1)} 189.8 152.2)`);

    // газета; когда правая рука отпускает край, левая держит одна — газета чуть кренится
    const nf = clamp(K.nF.x, 0, 1), sway = run ? 1 : .3;
    const rot = K.rot.x + jo.r + 2.4 * nf + sway * .8 * nz(T * .9, 4);
    PP = {
      x0: K.x0.x + .8 * nf + sway * .6 * nz(T * .7, 5), y0: K.y0.x + jo.y + sway * .9 * nz(T * .8, 6) + br * .5,
      c: cos(rot * R), s: sin(rot * R), flat: K.flat.x, sc: K.sc.x, dr: 5 * clamp((K.flat.x - .2) / .8, 0, 1),
    };
    const A = K.A.x + jo.a, aN = (K.yaw.x + 90 - A / 2) * R, aF = (K.yaw.x + 90 + A / 2) * R;
    const L = { near: { a: aN }, far: { a: aF } };
    let dip = 0;
    if (F.on) {
      const ft = clamp((now - F.t0) / F.dur, 0, 1);
      L.turn = { turn: 1, ft, a0: aN, a1: aF, a: lerp(aN, aF, ease(clamp((ft - .04) / .76, 0, 1))) };
      dip = sin(PI * ft);
      if (ft >= 1) F.on = false;
    }
    const faces = {
      near: { V: [COVER, 'pg-out'], R: [page(3), 'pg-in'] },
      far: { V: [page(5), 'pg-in'], R: [BACK, 'pg-out'] },
      turn: { V: [page(F.a), 'pg-in'], R: [page(F.b), 'pg-in'] },
    };
    for (const n of order) {
      const g = E.lf[n], lv = L[n];
      if (!lv) { g.el.style.display = 'none'; continue; }
      g.el.style.display = '';
      const d = leafD(lv), sn = sin(lv.a), face = sn >= 0 ? 'V' : 'R', [spec, cls] = faces[n][face];
      g.pg.setAttribute('d', d); g.sh.setAttribute('d', d);
      if (g.cls !== cls) { g.pg.setAttribute('class', 'pg ' + cls); g.cls = cls; }
      g.sh.style.opacity = ((1 - abs(sn)) * .6).toFixed(3);
      const vis = clamp((abs(sn) - .08) / .3, 0, 1);
      g.ink.style.opacity = vis.toFixed(2);
      if (vis > 0) { const k = inkD(lv, spec, face === 'V'); g.b.setAttribute('d', k.b); g.m.setAttribute('d', k.m); g.h.setAttribute('d', k.h); g.t.setAttribute('d', k.t); }
    }
    // порядок листов по глубине: что дальше от нас — рисуется раньше
    const z = n => L[n] ? cos(L[n].a) + (n === 'turn' ? -.002 : 0) : -9;
    const want = ['far', 'turn', 'near'].sort((p, q) => z(p) - z(q));
    if (want.join() !== order.join()) { want.forEach(n => E.leaves.appendChild(E.lf[n].el)); order.splice(0, 3, ...want); }
    // сквозь светящийся лист видна тень перелистываемой страницы
    E.clip.setAttribute('d', leafD(L.near));
    E.tsh.setAttribute('d', L.turn ? leafD(L.turn) : '');
    E.tsh.style.opacity = (dip * .3).toFixed(3);
    E.spine.setAttribute('d', `M${f2(proj(0, -PH / 2, 0))}L${f2(proj(0, PH / 2, 0))}`);
    // смаз на стыке кадров: размытие по скорости угла страницы
    // хват за кромку: точка на краю листа и направление вдоль листа к корешку
    const hold = (lv, v) => { const g = lpt(lv, 1, v), q = lpt(lv, .6, v); return [g, atan2(q[1] - g[1], q[0] - g[0]) / R]; };
    const [turnGrip, turnA] = L.turn ? hold(L.turn, .1) : [null, 0];
    if (turnGrip && F.prev && dt > 0) {
      const vx = abs(turnGrip[0] - F.prev[0]) / dt, vy = abs(turnGrip[1] - F.prev[1]) / dt;
      E.blur.setAttribute('stdDeviation', `${min(3, vx * .006).toFixed(2)} ${min(1.5, vy * .006).toFixed(2)}`);
      E.lf.turn.el.setAttribute('filter', 'url(#scBlur)');
    } else E.lf.turn.el.removeAttribute('filter');
    F.prev = turnGrip;

    // руки: в работе держат газету (правая ещё и листает), иначе лежат на столе; на паузе правая иногда подпирает щёку или берёт кружку
    const [nGrip, nGA] = hold(L.near, .12), [fGrip, fGA] = hold(L.far, .12);
    const shN = chest(SH_N), shF = chest(SH_F), tN = onTable(shN, 0), tF = onTable(shF, 5);
    // кружка: едет по дуге ко рту и наклоняется к губам; рука держит её сбоку
    const ck = K.cup.x, mouth = hp([198, 169]), tilt = -24 * clamp(ck, 0, 1.2) ** 2;
    const cp = [lerp(CUP[0], mouth[0], ck), lerp(CUP[1], mouth[1] - 2, ck) - 14 * sin(PI * clamp(ck, 0, 1))];
    E.cup.setAttribute('transform', `translate(${f2(cp)}) rotate(${tilt.toFixed(1)} 0 2)`);
    const cupG = (q => [cp[0] + q[0], cp[1] + q[1]])(rotp([9, 15], [0, 2], tilt)); // пальцы обхватывают низ кружки
    const chin = hp([190, 181]), chinW = [chin[0] - 2.1, chin[1] + 11.8]; // кулак под подбородком, локоть на столе
    let nT = blend([[K.nP.x, nGrip], [K.nT.x, knuck(tN[1], ANG.T)], [K.nS.x, knuck(SLEEP_N[1], ANG.S)], [K.nC.x, chin], [K.nD.x, cupG]]);
    let nA = angle([[K.nP.x, nGA], [K.nT.x, ANG.T], [K.nS.x, ANG.S], [K.nC.x, -80], [K.nD.x, tilt]]);
    if (turnGrip) { nT = [max(nose[0] + 12, lerp(nT[0], turnGrip[0], nf)), lerp(nT[1], turnGrip[1], nf)]; nA = lerp(nA, turnA * R, nf); } // к лицу рука не подходит
    drawArm(E.far, shF, blend([[K.fP.x, fGrip], [K.fT.x, knuck(tF[1], ANG.T)], [K.fS.x, knuck(SLEEP_F[1], ANG.S)]]), angle([[K.fP.x, fGA], [K.fT.x, ANG.T], [K.fS.x, ANG.S]]), [9.5, 5.9, 4.2], K.fP.x, pinOf([[K.fT.x, tF], [K.fS.x, SLEEP_F]]), K.fS.x);
    drawArm(E.near, shN, nT, nA, [10.5, 6.4, 4.6], max(K.nP.x, nf, K.nD.x), pinOf([[K.nT.x, tN], [K.nS.x, SLEEP_N], [K.nC.x, [[chin[0] + 20, 231], chinW]]]), max(K.nS.x, K.nC.x));

    // свет от газеты: на лицо, стену и стол; на перелистывании проседает
    const gl = clamp(K.glow.x, 0, 1) * (1 - .28 * dip), cx = (nGrip[0] + fGrip[0]) / 2, fc = chest([196, 160]);
    E.pglow.setAttribute('cx', cx.toFixed(1)); E.pglow.setAttribute('cy', PP.y0.toFixed(1)); E.pglow.style.opacity = (.85 * gl).toFixed(3);
    E.face.setAttribute('cx', fc[0].toFixed(1)); E.face.setAttribute('cy', fc[1].toFixed(1)); E.face.style.opacity = (.5 * gl).toFixed(3);
    E.spill.setAttribute('cx', (cx - 10).toFixed(1)); E.spill.style.opacity = (.9 * gl).toFixed(3);
    E.wall.style.opacity = (.22 + .78 * gl).toFixed(3);
    svg.style.setProperty('--gl', gl.toFixed(3));
    G = { top: lpt(L.near, .5, -.62) };
  }

  function mount(host) {
    host.insertAdjacentHTML('afterbegin', SVG + '<div class="fx" aria-hidden="true"></div>');
    svg = host.querySelector('svg.sc'); fx = host.querySelector('.fx');
    const q = s => svg.querySelector(s), qa = s => [...svg.querySelectorAll(s)];
    E = {
      body: qa('.body'), chest: qa('.chest'), head: qa('.head'), neck: qa('.neck'), seat: qa('.chair, .pants'), leg: q('.pants .leg'), shin: q('.pants .shin'), cup: q('.cup'), eye: q('.eye'), lid: q('.lid'), brow: q('.brow'),
      leaves: q('.leaves'), tsh: q('.tshadow'), spine: q('.spine'), clip: q('#scNear path'), blur: q('#scBlur feGaussianBlur'),
      pglow: q('.pglow'), face: q('.facelight'), spill: q('.spill'), wall: q('.wallglow'),
      ctr: q('.ctr text'), lf: {},
      near: { up: qa('.limb.up.near, .rims.up'), fo: qa('.limb.fo.near, .rims.fo'), hand: q('.hand.near'), thumb: q('.hand.near .thumb'), palm: q('.hand.near .palm'), knk: q('.hand.near .knk'), grad: [q('#scArmN'), q('#scRimN')] },
      far: { up: qa('.limb.up.far'), fo: qa('.limb.fo.far'), hand: q('.hand.far'), thumb: q('.hand.far .thumb'), palm: q('.hand.far .palm'), knk: q('.hand.far .knk') },
    };
    for (const n of ['far', 'turn', 'near']) {
      const el = q(`.lf[data-l="${n}"]`), f = s => el.querySelector(s);
      E.lf[n] = { el, pg: f('.pg'), sh: f('.shade'), ink: f('.ink'), b: f('.ink-b'), m: f('.ink-m'), h: f('.ink-h'), t: f('.ink-t') };
    }
    ['animationstart', 'animationiteration'].forEach(n => q('.shoot').addEventListener(n, wow));
    q('.note').addEventListener('click', e => { e.stopPropagation(); emit('note'); });
    q('.env').addEventListener('click', e => { e.stopPropagation(); const id = S.envId; envelope(null); emit('env', id); });
    svg.dataset.s = S.st; pose(S.st, true); ctr(); cool(S.steps >= 26 ? 2 : S.steps >= 13 ? 1 : 0);
    if (!looping) { looping = true; requestAnimationFrame(frame); }
  }

  function set(st) {
    S.st = st; svg.dataset.s = st;
    st === 'run' ? svg.unpauseAnimations() : svg.pauseAnimations(); // секундная стрелка тикает только в работе
    if (st === 'run' && S.steps === 0) cool(0);
    K.nF.t = 0; pose(st, false); S.ready = performance.now() + (REDUCE ? 0 : 2300); S.idle = T + 15 + random() * 10; // первая страница — когда уже сел и поднял газету
    emit('state', st); kick();
  }

  function push(ev) { S.q.push(ev); emit('queue', S.q.length); kick(); }
  function burst(list) { S.q.push(...list); emit('queue', S.q.length); kick(); }
  function kick() {
    if (S.busy || S.st !== 'run' || !S.q.length) return;
    S.busy = true;
    play(S.q.shift()).finally(() => { S.busy = false; emit('queue', S.q.length); kick(); });
  }

  // одна вакансия: взять угол → перекинуть страницу → прочитать строки → итог
  async function play(ev) {
    const spd = 1 + min(2.5, S.q.length / 3), k = 1 / spd; // очередь копится — сцена ускоряется
    svg.style.setProperty('--spd', spd);
    const gone = () => { if (S.st === 'run') return false; S.q.unshift(ev); K.nF.t = 0; return true; };
    const base = POSE.run.head;
    emit('look', ev);
    if (S.ready > performance.now()) { await wait(S.ready - performance.now()); if (gone()) return; }
    K.ex.t = .9; K.ey.t = .4; K.nF.t = 1;                  // взгляд первым к углу, рука за ним
    await wait(240 * k); if (gone()) return;
    F.a = F.b || 1; F.b = (F.a % 97) + 1; F.t0 = performance.now(); F.dur = 760 * k; F.on = true;
    blink(); K.head.t = base - 5; K.ex.t = -.2; K.ey.t = -.4; // к началу новой страницы
    await wait(260 * k); K.nF.t = 0;                       // подбрасывает угол и отпускает, страница долетает сама
    await wait(500 * k); if (gone()) return;
    jolt('r', 1.4, 4, .12); jolt('y', 1.1, 5, .1);         // лист лёг — газета вздрогнула
    if (random() < .5) { await wait(130 * k); jolt('y', 2.2, 9, .07); jolt('a', -5, 7, .08); } // встряхнул, чтобы расправить
    // подходящую читает строка за строкой (три фиксации на строку) и иногда перечитывает одну медленнее;
    // неподходящую пробегает сверху вниз по одной фиксации на строку
    const skim = !!ev.reason, again = skim || random() < .4 ? -1 : 1 + (random() * 2 | 0);
    for (let i = 0; i < (skim ? 3 : 4); i++) {
      K.ey.t = -.4 + i * (skim ? .45 : .32); K.head.t = base - 4 + i * 1.6;
      for (let pass = i === again ? 2 : 1, slow = 0; pass--; slow = 1)
        for (let j = 0; j < (skim ? 1 : 3); j++) {
          K.ex.t = (skim ? .1 + random() * .3 : -.3 + j * .55) + (random() - .5) * .12;
          await wait(((skim ? 80 : slow ? 200 : 110) + random() * 70) * k); if (gone()) return;
        }
    }
    K.ex.t = POSE.run.ex; K.ey.t = POSE.run.ey;
    S.steps++; cool(); blink();
    if (ev.reason) { S.cut++; K.brow.t = 1; K.head.t = base - 3; jolt('r', 2.4, 3, .18); } // хмурится, чуть отстраняется
    else { S.sent++; restart(svg, 'okgo'); ctr(); K.brow.t = -1; K.ex.t = .95; K.ey.t = .9; }                // брови вверх, косится на счётчик
    emit('count', S.sent, S.cut, ev);
    await wait(380 * k); K.brow.t = 0; K.head.t = base; K.ex.t = POSE.run.ex; K.ey.t = POSE.run.ey;
  }

  // ── между делом: раз в 20–40 с меняет позу, как живой человек ──
  function rest() { // вернуть голову и взгляд в позу (с поправкой, если подпирает щёку)
    const p = POSE[S.st], c = K.nC.t > .5;
    K.head.t = c ? -8 : p.head; K.ex.t = p.ex; K.ey.t = c ? -.4 : p.ey; K.brow.t = 0; K.lean.t = p.lean + (c ? 3 : 0);
  }
  async function idle() {
    S.idle = T + 20 + random() * 20;
    const tok = S.tok, ok = () => tok === S.tok, r = random();
    if (S.st === 'run') {
      if (r < .55) { K.leg.t = K.leg.t > .5 ? 0 : 1; K.lean.v += 8; jolt('y', 1.6, 5, .1); }   // перекладывает ногу
      else { K.y0.t = POSE.run.y0 + (random() - .5) * 8; K.rot.t = POSE.run.rot + (random() - .5) * 6; jolt('r', 1.8, 5, .1); } // перехватывает газету
    } else if (S.st === 'pause') {
      if (K.nC.t > .5) { K.nC.t = 0; K.nT.t = 1; rest(); }                 // убирает руку от щеки
      else if (r < .4) { K.nT.t = 0; K.nC.t = 1; rest(); }                  // подпирает щёку кулаком
      else if (r < .75) {                                                    // отпивает чай
        K.nT.t = 0; K.nD.t = 1; K.ex.t = .9; K.ey.t = .7;                   // глянул на кружку, потянулся
        await wait(900); if (!ok()) return;
        K.cup.t = 1; K.head.t = -12; K.ey.t = .3;                           // поднёс ко рту
        await wait(1100); if (!ok()) return;
        K.cup.t = 1.15; BL.t = T; await wait(700); if (!ok()) return;       // отпил
        K.cup.t = 0; rest(); K.brow.t = -.5;
        await wait(1000); if (!ok()) return;
        K.nD.t = 0; K.nT.t = 1; K.brow.t = 0;
      } else { K.lean.v += (random() < .5 ? -16 : 16); K.cx.t = (random() - .5) * 6; } // поёрзал на стуле
    } else if (S.st === 'night') { K.head.t = POSE.night.head + (random() - .5) * 8; K.lean.v += 5; } // ворочается во сне
  }
  function wow() { // падающая звезда: на паузе провожает её взглядом
    if (S.st !== 'pause' || K.nD.t > 0) return;
    const tok = S.tok;
    K.ex.t = 1; K.ey.t = -1.3; K.brow.t = -.8; if (K.nC.t < .5) K.head.t = POSE.pause.head - 5;
    setTimeout(() => { if (tok === S.tok) { K.ex.t = .5; K.ey.t = -1; } }, 450);
    setTimeout(() => { if (tok === S.tok && !K.nD.t) rest(); }, 1700);
  }

  function chip(text) {
    const c = document.createElement('span');
    c.className = 'why'; c.textContent = '✕ ' + text;
    if (G) {
      const p = new DOMPoint(G.top[0], G.top[1]).matrixTransform(svg.getScreenCTM()), r = fx.getBoundingClientRect();
      c.style.left = (p.x - r.left) + 'px'; c.style.top = (p.y - r.top) + 'px';
    }
    fx.append(c); setTimeout(() => c.remove(), 1700);
  }
  function ctr() { if (!E.ctr) return; E.ctr.textContent = String(S.sent % 1000).padStart(3, '0'); restart(E.ctr, 'roll'); }
  // чай остывает за долгую сессию: 0 — горячий, 1 — тёплый, 2 — холодный
  function cool(level) {
    const l = level ?? (S.steps >= 26 ? 2 : S.steps >= 13 ? 1 : 0);
    if (level === 0) S.steps = 0; if (level === 2) S.steps = 26;
    svg.dataset.cup = l;
  }
  function note(on) { // капча: вздрогнул, брови вверх — потом уже повернул голову
    svg.classList.toggle('note-on', on);
    if (on && !REDUCE) { K.brow.t = -1; K.lean.v -= 10; setTimeout(() => { K.brow.t = 0; blink(); }, 1300); }
  }
  function envelope(id) { S.envId = id; svg.classList.toggle('env-on', id != null); }
  function counts(sent, cut) { S.sent = sent; S.cut = cut; ctr(); emit('count', sent, cut, null); }

  window.Scene = {
    mount, set, push, burst, note, envelope, counts, cool,
    clear() { S.q.length = 0; emit('queue', 0); },
    on(n, f) { (S.h[n] = S.h[n] || []).push(f); },
    get state() { return S.st; }, get queue() { return S.q.length; }, get sent() { return S.sent; }, get cut() { return S.cut; },
  };
})();
