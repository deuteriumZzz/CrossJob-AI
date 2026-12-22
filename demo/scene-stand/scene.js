/* Сцена агента — полностью векторный SVG-стенд по мотивам концепт-арта.
 *
 * Что здесь живёт:
 *   — оператор за пультом (дыхание, силуэт), мониторы с живыми графиками и индикаторами;
 *   — станок с лазером: луч из пульта через резюме в фокус, мерцание, бегущий блик,
 *     вертикальный луч из сопла, звёздочка с лучами в точке попадания, сноп искр;
 *   — резюме парит и сканируется бликом; вокруг него кружатся обрывки бумаг;
 *   — слева влетают серые карточки вакансий (размытые, гаснут у резюме);
 *   — справа от луча вылетают готовые документы (папка / код / лист), у них
 *     проставляется галочка, они по дуге падают в ящик «Отправлено», счётчик растёт,
 *     стопка внутри подпрыгивает;
 *   — фон: трубы, фермы, пол в перспективе, пылинки, параллакс за указателем.
 *
 * Всё на SVG + requestAnimationFrame, без библиотек. Время сцены (T) замирает на паузе,
 * реальное время (RT) крутит дыхание и пыль. Луч и свечение гаснут по power.
 */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var byId = function (id) { return document.getElementById(id); };
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function mk(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag), k;
    if (attrs) for (k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function mkText(tag, attrs, text, parent) {
    var e = mk(tag, attrs, parent);
    e.textContent = text;
    return e;
  }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutBack(t) {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  // ── Ссылки на слои ────────────────────────────────────────────────────────
  var parBg = byId('par-bg'), parMid = byId('par-mid'), stageEl = byId('stage');
  var body = byId('body'), consoleGlow = byId('consoleGlow'), haloCenter = byId('haloCenter');
  var machineLed = byId('machineLed');
  var cablePulse = byId('cablePulse1');
  var arrows = Array.prototype.slice.call(document.querySelectorAll('.flow-arrow'));

  var resume = byId('resume'), resumeScan = byId('resumeScan');
  var debrisLayer = byId('debris');

  var beam = byId('beam'), beamOuter = byId('beamOuter'), beamMid = byId('beamMid'),
      beamCore = byId('beamCore'), beamDash = byId('beamDash');
  var impact = byId('impact'), impactRays = byId('impactRays');

  var incLayer = byId('incoming');
  var flightLayer = byId('flight');
  var stack = byId('stack'), boxFlash = byId('boxFlash'), boxCount = byId('boxCount');
  var sparkLayer = byId('sparks'), sparkleLayer = byId('sparkles');
  var dustLayer = byId('dust');

  var barsG = byId('bars'), sideG = byId('sideBars'), leds = Array.prototype.slice.call(byId('leds').children);
  var statePill = byId('statePill'), stateText = byId('stateText');
  var toggleBtn = byId('toggle'), resetBtn = byId('reset');

  // ── Состояние ─────────────────────────────────────────────────────────────
  var running = !reduced;
  var everStarted = running;          // для reduced-motion: статичный кадр держит луч включённым
  var speed = running ? 1 : 0;        // плавно 1 <-> 0: заморозка времени сцены
  var power = running ? 1 : 0;        // плавно 1 <-> 0: яркость луча и свечения
  var T = 0, RT = 0, last = 0;        // T — время сцены, RT — реальное
  var count = 0, bump = 0, flash = 0;

  // ── Мониторы: столбики, строки, светодиоды ────────────────────────────────
  var bars = [], i;
  for (i = 0; i < 7; i++) {
    bars.push(mk('rect', {
      x: (276 + i * 7.6).toFixed(1), y: 425, width: 4.4, height: 8, rx: 1.5,
      fill: i === 5 ? '#a6fbff' : '#5fe7f4', opacity: i === 5 ? 1 : 0.85
    }, barsG));
  }
  var sideBars = [];
  for (i = 0; i < 3; i++) {
    sideBars.push(mk('rect', {
      x: 346, y: 408 + i * 8, width: 18, height: 4, rx: 2,
      fill: '#5fe7f4', opacity: (0.7 - i * 0.15).toFixed(2)
    }, sideG));
  }

  // ── Входящие карточки (слева, размытые) ───────────────────────────────────
  function buildIncCard(type) {
    var g = mk('g', {}, incLayer);
    if (type === 'code') {
      mk('rect', { x: -28, y: -20, width: 56, height: 42, rx: 5, fill: 'rgba(170,200,205,.10)', stroke: 'rgba(190,225,230,.4)', 'stroke-width': 1.2 }, g);
      mkText('text', { x: 0, y: 5, 'text-anchor': 'middle', 'font-family': "ui-monospace, Menlo, monospace", 'font-size': 14, 'font-weight': 700, fill: 'rgba(210,232,235,.55)' }, '</>', g);
      mk('rect', { x: -18, y: 11, width: 36, height: 2.4, rx: 1.2, fill: 'rgba(200,225,230,.3)' }, g);
    } else if (type === 'doc') {
      mk('rect', { x: -30, y: -22, width: 60, height: 46, rx: 5, fill: 'rgba(170,200,205,.10)', stroke: 'rgba(190,225,230,.38)', 'stroke-width': 1.2 }, g);
      mk('rect', { x: -20, y: -12, width: 26, height: 5, rx: 2, fill: 'rgba(205,230,235,.42)' }, g);
      mk('rect', { x: -20, y: -2, width: 40, height: 2.6, rx: 1.3, fill: 'rgba(200,225,230,.28)' }, g);
      mk('rect', { x: -20, y: 4, width: 34, height: 2.6, rx: 1.3, fill: 'rgba(200,225,230,.24)' }, g);
      mk('rect', { x: -20, y: 10, width: 38, height: 2.6, rx: 1.3, fill: 'rgba(200,225,230,.2)' }, g);
    } else {
      mk('path', { d: 'M -24 -20 L 18 -22 L 26 -12 L 24 20 L -22 22 L -26 12 Z', fill: 'rgba(180,208,212,.12)', stroke: 'rgba(195,228,232,.4)', 'stroke-width': 1.2 }, g);
      mk('rect', { x: -16, y: -10, width: 24, height: 3, rx: 1.5, fill: 'rgba(205,230,235,.4)' }, g);
      mk('rect', { x: -16, y: 0, width: 30, height: 2.2, rx: 1.1, fill: 'rgba(200,225,230,.25)' }, g);
      mk('rect', { x: -16, y: 6, width: 22, height: 2.2, rx: 1.1, fill: 'rgba(200,225,230,.22)' }, g);
    }
    return g;
  }

  var incTypes = ['doc', 'code', 'plain', 'doc', 'code'];
  var incPool = [], incNext = 0.15;
  for (i = 0; i < 10; i++) {
    var incEl = buildIncCard(incTypes[i % incTypes.length]);
    incEl.style.display = 'none';
    incPool.push({ el: incEl, active: false });
  }
  function spawnInc() {
    var slot = null, k;
    for (k = 0; k < incPool.length; k++) if (!incPool[k].active) { slot = incPool[k]; break; }
    if (!slot) return;
    slot.active = true;
    slot.t0 = T;
    slot.dur = rand(2.9, 4.2);
    slot.sx = rand(64, 120); slot.sy = rand(200, 470);
    slot.ex = rand(418, 452); slot.ey = rand(288, 372);
    slot.rot = rand(-14, 16);
    slot.scale = rand(0.82, 1.18);
    slot.ph = rand(0, 6.28);
    slot.el.style.display = '';
  }
  function updateInc() {
    for (var k = 0; k < incPool.length; k++) {
      var s = incPool[k];
      if (!s.active) continue;
      var p = (T - s.t0) / s.dur;
      if (p >= 1) { s.active = false; s.el.style.display = 'none'; continue; }
      var e = Math.pow(p, 1.7);
      var x = lerp(s.sx, s.ex, e);
      var y = lerp(s.sy, s.ey, e) + Math.sin(p * 6.5 + s.ph) * 9 * (1 - p * 0.5);
      var op = Math.min(1, p / 0.14) * (p > 0.76 ? 1 - (p - 0.76) / 0.24 : 1);
      var sc = s.scale * (p > 0.8 ? 1 - (p - 0.8) * 1.6 : 1) * (0.9 + 0.1 * Math.min(1, p / 0.2));
      var rot = s.rot + Math.sin(p * 4 + s.ph) * 5 + p * 8;
      s.el.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + sc.toFixed(3) + ')');
      s.el.setAttribute('opacity', op.toFixed(2));
    }
  }

  // ── Обрывки бумаги вокруг резюме ──────────────────────────────────────────
  var debris = [];
  var debrisDefs = [
    [-92, -52, 10, 20], [-104, 8, 7, -15], [48, -86, 9, 40], [60, 76, 11, -30],
    [-42, 94, 8, 12], [88, 46, 9, 55], [-20, -94, 7, -8], [78, -18, 8, 25]
  ];
  for (i = 0; i < debrisDefs.length; i++) {
    var d = debrisDefs[i], sz = d[2];
    var dg = mk('g', {}, debrisLayer);
    mk('polygon', {
      points: (-sz) + ',' + (-sz * 0.6) + ' ' + (sz * 0.9) + ',' + (-sz * 0.35) + ' ' + (sz * 0.5) + ',' + (sz * 0.7) + ' ' + (-sz * 0.6) + ',' + (sz * 0.5),
      fill: '#e8f3ef', opacity: 0.34 + (i % 3) * 0.14
    }, dg);
    debris.push({ el: dg, dx: d[0], dy: d[1], rot0: d[3], ph: rand(0, 6.28) });
  }
  function updateDebris() {
    for (var k = 0; k < debris.length; k++) {
      var b = debris[k];
      var x = 460 + b.dx + Math.sin(T * 0.7 + b.ph) * 5;
      var y = 322 + b.dy + Math.cos(T * 0.85 + b.ph) * 5;
      var rot = b.rot0 + Math.sin(T * 0.6 + b.ph) * 18;
      var sc = 1 + Math.sin(T * 1.1 + b.ph) * 0.12;
      b.el.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + sc.toFixed(2) + ')');
    }
  }

  // ── Исходящие документы + ящик «Отправлено» ───────────────────────────────
  function buildOutDoc(type) {
    var g = mk('g', {}, flightLayer);
    var glow = mk('g', { filter: 'url(#glow)' }, g);
    if (type === 'folder') {
      mk('path', {
        d: 'M -40 -24 H -10 L -2 -14 H 38 A 6 6 0 0 1 44 -8 V 24 A 6 6 0 0 1 38 30 H -40 A 6 6 0 0 1 -46 24 V -18 A 6 6 0 0 1 -40 -24 Z',
        fill: 'rgba(64,190,214,.16)', stroke: '#8ef4ff', 'stroke-width': 2.6, 'stroke-linejoin': 'round'
      }, glow);
      mk('path', { d: 'M -24 0 H 8 M -24 8 H 24 M -24 16 H 2', stroke: '#a9f7ff', 'stroke-width': 2.2, 'stroke-linecap': 'round', opacity: 0.8, fill: 'none' }, glow);
    } else if (type === 'code') {
      mk('rect', { x: -32, y: -22, width: 64, height: 46, rx: 7, fill: 'rgba(64,190,214,.13)', stroke: '#8ef4ff', 'stroke-width': 2.4 }, glow);
      mkText('text', { x: 0, y: 4, 'text-anchor': 'middle', 'font-family': "ui-monospace, Menlo, monospace", 'font-size': 17, 'font-weight': 700, fill: '#b6f8ff' }, '</>', glow);
      mk('path', { d: 'M -20 15 H 20', stroke: '#a9f7ff', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.7, fill: 'none' }, glow);
    } else {
      mk('path', { d: 'M -28 -22 H 14 L 30 -8 V 22 H -28 Z', fill: 'rgba(64,190,214,.12)', stroke: '#8ef4ff', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, glow);
      mk('path', { d: 'M 14 -22 V -8 H 30', fill: 'none', stroke: '#8ef4ff', 'stroke-width': 2, 'stroke-linejoin': 'round' }, glow);
      mk('path', { d: 'M -16 -4 H 14 M -16 4 H 18 M -16 12 H 6', stroke: '#a9f7ff', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.75, fill: 'none' }, glow);
    }
    var badge = mk('g', { transform: 'translate(31 -26) scale(0)' }, g);
    mk('circle', { cx: 0, cy: 0, r: 11, fill: '#37f0d8', stroke: '#053840', 'stroke-width': 1.5 }, badge);
    mk('path', { d: 'M -5 0.5 L -1.5 4 L 5.5 -3.5', fill: 'none', stroke: '#062a2e', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, badge);
    return { g: g, badge: badge };
  }

  var LANES = [
    { p0: [716, 320], c1: [808, 282], c2: [930, 292], p3: [1118, 512], bp: 0.33, dur: 2.35, r0: -8, r1: 22, s: 0.92 },
    { p0: [712, 350], c1: [800, 392], c2: [920, 430], p3: [1078, 512], bp: 0.42, dur: 2.60, r0: -5, r1: 18, s: 0.88 },
    { p0: [722, 336], c1: [826, 322], c2: [966, 362], p3: [1150, 512], bp: 0.38, dur: 2.45, r0: -6, r1: 24, s: 0.95 },
    { p0: [716, 312], c1: [810, 270], c2: [950, 300], p3: [1168, 508], bp: 0.30, dur: 2.50, r0: -9, r1: 20, s: 0.85 }
  ];
  function cubicAt(L, t) {
    var p0 = L.p0, p1 = L.c1, p2 = L.c2, p3 = L.p3;
    var u = 1 - t;
    var a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]
    ];
  }

  var outTypes = ['folder', 'code', 'plain', 'code', 'folder', 'plain'];
  var outPool = [], outSeq = 0, outNext = 0.9;
  for (i = 0; i < 10; i++) {
    var ot = outTypes[i % outTypes.length];
    var built = buildOutDoc(ot);
    built.g.style.display = 'none';
    outPool.push({ g: built.g, badge: built.badge, type: ot, active: false, arrived: false });
  }
  function spawnOut() {
    var want = outTypes[outSeq++ % outTypes.length];
    var slot = null, k;
    for (k = 0; k < outPool.length; k++) if (!outPool[k].active && outPool[k].type === want) { slot = outPool[k]; break; }
    if (!slot) for (k = 0; k < outPool.length; k++) if (!outPool[k].active) { slot = outPool[k]; break; }
    if (!slot) return;
    var lane = LANES[(outSeq + (Math.random() < 0.5 ? 0 : 1)) % LANES.length];
    slot.active = true;
    slot.arrived = false;
    slot.t0 = T;
    slot.dur = lane.dur * rand(0.94, 1.06);
    slot.lane = lane;
    slot.ph = rand(0, 6.28);
    slot.g.style.display = '';
  }
  function updateOut() {
    for (var k = 0; k < outPool.length; k++) {
      var s = outPool[k];
      if (!s.active) continue;
      var p = (T - s.t0) / s.dur;
      if (p >= 1) { s.active = false; s.g.style.display = 'none'; continue; }
      var L = s.lane;
      var q = cubicAt(L, p);
      var x = q[0] + Math.sin(p * 8 + s.ph) * 4;
      var y = q[1] + Math.cos(p * 7 + s.ph) * 3;
      var sc = L.s;
      if (p < 0.13) sc *= 0.25 + 0.75 * easeOutBack(Math.min(1, p / 0.13));
      if (p > 0.84) sc *= 1 - 0.22 * (p - 0.84) / 0.16;
      var rot = lerp(L.r0, L.r1, Math.pow(p, 1.4)) + Math.sin(p * 6 + s.ph) * 3.5;
      s.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + sc.toFixed(3) + ')');
      var bs = 0;
      if (p > L.bp) bs = easeOutBack(clamp((p - L.bp) / 0.15, 0, 1));
      s.badge.setAttribute('transform', 'translate(31 -26) scale(' + bs.toFixed(3) + ')');
      if (!s.arrived && p >= 0.9) { s.arrived = true; onArrive(); }
    }
  }
  function onArrive() {
    count++;
    boxCount.textContent = String(count);
    bump = 1;
    flash = 1;
    emitSparkles(1120, 488, 7);
  }

  // ── Искры: сноп из фокуса луча и брызги над ящиком ────────────────────────
  var SPARK_N = 90, sparks = [], sparkAcc = 0;
  for (i = 0; i < SPARK_N; i++) {
    var sl = mk('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: '#c8fbff', 'stroke-width': 1.4, opacity: 0 }, sparkLayer);
    sl.style.display = 'none';
    sparks.push({ el: sl, active: false });
  }
  function spawnSpark() {
    var s = null, k;
    for (k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
    if (!s) return;
    var a = rand(-1.15, 1.35);
    if (Math.random() < 0.18) a += Math.PI;
    var sp = rand(130, 440);
    s.active = true;
    s.x = 663 + rand(-4, 4); s.y = 346 + rand(-4, 4);
    s.vx = Math.cos(a) * sp + 20; s.vy = Math.sin(a) * sp;
    s.age = 0; s.life = rand(0.32, 0.78);
    s.el.setAttribute('stroke-width', rand(1, 2.1).toFixed(1));
    s.el.setAttribute('stroke', Math.random() < 0.45 ? '#ffffff' : (Math.random() < 0.5 ? '#a9f7ff' : '#63e9f6'));
    s.el.style.display = '';
  }
  var SPARKLE_N = 28, sparkles = [];
  for (i = 0; i < SPARKLE_N; i++) {
    var kl = mk('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: '#c8fbff', 'stroke-width': 1.4, opacity: 0 }, sparkleLayer);
    kl.style.display = 'none';
    sparkles.push({ el: kl, active: false });
  }
  function emitSparkles(x, y, n) {
    for (var j = 0; j < n; j++) {
      var s = null, k;
      for (k = 0; k < sparkles.length; k++) if (!sparkles[k].active) { s = sparkles[k]; break; }
      if (!s) return;
      var a = rand(-Math.PI, Math.PI), sp = rand(40, 170);
      s.active = true;
      s.x = x + rand(-14, 14); s.y = y + rand(-8, 8);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 35;
      s.age = 0; s.life = rand(0.25, 0.5);
      s.el.setAttribute('stroke-width', rand(0.9, 1.7).toFixed(1));
      s.el.setAttribute('stroke', Math.random() < 0.5 ? '#8ff4fa' : '#c8fbff');
      s.el.style.display = '';
    }
  }
  function updateSparkPool(pool, dt) {
    for (var k = 0; k < pool.length; k++) {
      var s = pool[k];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 520 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.el.setAttribute('x1', s.x.toFixed(1));
      s.el.setAttribute('y1', s.y.toFixed(1));
      s.el.setAttribute('x2', (s.x - s.vx * 0.032).toFixed(1));
      s.el.setAttribute('y2', (s.y - s.vy * 0.032).toFixed(1));
      s.el.setAttribute('opacity', Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
  }

  // ── Луч и вспышка в фокусе ────────────────────────────────────────────────
  var A = [392, 446], B = [445, 352], C = [500, 326], D = [663, 346];
  function updateBeam() {
    var wob = function (s, amp) {
      return (Math.sin(T * 9.3 + s) * 0.55 + Math.sin(T * 17.1 + s * 2.3) * 0.3 + Math.sin(T * 29.7 + s * 0.7) * 0.15) * amp;
    };
    var cx1 = (A[0] + B[0]) / 2 + wob(1, 2.2), cy1 = (A[1] + B[1]) / 2 + wob(2, 2.2);
    var cx2 = (C[0] + D[0]) / 2 + wob(4, 1.2), cy2 = (C[1] + D[1]) / 2 + wob(3, 1.8);
    var d = 'M ' + A[0] + ' ' + A[1] +
      ' Q ' + cx1.toFixed(1) + ' ' + cy1.toFixed(1) + ' ' + B[0] + ' ' + B[1] +
      ' L ' + C[0] + ' ' + C[1] +
      ' Q ' + cx2.toFixed(1) + ' ' + cy2.toFixed(1) + ' ' + D[0] + ' ' + D[1] +
      ' M 665 306 L 663 346';
    beamOuter.setAttribute('d', d);
    beamMid.setAttribute('d', d);
    beamCore.setAttribute('d', d);
    beamDash.setAttribute('d', d);

    var fl = 0.5 + 0.5 * Math.sin(T * 31.7 + Math.sin(T * 13.3) * 2);
    beamOuter.setAttribute('stroke-width', (15 + fl * 5).toFixed(1));
    beamMid.setAttribute('stroke-width', (4.1 + fl * 0.7).toFixed(2));
    beamOuter.setAttribute('stroke-opacity', (0.22 + fl * 0.12).toFixed(2));
    beamDash.setAttribute('stroke-dashoffset', (-(T * 820 % 206)).toFixed(1));
    beam.setAttribute('opacity', power.toFixed(3));

    impact.setAttribute('opacity', power.toFixed(3));
    var sc = 1 + 0.1 * Math.sin(T * 19) + 0.05 * fl;
    impactRays.setAttribute('transform', 'translate(663 346) rotate(' + (T * 22).toFixed(1) + ') scale(' + sc.toFixed(3) + ')');
  }

  // ── Пылинки ───────────────────────────────────────────────────────────────
  var dust = [];
  for (i = 0; i < 40; i++) {
    var dc = mk('circle', { cx: 0, cy: 0, r: rand(0.6, 2.1).toFixed(2), opacity: 0 }, dustLayer);
    dust.push({
      el: dc, x: rand(70, 1270), y: rand(60, 700), ph: rand(0, 6.28),
      sp: rand(0.15, 0.5), dx: rand(8, 26), dy: rand(6, 18),
      base: rand(0.06, 0.26), tw: rand(0.5, 1.6)
    });
  }
  function updateDust() {
    for (var k = 0; k < dust.length; k++) {
      var d = dust[k];
      d.el.setAttribute('cx', (d.x + Math.sin(RT * d.sp + d.ph) * d.dx).toFixed(1));
      d.el.setAttribute('cy', (d.y + Math.cos(RT * d.sp * 0.8 + d.ph * 1.7) * d.dy).toFixed(1));
      var o = d.base * (0.6 + 0.4 * Math.sin(RT * d.tw + d.ph));
      d.el.setAttribute('opacity', Math.max(0, o).toFixed(2));
    }
  }

  // ── Параллакс за указателем ───────────────────────────────────────────────
  var px = 0, py = 0, tpx = 0, tpy = 0;
  if (!reduced) {
    stageEl.addEventListener('pointermove', function (e) {
      var r = stageEl.getBoundingClientRect();
      tpx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
      tpy = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
    });
    stageEl.addEventListener('pointerleave', function () { tpx = 0; tpy = 0; });
  }

  // ── UI ────────────────────────────────────────────────────────────────────
  function syncUI() {
    statePill.classList.toggle('paused', !running);
    stateText.textContent = running ? 'работает' : 'пауза';
    toggleBtn.textContent = running ? 'Пауза' : 'Запустить';
    toggleBtn.setAttribute('aria-pressed', String(!running));
  }
  function setRunning(v) { running = !!v; if (running) everStarted = true; syncUI(); }
  toggleBtn.addEventListener('click', function () { setRunning(!running); });
  resetBtn.addEventListener('click', function () { count = 0; boxCount.textContent = '0'; bump = 0; flash = 0; });
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' && !/INPUT|TEXTAREA|BUTTON/.test((e.target && e.target.tagName) || '')) {
      e.preventDefault();
      setRunning(!running);
    }
  });
  syncUI();

  // ── Кадр ──────────────────────────────────────────────────────────────────
  function update(dt) {
    var dT = dt * speed;

    // Спавн потоков (по времени сцены — на паузе замирает)
    if (T > incNext && power > 0.3) { spawnInc(); incNext = T + rand(0.5, 0.85); }
    if (T > outNext && power > 0.35) { spawnOut(); outNext = T + rand(0.65, 1.05); }

    // Человек дышит (реальное время)
    body.setAttribute('transform', 'rotate(' + (Math.sin(RT * 0.9) * 0.32).toFixed(2) + ' 200 566) translate(0 ' + (Math.sin(RT * 1.15) * 1.2).toFixed(2) + ')');

    // Мониторы
    for (var k = 0; k < bars.length; k++) {
      var h = 5 + (0.5 + 0.42 * Math.sin(T * 2.1 + k * 0.85) + 0.18 * Math.sin(T * 3.7 + k * 1.9)) * 24;
      bars[k].setAttribute('y', (431 - h).toFixed(1));
      bars[k].setAttribute('height', h.toFixed(1));
    }
    for (k = 0; k < sideBars.length; k++) {
      var w = 14 + (0.5 + 0.5 * Math.sin(T * 1.6 + k * 1.2)) * 26;
      sideBars[k].setAttribute('width', w.toFixed(1));
    }
    for (k = 0; k < 3; k++) {
      leds[k].setAttribute('opacity', (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(T * 2.6 + k * 1.4))).toFixed(2));
    }
    machineLed.setAttribute('opacity', (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(T * 3.1))).toFixed(2));
    consoleGlow.setAttribute('opacity', (0.14 + power * (0.34 + 0.05 * Math.sin(T * 1.5))).toFixed(2));
    haloCenter.setAttribute('opacity', (0.14 + power * 0.4).toFixed(2));

    // Кабели и стрелки
    cablePulse.setAttribute('stroke-dashoffset', (-(T * 130 % 164)).toFixed(1));
    for (k = 0; k < arrows.length; k++) {
      arrows[k].setAttribute('stroke-dashoffset', (-(T * 24) % 12).toFixed(1));
    }
    for (k = 0; k < arrows.length; k++) {
      // мягкое мерцание стрелок
      arrows[k].setAttribute('stroke-opacity', (0.38 + 0.16 * Math.sin(T * 2.2 + k * 1.7)).toFixed(2));
    }

    // Резюме: парение и сканирующий блик
    var bob = Math.sin(T * 0.95) * 4;
    var rrot = -7 + Math.sin(T * 0.62) * 1.3;
    resume.setAttribute('transform', 'translate(460 ' + (322 + bob).toFixed(1) + ') rotate(' + rrot.toFixed(2) + ')');
    var sp = (T / 3.6) % 1;
    resumeScan.setAttribute('y', (lerp(-84, 84, sp) - 13).toFixed(1));
    resumeScan.setAttribute('opacity', (Math.sin(Math.PI * sp) * 0.5).toFixed(2));

    updateDebris();
    updateInc();
    updateOut();
    updateBeam();

    // Искры: спавн по времени сцены, жизнь — по реальному (умирают и на паузе)
    sparkAcc += dT * 34 * (0.4 + 0.6 * power);
    while (sparkAcc >= 1) {
      sparkAcc -= 1;
      if (power > 0.15) spawnSpark();
    }
    updateSparkPool(sparks, dt);
    updateSparkPool(sparkles, dt);

    // Ящик: подпрыгивает стопка, вспыхивает рамка
    bump *= Math.exp(-dt * 7);
    flash *= Math.exp(-dt * 6);
    stack.setAttribute('transform', 'translate(0 ' + (-7 * bump).toFixed(2) + ')');
    boxFlash.setAttribute('stroke-opacity', (flash * 0.75).toFixed(2));

    // Пыль и параллакс
    updateDust();
    px += (tpx - px) * Math.min(1, dt * 4);
    py += (tpy - py) * Math.min(1, dt * 4);
    parBg.setAttribute('transform', 'translate(' + (-px * 3).toFixed(2) + ' ' + (-py * 2).toFixed(2) + ')');
    parMid.setAttribute('transform', 'translate(' + (px * 4.5).toFixed(2) + ' ' + (py * 2.5).toFixed(2) + ')');
  }

  function frame(ts) {
    var now = ts / 1000;
    var dt = last ? Math.min(0.1, now - last) : 0.016;
    last = now;
    RT += dt;

    var target = running ? 1 : 0;
    if (target > speed) speed += (1 - speed) * Math.min(1, dt * 3.2);
    else speed += (0 - speed) * Math.min(1, dt * 5);
    if (!running && speed < 0.003) speed = 0;
    if (running && speed > 0.997) speed = 1;

    T += dt * speed;
    var pTarget = (running || (reduced && !everStarted)) ? 1 : 0;
    power += (pTarget - power) * Math.min(1, dt * 4.5);

    update(dt);
    window.requestAnimationFrame(frame);
  }

  // prefers-reduced-motion: вместо пустой сцены — статичный «геройский» кадр
  // (луч включён, несколько документов в полёте и карточек на подходе).
  if (reduced) {
    T = 4.6; power = 1; speed = 0;
    var seedInc = [[0.26, -10, 330], [0.52, 8, 250], [0.74, -4, 420]];
    var sIdx, islot, iseed;
    for (sIdx = 0; sIdx < seedInc.length; sIdx++) {
      iseed = seedInc[sIdx];
      islot = incPool[sIdx];
      islot.active = true; islot.dur = 3.6;
      islot.sx = 96; islot.sy = iseed[2]; islot.ex = 440; islot.ey = 300 + sIdx * 22;
      islot.rot = iseed[1]; islot.scale = 1.02 + sIdx * 0.05; islot.ph = sIdx * 1.7;
      islot.t0 = T - iseed[0] * islot.dur;
      islot.el.style.display = '';
    }
    var seedOut = [[0, 0.44, 0], [1, 0.30, 2], [2, 0.74, 1]];
    var oIdx, oslot, oseed;
    for (oIdx = 0; oIdx < seedOut.length; oIdx++) {
      oseed = seedOut[oIdx];
      oslot = outPool[oseed[0]];
      oslot.active = true; oslot.arrived = false;
      oslot.lane = LANES[oseed[2]]; oslot.dur = oslot.lane.dur; oslot.ph = oIdx * 2.1;
      oslot.t0 = T - oseed[1] * oslot.dur;
      oslot.g.style.display = '';
    }
    incNext = T + 1; outNext = T + 1;
  }

  // Стартовая раскладка (и инициализация dash-анимаций стрелок) + цикл
  arrows.forEach(function (a) { a.setAttribute('stroke-dasharray', '5 7'); });
  update(0);
  window.requestAnimationFrame(frame);
})();
