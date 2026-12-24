// Сцена «Avito Работа» — «Проверка резюме» (векторная ночная редакция).
// Графика — готовый SVG (ночной кабинет: оператор за столом со штампом, монитор,
// стопка резюме, зелёный лоток одобренных и корзина отказов). Скрипт оживляет слои
// без библиотек и без тяжёлых фильтров на движущихся объектах:
//   — окно мерцает огоньками, жалюзи и листья растения колышутся, над кружкой идёт пар;
//   — лампа и монитор дышат, по экрану бежит скан-полоса, кнопка пульсирует;
//   — оператор дышит и наклоняет голову, рука со штампом опускается на лист;
//   — лист проигрывается только по настоящему событию — verdicts(ok, cut):
//     отклик — зелёный штамп и лист в лоток, отсев — красный штамп, лист
//     сминается в комок, бьётся о край корзины и падает внутрь;
//   — состояние площадки — state(s): старт — лампа включается с морганием,
//     монитор загорается, оператор поднимает голову; поиск — стопка резюме
//     подрагивает; пауза и ожидание — лампа гаснет, оператор откидывается,
//     монитор темнеет; лимит — оператор откидывается при горящей лампе;
//     сбой — монитор мигает красным;
//   — цифры в сцене — info(): статус на мониторе, счёт на зелёном лотке,
//     «отсев» на корзине. Неактивная площадка — сцена стоит.
//
// Наружу: window.AvitoCheckStage = { mount, update, info, verdicts, unmount }.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="av-svg" viewBox="49 46 1574 841" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Проверка резюме</title>
  <desc>Ночной кабинет: человек за столом со штампом, монитором, карточками резюме, зелёным лотком и корзиной.</desc>
  <defs>
    <clipPath id="rv-frame"><rect x="49" y="46" width="1574" height="841"/></clipPath>
    <clipPath id="rv-window"><path d="M49 46h356v282L49 435Z"/></clipPath>
    <clipPath id="rv-bin-interior"><path d="M1079 603h289v165q0 60-144 60-126 0-145-50Z"/></clipPath>
    <radialGradient id="rv-margin"><stop stop-color="#23394b"/><stop offset="1" stop-color="#101a24"/></radialGradient>
    <linearGradient id="rv-wall" x2=".85" y2=".75"><stop stop-color="#27475a"/><stop offset=".54" stop-color="#162f41"/><stop offset="1" stop-color="#0c202f"/></linearGradient>
    <linearGradient id="rv-floor" x2=".9" y2=".5"><stop stop-color="#173244"/><stop offset=".65" stop-color="#182f41"/><stop offset="1" stop-color="#24465b"/></linearGradient>
    <radialGradient id="rv-desk" cx=".44" cy=".22" r=".72"><stop stop-color="#de904f"/><stop offset=".40" stop-color="#af6d44"/><stop offset=".78" stop-color="#80503b"/><stop offset="1" stop-color="#604337"/></radialGradient>
    <linearGradient id="rv-edge" x2=".3" y2="1"><stop stop-color="#835741"/><stop offset="1" stop-color="#362724"/></linearGradient>
    <linearGradient id="rv-coat" x1=".14" y1=".87" x2=".84" y2=".14"><stop stop-color="#091623"/><stop offset=".49" stop-color="#142839"/><stop offset=".81" stop-color="#213a4c"/><stop offset="1" stop-color="#42505a"/></linearGradient>
    <linearGradient id="rv-chair" x2=".89" y2=".59"><stop stop-color="#293e4e"/><stop offset=".58" stop-color="#152532"/><stop offset="1" stop-color="#0c1a26"/></linearGradient>
    <linearGradient id="rv-skin" x1=".18" y1=".91" x2=".75" y2="0"><stop stop-color="#764b38"/><stop offset=".39" stop-color="#a9704f"/><stop offset=".75" stop-color="#dc9d70"/><stop offset="1" stop-color="#f5be8a"/></linearGradient>
    <linearGradient id="rv-hair" x2=".55" y2=".7"><stop stop-color="#2d3b46"/><stop offset=".36" stop-color="#111e2b"/><stop offset="1" stop-color="#081420"/></linearGradient>
    <linearGradient id="rv-metal" x2=".86" y2=".55"><stop stop-color="#d2b38f"/><stop offset=".33" stop-color="#9f9d96"/><stop offset=".78" stop-color="#596c78"/><stop offset="1" stop-color="#466172"/></linearGradient>
    <linearGradient id="rv-screen" x2=".37" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#dfe4ea"/></linearGradient>
    <linearGradient id="rv-paper" x2=".34" y2="1"><stop stop-color="#fff8eb"/><stop offset=".52" stop-color="#f3f4f5"/><stop offset="1" stop-color="#c9d2dc"/></linearGradient>
    <linearGradient id="rv-mint-paper" x2=".36" y2="1"><stop stop-color="#e9fff5"/><stop offset=".65" stop-color="#c3f6da"/><stop offset="1" stop-color="#8bdbad"/></linearGradient>
    <linearGradient id="rv-tray" x2=".85" y2=".95"><stop stop-color="#24ae70"/><stop offset=".54" stop-color="#08744e"/><stop offset="1" stop-color="#074c39"/></linearGradient>
    <linearGradient id="rv-lamp-beam" x2="0" y2="1"><stop stop-color="#ffbe60" stop-opacity=".53"/><stop offset="1" stop-color="#ffb554" stop-opacity="0"/></linearGradient>
    <radialGradient id="rv-warm"><stop stop-color="#ffb75b" stop-opacity=".46"/><stop offset="1" stop-color="#ff9c47" stop-opacity="0"/></radialGradient>
    <radialGradient id="rv-green"><stop stop-color="#25ff8d" stop-opacity=".55"/><stop offset=".56" stop-color="#22ed80" stop-opacity=".23"/><stop offset="1" stop-color="#16f980" stop-opacity="0"/></radialGradient>
    <radialGradient id="rv-vignette"><stop offset=".57" stop-color="#060e17" stop-opacity="0"/><stop offset="1" stop-color="#050d17" stop-opacity=".37"/></radialGradient>
    <filter id="rv-soft" x="-.2" y="-.3" width="1.4" height="1.6"><feGaussianBlur stdDeviation="13"/></filter>
    <filter id="rv-neon" x="-.3" y="-.3" width="1.6" height="1.6"><feGaussianBlur stdDeviation="6"/></filter>
    <g id="rv-avatar">
      <circle r="25" fill="currentColor" opacity=".57"/>
      <path d="M-20 16q4-12 16-13h9q12 0 17 13-8 9-22 9-13 0-20-9Z" fill="#294556"/>
      <path d="M-5 3h10v8q-5 7-10 0Z" fill="#d78960"/>
      <path d="M-11-8q0-13 11-13 10 0 11 10L8 1Q4 10-1 9q-5-1-8-10Z" fill="#e39b6d"/>
      <path d="M-11-5q-6-17 7-18 9-3 15 5 4 5 0 13l-3-6q-6 2-13-5l-4 7Z" fill="#47352c"/>
    </g>
    <path id="rv-star" d="M0-5 1.6-1.6 5-1.4 2.5 1 3 4.5 0 2.7-3 4.5-2.5 1-5-1.4-1.6-1.6Z"/>
    <g id="rv-rated">
      <use href="#rv-avatar" x="34" y="35" color="#ced5d9"/>
      <path d="M67 26h66" stroke="#9aa5b2" stroke-width="8" stroke-linecap="round"/>
      <g fill="#efa721"><use href="#rv-star" x="69" y="40"/><use href="#rv-star" x="80" y="40"/><use href="#rv-star" x="91" y="40"/><use href="#rv-star" x="102" y="40"/><use href="#rv-star" x="113" y="40"/></g>
    </g>
    <g id="rv-green-stamp" font-family="Arial,sans-serif" font-size="19" font-style="italic" font-weight="800" fill="#008b27">
      <rect width="136" height="34" rx="8" fill="#e3fff2" fill-opacity=".9" stroke="#079b31" stroke-width="2.8"/>
      <path d="m10 17 6 7 13-15" fill="none" stroke="#07952c" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="34" y="23.5" textLength="92" lengthAdjust="spacingAndGlyphs">ОДОБРЕНО</text>
    </g>
    <g id="rv-red-stamp" font-family="Arial,sans-serif" font-size="19" font-style="italic" font-weight="800" fill="#bf3026">
      <rect width="114" height="32" rx="7" fill="#fff0eb" fill-opacity=".8" stroke="#ce4839" stroke-width="2.6"/>
      <path d="m11 10 12 12m0-12L11 22" fill="none" stroke="#cb3d31" stroke-width="3.4" stroke-linecap="round"/>
      <text x="35" y="22.6" textLength="67" lengthAdjust="spacingAndGlyphs">ОТКАЗ</text>
    </g>
    <g id="rv-approved-sheet">
      <rect width="164" height="221" rx="13" fill="url(#rv-mint-paper)" stroke="#54e397" stroke-width="2"/>
      <rect x="3.5" y="3.5" width="157" height="213" rx="11" fill="none" stroke="#e3fff3" stroke-opacity=".56"/>
      <use href="#rv-avatar" transform="translate(35 45) scale(.91)" color="#83c9ab"/>
      <path d="M72 34h49m-49 18h36M20 82h46m-46 17h32m-6 69h82m-82 25h72" fill="none" stroke="#6eaf94" stroke-opacity=".52" stroke-width="9" stroke-linecap="round"/>
      <circle cx="23" cy="167" r="8" fill="#81bca5" opacity=".6"/><circle cx="23" cy="192" r="8" fill="#81bca5" opacity=".6"/>
      <path d="m128 30 7 7 12-13" fill="none" stroke="#088644" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <use href="#rv-green-stamp" transform="translate(12 106) scale(1.02 1.24)"/>
    </g>
    <g id="rv-rejected-sheet">
      <rect width="147" height="172" rx="12" fill="url(#rv-paper)" stroke="#a4adb8" stroke-width="2"/>
      <use href="#rv-avatar" transform="translate(37 44) scale(.92)" color="#aebac6"/>
      <path d="M71 32h52m-52 17h31M22 80h95m-95 72h84m-84-12h66" fill="none" stroke="#9ca8b5" stroke-width="7" stroke-linecap="round"/>
      <use href="#rv-red-stamp" transform="translate(17 100) rotate(-7 57 16)"/>
    </g>
    <g id="rv-stack-page">
      <path d="m424 401 169-113q16-12 30-6l112 43q11 4 6 15l-171 97q-14 9-29 4l-115-30q-10-3-2-10Z" fill="url(#rv-paper)" stroke="#8f9ba8" stroke-width="2.5"/>
      <path d="M430 409l112 32q15 4 29-4l163-93" fill="none" stroke="#f7f3ec" stroke-opacity=".74" stroke-width="1.5"/>
    </g>
    <g id="rv-leaf">
      <path d="M0 0C-23-14-37-40-29-56c3-6 7-3 9 7 4 12 11 15 9 7-4-16-6-27 7-34 0 19 6 29 11 27 4-2-1-19 7-28 9-7 23-9 33-5-6 8-1 22-7 30-5 8-24 6-24 11 1 4 14 4 24-2-2 12-8 20-18 22-10 1-18-4-19 0-1 5 10 11 18 10C14 0 8 3 0 0Z" fill="#426a3b" stroke="#122b2b" stroke-width="2"/>
      <path d="M0 0q6-40 36-70" fill="none" stroke="#6d9250" stroke-width="1.8"/>
    </g>
    <linearGradient id="av-scan" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#39a8d0" stop-opacity="0"/><stop offset=".5" stop-color="#39a8d0" stop-opacity=".26"/><stop offset="1" stop-color="#39a8d0" stop-opacity="0"/></linearGradient>
  </defs>
  <g clip-path="url(#rv-frame)">
    <rect x="49" y="46" width="1574" height="840" fill="url(#rv-wall)"/>
    <path d="M49 548 696 253l927 277v357H49Z" fill="url(#rv-floor)"/>
    <path d="M406 46h221v261l-221 87Z" fill="#132a3b" opacity=".76"/>
    <path d="M626 46v258M406 47v320" stroke="#0a1b29" stroke-width="3" opacity=".62"/>
    <path d="m560 830 781-344 225 127-387 274H507Z" fill="#0c1d2b" opacity=".31"/>

    <g id="rv-window-scene">
      <path d="M49 46h358v350L49 531Z" fill="#3d5b6e" stroke="#102333" stroke-width="3"/>
      <g clip-path="url(#rv-window)">
        <rect x="49" y="47" width="357" height="375" fill="#204c78"/>
        <path d="M48 254 374 67l48 62L51 357Z" fill="#458cbc" opacity=".25"/>
        <path d="m49 236 29-12v128H48Zm39-32 45-18v150l-45 17Zm75 43 16 7 32-16v72l-48 19Zm59-78 50-19v139l-50 19Zm52 20 41-33v119l-41 16Z" fill="#173653"/>
        <path d="M60 247l9-2v21l-9 3Zm39-35 8-2v4l-8 2Zm20-5 6-1v4l-6 1Zm-19 18 8-2v5l-8 2Zm20-6 5-1v4l-5 1Zm-21 25 9-2v4l-9 2Zm83 21 30-9v5l-30 9Zm0 13 27-8v4l-27 8Zm49-93 5-1v9l-5 1Zm13 3 4-1v10l-4 2Zm-14 18 6-2v9l-6 1Zm14 3 4-1v9l-4 2Zm31-21 6-2v8l-6 3Zm14-4 6-2v9l-6 2Zm15-5 6-2v9l-6 2Zm-29 33 6-2v9l-6 2Zm14-4 6-2v9l-6 2Zm15-5 6-2v9l-6 2Zm-30 53 8-3v9l-8 2Z" fill="#d6b466" opacity=".79"/>
        <path d="M153 46h19v330h-19zM326 46h15v292h-15z" fill="#233f54" stroke="#101f2d" stroke-width="2"/>
        <path d="M50 371l355-114v19L49 399Z" fill="#405c71" stroke="#101f2b" stroke-width="3"/>
      </g>
      <path d="M50 393 405 282v26L49 427Z" fill="#648092" stroke="#1c3647" stroke-width="3"/>
      <g id="av-window-twinkle" clip-path="url(#rv-window)" fill="#ffd88a"></g>
      <g id="rv-blinds" fill="#182f43" stroke="#0b1b29" stroke-width="2" stroke-linejoin="round">
        <path d="M50 57 91 46h43L50 69ZM50 76 162 46h41L50 89ZM50 95 240 46h45L50 108ZM50 116l270-70h40L50 129Z"/>
        <path d="M50 135 373 47l6 9L50 149ZM50 154 373 64l6 8L50 169ZM50 173 373 82l6 8L50 189ZM50 193 374 100l3 13L50 208Z"/>
        <path d="M364 117v31" stroke="#102334"/><rect x="360" y="147" width="7" height="18" rx="3" fill="#5e7a8d"/>
      </g>
    </g>
    <g id="rv-certificates" stroke-linejoin="round">
      <path d="m442 77 67-15v96l-67 18Zm93 11 65-16v91l-65 18Z" fill="#463c36" stroke="#15202a" stroke-width="3"/>
      <path d="m452 84 49-13v82l-49 14Zm92 10 49-14v77l-49 15Z" fill="#82929a" stroke="#1d2a34" stroke-width="2"/>
      <ellipse cx="477" cy="96" rx="8" ry="10" fill="#aa945d"/>
      <path d="m461 117 30-8m-30 15 30-8m-30 15 25-7m66-25 31-8m-30 20 30-8m-30 15 30-8m-30 14 24-6" stroke="#657981" stroke-width="1.8"/>
      <path d="M486 141q-6-8 1-9 6-2 8 3 3 6-2 8l2 6-5-2-4 5Zm90 7q-4-8 2-11 5-2 8 3 2 5-2 8l2 5-5-1-4 5Z" fill="#9c7450"/>
    </g>
    <g id="rv-cabinet" stroke="#122330" stroke-width="2.5" stroke-linejoin="round">
      <path d="m1474 99 62-23 91 15v500l-153-42Z" fill="#4b413e"/>
      <path d="m1474 99 153 22V92l-91-16Z" fill="#61534e"/>
      <path d="m1485 112 142 26v245l-142-38Z" fill="#302e30"/>
      <path d="m1476 218 151 34v12l-151-33Zm0 120 151 36v10l-151-35Z" fill="#6e5548"/>
      <path d="m1484 357 143 38v183l-143-39Zm96 25v184" fill="#554945"/>
      <path d="M1565 437v37m26-32v40" stroke="#111e28" stroke-width="8" stroke-linecap="round"/>
      <path d="M1565 437v37m26-32v40" stroke="#77848b" stroke-width="3" stroke-linecap="round"/>
      <g id="rv-binders">
        <path d="m1496 133 32-7 39 8 21 5-1 83-30 9-61-14Z" fill="#244154"/>
        <path d="m1497 133 64 9v89l-64-14Zm22 3v86m21-82v87" fill="#354e60"/>
        <path d="m1501 145 12 2v39l-12-2Zm22 3 12 2v39l-12-2Zm21 4 12 2v40l-12-2Z" fill="#7c91a0" stroke="none"/>
        <circle cx="1506" cy="202" r="4" fill="#101d28"/><circle cx="1528" cy="205" r="4" fill="#101d28"/><circle cx="1549" cy="209" r="4" fill="#101d28"/>
        <path d="m1497 254 24-5 46 9 14 87-21 6-63-15Z" fill="#674c49"/>
        <path d="m1497 254 60 12 15 84-75-14Zm20 4v82m20-78 8 84" fill="#785953"/>
        <path d="m1502 266 10 2v36l-10-2Zm20 4 10 2v37l-10-2Zm21 4 10 2 7 37-11-2Z" fill="#b19b8b" stroke="none"/>
        <circle cx="1507" cy="319" r="4" fill="#17202a"/><circle cx="1527" cy="325" r="4" fill="#17202a"/><circle cx="1559" cy="332" r="4" fill="#17202a"/>
      </g>
      <path d="m1582 316 44 8v38l-44-10Zm0 18 44 9" fill="#776e66"/>
      <path d="M1608 222q-17-30-15-43 12 6 18 23-6-27 4-52 11 26 5 54l6-24v54Z" fill="#3b6447"/>
      <path d="m1594 201 32 5v31l-21-1q-8-4-11-35Z" fill="#406072"/>
    </g>

    <g id="rv-desk-furniture" stroke-linejoin="round">
      <path d="M206 431l34 15v205l-19 17-15-6Zm718 345 49-21v134h-49Zm507-257 41-26v311l-17 10-24-11Z" fill="#1a3547" stroke="#0d2030" stroke-width="3"/>
      <path d="M950 795v94m502-352v276M222 473v167" stroke="#638094" opacity=".42" stroke-width="3"/>
      <path d="m185 428 513-206 806 229v29L952 820 185 455Z" fill="url(#rv-edge)" stroke="#222026" stroke-width="3"/>
      <path d="m185 428 513-206 806 229-553 341Z" fill="url(#rv-desk)" stroke="#422e2b" stroke-width="3"/>
      <path d="m186 429 765 363 551-341M952 792v28" fill="none" stroke="#c48354" stroke-opacity=".56" stroke-width="2"/>
      <path d="m231 534 696 317 521-313" fill="none" stroke="#0a1a29" stroke-width="8" opacity=".39"/>
    </g>

    <g id="rv-lamp-light">
      <path d="m674 145 76 2 134 215-360 9Z" fill="url(#rv-lamp-beam)"/>
      <ellipse cx="720" cy="434" rx="251" ry="171" fill="url(#rv-warm)"/>
    </g>
    <g id="rv-lamp" stroke-linejoin="round">
      <ellipse cx="756" cy="299" rx="47" ry="13" fill="#392721" opacity=".41"/>
      <ellipse cx="750" cy="290" rx="38" ry="18" fill="#716042" stroke="#3d3429" stroke-width="3"/>
      <ellipse cx="750" cy="285" rx="38" ry="16" fill="#9b8055" stroke="#594b34" stroke-width="2"/>
      <path d="m748 281 37-123-67-75" fill="none" stroke="#132431" stroke-width="12" stroke-linecap="round"/>
      <path d="m748 281 37-123-67-75" fill="none" stroke="#776a52" stroke-width="6" stroke-linecap="round"/>
      <circle cx="785" cy="158" r="8" fill="#273b48" stroke="#132633" stroke-width="2"/>
      <path d="M700 107l2-18q0-8 16-8 12 1 13 10v24Z" fill="#203747" stroke="#0d202e" stroke-width="2"/>
      <path d="M669 146q5-25 21-36 22-14 44 6 15 14 19 32-40 19-84-2Z" fill="url(#rv-coat)" stroke="#101e27" stroke-width="2"/>
      <ellipse cx="711" cy="148" rx="42" ry="11" fill="#ffc667" stroke="#a56e39" stroke-width="2"/>
      <path id="av-lamp-bulb" d="M698 138q-1 12 13 12t14-12Z" fill="#fff3b2"/>
      <g id="av-chain">
        <path d="M738 154v46" stroke="#b39463" stroke-width="2" stroke-dasharray="2.5 2" stroke-linecap="round"/>
        <circle cx="738" cy="204" r="4.5" fill="#d7b378" stroke="#6b5434" stroke-width="1.5"/>
      </g>
    </g>

    <g id="rv-monitor">
      <ellipse cx="940" cy="362" rx="89" ry="26" fill="#3e2a24" opacity=".46"/>
      <path d="m932 305 61 16 2 42-28 23q-8 5-17 3l-62-20q-11-4-2-12l36-15Z" fill="#334957" stroke="#101e2b" stroke-width="3"/>
      <path d="m922 343 67 18-22 21q-7 5-17 2l-62-19q-9-3 0-8Z" fill="url(#rv-metal)" stroke="#243745" stroke-width="2"/>
      <path d="m826 79 263 62q13 3 13 17l-5 206q0 14-13 12l-265-77q-11-3-11-14l3-192q1-17 15-14Z" fill="url(#rv-metal)" stroke="#091924" stroke-width="3"/>
      <path d="m826 84 258 62q10 2 11 13l-4 189-281-80 4-174q1-13 12-10Z" fill="#0c1722" stroke="#486373" stroke-width="2"/>
      <clipPath id="av-glass-clip"><path d="m826 84 258 62q10 2 11 13l-4 189-281-80 4-174q1-13 12-10Z"/></clipPath>
      <g clip-path="url(#av-glass-clip)">
      <path d="m826 84 258 62q10 2 11 13l-4 189-281-80 4-174q1-13 12-10Z" fill="url(#rv-screen)"/>
      <g id="rv-monitor-screen" transform="matrix(1.0417 .2652 -.0113 1.0395 815 87)">
        <path d="M0 0h264v13H0Z" fill="#f6f7fa"/>
        <circle cx="6" cy="5" r="2" fill="#f39276"/><circle cx="11" cy="5" r="2" fill="#e5bf62"/><circle cx="16" cy="5" r="2" fill="#4bc67c"/>
        <rect x="26" y="4" width="225" height="5" rx="2" fill="#e1e5eb"/>
        <path d="M0 20h44v157H0Z" fill="#263645"/>
        <path d="M6 31h30m-30 25h22m-22 9h23m-23 9h18m-18 9h15m-15 9h21m-21 9h16" stroke="#63717f" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="6" cy="49" r="2" fill="#d7e0e8"/><path d="M12 49h22" stroke="#9da9b4" stroke-width="2.2"/>
        <path d="M51 31h30m-30 15h21m12 0h20m9 0h12m105-16h25" stroke="#c2cad3" stroke-width="3.2" stroke-linecap="round"/>
        <g id="rv-monitor-button"><rect x="218" y="41" width="37" height="9" rx="4.5" fill="#08a9e2"/></g>
        <rect x="49" y="55" width="207" height="108" rx="5" fill="#f9fafc"/>
        <text id="av-say" x="152" y="105" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="21" font-weight="700" fill="#1d2a36"></text>
        <text id="av-hint" x="152" y="133" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="12" fill="#5d6b78"></text>
        <g id="rv-monitor-status" style="display:none">
          <circle cx="61" cy="124" r="7" fill="#b5bec9"/><circle cx="61" cy="146" r="7" fill="#b5bec9"/>
          <path d="M74 120h41m-41 7h28m-28 16h39m-39 7h30" stroke="#bbc5d0" stroke-width="3.3" stroke-linecap="round"/>
          <rect x="154" y="118" width="24" height="10" rx="4" fill="#9de6b7"/><rect x="154" y="141" width="24" height="10" rx="4" fill="#9de6b7"/>
          <circle cx="202" cy="122" r="3.5" fill="#27a95d"/><circle cx="202" cy="134" r="3.5" fill="#77aa96"/><circle cx="202" cy="146" r="3.5" fill="#3a4f61"/>
          <path d="M211 121h29m-29 5h16m-16 7h23m-23 12h25m-25 5h31" stroke="#c5cdd7" stroke-width="2.5" stroke-linecap="round"/>
        </g>
      </g>
      </g>
    </g>

    <g id="rv-paper-stack">
      <path d="m432 430 172-121 138 64-169 106q-13 7-31 1Z" fill="#513a31" opacity=".54"/>
      <use id="rv-stack-layer-5" href="#rv-stack-page" y="39"/><use id="rv-stack-layer-4" href="#rv-stack-page" y="31"/><use id="rv-stack-layer-3" href="#rv-stack-page" y="24"/><use id="rv-stack-layer-2" href="#rv-stack-page" y="16"/><use id="rv-stack-layer-1" href="#rv-stack-page" y="8"/>
      <g id="rv-stack-top-resume">
        <use href="#rv-stack-page"/>
        <g transform="matrix(.91 .35 -.87 .53 604 276)">
          <use href="#rv-rated" transform="scale(.89)"/>
          <path d="M16 62h124m-124 11h101m-101 13h73m-73 16h90m-90 18h77" stroke="#a2aab4" stroke-width="6" stroke-linecap="round" opacity=".76"/>
        </g>
      </g>
    </g>
    <g id="rv-mug">
      <ellipse cx="1048" cy="466" rx="38" ry="13" fill="#593a2d" opacity=".48"/>
      <path d="M1057 428q26-13 16 15-5 12-20 14" fill="none" stroke="#3a2922" stroke-width="8"/>
      <path d="M1057 428q26-13 16 15-5 12-20 14" fill="none" stroke="#b99574" stroke-width="4"/>
      <path d="M1014 418h45l-3 40q-3 15-20 15-17-1-20-14Z" fill="url(#rv-metal)" stroke="#5b422e" stroke-width="2"/>
      <ellipse cx="1037" cy="418" rx="23" ry="8" fill="#ceb292" stroke="#f3d6ae" stroke-width="1.5"/>
      <ellipse cx="1037" cy="420" rx="18" ry="5" fill="#492d20"/>
      <path d="M1021 427l2 29" fill="none" stroke="#e3c6a7" stroke-width="2" opacity=".63"/>
    </g>

    <g id="rv-approval-tray" stroke-linejoin="round">
      <ellipse id="rv-tray-glow" cx="1267" cy="378" rx="212" ry="212" fill="url(#rv-green)"/>
      <path d="m1082 447 160-88 191 52v53l-160 97-191-66Z" fill="#064733" stroke="#063827" stroke-width="3"/>
      <path d="m1084 444 161-87 187 55-159 93Z" fill="#073d2a" stroke="#38fc8b" stroke-width="3"/>
      <path d="m1098 442 146-78 170 48-145 85Z" fill="#115e3c"/>
      <g id="rv-tray-cards">
        <use id="rv-approved-card-back" href="#rv-approved-sheet" transform="translate(1255 204) rotate(14) scale(1.04 1.01)" opacity=".9"/>
        <use id="rv-approved-card-middle" href="#rv-approved-sheet" transform="translate(1214 223) rotate(15) scale(1.06 1.03)" opacity=".96"/>
        <use id="rv-approved-card-front" href="#rv-approved-sheet" transform="translate(1168 242) rotate(8) skewY(7) scale(1.04 1.02)"/>
      </g>
      <path d="m1082 443 38 9 11 21 90 32 16-15 36 12 160-90v52l-160 97-191-68Z" fill="url(#rv-tray)" stroke="#07563a" stroke-width="2.8"/>
      <path d="m1084 443 35 10 10 22 92 31 16-15 36 13 158-91" fill="none" stroke="#54ff9d" stroke-width="3.5"/>
      <path d="M1273 507v51" stroke="#45cd93" stroke-width="1.5"/>
      <g id="av-counter" transform="translate(1162 492) rotate(21) skewX(18)">
        <g id="av-counter-body">
        <rect x="-52" y="-24" width="104" height="44" rx="7" fill="#2b2117" stroke="#c79a55" stroke-width="2.5"/>
        <rect x="-46" y="-19" width="92" height="34" rx="4" fill="#0f0c09"/>
        <g id="av-wheels"></g>
        <path d="M-46-2h92" stroke="#000" stroke-width="1" opacity=".35"/>
        <rect x="-46" y="-19" width="92" height="9" fill="#000" opacity=".3"/>
        <rect x="-46" y="6" width="92" height="9" fill="#000" opacity=".3"/>
        <text id="av-limit" x="0" y="35" text-anchor="middle" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" font-size="14" font-weight="700" fill="#8ff0bc" opacity=".85"></text>
        </g>
      </g>
    </g>
    <g id="rv-control-buttons" stroke-linejoin="round">
      <g id="rv-approve-button">
        <path d="m1085 546 31-17 46 17v14l-31 16-46-20Z" fill="#152d3c" stroke="#15232a" stroke-width="2"/>
        <path d="m1090 546 27-14 40 15-27 15Z" fill="#138d50" stroke="#55c486" stroke-width="1.4"/>
        <path d="m1087 551 44 18 29-16" fill="none" stroke="#476576" stroke-width="2"/>
      </g>
      <g id="rv-reject-button">
        <path d="m1150 569 31-19 46 16v13l-30 17-47-17Z" fill="#172d3d" stroke="#192531" stroke-width="2"/>
        <path d="m1155 568 26-15 41 14-26 16Z" fill="#fc312d" stroke="#ff7261" stroke-width="1.4"/>
        <path d="m1152 575 45 15 28-17" fill="none" stroke="#475e6d" stroke-width="2"/>
      </g>
    </g>
    <g id="rv-desk-rejected-card" style="display:none" transform="matrix(.77 -.28 .83 .62 838 512)">
      <rect x="4" y="5" width="148" height="122" rx="11" fill="#3e3d44" opacity=".56"/>
      <rect width="148" height="122" rx="11" fill="url(#rv-paper)" stroke="#8996a4" stroke-width="2"/>
      <path d="M18 25h106m-106 13h72m-72 14h95" stroke="#9da9b4" stroke-width="6" stroke-linecap="round"/>
      <use href="#rv-red-stamp" transform="translate(20 72) scale(.93)"/>
    </g>
    <g id="rv-held-resume" transform="matrix(.95 .28 -.71 .77 839 409)">
      <path d="M7 6h159q7 0 7 8v212H4Z" fill="#2d2726" opacity=".38"/>
      <rect id="av-held-body" width="164" height="224" rx="6" fill="url(#rv-paper)" stroke="#9fa9b4" stroke-width="2"/>
      <use href="#rv-rated" transform="translate(6 6)"/>
      <path d="M18 75h48m-48 84h115m-115 18h105m-105 15h68" stroke="#a5adb7" stroke-width="7" stroke-linecap="round"/>
      <g id="rv-held-approval-mark" data-mark="ok" style="display:none"><use href="#rv-green-stamp" transform="translate(15 104) scale(1 1.32)"/></g>
      <g id="rv-held-reject-mark" data-mark="no" style="display:none"><use href="#rv-red-stamp" transform="translate(22 110) scale(1.06 1.34) rotate(-4 57 16)"/></g>
    </g>

    <g id="rv-wastebasket" stroke-linejoin="round">
      <path d="M1086 772h272l-22 129h-226Z" fill="#263d4c" stroke="#101e29" stroke-width="3"/>
      <path d="m1096 794 34 17 11 77h-27Zm234 17 21-16-14 91h-21Z" fill="#526a78" opacity=".42"/>
      
      <ellipse cx="1222" cy="773" rx="137" ry="62" fill="#101d28" stroke="#536b7d" stroke-width="4"/>
      <ellipse cx="1222" cy="774" rx="123" ry="51" fill="#071521" stroke="#263c4b" stroke-width="2"/>
      <g id="rv-basket-cards" clip-path="url(#rv-bin-interior)">
        <use id="rv-rejected-basket-back" href="#rv-rejected-sheet" transform="translate(1099 688) rotate(-13) scale(1.05)"/>
        <use id="rv-rejected-basket-front" href="#rv-rejected-sheet" transform="translate(1203 664) rotate(17) scale(1.02)"/>
      </g>
      <path d="M1087 773c2 38 69 63 135 63 68 0 134-25 136-63" fill="none" stroke="#0d1a25" stroke-width="11"/>
      <path d="M1087 773c2 33 69 59 135 59 68 0 134-26 136-59" fill="none" stroke="#526979" stroke-width="5"/>
    </g>

    <g id="rv-plant">
      <path d="M23 564q44-20 91 0l-10 77q-7 24-39 24-32-2-36-24Z" fill="url(#rv-metal)" stroke="#182a38" stroke-width="2.6"/>
      <ellipse cx="67" cy="563" rx="47" ry="15" fill="#222b2d" stroke="#6a7a7d" stroke-width="3"/>
      <path d="M63 567q-2-116 17-206M70 568q8-50 38-78m-41 76q-25-105-34-118m33 117q8-127 46-155" fill="none" stroke="#274733" stroke-width="5" stroke-linecap="round"/>
      <use id="rv-plant-leaf-1" href="#rv-leaf" transform="translate(80 374) scale(1.14 1.04)"/>
      <use id="rv-plant-leaf-2" href="#rv-leaf" transform="translate(79 403) rotate(105) scale(.91)"/>
      <use id="rv-plant-leaf-3" href="#rv-leaf" transform="translate(86 483) rotate(103) scale(.83)"/>
      <use id="rv-plant-leaf-4" href="#rv-leaf" transform="translate(63 493) rotate(-44) scale(.75)"/>
    </g>

    <g id="av-fx"></g>
    <g id="rv-operator" stroke-linejoin="round" stroke-linecap="round">
      <g id="rv-operator-legs">
        <path d="m366 787 111-30q57 44 126 44 43-2 84-2 52-1 69 37l20 52H335Z" fill="#0b1a28" stroke="#0a141e" stroke-width="4"/>
        <path d="M456 825q91 5 191-21 70-12 94 7" fill="none" stroke="#263848" stroke-width="3"/>
      </g>
      <g id="rv-operator-stamping-arm">
        <path d="M429 494q43-13 89-2l104-36 31-13q14 2 28 25l-6 24-118 67q-51 26-94 3Z" fill="url(#rv-coat)" stroke="#0b1925" stroke-width="4"/>
        <path d="m518 495 103-37 29-13m-130 114q44 0 82-31m23-65q22 13 25 44m-41-38q21 15 21 48" fill="none" stroke="#57707d" stroke-width="3" opacity=".63"/>
        <path d="M661 453q13 3 21 22l-6 21-29 14q2-24-18-45Z" fill="#142b3a" stroke="#0b1a27" stroke-width="3"/>
        <path d="M668 452q29-20 49-50 5-9 21-8l24-1q15 5 23 16 5 8 3 23l-7 9-20-12-24 16-23 23-35 15Z" fill="url(#rv-skin)" stroke="#261d1d" stroke-width="3"/>
        <path d="M679 454q27-19 42-46 4-8 20-7l24-1q14 5 20 18m-57 6 11 12-8 12m-5-29 6 10" fill="none" stroke="#ffd0a1" stroke-width="3" opacity=".76"/>
      </g>
      <g id="rv-hand-stamp">
        <path d="m737 482 58-24 18 9 1 15-49 26-24-9Z" fill="#281e1c" stroke="#151b20" stroke-width="3"/>
        <path d="m737 482 59-24 16 9-48 29Z" fill="#95532d" stroke="#39241c" stroke-width="2"/>
        <path d="M740 501l24 6 49-25v5l-49 25-23-7Z" fill="#1a303e" stroke="#111e2a" stroke-width="2"/>
        <path d="M748 427h28l-1 17 7 23q2 8-12 9-12 1-12-8l2-20Z" fill="#6e3c25" stroke="#38261d" stroke-width="2"/>
        <path d="M750 427q-6-7-4-15 2-13 15-12 12 1 16 12 4 8-3 16-14 10-24-1Z" fill="url(#rv-skin)" stroke="#36251e" stroke-width="2.5"/>
        <path d="M752 411q5-9 15-4" fill="none" stroke="#f3b37a" stroke-width="2"/>
      </g>
      <g id="rv-operator-stamp-grip">
        <path d="M711 449q10-16 18-17l25 2q16 1 23 6 6 6 1 12-5 5-18 1l-16 3q-10 14-26 17l-16 6-12-9Z" fill="url(#rv-skin)" stroke="#3e2b22" stroke-width="2.6"/>
        <path d="M740 438q8-5 24 0l11 3m-18 13q-12 2-17 7m43-44q8 8 4 22m-8 11q5 6 2 13" fill="none" stroke="#694433" stroke-width="2.2"/>
        <path d="M744 439q11-4 22 1" fill="none" stroke="#f4bb91" stroke-width="2"/>
      </g>
      <g id="rv-operator-head">
        <path d="M345 338q-17-35-4-91 6-35 42-47 41-13 86 2 24-8 34 13 17 12 10 30l-14 18 5 33-7 19 11 31q8 10-6 13l-9 1-6 23q-5 29-22 35-10 3-25-6l-12 26-99-24Z" fill="#26333c" stroke="#101b23" stroke-width="4"/>
        <path d="M492 207q17 7 22 20 6 16-15 33l4 35-8 20 12 33m-15 14-5 21q-6 25-16 30" fill="none" stroke="#b68a65" stroke-width="4" opacity=".89"/>
        <path d="M327 342q-27-47-18-81 8-27 36-37 7-20 34-31 36-12 78 3 16 5 28 1 14-4 19 14 9 26-18 44l-14 8 2 26q-3 15-15 26l-2 15-14 2q-4-21-13-23-13-4-16 14-4 19-18 36-22 34-57 16Z" fill="url(#rv-hair)" stroke="#0a1721" stroke-width="4"/>
        <path d="M314 298q-3-49 32-67 13-30 39-35 29-8 64 3 27 9 43 3m-1 18q-6 18-31 22m31 0q-10 13-27 16" fill="none" stroke="#5e676b" stroke-width="3" opacity=".43"/>
        <path d="M434 361q-11 4-17-16-7-23 5-34 12-12 22 10l2 9" fill="#34424c" stroke="#14232d" stroke-width="3"/>
        <path d="M425 338q-4-10 3-17 6-4 9 6-7 1-4 9l4 8" fill="none" stroke="#182732" stroke-width="2.7"/>
      </g>
      <g id="rv-operator-torso">
        <path d="M317 408q16-9 30-5l77 26q22 6 28 33l39 28q35 42 30 105-1 46-20 98-17 51-9 81l9 38-61 75H245q-21-66-16-150l2-153q-7-102 48-151Z" fill="url(#rv-coat)" stroke="#0c1b28" stroke-width="4"/>
        <path d="M247 573q-11-113 58-151m-58 60q40 47 162 79m45-87q-31-25-106-45" fill="none" stroke="#456071" stroke-width="3" opacity=".62"/>
        <path d="M307 426l15-26 84 25q26 6 39 28l3 17q-70-9-141-44Z" fill="#203748" stroke="#0d1c29" stroke-width="4"/>
        <path d="M322 407q41 17 84 26 21 6 32 24" fill="none" stroke="#516371" stroke-width="2.6" opacity=".67"/>
        <path d="M408 723q33 50 15 113m31-93q18 41 8 84m-191-133q18 27 85 48" fill="none" stroke="#274053" stroke-width="5" opacity=".5"/>
      </g>
      <g id="rv-operator-holding-arm">
        <path d="M435 521q28-19 49-10 41 16 76 99 28 48 65 72 17 11 44 4l66-28 42-13q17 5 24 25 8 24-10 41l-89 52q-55 33-97 34-31 0-67-26l-68-52q-44-35-57-78-20-69 22-120Z" fill="url(#rv-coat)" stroke="#0a1926" stroke-width="4"/>
        <path d="M431 526q24-21 45-14 37 13 69 80 28 60 75 88m-166-150q47 10 66 72l18 14m-53-18q34 41 85 53m45 39q23 15 17 49m18-49q17 17 11 53m25-60q20 7 13 41" fill="none" stroke="#64737a" stroke-width="3.5" opacity=".65"/>
        <path d="M717 677q15-15 45-24l21-5q23 10 18 47l-38 23q9-28-12-47Z" fill="#1c3546" stroke="#0a1a27" stroke-width="3"/>
        <g id="rv-operator-holding-hand">
          <path d="M775 649q13-15 21-32 7-14 26-15l13-2 14-9q8-3 9 5 0 5-9 14l16-4q8-5 13 0 6 7-6 19 4 7-4 14 3 8-5 16 1 9-8 15-12 11-52 19l-5 8q3-31-23-48Z" fill="url(#rv-skin)" stroke="#311f1a" stroke-width="3"/>
          <path d="M788 641q7-20 16-27 8-6 24-6l19-11m6 18-24 8m41 5-33 12m29 1-25 12m20 3-15 10" fill="none" stroke="#754932" stroke-width="2"/>
          <path d="M793 632q9-18 19-21 11-4 21-4m23 7q10-1 15-6" fill="none" stroke="#f9bf8f" stroke-width="2.8"/>
        </g>
      </g>
    </g>
    <g id="rv-stamp-motion-marks" fill="none" stroke="#ffedd1" stroke-width="2" stroke-linecap="round">
      <path d="M791 394q7-9 14-12m-8 21q9-10 19-13m-14 26q10-11 24-15"/>
    </g>
    <g id="rv-operator-chair" stroke-linejoin="round">
      <path d="M153 887q13-65 10-100-9-79-44-202-7-29 14-40 20-9 42 10 69 57 136 78 33 10 45 38 29 84 49 216Z" fill="url(#rv-chair)" stroke="#0c1c29" stroke-width="4"/>
      <path d="M123 557q9-15 23-13 15 3 28 13 67 56 139 77 33 10 44 37 28 82 48 216h-32q-19-126-46-197-10-26-40-38-60-23-126-80-18-16-38-15Z" fill="#3a5364" stroke="#122630" stroke-width="2.5"/>
      <path d="M460 887q8-24 42-38l85-33q30-11 49 9 12 15-2 25l-75 37Z" fill="url(#rv-chair)" stroke="#0d1e2a" stroke-width="3"/>
      <path d="M467 879q10-16 34-26l90-33q24-9 42 6" fill="none" stroke="#4c6371" stroke-width="2.5"/>
    </g>
    <rect x="49" y="46" width="1574" height="841" fill="url(#rv-vignette)" pointer-events="none"/>
  </g>
</svg>`;

  const NS = 'http://www.w3.org/2000/svg';
  let queue = []; // вердикты с сервера, по одному листу за раз

  // Тайминги одного резюме (секунды сцены)
  const JOB = {
    arrive: 0.36,
    press0: 0.38,
    press1: 0.76,
    lift0: 0.98,
    lift1: 1.18,
    fly0: 1.18,
    fly1: 1.78,
    total: 1.78
  };

  const M_HELD = [0.95, 0.28, -0.71, 0.77, 839, 409];
  // Верхний лист стопки: отсюда оператор берёт следующую вакансию
  const M_STACK = [0.86, 0.33, -0.83, 0.50, 600, 270];

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function smooth01(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  // Матрица позы листа: translate(x y) rotate(deg) skewY(skew) scale(sx sy)
  function poseMat(x, y, deg, sx, sy, skew) {
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    const k = Math.tan((skew || 0) * Math.PI / 180);
    return [sx * (c - s * k), sx * (s + c * k), -sy * s, sy * c, x, y];
  }
  function matStr(m) {
    return 'matrix(' + m[0].toFixed(4) + ' ' + m[1].toFixed(4) + ' ' + m[2].toFixed(4) + ' ' + m[3].toFixed(4) + ' ' + m[4].toFixed(2) + ' ' + m[5].toFixed(2) + ')';
  }
  function lerpMat(a, b, t) {
    return [
      lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t),
      lerp(a[3], b[3], t), lerp(a[4], b[4], t), lerp(a[5], b[5], t)
    ];
  }

  // Куда приземляются листы: полка зелёного лотка и корзина
  const TRAY_SLOTS = [
    poseMat(1218, 284, 11, 0.88, 0.87, 6),
    poseMat(1252, 266, 14, 0.86, 0.85, 8),
    poseMat(1186, 300, 9, 0.87, 0.86, 5)
  ];
  const BIN_SLOTS = [
    poseMat(1104, 646, -9, 0.80, 0.80, 0),
    poseMat(1196, 638, 15, 0.78, 0.78, 0),
    poseMat(1150, 664, -2, 0.82, 0.82, 0)
  ];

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
  let T = 0, last = 0, speed = 0, tick = 0;
  let looping = false, rafId = 0, io = null, reducedTimer = 0, reducedNext = 0.6, cleanup = [];
  let host = null, root = null, svg = null, fxHtml = null, E = null;

  let nextJobT = 0, job = null;
  let curDip = 0, traySlot = 0, binSlot = 0;
  let trayLanded = [], binLanded = [];
  let trayY = 0, trayVel = 0, basketY = 0, basketVel = 0;
  let trayFlash = 0, binFlash = 0, stampKick = 0, verdictNod = 0;
  let btnOkKick = 0, btnNoKick = 0, monitorKick = 0, stackKick = 0;
  let rings = [], sparks = [], motes = [], twinkles = [], leaves = [], steam = [];
  // Сценарии по состоянию (state) — в реальном времени, даже когда смена стоит
  let pullT = -1;
  let st = '', clock = 0, lamp = 1, screen = 1, lean = 0, lookK = 0, flickT = -1, nextShuffle = 0;
  let heldK = 1, steamK = 1, mugKick = 0, ripple = null;
  let ball = null, screenOff = null, alarm = null, alarmAnim = null;

  // ── Сборка слоёв и подготовка сцены ───────────────────────────────────────
  function bind() {
    if (REDUCE) { E = {}; return; }
    const q = id => svg.querySelector('#' + id);
    E = {
      windowScene: q('rv-window-scene'), windowTwinkle: q('av-window-twinkle'),
      blinds: q('rv-blinds'), certificates: q('rv-certificates'),
      lampLight: q('rv-lamp-light'), lampBulb: q('av-lamp-bulb'), chain: q('av-chain'),
      monitor: q('rv-monitor'), monitorScreen: q('rv-monitor-screen'),
      monitorButton: q('rv-monitor-button'), monitorStatus: q('rv-monitor-status'),
      stackTop: q('rv-stack-top-resume'), mug: q('rv-mug'),
      trayGlow: q('rv-tray-glow'), trayCards: q('rv-tray-cards'),
      approveBtn: q('rv-approve-button'), rejectBtn: q('rv-reject-button'),
      deskRejected: q('rv-desk-rejected-card'),
      held: q('rv-held-resume'), heldBody: q('av-held-body'),
      heldOk: q('rv-held-approval-mark'), heldNo: q('rv-held-reject-mark'),
      basketCards: q('rv-basket-cards'), wastebasket: q('rv-wastebasket'),
      opTorso: q('rv-operator-torso'), opHead: q('rv-operator-head'),
      opArm: q('rv-operator-stamping-arm'), opHand: q('rv-hand-stamp'),
      opGrip: q('rv-operator-stamp-grip'), opHoldArm: q('rv-operator-holding-arm'),
      stampMarks: q('rv-stamp-motion-marks'), fx: q('av-fx')
    };
    leaves = [1, 2, 3, 4].map(i => q('rv-plant-leaf-' + i)).filter(Boolean).map((el, i) => ({
      el, base: el.getAttribute('transform') || '', ph: i * 1.7 + 0.4,
      sp: 0.85 + (i % 3) * 0.17, amp: 1.5 + (i % 2) * 0.7
    }));

    // Окно: тёплые огоньки за стеклом (поверх статичных окон, под жалюзи)
    twinkles = [];
    if (E.windowTwinkle) {
      const dots = [
        [72, 222, 2.4], [92, 244, 1.8], [112, 270, 2.2], [131, 233, 1.6],
        [184, 260, 2.3], [205, 300, 1.7], [229, 246, 2.1], [252, 322, 1.8],
        [282, 270, 2.4], [305, 230, 1.7], [322, 298, 2.0], [350, 264, 1.9],
        [338, 336, 1.6], [118, 318, 1.9], [268, 348, 1.7], [74, 306, 1.8]
      ];
      dots.forEach((d, i) => {
        const c = mk('circle', { cx: d[0], cy: d[1], r: d[2], fill: i % 4 === 0 ? '#ffe9b0' : '#ffd078', opacity: 0.4 }, E.windowTwinkle);
        twinkles.push({ el: c, ph: i * 1.37 + 0.2, sp: 0.55 + (i % 5) * 0.22, base: 0.42 + (i % 3) * 0.18 });
      });
    }

    // Пар над кружкой
    steam = [];
    if (E.mug && E.mug.parentNode) {
      const sg = mk('g', { id: 'av-steam', fill: 'none', stroke: '#ecd6b8', 'stroke-width': 2.4, 'stroke-linecap': 'round' }, null);
      E.mug.parentNode.insertBefore(sg, E.mug.nextSibling);
      [
        'M1028 412c-7-12 7-18 0-30s7-18 1-28',
        'M1038 410c6-13-6-19 1-31s-5-18 0-30',
        'M1048 413c-6-11 6-17 0-27s6-16 1-25'
      ].forEach((d, i) => {
        const p = mk('path', { d: d, opacity: 0.2 }, sg);
        steam.push({ el: p, ph: i * 1.9, sp: 0.8 + i * 0.15, baseOp: 0.14 + i * 0.05 });
      });
    }

    // Скан-полоса на экране монитора
    if (E.monitorScreen) {
      // шторка монитора: тёмный экран в ожидании; красная — при сбое
      const glass = E.monitorScreen.parentNode;
      screenOff = mk('path', { d: 'm826 84 258 62q10 2 11 13l-4 189-281-80 4-174q1-13 12-10Z', fill: '#0a131c', opacity: 0 }, glass);
      alarm = mk('path', { d: 'm826 84 258 62q10 2 11 13l-4 189-281-80 4-174q1-13 12-10Z', fill: '#e2452f', opacity: 0 }, glass);
      E.mug = q('rv-mug');
      if (E.mug) ripple = mk('ellipse', { cx: 1037, cy: 420, rx: 17, ry: 4.6, fill: 'none', stroke: '#c79a72', 'stroke-width': 1.4, opacity: 0 }, E.mug);
      // комок бумаги для отсева
      ball = mk('g', { id: 'av-ball', style: 'display:none' }, E.fx);
      mk('circle', { r: 30, fill: '#e3e8ee', stroke: '#8f9caa', 'stroke-width': 2 }, ball);
      mk('path', { d: 'M-20-9q11 6 17-9m-8 26q8-13 23-9m-6-20q8 11 3 23M-23 9q11-3 14 11', fill: 'none', stroke: '#9aa6b3', 'stroke-width': 1.8, 'stroke-linecap': 'round' }, ball);
      mk('path', { d: 'M6 9q8-3 13 4', fill: 'none', stroke: '#bf3026', 'stroke-width': 4, 'stroke-linecap': 'round' }, ball);
      E.monitorScan = mk('rect', { x: 49, y: 0, width: 207, height: 16, rx: 2, fill: 'url(#av-scan)', opacity: 0 }, E.monitorScreen);
    }

    // Частицы и световые пятна в слое av-fx (над столом/лотком/корзиной, под оператором)
    if (E.fx) {
      E.trayFlashG = mk('circle', { cx: 1258, cy: 392, r: 150, fill: 'url(#rv-green)', opacity: 0 }, E.fx);
      E.binFlashG = mk('circle', { cx: 1208, cy: 716, r: 120, fill: 'url(#rv-warm)', opacity: 0 }, E.fx);
      rings = [];
      for (let i = 0; i < 6; i++) {
        const c = mk('circle', { r: 10, cx: 0, cy: 0, fill: 'none', stroke: '#7dffb0', 'stroke-width': 3, opacity: 0 }, E.fx);
        c.style.display = 'none';
        rings.push({ el: c, active: false, x: 0, y: 0, r0: 12, r1: 80, age: 0, life: 0.5 });
      }
      sparks = [];
      for (let i = 0; i < 36; i++) {
        const c = mk('circle', { r: rand(1.3, 2.8).toFixed(1), cx: 0, cy: 0, fill: '#ffd0b8', opacity: 0 }, E.fx);
        c.style.display = 'none';
        sparks.push({ el: c, active: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0.5 });
      }
      motes = [];
      for (let i = 0; i < 14; i++) {
        const el = mk('circle', { r: rand(1.4, 3.0).toFixed(1), cx: 0, cy: 0, fill: i % 4 === 0 ? '#ffe7b0' : '#ffd297', opacity: 0 }, E.fx);
        motes.push({
          el, x: rand(480, 980), y: rand(170, 520), ph: rand(0, 6.28),
          sp: rand(0.25, 0.65), dx: rand(10, 26), dy: rand(8, 20),
          base: rand(0.16, 0.42), tw: rand(0.6, 1.4)
        });
      }
    }
    if (E.stampMarks) setO(E.stampMarks, '0');
  }

  // ── Вспышки и частицы ──────────────────────────────────────────────────────
  function spawnBurst(x, y, kind, n, withRing) {
    if (!E || !E.fx) return;
    if (withRing) {
      for (let i = 0; i < rings.length; i++) {
        if (rings[i].active) continue;
        const r = rings[i];
        r.active = true; r.x = x; r.y = y; r.age = 0; r.life = 0.52;
        r.r0 = 12; r.r1 = kind === 'green' ? 86 : 72;
        r.el.setAttribute('stroke', kind === 'green' ? '#7dffb0' : '#ff9384');
        r.el.style.display = '';
        break;
      }
    }
    const cols = kind === 'green'
      ? ['#b8ffd0', '#7df0b4', '#effff5']
      : ['#ffd0c2', '#ff8b80', '#ffb3aa'];
    for (let j = 0; j < n; j++) {
      let s = null;
      for (let k = 0; k < sparks.length; k++) if (!sparks[k].active) { s = sparks[k]; break; }
      if (!s) break;
      const a = rand(-Math.PI, Math.PI), sp = rand(35, 150);
      s.active = true;
      s.x = x + rand(-5, 5); s.y = y + rand(-5, 5);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 28;
      s.age = 0; s.life = rand(0.36, 0.78);
      s.el.setAttribute('fill', cols[(Math.random() * cols.length) | 0]);
      s.el.style.display = '';
    }
  }
  function updateParticles(dt) {
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (!r.active) continue;
      r.age += dt;
      const p = r.age / r.life;
      if (p >= 1) { r.active = false; r.el.style.display = 'none'; continue; }
      const e = 1 - Math.pow(1 - p, 2.2);
      r.el.setAttribute('cx', r.x); r.el.setAttribute('cy', r.y);
      r.el.setAttribute('r', lerp(r.r0, r.r1, e).toFixed(1));
      r.el.setAttribute('opacity', ((1 - p) * 0.55).toFixed(3));
    }
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 110 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      setT(s.el, 'translate(' + s.x.toFixed(1) + ' ' + s.y.toFixed(1) + ')');
      setO(s.el, Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
  }

  function chip(text) {
    if (!fxHtml || !text) return;
    const c = document.createElement('span');
    c.className = 'av-why';
    c.textContent = '✕ ' + text;
    fxHtml.append(c);
    setTimeout(() => c.remove(), 1700);
  }

  // ── Внешний вид листа и штампов ────────────────────────────────────────────
  function setBodyLook(approved) {
    if (!E || !E.heldBody) return;
    if (approved) {
      E.heldBody.setAttribute('fill', 'url(#rv-mint-paper)');
      E.heldBody.setAttribute('stroke', '#54e397');
    } else {
      E.heldBody.setAttribute('fill', 'url(#rv-paper)');
      E.heldBody.setAttribute('stroke', '#9fa9b4');
    }
  }
  function setMarkScale(ok, s) {
    const mark = ok ? E.heldOk : E.heldNo;
    if (!mark) return;
    const cx = ok ? 83 : 83, cy = ok ? 126 : 131;
    setT(mark, 'translate(' + cx + ' ' + cy + ') scale(' + s.toFixed(3) + ') translate(' + (-cx) + ' ' + (-cy) + ')');
  }
  function updateMarkPop(job, a) {
    const since = a - JOB.press1;
    if (since < 0) return;
    const s = 1 + 0.38 * Math.exp(-6.5 * since) * Math.cos(since * 13);
    setMarkScale(job.approved, s);
  }

  function heldPose(k) { // 0 — лист лежит на стопке, 1 — в руке у оператора
    const e = smooth01(k), m = lerpMat(M_STACK, M_HELD, e);
    m[5] -= 34 * Math.sin(Math.PI * e); // приподнимает над стопкой
    setT(E.held, matStr(m));
    setO(E.held, Math.min(1, k * 4).toFixed(3));
    E.held.style.display = k > 0.001 ? '' : 'none';
  }
  function restoreIdleSheet() {
    if (!E || !E.held) return;
    heldK = 0; heldPose(0); // следующий лист ещё в стопке — оператор возьмёт его, если работает
    setBodyLook(false);
    if (E.heldOk) { E.heldOk.style.display = 'none'; setT(E.heldOk, ''); } // отметка появляется только от настоящего вердикта
    if (E.heldNo) { E.heldNo.style.display = 'none'; setT(E.heldNo, ''); }
    curDip = 0;
  }

  // ── Резюме: приход, штамп, вердикт, полёт в лоток или корзину ───────────────
  function startJob() {
    const approved = queue.shift();
    const slot = approved ? (traySlot++ % TRAY_SLOTS.length) : (binSlot++ % BIN_SLOTS.length);
    job = {
      t0: T, approved: approved, verdict: false, landed: false, slot: slot
    };
    const iv = Number.isFinite(props.intervalMs) ? props.intervalMs / 1000 : 1.8;
    nextJobT = T + Math.max(1.84, iv);
    stackKick = 1;
    job.fromK = heldK; // лист уже в руке — сразу к штампу, иначе берёт из стопки
    setBodyLook(false);
    if (E.heldOk) { E.heldOk.style.display = 'none'; setT(E.heldOk, ''); }
    if (E.heldNo) { E.heldNo.style.display = 'none'; setT(E.heldNo, ''); }
  }

  function applyVerdict(j) {
    j.verdict = true;
    const ok = j.approved;
    setBodyLook(ok);
    if (E.heldOk) E.heldOk.style.display = ok ? '' : 'none';
    if (E.heldNo) E.heldNo.style.display = ok ? 'none' : '';
    stampKick = 1; verdictNod = 1; monitorKick = 1; mugKick = 1;
    if (ok) {
      btnOkKick = 1;
      spawnBurst(832, 522, 'green', 10, true);
    } else {
      btnNoKick = 1;
      spawnBurst(832, 522, 'warm', 9, true);
    }
  }

  function makeLandedClone(ok, target) {
    const clone = E.held.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    clone.style.display = '';
    clone.setAttribute('opacity', '1');
    clone.querySelectorAll('[data-mark]').forEach(g => g.removeAttribute('transform'));
    setT(clone, matStr(target));
    return clone;
  }

  function landJob(j) {
    const ok = j.approved;
    const target = ok ? TRAY_SLOTS[j.slot] : BIN_SLOTS[j.slot];
    const mark = ok ? E.heldOk : E.heldNo;
    if (mark) setT(mark, '');
    let clone;
    if (ok) clone = makeLandedClone(ok, target);
    else { // в корзине остаётся комок, а не ровный лист
      clone = ball.cloneNode(true);
      clone.removeAttribute('id'); clone.style.display = '';
      setT(clone, 'translate(' + (DROP[0] + rand(-40, 30)).toFixed(1) + ' ' + (DROP[1] + rand(-8, 6)).toFixed(1) + ') rotate(' + rand(0, 360).toFixed(0) + ') scale(.9)');
    }
    if (ok) {
      if (E.trayCards) {
        E.trayCards.appendChild(clone);
        trayLanded.push(clone);
        if (trayLanded.length > 3) {
          const old = trayLanded.shift();
          if (old && old.parentNode) old.parentNode.removeChild(old);
        }
      }
      trayVel -= 130; trayFlash = 1; btnOkKick = 1;
      spawnBurst(1222, 336, 'green', 12, true);
      approvedCount++;
      try { if (props.onApprovedCountChange) props.onApprovedCountChange(approvedCount); } catch (e) {}
    } else {
      if (E.basketCards) {
        E.basketCards.appendChild(clone);
        binLanded.push(clone);
        if (binLanded.length > 3) {
          const old = binLanded.shift();
          if (old && old.parentNode) old.parentNode.removeChild(old);
        }
      }
      basketVel -= 115; binFlash = 1; btnNoKick = 1;
      spawnBurst(1208, 724, 'warm', 9, true);
      rejectedCount++;
      try { if (props.onRejectedCountChange) props.onRejectedCountChange(rejectedCount); } catch (e) {}
    }
    E.held.style.display = 'none';
    setO(E.held, '0');
    j.landed = true;
    job = null;
  }

  function updateJob(dt) {
    if (!job) {
      curDip += (0 - curDip) * Math.min(1, dt * 10);
      if (E && E.held && E.held.style.display === 'none' && !queue.length) restoreIdleSheet();
      if (queue.length && T >= nextJobT) startJob();
      return;
    }
    const a = T - job.t0;
    let dip = 0;
    if (a >= JOB.press0 && a < JOB.press1) dip = easeInOut((a - JOB.press0) / (JOB.press1 - JOB.press0));
    else if (a >= JOB.press1 && a < JOB.lift0) dip = 1;
    else if (a >= JOB.lift0 && a < JOB.lift1) dip = 1 - easeInOut((a - JOB.lift0) / (JOB.lift1 - JOB.lift0));
    curDip = dip;

    if (!job.verdict && a >= JOB.press1) applyVerdict(job);

    if (a < JOB.fly0) {
      const p = clamp(a / JOB.arrive, 0, 1), e = easeOutCubic(p);
      heldK = job.fromK + (1 - job.fromK) * e;
      heldPose(heldK);
      updateMarkPop(job, a);
    } else if (!job.approved) {
      flyBall(job, a);
    } else {
      const p = clamp((a - JOB.fly0) / (JOB.fly1 - JOB.fly0), 0, 1);
      const target = job.approved ? TRAY_SLOTS[job.slot] : BIN_SLOTS[job.slot];
      const ee = job.approved ? smooth01(p) : Math.pow(p, 1.35);
      const m = lerpMat(M_HELD, target, ee);
      if (job.approved) m[5] += -42 * Math.sin(Math.PI * ee);
      else { m[4] += -10 * Math.sin(Math.PI * p); m[5] += -22 * Math.sin(Math.PI * p); }
      setT(E.held, matStr(m));
      setO(E.held, '1');
      setMarkScale(job.approved, 1);
      if (p >= 1) landJob(job);
    }
  }

  // Отсев: лист сминается (0.2 с), комок летит дугой, бьётся о край корзины и падает внутрь
  const BALL0 = [872, 468], RIM = [1112, 722], DROP = [1222, 764];
  function flyBall(j, a) {
    const k = a - JOB.fly0;
    if (k < 0.2) { // сминается на месте
      const e = smooth01(k / 0.2);
      const m = M_HELD.slice();
      m[0] *= 1 - 0.75 * e; m[1] *= 1 - 0.75 * e; m[2] *= 1 - 0.75 * e; m[3] *= 1 - 0.75 * e;
      m[4] += 26 * e; m[5] += 50 * e;
      setT(E.held, matStr(m)); setO(E.held, (1 - e).toFixed(3));
      ball.style.display = '';
      setT(ball, 'translate(' + BALL0[0] + ' ' + BALL0[1] + ') scale(' + (0.3 + 0.7 * e).toFixed(3) + ') rotate(' + (e * 90).toFixed(1) + ')');
      return;
    }
    E.held.style.display = 'none';
    let x, y, r = k * 720;
    if (k < 0.72) { // дуга к краю корзины
      const t = (k - 0.2) / 0.52, u = 1 - t;
      x = u * u * BALL0[0] + 2 * u * t * 1010 + t * t * RIM[0];
      y = u * u * BALL0[1] + 2 * u * t * 330 + t * t * RIM[1];
    } else if (k < 1.12) { // отскок от края и падение внутрь
      const t = (k - 0.72) / 0.4;
      if (t < 0.05 && !j.rimHit) { j.rimHit = true; basketVel -= 70; spawnBurst(RIM[0], RIM[1], 'warm', 4, false); }
      x = lerp(RIM[0], DROP[0], t);
      y = lerp(RIM[1], DROP[1], t) - 62 * Math.sin(Math.PI * t);
    } else {
      ball.style.display = 'none';
      landJob(j);
      return;
    }
    setT(ball, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + r.toFixed(1) + ')');
  }

  // Свет, монитор и поза по состоянию площадки
  function updateScenes(dt) {
    const on = st === 'run' || st === 'limit' || st === 'error' || st === 'blocked' || (!!job || queue.length > 0);
    const lampT = on ? 1 : 0;
    // цепочка лампы: дёрнули — щелчок, потом свет
    if (pullT >= 0) {
      const k = (clock - pullT) / 0.45;
      if (E.chain) setT(E.chain, k >= 1 ? '' : 'translate(0 ' + (16 * Math.sin(Math.PI * Math.min(1, k))).toFixed(1) + ')');
      if (k >= 1) pullT = -1;
    }
    if (flickT >= 0 && clock < flickT) { /* цепочку ещё тянут */ }
    else if (flickT >= 0) { // лампа включается с морганием
      const k = clock - flickT;
      lamp = k < 0.55 ? (Math.sin(k * 55) > 0.2 ? 0.25 + k : 0.05) : 1;
      if (k >= 0.55) flickT = -1;
    } else if (Math.abs(lampT - lamp) > 0.003) lamp += (lampT - lamp) * Math.min(1, dt * 5);
    else lamp = lampT;
    const scrT = on ? 1 : 0;
    if (Math.abs(scrT - screen) > 0.003) screen += (scrT - screen) * Math.min(1, dt * 3); else screen = scrT;
    const leanT = st === 'limit' ? 1 : on ? 0 : st === 'login' ? 0 : 0.6;
    if (Math.abs(leanT - lean) > 0.003) lean += (leanT - lean) * Math.min(1, dt * 2.4); else lean = leanT;
    lookK = Math.max(0, lookK - dt * 1.3);
    // работает — держит лист из стопки; выключен — кладёт его обратно
    if (!job && E.held) {
      const hT = on ? 1 : 0;
      if (heldK !== hT) { heldK = hT > heldK ? Math.min(1, heldK + dt * 1.6) : Math.max(0, heldK - dt * 1.6); heldPose(heldK); }
    }
    // кофе: горячий, пока работает или на перерыве по лимиту; в паузе остывает
    const sT = (st === 'run' || st === 'limit' || !!job) ? 1 : 0;
    if (Math.abs(sT - steamK) > 0.003) steamK += (sT - steamK) * Math.min(1, dt * (sT ? 1.5 : 0.7)); else steamK = sT;
    // удар штампа — кружка дребезжит, по кофе идёт рябь
    mugKick = Math.max(0, mugKick - dt * 2.2);
    if (E.mug) setT(E.mug, mugKick ? 'translate(' + (Math.sin(clock * 70) * 1.6 * mugKick).toFixed(2) + ' ' + (-1.2 * mugKick).toFixed(2) + ')' : '');
    if (ripple) {
      const q = 1 - mugKick;
      setT(ripple, 'translate(1037 420) scale(' + (0.3 + 0.7 * q).toFixed(3) + ') translate(-1037 -420)');
      setO(ripple, (0.8 * mugKick).toFixed(3));
    }
    if (st === 'run' && !job && clock >= nextShuffle) { stackKick = 1; nextShuffle = clock + 2.4; } // поиск: стопка подрагивает
    if (E.lampLight) E.lampLight.style.opacity = lamp.toFixed(3);
    if (E.lampBulb) E.lampBulb.style.opacity = (0.15 + 0.85 * lamp).toFixed(3);
    if (screenOff) setO(screenOff, (1 - screen).toFixed(3)); // выключенный монитор — чёрное стекло, без надписей
    // оператор: откидывается на стуле (лимит, пауза), поднимает голову на старте
    const op = svg.querySelector('#rv-operator');
    if (op) setT(op, 'rotate(' + (-3.2 * lean).toFixed(2) + ' 395 820) translate(' + (-10 * lean).toFixed(1) + ' 0)');
    if (E.opHead && lookK > 0) setT(E.opHead, 'rotate(' + (-7 * Math.sin(Math.PI * lookK)).toFixed(2) + ' 405 445)');
  }
  function scenesBusy() {
    return pullT >= 0 || flickT >= 0 || lookK > 0 || mugKick > 0 ||
      (!job && heldK !== ((st === 'run' || st === 'limit' || st === 'error' || st === 'blocked') ? 1 : 0)) ||
      Math.abs(steamK - ((st === 'run' || st === 'limit') ? 1 : 0)) > 0.003 || ball.style.display !== 'none' ||
      Math.abs(lamp - ((st === 'run' || st === 'limit' || st === 'error' || st === 'blocked') ? 1 : 0)) > 0.003 ||
      Math.abs(screen - ((st === 'run' || st === 'limit' || st === 'error' || st === 'blocked') ? 1 : 0)) > 0.003 ||
      Math.abs(lean - (st === 'limit' ? 1 : (st === 'run' || st === 'error' || st === 'blocked' || st === 'login') ? 0 : 0.6)) > 0.003 ||
      sparks.some(p => p.active) || rings.some(r => r.active);
  }

  // ── Фон, свет, оператор, мелочи ─────────────────────────────────────────────
  function updateAmbient(dt) {
    if (!E) return;
    const t = T;

    // затухания импульсов
    trayFlash *= Math.exp(-dt * 3.2);
    binFlash *= Math.exp(-dt * 3.4);
    stampKick *= Math.exp(-dt * 4.6);
    verdictNod *= Math.exp(-dt * 4.2);
    btnOkKick *= Math.exp(-dt * 5.2);
    btnNoKick *= Math.exp(-dt * 5.2);
    monitorKick *= Math.exp(-dt * 5);
    stackKick *= Math.exp(-dt * 4);

    // пружины стопок
    trayVel += (-190 * trayY - 15 * trayVel) * dt;
    trayY += trayVel * dt;
    basketVel += (-175 * basketY - 14 * basketVel) * dt;
    basketY += basketVel * dt;

    // листья растения
    for (let i = 0; i < leaves.length; i++) {
      const l = leaves[i];
      const ang = Math.sin(t * l.sp + l.ph) * l.amp;
      setT(l.el, l.base + ' rotate(' + ang.toFixed(2) + ')');
    }
    // огоньки в окне
    for (let i = 0; i < twinkles.length; i++) {
      const d = twinkles[i];
      const k = 0.55 + 0.45 * Math.sin(t * d.sp + d.ph);
      setO(d.el, (d.base * k).toFixed(3));
    }
    // пар над кружкой (своё время — дымит и пока смена стоит)
    for (let i = 0; i < steam.length; i++) {
      const st = steam[i], t = clock;
      const k = 0.5 + 0.5 * Math.sin(t * st.sp + st.ph);
      setT(st.el, 'translate(' + (2.2 * Math.sin(t * st.sp * 0.8 + st.ph)).toFixed(2) + ' ' + (Math.sin(t * st.sp * 0.7 + st.ph) * 3.5).toFixed(2) + ')');
      setO(st.el, (st.baseOp * (0.35 + 0.65 * k) * steamK).toFixed(3));
    }
    // лампа
    if (E.lampLight) setO(E.lampLight, Math.min(1, 0.85 + 0.07 * Math.sin(t * 1.2) + 0.028 * Math.sin(t * 3.9) + 0.18 * stampKick).toFixed(3));
    if (E.lampBulb) setO(E.lampBulb, (0.8 + 0.2 * (0.5 + 0.5 * Math.sin(t * 2.2))).toFixed(3));
    // монитор
    if (E.monitorScan) {
      const sy = 55 + ((t * 40) % 92); // скан идёт только по белой панели
      setT(E.monitorScan, 'translate(0 ' + sy.toFixed(1) + ')');
      setO(E.monitorScan, ((0.55 + 0.25 * Math.sin(t * 0.7)) * screen).toFixed(3));
    }
    if (E.monitorStatus) setO(E.monitorStatus, (0.82 + 0.18 * (0.5 + 0.5 * Math.sin(t * 1.35))).toFixed(3));
    if (E.monitorButton) {
      const s = 1 + 0.05 * Math.sin(t * 2.3) + 0.24 * monitorKick;
      setT(E.monitorButton, 'translate(236.5 45.5) scale(' + s.toFixed(3) + ') translate(-236.5 -45.5)');
    }
    // стопка бумаг
    if (E.stackTop) {
      setT(E.stackTop, 'translate(' + (Math.sin(t * 0.62) * 1.0).toFixed(2) + ' ' + (-stackKick * 3 + Math.sin(t * 0.9) * 1.1).toFixed(2) + ')');
    }
    // зелёный лоток
    if (E.trayGlow) {
      setO(E.trayGlow, clamp(0.52 + 0.12 * Math.sin(t * 1.3) + 0.36 * trayFlash, 0, 1).toFixed(3));
      const s = 1 + 0.025 * Math.sin(t * 1.3) + 0.07 * trayFlash;
      setT(E.trayGlow, 'translate(1267 378) scale(' + s.toFixed(3) + ') translate(-1267 -378)');
    }
    if (E.trayFlashG) setO(E.trayFlashG, (0.7 * trayFlash).toFixed(3));
    if (E.binFlashG) setO(E.binFlashG, (0.62 * binFlash).toFixed(3));
    if (E.trayCards) {
      setT(E.trayCards, 'translate(0 ' + trayY.toFixed(2) + ') rotate(' + (trayY * 0.08 + Math.sin(t * 0.75) * 0.35).toFixed(2) + ' 1260 380)');
    }
    if (E.basketCards) {
      setT(E.basketCards, 'translate(0 ' + basketY.toFixed(2) + ') rotate(' + (basketY * 0.12).toFixed(2) + ' 1210 740)');
    }
    // кнопки пульта
    if (E.approveBtn) {
      const s = 1 + 0.14 * btnOkKick;
      setT(E.approveBtn, 'translate(1118 552) scale(' + s.toFixed(3) + ') translate(-1118 -552)');
    }
    if (E.rejectBtn) {
      const s = 1 + 0.14 * btnNoKick;
      setT(E.rejectBtn, 'translate(1179 573) scale(' + s.toFixed(3) + ') translate(-1179 -573)');
    }
    // оператор
    if (E.opTorso) {
      setT(E.opTorso, 'rotate(' + (Math.sin(t * 0.8) * 0.28).toFixed(2) + ' 390 760) translate(0 ' + (Math.sin(t * 1.05) * 0.9).toFixed(2) + ')');
    }
    if (E.opHead) {
      setT(E.opHead, 'rotate(' + (Math.sin(t * 0.85) * 0.7 + curDip * 1.6 + verdictNod * 1.5).toFixed(2) + ' 405 445)');
    }
    if (E.opHoldArm) {
      setT(E.opHoldArm, 'rotate(' + (Math.sin(t * 1.12 + 0.7) * 0.42).toFixed(2) + ' 450 565)');
    }
    const rigAng = curDip * 3.1 + Math.sin(t * 1.05) * 0.12;
    if (E.opArm) setT(E.opArm, 'rotate(' + rigAng.toFixed(2) + ' 430 500)');
    if (E.opHand) setT(E.opHand, 'rotate(' + rigAng.toFixed(2) + ' 430 500)');
    if (E.opGrip) setT(E.opGrip, 'rotate(' + rigAng.toFixed(2) + ' 430 500)');
    // штрихи движения штампа
    if (E.stampMarks) {
      let op = 0;
      if (job) {
        const a = T - job.t0;
        if (a > 0.3 && a < 1.04) {
          const q = clamp((a - 0.3) / 0.74, 0, 1);
          op = 0.85 * Math.pow(Math.sin(Math.PI * q), 0.8);
        }
      }
      setO(E.stampMarks, op.toFixed(3));
      setT(E.stampMarks, 'translate(0 ' + (-3 * curDip).toFixed(2) + ')');
    }
    // пылинки в луче лампы
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const x = m.x + Math.sin(t * m.sp + m.ph) * m.dx;
      const y = m.y + Math.cos(t * m.sp * 0.8 + m.ph * 1.3) * m.dy;
      const op = m.base * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * m.tw + m.ph)));
      setT(m.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
      setO(m.el, Math.max(0, op).toFixed(3));
    }
  }

  function update(dt) {
    if (!E) return;
    tick++;
    updateJob(dt);
    updateAmbient(dt);
  }

  // ── Цикл кадров ────────────────────────────────────────────────────────────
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
    const busy = queue.length > 0 || !!job;
    const target = mode === 'sending' || busy ? 1 : 0;
    if (target > speed) speed += (target - speed) * Math.min(1, dt * 3.2);
    else speed += (target - speed) * Math.min(1, dt * 5);
    if (!target && speed < 0.003) speed = 0;
    const sdt = dt * speed;
    T += sdt;
    clock += dt;
    update(sdt);
    updateParticles(dt); // искры догорают в реальном времени, даже если смена встала
    updateScenes(dt);
    if (!target && speed === 0 && !scenesBusy()) { stopLoop(); return; } // неактивна — сцена стоит
    if (looping) rafId = window.requestAnimationFrame(frame);
  }

  function setMode(m) {
    if (m !== 'idle' && m !== 'sending' && m !== 'paused') m = 'idle';
    const prev = mode;
    mode = m;
    if (m !== prev) wake();
  }
  function wake() { if (!REDUCE && host && host.offsetWidth) startLoop(); }

  // Состояние площадки: run | sleep | off | limit | error | blocked | login. animate — был переход, а не первая загрузка
  function state(s, animate) {
    const prev = st;
    st = s;
    if (!E || REDUCE || s === prev) return;
    if (animate && s === 'run') { pullT = clock; flickT = clock + 0.22; lookK = 1; nextShuffle = clock + 1.2; }
    else if (animate && (prev === 'run' || prev === 'limit') && (s === 'off' || s === 'sleep')) pullT = clock; // дёрнул — свет погас
    if (!animate) { // первая загрузка — сразу в позу, без переходов
      const on = s === 'run' || s === 'limit' || s === 'error' || s === 'blocked';
      lamp = on ? 1 : 0; screen = on ? 1 : 0; if (screenOff) setO(screenOff, 1 - screen);
      steamK = s === 'run' || s === 'limit' ? 1 : 0;
      if (!job && E.held) { heldK = on ? 1 : 0; heldPose(heldK); } lean = s === 'limit' ? 1 : on || s === 'login' ? 0 : 0.6;
    }
    const warn = s === 'error' || s === 'blocked';
    if (warn && !alarmAnim) alarmAnim = alarm.animate([{ opacity: 0 }, { opacity: 0.55 }, { opacity: 0 }], { duration: 1300, iterations: Infinity });
    if (!warn && alarmAnim) { alarmAnim.cancel(); alarmAnim = null; }
    wake();
  }

  function info(d) {
    if (!E || !d) return;
    const q = id => svg.querySelector('#' + id);
    // нумератор: колёсики с цифрами прокручиваются до нового числа
    const W = q('av-wheels'), val = Math.max(0, Math.min(999, d.sent || 0));
    if (!W.childNodes.length) {
      const cp = mk('clipPath', { id: 'av-wheel-clip' }, W); mk('rect', { x: -46, y: -19, width: 92, height: 34 }, cp);
      for (let w = 0; w < 3; w++) {
        const g = mk('g', { 'clip-path': 'url(#av-wheel-clip)' }, W);
        if (w) mk('path', { d: 'M' + (-46 + w * 30.7) + ' -19v34', stroke: '#3a2c1d', 'stroke-width': 2 }, g);
        const col = mk('g', {}, g);
        for (let n = 0; n <= 10; n++) {
          const t = mk('text', { x: -30.6 + w * 30.7, y: 9 + n * 34, 'text-anchor': 'middle', 'font-family': "'JetBrains Mono', 'PT Mono', ui-monospace, monospace", 'font-size': 26, 'font-weight': 700, fill: '#f3e2bd' }, col);
          t.textContent = n % 10;
        }
        col.style.transition = REDUCE ? 'none' : 'transform .7s cubic-bezier(.3,1.35,.5,1)';
      }
    }
    const digits = String(val).padStart(3, '0');
    Array.from(W.querySelectorAll(':scope > g')).forEach((g, w) => {
      const col = g.lastChild, dgt = +digits[w], was = col.dataset.d;
      if (was === String(dgt)) return;
      col.dataset.d = dgt;
      if (was !== undefined && dgt < +was && val > +(W.dataset.v || 0) && !REDUCE) {
        // вперёд через 9 → 0, как у настоящего нумератора, потом тихо на место
        col.style.transform = 'translateY(' + (-10 * 34) + 'px)';
        col.addEventListener('transitionend', () => {
          if (col.dataset.d !== String(dgt)) return;
          col.style.transition = 'none'; col.style.transform = 'translateY(' + (-dgt * 34) + 'px)';
          col.getBoundingClientRect(); col.style.transition = 'transform .7s cubic-bezier(.3,1.35,.5,1)';
        }, { once: true });
      } else col.style.transform = 'translateY(' + (-dgt * 34) + 'px)';
    });
    if (W.dataset.v && +W.dataset.v < val && !REDUCE) // щёлк: нумератор вздрагивает
      q('av-counter-body').animate([{ transform: 'translateY(0)' }, { transform: 'translateY(3px)' }, { transform: 'translateY(0)' }], { duration: 260 });
    W.dataset.v = val;
    q('av-limit').textContent = d.limit ? 'из ' + d.limit : '';
    // стопки настоящие: лоток — доля дневного лимита, корзина — отсев последнего захода
    const show = (ids, k) => ids.forEach((id, i) => { const el = q(id); if (el) el.style.display = i < k ? '' : 'none'; });
    const tk = !d.sent ? 0 : d.limit ? Math.max(1, Math.min(3, Math.ceil(d.sent / d.limit * 3))) : 3;
    show(['rv-approved-card-front', 'rv-approved-card-middle', 'rv-approved-card-back'], Math.max(0, tk - trayLanded.length));
    show(['rv-rejected-basket-front', 'rv-rejected-basket-back'], Math.max(0, Math.min(2, d.cut || 0) - binLanded.length));
    q('av-say').textContent = d.say || '';
    q('av-hint').textContent = d.hint || '';
    q('av-say').setAttribute('fill', d.warn ? '#c0392b' : '#1d2a36');
  }
  function verdicts(ok, cut) {
    const add = [];
    for (let i = 0; i < Math.min(ok, 4); i++) add.push(true);
    for (let i = 0; i < Math.min(cut, 3); i++) add.push(false);
    queue = queue.concat(add).slice(-6);
    if (!job && nextJobT < T) nextJobT = T;
    wake();
  }

  // ── Публичный API ──────────────────────────────────────────────────────────
  function unmount() {
    stopLoop();
    if (alarmAnim) { alarmAnim.cancel(); alarmAnim = null; }
    if (io) { io.disconnect(); io = null; }
    cleanup.forEach(fn => { try { fn(); } catch (e) {} });
    cleanup = [];
    if (reducedTimer) { clearInterval(reducedTimer); reducedTimer = 0; }
    E = null; svg = null; fxHtml = null; host = null; root = null;
  }

  function mount(el, p) {
    if (!el) return;
    unmount();
    props = Object.assign({ mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null }, p || {});
    mode = props.mode === 'sending' || props.mode === 'paused' ? props.mode : 'idle';
    approvedCount = 0; rejectedCount = 0;
    T = 0; last = 0; tick = 0; speed = mode === 'sending' ? 1 : 0;
    nextJobT = 0; queue = [];
    reducedNext = 0.6;
    job = null; curDip = 0; traySlot = 0; binSlot = 0;
    pullT = -1; st = ''; clock = 0; lamp = 1; screen = 1; lean = 0; lookK = 0; flickT = -1; nextShuffle = 0;
    heldK = 1; steamK = 1; mugKick = 0;
    trayLanded = []; binLanded = [];
    trayY = 0; trayVel = 0; basketY = 0; basketVel = 0;
    trayFlash = 0; binFlash = 0; stampKick = 0; verdictNod = 0;
    btnOkKick = 0; btnNoKick = 0; monitorKick = 0; stackKick = 0;
    rings = []; sparks = []; motes = []; twinkles = []; leaves = []; steam = [];

    el.innerHTML = SVG + '<div class="av-fx" aria-hidden="true"></div>';
    root = el;
    svg = el.querySelector('svg.av-svg');
    fxHtml = el.querySelector('.av-fx');
    host = el.closest('.avito-card') || el;
    bind();
    const fit = () => svg && svg.setAttribute('viewBox', host.clientWidth / Math.max(1, host.clientHeight) < 1.3 ? '720 46 640 841' : '49 46 1574 841');
    fit();
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(fit); ro.observe(host); cleanup.push(() => ro.disconnect()); }

    if (REDUCE) {
      reducedTimer = setInterval(() => {
        if (!queue.length) return;
        T += 0.2;
        if (T >= reducedNext) {
          reducedNext = T + 1.8;
          if (queue.shift()) {
            approvedCount++;
            try { if (props.onApprovedCountChange) props.onApprovedCountChange(approvedCount); } catch (e) {}
          } else {
            rejectedCount++;
            try { if (props.onRejectedCountChange) props.onRejectedCountChange(rejectedCount); } catch (e) {}
          }
        }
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
    props = Object.assign({}, props, p);
    if (p.mode !== undefined) setMode(p.mode);
  }

  window.AvitoCheckStage = { mount, update: updateProps, info, verdicts, state, unmount };
})();
