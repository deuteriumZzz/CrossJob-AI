// Сцена «GetMatch» — «Карьерный маршрут» (векторная ночная редакция).
// Графика — готовый SVG (путешественник у золотой дороги и трёх фиолетовых
// ответвлений: монеты, Wi-Fi/ноутбук, рост; впереди — оффер с портфелем).
// Скрипт оживляет слои без библиотек и без тяжёлых фильтров на движущихся
// объектах:
//   — по золотой дороге бегут блики и пакеты, точки маршрута мерцают;
//   — путешественник шагает на месте, рюкзак и руки качаются, глаз на старте
//     смотрит по сторонам;
//   — станции (монеты, Wi-Fi, рост) дышат, булавки покачиваются, столбики
//     роста растут, ноутбук мерцает;
//   — вакансия проигрывается только по настоящему событию — verdicts(ok, cut):
//     отклик — пакет летит по золотой дороге к офферу, отсев — маршрут тускнеет
//     и путешественник спотыкается;
//   — состояние площадки — state(s): старт — глаз на постаменте открывается,
//     дорога загорается от постамента к офферу; поиск — путешественник смотрит
//     по сторонам, станции подсвечиваются по очереди; отсев — пакет сворачивает
//     на фиолетовое ответвление и тает в тумане; пауза — путешественник
//     садится; ожидание — дорога тускнеет, светятся только точки маршрута;
//     лимит — портфель набит листами; сбой — глаз мигает;
//   — цифры в сцене — info(): статус и счёт выбиты на постаменте старта,
//     «отсев» — на стене справа внизу. Неактивная площадка — сцена стоит.
//
// Наружу: window.GetMatchStage = { mount, update, info, verdicts, state, unmount }.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="gm-svg" viewBox="0 0 1672 941" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Карьерный маршрут</title>
  <desc>Путешественник у золотой дороги и трёх фиолетовых ответвлений.</desc>
  <defs>
    <clipPath id="cp-frame"><rect x="11" y="11" width="1650" height="918" rx="34"/></clipPath>
    <linearGradient id="cp-sky" x2=".54" y2="1"><stop stop-color="#1d2230"/><stop offset="1" stop-color="#262637"/></linearGradient>
    <linearGradient id="cp-wall" x2=".8" y2=".72"><stop stop-color="#393452"/><stop offset=".5" stop-color="#2c2d40"/><stop offset="1" stop-color="#252636"/></linearGradient>
    <linearGradient id="cp-dark-wall" x2=".65" y2="1"><stop stop-color="#302e47"/><stop offset="1" stop-color="#222433"/></linearGradient>
    <linearGradient id="cp-violet" x2=".88" y2=".38"><stop stop-color="#504575"/><stop offset=".51" stop-color="#6c5895"/><stop offset="1" stop-color="#7964a5"/></linearGradient>
    <linearGradient id="cp-hills" x2=".67" y2="1"><stop stop-color="#514272"/><stop offset="1" stop-color="#352c53"/></linearGradient>
    <linearGradient id="cp-gold" x2=".87" y2=".55"><stop stop-color="#ffca66"/><stop offset=".45" stop-color="#f8b84c"/><stop offset="1" stop-color="#edab41"/></linearGradient>
    <linearGradient id="cp-outset" x2="1" y2=".15"><stop stop-color="#514675"/><stop offset=".67" stop-color="#54476d"/><stop offset="1" stop-color="#b38960"/></linearGradient>
    <radialGradient id="cp-amber"><stop stop-color="#ffcf64" stop-opacity=".9"/><stop offset=".4" stop-color="#f4a63d" stop-opacity=".46"/><stop offset="1" stop-color="#ffb84d" stop-opacity="0"/></radialGradient>
    <radialGradient id="cp-lilac"><stop stop-color="#b794f4" stop-opacity=".42"/><stop offset="1" stop-color="#a680df" stop-opacity="0"/></radialGradient>
    <linearGradient id="cp-paper" x2=".48" y2="1"><stop stop-color="#ffe1b0"/><stop offset="1" stop-color="#f6c57f"/></linearGradient>
    <linearGradient id="cp-clothes" x2=".7" y2=".88"><stop stop-color="#313344"/><stop offset="1" stop-color="#1b1f2d"/></linearGradient>
    <filter id="cp-soft-glow" x="-.2" y="-.45" width="1.4" height="1.9"><feGaussianBlur stdDeviation="20"/></filter>
    <radialGradient id="gm-lamp-glow"><stop stop-color="#ffd98a" stop-opacity=".95"/><stop offset=".45" stop-color="#ffc861" stop-opacity=".45"/><stop offset="1" stop-color="#ffc861" stop-opacity="0"/></radialGradient>
    <g id="cp-pin"><path d="M0 33C-12 20-25 12-25-7a25 25 0 0 1 50 0C25 12 12 20 0 33Z" fill="#292637" stroke="#a888db" stroke-width="2.5"/></g>
    <g id="cp-coin"><path d="M-13 0h26v6c0 7-26 7-26 0Z" fill="#bc8140"/><ellipse rx="13" ry="5.6" fill="#f8bf57" stroke="#d29949" stroke-width=".8"/></g>
  </defs>
  <rect width="1672" height="941" fill="#212332"/>
  <g clip-path="url(#cp-frame)">
    <rect x="11" y="11" width="1650" height="918" fill="url(#cp-sky)"/>
    <g id="cp-architecture">
      <path d="M536 11h385v198l-96 17v-65c-3-72-39-104-96-104-85 0-147 108-154 183l-39 8Z" fill="url(#cp-wall)"/>
      <path d="m99 84 173-20 145 22-174 21Z" fill="#393751"/>
      <path d="m244 106 173-21v145l-122 59v291l-96 54V330l45-11Z" fill="url(#cp-dark-wall)"/>
      <path d="m369 179 204-29 93 14-260 43Z" fill="#302f46"/>
      <path d="m405 205 261-41v282l-106 105V403c0-59-30-61-48-29-13 26-19 62-19 93v140l-96 28V389c0-95 98-69 98 2v10c0-66-98-101-98-11v245l-34 9V351c0-54-40-72-68-68v-27Z" fill="url(#cp-dark-wall)"/>
      <path d="m854 205 199-36 337 64-19 20-318-64-199 39Z" fill="#333149"/>
      <path d="m855 227 198-38 318 64v239l-100 37V391c0-90-92-105-92-24v188l-127 52V270c0-76-76-53-76 22v224l-121 51Z" fill="url(#cp-dark-wall)"/>
      <path d="m1442 378 219-68v113Z" fill="#3e3959"/><path d="m1442 378 219 43v305l-184 95-35-112Z" fill="#28283b"/>
      <path d="M11 435c92-78 204-34 252 57 35 66 24 139-9 195L11 624Z" fill="url(#cp-hills)"/>
      <path d="M11 548q221-67 348 46 79 70 112 170L11 801Z" fill="url(#cp-hills)"/>
      <path d="m11 480 241 60-241 38Z" fill="#343249"/><path d="m11 577 241-37v233L11 884Z" fill="#232536"/>
    </g>

    <g id="cp-left-stairs">
      <path d="m11 215 45-8 91 20v16l18 4v17l21 5v14l21 4v17l19 4v15l18 3-45 12-19-7v-16l-19-5v-17l-21-5v-17l-20-4v-15l-19-4v-14Z" fill="#2c2d41"/>
      <path d="m11 215 45-8 91 20-46 7Zm90 33 46-6 18 5-45 7Zm19 19 45-6 21 6-46 7Zm20 20 46-7 21 6-46 8Zm21 21 46-7 19 6-46 8Zm19 21 46-8 18 5-45 10Z" fill="#423a5a"/>
    </g>
    <g id="cp-wifi-bridge">
      <path d="M527 487q62-116 211-152 43-10 50-42l48 3q-1 46-72 66-98 26-167 90-42 44-52 107Z" fill="#534671"/>
      <path d="M547 511q66-108 212-147 59-15 75-44l-1 130-54 58v-89c0-75-104-34-104 58v124l-25 13V459c0-60-57-13-57 66v91l-48 27Z" fill="url(#cp-dark-wall)"/>
    </g>
    <g id="cp-coins-bridge">
      <path d="M327 267q55-14 105 4c58 13 150 19 185 56 40 42-7 72-46 109-51 48-24 101 14 136l-100 88c-57-38-96-92-94-140 1-57 54-90 118-125 39-22 59-43 42-57-42-35-166-33-224-71Z" fill="url(#cp-violet)"/>
      <path d="M392 526c4 47 31 85 94 128l95-82 12 32-112 94-33-37v-23c-15-33-27-29-29 2v45l-28-20Z" fill="url(#cp-dark-wall)"/>
    </g>
    <g id="cp-golden-bridge-structure">
      <path d="M463 642c160-66 285-185 418-225 132-41 321-42 439-95l-66-56h247v182l-152 59v-89c0-95-105-23-105 42v125l-47 36V477c0-117-172-50-172 47v161l-59 34V529c0-110-130-10-130 68v164l-27 7V623c0-101-88-5-88 39v130l-259 84Z" fill="url(#cp-wall)"/>
      <path d="M531 595c91-48 225-139 328-177 146-55 258-48 360-77 58-16 89-33 105-59l58-3c-8 56-60 77-154 99-111 27-217 27-317 89-115 72-199 142-299 201Z" fill="#fcb750" opacity=".42" filter="url(#cp-soft-glow)"/>
    </g>
    <path id="cp-golden-route" d="M438 624c110-32 248-104 325-157 80-61 155-74 252-92 90-16 157-21 219-42 48-16 78-32 93-59l55 2c-10 60-66 84-153 103-109 25-219 31-312 89-47 29-58 47-123 88-70 45-149 90-216 128Z" fill="url(#cp-gold)"/>
    <g id="cp-route-dots" fill="#fff0bd">
      <path d="M558 635c88-65 236-144 286-177 109-78 255-52 410-109 43-16 77-34 101-66" fill="none" stroke="#ffdf91" stroke-width="7.4" stroke-linecap="round" stroke-dasharray="0 33"/>
      <circle id="cp-route-dot-1" cx="582" cy="619" r="3.4"/><circle id="cp-route-dot-2" cx="609" cy="602" r="3.5"/><circle id="cp-route-dot-3" cx="843" cy="459" r="3.8"/><circle id="cp-route-dot-4" cx="1340" cy="302" r="3.5"/>
    </g>
    <g id="cp-growth-bridge">
      <path d="M614 687c154-50 308-95 434-75 126 11 241 59 326 55l54 24v201l-117-39V772c-55-62-129-98-203-97-87 1-99 41-98 79v175h-48V761c0-99-150-63-150 63v105h-68v-94c0-62-58-88-108-72Z" fill="url(#cp-wall)"/>
      <path d="M600 677c147-23 241-67 378-68 166-3 306 56 381 58l70 24-110 19c-98-13-181-53-289-54-144-6-254 66-405 71Z" fill="url(#cp-violet)"/>
      <path d="m1355 650 44-7v-15l24-5v-16l41-8 23 7v22l-17 4v16l-20 5v17l-21 4v17l-74-24Z" fill="#4f416f"/>
      <path d="m1355 650 44-8 51 23-22 8Zm22-22 46-8 47 25-21 5Zm22-21 43-9 45 25-17 7Z" fill="#74609f"/>
    </g>
    <g id="cp-start-plinth">
      <path d="M12 772q160-62 373-106l57 50-45 59q-132 62-251 154H12Z" fill="url(#cp-dark-wall)"/>
      <path d="M12 772q164-65 373-106l83 25c-142 64-307 139-456 215Z" fill="url(#cp-outset)"/>
      <path d="M353 683h286v246H371V789l-73 40v100h-47V856l-103 73H12v-23Z" fill="url(#cp-dark-wall)"/>
      <path d="M466 731q58 16 172-47v245H466Z" fill="#39344d" opacity=".5"/>
      <g font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" text-anchor="middle">
        <text id="gm-say" x="505" y="790" font-size="22" font-weight="700" fill="#f8bf57"></text>
        <text id="gm-hint" x="505" y="812" font-size="12" fill="#c9b6e6" opacity=".85"></text>
      </g>
      <ellipse cx="496" cy="685" rx="143" ry="67" fill="url(#cp-gold)" stroke="#f5c469" stroke-width="1.25"/>
      <path d="m487 665-79 50-47-2 111-49Z" fill="#956638" opacity=".22"/>
      <g id="cp-start-eye" transform="translate(498 708)">
        <ellipse rx="45" ry="21" fill="#252637"/><path d="M-27 0Q0-20 25 0 0 20-27 0Z" fill="#e4b270"/><ellipse cy=".5" rx="10" ry="7.4" fill="#242733"/>
      </g>
    </g>
    <g id="cp-coins-station">
      <ellipse cx="349" cy="250" rx="96" ry="76" fill="url(#cp-lilac)"/>
      <ellipse cx="350" cy="256" rx="72" ry="17.5" fill="#5a4c7c"/><ellipse cx="350" cy="254" rx="47" ry="9" fill="#9c80be" opacity=".51"/>
      <path d="M291 254v-44a56 56 0 0 1 112 0v43" fill="none" stroke="#ab87dd" stroke-width="2.5"/>
      <g id="cp-coins-pin" transform="translate(347 131) scale(.94)"><use href="#cp-pin"/><circle cy="-7" r="9.5" fill="none" stroke="#ab87dd" stroke-width="2.5"/></g>
      <ellipse cx="348" cy="247" rx="45" ry="24" fill="url(#cp-amber)" opacity=".58"/>
      <g id="cp-coin-stack-left" transform="translate(331 232)"><use href="#cp-coin" y="13"/><use href="#cp-coin" y="7"/><use href="#cp-coin"/></g>
      <g id="cp-coin-stack-right" transform="translate(362 213)"><use href="#cp-coin" y="32"/><use href="#cp-coin" y="25"/><use href="#cp-coin" y="18"/><use href="#cp-coin" y="11"/><use href="#cp-coin" y="5"/><use href="#cp-coin"/></g>
    </g>
    <g id="cp-wifi-station">
      <ellipse cx="814" cy="258" rx="95" ry="90" fill="url(#cp-lilac)"/>
      <ellipse cx="815" cy="284" rx="84" ry="21" fill="#5e4f84"/><ellipse cx="815" cy="283" rx="50" ry="9.5" fill="#977dc0" opacity=".66"/>
      <path d="M752 282v-44a63 63 0 0 1 126 0v44" fill="none" stroke="#aa86df" stroke-width="2.6"/>
      <g id="cp-wifi-pin" transform="translate(817 145)"><use href="#cp-pin"/><path d="M-14-4Q0-17 14-4m-9 5q-5-5-10 0" fill="none" stroke="#ab87db" stroke-width="2.8" stroke-linecap="round"/><circle cy="8" r="3" fill="#ab87db"/></g>
      <g id="cp-laptop" fill="none" stroke="#fac052" stroke-width="2.6">
        <rect x="786" y="234" width="60" height="39" rx="2" fill="#282638"/><path d="M785 273h61l5 5h-70Z" fill="#efb14a" stroke-width="1.3"/>
        <path d="M803 250q13-13 26 0m-20 5q7-7 14 0" stroke-linecap="round"/><circle cx="816" cy="261" r="2.5" fill="#fac052" stroke="none"/>
      </g>
    </g>
    <g id="cp-growth-station">
      <ellipse cx="1511" cy="572" rx="106" ry="91" fill="url(#cp-lilac)"/>
      <ellipse cx="1511" cy="598" rx="90" ry="23" fill="#66558a"/><ellipse cx="1512" cy="597" rx="52" ry="10" fill="#967db9" opacity=".63"/>
      <path d="M1449 594v-45a64 64 0 0 1 128 0v45" fill="none" stroke="#ab87dc" stroke-width="2.5"/>
      <g id="cp-growth-pin" transform="translate(1512 456)"><use href="#cp-pin"/><path d="m-13 8 8-8 5 4L11-10m-8 2 9-4-1 9" fill="none" stroke="#ac88dc" stroke-width="2.7" stroke-linejoin="round"/></g>
      <g id="cp-growth-bars" fill="url(#cp-gold)"><rect id="cp-growth-bar-1" x="1485" y="566" width="15" height="21" rx="2.5"/><rect id="cp-growth-bar-2" x="1507" y="558" width="15" height="29" rx="2.5"/><rect id="cp-growth-bar-3" x="1528" y="544" width="15" height="43" rx="2.5"/><rect x="1480" y="585" width="68" height="6" rx="2" fill="#443958"/></g>
      <path id="cp-growth-arrow" d="M1486 555q33-9 49-31m-9-4 15-5-1 17" fill="none" stroke="#f9be53" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <g id="cp-destination">
      <ellipse id="cp-destination-glow" cx="1400" cy="214" rx="236" ry="176" fill="url(#cp-amber)"/>
      <ellipse cx="1377" cy="264" rx="123" ry="29" fill="url(#cp-gold)"/>
      <path id="cp-destination-trail" d="M1440 224c55-14 95-44 61-68" fill="none" stroke="#ffc351" stroke-width="3" stroke-linecap="round"/>
      <g id="cp-success-card" transform="translate(1410 89) rotate(8) skewX(-8)">
        <rect width="98" height="93" rx="9" fill="url(#cp-paper)" stroke="#ffe4b3" stroke-width="1.5"/>
        <path d="M21 31h55m-55 16h55m-55 15h32" stroke="#a37d60" stroke-width="6" stroke-linecap="round"/>
      </g>
      <g id="cp-success-check" transform="translate(1499 100)"><circle r="23" fill="#f8b84c"/><path d="m-10 0 7 7 13-14" fill="none" stroke="#2f2a34" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/></g>
      <g id="cp-briefcase" stroke-linejoin="round">
        <path d="M1349 190v-8q0-10 9-10h25q9 0 9 10v8" fill="none" stroke="#292736" stroke-width="7"/>
        <rect x="1313" y="186" width="115" height="81" rx="10" fill="#232532" stroke="#e9ac4c" stroke-width="1.6"/>
        <path d="M1314 210q0 13 11 13h90q12 0 12-13" fill="none" stroke="#f7bb58" stroke-width="2.6"/>
        <rect x="1360" y="215" width="21" height="21" rx="4" fill="#f6b64a"/>
      </g>
    </g>
    <g id="cp-traveler" fill="url(#cp-clothes)" stroke-linejoin="round">
      <g id="cp-traveler-legs"><path id="cp-traveler-leg-left" d="M460 548h26l-4 46-8 61-17 1 1-37Z"/><path id="cp-traveler-leg-right" d="m481 546 30 8-4 56-3 48-17 4-3-58Z"/><path d="m459 652 15 1 3 5 9 3q5 6-8 8l-17 4q-6 0-5-6Zm30 5 15-2 4 7 12 4q6 6-4 8l-22 5q-9 1-8-5Z" fill="#1d202d"/></g>
      <g id="cp-traveler-head"><path d="M475 449h22v25l-24 4Z" fill="#30303a"/><path d="M474 459q-10-9-5-21-2-5 4-9l-1 6q8-14 22-9l7 2 3-3 1 6q4 3 0 10h-4l2 10-3 11q-11 8-26-3Z" fill="#242533"/></g>
      <path id="cp-traveler-torso" d="M467 467q16-8 36 6 12 12 11 38l-4 41q-18 18-53 5l-4-49q-3-28 14-41Z" stroke="#343143" stroke-width="1.5"/>
      <g id="cp-traveler-backpack"><path d="M460 488q8-15 15-16 11-1 24 7-12 2-19 16l-7 47-26-5q-6-1-5-9l2-30q1-10 16-10Z" fill="#bf8837"/><path d="m443 520 31 6-2 5-30-6" fill="#332b2b"/><path d="M443 527l34 5-1 13q-1 6-7 5l-22-5q-6-1-5-8Z" fill="#cb8f39"/><path d="M475 492q13-16 22-14" fill="none" stroke="#c4944e" stroke-width="4"/></g>
      <g id="cp-traveler-arm">
        <path d="M498 485q11-2 15 16l3 22q6 17 4 24-3 8-10 14l-11-11q3-8-1-19l-4-21q-3-17 4-25Z" stroke="#343446" stroke-width="1.3"/>
        <g id="gm-lantern">
          <circle id="gm-lantern-glow" cx="506" cy="582" r="42" fill="url(#gm-lamp-glow)" opacity="0"/>
          <path d="M499 566q7-9 14 0" fill="none" stroke="#2a2638" stroke-width="2.4"/>
          <path d="M500 570h12l2 4-2 18h-12l-2-18Z" fill="#3b3352" stroke="#1d1a27" stroke-width="1.6"/>
          <rect id="gm-lantern-flame" x="502.5" y="575" width="7" height="13" rx="3" fill="#ffe7a8" opacity=".25"/>
          <path d="M499 592h14" stroke="#1d1a27" stroke-width="2.2" stroke-linecap="round"/>
        </g>
      </g>
    </g>
    <g id="cp-foreground-hills">
      <path d="M1182 735l246-44v236l-246-109Z" fill="#303047"/>
      <path d="M1182 735l246 103v91h-246Z" fill="#242635"/>
      
      <path d="M895 929c106-119 253-112 345 0Z" fill="url(#cp-hills)"/>
      <path d="M1390 929c22-128 133-225 271-219v219Z" fill="url(#cp-hills)"/>
    </g>
  </g>
  <rect x="11.8" y="11.8" width="1648.4" height="916.4" rx="33" fill="none" stroke="#725593" stroke-opacity=".67" stroke-width="2.1"/>
</svg>`;

  const NS = 'http://www.w3.org/2000/svg';
  let queue = []; // вердикты с сервера, по одной вакансии за раз
  const STATIONS = [{ x: 350, y: 256 }, { x: 815, y: 284 }, { x: 1511, y: 598 }];
  const DEST = { x: 1400, y: 214 };

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  function mk(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function setT(el, v) { if (el) el.setAttribute('transform', v); }
  function setO(el, v) { if (el) el.setAttribute('opacity', v); }
  function smooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

  // ── Состояние стадии ───────────────────────────────────────────────────────
  let mode = 'idle';
  let props = { mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null };
  let approvedCount = 0, rejectedCount = 0;
  let T = 0, last = 0, speed = 0, tick = 0, activeLevel = 0;
  let looping = false, rafId = 0, io = null, reducedTimer = 0, reducedNext = 0.6, cleanup = [];
  let E = null, svg = null, fxHtml = null, host = null, root = null;
  let jobs = [], nextJobT = 0, seq = 0;
  let jobPulse = 0, checkPop = 0, destFlash = 0, routeDim = 0, stumble = 0;
  let stationPulse = [0, 0, 0, 0], activeStation = -1;
  let walkAcc = 0;
  let motes = [], sparks = [], rings = [];
  let packet = { el: null, active: false, t0: 0, dur: 1.35, stage: -1 };
  // Сценарии по состоянию — в реальном времени, даже когда смена стоит
  let raiseT = -1, lantK = 0, posts = [];
  let st = '', clock = 0, eyeK = 1, revealT = -1, sit = 0, night = 0, full = 0, stepK = 0, nextScan = 0, scanI = 0;
  let eyeLid = null, reveal = null, papers = null, offer = null, fog = [], blinkAnim = null;

  // ── bind: ссылки на элементы, пулы и настройки ─────────────────────────────
  function bind() {
    const q = id => svg.querySelector('#' + id);
    const goldenRoute = q('cp-golden-route');
    const routeDots = q('cp-route-dots');
    const startEye = q('cp-start-eye');
    const barsWrap = q('cp-growth-bars');

    E = {
      goldenRoute: goldenRoute,
      routeLen: 0,
      routeHighlight: null,
      routeFlow: routeDots ? routeDots.querySelector('path') : null,
      routeDots: [q('cp-route-dot-1'), q('cp-route-dot-2'), q('cp-route-dot-3'), q('cp-route-dot-4')],
      destGlow: q('cp-destination-glow'),
      destTrail: q('cp-destination-trail'),
      successCard: q('cp-success-card'),
      successCheck: q('cp-success-check'),
      briefcase: q('cp-briefcase'),
      traveler: q('cp-traveler'),
      legs: q('cp-traveler-legs'),
      head: q('cp-traveler-head'),
      torso: q('cp-traveler-torso'),
      backpack: q('cp-traveler-backpack'),
      arm: q('cp-traveler-arm'), lantern: q('gm-lantern'), lantGlow: q('gm-lantern-glow'), lantFlame: q('gm-lantern-flame'),
      eyePupil: startEye ? startEye.querySelectorAll('ellipse')[1] : null,
      coinsPin: q('cp-coins-pin'),
      coinLeft: q('cp-coin-stack-left'),
      coinRight: q('cp-coin-stack-right'),
      wifiPin: q('cp-wifi-pin'),
      laptop: q('cp-laptop'),
      growthPin: q('cp-growth-pin'),
      growthArrow: q('cp-growth-arrow'),
      bars: [],
      stationGlows: [],
      fx: null
    };
    if (goldenRoute) {
      try { E.routeLen = goldenRoute.getTotalLength(); } catch (e) { E.routeLen = 0; }
      // Бегущий по дороге блик: клон пути поверх золотника, но под всеми
      // объектами сцены (вставляем сразу за оригиналом).
      try {
        const hl = goldenRoute.cloneNode(false);
        hl.removeAttribute('id');
        hl.setAttribute('fill', 'none');
        hl.setAttribute('stroke', '#ffe3a1');
        hl.setAttribute('stroke-width', '5');
        hl.setAttribute('stroke-linecap', 'round');
        hl.setAttribute('stroke-dasharray', '22 146');
        hl.setAttribute('opacity', '.62');
        goldenRoute.parentNode.insertBefore(hl, goldenRoute.nextSibling);
        E.routeHighlight = hl;
      } catch (e) { /* путь не критичен для остальной анимации */ }
    }
    [q('cp-coins-station'), q('cp-wifi-station'), q('cp-growth-station')].forEach(st => {
      E.stationGlows.push(st ? st.querySelector('ellipse') : null);
    });
    ['cp-growth-bar-1', 'cp-growth-bar-2', 'cp-growth-bar-3'].forEach(id => {
      const el = q(id);
      if (el) E.bars.push({ el: el, h: parseFloat(el.getAttribute('height')) || 20 });
    });
    if (barsWrap) E.barsWrap = barsWrap;

    // Свой слой поверх сцены (внутри clip-path рамки), чтобы искры и пыль не
    // вылезали за скруглённые края карточки.
    const clip = svg.querySelector('g[clip-path="url(#cp-frame)"]') || svg;
    E.fx = mk('g', { id: 'cp-fx' }, null);
    clip.appendChild(E.fx);

    motes = [];
    for (let i = 0; i < 16; i++) {
      const c = mk('circle', { r: rand(1.1, 2.4).toFixed(1), fill: i % 3 === 0 ? '#c9b1ff' : '#ffd98a', opacity: '0' }, E.fx);
      motes.push({
        el: c,
        x: rand(300, 1560), y: rand(150, 800),
        ph: rand(0, 6.28), sp: rand(0.25, 0.68),
        dx: rand(6, 18), dy: rand(8, 22),
        base: rand(0.14, 0.38), tw: rand(0.7, 1.8)
      });
    }
    sparks = [];
    for (let i = 0; i < 20; i++) {
      const c = mk('circle', { r: rand(1.4, 3).toFixed(1), fill: i % 4 === 0 ? '#d5bcff' : '#ffe0a0', opacity: 0 }, E.fx);
      c.style.display = 'none';
      sparks.push({ el: c, active: false });
    }
    rings = [];
    for (let i = 0; i < 5; i++) {
      const c = mk('circle', { r: 8, fill: 'none', stroke: '#f8c15c', 'stroke-width': 1.8, opacity: 0 }, E.fx);
      c.style.display = 'none';
      rings.push({ el: c, active: false });
    }

    packet = { el: null, active: false, t0: 0, dur: 1.35, stage: -1 };
    packet.el = mk('g', {}, E.fx);
    mk('circle', { r: 22, fill: 'url(#cp-amber)' }, packet.el);
    mk('circle', { r: 4.5, fill: '#fff1c2' }, packet.el);
    packet.el.style.display = 'none';

    // глаз: веко — само золотое яблоко со зрачком сжимается по вертикали
    const eye = startEye;
    if (eye) {
      eyeLid = mk('g', {}, eye);
      [...eye.children].slice(1).forEach(ch => { if (ch !== eyeLid) eyeLid.appendChild(ch); });
    }
    // дорога загорается от постамента к офферу
    if (goldenRoute) {
      reveal = goldenRoute.cloneNode(false);
      reveal.removeAttribute('id');
      reveal.setAttribute('fill', 'none'); reveal.setAttribute('stroke', '#ffe9b0'); reveal.setAttribute('stroke-width', '16');
      reveal.setAttribute('stroke-linecap', 'round'); reveal.setAttribute('opacity', '0');
      const L = E.routeLen || 1200;
      reveal.setAttribute('stroke-dasharray', L + ' ' + L); reveal.setAttribute('stroke-dashoffset', L);
      goldenRoute.parentNode.insertBefore(reveal, (E.routeHighlight || goldenRoute).nextSibling);
    }
    // портфель набит — листы торчат сверху (лимит)
    if (E.briefcase) {
      papers = mk('g', { opacity: 0 }, null);
      [[1328, -6], [1356, 4], [1388, -3]].forEach(([x, r]) => mk('rect', { x, y: 158, width: 30, height: 36, rx: 3, fill: '#fff6e0', stroke: '#e9ac4c', 'stroke-width': 1.5, transform: `rotate(${r} ${x + 15} 190)` }, papers));
      E.briefcase.insertBefore(papers, E.briefcase.firstChild);
    }
    // лист оффера с галочкой — взлетает из портфеля
    offer = { el: mk('g', { style: 'display:none' }, E.fx), on: false };
    mk('rect', { x: -20, y: -25, width: 40, height: 50, rx: 4, fill: '#fff6e0', stroke: '#f7bb58', 'stroke-width': 2 }, offer.el);
    mk('path', { d: 'M-9 2l6 6 12-13', fill: 'none', stroke: '#3fbf7f', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, offer.el);
    // туман на ответвлении
    fog = [];
    for (let i = 0; i < 6; i++) { const c = mk('circle', { r: 10, fill: '#a68be8', opacity: 0 }, E.fx); c.style.display = 'none'; fog.push({ el: c, on: false }); }

    T = 0; last = 0; tick = 0; walkAcc = 0;
    jobPulse = 0; checkPop = 0; destFlash = 0; routeDim = 0; stumble = 0;
    stationPulse = [0, 0, 0, 0]; activeStation = -1;
    jobs = []; nextJobT = 0; seq = 0;
  }

  // ── Частицы и вспышки ──────────────────────────────────────────────────────
  function burstAt(x, y, n) {
    if (!E || REDUCE) return;
    for (let j = 0; j < n; j++) {
      let s = null;
      for (let k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
      if (!s) break;
      const a = rand(-Math.PI, Math.PI), sp = rand(28, 135);
      s.active = true;
      s.x = x + rand(-5, 5); s.y = y + rand(-5, 5);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 28;
      s.age = 0; s.life = rand(0.38, 0.88);
      s.el.style.display = '';
    }
  }
  function ringAt(x, y, color, size) {
    if (!E || REDUCE) return;
    let r = null;
    for (let k = 0; k < rings.length; k++) if (!rings[k].active) { r = rings[k]; break; }
    if (!r) return;
    r.active = true; r.age = 0; r.life = 0.82; r.max = size || 54;
    r.el.setAttribute('cx', x); r.el.setAttribute('cy', y);
    r.el.setAttribute('stroke', color || '#f8c15c');
    r.el.style.display = '';
  }

  function chip(text) {
    if (!fxHtml) return;
    const c = document.createElement('span');
    c.className = 'gm-why';
    c.textContent = '✕ ' + text;
    fxHtml.append(c);
    setTimeout(() => c.remove(), 1700);
  }

  function routePoint(p) {
    p = clamp(p, 0, 1);
    if (E && E.goldenRoute && E.routeLen > 1) {
      try {
        const pt = E.goldenRoute.getPointAtLength(p * E.routeLen);
        return { x: pt.x, y: pt.y };
      } catch (e) { /* fall через прямую */ }
    }
    return { x: lerp(438, 1470, p), y: lerp(624, 170, p) };
  }

  function spawnPacket(cutTo) {
    if (!packet.el || REDUCE) return;
    packet.active = true;
    packet.t0 = T;
    packet.dur = 1.35;
    packet.stage = -1;
    packet.cut = cutTo === undefined ? -1 : cutTo; // номер станции, куда свернёт отсеянный пакет
    packet.el.style.display = '';
    burstAt(438, 624, 4);
  }

  // ── Вакансии: каждые intervalMs — одобрена (70%) или отсеяна (30%) ─────────
  function updateJobs() {
    if (queue.length && T >= nextJobT) {
      const st = seq % 3;
      seq++;
      activeStation = st;
      stationPulse[st] = Math.max(stationPulse[st], 0.7);
      jobPulse = 1;
      jobs.push({ t0: T, approved: queue.shift(), decided: false, done: false, dueAt: 0, station: st });
      nextJobT = T + 1.8;
    }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const age = T - job.t0;
      if (!job.decided && age >= 0.85) {
        job.decided = true;
        if (job.approved) {
          job.dueAt = T + 1.35;
          spawnPacket();
        } else {
          job.dueAt = T + 0.85;
          spawnPacket(job.station);
        }
      }
      if (job.decided && !job.done && T >= job.dueAt) {
        job.done = true;
        if (job.approved) {
          approvedCount++;
          try { props.onApprovedCountChange?.(approvedCount); } catch (e) { /* колбэк не должен ломать сцену */ }
        } else {
          rejectedCount++;
          try { props.onRejectedCountChange?.(rejectedCount); } catch (e) { /* колбэк не должен ломать сцену */ }
        }
      }
    }
    if (jobs.some(j => j.done)) jobs = jobs.filter(j => !j.done);
  }

  function updatePackets() {
    if (!packet.active || !packet.el) return;
    const t = (T - packet.t0) / packet.dur;
    if (packet.cut >= 0) { // отсев: пакет сворачивает на фиолетовое ответвление и тает в тумане
      const S0 = routePoint(0.18), S1 = STATIONS[packet.cut];
      let x, y, op = 1;
      if (t < 0.3) { const p0 = routePoint(0.18 * t / 0.3); x = p0.x; y = p0.y; }
      else {
        const k = clamp((t - 0.3) / 0.7, 0, 1), cx = (S0.x + S1.x) / 2, cy = Math.min(S0.y, S1.y) + 40;
        x = (1 - k) * (1 - k) * S0.x + 2 * k * (1 - k) * cx + k * k * S1.x;
        y = (1 - k) * (1 - k) * S0.y + 2 * k * (1 - k) * cy + k * k * S1.y;
        op = 1 - k;
        if (packet.stage < 0) { packet.stage = 0; stumble = 1; routeDim = 1; }
        if (k > 0.6 && packet.stage < 1) { packet.stage = 1; fogAt(x, y); }
      }
      if (t >= 1) { packet.active = false; packet.el.style.display = 'none'; return; }
      setT(packet.el, `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(.8)`);
      setO(packet.el, op.toFixed(3));
      packet.el.firstChild.setAttribute('fill', t > 0.3 ? '#9b7fe0' : 'url(#cp-amber)');
      return;
    }
    packet.el.firstChild.setAttribute('fill', 'url(#cp-amber)');
    if (t >= 1) {
      packet.active = false;
      packet.el.style.display = 'none';
      if (!REDUCE) {
        destFlash = 1; checkPop = 1; stationPulse[3] = 1;
        burstAt(DEST.x, DEST.y, 10);
        ringAt(DEST.x, DEST.y, '#ffe3a1', 68);
        if (offer) { offer.on = true; offer.t0 = clock; offer.el.style.display = ''; } // из портфеля взлетает лист оффера
      }
      return;
    }
    const pr = clamp(t, 0, 1);
    const pt = routePoint(pr);
    const sc = 0.78 + 0.55 * Math.sin(Math.PI * pr);
    setT(packet.el, `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)}) scale(${sc.toFixed(2)})`);
    setO(packet.el, (Math.min(1, t / 0.08) * (t > 0.94 ? Math.max(0, (1 - t) / 0.06) : 1)).toFixed(3));
    const st = t < 0.34 ? 0 : t < 0.68 ? 1 : 2;
    if (st > packet.stage) {
      packet.stage = st;
      stationPulse[st] = 1;
      ringAt(STATIONS[st].x, STATIONS[st].y, '#f6c765', 52);
    }
  }

  // ── Кадр сцены ─────────────────────────────────────────────────────────────
  function decayPulses(dt) {
    jobPulse *= Math.exp(-dt * 3.2);
    checkPop *= Math.exp(-dt * 4.0);
    destFlash *= Math.exp(-dt * 3.0);
    routeDim *= Math.exp(-dt * 3.4);
    stumble *= Math.exp(-dt * 5.0);
    for (let i = 0; i < 4; i++) stationPulse[i] *= Math.exp(-dt * 2.4);
  }

  function updateScene(dt) {
    if (!E) return;
    const t = T, act = activeLevel;

    // Бегущий блик и пунктир на золотой дороге.
    if (E.routeHighlight) E.routeHighlight.setAttribute('stroke-dashoffset', (-(t * 46) % 168).toFixed(2));
    if (E.routeFlow) E.routeFlow.setAttribute('stroke-dashoffset', (-(t * 20) % 33).toFixed(2));
    for (let i = 0; i < E.routeDots.length; i++) {
      const d = E.routeDots[i];
      if (!d) continue;
      setO(d, (0.42 + 0.58 * (0.5 + 0.5 * Math.sin(t * 2.3 + i * 1.6))).toFixed(3));
    }

    // Финиш: маяк-оффер, карточка с галочкой и портфель.
    const dimF = 1 - 0.5 * clamp(routeDim, 0, 1);
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.3);
    setO(E.destGlow, (clamp(0.72 + 0.18 * pulse + 0.28 * destFlash + 0.08 * act + 0.25 * full, 0, 1) * dimF * (1 - 0.7 * night)).toFixed(3));
    const dgS = 1 + 0.05 * Math.sin(t * 1.4) + 0.12 * destFlash + 0.04 * act;
    setT(E.destGlow, `translate(1400 214) scale(${dgS.toFixed(3)}) translate(-1400 -214)`);
    const bob = Math.sin(t * 1.1) * 3 + act * Math.sin(t * 1.8) * 2;
    setT(E.successCard, `translate(1410 ${(89 + bob).toFixed(2)}) rotate(${(8 + Math.sin(t * 0.8) * 2.4).toFixed(2)}) skewX(-8)`);
    const cs = 1 + 0.06 * Math.sin(t * 2.2) + 0.32 * checkPop + 0.08 * destFlash;
    setT(E.successCheck, `translate(1499 100) rotate(${(-7 * checkPop).toFixed(2)}) scale(${cs.toFixed(3)})`);
    setT(E.briefcase, `translate(0 ${(Math.sin(t * 1.15 + 1) * 2.0 - 4 * destFlash).toFixed(2)})`);
    if (E.destTrail) {
      E.destTrail.setAttribute('stroke-dasharray', '10 8');
      E.destTrail.setAttribute('stroke-dashoffset', (-(t * 22) % 18).toFixed(2));
      setO(E.destTrail, (0.72 + 0.24 * (0.5 + 0.5 * Math.sin(t * 2.1)) + 0.15 * destFlash).toFixed(3));
    }

    // Станции: свечение, булавки, стопки монет, столбики роста, ноутбук.
    for (let i = 0; i < 3; i++) {
      setO(E.stationGlows[i], clamp(0.76 + 0.18 * Math.sin(t * 1.4 + i * 1.3) + 0.3 * stationPulse[i], 0, 1).toFixed(3));
    }
    setT(E.coinsPin, `translate(347 ${(131 + Math.sin(t * 1.6) * 2.4).toFixed(2)}) scale(.94) rotate(${(Math.sin(t * 1.2 + 0.4) * 4).toFixed(2)})`);
    setT(E.wifiPin, `translate(817 ${(145 + Math.sin(t * 1.5 + 1) * 2.4).toFixed(2)}) rotate(${(Math.sin(t * 1.1 + 1.2) * 4).toFixed(2)})`);
    setT(E.growthPin, `translate(1512 ${(456 + Math.sin(t * 1.7 + 2) * 2.6).toFixed(2)}) rotate(${(Math.sin(t * 1.3 + 2.2) * 4).toFixed(2)})`);
    setT(E.coinLeft, `translate(331 ${(232 + Math.sin(t * 1.8) * 1.5).toFixed(2)})`);
    setT(E.coinRight, `translate(362 ${(213 + Math.sin(t * 1.9 + 0.8) * 1.6 - 2 * stationPulse[0]).toFixed(2)})`);
    for (let i = 0; i < E.bars.length; i++) {
      const b = E.bars[i];
      const f = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(t * 2.0 + i * 0.9)) + 0.12 * stationPulse[2] + 0.06 * act;
      const h = b.h * clamp(f, 0.45, 1.35);
      b.el.setAttribute('height', h.toFixed(2));
      b.el.setAttribute('y', (587 - h).toFixed(2));
    }
    setO(E.growthArrow, (0.62 + 0.24 * (0.5 + 0.5 * Math.sin(t * 2.4)) + 0.22 * stationPulse[2]).toFixed(3));
    setT(E.growthArrow, `translate(${(Math.sin(t * 1.5) * 2).toFixed(2)} ${(-Math.sin(t * 1.2) * 1.6).toFixed(2)})`);
    setO(E.laptop, (0.82 + 0.16 * (0.5 + 0.5 * Math.sin(t * 2.7)) + 0.1 * act).toFixed(3));

    // Глаз на стартовой площадке смотрит по сторонам.
    if (E.eyePupil) setT(E.eyePupil, `translate(${(Math.sin(t * 0.9) * 6).toFixed(2)} ${(Math.sin(t * 0.7 + 1) * 1.6).toFixed(2)})`);

    // Путешественник шагает на месте; при одобрении — шире шаг, при отказе — спотыкается.
    walkAcc += dt * speed * (2.4 + act * 4.6);
    const s = Math.sin(walkAcc), c = Math.cos(walkAcc);
    const amp = 1.1 + act * 2.5;
    const walkBob = -Math.abs(Math.sin(walkAcc)) * (0.9 + act * 1.6) + Math.sin(t * 1.5) * 0.55;
    const stumbleRot = Math.sin(t * 38) * stumble * 1.8;
    const step = Math.sin(Math.PI * stepK) * 14; // шаг вперёд на старте
    const look = (st === 'run' && !jobs.length) ? Math.sin(clock * 1.7) * 7 : 0; // смотрит по сторонам
    const drop = 20 * sit; // присел отдохнуть: бёдра ниже ровно на столько, на сколько сжаты ноги
    setT(E.traveler, `translate(${(Math.sin(walkAcc * 0.5) * (0.8 + act * 1.2) + step).toFixed(2)} ${(walkBob - step * 0.25).toFixed(2)}) rotate(${stumbleRot.toFixed(2)} 488 660)`);
    setT(E.legs, `translate(488 679) scale(1 ${(1 - drop / 127).toFixed(3)}) translate(-488 -679) rotate(${(s * amp + step * 1.2).toFixed(2)} 488 552)`);
    setT(E.torso, `translate(0 ${drop.toFixed(1)}) rotate(${(-s * amp * 0.45 + 3 * sit).toFixed(2)} 490 552)`);
    // старт: поднимает фонарь вперёд и вверх — освещает дорогу, потом опускает
    let raise = 0;
    if (raiseT >= 0) {
      const k = (clock - raiseT) / 1.9;
      raise = k < 0.25 ? smooth(k / 0.25) : k < 0.7 ? 1 : 1 - smooth((k - 0.7) / 0.3);
      if (k >= 1) { raiseT = -1; raise = 0; }
    }
    const armRot = -s * amp * 2.0 + 8 * sit - 115 * raise;
    setT(E.arm, `translate(0 ${drop.toFixed(1)}) rotate(${armRot.toFixed(2)} 505 492)`);
    if (E.lantern) setT(E.lantern, `rotate(${(-armRot).toFixed(2)} 506 566)`); // фонарь висит отвесно
    if (E.lantGlow) { setO(E.lantGlow, (lantK * (0.55 + 0.35 * raise + 0.08 * Math.sin(clock * 5.3))).toFixed(3)); setT(E.lantGlow, `translate(506 582) scale(${(1 + 1.6 * raise).toFixed(3)}) translate(-506 -582)`); }
    if (E.lantFlame) setO(E.lantFlame, (0.25 + 0.75 * lantK).toFixed(3));
    setT(E.head, `translate(0 ${drop.toFixed(1)}) rotate(${(s * amp * 0.35 + look + 8 * sit).toFixed(2)} 487 476)`);
    setT(E.backpack, `translate(${(-34 * sit).toFixed(1)} ${(c * 0.5 + 124 * sit).toFixed(2)}) rotate(${(s * amp * 0.5 - 6 * sit).toFixed(2)} 470 505)`); // рюкзак снят и стоит у ног
    if (E.routeHighlight) setO(E.routeHighlight, (0.62 * (1 - night)).toFixed(3));

    // Пылинки в воздухе.
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const x = m.x + Math.sin(t * m.sp + m.ph) * m.dx;
      const y = m.y + Math.cos(t * m.sp * 0.8 + m.ph * 1.3) * m.dy;
      setT(m.el, `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      setO(m.el, (m.base * (0.32 + 0.68 * (0.5 + 0.5 * Math.sin(t * m.tw + m.ph)))).toFixed(3));
    }
  }

  function updateParticles(dt) {
    for (let k = 0; k < rings.length; k++) {
      const r = rings[k];
      if (!r.active) continue;
      r.age += dt;
      const p = r.age / r.life;
      if (p >= 1) { r.active = false; r.el.style.display = 'none'; continue; }
      const e = 1 - Math.pow(1 - p, 2.2);
      r.el.setAttribute('r', (8 + (r.max - 8) * e).toFixed(1));
      setO(r.el, ((1 - p) * 0.62).toFixed(3));
    }
    for (let k = 0; k < sparks.length; k++) {
      const s = sparks[k];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 90 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      setT(s.el, `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})`);
      setO(s.el, Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
  }

  function fogAt(x, y) {
    fog.forEach((f, i) => { f.on = true; f.t0 = clock; f.x = x + rand(-26, 26); f.y = y + rand(-16, 16); f.r = rand(18, 34); f.el.style.display = ''; });
  }
  const isOn = () => st === 'run' || st === 'error' || st === 'blocked' || queue.length > 0 || jobs.length > 0 || packet.active;
  const sitTarget = () => isOn() ? 0 : 1;
  function ease(v, t, k, dt) { return Math.abs(t - v) > 0.003 ? v + (t - v) * Math.min(1, dt * k) : t; }
  function updateScenes(dt) {
    if (!E) return;
    eyeK = ease(eyeK, isOn() || st === 'limit' ? 1 : 0.12, 5, dt);
    sit = ease(sit, sitTarget(), 2.4, dt);
    night = ease(night, st === 'sleep' ? 1 : 0, 1.6, dt);
    full = ease(full, st === 'limit' ? 1 : 0, 3, dt);
    stepK = Math.max(0, stepK - dt * 1.6);
    lantK = ease(lantK, isOn() || st === 'limit' ? 1 : 0, 3, dt);
    if (eyeLid) setT(eyeLid, `scale(1 ${eyeK.toFixed(3)})`);
    // дорога загорается от постамента к офферу
    if (reveal) {
      if (revealT >= 0) {
        const k = (clock - revealT) / 1.3, L = E.routeLen || 1200;
        reveal.setAttribute('stroke-dashoffset', (L * (1 - clamp(k, 0, 1))).toFixed(1));
        setO(reveal, (k < 1 ? 0.75 : Math.max(0, 0.75 * (1 - (k - 1) / 0.6))).toFixed(3));
        if (k >= 1.6) { revealT = -1; setO(reveal, 0); }
      }
    }
    // ожидание: дорога тускнеет, светятся только точки маршрута
    if (E.goldenRoute) setO(E.goldenRoute, (1 - 0.6 * night).toFixed(3));
    if (papers) setO(papers, full.toFixed(3));
    // поиск: станции подсвечиваются по очереди — сверка зарплаты, формата, грейда
    if (st === 'run' && mode === 'sending' && !jobs.length && clock >= nextScan) {
      stationPulse[scanI % 3] = 1; ringAt(STATIONS[scanI % 3].x, STATIONS[scanI % 3].y, '#c9b1ff', 44); scanI++; nextScan = clock + 1.1;
    }
    // лист оффера взлетает из портфеля
    if (offer && offer.on) {
      const k = clamp((clock - offer.t0) / 1.1, 0, 1);
      setT(offer.el, `translate(${(1370 + 18 * k).toFixed(1)} ${(190 - 110 * (1 - Math.pow(1 - k, 2))).toFixed(1)}) rotate(${(-10 + 18 * k).toFixed(1)}) scale(${(0.6 + 0.5 * k).toFixed(3)})`);
      setO(offer.el, (k < 0.75 ? 1 : (1 - k) / 0.25).toFixed(3));
      if (k >= 1) { offer.on = false; offer.el.style.display = 'none'; }
    }
    fog.forEach(f => {
      if (!f.on) return;
      const k = (clock - f.t0) / 1.4;
      if (k >= 1) { f.on = false; f.el.style.display = 'none'; return; }
      f.el.setAttribute('cx', f.x.toFixed(1)); f.el.setAttribute('cy', (f.y - 14 * k).toFixed(1));
      f.el.setAttribute('r', (f.r * (0.5 + k)).toFixed(1));
      setO(f.el, (0.34 * Math.sin(Math.PI * k)).toFixed(3));
    });
  }
  function scenesBusy() {
    return raiseT >= 0 || Math.abs(lantK - (isOn() || st === 'limit' ? 1 : 0)) > 0.003 ||
      Math.abs(eyeK - (isOn() || st === 'limit' ? 1 : 0.12)) > 0.003 || Math.abs(sit - sitTarget()) > 0.003 ||
      Math.abs(night - (st === 'sleep' ? 1 : 0)) > 0.003 || Math.abs(full - (st === 'limit' ? 1 : 0)) > 0.003 ||
      revealT >= 0 || stepK > 0 || (offer && offer.on) || fog.some(f => f.on) ||
      sparks.some(q => q.active) || rings.some(q => q.active);
  }

  function update(dt) {
    if (!E) return;
    tick++;
    decayPulses(dt);
    updateJobs();
    updateScene(dt);
    updatePackets();
    updateParticles(dt);
  }

  // ── Цикл requestAnimationFrame ─────────────────────────────────────────────
  function startLoop() {
    if (looping) return;
    looping = true; last = 0;
    rafId = window.requestAnimationFrame(frame);
  }
  function stopLoop() {
    looping = false;
    if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
    last = 0;
  }

  function frame(ts) {
    rafId = 0;
    if (!looping) return;
    if (!E || !host || !host.isConnected || !host.offsetWidth) { stopLoop(); return; }
    const now = ts / 1000;
    const dt = last ? Math.min(0.1, now - last) : 0.016;
    last = now;
    const busy = queue.length > 0 || jobs.length > 0 || packet.active;
    const target = mode === 'sending' || busy ? 1 : 0;
    if (target > speed) speed += (target - speed) * Math.min(1, dt * 3.2);
    else speed += (target - speed) * Math.min(1, dt * 5);
    if (!target && speed < 0.003) speed = 0;
    const actTarget = target;
    if (actTarget > activeLevel) activeLevel += (actTarget - activeLevel) * Math.min(1, dt * 2.6);
    else activeLevel += (actTarget - activeLevel) * Math.min(1, dt * 3.6);
    if (actTarget && activeLevel > 0.997) activeLevel = 1;
    if (!actTarget && activeLevel < 0.002) activeLevel = 0;
    T += dt * speed;
    clock += dt;
    updateScenes(dt);
    update(dt);
    if (!target && speed === 0 && activeLevel === 0 && !scenesBusy()) { stopLoop(); return; } // неактивна — сцена стоит
    if (looping) rafId = window.requestAnimationFrame(frame);
  }

  function setMode(m) {
    if (m !== 'idle' && m !== 'sending' && m !== 'paused') m = 'idle';
    const prev = mode;
    mode = m;
    if (m !== prev) wake();
  }
  function wake() { if (!REDUCE && host && host.offsetWidth) startLoop(); }

  // Состояние площадки: run | sleep | off | limit | error | blocked | login. animate — был переход
  function state(s, animate) {
    const prev = st;
    st = s;
    if (!E || REDUCE || s === prev) return;
    if (animate && s === 'run') { revealT = clock + 0.25; stepK = 1; raiseT = clock + 0.15; nextScan = clock + 1.8; }
    if (!animate) { eyeK = isOn() || s === 'limit' ? 1 : 0.12; lantK = isOn() || s === 'limit' ? 1 : 0; sit = sitTarget(); night = s === 'sleep' ? 1 : 0; full = s === 'limit' ? 1 : 0; }
    const warn = s === 'error' || s === 'blocked';
    if (warn && eyeLid && !blinkAnim) blinkAnim = eyeLid.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }, { opacity: 1 }], { duration: 900, iterations: Infinity });
    if (!warn && blinkAnim) { blinkAnim.cancel(); blinkAnim = null; }
    wake();
  }

  function info(d) {
    if (!E || !d) return;
    const q = id => svg.querySelector('#' + id);
    // вехи вдоль золотой дороги: столбик за долю дневного лимита, последний — у офиса
    const n = Math.max(1, Math.min(10, d.limit || 10));
    const lit = d.limit ? Math.min(n, Math.round(d.sent / d.limit * n)) : Math.min(n, d.sent || 0);
    if (posts.length !== n && E.routeLen) {
      posts.forEach(p => p.g.remove()); posts = [];
      let pMax = 0, xMax = -1; // дорога — замкнутый контур: идём по её верхнему краю до дальней точки
      for (let i = 0; i <= 200; i++) { const pt = E.goldenRoute.getPointAtLength(i / 200 * E.routeLen); if (pt.x > xMax) { xMax = pt.x; pMax = i / 200; } }
      for (let i = 0; i < n; i++) {
        const pt = E.goldenRoute.getPointAtLength((0.1 + 0.86 * (i + 1) / n) * pMax * E.routeLen);
        const sc = 1.15 - 0.45 * (i + 1) / n; // дальше — меньше
        const g = mk('g', { transform: `translate(${pt.x.toFixed(1)} ${(pt.y - 6).toFixed(1)}) scale(${sc.toFixed(2)})` }, E.goldenRoute.parentNode);
        const glow = mk('circle', { cx: 0, cy: -38, r: 22, fill: 'url(#gm-lamp-glow)', opacity: 0 }, g);
        mk('path', { d: 'M0 0v-32', stroke: '#2c2740', 'stroke-width': 4, 'stroke-linecap': 'round' }, g);
        const lamp = mk('circle', { cx: 0, cy: -38, r: 6.5, stroke: '#2c2740', 'stroke-width': 2 }, g);
        lamp.style.transformBox = 'fill-box'; lamp.style.transformOrigin = 'center';
        posts.push({ g, glow, lamp, on: null });
      }
    }
    posts.forEach((p, i) => {
      const on = i < lit, was = p.on;
      if (on === was) return;
      p.on = on;
      p.lamp.setAttribute('fill', on ? '#ffe7a8' : '#4a4266');
      setO(p.glow, on ? 0.45 : 0);
      if (on && was === false && !REDUCE) { // новая веха: фонарь вспыхивает
        p.lamp.animate([{ transform: 'scale(.4)' }, { transform: 'scale(1.7)' }, { transform: 'scale(1)' }], { duration: 600, easing: 'ease-out' });
        p.glow.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0.45 }], { duration: 1100 });
      }
    });
    q('gm-say').textContent = d.say || '';
    q('gm-hint').textContent = d.hint || '';
    q('gm-say').setAttribute('fill', d.warn ? '#ffb25a' : '#f8bf57');
  }
  function verdicts(ok, cut) {
    const add = [];
    for (let i = 0; i < Math.min(ok, 4); i++) add.push(true);
    for (let i = 0; i < Math.min(cut, 3); i++) add.push(false);
    queue = queue.concat(add).slice(-6);
    if (!jobs.length && nextJobT < T) nextJobT = T;
    wake();
  }

  // ── Публичный API ──────────────────────────────────────────────────────────
  function unmount() {
    stopLoop();
    if (blinkAnim) { blinkAnim.cancel(); blinkAnim = null; }
    raiseT = -1; lantK = 0; posts = []; st = ''; clock = 0; eyeK = 1; revealT = -1; sit = 0; night = 0; full = 0; stepK = 0; fog = [];
    if (io) { io.disconnect(); io = null; }
    cleanup.forEach(fn => { try { fn(); } catch (e) {} });
    cleanup = [];
    if (reducedTimer) { clearInterval(reducedTimer); reducedTimer = 0; }
    E = null; svg = null; fxHtml = null; host = null; root = null;
    motes = []; sparks = []; rings = []; jobs = [];
    packet = { el: null, active: false, t0: 0, dur: 1.35, stage: -1 };
  }

  function mount(el, p) {
    if (!el) return;
    unmount();
    props = Object.assign({ mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null }, p || {});
    mode = props.mode === 'sending' || props.mode === 'paused' ? props.mode : 'idle';
    approvedCount = 0; rejectedCount = 0;

    el.innerHTML = SVG + '<div class="gm-fx" aria-hidden="true"></div>';
    root = el;
    svg = el.querySelector('svg.gm-svg');
    fxHtml = el.querySelector('.gm-fx');
    host = el.closest('.gm-card') || el;
    bind();

    if (REDUCE) {
      reducedTimer = setInterval(() => {
        if (!queue.length) return;
        T += 0.2;
        if (T >= reducedNext) {
          reducedNext = T + 1.8;
          if (queue.shift()) {
            approvedCount++;
            try { props.onApprovedCountChange?.(approvedCount); } catch (e) { /* колбэк не должен ломать сцену */ }
          } else {
            rejectedCount++;
            try { props.onRejectedCountChange?.(rejectedCount); } catch (e) { /* колбэк не должен ломать сцену */ }
          }
        }
      }, 200);
      return;
    }

    speed = mode === 'sending' ? 1 : 0;
    activeLevel = speed;
    queue = []; nextJobT = 0;
    const fit = () => svg && svg.setAttribute('viewBox', host.clientWidth / Math.max(1, host.clientHeight) < 1.3 ? '230 60 620 881' : '0 0 1672 941');
    fit();
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(fit); ro.observe(host); cleanup.push(() => ro.disconnect()); }
    update(0);
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(entries => {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) startLoop(); else stopLoop();
        }
      }, { threshold: 0.01 });
      io.observe(host);
      cleanup.push(() => { if (io) { io.disconnect(); io = null; } });
      if (host.offsetWidth > 0) startLoop();
    } else {
      startLoop();
    }
  }

  function updateProps(p) {
    if (!p) return;
    props = Object.assign({}, props, p);
    if (p.mode !== undefined) setMode(p.mode);
  }

  window.GetMatchStage = { mount, update: updateProps, info, verdicts, state, unmount };
})();
