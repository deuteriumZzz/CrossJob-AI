// Сцена «Хабр Карьера»: лазерная мастерская на готовом SVG.
// Сцена Хабра на Главной: та же карточка, те же режимы
// (idle / sending / paused) и те же колбэки счётчиков onApprovedCountChange /
// onRejectedCountChange, но графика — векторный SVG (см. demo/laser-stand/source.svg),
// а анимация — свой движок на requestAnimationFrame без библиотек.
//
// Лист под лазером появляется только по настоящему событию — verdicts(ok, cut):
// прошёл фильтр — документ летит по дуге в ящик «Отправлено»; отсеян — луч
// прожигает лист насквозь. Цифры и статус нарисованы в самой сцене — info():
// счёт на ящике, слово на экране пульта, «отсев» на станине.
// sending — луч и подача работают, paused — замерло, idle — свет погашен.
//
// Наружу: window.HabrLaserStage = { mount, update, info, verdicts, unmount }.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="ls-svg" viewBox="56 36 1232 685" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Лазерная мастерская</title>
  <desc>Оператор, лазер, лист резюме и папки с кодом в тёмной промышленной мастерской.</desc>
  <defs>
    <linearGradient id="margin" x2=".88" y2="1" gradientUnits="objectBoundingBox">
      <stop stop-color="#0b1017"/><stop offset=".62" stop-color="#131e28"/><stop offset="1" stop-color="#1a2631"/>
    </linearGradient>
    <radialGradient id="room" cx=".50" cy=".56" r=".66">
      <stop stop-color="#274b57"/><stop offset=".49" stop-color="#172c36"/><stop offset="1" stop-color="#101923"/>
    </radialGradient>
    <radialGradient id="floor" cx=".51" cy=".16" r=".77">
      <stop stop-color="#38636f"/><stop offset=".53" stop-color="#213743"/><stop offset="1" stop-color="#101822"/>
    </radialGradient>
    <radialGradient id="shade" cx=".50" cy=".50" r=".68">
      <stop offset=".40" stop-color="#081017" stop-opacity="0"/><stop offset="1" stop-color="#070b13" stop-opacity=".48"/>
    </radialGradient>
    <linearGradient id="iron" x2="1" y2=".26">
      <stop stop-color="#172b36"/><stop offset=".58" stop-color="#32505d"/><stop offset="1" stop-color="#1a313d"/>
    </linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2=".27" y2="1">
      <stop stop-color="#76acc0"/><stop offset=".24" stop-color="#3e626f"/><stop offset="1" stop-color="#1c303b"/>
    </linearGradient>
    <linearGradient id="chrome">
      <stop stop-color="#0e2430"/><stop offset=".22" stop-color="#4d8493"/><stop offset=".42" stop-color="#a4e7e9"/><stop offset=".55" stop-color="#568f9c"/><stop offset=".79" stop-color="#19333e"/><stop offset="1" stop-color="#345a65"/>
    </linearGradient>
    <linearGradient id="paper" x2=".32" y2="1">
      <stop stop-color="#e0f6f9"/><stop offset="1" stop-color="#a6c9d4"/>
    </linearGradient>
    <linearGradient id="folder" x2=".27" y2="1">
      <stop stop-color="#27616b"/><stop offset="1" stop-color="#113b47"/>
    </linearGradient>
    <linearGradient id="folder-bright" x2=".28" y2="1">
      <stop stop-color="#6ce3df"/><stop offset=".30" stop-color="#46a9b4"/><stop offset="1" stop-color="#286b7d"/>
    </linearGradient>
    <linearGradient id="box" x2=".80" y2="1">
      <stop stop-color="#355665"/><stop offset=".48" stop-color="#223643"/><stop offset="1" stop-color="#101b25"/>
    </linearGradient>
    <linearGradient id="beam">
      <stop stop-color="#59f9f5" stop-opacity="0"/><stop offset=".54" stop-color="#66fbf6"/><stop offset=".83" stop-color="#c4fffd"/><stop offset="1" stop-color="#f2ffff"/>
    </linearGradient>
    <linearGradient id="arrow">
      <stop stop-color="#52ced2" stop-opacity="0"/><stop offset="1" stop-color="#6de5e7"/>
    </linearGradient>
    <radialGradient id="flash">
      <stop stop-color="#fff"/><stop offset=".12" stop-color="#bdffff" stop-opacity=".97"/><stop offset=".33" stop-color="#63f9f2" stop-opacity=".54"/><stop offset="1" stop-color="#55f6f2" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ambient">
      <stop stop-color="#43c8c9" stop-opacity=".28"/><stop offset="1" stop-color="#43c8c9" stop-opacity="0"/>
    </radialGradient>
    <filter id="glow" x="-.35" y="-.75" width="1.7" height="2.5" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="soft" x="-.35" y="-.75" width="1.7" height="2.5" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="13"/></filter>
    <clipPath id="frame"><rect x="56" y="36" width="1232" height="685" rx="0"/></clipPath>
    <path id="folder-shape" d="M9 0h22c9 0 11 10 19 13h44c6 0 10 4 10 10v34c0 6-3 9-9 9H10C3 66 0 63 0 57V10C0 4 3 0 9 0Z"/>
    <g id="code-lines" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="m9 11-6 4 6 4m7-10-4 12m8-10 6 4-6 4M4 29h29m6 0h38M4 37h59M4 45h45"/>
    </g>
    <g id="folder-card">
      <use href="#folder-shape" fill="url(#folder)" stroke="currentColor" stroke-width="2"/>
      <path d="M49 7h43c5 0 9 3 10 8" fill="none" stroke="currentColor" stroke-width="1.5"/>
      <use href="#code-lines" x="10" y="8" opacity=".68"/>
    </g>
    <g id="stack-folder">
      <path d="M0 73V8q0-8 8-8h30l11 7h51q7 0 7 7v59Z" fill="url(#folder)" stroke="currentColor" stroke-width="2"/>
      <path d="M3 73 8 21q1-5 7-5h77q7 0 6 7l-4 50Z" fill="url(#folder-bright)" stroke="currentColor" stroke-width="1.5"/>
      <path d="M44 28h45M44 37h26M44 43h40" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" opacity=".65"/>
      <rect x="14" y="25" width="23" height="20" rx="2" fill="currentColor" opacity=".28"/>
    </g>
    <radialGradient id="doc-halo" cx=".5" cy=".5" r=".5">
      <stop stop-color="#66fff8" stop-opacity=".5"/><stop offset=".55" stop-color="#3fe3e0" stop-opacity=".2"/><stop offset="1" stop-color="#3fe3e0" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="paper-clip"><path d="M0 0h80l19 17 3 96H4Z"/></clipPath>
    <linearGradient id="scan-grad" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#0a6e82" stop-opacity="0"/><stop offset=".5" stop-color="#0d8ea6" stop-opacity=".42"/><stop offset="1" stop-color="#0a6e82" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="tray-flash-grad" x1="0" y1="0" x2="1" y2="0">
      <stop stop-color="#7ff3f0" stop-opacity="0"/><stop offset=".5" stop-color="#c4fffb" stop-opacity=".95"/><stop offset="1" stop-color="#7ff3f0" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <g clip-path="url(#frame)">
    <rect x="56" y="36" width="1232" height="685" fill="url(#room)"/>

    <g id="structure" fill="none" stroke-linejoin="round">
      <path d="M66 435 610 393l674 48V730H58Z" fill="url(#floor)" stroke="none"/>
      <path d="m56 473 510-80M56 527l598-126M56 610l706-197M56 722l810-296M284 722l677-289M532 722l524-281M770 722l390-274M1015 722l251-264M60 451l1045 273M75 432l1218 263M215 419l1075 188M362 405l926 134M486 398l799 99" stroke="#0b1a23" stroke-width="1.8" opacity=".61"/>
      <path d="M330 36v103q0 21 27 22h55m642-124v145q0 29 30 51m31-197v99q0 30 26 32h145" stroke="#27404c" stroke-width="18" opacity=".23"/>
      <path d="M375 35h61v263h-61z" fill="#1b2c37" stroke="#0e1a24" stroke-width="2"/>
      <path d="M397 36v254m7-254v240m28-240v251" stroke="#324652" stroke-width="2" opacity=".53"/>
      <path d="m57 64 331 40v13L57 76Zm0 35 331 26v11L57 111Zm357 5 875-53v11l-875 54Zm0 24 875-47v10l-875 47Z" fill="#263c49" stroke="#101d28" stroke-width="3"/>
      <path d="m61 76 38 28 27-21 27 25 31-18 25 23 28-16 25 21 25-14 21 17 21-13 21 16 20-12 15 14m54 0 27-15 16 13 25-16 17 13 24-15 18 13 34-17 26 14 33-18 27 15 32-18 28 15 32-18 27 15 32-18 28 15 32-19 28 16 30-18 29 14 32-18 27 15 33-19 29 16 31-18 28 15 30-17" stroke="#2b424f" stroke-width="4" opacity=".72"/>
      <path d="M170 35v88q0 31-28 31H55m1107-119v74q0 25 31 25h96" stroke="#0b1823" stroke-width="25"/>
      <path d="M169 35v88q0 31-28 31H55m1104-119v74q0 25 34 25h96" stroke="url(#iron)" stroke-width="19"/>
      <path d="M175 37v87q0 37-36 37m1012-124v71q0 31 34 34h104M223 36v95q0 16-18 17h-26" stroke="#405c6a" stroke-width="4" opacity=".48"/>
      <path d="M159 117h20m-20 8h20m-43 19q8 6 2 18m1008-74q13 5 25 0m-25 7q13 5 25 0m43 27q-6 12 1 24m11-24q-7 12 0 24M1093 35q16 53 54 63m40 45q16 79 101 73" stroke="#122632" stroke-width="3"/>
      <ellipse id="ambient-a" cx="659" cy="362" rx="421" ry="228" fill="url(#ambient)"/>
      <ellipse id="ambient-b" cx="318" cy="464" rx="216" ry="117" fill="url(#ambient)"/>
    </g>

    <g id="platen" stroke="#10222d" stroke-width="3" stroke-linejoin="round">
      <path d="m530 500 234-25 72 12-111 54Z" fill="#112633" opacity=".66" stroke="none"/>
      <path d="m557 472 81-33 141 15-82 41Z" fill="url(#rim)"/>
      <path d="M557 472 697 494v33l-140-24Z" fill="url(#iron)"/>
      <path d="m697 494 82-40v29l-82 44Z" fill="#192d39"/>
      <path d="m559 473 137 21 78-38" fill="none" stroke="#6493a2" stroke-width="1.5"/>
      <path d="m603 424 84 12 48-24v47l-48 23-84-15Z" fill="url(#iron)"/>
      <path d="m687 437 48-25v47l-48 23Z" fill="#132631"/>
      <text id="platen-cut" transform="translate(611 452) rotate(8)" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="13" font-weight="700" letter-spacing="1" fill="#86b4c1" stroke="none" opacity=".85">ОТСЕВ 0</text>
      <path d="m568 412 79-26 124 14-80 30Z" fill="url(#rim)"/>
      <path d="m568 412 123 18v16l-123-18Z" fill="url(#iron)"/>
      <path d="m691 430 80-30v16l-80 30Z" fill="#172b37"/>
      <path d="m569 412 122 18 78-29" stroke="#7ea8b7" stroke-width="1.2" fill="none"/>
      <ellipse cx="670" cy="407" rx="30" ry="6" fill="#10222d" stroke="none"/>
      <path d="M652 346h36v57c0 10-36 10-36 0Z" fill="url(#chrome)"/>
      <ellipse cx="670" cy="347" rx="18" ry="8" fill="#85d7da"/>
      <circle cx="602" cy="499" r="7" fill="#263f4a"/><circle cx="623" cy="500" r="7" fill="#263f4a"/>
      <circle cx="748" cy="493" r="7" fill="#263f4a"/>
      <path d="M602 500c-29 0-48 62-116 45-35-9-60-17-83-8m219-36c-28-2-45 46-114 49-30 1-83-17-106-3m348-54c22 16 143 20 222 45" fill="none" stroke-width="7" stroke-linecap="round"/>
      <path d="M602 499c-30 0-49 60-115 45m135-44c-27-1-44 44-106 48m236-55c24 13 140 20 220 43" fill="none" stroke="#466373" stroke-width="2" stroke-linecap="round"/>
    </g>

    <g id="laser-head" stroke="#10212a" stroke-width="3" stroke-linejoin="round">
      <path d="M627 212h91v17c0 13-91 13-91 0Z" fill="url(#iron)"/>
      <path d="M644 235h55v21c0 12-55 12-55 0Z" fill="url(#chrome)"/>
      <path d="m651 263 8 14c2 5 22 5 25 0l7-14Z" fill="url(#chrome)"/>
      <path d="M570 22h203v170l-14 20-62 11-108-7-19-22Z" fill="url(#iron)"/>
      <path d="M704 23h69v169l-14 20-62 11 7-22Z" fill="#182c37"/>
      <path d="m571 194 132 8 68-10-13 20-61 10-108-7Z" fill="url(#rim)"/>
      <path d="m576 196 124 7m-109 11 105 7" fill="none" stroke="#81b2be" stroke-width="1.4"/>
      <path d="M596 23h75v118q0 12-11 12h-53q-11 0-11-12Z" fill="#233c48"/>
      <path d="M600 31v109q0 8 8 8h50q7 0 7-8V35" fill="none" stroke="#3e5f6d" stroke-width="1.5"/>
      <text id="head-say" x="633" y="62" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="14" font-weight="700" stroke="none" fill="#bafdfa"></text>
      <text id="head-hint" x="633" y="104" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="8.5" stroke="none" fill="#8fe0e6" opacity=".75"></text>
      <g fill="#395360" stroke-width="1.1">
        <circle cx="606" cy="137" r="3"/><circle cx="655" cy="139" r="3"/><circle cx="580" cy="186" r="3"/><circle cx="691" cy="190" r="3"/><circle cx="716" cy="190" r="2.5"/><circle cx="763" cy="185" r="3"/>
      </g>
      <ellipse cx="744" cy="139" rx="13" ry="20" fill="#243946"/>
      <ellipse cx="745" cy="139" rx="8" ry="15" fill="#172b37" stroke="#354f5b" stroke-width="2"/>
      <path d="M745 139c61 5 64-32 64-105m-69 54q40 3 48-55" fill="none" stroke-width="11"/>
      <path d="M746 138c59 3 62-33 62-104m-67 53q39 1 46-53" fill="none" stroke="#2f4c59" stroke-width="6"/>
      <path d="m752 133 1 10m7-10 1 10m8-12 3 9m5-13 5 8m3-14 7 6m-1-14 8 4m-4-12 9 2m-7-12 9 1m-7-11 10 1m-9-11 10 1m-9-11 10 1" fill="none" stroke="#142833" stroke-width="1.5"/>
    </g>

    <g id="rays" fill="none" stroke-linecap="round">
      <path id="ray-halo-1" d="M58 281 669 343l121 7M411 446l258-103V279" stroke="#38fff5" stroke-width="28" opacity=".09"/>
      <path id="ray-halo-2" d="M58 281 669 343l121 7M411 446l258-103V279" stroke="#38fff5" stroke-width="18" opacity=".15"/>
      <path id="ray-glow" d="M58 281 669 343l121 7M411 446l258-103V279" stroke="#38fff5" stroke-width="10" opacity=".5"/>
      <path id="ray-core" d="m60 281 609 62M414 447l255-104" stroke="url(#beam)" stroke-width="4.5"/>
      <path id="ray-fine" d="M670 280v62m-71-6 71 6-176 71" stroke="#ccfffc" stroke-width="3"/>
      <path id="ray-out" d="M669 343q64-1 122 6" stroke="#80f9f5" stroke-width="6"/>
      <path id="ray-arrow" d="m789 338 19 13-22 9Z" fill="#89fffa"/>
      <path id="ray-arrows" d="M776 302q63 4 134-17m-125 102q81 8 147 28m37 2q37 13 60 46" stroke="url(#arrow)" stroke-width="4"/>
      <path id="ray-arrowheads" d="m900 280 19 3-12 11Zm25 124 13 14-19 1Zm88 55 22-10-1 22Z" fill="#6ee2e3"/>
      <path id="ray-arrows-thin" d="M784 302q67-9 121-37m-91 133q50 7 88 27" stroke="url(#arrow)" stroke-width="2.5" opacity=".48"/>
      <path id="ray-pulse-a" d="m60 281 609 62M414 447l255-104" fill="none" stroke="#eaffff" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="30 230" opacity=".9"/>
      <path id="ray-pulse-b" d="M669 343q64-1 122 6" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="14 120" opacity=".9"/>
    </g>

    <g id="incoming">
      <g id="inc-far" fill="#294654">
        <path d="m55 258 84 14 9 14-5 37-88-14ZM55 343l94-16q6-1 7 6l3 33-104 17Z"/>
        <path d="m166 265 50 8-19 47-41-10Z" fill="#76a6b4" opacity=".52"/>
        <path d="m190 306 42 7-22 14-32-7Z" fill="#a0c0cb" opacity=".74"/>
        <path d="m337 254 52 11-11 53-48-9Z"/><path d="m316 306 59-1 13 27-61 9Z" fill="#77bdc5"/>
      </g>
      <path id="inc-streaks" d="m59 205 123 12m-83 2 68 8m-6 120 73-7m274-31 59 12" fill="none" stroke="url(#arrow)" stroke-width="2.5" opacity=".72"/>
      <g id="inc-a" class="inc-card" data-tx="202" data-ty="191" data-rot="9" data-op=".77" transform="translate(202 191) rotate(9)" opacity=".77">
        <path d="M4 0h79l18 15v53H0V5q0-5 4-5Z" fill="#3e5c69"/><path d="M83 0v15h18Z" fill="#7194a1"/>
        <rect x="11" y="10" width="22" height="20" rx="3" fill="#86a6b1"/>
        <path d="M42 14h38m-38 7h28M12 38h71m-71 8h80m-80 8h75" stroke="#9bb6bf" stroke-width="2.5" stroke-linecap="round" opacity=".75"/>
      </g>
      <g id="inc-b" class="inc-card" data-tx="346" data-ty="203" data-rot="11" data-op=".58" transform="translate(346 203) rotate(11)" color="#8fb7c0" opacity=".58">
        <path d="M3 0h90q4 0 3 5l-4 60H0Z" fill="#456676"/><use href="#code-lines" x="8" y="1"/><path d="M15 53h56" stroke="currentColor" stroke-width="2"/>
      </g>
      <g id="inc-c" class="inc-card" data-tx="261" data-ty="251" data-rot="5" data-op="1" transform="translate(261 251) rotate(5)">
        <rect width="98" height="67" rx="6" fill="#2e5362" stroke="#5f8b9a" stroke-width="2"/>
        <rect x="10" y="11" width="24" height="20" rx="3" fill="#77a5b2"/>
        <path d="M41 14h37m-37 7h24m-24 7h44M10 40h61m-61 8h77m-77 8h30" stroke="#7fa6b1" stroke-width="2" stroke-linecap="round"/>
      </g>
      <g id="inc-d" class="inc-card" data-tx="260" data-ty="332" data-rot="-7" data-op="1" transform="translate(260 332) rotate(-7)" color="#8ab6c1">
        <rect width="104" height="52" rx="5" fill="#274858" stroke="#6795a5" stroke-width="2"/>
        <use href="#code-lines" transform="translate(9 -2) scale(1.01 .86)" opacity=".74"/>
        <path d="M12 37q4 7-1 11" fill="none" stroke="currentColor" stroke-width="1.5"/>
      </g>
      <g id="inc-extra"></g>
      <g id="resume" transform="translate(397 268) rotate(-7)">
        <path d="M0 0h80l19 17 3 96H4Z" fill="url(#paper)"/>
        <path d="M80 0v18l19-1Z" fill="#7b9faf"/>
        <text x="14" y="21" fill="#101e28" font-family="Arial, sans-serif" font-weight="600" font-size="15.5">
          <tspan x="14">10 лет</tspan><tspan x="15" dy="16">опыта</tspan><tspan x="15" dy="16">тестовое</tspan><tspan x="16" dy="16">5 лет</tspan><tspan x="17" dy="16">fullstack</tspan><tspan x="17" dy="16">guru</tspan>
        </text>
        <g clip-path="url(#paper-clip)">
          <rect id="resume-scan" x="-4" y="-24" width="112" height="22" fill="url(#scan-grad)" opacity="0"/>
          <rect id="resume-line" x="-4" y="-13" width="112" height="2.4" fill="#f2fffd" opacity="0"/>
        </g>
        <path id="hb-cut-glow" d="M8 8H72L91 25V105H8Z" fill="none" stroke="#38fff5" stroke-width="6.5" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" opacity="0"/>
        <path id="hb-cut-line" d="M8 8H72L91 25V105H8Z" fill="none" stroke="#8ff8f4" stroke-width="2.8" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" opacity="0"/>
        <g id="hb-cut-dot">
          <circle id="hb-cut-halo" r="8" fill="url(#flash)" opacity="0"/>
          <circle id="hb-cut-core" r="2.2" fill="#f2fffd" opacity="0"/>
        </g>
      </g>
      <path id="ray-paper-beam" d="m482 321 117 14" stroke="url(#beam)" stroke-width="4"/>
      <g id="debris" fill="#8ec8d4">
        <path d="m235 275 8 7-6 3-6-5Zm142 10 12 5-10 4Zm97-56 4 10-13-6Zm32 20 11 8-2 8-14-10Zm8 44 13 4 5 10-14-6Zm-132 88 14-5-7 11-11-2Zm87-7 18-7 5 8-17 10Zm23-30 13-1 4 6-11 2Z" opacity=".68"/>
        <path d="m529 276 9 12-16-4Zm5 83 12-5-8 11Zm-157-20 5-5 2 5-8 4Z" fill="#70e7e9"/>
      </g>
    </g>

    <g id="outgoing">
      <g id="out-f1" class="out-doc" data-tx="936" data-ty="239" data-ph="0" transform="translate(936 239)" color="#73e9e6">
        <ellipse cx="52" cy="36" rx="84" ry="56" fill="url(#doc-halo)" opacity=".65"/><use href="#folder-shape" fill="currentColor" opacity=".12" stroke="currentColor" stroke-width="9" stroke-linejoin="round"/><use href="#folder-shape" fill="currentColor" opacity=".17" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>
        <use href="#folder-card"/>
      </g>
      <g id="out-f2" class="out-doc" data-tx="1069" data-ty="266" data-ph="1.7" transform="translate(1069 266)" color="#83bccb">
        <rect width="110" height="77" rx="7" fill="#153140" stroke="#5f93a7" stroke-width="2"/>
        <path d="M1 7q0-7 7-7h94q8 0 8 8v4H1Z" fill="#46798b"/>
        <use href="#code-lines" transform="translate(8 13) scale(1.13 .97)" opacity=".76"/>
        <path d="M12 59q5 6 0 11" stroke="currentColor" fill="none"/>
      </g>
      <g id="badge-1" transform="translate(1036 248)">
        <ellipse cx="0" cy="0" rx="17" ry="15" fill="#75f1ed" stroke="#164b58" stroke-width="2"/>
        <path d="m-8 0 5 4 9-8" fill="none" stroke="#164b58" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"/>
      </g>
      <g id="badge-2" transform="translate(1176 270)">
        <ellipse cx="0" cy="0" rx="17" ry="15" fill="#75f1ed" stroke="#164b58" stroke-width="2"/>
        <path d="m-8 0 5 4 9-8" fill="none" stroke="#164b58" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"/>
      </g>
      <g id="out-f3" class="out-doc" data-tx="816" data-ty="311" data-ph="3.1" transform="translate(816 311)">
        <ellipse id="f3-halo" cx="56" cy="40" rx="90" ry="56" fill="url(#doc-halo)" opacity=".7"/>
        <path d="M3 64 2 9q0-9 9-9h51q5 0 9 9h23q8 0 8 8v43Z" fill="#337e8a" stroke="#84dddf" stroke-width="2"/>
        <path d="M0 61 10 22q1-6 7-6l91 4q6 0 4 7l-10 39q-1 6-7 6L6 70q-8 0-6-9Z" fill="url(#folder-bright)" stroke="#9af9f1" stroke-width="2"/>
        <path d="m22 36 68 2m-71 7 67 2m-69 6 43 2" fill="none" stroke="#a1f5ee" stroke-width="3" stroke-linecap="round"/>
      </g>
      <g id="out-f4" class="out-doc" data-tx="956" data-ty="352" data-ph="2.4" transform="translate(956 352)" color="#79e7e9">
        <ellipse cx="52" cy="36" rx="84" ry="56" fill="url(#doc-halo)" opacity=".65"/><use href="#folder-shape" fill="currentColor" opacity=".12" stroke="currentColor" stroke-width="9" stroke-linejoin="round"/><use href="#folder-shape" fill="currentColor" opacity=".17" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>
        <use href="#folder-card"/>
      </g>
    </g>

    <g id="operator">
      <path d="M99 574 337 539l87 62-103 52-92 9-92 29-52-14 87-42Z" fill="#0b1823" opacity=".38"/>
      <g stroke="#101e27" stroke-width="3" stroke-linejoin="round">
        <path d="m278 420 115 12-11 53-126-15Z" fill="#263f4d"/>
        <path d="m277 418 14-13 126 14-21 13Z" fill="url(#rim)"/>
        <path d="m277 418 119 13-16 53-121-18Z" fill="url(#iron)"/>
        <path d="m285 424 99 11-12 39-101-13Z" fill="#102733"/>
        <path d="m291 428 87 10-10 33-92-12Z" fill="#193946"/>
        <path d="m259 466 121 18-36 32-125-23Z" fill="url(#rim)"/>
        <path d="m219 493 125 22v116l-121-29Z" fill="url(#box)"/>
        <path d="m249 515 82 14v80l-82-20Z" fill="#101d28"/>
        <path d="m344 515 36-31 16-53 21-12 2 182-75 30Z" fill="#253b48"/>
        <path d="M381 613v-89l22-12m-16 18 9-4m-9 9 9-4" fill="none" stroke-width="1.5"/>
        <path d="m278 478 34 5-22 16-36-6Zm52 10 15 2-25 17-14-3Z" fill="#102a36" stroke="#426672" stroke-width="1.1"/>
        <path d="m271 482 31 5m-36-1 30 5m-36-1 31 5" fill="none" stroke="#6da0ad" stroke-width="1.2"/>
      </g>
      <ellipse id="op-screen-glow" cx="332" cy="452" rx="72" ry="42" fill="url(#ambient)" opacity=".35"/>
      <g id="op-screen" fill="#5dbdc9" transform="translate(289 426) skewX(-12) rotate(7)">
        <path d="M1 24V11h4v13Zm8 0V2h4v22Zm8 0V10h4v14Zm8 0V15h4v9Zm8 0V19h4v5Zm14-22h5v3h-5Zm8 0h20v2H55Zm-8 6h5v3h-5Zm8 0h17v2H55Zm-8 6h5v3h-5Zm8 0h14v2H55Zm-8 6h5v3h-5Zm8 0h19v2H55Z"/>
        <rect id="op-scan" x="2" y="0" width="80" height="2" fill="#bafdfa" opacity="0"/>
      </g>
      <g id="op-buttons" fill="#61c4cc" stroke="#224d5b" stroke-width="1.5">
        <ellipse cx="342" cy="480" rx="5" ry="3"/><ellipse cx="353" cy="484" rx="5" ry="3"/><ellipse cx="291" cy="471" rx="5" ry="2.5"/>
      </g>
      <g id="op-torso">
      <path d="M178 420c3-6-1-15-3-24-5-15 9-28 23-30 13-2 20 7 34 6l-3 5 6 2-4 7-1 13 4 10-5 3-2 10q-5 5-17 3l-1 12-24-7Z" fill="#0c1a24" stroke="#376a79" stroke-width="1.6"/>
      <ellipse cx="212" cy="403" rx="5" ry="7" fill="#172b36"/>
      <path d="M179 421c-7 3-26 11-33 19-13 15-16 41-12 71 2 24 21 45 46 51 23 5 55-3 77-6l13 69c2 13 29 13 45 5 6-3 6-8-2-10l-18-4-2-62q-2-25-24-27l-46 3-5-38 20 16q10 7 23 3l42-15 10-8 14-4q5-4-4-6l-13 1-14 8-41 5-23-32q-13-27-38-31Z" fill="#0b1923"/>
      <path d="M197 430q26 5 39 32l20 26 39-3 12-7q16-7 23 3m-84-6q21-15 35-4l-14 5m-50 2 6 52" fill="none" stroke="#5394a3" stroke-width="2.5" stroke-linecap="round"/>
      </g>
      <path d="m214 551 42-2 6 51c4 7-1 13-9 15l-26 6c-16 2-21-5-12-10l17-8-9-31-25 1Z" fill="#0b1821"/>
      <g stroke="#0c1821" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <path d="M192 570v56m-1-1-48 20m48-22 48 23m-47-21 3 38m-4-40-35-2m36 2 32-7"/>
      </g>
      <g fill="#0b1720"><circle cx="141" cy="654" r="6"/><circle cx="244" cy="653" r="6"/><circle cx="195" cy="669" r="7"/><circle cx="152" cy="627" r="5"/><circle cx="228" cy="620" r="5"/></g>
      <path d="M124 553q-10-6-13-25l-8-48q-2-13 9-15l36-5q33-3 39 23l13 69 47-4q13 0 14 9l-1 10-65 16q-35 7-51-3-15-6-20-27Z" fill="#101e28"/>
      <path d="M109 466q31-13 60-1 13 5 17 23l11 63q1 13-9 15m-58-13q20 24 53 18l62-15" fill="none" stroke="#314d5c" stroke-width="6" stroke-linecap="round"/>
      <circle id="hb-btn-ring" cx="342" cy="480" r="4" fill="none" stroke="#9ffaf6" stroke-width="1.4" opacity="0"/>
    </g>

    <g id="sent-tray">
      <path d="M967 616 1081 697l240-21-5-100Z" fill="#0d1923" opacity=".48"/>
      <path d="m968 492 85-51h256v53l-101 62Z" fill="#101f2a" stroke="#355565" stroke-width="4" stroke-linejoin="round"/>
      <path d="m1199 492 63-50" stroke="#476776" stroke-width="5" opacity=".65"/>
      <g id="tray-stack" transform="translate(1050 378)">
        <use href="#stack-folder" transform="translate(85 1) scale(.92)" color="#507c8b" opacity=".54"/>
        <use href="#stack-folder" transform="translate(63 21) scale(.96)" color="#588b99" opacity=".69"/>
        <use href="#stack-folder" transform="translate(43 44) scale(.97)" color="#629fad" opacity=".79"/>
        <use href="#stack-folder" transform="translate(25 54) scale(.97)" color="#75b3bf" opacity=".86"/>
        <use href="#stack-folder" transform="translate(0 74)" color="#8bdfdf"/>
      </g>
      <g id="flight"></g>
      <path id="tray-front" d="M967 492h352v124H966Z" fill="url(#box)" stroke="#10202a" stroke-width="4" stroke-linejoin="round"/>
      <path id="tray-flash" d="M967 492h352v124H966Z" fill="none" stroke="url(#tray-flash-grad)" stroke-width="3" opacity="0"/>
      <path d="M967 615V492h352" fill="none" stroke="#527482" stroke-width="3"/>
      <text x="1004" y="600" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="13" font-weight="700" letter-spacing="3" fill="#4f7482" opacity=".9">ОТПРАВЛЕНО</text>
      <g id="tray-tag" transform="rotate(-6 1170 520)">
        <path d="M1170 480v30" stroke="#8fb8c4" stroke-width="2"/>
        <rect x="1104" y="508" width="132" height="70" rx="4" fill="#e6f1ec" stroke="#9fb8b4" stroke-width="1.5"/>
        <path d="M1104 524h132" stroke="#c9dad5" stroke-width="1"/>
        <rect x="1160" y="500" width="20" height="14" rx="3" fill="url(#chrome)" stroke="#2a4752" stroke-width="1.5"/>
        <text x="1170" y="545" text-anchor="middle" font-family="Caveat, 'Segoe Print', cursive" font-size="17" fill="#4d6a70">сегодня</text>
        <text id="tray-count" x="1170" y="572" text-anchor="middle" font-family="Caveat, 'Segoe Print', cursive" font-size="30" font-weight="700" fill="#1d3d47">0</text>
      </g>
    </g>

    <g id="sparks" fill="none" stroke-linecap="round">
      <ellipse id="flash-a" cx="671" cy="344" rx="92" ry="53" fill="url(#flash)"/>
      <ellipse id="flash-b" cx="417" cy="444" rx="55" ry="33" fill="url(#flash)" opacity=".69"/>
      <path id="spark-halo" d="m670 343-65-65m63 65-36-29m38 30 77-67m-77 67 70-34m-69 33 71 37m-70-37 46 46m-49-45-50 34m50-36-36-15m36 16 31 3m-32-3 11-23m-12 23-24-9M421 443l22-31m-23 31 29 20m-28-19 38-7m-37 7 17-18" stroke="#6ff7f4" stroke-width="7" opacity=".16"/>
      <path id="spark-rays-a" d="m670 343-65-65m63 65-36-29m38 30 77-67m-77 67 70-34m-69 33 71 37m-70-37 46 46m-49-45-50 34m50-36-36-15m36 16 31 3m-32-3 11-23m-12 23-24-9M421 443l22-31m-23 31 29 20m-28-19 38-7m-37 7 17-18" stroke="#6ff7f4" stroke-width="2.2" opacity=".67"/>
      <path id="spark-rays-b" d="m604 279 22 19m13 12 29 32m-38-16 40 17m-22-7-30-6m49 13-46 34m48-33-21 39m24-41 8-21m-9 22 33-16m9-5 24-13m-15-10 28-24m-80 69 35 11m9 5 29 20m-55-21 13 12m-22-25 9 18m-266 67 16-18m-16 31 23 18m-21-19 31 1m-14-9 18-9m12-6 12-9m19-8 13-6m11 7 10-8m-1-18 17-9" stroke="#79e9ec" stroke-width="1.7"/>
      <path id="spark-glint" d="m646 347 24-5 22 8-20-4-8 10 1-10Z" fill="#edffff"/>
      <g id="spark-dots" fill="#a1f7f8">
        <circle cx="545" cy="295" r="1.5"/><circle cx="559" cy="310" r="1"/><circle cx="589" cy="305" r="1.2"/><circle cx="607" cy="312" r="1.4"/><circle cx="650" cy="319" r="1"/><circle cx="698" cy="311" r="1.6"/><circle cx="746" cy="319" r="1.2"/><circle cx="759" cy="313" r="1.2"/><circle cx="770" cy="330" r="1"/><circle cx="756" cy="347" r="1.4"/><circle cx="735" cy="349" r="1.2"/><circle cx="722" cy="356" r="1.4"/><circle cx="752" cy="366" r="1.2"/><circle cx="775" cy="355" r="1.2"/><circle cx="604" cy="372" r="1.3"/><circle cx="596" cy="383" r="1.1"/><circle cx="570" cy="388" r="1.2"/><circle cx="475" cy="439" r="1.2"/><circle cx="460" cy="448" r="1.4"/><circle cx="452" cy="415" r="1.6"/><circle cx="441" cy="410" r="1.5"/><circle cx="429" cy="421" r="1.3"/>
      </g>
      <g id="spark-extra"></g>
    </g>
    <g id="dust"></g>
    <rect x="56" y="36" width="1232" height="685" fill="url(#shade)" pointer-events="none"/>
  </g>
</svg>`;

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutBack = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const cubicAt = (L, t) => {
    const [x0, y0] = L.p0, [x1, y1] = L.c1, [x2, y2] = L.c2, [x3, y3] = L.p3, u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
  };

  let queue = []; // вердикты с сервера, по одному листу за раз

  // ── Состояние стадии ───────────────────────────────────────────────────────
  let mode = 'idle';                  // idle | sending | paused
  let props = { intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null };
  let approvedCount = 0, rejectedCount = 0;
  let nextCardT = 0, jobs = [];
  let looping = false, rafId = 0, tick = 0, io = null, reducedTimer = 0, cleanup = [];

  // ── Визуальный движок: ссылки и пулы (создаются в bind) ────────────────────
  let host = null, svg = null, fx = null, E = null;
  let incCards = [], cardTemplates = [], ghosts = [], ghostsStarted = false;
  let debris = [], dotKids = [], outDocs = [], flightPool = [], buttonKids = [];
  let sparks = [], rings = [], dust = [], folderTpl = null, codeTpl = null;
  let sentObs = null;

  let speed = 0, power = 0, T = 0, RT = 0, last = 0;
  let bump = 0, flash = 0, rejT = 0;
  let pressClock = 0, cutJob = null;
  let vBeam = null, vImpact = null, burnChar = null, burnHot = null, burnHalo = null, laserBeam = 0;
  const RESUME_BASE = { x: 624, y: 356, r: -4, s: 0.78 };
  const BEAM_X = 670, BEAM_TOP = 284, BEAM_HIT_Y = 353;
  let sparkAcc = 0, ringAcc = 0, outNext = 1.4, outSeq = 0, jobSeq = 0;
  let px = 0, py = 0, tpx = 0, tpy = 0;

  function mk(tag, attrs, parent) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) for (const k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function setT(el, v) { if (el) el.setAttribute('transform', v); }
  function setO(el, v) { if (el) el.setAttribute('opacity', v); }

  // ── Входящие карточки и «призраки» потока ──────────────────────────────────
  function resetGhost(gh) {
    gh.active = true;
    gh.sx = rand(34, 88); gh.sy = rand(178, 318);
    gh.ex = rand(342, 398); gh.ey = rand(258, 338);
    gh.dur = rand(4.4, 6.2);
    gh.t0 = T - (mode === 'sending' ? rand(0, gh.dur) : 0);
    gh.rot0 = rand(-12, 14); gh.rot1 = rand(-8, 10);
    gh.scale = rand(0.68, 0.9);
    gh.ph = rand(0, 6.28);
    gh.el.style.display = '';
  }
  function updateIncCards() {
    for (let i = 0; i < incCards.length; i++) {
      const c = incCards[i];
      const dx = Math.sin(T * 0.55 + c.ph) * 4.5;
      const dy = Math.sin(T * 0.8 + c.ph * 1.3) * 4.0;
      const rt = c.rot + Math.sin(T * 0.45 + c.ph) * 1.6;
      c.el.setAttribute('transform', 'translate(' + (c.tx + dx).toFixed(2) + ' ' + (c.ty + dy).toFixed(2) + ') rotate(' + rt.toFixed(2) + ')');
      c.el.setAttribute('opacity', (c.op * (0.86 + 0.14 * (0.5 + 0.5 * Math.sin(T * 0.9 + c.ph * 2)))).toFixed(3));
    }
    E.incFar.setAttribute('transform', 'translate(' + (Math.sin(T * 0.3) * 3).toFixed(2) + ' ' + (Math.sin(T * 0.42) * 2).toFixed(2) + ')');
    E.incStreaks.setAttribute('opacity', (0.42 + 0.3 * (0.5 + 0.5 * Math.sin(T * 1.1))).toFixed(3));
  }
  function updateGhosts() {
    if (!ghosts.length) return;
    if (!ghostsStarted && mode === 'sending') {
      ghostsStarted = true;
      for (let j = 0; j < ghosts.length; j++) resetGhost(ghosts[j]);
    }
    for (let i = 0; i < ghosts.length; i++) {
      const gh = ghosts[i];
      if (!gh.active) continue;
      const p = (T - gh.t0) / gh.dur;
      if (p >= 1) { resetGhost(gh); continue; }
      const e = Math.pow(clamp(p, 0, 1), 1.35);
      const x = lerp(gh.sx, gh.ex, e) + Math.sin(p * 3 + gh.ph) * 6;
      const y = lerp(gh.sy, gh.ey, e) + Math.sin(p * 5.5 + gh.ph) * 8 * (1 - p * 0.4);
      const op = Math.min(1, p / 0.16) * (p > 0.72 ? 1 - (p - 0.72) / 0.28 : 1) * 0.5 * (0.3 + 0.7 * power);
      const sc = gh.scale * (0.82 + 0.18 * Math.min(1, p / 0.2)) * (p > 0.8 ? 1 - (p - 0.8) * 1.7 : 1);
      const rot = gh.rot0 + (gh.rot1 - gh.rot0) * e + Math.sin(p * 4.5 + gh.ph) * 5;
      gh.el.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + Math.max(0.05, sc).toFixed(3) + ')');
      gh.el.setAttribute('opacity', Math.max(0, op).toFixed(3));
    }
  }

  // ── Резюме под вертикальным лучом: подача, прожиг и результат ───────────────
  function smooth01(v) { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); }
  function updateResume() {
    const aj = cutJob;
    let tx = 0, ty = 0, rot = RESUME_BASE.r, sc = RESUME_BASE.s, op = 0;
    let beamT = 0, burnT = 0, charT = 0;
    if (aj) {
      const age = T - aj.t0;
      if (age >= 0 && age < 1.66) {
        const inT = smooth01(clamp(age / 0.34, 0, 1));
        tx = -118 * (1 - inT);
        ty = -18 * (1 - inT);
        rot = RESUME_BASE.r - 12 * (1 - inT);
        sc = RESUME_BASE.s * (0.86 + 0.14 * inT);
        op = Math.min(1, age / 0.07);
        // луч включается после подачи листа и плавно гаснет после решения
        const bOn = smooth01(clamp((age - 0.3) / 0.2, 0, 1));
        let bOff = 1;
        if (age >= 0.9) {
          if (aj.approved) bOff = 1 - smooth01(clamp((age - 0.92) / 0.24, 0, 1));
          else bOff = 1 - smooth01(clamp((age - 1.2) / 0.22, 0, 1));
        }
        beamT = Math.min(bOn, bOff);
        burnT = smooth01(clamp((age - 0.34) / 0.42, 0, 1));
        if (age >= 0.9) {
          if (aj.approved) {
            // прошло: лист быстро уходит под лучом, результат летит в стопку
            const u = smooth01(clamp((age - 0.9) / 0.22, 0, 1));
            op *= 1 - u;
            ty -= 8 * u;
            sc *= 1 - 0.06 * u;
          } else {
            // не прошло: прожигаем лист насквозь, затем пепел осыпается
            charT = clamp((age - 0.9) / 0.52, 0, 1);
            op = age < 1.38 ? 1 : 1 - clamp((age - 1.38) / 0.27, 0, 1);
          }
        }
      }
    }
    E.resume.setAttribute('transform', 'translate(' + (RESUME_BASE.x + tx).toFixed(2) + ' ' + (RESUME_BASE.y + ty).toFixed(2) + ') rotate(' + rot.toFixed(2) + ') scale(' + sc.toFixed(3) + ')');
    E.resume.setAttribute('opacity', Math.max(0, op).toFixed(3));

    if (burnChar) {
      if (aj && op > 0.001) {
        let rx = 3 + 15 * burnT, ry = 2 + 9 * burnT;
        let cx = 59, cy = 6;
        if (charT > 0) {
          const e = charT * charT * (3 - 2 * charT);
          rx = lerp(rx, 170, e);
          ry = lerp(ry, 185, e);
          cx = lerp(59, 51, e);
          cy = lerp(6, 56, e);
        }
        burnChar.setAttribute('cx', cx.toFixed(1));
        burnChar.setAttribute('cy', cy.toFixed(1));
        burnChar.setAttribute('rx', rx.toFixed(1));
        burnChar.setAttribute('ry', ry.toFixed(1));
        burnChar.setAttribute('opacity', (0.9 + 0.1 * burnT).toFixed(2));
        burnHot.setAttribute('opacity', beamT > 0.05 ? (0.78 + 0.22 * Math.sin(T * 26)).toFixed(2) : '0');
        burnHalo.setAttribute('opacity', (beamT * 0.5).toFixed(2));
        burnHalo.setAttribute('r', (7 + 9 * burnT + 20 * charT).toFixed(1));
      } else {
        burnChar.setAttribute('opacity', '0');
        burnHot.setAttribute('opacity', '0');
        burnHalo.setAttribute('opacity', '0');
      }
    }
    const sp = (T / 1.9) % 1;
    const scanY = lerp(-24, 118, sp);
    const scanOp = Math.sin(Math.PI * sp) * beamT * 0.38;
    E.resumeScan.setAttribute('y', scanY.toFixed(1));
    E.resumeScan.setAttribute('opacity', scanOp.toFixed(3));
    E.resumeLine.setAttribute('y', (scanY + 10).toFixed(1));
    E.resumeLine.setAttribute('opacity', (scanOp * 0.85).toFixed(3));
    laserBeam = beamT;
  }

  // ── Вертикальная лазерная полоса и свечение в точке попадания ──────────────
  function setBeamLine(el, y2, op) {
    if (!el) return;
    el.setAttribute('y2', y2.toFixed(1));
    el.setAttribute('opacity', clamp(op, 0, 1).toFixed(3));
  }
  function updateBeam() {
    const b = laserBeam;
    const fl = 0.5 + 0.5 * Math.sin(T * 31 + Math.sin(T * 11) * 2);
    const fl2 = 0.55 + 0.45 * Math.sin(T * 43 + 1.3);
    if (vBeam && vBeam.lines) {
      const len = clamp(b * 1.18, 0, 1);
      const y2 = BEAM_TOP + (BEAM_HIT_Y - BEAM_TOP) * len;
      setBeamLine(vBeam.lines[0], y2, b * 0.10 * (0.85 + 0.15 * fl));
      setBeamLine(vBeam.lines[1], y2, b * 0.26 * (0.85 + 0.15 * fl2));
      setBeamLine(vBeam.lines[2], y2, b * 0.86 * (0.88 + 0.12 * fl));
      setBeamLine(vBeam.lines[3], y2, b * 0.95);
    }
    if (vImpact) {
      const io = b > 0.01 ? b * (0.78 + 0.22 * fl) : 0;
      setO(vImpact, io.toFixed(3));
      if (io > 0.01) setT(vImpact, 'translate(' + BEAM_X + ' ' + BEAM_HIT_Y + ') scale(' + (0.82 + 0.22 * b + 0.12 * fl).toFixed(3) + ') translate(' + (-BEAM_X) + ' ' + (-BEAM_HIT_Y) + ')');
    }
  }

  // ── Динамические искры, кольца, брызги у ящика ─────────────────────────────
  function spawnSpark() {
    let s = null;
    for (let k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
    if (!s) return;
    const a = rand(-Math.PI * 0.82, -Math.PI * 0.18);
    const sp = rand(55, 175);
    s.active = true;
    s.x = 669 + rand(-4, 4); s.y = 353 + rand(-3, 3);
    s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp;
    s.age = 0; s.life = rand(0.2, 0.46);
    s.el.setAttribute('stroke-width', rand(1, 1.9).toFixed(1));
    s.el.setAttribute('stroke', Math.random() < 0.4 ? '#ffffff' : (Math.random() < 0.5 ? '#b8fdfb' : '#6ff7f4'));
    s.el.style.display = '';
  }
  function emitAt(x, y, n) {
    for (let j = 0; j < n; j++) {
      let s = null;
      for (let k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
      if (!s) return;
      const a = rand(-Math.PI, Math.PI), sp = rand(40, 165);
      s.active = true;
      s.x = x + rand(-16, 16); s.y = y + rand(-8, 8);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 38;
      s.age = 0; s.life = rand(0.25, 0.5);
      s.el.setAttribute('stroke-width', rand(0.9, 1.6).toFixed(1));
      s.el.setAttribute('stroke', Math.random() < 0.5 ? '#8ff8f4' : '#d8ffff');
      s.el.style.display = '';
    }
  }
  function spawnRing() {
    let r = null;
    for (let k = 0; k < rings.length; k++) if (!rings[k].active) { r = rings[k]; break; }
    if (!r) return;
    r.active = true; r.age = 0; r.life = rand(0.75, 1.05);
    r.el.style.display = '';
  }
  function updateDynamicSparks(dt) {
    for (let k = 0; k < sparks.length; k++) {
      const s = sparks[k];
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
    for (let k = 0; k < rings.length; k++) {
      const r = rings[k];
      if (!r.active) continue;
      r.age += dt;
      const p = r.age / r.life;
      if (p >= 1) { r.active = false; r.el.style.display = 'none'; continue; }
      const e = 1 - Math.pow(1 - p, 2.2);
      r.el.setAttribute('r', (5 + 42 * e).toFixed(1));
      r.el.setAttribute('opacity', ((1 - p) * 0.5 * power).toFixed(3));
    }
  }

  // ── Исходные документы #outgoing + бейджи ──────────────────────────────────
  function updateOutDocs() {
    for (let i = 0; i < outDocs.length; i++) {
      const d = outDocs[i];
      const dx = Math.sin(T * 0.72 + d.ph) * d.ax;
      const dy = Math.sin(T * 0.96 + d.ph * 1.3) * d.ay;
      const rot = Math.sin(T * 0.58 + d.ph) * d.ra;
      d.el.setAttribute('transform', 'translate(' + (d.tx + dx).toFixed(2) + ' ' + (d.ty + dy).toFixed(2) + ') rotate(' + rot.toFixed(2) + ')');
      if (d.badge) {
        const bs = 0.97 + 0.07 * (0.5 + 0.5 * Math.sin(T * 2.1 + d.bph));
        d.badge.setAttribute('transform', 'translate(' + (d.bx + dx).toFixed(2) + ' ' + (d.by + dy).toFixed(2) + ') scale(' + bs.toFixed(3) + ')');
      }
    }
    E.f3Halo.setAttribute('opacity', (0.5 + 0.28 * (0.5 + 0.5 * Math.sin(T * 3.0 + 1))).toFixed(3));
  }

  // ── Летящие документы: из луча в «Отправлено» ──────────────────────────────
  const LANES = [
    { p0: [716, 372], c1: [860, 418], c2: [990, 462], p3: [1110, 508], bp: 0.40, dur: 2.35, r0: -8, r1: 18, s: 0.80 },
    { p0: [730, 368], c1: [892, 404], c2: [1030, 444], p3: [1148, 506], bp: 0.46, dur: 2.55, r0: -10, r1: 15, s: 0.74 },
    { p0: [708, 380], c1: [840, 434], c2: [956, 474], p3: [1080, 506], bp: 0.42, dur: 2.25, r0: -6, r1: 22, s: 0.84 }
  ];
  function stripHooks(node) {
    const attrs = ['id', 'class', 'transform', 'data-tx', 'data-ty', 'data-ph'];
    for (let a = 0; a < attrs.length; a++) node.removeAttribute(attrs[a]);
    const all = node.querySelectorAll('[id]');
    for (let i = 0; i < all.length; i++) all[i].removeAttribute('id');
    return node;
  }
  function makeFlightDoc(kind) {
    const g = stripHooks((kind === 'folder' ? folderTpl : codeTpl).cloneNode(true));
    if (kind === 'folder') {
      const cols = ['#8df5f2', '#73e9e6', '#79e7e9'];
      g.setAttribute('color', cols[(Math.random() * cols.length) | 0]);
    } else {
      g.setAttribute('color', '#9fe8ec');
      g.insertBefore(mk('ellipse', { cx: 53, cy: 36, rx: 80, ry: 56, fill: 'url(#doc-halo)', opacity: 0.55 }), g.firstChild);
    }
    const badge = mk('g', {}, g);
    mk('ellipse', { cx: 0, cy: 0, rx: 15, ry: 13, fill: '#75f1ed', stroke: '#164b58', 'stroke-width': 2 }, badge);
    mk('path', { d: 'm-7 0 4.5 3.5 8-7', fill: 'none', stroke: '#164b58', 'stroke-width': 2.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, badge);
    const bx = kind === 'folder' ? 92 : 100, by = -8;
    badge.setAttribute('transform', 'translate(' + bx + ' ' + by + ') scale(0)');
    E.flightLayer.appendChild(g);
    g.style.display = 'none';
    return { g, badge, bx, by, kind, active: false, arrived: false, job: false };
  }
  function pickSlot(want) {
    for (let k = 0; k < flightPool.length; k++) if (!flightPool[k].active && flightPool[k].kind === want) return flightPool[k];
    for (let k = 0; k < flightPool.length; k++) if (!flightPool[k].active) return flightPool[k];
    return null;
  }
  function spawnFlight() {
    const want = (outSeq % 4 === 2) ? 'code' : 'folder';
    const slot = pickSlot(want);
    if (!slot) return null;
    const lane = LANES[(outSeq + ((Math.random() * 2) | 0)) % LANES.length];
    outSeq++;
    slot.active = true;
    slot.arrived = false;
    slot.job = false;
    slot.lane = lane;
    slot.dur = lane.dur * rand(0.94, 1.06);
    slot.t0 = T;
    slot.ph = rand(0, 6.28);
    slot.g.style.display = '';
    return slot;
  }
  // Документ-результат вакансии: долетает до ящика за flightSec (по сцене).
  function spawnJobDoc(flightSec) {
    const want = (jobSeq++ % 2 === 0) ? 'folder' : 'code';
    const slot = pickSlot(want);
    if (!slot) return null;
    flash = Math.max(flash, 0.55);
    const lane = LANES[(jobSeq + ((Math.random() * 2) | 0)) % LANES.length];
    slot.active = true;
    slot.arrived = false;
    slot.job = true;
    slot.lane = lane;
    slot.dur = Math.max(0.5, flightSec / 0.9); // p = 0.9 (прилёт) ровно через flightSec
    slot.t0 = T;
    slot.ph = rand(0, 6.28);
    slot.g.style.display = '';
    return slot;
  }
  function updateFlight() {
    for (let k = 0; k < flightPool.length; k++) {
      const s = flightPool[k];
      if (!s.active) continue;
      const p = (T - s.t0) / s.dur;
      if (p >= 1) { s.active = false; s.job = false; s.g.style.display = 'none'; continue; }
      const L = s.lane;
      const q = cubicAt(L, p);
      const x = q[0] + Math.sin(p * 7 + s.ph) * 3;
      const y = q[1] + Math.cos(p * 6 + s.ph) * 2.5;
      let sc = L.s;
      if (p < 0.14) sc *= 0.2 + 0.8 * easeOutBack(Math.min(1, p / 0.14));
      if (p > 0.84) sc *= 1 - 0.2 * (p - 0.84) / 0.16;
      const rot = lerp(L.r0, L.r1, Math.pow(p, 1.3)) + Math.sin(p * 5 + s.ph) * 3;
      s.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + Math.max(0.05, sc).toFixed(3) + ')');
      let bs = 0;
      if (p > L.bp) bs = easeOutBack(clamp((p - L.bp) / 0.15, 0, 1));
      s.badge.setAttribute('transform', 'translate(' + s.bx + ' ' + s.by + ') scale(' + bs.toFixed(3) + ')');
      if (!s.arrived && p >= 0.9) {
        s.arrived = true;
        bump = 1;
        flash = 1;
        emitAt(1110, 488, s.job ? 8 : 6);
      }
    }
  }

  // ── Оператор и пульт ───────────────────────────────────────────────────────
  function updateOperator() {
    const breath = Math.sin(RT * 1.05) * 1.15;
    const lean = Math.sin(RT * 0.82) * 0.42;
    const press = pressClock > 0 ? Math.sin(Math.PI * clamp(pressClock, 0, 1)) : 0;
    // При запуске оператор наклоняется к пульту — его собственная рука ложится на кнопку
    E.opTorso.setAttribute('transform', 'rotate(' + (lean + press * 2.5).toFixed(2) + ' 205 560) translate(0 ' + (breath + press * 1.2).toFixed(2) + ')');
    const scBase = 0.72 + 0.28 * power + press * 0.14; // слова на экране читаются и в покое
    E.opScreen.setAttribute('opacity', Math.min(1, scBase * (0.9 + 0.1 * Math.sin(T * 1.6) + 0.08 * press)).toFixed(3));
    E.opScreenGlow.setAttribute('opacity', Math.min(1, power * (0.28 + 0.12 * (0.5 + 0.5 * Math.sin(T * 1.4))) + press * 0.18).toFixed(3));
    const sp = (T / 2.4) % 1;
    E.opScan.setAttribute('y', lerp(0, 30, sp).toFixed(1));
    E.opScan.setAttribute('opacity', (Math.sin(Math.PI * sp) * 0.4 * power).toFixed(2));
    for (let k = 0; k < buttonKids.length; k++) {
      const b = buttonKids[k];
      const on = 0.5 + 0.5 * Math.sin(T * 2.4 + k * 1.9);
      b.setAttribute('opacity', (0.55 + 0.45 * on * power).toFixed(2));
    }
    // Кнопка под рукой оператора мягко проседает и даёт маленькое кольцо нажатия
    if (buttonKids.length) {
      const b = buttonKids[0];
      const cx = +b.getAttribute('cx') || 342, cy = +b.getAttribute('cy') || 480;
      b.setAttribute('transform', 'translate(' + cx + ' ' + cy + ') scale(1 ' + (1 - 0.26 * press).toFixed(3) + ') translate(' + (-cx) + ' ' + (-cy) + ')');
    }
    if (E.btnRing) {
      const p = clamp(pressClock, 0, 1);
      E.btnRing.setAttribute('r', (4 + p * 10).toFixed(1));
      E.btnRing.setAttribute('opacity', (pressClock > 0 ? Math.sin(Math.PI * p) * 0.5 : 0).toFixed(3));
    }
    // Индикаторы на лазерной голове (сама голова жёстко закреплена на рельсе)
    for (let i = 0; i < E.laserLeds.length; i++) {
      const l = E.laserLeds[i];
      const on = 0.5 + 0.5 * Math.sin(T * l.sp + l.ph);
      l.el.setAttribute('opacity', (0.4 + 0.6 * on * power).toFixed(2));
    }
  }

  // ── Ambient-пятна, пыль, параллакс ─────────────────────────────────────────
  function updateDust() {
    for (let k = 0; k < dust.length; k++) {
      const d = dust[k];
      d.el.setAttribute('cx', (d.x + Math.sin(RT * d.sp + d.ph) * d.dx).toFixed(1));
      d.el.setAttribute('cy', (d.y + Math.cos(RT * d.sp * 0.8 + d.ph * 1.6) * d.dy).toFixed(1));
      d.el.setAttribute('opacity', Math.max(0, d.base * (0.55 + 0.45 * Math.sin(RT * d.tw + d.ph))).toFixed(3));
    }
  }

  // ── Логика вакансий Habr: спавн по таймеру, одобрение/отсев ────────────────
  function chip(text) {
    if (!fx) return;
    const c = document.createElement('span');
    c.className = 'why';
    c.textContent = '✕ ' + text;
    fx.append(c);
    setTimeout(() => c.remove(), 1700);
  }
  function updateJobs() {
    if (queue.length && T >= nextCardT) {
      jobs.push({ t0: T, approved: queue.shift(), decided: false, done: false, dueAt: 0 });
      cutJob = jobs[jobs.length - 1];
      nextCardT = T + 1.8;
    }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const age = T - job.t0;
      if (!job.decided && age >= 0.9) {
        job.decided = true;
        if (job.approved) {
          if (!REDUCE) spawnJobDoc(1.35);
          job.dueAt = T + 1.35;
        } else {
          rejT = 1;
          job.dueAt = T + 0.85;
        }
      }
      if (job.decided && !job.done && T >= job.dueAt) {
        job.done = true;
        if (job.approved) {
          approvedCount++;
          try { props.onApprovedCountChange?.(approvedCount); } catch (e) { /* колбэк не должен ломать сцену */ }
        } else {
          rejectedCount++;
          try { props.onRejectedCountChange?.(rejectedCount); } catch (e) {}
        }
      }
    }
    if (jobs.some(j => j.done)) jobs = jobs.filter(j => !j.done);
  }

  // ── bind: ссылки на элементы и пулы ────────────────────────────────────────
  function bind(h) {
    const q = id => svg.querySelector('#' + id);
    const defs = svg.querySelector('defs');
    E = {
      structure: q('structure'), ambientA: q('ambient-a'), ambientB: q('ambient-b'),
      rays: q('rays'), rayGlow: q('ray-glow'), rayCore: q('ray-core'), rayFine: q('ray-fine'),
      rayOut: q('ray-out'), rayPaper: q('ray-paper-beam'), rayPulseA: q('ray-pulse-a'), rayPulseB: q('ray-pulse-b'),
      rayArrows: q('ray-arrows'), rayArrowheads: q('ray-arrowheads'),
      incFar: q('inc-far'), incStreaks: q('inc-streaks'), incExtra: q('inc-extra'),
      resume: q('resume'), resumeScan: q('resume-scan'), resumeLine: q('resume-line'), debris: q('debris'),
      outF1: q('out-f1'), outF2: q('out-f2'), outF3: q('out-f3'), outF4: q('out-f4'),
      badge1: q('badge-1'), badge2: q('badge-2'), f3Halo: q('f3-halo'),
      opTorso: q('op-torso'), opScreen: q('op-screen'), opScreenGlow: q('op-screen-glow'),
      opScan: q('op-scan'), opButtons: q('op-buttons'), btnRing: q('hb-btn-ring'),
      cutLine: q('hb-cut-line'), cutGlow: q('hb-cut-glow'), cutDot: q('hb-cut-dot'), cutDotHalo: q('hb-cut-halo'), cutDotCore: q('hb-cut-core'),
      laserHead: q('laser-head'), laserLeds: [],
      trayStack: q('tray-stack'), trayFlash: q('tray-flash'), trayCount: q('tray-count'),
      platenCut: q('platen-cut'), headSay: q('head-say'), headHint: q('head-hint'),
      flightLayer: q('flight'),
      flashA: q('flash-a'), flashB: q('flash-b'), sparkHalo: q('spark-halo'), sparkRaysA: q('spark-rays-a'),
      sparkRaysB: q('spark-rays-b'), sparkGlint: q('spark-glint'), sparkDots: q('spark-dots'),
      sparkExtra: q('spark-extra'), dustLayer: q('dust')
    };

    if (E.laserHead) {
      const leds = E.laserHead.querySelectorAll('circle');
      for (let i = 0; i < leds.length; i++) E.laserLeds.push({ el: leds[i], ph: i * 1.7 + 0.4, sp: 2.2 + (i % 3) * 1.3 });
    }
    T = 0; RT = 0; last = 0; bump = 0; flash = 0; rejT = 0;
    pressClock = 0; cutJob = null; laserBeam = 0;
    sparkAcc = 0; ringAcc = 0; outNext = 1.4; outSeq = 0; jobSeq = 0;
    px = 0; py = 0; tpx = 0; tpy = 0;
    incCards = []; cardTemplates = []; ghosts = []; ghostsStarted = false;
    debris = []; dotKids = []; outDocs = []; flightPool = []; buttonKids = [];
    sparks = []; rings = []; dust = [];

    Array.from(svg.querySelectorAll('.inc-card')).forEach((el, i) => {
      incCards.push({
        el,
        tx: +el.getAttribute('data-tx'), ty: +el.getAttribute('data-ty'),
        rot: +el.getAttribute('data-rot'), op: +el.getAttribute('data-op') || 1,
        ph: i * 1.9 + 0.4
      });
      cardTemplates.push({ html: el.innerHTML, color: el.getAttribute('color') });
    });
    // Дополнительные копии-«призраки» не нужны: лист резюме сам влетает на позицию.
    // Убираем статичные нарисованные карточки, стрелки и обломки, которые не
    // участвуют в сценарии: каждый документ на сцене — это конкретная вакансия.
    if (!REDUCE) {
      ['inc-far', 'inc-streaks', 'inc-a', 'inc-b', 'inc-c', 'inc-d', 'inc-extra', 'debris', 'ray-paper-beam'].forEach(id => {
        const n = q(id);
        if (n) n.style.display = 'none';
      });
      const outgoingG = q('outgoing');
      if (outgoingG) outgoingG.style.display = 'none';
    }
    // Лазер — только одна вертикальная полоса: убираем веерные лучи, звёзды и старые линии реза
    const raysG = q('rays');
    if (raysG) raysG.style.display = 'none';
    ['flash-a', 'flash-b', 'spark-halo', 'spark-rays-a', 'spark-rays-b', 'spark-glint', 'spark-dots',
     'hb-cut-line', 'hb-cut-glow', 'hb-cut-dot'].forEach(id => {
      const n = q(id);
      if (n) n.style.display = 'none';
    });

    // Новая вертикальная лазерная полоса (от сопла вниз) — под листом резюме
    const incomingG = q('incoming');
    const vbg = mk('g', { id: 'hb-vbeam' }, null);
    const vlines = [
      mk('line', { x1: BEAM_X, y1: BEAM_TOP, x2: BEAM_X, y2: BEAM_TOP, stroke: '#38fff5', 'stroke-width': 28, 'stroke-linecap': 'round', opacity: 0 }, vbg),
      mk('line', { x1: BEAM_X, y1: BEAM_TOP, x2: BEAM_X, y2: BEAM_TOP, stroke: '#5ffbf7', 'stroke-width': 13, 'stroke-linecap': 'round', opacity: 0 }, vbg),
      mk('line', { x1: BEAM_X, y1: BEAM_TOP, x2: BEAM_X, y2: BEAM_TOP, stroke: '#c8fffc', 'stroke-width': 5, 'stroke-linecap': 'round', opacity: 0 }, vbg),
      mk('line', { x1: BEAM_X, y1: BEAM_TOP, x2: BEAM_X, y2: BEAM_TOP, stroke: '#ffffff', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0 }, vbg)
    ];
    if (incomingG && incomingG.parentNode) incomingG.parentNode.insertBefore(vbg, incomingG);
    vBeam = { group: vbg, lines: vlines };

    // Пятно прожига на самом листе (в локальных координатах листа)
    if (E.resume) {
      const bg = mk('radialGradient', { id: 'hb-burn-grad', cx: '.5', cy: '.5', r: '.5' }, defs);
      mk('stop', { offset: '0', 'stop-color': '#0c0705', 'stop-opacity': '0.98' }, bg);
      mk('stop', { offset: '0.52', 'stop-color': '#1f0e08', 'stop-opacity': '0.96' }, bg);
      mk('stop', { offset: '0.78', 'stop-color': '#5c220e', 'stop-opacity': '0.9' }, bg);
      mk('stop', { offset: '0.91', 'stop-color': '#ff7a34', 'stop-opacity': '0.48' }, bg);
      mk('stop', { offset: '1', 'stop-color': '#ffb266', 'stop-opacity': '0' }, bg);
      const burnG = mk('g', { id: 'hb-burn' }, E.resume);
      burnHalo = mk('circle', { cx: 59, cy: 2, r: 18, fill: 'url(#flash)', opacity: 0 }, burnG);
      burnChar = mk('ellipse', { cx: 59, cy: 6, rx: 0, ry: 0, fill: 'url(#hb-burn-grad)', opacity: 0 }, burnG);
      burnHot = mk('ellipse', { cx: 59, cy: 2.5, rx: 2.2, ry: 1.4, fill: '#fff6e4', opacity: 0 }, burnG);
    }

    // Световой блик в точке попадания луча (поверх листа)
    const dynG = mk('g', { id: 'hb-dyn', 'pointer-events': 'none' }, svg);
    vImpact = mk('g', { opacity: 0 }, dynG);
    mk('circle', { cx: BEAM_X, cy: BEAM_HIT_Y, r: 21, fill: 'url(#flash)' }, vImpact);
    mk('ellipse', { cx: BEAM_X, cy: BEAM_HIT_Y, rx: 4, ry: 2.6, fill: '#fff8e8' }, vImpact);

    if (E.resume) {
      E.resume.setAttribute('transform', 'translate(' + RESUME_BASE.x + ' ' + RESUME_BASE.y + ') rotate(' + RESUME_BASE.r + ') scale(' + RESUME_BASE.s + ')');
      E.resume.setAttribute('opacity', REDUCE ? '1' : '0');
    }
    Array.from(E.debris.children).forEach((el, i) => {
      const raw = el.getAttribute('opacity');
      debris.push({ el, base: raw == null ? 1 : +raw, ph: i * 1.7 + 0.3, sp: 1.3 + (i % 3) * 0.5 });
    });
    Array.from(E.sparkDots.children).forEach((el, i) => {
      dotKids.push({ el, ph: i * 1.37 + 0.5, sp: 1.8 + (i % 5) * 0.55, base: 0.55 + (i % 3) * 0.2 });
    });
    outDocs = [
      { el: E.outF1, tx: 936, ty: 239, ph: 0.0, ax: 3.6, ay: 4.2, ra: 2.0, badge: E.badge1, bx: 1036, by: 248, bph: 0.2 },
      { el: E.outF2, tx: 1069, ty: 266, ph: 1.7, ax: 3.2, ay: 3.8, ra: 1.6, badge: E.badge2, bx: 1176, by: 270, bph: 1.5 },
      { el: E.outF3, tx: 816, ty: 311, ph: 3.1, ax: 3.5, ay: 4.6, ra: 1.5, badge: null },
      { el: E.outF4, tx: 956, ty: 352, ph: 2.4, ax: 3.8, ay: 4.4, ra: 2.2, badge: null }
    ];
    folderTpl = E.outF1.cloneNode(true);
    codeTpl = E.outF2.cloneNode(true);
    E.flightLayer.replaceChildren();
    for (let i = 0; i < 8; i++) flightPool.push(makeFlightDoc((i === 2 || i === 5 || i === 7) ? 'code' : 'folder'));

    buttonKids = Array.from(E.opButtons.children);
    for (let i = 0; i < 70; i++) {
      const ln = mk('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: '#d8ffff', 'stroke-width': 1.2, opacity: 0 }, E.sparkExtra);
      ln.style.display = 'none';
      sparks.push({ el: ln, active: false });
    }
    for (let i = 0; i < 4; i++) {
      const c = mk('circle', { cx: 669, cy: 343, r: 4, fill: 'none', stroke: '#9ffaf6', 'stroke-width': 1.4, opacity: 0 }, E.sparkExtra);
      c.style.display = 'none';
      rings.push({ el: c, active: false });
    }
    for (let i = 0; i < 24; i++) {
      const c = mk('circle', { cx: 0, cy: 0, r: rand(0.6, 1.7).toFixed(2), fill: '#c9f8fb', opacity: 0 }, E.dustLayer);
      dust.push({
        el: c, x: rand(70, 1270), y: rand(56, 706), ph: rand(0, 6.28),
        sp: rand(0.14, 0.42), dx: rand(7, 22), dy: rand(5, 15),
        base: rand(0.05, 0.2), tw: rand(0.5, 1.5)
      });
    }
  }

  // ── Кадр ───────────────────────────────────────────────────────────────────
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

  function update(dt) {
    if (!E) return;
    tick++;
    const every2 = (tick & 1) === 0;
    const every4 = (tick & 3) === 0;
    if (pressClock > 0) {
      pressClock += dt / 0.52;
      if (pressClock >= 1) pressClock = 0;
    }
    const dT = dt * speed;
    updateJobs();
    updateResume();
    if (every2) updateOperator();
    updateBeam();
    updateFlight();
    sparkAcc += dT * 26 * laserBeam;
    while (sparkAcc >= 1) { sparkAcc -= 1; if (laserBeam > 0.15) spawnSpark(); }

    if (every2) {
      E.ambientA.setAttribute('opacity', (0.5 + 0.5 * power * (0.8 + 0.15 * Math.sin(T * 0.8))).toFixed(3));
      E.ambientB.setAttribute('opacity', (0.5 + 0.5 * power * (0.8 + 0.15 * Math.sin(T * 0.95 + 1.4))).toFixed(3));
    }

    bump *= Math.exp(-dt * 7);
    flash *= Math.exp(-dt * 6);
    rejT *= Math.exp(-dt * 4);
    E.trayStack.setAttribute('transform', 'translate(1050 ' + (378 - 6.5 * bump).toFixed(2) + ')');
    E.trayFlash.setAttribute('opacity', (flash * 0.85).toFixed(3));

    updateDynamicSparks(dt);
    if (every2) updateDust();

    px += (tpx - px) * Math.min(1, dt * 4);
    py += (tpy - py) * Math.min(1, dt * 4);
    E.structure.setAttribute('transform', 'translate(' + (-px * 2.1).toFixed(2) + ' ' + (-py * 1.4).toFixed(2) + ')');
  }

  function frame(ts) {
    rafId = 0;
    if (!looping) return;
    if (!E || !host || !host.isConnected || !host.offsetWidth) { stopLoop(); return; }
    const now = ts / 1000;
    const dt = last ? Math.min(0.1, now - last) : 0.016;
    last = now;
    RT += dt;
    const busy = queue.length > 0 || jobs.length > 0 || (cutJob && T - cutJob.t0 < 1.7);
    const targetSpeed = mode === 'sending' || busy ? 1 : 0;
    if (targetSpeed > speed) speed += (1 - speed) * Math.min(1, dt * 3.2);
    else speed += (0 - speed) * Math.min(1, dt * 5);
    if (!targetSpeed && speed < 0.003) speed = 0;
    if (targetSpeed && speed > 0.997) speed = 1;
    T += dt * speed;
    const pTarget = mode === 'idle' && !busy ? 0 : 1;
    power += (pTarget - power) * Math.min(1, dt * 4.5);
    update(dt);
    if (!targetSpeed && speed === 0 && Math.abs(pTarget - power) < 0.003 && !pressClock) { stopLoop(); return; } // неактивна — стоит
    if (looping) rafId = window.requestAnimationFrame(frame);
  }

  function setMode(m) {
    if (m !== 'idle' && m !== 'sending' && m !== 'paused') m = 'idle';
    const prev = mode;
    mode = m;
    if (m === 'sending' && prev !== 'sending') {
      if (!REDUCE) pressClock = 0.001;
    }
  }

  // ── Публичный API (общий для сцен площадок) ──────────────────────────────
  function info(d) {
    if (!E || !d) return;
    E.trayCount.textContent = d.limit ? d.sent + ' из ' + d.limit : String(d.sent || 0);
    // стопка в ящике растёт по-настоящему: пусто — 0, доверху — дневной лимит
    const kids = Array.from(E.trayStack.children), n = kids.length;
    const k = !d.sent ? 0 : d.limit ? Math.max(1, Math.min(n, Math.ceil(d.sent / d.limit * n))) : n;
    kids.forEach((f, i) => { f.style.display = i >= n - k ? '' : 'none'; });
    if (E.platenCut) E.platenCut.textContent = 'ОТСЕВ ' + (d.cut || 0);
    lines(E.headSay, d.say, 7, 18);
    lines(E.headHint, d.hint, 11, 12);
    E.headSay.setAttribute('fill', d.warn ? '#ffc061' : '#bafdfa');
    E.headHint.setAttribute('fill', d.warn ? '#ffd79a' : '#8fe0e6');
  }
  // Панель лазерной головы узкая: слова переносятся по строкам.
  function lines(el, text, max, dy) {
    if (!el) return;
    const out = [];
    String(text || '').split(' ').forEach(w => {
      const k = out.length - 1;
      if (k >= 0 && (out[k] + ' ' + w).length <= max) out[k] += ' ' + w; else out.push(w);
    });
    el.textContent = '';
    out.forEach((t, i) => mk('tspan', { x: el.getAttribute('x'), dy: i ? dy : 0 }, el).textContent = t);
  }
  function verdicts(ok, cut) {
    const add = [];
    for (let i = 0; i < Math.min(ok, 4); i++) add.push(true);
    for (let i = 0; i < Math.min(cut, 3); i++) add.push(false);
    queue = queue.concat(add).slice(-6);
    if (!jobs.length && nextCardT < T) nextCardT = T;
    if (!looping && host && host.offsetWidth) startLoop();
  }

  function unmount() {
    stopLoop();
    if (io) { io.disconnect(); io = null; }
    cleanup.forEach(fn => { try { fn(); } catch (e) {} });
    cleanup = [];
    if (sentObs) { sentObs.disconnect(); sentObs = null; }
    if (reducedTimer) { clearInterval(reducedTimer); reducedTimer = 0; }
    E = null; svg = null; fx = null; host = null;
  }

  function mount(el, p) {
    if (!el) return;
    unmount();
    props = Object.assign({ mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null }, p || {});
    mode = props.mode === 'sending' || props.mode === 'paused' ? props.mode : 'idle';
    approvedCount = props.approved0 || 0;
    rejectedCount = 0;
    jobs = []; queue = []; nextCardT = 0; speed = mode === 'sending' ? 1 : 0; power = mode === 'idle' ? 0 : 1; last = 0;

    el.innerHTML = SVG + '<div class="fx" aria-hidden="true"></div>';
    svg = el.querySelector('svg.ls-svg');
    fx = el.querySelector('.fx');
    host = el.closest('.habr-card') || el;
    bind(host);
    const fit = () => svg && svg.setAttribute('viewBox', host.clientWidth / Math.max(1, host.clientHeight) < 1.3 ? '545 36 690 685' : '56 36 1232 685');
    fit();
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(fit); ro.observe(host); cleanup.push(() => ro.disconnect()); }


    if (!REDUCE) {
      const onMove = e => {
        const r = host.getBoundingClientRect();
        tpx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
        tpy = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
      };
      const onLeave = () => { tpx = 0; tpy = 0; };
      host.addEventListener('pointermove', onMove);
      host.addEventListener('pointerleave', onLeave);
      cleanup.push(() => host && host.removeEventListener && host.removeEventListener('pointermove', onMove));
      cleanup.push(() => host && host.removeEventListener && host.removeEventListener('pointerleave', onLeave));
    }

    if (REDUCE) {
      // Статичный кадр: лист под вертикальным лучом; логика счётчиков идёт без анимации.
      power = 1; speed = 0;
      cutJob = { approved: true, t0: -0.62 };
      update(0);
      reducedTimer = setInterval(() => {
        if (queue.length || jobs.length) { T += 0.2; updateJobs(); }
      }, 200);
      return;
    }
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
    const next = Object.assign({}, props, p);
    props = next;
    if (p.mode !== undefined) setMode(p.mode);
    if (!REDUCE && host && host.offsetWidth) startLoop();
  }

  window.HabrLaserStage = { mount, update: updateProps, info, verdicts, unmount };
})();
