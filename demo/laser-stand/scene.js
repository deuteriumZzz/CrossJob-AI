/* «Лазерная мастерская» — анимация поверх готового SVG (laser-workshop.svg).
 *
 * Графика, композиция и все ассеты — из исходного файла; скрипт только оживляет слои:
 *   — #rays: мерцание луча и свечения, бегущие импульсы по лучам, стрелки потоков;
 *   — #sparks: пульс вспышек в фокусе и у пульта, вращение/дыхание блика, мерцание
 *     точек + динамические искры, расходящиеся кольца;
 *   — #resume: парение, покачивание и сканирующая полоса по листу (clip-path);
 *   — #incoming: карточки парят, «призраки» карточек летят слева к резюме и тают;
 *   — #outgoing: готовые документы покачиваются, галочки пульсируют; из луча рождаются
 *     новые папки/карточки, летят по Безье в ящик, проставляют галочку, падают за
 *     переднюю стенку «Отправлено», счётчик растёт, стопка подпрыгивает;
 *   — #operator: дыхание силуэта, свечение и скан-строка на экране, мигание кнопок;
 *   — ambient-пятна, пыль, параллакс фона за указателем.
 *
 * Время: T — сцена (замирает на паузе), RT — реальное (дыхание, пыль, параллакс).
 * speed и power плавно едут между 0 и 1: пауза гасит луч и свечение, возврат — плавный.
 * Все анимации согласованы с геометрией исходника; исходный source.svg не меняется.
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
  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutBack(t) {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  function cubicAt(L, t) {
    var p0 = L.p0, p1 = L.c1, p2 = L.c2, p3 = L.p3;
    var u = 1 - t;
    var a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]
    ];
  }

  // ── Ссылки на слои исходного SVG ──────────────────────────────────────────
  var stageEl = byId('stage');
  var structure = byId('structure');
  var ambientA = byId('ambient-a'), ambientB = byId('ambient-b');

  var rays = byId('rays'), rayGlow = byId('ray-glow'), rayCore = byId('ray-core'), rayFine = byId('ray-fine'),
      rayOut = byId('ray-out'), rayPaper = byId('ray-paper-beam'), rayPulseA = byId('ray-pulse-a'),
      rayPulseB = byId('ray-pulse-b'), rayArrows = byId('ray-arrows'), rayArrowheads = byId('ray-arrowheads');

  var incFar = byId('inc-far'), incStreaks = byId('inc-streaks'), incExtra = byId('inc-extra');
  var resume = byId('resume'), resumeScan = byId('resume-scan'), resumeLine = byId('resume-line');
  var debris = byId('debris');

  var outF1 = byId('out-f1'), outF2 = byId('out-f2'), outF3 = byId('out-f3'), outF4 = byId('out-f4');
  var badge1 = byId('badge-1'), badge2 = byId('badge-2'), f3Halo = byId('f3-halo');

  var opTorso = byId('op-torso'), opScreen = byId('op-screen'), opScreenGlow = byId('op-screen-glow'),
      opScan = byId('op-scan'), opButtons = byId('op-buttons');

  var trayStack = byId('tray-stack'), trayFlash = byId('tray-flash'), trayCount = byId('tray-count');
  var flightLayer = byId('flight');

  var flashA = byId('flash-a'), flashB = byId('flash-b'), sparkRaysA = byId('spark-rays-a'), sparkHalo = byId('spark-halo'),
      sparkRaysB = byId('spark-rays-b'), sparkGlint = byId('spark-glint'), sparkDots = byId('spark-dots'),
      sparkExtra = byId('spark-extra'), dustLayer = byId('dust');

  var statePill = byId('statePill'), stateText = byId('stateText');
  var toggleBtn = byId('toggle'), resetBtn = byId('reset');

  // ── Состояние ─────────────────────────────────────────────────────────────
  var running = !reduced;
  var everStarted = running;
  var speed = running ? 1 : 0;        // плавно 1 <-> 0: время сцены T
  var power = running ? 1 : 0;        // плавно 1 <-> 0: луч, свечения
  var T = 0, RT = 0, last = 0;
  var count = 0, bump = 0, flash = 0;

  // ── Входящие карточки: базовые позиции + «призраки» потока ────────────────
  var incEls = Array.prototype.slice.call(document.querySelectorAll('.inc-card'));
  var cardTemplates = [];
  var incCards = incEls.map(function (el, i) {
    var base = {
      el: el,
      tx: +el.getAttribute('data-tx'), ty: +el.getAttribute('data-ty'),
      rot: +el.getAttribute('data-rot'), op: +el.getAttribute('data-op') || 1,
      ph: i * 1.9 + 0.4
    };
    cardTemplates.push({ html: el.innerHTML, color: el.getAttribute('color') });
    return base;
  });

  var GHOST_N = 3, ghosts = [], ghostsStarted = false;
  (function () {
    for (var i = 0; i < GHOST_N; i++) {
      var tpl = cardTemplates[i % cardTemplates.length];
      var g = mk('g', { class: 'inc-ghost' }, incExtra);
      if (tpl.color) g.setAttribute('color', tpl.color);
      g.innerHTML = tpl.html;
      ghosts.push({ el: g, active: false, kind: i });
    }
  })();

  function resetGhost(gh) {
    gh.active = true;
    gh.sx = rand(34, 88); gh.sy = rand(178, 318);
    gh.ex = rand(342, 398); gh.ey = rand(258, 338);
    gh.dur = rand(4.4, 6.2);
    gh.t0 = T - (running ? rand(0, gh.dur) : 0);
    gh.rot0 = rand(-12, 14); gh.rot1 = rand(-8, 10);
    gh.scale = rand(0.68, 0.9);
    gh.ph = rand(0, 6.28);
    gh.el.style.display = '';
  }

  function updateIncCards() {
    for (var i = 0; i < incCards.length; i++) {
      var c = incCards[i];
      var dx = Math.sin(T * 0.55 + c.ph) * 4.5;
      var dy = Math.sin(T * 0.8 + c.ph * 1.3) * 4.0;
      var rt = c.rot + Math.sin(T * 0.45 + c.ph) * 1.6;
      c.el.setAttribute('transform', 'translate(' + (c.tx + dx).toFixed(2) + ' ' + (c.ty + dy).toFixed(2) + ') rotate(' + rt.toFixed(2) + ')');
      c.el.setAttribute('opacity', (c.op * (0.86 + 0.14 * (0.5 + 0.5 * Math.sin(T * 0.9 + c.ph * 2)))).toFixed(3));
    }
    // Дальние силуэты и штрихи-стрелки чуть дышат
    incFar.setAttribute('transform', 'translate(' + (Math.sin(T * 0.3) * 3).toFixed(2) + ' ' + (Math.sin(T * 0.42) * 2).toFixed(2) + ')');
    incStreaks.setAttribute('opacity', (0.42 + 0.3 * (0.5 + 0.5 * Math.sin(T * 1.1))).toFixed(3));
  }

  function updateGhosts() {
    if (!ghostsStarted && running) {
      ghostsStarted = true;
      for (var j = 0; j < ghosts.length; j++) resetGhost(ghosts[j]);
    }
    for (var i = 0; i < ghosts.length; i++) {
      var gh = ghosts[i];
      if (!gh.active) continue;
      var p = (T - gh.t0) / gh.dur;
      if (p >= 1) { resetGhost(gh); continue; }
      if (!running && !everStarted) { gh.el.style.display = 'none'; continue; }
      var e = Math.pow(clamp(p, 0, 1), 1.35);
      var x = lerp(gh.sx, gh.ex, e) + Math.sin(p * 3 + gh.ph) * 6;
      var y = lerp(gh.sy, gh.ey, e) + Math.sin(p * 5.5 + gh.ph) * 8 * (1 - p * 0.4);
      var op = Math.min(1, p / 0.16) * (p > 0.72 ? 1 - (p - 0.72) / 0.28 : 1) * 0.5 * (0.3 + 0.7 * power);
      var sc = gh.scale * (0.82 + 0.18 * Math.min(1, p / 0.2)) * (p > 0.8 ? 1 - (p - 0.8) * 1.7 : 1);
      var rot = gh.rot0 + (gh.rot1 - gh.rot0) * e + Math.sin(p * 4.5 + gh.ph) * 5;
      gh.el.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + Math.max(0.05, sc).toFixed(3) + ')');
      gh.el.setAttribute('opacity', Math.max(0, op).toFixed(3));
    }
  }

  // ── Резюме: парение + скан-полоса ─────────────────────────────────────────
  function updateResume() {
    var bob = Math.sin(T * 0.9) * 3.2;
    var rot = -7 + Math.sin(T * 0.62) * 1.1;
    resume.setAttribute('transform', 'translate(397 ' + (268 + bob).toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
    var sp = (T / 3.3) % 1;
    var scanY = lerp(-24, 118, sp);
    var scanOp = Math.sin(Math.PI * sp) * power;
    resumeScan.setAttribute('y', scanY.toFixed(1));
    resumeScan.setAttribute('opacity', (scanOp * 0.95).toFixed(3));
    resumeLine.setAttribute('y', (scanY + 10).toFixed(1));
    resumeLine.setAttribute('opacity', (scanOp * 0.85).toFixed(3));

    // Дэбри: лёгкое покачивание группы и мерцание кусочков
    debris.setAttribute('transform', 'translate(' + (Math.sin(T * 0.55) * 1.6).toFixed(2) + ' ' + (Math.cos(T * 0.7) * 1.4).toFixed(2) + ')');
    var kids = debris.children;
    for (var i = 0; i < kids.length; i++) {
      var baseOp = kids[i].__baseOp;
      if (baseOp == null) {
        baseOp = kids[i].getAttribute('opacity');
        baseOp = baseOp == null ? 1 : +baseOp;
        kids[i].__baseOp = baseOp;
        kids[i].__ph = i * 1.7 + 0.3;
        kids[i].__sp = 1.3 + (i % 3) * 0.5;
      }
      kids[i].setAttribute('opacity', (baseOp * (0.62 + 0.38 * Math.sin(T * kids[i].__sp + kids[i].__ph))).toFixed(3));
    }
  }

  // ── Луч и статичные искры исходника ───────────────────────────────────────
  var dotKids = Array.prototype.slice.call(sparkDots.children).map(function (c, i) {
    return { el: c, ph: i * 1.37 + 0.5, sp: 1.8 + (i % 5) * 0.55, base: 0.55 + (i % 3) * 0.2 };
  });

  function updateBeam() {
    var fl = 0.5 + 0.5 * Math.sin(T * 23.3 + Math.sin(T * 9.7) * 2.1);
    var fl2 = 0.5 + 0.5 * Math.sin(T * 31.1 + 1.7);

    rays.style.opacity = power.toFixed(3);
    rayGlow.setAttribute('opacity', (0.46 + 0.2 * fl).toFixed(3));
    rayCore.setAttribute('opacity', (0.78 + 0.22 * fl2).toFixed(3));
    rayFine.setAttribute('opacity', (0.75 + 0.25 * fl).toFixed(3));
    rayOut.setAttribute('opacity', (0.76 + 0.24 * fl2).toFixed(3));
    rayPaper.setAttribute('opacity', (power * (0.72 + 0.28 * fl)).toFixed(3));
    rayPulseA.setAttribute('stroke-dashoffset', (-(T * 330 % 260)).toFixed(1));
    rayPulseB.setAttribute('stroke-dashoffset', (-(T * 270 % 134)).toFixed(1));
    rayArrows.setAttribute('opacity', (0.58 + 0.36 * (0.5 + 0.5 * Math.sin(T * 1.9))).toFixed(2));
    rayArrowheads.setAttribute('opacity', (0.68 + 0.32 * (0.5 + 0.5 * Math.sin(T * 2.3 + 1))).toFixed(2));

    // Вспышки и лучи в фокусе (671,344) и у пульта (417,444)
    var fa = 0.5 + 0.5 * Math.sin(T * 12.5 + 0.8);
    var fb = 0.5 + 0.5 * Math.sin(T * 7.3 + 2.2);
    flashA.setAttribute('opacity', (power * (0.78 + 0.22 * fa)).toFixed(3));
    flashA.setAttribute('transform', 'translate(671 344) scale(' + (0.92 + 0.1 * fa).toFixed(3) + ') translate(-671 -344)');
    flashB.setAttribute('opacity', (power * (0.46 + 0.26 * fb)).toFixed(3));
    flashB.setAttribute('transform', 'translate(417 444) scale(' + (0.9 + 0.12 * fb).toFixed(3) + ') translate(-417 -444)');
    sparkHalo.setAttribute('opacity', (power * (0.11 + 0.09 * fa)).toFixed(3));
    sparkRaysA.setAttribute('opacity', (power * (0.46 + 0.28 * fa)).toFixed(3));
    sparkRaysB.setAttribute('opacity', (power * (0.46 + 0.34 * fb)).toFixed(3));

    var gs = 0.82 + 0.34 * fa;
    sparkGlint.setAttribute('opacity', (power * (0.66 + 0.34 * fa)).toFixed(3));
    // Лёгкое покачивание блика (исходная форма чуть смещается вокруг фокуса)
    sparkGlint.setAttribute('transform', 'translate(670 344) rotate(' + (Math.sin(T * 1.7) * 5).toFixed(2) + ') scale(' + gs.toFixed(3) + ') translate(-670 -344)');

    for (var i = 0; i < dotKids.length; i++) {
      var d = dotKids[i];
      var tw = Math.max(0, Math.sin(T * d.sp + d.ph));
      d.el.setAttribute('opacity', (power * d.base * (0.35 + 0.65 * tw)).toFixed(3));
    }
  }

  // ── Динамические искры, кольца, брызги у ящика ────────────────────────────
  var SPARK_N = 70, sparks = [], sparkAcc = 0;
  (function () {
    for (var i = 0; i < SPARK_N; i++) {
      var ln = mk('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: '#d8ffff', 'stroke-width': 1.2, opacity: 0 }, sparkExtra);
      ln.style.display = 'none';
      sparks.push({ el: ln, active: false });
    }
  })();
  function spawnSpark() {
    var s = null, k;
    for (k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
    if (!s) return;
    var a = rand(-1.15, 1.3);
    if (Math.random() < 0.2) a += Math.PI;
    var sp = rand(120, 430);
    s.active = true;
    s.x = 669 + rand(-5, 5); s.y = 343 + rand(-5, 5);
    s.vx = Math.cos(a) * sp + 16; s.vy = Math.sin(a) * sp;
    s.age = 0; s.life = rand(0.32, 0.75);
    s.el.setAttribute('stroke-width', rand(1, 1.9).toFixed(1));
    s.el.setAttribute('stroke', Math.random() < 0.4 ? '#ffffff' : (Math.random() < 0.5 ? '#b8fdfb' : '#6ff7f4'));
    s.el.style.display = '';
  }
  function emitAt(x, y, n) {
    for (var j = 0; j < n; j++) {
      var s = null, k;
      for (k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
      if (!s) return;
      var a = rand(-Math.PI, Math.PI), sp = rand(40, 165);
      s.active = true;
      s.x = x + rand(-16, 16); s.y = y + rand(-8, 8);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 38;
      s.age = 0; s.life = rand(0.25, 0.5);
      s.el.setAttribute('stroke-width', rand(0.9, 1.6).toFixed(1));
      s.el.setAttribute('stroke', Math.random() < 0.5 ? '#8ff8f4' : '#d8ffff');
      s.el.style.display = '';
    }
  }

  var RING_N = 4, rings = [], ringAcc = 0;
  (function () {
    for (var i = 0; i < RING_N; i++) {
      var c = mk('circle', { cx: 669, cy: 343, r: 4, fill: 'none', stroke: '#9ffaf6', 'stroke-width': 1.4, opacity: 0 }, sparkExtra);
      c.style.display = 'none';
      rings.push({ el: c, active: false });
    }
  })();
  function spawnRing() {
    var r = null, k;
    for (k = 0; k < rings.length; k++) if (!rings[k].active) { r = rings[k]; break; }
    if (!r) return;
    r.active = true; r.age = 0; r.life = rand(0.75, 1.05);
    r.el.style.display = '';
  }

  function updateDynamicSparks(dt) {
    for (var k = 0; k < sparks.length; k++) {
      var s = sparks[k];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 460 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.el.setAttribute('x1', s.x.toFixed(1)); s.el.setAttribute('y1', s.y.toFixed(1));
      s.el.setAttribute('x2', (s.x - s.vx * 0.032).toFixed(1));
      s.el.setAttribute('y2', (s.y - s.vy * 0.032).toFixed(1));
      s.el.setAttribute('opacity', Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
    for (k = 0; k < rings.length; k++) {
      var r = rings[k];
      if (!r.active) continue;
      r.age += dt;
      var p = r.age / r.life;
      if (p >= 1) { r.active = false; r.el.style.display = 'none'; continue; }
      var e = 1 - Math.pow(1 - p, 2.2);
      r.el.setAttribute('r', (5 + 42 * e).toFixed(1));
      r.el.setAttribute('opacity', ((1 - p) * 0.5 * power).toFixed(3));
    }
  }

  // ── Исходные документы #outgoing + бейджи ─────────────────────────────────
  var outDocs = [
    { el: outF1, tx: 936, ty: 239, ph: 0.0, ax: 3.6, ay: 4.2, ra: 2.0, badge: badge1, bx: 1036, by: 248, bph: 0.2 },
    { el: outF2, tx: 1069, ty: 266, ph: 1.7, ax: 3.2, ay: 3.8, ra: 1.6, badge: badge2, bx: 1176, by: 270, bph: 1.5 },
    { el: outF3, tx: 816, ty: 311, ph: 3.1, ax: 3.5, ay: 4.6, ra: 1.5, badge: null },
    { el: outF4, tx: 956, ty: 352, ph: 2.4, ax: 3.8, ay: 4.4, ra: 2.2, badge: null }
  ];
  function updateOutDocs() {
    for (var i = 0; i < outDocs.length; i++) {
      var d = outDocs[i];
      var dx = Math.sin(T * 0.72 + d.ph) * d.ax;
      var dy = Math.sin(T * 0.96 + d.ph * 1.3) * d.ay;
      var rot = Math.sin(T * 0.58 + d.ph) * d.ra;
      d.el.setAttribute('transform', 'translate(' + (d.tx + dx).toFixed(2) + ' ' + (d.ty + dy).toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
      if (d.badge) {
        var bs = 0.97 + 0.07 * (0.5 + 0.5 * Math.sin(T * 2.1 + d.bph));
        d.badge.setAttribute('transform', 'translate(' + (d.bx + dx).toFixed(2) + ' ' + (d.by + dy).toFixed(2) + ') scale(' + bs.toFixed(3) + ')');
      }
    }
    f3Halo.setAttribute('opacity', (0.5 + 0.28 * (0.5 + 0.5 * Math.sin(T * 3.0 + 1))).toFixed(3));
  }

  // ── Летящие документы: из луча в «Отправлено» ─────────────────────────────
  var folderTpl = outF1.cloneNode(true);
  var codeTpl = outF2.cloneNode(true);
  function stripHooks(node) {
    var attrs = ['id', 'class', 'transform', 'data-tx', 'data-ty', 'data-ph'];
    for (var a = 0; a < attrs.length; a++) node.removeAttribute(attrs[a]);
    var all = node.querySelectorAll('[id]');
    for (var i = 0; i < all.length; i++) all[i].removeAttribute('id');
    return node;
  }
  function makeFlightDoc(kind) {
    var g = stripHooks((kind === 'folder' ? folderTpl : codeTpl).cloneNode(true));
    if (kind === 'folder') {
      var cols = ['#8df5f2', '#73e9e6', '#79e7e9'];
      g.setAttribute('color', cols[(Math.random() * cols.length) | 0]);
    } else {
      g.setAttribute('color', '#9fe8ec');
      g.insertBefore(mk('ellipse', { cx: 53, cy: 36, rx: 80, ry: 56, fill: 'url(#doc-halo)', opacity: 0.55 }), g.firstChild);
    }
    var badge = mk('g', {}, g);
    mk('ellipse', { cx: 0, cy: 0, rx: 15, ry: 13, fill: '#75f1ed', stroke: '#164b58', 'stroke-width': 2 }, badge);
    mk('path', { d: 'm-7 0 4.5 3.5 8-7', fill: 'none', stroke: '#164b58', 'stroke-width': 2.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, badge);
    var bx = kind === 'folder' ? 92 : 100, by = -8;
    badge.setAttribute('transform', 'translate(' + bx + ' ' + by + ') scale(0)');
    flightLayer.appendChild(g);
    g.style.display = 'none';
    return { g: g, badge: badge, bx: bx, by: by, kind: kind, active: false, arrived: false };
  }

  var LANES = [
    { p0: [790, 404], c1: [872, 430], c2: [988, 462], p3: [1110, 508], bp: 0.36, dur: 2.35, r0: -6, r1: 20, s: 0.80 },
    { p0: [802, 396], c1: [900, 410], c2: [1030, 442], p3: [1148, 506], bp: 0.44, dur: 2.55, r0: -9, r1: 16, s: 0.74 },
    { p0: [782, 416], c1: [848, 446], c2: [952, 474], p3: [1080, 506], bp: 0.38, dur: 2.25, r0: -4, r1: 24, s: 0.84 }
  ];
  var flightPool = [], outSeq = 0, outNext = 0.9;
  (function () {
    for (var i = 0; i < 8; i++) {
      flightPool.push(makeFlightDoc((i === 2 || i === 5 || i === 7) ? 'code' : 'folder'));
    }
  })();
  function spawnFlight() {
    var want = (outSeq % 4 === 2) ? 'code' : 'folder';
    var slot = null, k;
    for (k = 0; k < flightPool.length; k++) if (!flightPool[k].active && flightPool[k].kind === want) { slot = flightPool[k]; break; }
    if (!slot) for (k = 0; k < flightPool.length; k++) if (!flightPool[k].active) { slot = flightPool[k]; break; }
    if (!slot) return null;
    var lane = LANES[(outSeq + ((Math.random() * 2) | 0)) % LANES.length];
    outSeq++;
    slot.active = true;
    slot.arrived = false;
    slot.lane = lane;
    slot.dur = lane.dur * rand(0.94, 1.06);
    slot.t0 = T;
    slot.ph = rand(0, 6.28);
    slot.g.style.display = '';
    return slot;
  }
  function onArrive() {
    count++;
    trayCount.textContent = String(count);
    bump = 1;
    flash = 1;
    emitAt(1110, 488, 8);
  }
  function updateFlight() {
    for (var k = 0; k < flightPool.length; k++) {
      var s = flightPool[k];
      if (!s.active) continue;
      var p = (T - s.t0) / s.dur;
      if (p >= 1) { s.active = false; s.g.style.display = 'none'; continue; }
      var L = s.lane;
      var q = cubicAt(L, p);
      var x = q[0] + Math.sin(p * 7 + s.ph) * 3;
      var y = q[1] + Math.cos(p * 6 + s.ph) * 2.5;
      var sc = L.s;
      if (p < 0.14) sc *= 0.2 + 0.8 * easeOutBack(Math.min(1, p / 0.14));
      if (p > 0.84) sc *= 1 - 0.2 * (p - 0.84) / 0.16;
      var rot = lerp(L.r0, L.r1, Math.pow(p, 1.3)) + Math.sin(p * 5 + s.ph) * 3;
      s.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + Math.max(0.05, sc).toFixed(3) + ')');
      var bs = 0;
      if (p > L.bp) bs = easeOutBack(clamp((p - L.bp) / 0.15, 0, 1));
      s.badge.setAttribute('transform', 'translate(' + s.bx + ' ' + s.by + ') scale(' + bs.toFixed(3) + ')');
      if (!s.arrived && p >= 0.9) { s.arrived = true; onArrive(); }
    }
  }

  // ── Оператор и пульт ──────────────────────────────────────────────────────
  var buttonKids = Array.prototype.slice.call(opButtons.children);
  function updateOperator() {
    var breath = Math.sin(RT * 1.05) * 1.15;
    var lean = Math.sin(RT * 0.82) * 0.42;
    opTorso.setAttribute('transform', 'rotate(' + lean.toFixed(2) + ' 205 560) translate(0 ' + breath.toFixed(2) + ')');

    var scBase = 0.62 + 0.38 * power;
    opScreen.setAttribute('opacity', (scBase * (0.9 + 0.1 * Math.sin(T * 1.6))).toFixed(3));
    opScreenGlow.setAttribute('opacity', (power * (0.28 + 0.12 * (0.5 + 0.5 * Math.sin(T * 1.4)))).toFixed(3));
    var sp = (T / 2.4) % 1;
    opScan.setAttribute('y', lerp(0, 30, sp).toFixed(1));
    opScan.setAttribute('opacity', (Math.sin(Math.PI * sp) * 0.4 * power).toFixed(2));
    for (var k = 0; k < buttonKids.length; k++) {
      var on = 0.5 + 0.5 * Math.sin(T * 2.4 + k * 1.9);
      buttonKids[k].setAttribute('opacity', (0.55 + 0.45 * on * power).toFixed(2));
    }
  }

  // ── Ambient-пятна, пыль, параллакс ────────────────────────────────────────
  var dust = [];
  (function () {
    for (var i = 0; i < 24; i++) {
      var c = mk('circle', { cx: 0, cy: 0, r: rand(0.6, 1.7).toFixed(2), fill: '#c9f8fb', opacity: 0 }, dustLayer);
      dust.push({
        el: c, x: rand(70, 1270), y: rand(56, 706), ph: rand(0, 6.28),
        sp: rand(0.14, 0.42), dx: rand(7, 22), dy: rand(5, 15),
        base: rand(0.05, 0.2), tw: rand(0.5, 1.5)
      });
    }
  })();
  function updateDust() {
    for (var k = 0; k < dust.length; k++) {
      var d = dust[k];
      d.el.setAttribute('cx', (d.x + Math.sin(RT * d.sp + d.ph) * d.dx).toFixed(1));
      d.el.setAttribute('cy', (d.y + Math.cos(RT * d.sp * 0.8 + d.ph * 1.6) * d.dy).toFixed(1));
      d.el.setAttribute('opacity', Math.max(0, d.base * (0.55 + 0.45 * Math.sin(RT * d.tw + d.ph))).toFixed(3));
    }
  }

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
  resetBtn.addEventListener('click', function () { count = 0; trayCount.textContent = '0'; bump = 0; flash = 0; resetBtn.blur(); });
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

    // Спавн динамики (по времени сцены — на паузе замирает)
    if (T > outNext && power > 0.35) {
      spawnFlight();
      outNext = T + rand(1.05, 1.65);
    }
    sparkAcc += dT * 24 * (0.35 + 0.65 * power);
    while (sparkAcc >= 1) { sparkAcc -= 1; if (power > 0.12) spawnSpark(); }
    ringAcc += dT * 0.7 * power;
    while (ringAcc >= 1) { ringAcc -= 1; if (power > 0.2) spawnRing(); }

    updateIncCards();
    updateGhosts();
    updateResume();
    updateBeam();
    updateOutDocs();
    updateFlight();
    updateOperator();

    // Ambient-пятна
    ambientA.setAttribute('opacity', (0.5 + 0.5 * power * (0.8 + 0.15 * Math.sin(T * 0.8))).toFixed(3));
    ambientB.setAttribute('opacity', (0.5 + 0.5 * power * (0.8 + 0.15 * Math.sin(T * 0.95 + 1.4))).toFixed(3));

    // Ящик: подпрыгивает стопка, вспыхивает рамка
    bump *= Math.exp(-dt * 7);
    flash *= Math.exp(-dt * 6);
    trayStack.setAttribute('transform', 'translate(1050 ' + (378 - 6.5 * bump).toFixed(2) + ')');
    trayFlash.setAttribute('opacity', (flash * 0.85).toFixed(3));

    // Искры/кольца живут по реальному времени (догорают и на паузе)
    updateDynamicSparks(dt);
    updateDust();

    // Параллакс фона
    px += (tpx - px) * Math.min(1, dt * 4);
    py += (tpy - py) * Math.min(1, dt * 4);
    structure.setAttribute('transform', 'translate(' + (-px * 2.1).toFixed(2) + ' ' + (-py * 1.4).toFixed(2) + ')');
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

  // В обычном режиме сразу запускаем один документ в полёте, чтобы сцена не «просыпалась».
  if (!reduced) {
    var first = spawnFlight();
    if (first) {
      first.t0 = T - 1.0;   // документ уже на середине дуги
      outNext = 1.15;
    }
  }

  update(0);
  window.requestAnimationFrame(frame);
})();
