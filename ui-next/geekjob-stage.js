// Сцена «GeekJob» — «Рабочие места GeekJob» (векторная ночная редакция).
// Графика — готовый SVG (три рабочих места в тёмном интерьере: зелёная комната
// разработки, оранжевая выбранная комната и синяя инфраструктурная, персонаж
// тянется к подсвеченной карточке вакансии). Скрипт оживляет слои без библиотек
// и без тяжёлых фильтров на движущихся объектах:
//   — комнаты дышат светом, рамки подсвечиваются, мониторы и растения колышутся;
//   — персонаж дышит, наклоняет голову и тянется рукой к карточке вакансии;
//   — карточка парит, её галочка пульсирует, связи между комнатами «текут»;
//   — вакансия проигрывается только по настоящему событию — verdicts(ok, cut):
//     отклик — галочка вспыхивает и по связям бежит импульс, отсев — карточка
//     тускнеет и вздрагивает;
//   — состояние площадки — state(s): старт — свет загорается по комнатам слева
//     направо; поиск — по связям бегут импульсы; отклик — карточка влетает в
//     монитор оранжевой комнаты с конфетти; отсев — пиксели осыпаются на полку;
//     пауза — рука опущена, свет приглушён; ожидание — свет погашен, у ноутбука
//     горит индикатор; лимит — персонаж потягивается, комнаты в тёплом свете;
//     сбой — помехи на мониторе;
//   — цифры в сцене — info(): статус на мониторе выбранной комнаты, счёт на
//     карточке вакансии, «отсев» на коробке. Неактивная площадка — сцена стоит.
//
// Наружу: window.GeekJobStage = { mount, update, info, verdicts, state, unmount }.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="gj-svg" viewBox="0 0 1672 941" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Рабочие места GeekJOB</title>
  <desc>Три рабочих места в тёмном интерьере и персонаж, тянущийся к подсвеченной карточке вакансии.</desc>
  <defs>
    <clipPath id="gj-frame"><rect x="20" y="19" width="1632" height="903" rx="34"/></clipPath>
    <clipPath id="gj-left-window"><path d="m61 333q10-49 72-65 21 30 20 65v262H61Z"/></clipPath>
    <clipPath id="gj-green-room"><path d="M369 273q0-24 23-25l270-20q28-2 28 29v268q0 26-24 26H393q-24 0-24-24Z"/></clipPath>
    <clipPath id="gj-orange-room"><path d="M768 244q0-23 25-25l315-25q28-2 28 29v301q0 27-25 27H795q-27 0-27-25Z"/></clipPath>
    <clipPath id="gj-blue-room"><path d="M1217 208q0-23 24-25l309-25q29-2 29 28v334q0 26-25 26h-312q-25 0-25-25Z"/></clipPath>
    <linearGradient id="gj-wall" x2=".64" y2="1"><stop stop-color="#222936"/><stop offset=".46" stop-color="#171e2a"/><stop offset="1" stop-color="#131b27"/></linearGradient>
    <linearGradient id="gj-shelf" x2=".62" y2="1"><stop stop-color="#30384c"/><stop offset="1" stop-color="#202937"/></linearGradient>
    <linearGradient id="gj-book" x2="1" y2=".32"><stop stop-color="#303a50"/><stop offset=".62" stop-color="#252d3e"/><stop offset="1" stop-color="#1d2635"/></linearGradient>
    <linearGradient id="gj-cool-room" x2=".38" y2="1"><stop stop-color="#202633"/><stop offset="1" stop-color="#101722"/></linearGradient>
    <linearGradient id="gj-warm-room" x2=".42" y2="1"><stop stop-color="#4b3c25"/><stop offset=".41" stop-color="#29251f"/><stop offset="1" stop-color="#161b21"/></linearGradient>
    <linearGradient id="gj-screen" x2=".45" y2="1"><stop stop-color="#31384c"/><stop offset="1" stop-color="#202737"/></linearGradient>
    <linearGradient id="gj-case" x2=".3" y2="1"><stop stop-color="#ede0cf"/><stop offset=".37" stop-color="#fbe2ca"/><stop offset="1" stop-color="#f4d4b8"/></linearGradient>
    <linearGradient id="gj-coat" x2=".53" y2="1"><stop stop-color="#343d54"/><stop offset=".59" stop-color="#252d41"/><stop offset="1" stop-color="#1a2333"/></linearGradient>
    <linearGradient id="gj-skin" x2=".54" y2=".82"><stop stop-color="#ffd0af"/><stop offset=".72" stop-color="#f5a98b"/><stop offset="1" stop-color="#ba7764"/></linearGradient>
    <linearGradient id="gj-leaf" x2=".5" y2="1"><stop stop-color="#557b54"/><stop offset="1" stop-color="#273f35"/></linearGradient>
    <radialGradient id="gj-amber"><stop stop-color="#ffbf53" stop-opacity=".65"/><stop offset=".43" stop-color="#e3a033" stop-opacity=".28"/><stop offset="1" stop-color="#eeb348" stop-opacity="0"/></radialGradient>
    <radialGradient id="gj-light"><stop stop-color="#ccc5f1" stop-opacity=".42"/><stop offset="1" stop-color="#ccc5f1" stop-opacity="0"/></radialGradient>
    <filter id="gj-halo" x="-.4" y="-.6" width="1.8" height="2.2"><feGaussianBlur stdDeviation="13"/></filter>
    <g id="gj-book-row" fill="url(#gj-book)">
      <rect width="23" height="90" rx="3"/><rect x="28" y="-7" width="23" height="97" rx="3"/><rect x="57" y="-15" width="20" height="105" rx="3"/><rect x="83" y="-15" width="23" height="105" rx="3"/><rect x="112" y="5" width="20" height="86" rx="3" transform="rotate(-8 112 5)"/>
      <path d="M4 19h14m14-8h13m16-9h13m13-3h15" fill="none" stroke="#4b5671" stroke-width="2" opacity=".22"/>
    </g>
    <g id="gj-book-stack" fill="url(#gj-book)">
      <rect width="101" height="22" y="43" rx="4"/><rect x="11" width="84" height="18" y="21" rx="3"/><rect x="19" width="70" height="17" rx="3"/>
      <path d="M7 48h84M18 26h61M24 5h53" stroke="#434c65" stroke-width="1.8" opacity=".36"/>
    </g>
    <g id="gj-box"><rect width="104" height="90" rx="4" fill="#30394c"/><path d="M3 4h98v13H3Z" fill="#374054"/><rect x="35" y="19" width="36" height="11" rx="5" fill="#131d2a"/></g>
    <g id="gj-spot"><ellipse cx="0" cy="0" rx="38" ry="9.5" fill="#131a26"/><ellipse cy="7" rx="37" ry="6" fill="#bdb8d4"/><ellipse cy="31" rx="80" ry="55" fill="url(#gj-light)" opacity=".56"/></g>
    <g id="gj-small-plant">
      <path d="M-21 0h42l-7 29h-29Z" fill="#555a70" stroke="#222b3b" stroke-width="2"/>
      <path d="M0 2C-10-29-35-22-36-15-24-16-20 1 0 2Zm0 0c-1-32 23-42 20-27-2 9-11 16-20 27Zm1-1q25-30 37-12Q26-12 17 1Z" fill="#465952"/>
      <path d="M-6-8q-34 3-36 38 15-7 18-19-6 18-6 35 15-3 14-35M4-7q36 13 34 31-16-3-19-18m-16-1q6 27-1 60" fill="none" stroke="#4f6459" stroke-width="2.8"/>
      <path d="M-24 5q-22-5-21 17 17-3 21-17Zm6 16q-20 2-19 19 13-2 19-19Zm-9 21q-14 2-10 20 14-3 10-20Zm28 2q13-13 12-22-16 5-12 22Zm0 24q15-12 6-24-14 10-6 24Zm-26 1q-15 6-6 24 12-10 6-24Zm5-13q-9-12-16-3 3 10 16 3Zm45-40q20-2 19 13-14 1-19-13Z" fill="#475b55"/>
    </g>
    <g id="gj-desk-monitor">
      <rect width="111" height="89" rx="6" fill="#131b28" stroke="#50576d" stroke-width="5"/>
      <rect x="6" y="6" width="99" height="74" rx="3" fill="url(#gj-screen)"/>
      <path d="M46 88h20l3 20H42Z" fill="#343e52"/><rect x="26" y="107" width="58" height="5.5" rx="2.2" fill="#626a82"/>
    </g>
    <g id="gj-chair-mini"><path d="M0 19Q0 0 20 0h51q18 0 23 20l11 52H17Z" fill="#242c3e" stroke="#4c556d" stroke-width="3"/><path d="M95 70h35q10 0 10 8v5H22V71Z" fill="#202839"/></g>
    <g id="gj-big-plant">
      <path d="M0 0q-14-129-89-157M-2 0q11-165 61-215M3 0q28-91 66-106M-4 0q-31-94-85-89" fill="none" stroke="#415944" stroke-width="6"/>
      <path d="M-88-156q-49 5-91 47 11-62 68-80 45-15 72 26-26-8-49 7ZM25-159q-23-76 75-100-22 17-26 38-10 41-49 62ZM27-87q2-56 82-66-23 18-37 45-18 17-45 21Zm-83 29q-48 30-94 30 17-58 68-70 39-9 54 30-21-5-28 10Z" fill="url(#gj-leaf)"/>
      <path d="M-38-129q-34-1-59-19 45-19 58 12m107 23q24-19 40-38" fill="#293e34" opacity=".65"/>
    </g>
  </defs>
  <rect width="1672" height="941" fill="#151c28"/>
  <g clip-path="url(#gj-frame)">
    <rect x="20" y="19" width="1632" height="903" fill="url(#gj-wall)"/>
    <path d="M21 599h1630v322H21Z" fill="#171f2b"/>
    <g id="gj-architecture">
      <path d="M20 182q70-29 138 25 61 49 82 124h-50q-21-49-49-80-50-49-121-51Z" fill="#293346"/>
      <path d="M239 331Q237 98 385 20h58Q288 118 275 332v562h-34Z" fill="#202838"/>
      <path d="M177 322l64-5 38 7v26l-102 4Z" fill="#2c3649" stroke="#1c2533" stroke-width="3"/>
      <path d="M188 355h53v533h-53Z" fill="#293346"/>
      <g id="gj-arched-window" clip-path="url(#gj-left-window)">
        <rect x="59" y="267" width="98" height="336" fill="#334863"/>
        <path d="m59 419 96-61v126l-96 43Z" fill="#4d5f78" opacity=".3"/>
        <path d="M60 462q-5-24 13-24 12 0 14 14 1 12-4 19 22-2 24 6 10-1 14-7 12-29 24-15 8 7 8 20v129H59Z" fill="#253448"/>
        <path d="M58 501q13-29 30-20 7-7 17-3 19-1 20 19 0 11-10 15 28 0 29 13 3 14-16 20 25 1 26 20v39H58Z" fill="#1d2a3b"/>
        <path d="M107 599V339q0-37 35-62m-82 59 93 12m-94 55 95 10" fill="none" stroke="#131f2d" stroke-width="7"/>
      </g>
    </g>
    <g id="gj-library-shelves">
      <path d="m303 186 1354-127v22L296 205Zm-28 416 1377-4v21l-1377 2Zm0 139 1377 3v22l-1377-8Zm0 141 1377 7v24l-1377-12Z" fill="#262f40"/>
      <path d="M714 19h24v148h-24Zm410 0h24v107h-24Zm392 0h23v56h-23ZM715 621h23v301h-23Zm411 0h21v301h-21Z" fill="#263040"/>
      <g id="gj-library-books" opacity=".84">
        <use href="#gj-book-stack" transform="translate(428 115) rotate(-5) scale(.95)"/><use href="#gj-book-row" transform="translate(541 63) skewY(-6) scale(1.02 1.16)"/><use href="#gj-book-stack" transform="translate(753 85) rotate(-6) scale(1 1.03)"/><use href="#gj-book-row" transform="translate(875 40) skewY(-5) scale(.97 1.07)"/><use href="#gj-book-stack" transform="translate(946 65) rotate(-6) scale(.97 1.03)"/><use href="#gj-book-row" transform="translate(1166 15) skewY(-5) scale(.88 1.03)"/><use href="#gj-book-stack" transform="translate(1307 6) rotate(-6) scale(1.33 1.36)"/><rect x="1558" y="39" width="77" height="27" rx="4" transform="rotate(-5 1598 53)" fill="#2b3448"/>
        <use href="#gj-book-row" transform="translate(286 652) scale(1 .98)"/><use href="#gj-box" transform="translate(436 671) scale(1.05 .77)"/><use href="#gj-book-row" transform="translate(607 653) scale(.82 .98)"/>
        <use href="#gj-book-row" transform="translate(756 660) scale(.83 .96)"/><use href="#gj-book-row" transform="translate(849 660) scale(.68 .96)"/><use href="#gj-book-stack" transform="translate(969 673) scale(.96 1.12)"/><use href="#gj-book-row" transform="translate(1165 655) scale(1.04 1.04)"/><use href="#gj-box" transform="translate(1379 673) scale(.97 .82)"/><use href="#gj-book-row" transform="translate(1501 639) scale(1 1.23)"/>
        <use href="#gj-book-row" transform="translate(286 792) scale(1 1.01)"/><use href="#gj-book-row" transform="translate(757 801) scale(.82 .95)"/><use href="#gj-book-row" transform="translate(866 805) scale(.65 .93)"/><use href="#gj-box" transform="translate(997 800)"/><use href="#gj-box" transform="translate(1170 808) scale(1.02 .94)"/><use href="#gj-book-row" transform="translate(1300 795) scale(.76 1.09)"/><use href="#gj-book-row" transform="translate(1433 806) scale(.89 1)"/>
        <path d="m1094 661 14 2-21 83-12-2Zm17 0 14 2-21 84-13-2ZM664 151l19-89 12-3-17 94Z" fill="#353f54"/>
      </g>
    </g>

    <g id="gj-coding-room">
      <path d="M350 273q0-38 37-42l272-23q50-4 50 45v273q0 45-45 46H393q-43 0-43-45Z" fill="#101722" stroke="#111823" stroke-width="10" opacity=".56"/>
      <g clip-path="url(#gj-green-room)">
        <rect x="357" y="210" width="348" height="361" fill="url(#gj-cool-room)"/>
        <path d="m373 248 40 24 279-19 2-25Zm0 0 41 23-1 262-42 29Z" fill="#272e3f"/>
        <g id="gj-coding-light" transform="translate(553 253) scale(.93)"><use href="#gj-spot"/></g>
        <path d="m390 349 305-15v13l-305 15Z" fill="#4c5268"/>
        <g id="gj-coding-plant" transform="translate(443 315) rotate(4)"><use href="#gj-small-plant"/></g>
        <use href="#gj-book-row" transform="translate(620 291) skewY(-4) scale(.44 .51)"/>
        <path d="m599 339 13-46 11-1-13 47Z" fill="#4d536a" stroke="#626782" stroke-width="1.2"/>
        <g id="gj-coding-computer">
          <use href="#gj-desk-monitor" transform="translate(483 384) matrix(1 -.038 0 1.04 0 0) scale(1.32 .94)"/>
          <path id="gj-code-lines" d="M507 399h24m-24 10h63m-63 10h36m-36 10h50m-50 10h69m-69 9h47" fill="none" stroke="#6a738d" stroke-width="3" stroke-linecap="round"/>
          <path d="m590 413-7 6 7 6m9-15-5 18m12-16 8 6-8 7" fill="none" stroke="#8990ac" stroke-width="2.6" stroke-linecap="round"/>
          <path d="M500 400h.1m0 10h.1m0 10h.1m0 10h.1m0 10h.1m0 9h.1" stroke="#8790a7" stroke-width="3.2" stroke-linecap="round"/>
        </g>
        <path d="m386 501 309-5v13l-309 4Zm261 10h24v53h-24Z" fill="#3d475c"/>
        <use href="#gj-book-stack" transform="translate(404 477) scale(.52 .33)"/>
        <g id="gj-coding-mug"><path d="M659 474q17-4 12 11-4 6-13 5" fill="none" stroke="#59647b" stroke-width="3"/><path d="M640 468h25v22q0 6-7 6h-11q-7 0-7-6Z" fill="#667089"/><path d="M644 473v17" stroke="#8690a5" stroke-width="2"/></g>
        <use id="gj-coding-chair" href="#gj-chair-mini" transform="translate(430 482) rotate(-2)"/>
      </g>
      <path id="gj-green-frame" d="M359 273q0-30 31-33l271-22q39-4 39 35v272q0 37-35 37H392q-33 0-33-34Z" fill="none" stroke="#619160" stroke-width="19"/>
    </g>

    <g id="gj-selected-room">
      <path d="M747 244q0-42 43-46l315-27q54-3 54 48v308q0 45-46 46H795q-48 0-48-47Z" fill="#15171e" stroke="#0e1520" stroke-width="8" opacity=".66"/>
      <g clip-path="url(#gj-orange-room)">
        <rect x="757" y="183" width="399" height="375" fill="url(#gj-warm-room)"/>
        <path d="m766 216 55 29 325-25v-25Zm1 0 54 29-1 273-52 32Z" fill="#59462b" opacity=".66"/>
        <g id="gj-selected-light">
          <ellipse cx="970" cy="286" rx="141" ry="96" fill="url(#gj-amber)"/>
          <path d="m943 230 56-1 112 195H832Z" fill="url(#gj-amber)" opacity=".45"/>
          <ellipse cx="969" cy="222" rx="39" ry="8.5" fill="#6d542a"/><ellipse cx="969" cy="230" rx="38" ry="6.5" fill="#ffd16c"/>
        </g>
        <g id="gj-selected-monitor">
          <path d="M887 326h147q11 0 12 11v76H887Z" fill="#1c1a1a" opacity=".54" transform="translate(3 6)"/>
          <rect x="883" y="320" width="146" height="93" rx="6" fill="#34312b" stroke="#ad987f" stroke-width="4"/>
          <rect x="892" y="329" width="129" height="75" rx="4" fill="#62574a" stroke="#282622" stroke-width="2.5"/>
          <rect x="906" y="343" width="102" height="11" rx="2" fill="#a99279"/><circle cx="912" cy="348" r="1.6" fill="#6b5a4a"/><circle cx="918" cy="348" r="1.6" fill="#84705b"/>
          <path d="M906 358h43v37h-43Zm49 2h49v4h-49Zm0 9h45v3h-45Zm0 9h51v3h-51Zm0 9h37v3h-37Z" fill="#8b7a65" opacity=".61"/>
          <rect x="892" y="329" width="129" height="75" rx="4" fill="#2a241d"/>
          <text id="gj-say" x="956" y="360" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="15" font-weight="700" fill="#ffd27a"></text>
          <text id="gj-hint" x="956" y="394" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="9" fill="#d9b98a" opacity=".85"></text>
          <path d="M945 414h21l4 20h-29Z" fill="#746657"/><rect x="928" y="432" width="55" height="5" rx="2" fill="#ae9779"/>
        </g>
        <g id="gj-selected-laptop">
          <path d="m1043 372 76-4q7 0 4 7l-15 51q-1 4-7 4l-79 3 15-55q1-4 6-6Z" fill="#65584a" stroke="#b8a18a" stroke-width="4"/>
          <path d="m1003 432 98-2q5 0 3 4l-105 3Z" fill="#a4917d"/>
        </g>
        <g id="gj-pencil-cup" stroke-linecap="round"><path d="m835 413-7-25m15 24 1-29m5 30 11-26" stroke="#d9a348" stroke-width="4.5"/><path d="M828 407h34l-3 29q-1 5-8 5h-13q-7 0-8-5Z" fill="#c88e2e"/><path d="m847 410-2 27" stroke="#e9b655" stroke-width="3"/></g>
        <path d="m790 441 349-9v16l-349 9Z" fill="#b37d2b"/><path d="m791 442 348-9" stroke="#e3ad47" stroke-width="3"/>
      </g>
      <path id="gj-orange-frame" d="M758 244q0-30 30-35l319-27q42-4 42 38v303q0 36-36 36H794q-36 0-36-34Z" fill="none" stroke="#ff851f" stroke-width="20"/>
    </g>

    <g id="gj-infra-room">
      <path d="M1198 207q0-42 41-46l311-25q50-4 50 45v342q0 46-43 46h-315q-44 0-44-44Z" fill="#0b141f" stroke="#121a28" stroke-width="8" opacity=".76"/>
      <g clip-path="url(#gj-blue-room)">
        <rect x="1206" y="152" width="385" height="406" fill="url(#gj-cool-room)"/>
        <path d="m1216 187 48 25 320-28v-25Zm0 0 48 24v313l-48 28Z" fill="#202838"/>
        <g id="gj-infra-light" transform="translate(1419 188) scale(1.03)"><use href="#gj-spot"/></g>
        <path d="m1242 306 337-19v15l-337 17Z" fill="#434b60"/>
        <g id="gj-infra-plant" transform="translate(1304 270) scale(.91)"><use href="#gj-small-plant"/></g>
        <use href="#gj-book-row" transform="translate(1489 233) skewY(-4) scale(.57 .62)"/>
        <path d="m1468 292 12-55 12-1-13 56Z" fill="#4c5268" stroke="#646a82" stroke-width="1.3"/>
        <g id="gj-cloud-monitor" transform="translate(1291 365) rotate(-2)">
          <use href="#gj-desk-monitor" transform="scale(1.04)"/>
          <path d="M39 57q-10 0-10-10t12-11q4-13 14-13 13 0 17 14 13-1 13 10 0 10-11 10Z" fill="#444b60" stroke="#7b819d" stroke-width="3" stroke-linejoin="round"/>
        </g>
        <g id="gj-cube-monitor" transform="translate(1420 361) rotate(-4)">
          <use href="#gj-desk-monitor" transform="scale(.96 1.03)"/>
          <path d="m50 19 21 11v27L49 69 29 55V29Zm21 11L50 41 29 29m21 12-1 28" fill="#434b60" stroke="#7c829e" stroke-width="3" stroke-linejoin="round"/>
        </g>
        <path d="m1236 488 342-6v15l-342 5Zm303 9h25v49h-25Z" fill="#3c465c"/>
        <use href="#gj-book-stack" transform="translate(1253 462) scale(.55 .38)"/>
        <g id="gj-headphones" fill="none"><path d="M1537 449q-6-36 15-37 20-1 20 33m-18 11v22m-14 2h27" stroke="#737c98" stroke-width="4" stroke-linecap="round"/><ellipse cx="1543" cy="455" rx="9" ry="12" fill="#3f4860" stroke="#747e98" stroke-width="2"/><ellipse cx="1567" cy="455" rx="9" ry="12" fill="#3f4860" stroke="#747e98" stroke-width="2"/></g>
        <use id="gj-infra-chair" href="#gj-chair-mini" transform="translate(1310 466) scale(1.06)"/>
      </g>
      <path id="gj-blue-frame" d="M1207 208q0-30 31-35l311-26q40-4 40 37v336q0 37-35 37h-312q-35 0-35-35Z" fill="none" stroke="#287dca" stroke-width="20"/>
    </g>

    <g id="gj-connections" fill="none" stroke-linecap="round">
      <path d="M709 368h47m396-4h49" stroke="#ffad38" stroke-width="13" filter="url(#gj-halo)"/>
      <path d="M709 368h47m396-4h49" stroke="#ffe2a6" stroke-width="5.5" stroke-dasharray="8 10"/>
    </g>
    <g id="gj-job-card-glow">
      <ellipse cx="938" cy="552" rx="205" ry="131" fill="url(#gj-amber)" opacity=".78"/>
      <path d="M823 477h259l-40 145H777Z" fill="#ffb856" opacity=".37" filter="url(#gj-halo)"/>
    </g>
    <g id="gj-job-card" transform="translate(814 478) rotate(-1.2) skewX(-17)">
      <rect width="281" height="136" rx="14" fill="url(#gj-case)" stroke="#fff4e6" stroke-width="2.5"/>
      <path d="M5 119V17q0-12 11-12h246" fill="none" stroke="#fff2de" stroke-width="2" opacity=".63"/>
      <g id="gj-card-briefcase">
        <rect x="15" y="19" width="67" height="66" rx="10" fill="#fb831e"/>
        <path d="M40 41v-4q0-5 5-5h8q6 0 6 5v5" fill="none" stroke="#fff1d8" stroke-width="4"/>
        <rect x="28" y="40" width="42" height="31" rx="4" fill="#fff1d8"/>
        <path d="M29 50q20 8 40 0" fill="none" stroke="#fb831e" stroke-width="2.5"/><rect x="46" y="51" width="8" height="9" rx="2" fill="#fb831e"/>
      </g>
      <g id="gj-xp"></g>
      <g id="gj-card-check"><rect x="196" y="91" width="64" height="33" rx="16" fill="#fb801c"/><path d="m218 107 7 7 12-12" fill="none" stroke="#fff1d8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
    </g>
    <g id="gj-character" stroke-linejoin="round">
      <g id="gj-character-head">
        <path d="M512 689h64l-10 50-65 4Z" fill="#b67d6c" stroke="#412f35" stroke-width="2.5"/>
        <path d="M503 623q18-24 55-18 24 3 31 24l8 28 8 11q4 7-6 10l-1 19q-2 21-15 21l-22-5-17 6-45-24Z" fill="url(#gj-skin)" stroke="#7c5350" stroke-width="2.4"/>
        <path d="M592 639q2 14 6 24l6 7q2 5-7 7l-1 21q-1 12-7 16" fill="none" stroke="#ffceb0" stroke-width="2.5"/>
        <path d="M481 670q-21-13-20-29 1-17 21-21-3-22 21-30 17-6 38 2 13 0 25-10 13-7 21 2 4 4 1 14 19-2 19 16 0 13-19 20 2 11-2 20v19l-8 3q-5-18-13-9-5 6-1 18 4 9 3 18-9 11-34 17l-6-5-7 7q-22-1-22-18l-10-1Z" fill="#202737" stroke="#4a4952" stroke-width="4"/>
        <path d="M469 647q-3-19 18-23-1-18 18-28 15-7 35-1 10 2 26-9" fill="none" stroke="#66616a" stroke-width="3" opacity=".5"/>
        <path d="M579 689q-13 8-16-5-5-18 6-21 8 0 9 12" fill="#dd987e" stroke="#5e4344" stroke-width="2"/>
      </g>
      <g id="gj-character-body">
        <path d="M443 749q12-10 28-12 49-9 106 2 32 5 50 37 19 33 5 88l-13 70H367q8-93 40-142 13-23 36-43Z" fill="url(#gj-coat)" stroke="#151e2d" stroke-width="4"/>
        <path d="M458 735q20-18 71-6 32 4 60 18-47 15-69 39-29 12-55-3-25-16-7-48Z" fill="#293247" stroke="#20283b" stroke-width="2.5"/>
        <path d="M456 742q18 15 55 10l58-9m-101 70q-26 24-43 101" fill="none" stroke="#54617c" stroke-width="3"/>
        <path d="M621 870l-7 56" fill="none" stroke="#b19579" stroke-opacity=".55" stroke-width="4"/>
      </g>
      <g id="gj-character-backpack">
        <path d="M455 754q-21-5-46 34-31 44-47 136m244-179q-43 4-83 63" fill="none" stroke="#4b5d7d" stroke-width="12"/>
        <path d="M404 811q17-9 39-8l70 6q29 3 29 30l-9 87H363l27-86q4-18 14-29Z" fill="#232d41" stroke="#131d2b" stroke-width="3"/>
        <path d="M417 808q26-3 78 6 20 5 15 24l-10 42q-3 12-16 12l-75-5q-29-2-23-24l9-34q5-16 22-21Z" fill="#2a3448" stroke="#172132" stroke-width="2.5"/>
        <path d="M371 923q21-96 34-106 11-12 37-11l65 7q18 5 18 22l-10 86" fill="none" stroke="#4b5872" stroke-width="3"/>
        <rect x="427" y="876" width="21" height="20" rx="3" transform="rotate(5 437 886)" fill="#3c4860"/>
      </g>
      <g id="gj-character-raised-arm">
        <path d="M606 752q27-1 44 3l37-10 37-33q16-12 39 4 13 9 6 25l-28 49q-12 21-34 34l-71 37q-25 14-42-9-15-20-13-56 2-34 25-44Z" fill="url(#gj-coat)" stroke="#1a2232" stroke-width="3"/>
        <path d="M589 755q36-9 59-1l37-8 41-35m-80 44q11 12 2 35m38-37q17 14 13 36m-91-23q-22 54 10 95" fill="none" stroke="#6f6d70" stroke-width="3"/>
        <path d="M682 747q11-4 23 12m-17-12 41-36" fill="none" stroke="#ad9076" stroke-width="3" opacity=".69"/>
        <path d="M724 713l15-15 30 16-7 18q-14-17-38-19Z" fill="#292f42" stroke="#1b2434" stroke-width="2.3"/>
        <g id="gj-character-hand">
          <path d="m744 700 8-15 3-28q1-7 5-12l10-13q4-4 4 2l-8 18 13-14q12-11 21-13 6-1 4 4l-21 19q15-10 25-13 6-2 6 3l-21 18q13-8 20-10 7-1 4 4l-19 15q11-7 17-6 5 2-1 6l-13 8q-5 3-8 13-4 10-21 16l-4 12q-9-11-24-14Z" fill="url(#gj-skin)" stroke="#b97e70" stroke-width="1.8"/>
          <path d="m752 687 5-28 6-10m17-7 19-14m-10 23 20-12m-15 21 20-12" fill="none" stroke="#ffd4bd" stroke-width="2" stroke-linecap="round"/>
        </g>
      </g>
    </g>
    <g id="gj-left-plant" transform="translate(55 797) rotate(-20)">
      <use href="#gj-big-plant" transform="scale(-.91 .9)"/>
    </g>
    <path d="M20 790h88q4 0 4 6v70H20Z" fill="#373e50"/>
    <path d="M20 864h309v21l-7 5v32H20Z" fill="#252b38" stroke="#151d2b" stroke-width="3"/>
    <path d="M20 865h306M215 872v50m107-34-107 3" fill="none" stroke="#52545c" stroke-width="2.2"/>
    <g id="gj-right-plant" transform="translate(1588 939)"><use href="#gj-big-plant" transform="scale(1 .85)"/></g>
    <g id="gj-logo" transform="translate(65 58)" font-family="Arial,sans-serif" font-weight="700" fill="#f8fafc">
      <text y="40" font-size="51" letter-spacing="-2.3">Geek</text>
      <g id="gj-logo-j"><rect x="135" width="43" height="45" rx="9" fill="#65b762"/><text x="156.5" y="35" text-anchor="middle" font-size="37">J</text></g>
      <g id="gj-logo-o"><rect x="182" width="43" height="45" rx="9" fill="#fc811e"/><text x="203.5" y="35" text-anchor="middle" font-size="37">O</text></g>
      <g id="gj-logo-b"><rect x="228" width="43" height="45" rx="9" fill="#1987dd"/><text x="249.5" y="35" text-anchor="middle" font-size="37">B</text></g>
    </g>
  </g>
  <rect x="20.5" y="19.5" width="1631" height="902" rx="33" fill="none" stroke="#65728d" stroke-opacity=".66" stroke-width="2.1"/>
</svg>`;

  const NS = 'http://www.w3.org/2000/svg';
  let queue = []; // вердикты с сервера, по одной вакансии за раз
  const CARD_BASE = { x: 814, y: 478, rot: -1.2 };
  const CHECK = { x: 1012, y: 581 };

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function mk(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function setT(el, v) { if (el) el.setAttribute('transform', v); }
  function setO(el, v) { if (el) el.setAttribute('opacity', v); }

  // ── Состояние стадии ───────────────────────────────────────────────────────
  let mode = 'idle';
  let props = { mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null };
  let approvedCount = 0, rejectedCount = 0;
  let T = 0, last = 0, speed = 0, tick = 0, activeLevel = 0;
  let looping = false, rafId = 0, io = null, reducedTimer = 0, reducedNext = 0.6, cleanup = [];
  let E = null, svg = null, fxHtml = null, host = null, root = null;
  let jobs = [], nextJobT = 0, seq = 0;
  let jobPulse = 0, checkPop = 0, cardDim = 0, cardLift = 0, cardShake = 0;
  let roomPulse = [0, 0, 0], activeRoom = -1;
  let motes = [], sparks = [], rings = [];
  // Сценарии по состоянию — в реальном времени, даже когда смена стоит
  let st = '', clock = 0, roomK = [1, 1, 1], roomAt = [0, 0, 0], lower = 0, stretch = 0, warm = 0;
  let sw = null, swSpark = null, swLever = null;
  let mini = null, pix = [], roomDim = [], tint = [], dots = [], led = null, glitch = null, glitchAnims = [];
  const ROOM_COL = ['#7fd17e', '#ff9a3c', '#5aa8f0'];
  const LIGHT_AT = [[553, 253], [969, 270], [1419, 188]];

  // ── bind: ссылки на элементы, пулы и настройки ─────────────────────────────
  function bind() {
    const q = id => svg.querySelector('#' + id);
    // В карточке заголовок площадки — HTML-оверлей поверх сцены, поэтому
    // вшитый в SVG логотип в левом верхнем углу скрываем, чтобы не двоился.
    const logo = q('gj-logo');
    if (logo) logo.style.display = 'none';
    const rooms = [
      { frame: q('gj-green-frame'), light: q('gj-coding-light'), baseW: 19, phase: 0 },
      { frame: q('gj-orange-frame'), light: q('gj-selected-light'), baseW: 20, phase: 1.4 },
      { frame: q('gj-blue-frame'), light: q('gj-infra-light'), baseW: 20, phase: 2.6 }
    ];
    E = {
      character: q('gj-character'),
      head: q('gj-character-head'),
      body: q('gj-character-body'),
      backpack: q('gj-character-backpack'),
      arm: q('gj-character-raised-arm'),
      hand: q('gj-character-hand'),
      card: q('gj-job-card'),
      cardGlow: q('gj-job-card-glow'),
      check: q('gj-card-check'),
      connections: q('gj-connections'),
      codeLines: q('gj-code-lines'),
      selectedMonitor: q('gj-selected-monitor'),
      selectedLaptop: q('gj-selected-laptop'),
      cloudMonitor: q('gj-cloud-monitor'),
      cubeMonitor: q('gj-cube-monitor'),
      codingPlant: q('gj-coding-plant'),
      infraPlant: q('gj-infra-plant'),
      leftPlant: q('gj-left-plant'),
      rightPlant: q('gj-right-plant'),
      rooms: rooms,
      fx: null
    };
    const connPaths = Array.from(svg.querySelectorAll('#gj-connections path'));
    E.connDashed = connPaths.length > 1 ? connPaths[1] : null;

    // Свой слой поверх сцены (внутри clip-path рамки), чтобы искры и пыль не
    // вылезали за скруглённые края карточки.
    const clip = svg.querySelector('g[clip-path="url(#gj-frame)"]') || svg;
    E.fx = mk('g', { id: 'gj-fx' }, null);
    clip.appendChild(E.fx);

    motes = [];
    for (let i = 0; i < 18; i++) {
      const c = mk('circle', { r: rand(1.1, 2.4).toFixed(1), fill: i % 3 === 0 ? '#bcd4ff' : '#ffd28a', opacity: '0' }, E.fx);
      motes.push({
        el: c,
        x: rand(280, 1560), y: rand(180, 760),
        ph: rand(0, 6.28), sp: rand(0.25, 0.7),
        dx: rand(6, 18), dy: rand(8, 22),
        base: rand(0.14, 0.38), tw: rand(0.7, 1.8)
      });
    }
    sparks = [];
    for (let i = 0; i < 20; i++) {
      const c = mk('circle', { r: rand(1.4, 3).toFixed(1), fill: i % 4 === 0 ? '#b9f7c9' : '#ffe0a0', opacity: 0 }, E.fx);
      c.style.display = 'none';
      sparks.push({ el: c, active: false });
    }
    rings = [];
    for (let i = 0; i < 4; i++) {
      const c = mk('circle', { r: 8, fill: 'none', stroke: '#ffe0a0', 'stroke-width': 1.8, opacity: 0 }, E.fx);
      c.style.display = 'none';
      rings.push({ el: c, active: false });
    }

    // затемнение и тёплый свет комнат — по форме рамки, под самой рамкой
    roomDim = []; tint = [];
    rooms.forEach((R, i) => {
      if (!R.frame) return;
      const d = R.frame.getAttribute('d');
      tint[i] = mk('path', { d, fill: '#ffb35c', opacity: 0 }, null);
      roomDim[i] = mk('path', { d, fill: '#04060c', opacity: 0 }, null);
      R.frame.parentNode.insertBefore(tint[i], R.frame);
      R.frame.parentNode.insertBefore(roomDim[i], R.frame);
    });
    // выключатель на стене и провод к комнатам: щёлк — по проводу бежит искра, комнаты загораются
    sw = mk('g', {}, E.fx);
    mk('path', { d: 'M300 446V398h52', fill: 'none', stroke: '#2b3046', 'stroke-width': 4, 'stroke-linecap': 'round' }, sw);
    swSpark = mk('path', { d: 'M300 446V398h52', fill: 'none', stroke: '#ffe2a0', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-dasharray': '18 200', 'stroke-dashoffset': 18, opacity: 0 }, sw);
    mk('rect', { x: 282, y: 446, width: 36, height: 54, rx: 6, fill: '#cfc8de', stroke: '#5d5874', 'stroke-width': 2.5 }, sw);
    mk('rect', { x: 291, y: 455, width: 18, height: 36, rx: 4, fill: '#a9a1bd' }, sw);
    swLever = mk('rect', { x: 294, y: 457, width: 12, height: 16, rx: 3, fill: '#3b3550' }, sw);
    // импульсы по связям
    dots = [[709, 756, 368], [1152, 1201, 364]].map(([a, b, y]) => ({ a, b, y, el: mk('circle', { r: 6, fill: '#fff4d6', opacity: 0 }, E.fx) }));
    // индикатор ноутбука
    if (E.selectedLaptop) led = mk('circle', { cx: 1050, cy: 433, r: 3.2, fill: '#7dff9c', opacity: 0 }, E.selectedLaptop);
    // помехи на мониторе оранжевой комнаты
    if (E.selectedMonitor) {
      glitch = mk('g', { opacity: 0 }, E.selectedMonitor);
      [['#ff851f', 0], ['#5ad1ff', 1], ['#ffe0a0', 2], ['#ff851f', 3]].forEach(([c, i]) => mk('rect', { x: 892, y: 334 + i * 18, width: 129, height: 5 + (i % 2) * 4, fill: c, opacity: 0.75 }, glitch));
    }
    // мини-карточка отклика
    mini = { el: mk('g', { style: 'display:none' }, E.fx), on: false };
    mk('rect', { x: -26, y: -17, width: 52, height: 34, rx: 5, fill: '#fff3e2', stroke: '#ff851f', 'stroke-width': 3 }, mini.el);
    mk('path', { d: 'M-9 0l6 6 12-12', fill: 'none', stroke: '#ff851f', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, mini.el);
    // пиксели отсева
    pix = [];
    for (let i = 0; i < 16; i++) {
      const r = mk('rect', { width: 9, height: 9, fill: i % 3 ? '#f4e6d2' : '#ff9a3c', opacity: 0 }, E.fx);
      r.style.display = 'none';
      pix.push({ el: r, on: false });
    }

    T = 0; last = 0; tick = 0;
    jobPulse = 0; checkPop = 0; cardDim = 0; cardLift = 0; cardShake = 0;
    roomPulse = [0, 0, 0]; activeRoom = -1;
    jobs = []; nextJobT = 0; seq = 0;
  }

  // ── Частицы и вспышки ──────────────────────────────────────────────────────
  function burstAt(x, y, n, col) {
    if (!E || REDUCE) return;
    for (let j = 0; j < n; j++) {
      let s = null;
      for (let k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
      if (!s) break;
      const a = rand(-Math.PI, Math.PI), sp = rand(28, 130);
      s.active = true;
      s.x = x + rand(-5, 5); s.y = y + rand(-5, 5);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 26;
      s.age = 0; s.life = rand(0.38, 0.85);
      s.el.setAttribute('fill', col || (j % 4 === 0 ? '#b9f7c9' : '#ffe0a0'));
      s.el.style.display = '';
    }
  }
  function ringAt(x, y, color, size) {
    if (!E || REDUCE) return;
    let r = null;
    for (let k = 0; k < rings.length; k++) if (!rings[k].active) { r = rings[k]; break; }
    if (!r) return;
    r.active = true; r.age = 0; r.life = 0.8; r.max = size || 52;
    r.el.setAttribute('cx', x); r.el.setAttribute('cy', y);
    r.el.setAttribute('stroke', color || '#ffe0a0');
    r.el.style.display = '';
  }

  function chip(text) {
    if (!fxHtml) return;
    const c = document.createElement('span');
    c.className = 'gj-why';
    c.textContent = '✕ ' + text;
    fxHtml.append(c);
    setTimeout(() => c.remove(), 1700);
  }

  // ── Вакансии: каждые intervalMs — одобрена (70%) или отсеяна (30%) ─────────
  function updateJobs() {
    if (queue.length && T >= nextJobT) {
      const room = seq % 3;
      seq++;
      activeRoom = room;
      roomPulse[room] = 1;
      jobPulse = 1;
      jobs.push({ t0: T, approved: queue.shift(), decided: false, done: false, dueAt: 0, room: room });
      nextJobT = T + 1.8;
    }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const age = T - job.t0;
      if (!job.decided && age >= 0.85) {
        job.decided = true;
        if (job.approved) {
          job.dueAt = T + 1.1;
          if (!REDUCE) {
            checkPop = 1; cardLift = 1;
            jobPulse = Math.max(jobPulse, 0.9);
            roomPulse[job.room] = 1;
            activeRoom = job.room;
            burstAt(CHECK.x, CHECK.y, 8);
            ringAt(CHECK.x, CHECK.y, '#a7f3c0', 48);
            mini.on = true; mini.t0 = clock; mini.el.style.display = '';
          }
        } else {
          job.dueAt = T + 0.85;
          if (!REDUCE) {
            cardDim = 1; cardShake = 1;
            pix.forEach(p => { // карточка рассыпается на пиксели — они падают на полку
              p.on = true; p.x = rand(840, 1040); p.y = rand(495, 600); p.vx = rand(-40, 40); p.vy = rand(-90, -10);
              p.rest = 0; p.el.style.display = ''; setO(p.el, 1);
            });
          }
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

  // ── Кадр сцены ─────────────────────────────────────────────────────────────
  function decayPulses(dt) {
    jobPulse *= Math.exp(-dt * 3.2);
    checkPop *= Math.exp(-dt * 4.0);
    cardDim *= Math.exp(-dt * 3.2);
    cardLift *= Math.exp(-dt * 4.2);
    cardShake *= Math.exp(-dt * 6.5);
    for (let i = 0; i < 3; i++) roomPulse[i] *= Math.exp(-dt * 2.2);
  }

  function updateScene() {
    if (!E) return;
    const t = T, act = activeLevel;

    // Персонаж: дыхание, наклон головы, рука тянется к карточке вакансии.
    const breath = Math.sin(t * 1.55) * 1.35 + Math.sin(t * 0.75) * 0.5;
    const sw = Math.sin(Math.PI * clamp(stretch, 0, 1)); // потягивание
    setT(E.character, `translate(${(Math.sin(t * 0.6) * 0.8).toFixed(2)} ${(breath - 7 * sw).toFixed(2)})`);
    setT(E.head, `rotate(${(Math.sin(t * 1.15) * 1.15 + act * Math.sin(t * 2.3) * 0.8).toFixed(2)} 545 700)`);
    const reach = act * (4.2 + Math.sin(t * 2.5) * 2.4) + Math.sin(t * 1.05) * 1.5 + jobPulse * 0.8;
    setT(E.arm, `rotate(${(-reach + 22 * lower - 26 * sw).toFixed(2)} 606 752)`);
    setT(E.hand, `rotate(${(Math.sin(t * 1.8 + 0.7) * 2.4 - act * 2.6).toFixed(2)} 742 706)`);

    // Карточка вакансии: парит, при одобрении приподнимается, при отказе тускнеет.
    const dim = clamp(cardDim, 0, 1);
    const cardX = CARD_BASE.x + Math.sin(t * 0.85) * 3.0 + Math.sin(t * 46) * cardShake * 4;
    const cardY = CARD_BASE.y + Math.sin(t * 1.25 + 0.8) * 4.4 - cardLift * 9 + dim * 8 + Math.abs(Math.sin(t * 44)) * cardShake * 1.5;
    const cardRot = CARD_BASE.rot + Math.sin(t * 0.9 + 0.4) * 1.1 - dim * 3.4;
    const cardScale = 1 + jobPulse * 0.018 - dim * 0.045;
    setT(E.card, `translate(${cardX.toFixed(2)} ${cardY.toFixed(2)}) rotate(${cardRot.toFixed(2)}) skewX(-17) scale(${cardScale.toFixed(3)})`);
    setO(E.card, clamp(1 - 0.42 * dim, 0, 1).toFixed(3));
    const checkS = 1 + 0.035 * Math.sin(t * 2.1) + 0.36 * checkPop + 0.06 * jobPulse;
    setT(E.check, `translate(228 107.5) scale(${checkS.toFixed(3)}) translate(-228 -107.5)`);
    const glowOp = clamp(0.68 + 0.16 * Math.sin(t * 1.7) + 0.22 * jobPulse + 0.28 * cardLift - 0.28 * dim, 0, 1);
    setO(E.cardGlow, glowOp.toFixed(3));
    const glowS = 1 + 0.045 * Math.sin(t * 1.3) + 0.08 * jobPulse + 0.08 * cardLift;
    setT(E.cardGlow, `translate(938 552) scale(${glowS.toFixed(3)}) translate(-938 -552)`);

    // Связи между комнатами: бегущий пунктир и мягкое дыхание.
    if (E.connDashed) E.connDashed.setAttribute('stroke-dashoffset', (-(t * 30) % 18).toFixed(2));
    setO(E.connections, clamp(0.62 + 0.2 * Math.sin(t * 2.2) + 0.2 * act + 0.16 * checkPop, 0, 1).toFixed(3));

    // Комнаты: рамки пульсируют, светильники дышат, активная комната ярче.
    for (let i = 0; i < 3; i++) {
      const R = E.rooms[i];
      const p = clamp(roomPulse[i] + (activeRoom === i && mode === 'sending' ? 0.28 : 0), 0, 1.4);
      R.frame.setAttribute('stroke-width', (R.baseW + 3.6 * p + act * 0.45 + 0.35 * Math.sin(t * 2.0 + R.phase)).toFixed(2));
      setO(R.light, (clamp(0.82 + 0.16 * Math.sin(t * 1.35 + R.phase) + 0.18 * p, 0, 1) * roomK[i]).toFixed(3));
      if (roomDim[i]) setO(roomDim[i], (0.62 * (1 - roomK[i])).toFixed(3));
      if (tint[i]) setO(tint[i], (0.16 * warm).toFixed(3));
      const ls = 1 + 0.035 * Math.sin(t * 1.5 + R.phase) + 0.07 * p;
      if (i === 0) setT(R.light, `translate(553 253) scale(${(0.93 * ls).toFixed(3)})`);
      else if (i === 1) setT(R.light, `translate(969 270) scale(${ls.toFixed(3)}) translate(-969 -270)`);
      else setT(R.light, `translate(1419 188) scale(${(1.03 * ls).toFixed(3)})`);
    }

    // Экран с кодом, техника и растения.
    if (E.codeLines) setO(E.codeLines, (0.68 + 0.22 * (0.5 + 0.5 * Math.sin(t * 3.0)) + 0.14 * act).toFixed(3));
    setT(E.selectedMonitor, `translate(${(Math.sin(t * 0.8) * 1.1).toFixed(2)} ${(Math.sin(t * 1.08) * 1.4).toFixed(2)})`);
    setT(E.selectedLaptop, `translate(${(Math.sin(t * 0.95 + 0.7) * 0.9).toFixed(2)} ${(Math.sin(t * 1.2 + 0.3) * 1.1).toFixed(2)})`);
    setT(E.cloudMonitor, `translate(1291 ${(365 + Math.sin(t * 0.9) * 1.5).toFixed(2)}) rotate(${(-2 + Math.sin(t * 0.65) * 0.9).toFixed(2)})`);
    setT(E.cubeMonitor, `translate(1420 ${(361 + Math.sin(t * 1.05 + 1.2) * 1.7).toFixed(2)}) rotate(${(-4 + Math.sin(t * 0.7 + 0.8) * 0.9).toFixed(2)})`);
    setT(E.codingPlant, `translate(443 315) rotate(${(4 + Math.sin(t * 1.35) * 2.0).toFixed(2)})`);
    setT(E.infraPlant, `translate(1304 270) scale(.91) rotate(${(Math.sin(t * 1.25 + 1.1) * 2.1).toFixed(2)})`);
    setT(E.leftPlant, `translate(55 797) rotate(${(-20 + Math.sin(t * 0.95) * 1.6).toFixed(2)})`);
    setT(E.rightPlant, `translate(1588 939) rotate(${(Math.sin(t * 1.05 + 1.4) * 1.5).toFixed(2)})`);

    // Пылинки в комнатах.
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

  const onState = () => st === 'run' || st === 'limit' || st === 'error' || st === 'blocked' || queue.length > 0 || jobs.length > 0;
  const roomTarget = () => onState() ? 1 : st === 'sleep' ? 0 : 0.45;
  const lowerTarget = () => (st === 'run' || st === 'error' || st === 'blocked' || jobs.length) ? 0 : 1;
  function ease(v, t, k, dt) { return Math.abs(t - v) > 0.003 ? v + (t - v) * Math.min(1, dt * k) : t; }
  function updateScenes(dt) {
    if (!E) return;
    const rT = roomTarget();
    for (let i = 0; i < 3; i++) {
      if (clock < roomAt[i]) continue;
      const was = roomK[i];
      roomK[i] = ease(roomK[i], rT, rT > roomK[i] ? 4 : 2.2, dt);
      if (was < 0.2 && roomK[i] >= 0.2 && rT === 1) ringAt(LIGHT_AT[i][0], LIGHT_AT[i][1] + 30, ROOM_COL[i], 70); // свет вспыхнул
    }
    lower = ease(lower, lowerTarget(), 2.6, dt);
    warm = ease(warm, st === 'limit' ? 1 : 0, 1.6, dt);
    if (stretch > 0) stretch = Math.max(0, stretch - dt * 0.6);
    // поиск: импульсы по связям
    const running = st === 'run' && mode === 'sending';
    dots.forEach((d, i) => {
      const k = ((clock * 0.9 + i * 0.5) % 1);
      d.el.setAttribute('cx', (d.a + (d.b - d.a) * k).toFixed(1)); d.el.setAttribute('cy', d.y);
      setO(d.el, running ? (Math.sin(Math.PI * k) * 0.95).toFixed(3) : 0);
    });
    if (led) setO(led, st === 'sleep' ? (0.75 + 0.25 * Math.sin(clock * 2)).toFixed(3) : 0);
    // отклик: мини-карточка летит в монитор и рассыпается конфетти
    if (mini && mini.on) {
      const p = clamp((clock - mini.t0) / 0.75, 0, 1), e = p * p * (3 - 2 * p);
      const x = 930 + (956 - 930) * e, y = 525 + (366 - 525) * e - 70 * Math.sin(Math.PI * e);
      setT(mini.el, `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(-8 + 8 * e).toFixed(1)}) scale(${(1 - 0.55 * e).toFixed(3)})`);
      if (p >= 1) { mini.on = false; mini.el.style.display = 'none'; burstAt(956, 366, 14, '#ff9a3c'); ringAt(956, 366, '#ff9a3c', 64); roomPulse[1] = 1; }
    }
    // отсев: пиксели падают на полку и гаснут
    pix.forEach(q => {
      if (!q.on) return;
      if (q.y < 700) { q.vy += 620 * dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.y >= 700) { q.y = 700; q.rest = clock; } }
      setT(q.el, `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})`);
      if (q.rest) { const f = 1 - (clock - q.rest) / 0.7; setO(q.el, Math.max(0, f).toFixed(3)); if (f <= 0) { q.on = false; q.el.style.display = 'none'; } }
    });
  }
  function scenesBusy() {
    return roomK.some((k, i) => clock < roomAt[i] || Math.abs(k - roomTarget()) > 0.003) ||
      Math.abs(lower - lowerTarget()) > 0.003 || Math.abs(warm - (st === 'limit' ? 1 : 0)) > 0.003 ||
      stretch > 0 || (mini && mini.on) || pix.some(q => q.on) ||
      sparks.some(q => q.active) || rings.some(q => q.active);
  }

  function update(dt) {
    if (!E) return;
    tick++;
    decayPulses(dt);
    updateJobs();
    updateScene();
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
    const busy = queue.length > 0 || jobs.length > 0;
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
    if (animate && s === 'run') { for (let i = 0; i < 3; i++) { roomAt[i] = clock + 0.15 + i * 0.38; roomK[i] = Math.min(roomK[i], 0.05); } }
    if (animate && s === 'limit') stretch = 1;
    if (swLever) { // рычажок: вверх — свет есть, вниз — выключен
      const up = roomTarget() === 1, y = up ? 457 : 473;
      if (swLever.getAttribute('y') !== String(y)) {
        swLever.setAttribute('y', y);
        if (animate) {
          swLever.animate([{ transform: `translateY(${up ? 16 : -16}px)` }, { transform: `translateY(${up ? -3 : 3}px)` }, { transform: 'translateY(0)' }], { duration: 220, easing: 'ease-out' });
          if (up) swSpark.animate([{ strokeDashoffset: 18, opacity: 1 }, { strokeDashoffset: -88, opacity: 1 }, { strokeDashoffset: -100, opacity: 0 }], { duration: 420, easing: 'ease-in' });
        }
      }
    }
    if (!animate) { roomK = [0, 1, 2].map(() => roomTarget()); lower = lowerTarget(); warm = s === 'limit' ? 1 : 0; }
    const warn = s === 'error' || s === 'blocked';
    if (warn && glitch && !glitchAnims.length) {
      glitch.setAttribute('opacity', 1);
      glitchAnims = [...glitch.children].map((r, i) => r.animate(
        [0, 1, 2, 3, 4].map(() => ({ transform: `translate(${rand(-10, 10).toFixed(0)}px, ${rand(-4, 14).toFixed(0)}px)`, opacity: Math.random() < 0.25 ? 0 : 0.9 })),
        { duration: 520 + i * 170, iterations: Infinity, easing: 'steps(1)' }));
    }
    if (!warn && glitchAnims.length) { glitchAnims.forEach(a => a.cancel()); glitchAnims = []; glitch.setAttribute('opacity', 0); }
    wake();
  }

  function info(d) {
    if (!E || !d) return;
    const q = id => svg.querySelector('#' + id);
    // пиксельная полоса опыта: квадратик за долю дневного лимита, полная — уровень пройден
    const X = q('gj-xp'), n = Math.max(1, Math.min(12, d.limit || 12));
    const lit = d.limit ? Math.min(n, Math.round(d.sent / d.limit * n)) : Math.min(n, d.sent || 0);
    if (X.dataset.n !== String(n)) {
      X.textContent = ''; X.dataset.n = n; delete X.dataset.lit;
      const per = Math.ceil(n / 2);
      for (let i = 0; i < n; i++) {
        const r = mk('rect', { x: 106 + (i % per) * 26, y: 22 + Math.floor(i / per) * 30, width: 22, height: 24, rx: 2, 'stroke-width': 2 }, X);
        r.style.transformBox = 'fill-box'; r.style.transformOrigin = 'center';
      }
    }
    const prevLit = X.dataset.lit === undefined ? -1 : +X.dataset.lit;
    Array.from(X.childNodes).forEach((r, i) => {
      const on = i < lit;
      r.setAttribute('fill', on ? '#fb801c' : '#e4dfee');
      r.setAttribute('stroke', on ? '#c85a07' : '#cfc7df');
      if (on && prevLit >= 0 && i >= prevLit && !REDUCE)
        r.animate([{ transform: 'scale(0.2)', fill: '#fff1d8' }, { transform: 'scale(1.35)', fill: '#ffd27a' }, { transform: 'scale(1)' }], { duration: 520, delay: (i - prevLit) * 90, easing: 'ease-out', fill: 'backwards' });
    });
    if (prevLit >= 0 && lit > prevLit && !REDUCE) {
      burstAt(938, 520, 10, '#fb801c');
      if (lit === n) { // уровень пройден: полоса мигает, значок-галочка подпрыгивает
        X.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 900, delay: 400 });
        q('gj-card-check').animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-14px)' }, { transform: 'translateY(0)' }, { transform: 'translateY(-6px)' }, { transform: 'translateY(0)' }], { duration: 800, delay: 400 });
        burstAt(1040, 560, 22, '#ffd27a');
      }
    }
    X.dataset.lit = lit;
    svgWrap(q('gj-say'), d.say, 9, 17);
    svgWrap(q('gj-hint'), d.hint, 18, 11);
    q('gj-say').setAttribute('fill', d.warn ? '#ffb25a' : '#ffd27a');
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
    if (io) { io.disconnect(); io = null; }
    cleanup.forEach(fn => { try { fn(); } catch (e) {} });
    cleanup = [];
    if (reducedTimer) { clearInterval(reducedTimer); reducedTimer = 0; }
    glitchAnims.forEach(a => a.cancel()); glitchAnims = [];
    st = ''; clock = 0; roomK = [1, 1, 1]; roomAt = [0, 0, 0]; lower = 0; stretch = 0; warm = 0; pix = []; sw = swSpark = swLever = null; roomDim = []; tint = []; dots = [];
    E = null; svg = null; fxHtml = null; host = null; root = null;
    motes = []; sparks = []; rings = []; jobs = [];
  }

  function mount(el, p) {
    if (!el) return;
    unmount();
    props = Object.assign({ mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null }, p || {});
    mode = props.mode === 'sending' || props.mode === 'paused' ? props.mode : 'idle';
    approvedCount = 0; rejectedCount = 0;

    el.innerHTML = SVG + '<div class="gj-fx" aria-hidden="true"></div>';
    root = el;
    svg = el.querySelector('svg.gj-svg');
    fxHtml = el.querySelector('.gj-fx');
    host = el.closest('.gj-card') || el;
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
    const fit = () => svg && svg.setAttribute('viewBox', host.clientWidth / Math.max(1, host.clientHeight) < 1.3 ? '560 120 640 821' : '0 0 1672 941');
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

  window.GeekJobStage = { mount, update: updateProps, info, verdicts, state, unmount };
})();
