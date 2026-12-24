// Сцена «Ночная башня» для карточки LinkedIn (заглушка).
// Графика — готовый SVG (night-tower.svg): альпинист на голубом тросе поднимается
// к светящемуся окну башни над ночным городом. Скрипт оживляет слои без библиотек:
//   — звёзды и созвездия мерцают, облака плывут, падающие звёзды пролетают по небу;
//   — окно-маяк и ореол дышат, на удачный отклик отвечают вспышкой и искрами;
//   — искры-частицы бегут по орбитам вокруг башни, по тросу бегут блики;
//   — альпинист карабкается: тянется вверх по тросу, двигает руками и ногами,
//     свободный трос и крюк следуют за ним, листы резюме в карманах чуть колышутся;
//   — вакансия проигрывается только по настоящему событию — verdicts(ok, cut):
//     отклик — альпинист рывком лезет выше, лист искрой уходит в окно, вспышка;
//     отсев — одно из зажжённых окон города гаснет, трос вздрагивает;
//   — состояние площадки — state(s): старт — по тросу снизу вверх бежит заряд,
//     карабин щёлкает, маяк вспыхивает; поиск — маяк вращается и зажигает окна
//     домов, по которым прошёл луч; пауза — заряд стекает вниз, свет гаснет;
//     ожидание — выходит луна; лимит — альпинист у самого окна; сбой — маяк
//     мигает янтарным;
//   — цифры нарисованы в сцене — info(): счёт на кармане с резюме, статус на
//     табло башни, «отсев» на цоколе. Неактивная площадка — сцена стоит.
//
// Наружу: window.LinkedInTowerStage = { mount, update, info, verdicts, unmount }.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="li-svg" viewBox="67 49 1210 658" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Ночная башня</title>
  <desc>Альпинист на голубом тросе поднимается к светящемуся окну башни над ночным городом.</desc>
  <defs>
    <clipPath id="nt-frame"><rect x="67" y="49" width="1210" height="658" rx="0"/></clipPath>
    <radialGradient id="nt-margin" cx=".52" cy=".61" r=".72"><stop stop-color="#1c2432"/><stop offset="1" stop-color="#0c0f17"/></radialGradient>
    <linearGradient id="nt-sky" x2="0" y2="1"><stop stop-color="#0b1526"/><stop offset=".34" stop-color="#15243b"/><stop offset=".72" stop-color="#344563"/><stop offset="1" stop-color="#455675"/></linearGradient>
    <radialGradient id="nt-haze"><stop stop-color="#8393b9" stop-opacity=".23"/><stop offset="1" stop-color="#8393b9" stop-opacity="0"/></radialGradient>
    <radialGradient id="nt-light"><stop stop-color="#5cbaff" stop-opacity=".67"/><stop offset=".28" stop-color="#3a95ff" stop-opacity=".34"/><stop offset="1" stop-color="#3278f0" stop-opacity="0"/></radialGradient>
    <radialGradient id="nt-vignette" cx=".52" cy=".58" r=".68"><stop offset=".51" stop-color="#030a12" stop-opacity="0"/><stop offset="1" stop-color="#030910" stop-opacity=".42"/></radialGradient>
    <linearGradient id="nt-front" x2=".25" y2="1"><stop stop-color="#395573"/><stop offset=".56" stop-color="#203650"/><stop offset="1" stop-color="#111f31"/></linearGradient>
    <linearGradient id="nt-side" x2=".6" y2="1"><stop stop-color="#192b41"/><stop offset="1" stop-color="#081320"/></linearGradient>
    <linearGradient id="nt-metal" x2=".42" y2="1"><stop stop-color="#507396"/><stop offset=".63" stop-color="#304a68"/><stop offset="1" stop-color="#172a40"/></linearGradient>
    <linearGradient id="nt-page" x2=".27" y2="1"><stop stop-color="#b6cbe0"/><stop offset=".97" stop-color="#627f9e"/></linearGradient>
    <linearGradient id="nt-window" x2=".8" y2="1"><stop stop-color="#3f8aee"/><stop offset="1" stop-color="#96e4ff"/></linearGradient>
    <linearGradient id="nt-rope" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#7ed5ff"/><stop offset=".57" stop-color="#51b1ff"/><stop offset="1" stop-color="#96e1ff"/></linearGradient>
    <linearGradient id="nt-orbit" x2="1" y2=".15"><stop stop-color="#65b8ff" stop-opacity="0"/><stop offset=".45" stop-color="#5bb8ff" stop-opacity=".87"/><stop offset=".72" stop-color="#83d5ff"/><stop offset="1" stop-color="#5caef1" stop-opacity=".42"/></linearGradient>
    <linearGradient id="nt-city" x2="0" y2="1"><stop stop-color="#102032"/><stop offset="1" stop-color="#213650"/></linearGradient>
    <linearGradient id="nt-shooting" x2="1" y2="0"><stop stop-color="#71bfff" stop-opacity=".54"/><stop offset="1" stop-color="#71bfff" stop-opacity="0"/></linearGradient>
    <filter id="nt-glow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="nt-shadow" x="-.1" y="-.2" width="1.2" height="1.4"><feGaussianBlur stdDeviation="15"/></filter>
    <path id="nt-star" d="M0-8Q1-2 8 0 1 1 0 8-1 1-8 0-1-2 0-8Z"/>
    <g id="nt-profile">
      <path d="m0 0 28-2v29L0 30Z" fill="currentColor" opacity=".35"/>
      <path d="M10 10c0-6 10-8 10-1 0 6-10 9-10 1Zm-7 17q2-11 12-12 10-1 10 9Z" fill="#223b54"/>
      <path d="m34 5 28-4m-28 11 19-3M0 38l62-9M0 45l66-9M0 52l45-6" fill="none" stroke="#304e6c" stroke-width="2.6" stroke-linecap="round" opacity=".61"/>
    </g>
    <g id="nt-spark">
      <circle r="11" fill="url(#nt-light)"/><circle r="5" fill="#6bc8ff"/>
    </g>
  </defs>
  <g clip-path="url(#nt-frame)">
    <rect x="67" y="49" width="1210" height="658" fill="url(#nt-sky)"/>
    <ellipse cx="565" cy="618" rx="576" ry="235" fill="url(#nt-haze)"/>
    <g id="nt-clouds">
      <path id="nt-cloud-left" d="M66 399q84-28 122 16 14 14 19 35 45-10 68 11 13 11 36 7 42-8 114 24H65Z" fill="#516586" opacity=".22"/>
      <path id="nt-cloud-right" d="M1280 371q-54-4-88 38-35-3-54 24-29-7-59 8l-62 15 263-4ZM1280 458q-57 6-112 37 52 20 112 6Z" fill="#4f6587" opacity=".22"/>
    </g>
    <g id="nt-stars" fill="#8db5d3">
      <g opacity=".57">
        <use href="#nt-star" x="182" y="130"/><use href="#nt-star" transform="translate(587 143) scale(.72)"/><use href="#nt-star" transform="translate(510 234) scale(.54)"/><use href="#nt-star" transform="translate(1001 85) scale(.7)"/><use href="#nt-star" x="1210" y="97"/>
        <circle cx="140" cy="206" r="2.2"/><circle cx="423" cy="195" r="1.6"/><circle cx="475" cy="148" r="1.5"/><circle cx="683" cy="260" r="1.65"/><circle cx="929" cy="114" r="1.45"/><circle cx="999" cy="203" r="1.9"/><circle cx="1028" cy="271" r="1.75"/><circle cx="1181" cy="141" r="2.3"/><circle cx="1206" cy="309" r="1.4"/>
      </g>
      <g opacity=".33">
        <circle cx="116" cy="196" r="1"/><circle cx="167" cy="295" r="1.1"/><circle cx="167" cy="358" r="1.15"/><circle cx="255" cy="346" r="1.15"/><circle cx="259" cy="89" r="1"/><circle cx="298" cy="148" r="1.3"/><circle cx="390" cy="105" r="1.1"/><circle cx="427" cy="295" r="1.5"/><circle cx="301" cy="406" r="1.25"/><circle cx="397" cy="432" r="1.5"/><circle cx="610" cy="134" r="1.05"/><circle cx="615" cy="97" r="1.15"/><circle cx="916" cy="91" r="1.3"/><circle cx="951" cy="145" r="1.4"/><circle cx="1157" cy="347" r="1.25"/><circle cx="1222" cy="207" r="1.1"/><circle cx="1235" cy="224" r="1.1"/>
      </g>
    </g>
    <g id="nt-constellations" fill="#547590" stroke="#6b91b0" stroke-width="1" stroke-opacity=".3">
      <g id="nt-constellation-left">
        <path d="m223 280 69-55 73 40-62 46-80-31m142-15 64-20m-64 20 15 78 64 24" fill="none"/>
        <circle cx="223" cy="280" r="4"/><circle cx="292" cy="225" r="3.7"/><circle cx="365" cy="265" r="4"/><circle cx="303" cy="311" r="3.6" opacity=".58"/><circle cx="429" cy="245" r="3.4" opacity=".61"/><circle cx="380" cy="343" r="3.8"/><circle cx="444" cy="367" r="3.4" opacity=".52"/>
      </g>
      <g id="nt-constellation-right">
        <path d="m1034 156 72-30 8 60-80-30m80 30-28 42 45 71 49-44m-49 44-50 15" fill="none"/>
        <circle cx="1034" cy="156" r="3.6"/><circle cx="1106" cy="126" r="3.6"/><circle cx="1114" cy="186" r="3.6"/><circle cx="1086" cy="228" r="3.6" opacity=".67"/><circle cx="1131" cy="299" r="3.6"/><circle cx="1180" cy="255" r="3.6"/><circle cx="1081" cy="314" r="3.6" opacity=".52"/>
      </g>
    </g>
    <path id="nt-shooting-star" d="m589 229 85-45" fill="none" stroke="url(#nt-shooting)" stroke-width="3.5" stroke-linecap="round"/>

    <g id="nt-skyline">
      <path d="M65 612h74v-25l55 17v103H65Zm190 15 67-2v82h-69Zm164 7 71 3v36h75v34H420Zm596 6h102v67h-102Z" fill="#21354d" opacity=".72"/>
      <path d="m67 519 85 24v164H67Z" fill="#102033"/>
      <g id="nt-building-left">
        <path d="m169 708 1-186 14-5v-37l41-13 3-50 4 51 35 12v21l15 5v201Z" fill="url(#nt-city)"/>
        <path d="m235 501 9 2v204h-9Zm16 4 7 2v200h-7Zm15 5 7 2v195h-7Z" fill="#5d7393" opacity=".36"/>
      </g>
      <g id="nt-building-mid">
        <path d="M328 707V581l12-4v-17l43-8 1-25 2 1v25l31 9v19l12 3v123Z" fill="url(#nt-city)"/>
        <path d="m379 578 7 2v12l-7-2Zm12 3 7 2v12l-7-2Zm13 3 7 2v12l-7-2Zm12 3 7 2v12l-7-2ZM379 598l7 2v12l-7-2Zm12 3 7 2v12l-7-2Zm13 3 7 2v12l-7-2Zm12 3 7 2v12l-7-2ZM379 618l7 2v12l-7-2Zm12 3 7 2v12l-7-2Zm13 3 7 2v12l-7-2Zm12 3 7 2v12l-7-2ZM379 638l7 2v12l-7-2Zm12 3 7 2v12l-7-2Z" fill="#637994" opacity=".31"/>
      </g>
      <path d="m1058 707-1-162 33-67 38 65v164Z" fill="#20354f"/>
      <path d="m1057 545 33 54V478Z" fill="#4f6885" opacity=".32"/>
      <path d="M1139 707V590l23-7v-15l60-15 55 16v138Z" fill="url(#nt-city)"/>
      <path d="m1140 590 76-20v137h-6V578l-70 16Zm83-37 54 16v138h-54Z" fill="#62809e" opacity=".26"/>
    </g>

    <ellipse id="nt-beacon-halo" cx="802" cy="229" rx="171" ry="153" fill="url(#nt-light)"/>
    <g id="nt-orbits-behind" fill="none" stroke="url(#nt-orbit)" stroke-width="1.7" opacity=".67">
      <path id="nt-orbit-upper" d="M898 227q88 15 122 79" stroke-dasharray="2 3"/>
      <path id="nt-orbit-outer" d="M1025 324C1029 411 925 472 812 528 673 591 613 609 579 704"/>
      <path id="nt-orbit-right" d="M970 305q79 49 57 108" stroke-dasharray="2 3"/>
      <path id="nt-orbit-low" d="M517 707q38-69 79-111" stroke-dasharray="2 3"/>
    </g>

    <g id="nt-tower">
      <g id="nt-spire">
        <path d="m823 137 8-56 9 65Z" fill="#365472"/>
        <path d="m831 81 9 65-8-6Z" fill="#182d44"/>
        <path d="M768 179q11-34 56-49l13-2q39 10 52 47l-48-21Z" fill="url(#nt-metal)" stroke="#496b8b" stroke-width="2"/>
        <path d="M837 128q42 11 52 47l-48-22Z" fill="#14283e"/>
      </g>
      <g id="nt-lantern">
        <path d="m761 180 82-29 59 33 8 95-74-28-84 37Z" fill="url(#nt-front)" stroke="#263d5a" stroke-width="3"/>
        <path d="m842 153 60 33 8 93-73-29Z" fill="url(#nt-side)"/>
        <path d="m752 177 90-33 68 40v11l-68-37-90 31Z" fill="url(#nt-metal)" stroke="#3b5877" stroke-width="1.5"/>
        <path d="m842 144 68 40v11l-68-37Z" fill="#1a3049"/>
        <path d="m763 186-5 84m77-107-3 85m54-57 7 73" stroke="#537392" stroke-width="5" opacity=".59"/>
        <g id="nt-window-light">
          <path d="m779 264 2-46q1-22 21-30 19-6 19 17l-1 47Z" fill="#52b5ff" opacity=".14" transform="translate(800 236) scale(1.75) translate(-800 -236)"/>
          <path d="m779 264 2-46q1-22 21-30 19-6 19 17l-1 47Z" fill="#52b5ff" opacity=".30" transform="translate(800 236) scale(1.32) translate(-800 -236)"/>
          <path d="m779 264 2-46q1-22 21-30 19-6 19 17l-1 47Z" fill="url(#nt-window)"/>
          <path d="m780 264 2-46q1-18 17-27-10 14-11 28l-2 43Z" fill="#b0edff" opacity=".45"/>
        </g>
      </g>
      <g id="nt-tower-body" stroke-linejoin="round">
        <path d="m744 274 101-34 82 39 9 111 54 103 49 215H629l50-180 33-174Z" fill="url(#nt-front)" stroke="#29425d" stroke-width="2"/>
        <path d="m845 240 82 39 9 111 54 103 49 215H846l-12-171Z" fill="url(#nt-side)"/>
        <path d="m744 274 101-34-4 385m-128-270 128-54m-143 134 139-42" fill="none" stroke="#527192" opacity=".6" stroke-width="2.5"/>
        <path d="M853 319v268l12 7-5-285Zm-23 75-11 166 9 9 14-178Z" fill="#0d1d2f" opacity=".86"/>
        <g id="li-floors"></g>
        <path d="m866 403 76-14 40 154-93 29Z" fill="#17293f" stroke="#2e4c69" stroke-width="2.5"/>
        <g transform="translate(884 432) rotate(-10) skewY(4)" font-family="'JetBrains Mono', 'PT Mono', ui-monospace, monospace" text-anchor="middle">
          <text id="li-say" x="36" y="10" font-size="14" font-weight="700" fill="#9fd0ff"></text>
          <text id="li-hint" x="36" y="64" font-size="8.5" fill="#7fa7cc" opacity=".8"></text>
        </g>
      </g>
      <g id="nt-card-right">
        <path d="m868 285 70 30 13 98-77-38Z" fill="#435f7e"/>
        <path d="m880 282 65 28 17 119-73-38Z" fill="url(#nt-side)" stroke="#294059" stroke-width="2"/>
        <path d="m891 299 20 10 3 26-21-12Z" fill="#4f6d88" opacity=".56"/>
        <path d="m920 321 22 11m-22-3 17 9m-43-1 48 25m-47-16 51 26m-50-18 44 23" fill="none" stroke="#4f6d88" stroke-width="2.3" opacity=".64"/>
      </g>
      <g id="nt-upper-file">
        <path d="m722 325 116-33 5 15-15 95-111 33Z" fill="#091727" opacity=".74"/>
        <g id="nt-upper-resume">
          <path d="m736 310 88-25 9 8-11 87-94 25Z" fill="#6886a2"/>
          <path d="m728 300 76-23 20 12-9 71-90 30Z" fill="url(#nt-page)"/>
          <path d="m804 277-2 17 22-5Z" fill="#d1e1ef" opacity=".56"/>
          <use href="#nt-profile" transform="translate(736 303) skewY(-8) scale(1.03 .97)" color="#496987"/>
        </g>
        <path id="nt-upper-pocket" d="m703 361 29-9 20 5 53-15q4-1 7 5l12 40-4 10-104 31Z" fill="url(#nt-metal)" stroke="#17283e" stroke-width="3" stroke-linejoin="round"/>
        <path d="m716 423-13-62 36-10 13 6 48-13" fill="none" stroke="#617f9e" stroke-width="2.2" opacity=".53"/>
      </g>
      <g id="nt-lower-file">
        <path d="m706 452 114-21 17 22-13 113-140 41Z" fill="#132338" opacity=".78"/>
        <g id="nt-lower-resume">
          <path d="m716 450 82-20 20 16-12 115-119 36Z" fill="#476988" stroke="#5f7b98" stroke-width="2"/>
          <path d="m798 430 3 19 17-3Z" fill="#849eb6"/>
          <use href="#nt-profile" transform="translate(724 462) skewX(-7) scale(1.22)" color="#e1edfa"/>
        </g>
        <path id="nt-lower-pocket" d="m629 707 35-156 56-15 12 24 66-4-25 151Z" fill="url(#nt-front)" stroke="#2a455f" stroke-width="3" stroke-linejoin="round"/>
        <path d="m798 556 29 37-12 114h-42Z" fill="#112134"/>
      </g>
      <g id="nt-tower-base">
        <path d="m878 568 43-19 98 36 20 122H892Z" fill="#172a40" stroke="#29435d" stroke-width="2.5"/>
        <path d="m921 549 98 36 20 122h-98Z" fill="#0b1727"/>
        <path d="m933 580 12 3 27 124h-12Zm22 6 10 3 26 118h-11Zm21 5 9 3 24 113h-9Zm20 6 8 3 23 107h-7Z" fill="#38516a" opacity=".69"/>
        
      </g>
    </g>

    <g id="nt-cable" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path id="nt-glow-upper" d="M795 208 652 385" stroke="#3c9fff" stroke-width="11" opacity=".26"/>
      <path id="nt-glow-slack" d="M652 385c-3 26-11 51-30 66-15 11-12 43-34 56-17 9-32 2-42-10-19 11-22 32-8 40 18 11 28-13 17-31m-9-9-32 33" stroke="#3c9fff" stroke-width="12" opacity=".28"/>
      <path id="nt-cable-upper" d="m795 208-143 177" stroke="url(#nt-rope)" stroke-width="2.6"/>
      <path id="nt-rope-flow" d="m795 208-143 177" stroke="#d9f5ff" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="6 26" opacity=".5"/>
      <path id="nt-cable-slack" d="M652 385c-3 27-12 51-30 66-15 11-12 43-34 56-17 9-32 2-42-10-19 11-22 32-8 40 18 11 28-13 17-31m-9-9c-14 14-13 31-4 35 11 6 17-9 13-21m-9-14-32 33" stroke="url(#nt-rope)" stroke-width="2.4"/>
      <g id="nt-hook">
        <path d="M515 529c-8 9-12 27-24 28-8 1-13-7-8-17m28-6c-6 9-18 19-12 28 5 7 17 2 21-3" stroke="#69c7ff" stroke-width="3.4"/>
        <path d="m480 543 5-10 2 10Zm35 18 10-8-4 10Z" fill="#82d9ff"/>
        <circle cx="514" cy="530" r="3.5" stroke="#91dcff" stroke-width="1.5"/>
      </g>
    </g>
    <g id="nt-climber" fill="#091727" stroke-linejoin="round">
      <g id="nt-climber-legs">
        <path id="nt-climber-bent-leg" d="m594 476 45-13q15-4 24 7l24 35 10-5q9-2 3 6l-10 13q-5 5-12 0l-27-34-30 11-18 10Z" stroke="#2e526e" stroke-width="1.6"/>
        <path id="nt-climber-lower-leg" d="M604 489q15 7 33 23 6 5 7 15l6 39 13 9q4 4-4 5l-20-5-12-41-30-23q-10-9-9-18Z"/>
      </g>
      <path id="nt-climber-torso" d="M570 422q13-8 23 3l15 17 13 25-13 26q-13 10-27-1l-5-17-21-16q-4-17 15-37Z"/>
      <path id="nt-climber-raised-arm" d="m581 421 30-13 22-17 15-10 6 5-14 20-16 14-31 15Z" stroke="#345a7b" stroke-width="1.7"/>
      <path id="nt-climber-hanging-arm" d="m558 433 10 14-15 22-3 26 3 9q-5 7-13 0l-2-10 2-29q2-12 18-32Z"/>
      <path id="nt-climber-head" d="M568 422q-13-11-5-20 6-6 21-10l-1 5 4 5 3 4 1 5 4 4-9 11-12 2Z" stroke="#2c4b68" stroke-width="1.25"/>
      <circle id="nt-climber-grip" cx="652" cy="384" r="6.2"/>
      <path id="nt-climber-harness" d="m575 478 42-13 3 6-43 15Zm38-6 5-1-1 22-5 4Z" fill="#416282"/>
      <path d="M576 486q-6 10 1 15 6-1 3-13" stroke="#101e2c" stroke-width="3" fill="none"/>
    </g>
    <path id="nt-cable-front" d="M622 451c-12 6-13 37-26 50-15 15-31 12-42 2" fill="none" stroke="#69c4ff" stroke-width="2.1" stroke-linecap="round"/>
    <circle id="nt-cable-front-dot" cx="622" cy="451" r="3.5" fill="#183953" stroke="#90d9ff" stroke-width="1.6"/>

    <g id="nt-orbits-front" fill="none" stroke-linecap="round">
      <path id="nt-orbit-diagonal" d="M528 706C588 605 683 580 780 539c65-26 105-47 137-65 51-29 86-64 101-109 6-16 8-31 8-42" stroke="url(#nt-orbit)" stroke-width="2.6"/>
      <path id="nt-orbit-crossing" d="M662 702q31-93 118-163" stroke="url(#nt-orbit)" stroke-width="2.2" opacity=".76"/>
      <path id="nt-orbit-sweep" d="M945 251q127 55-11 181m-18 33q-46 4-136 74" stroke="url(#nt-orbit)" stroke-width="1.9" stroke-dasharray="2 3" opacity=".76"/>
      <path id="nt-orbit-east" d="M787 540c98-26 176-59 220-106" stroke="url(#nt-orbit)" stroke-width="2.3" opacity=".79"/>
      <g id="nt-orbit-particles">
        <use id="nt-particle-1" href="#nt-spark" transform="translate(1026 323) scale(1.1)"/>
        <use id="nt-particle-2" href="#nt-spark" transform="translate(1005 393) scale(.9)"/>
        <use id="nt-particle-3" href="#nt-spark" transform="translate(1007 434) scale(1.05)"/>
        <use id="nt-particle-4" href="#nt-spark" transform="translate(917 474) scale(1.18)"/>
        <use id="nt-particle-5" href="#nt-spark" transform="translate(780 539) scale(1.29)"/>
        <use id="nt-particle-6" href="#nt-spark" transform="translate(622 634) scale(.98)"/>
        <use id="nt-particle-7" href="#nt-spark" transform="translate(596 596) scale(.76)"/>
        <use id="nt-particle-8" href="#nt-spark" transform="translate(674 609) scale(.43)"/>
        <circle cx="976" cy="248" r="2.5" fill="#5899d2"/><circle cx="970" cy="305" r="3.3" fill="#6286ab"/><circle cx="930" cy="437" r="2.6" fill="#7ed5ff"/>
      </g>
    </g>
    <g id="nt-fx"></g>
    <rect x="67" y="49" width="1210" height="658" fill="url(#nt-vignette)" pointer-events="none"/>
  </g>
</svg>
`;

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const cubicAt = (p, t) => {
    const [x0, y0] = p.p0, [x1, y1] = p.c1, [x2, y2] = p.c2, [x3, y3] = p.p3, u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
  };
  const NS = 'http://www.w3.org/2000/svg';
  function mk(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  let queue = []; // вердикты с сервера, по одной вакансии за раз
  // Трос: якорь у окна → рука альпиниста. Вдоль этой прямой ездит вся «упряжь».
  const ROPE_AX = 795, ROPE_AY = 208, ROPE_GX = 652, ROPE_GY = 385;
  const ROPE_UX = (ROPE_GX - ROPE_AX) / Math.hypot(ROPE_GX - ROPE_AX, ROPE_GY - ROPE_AY);
  const ROPE_UY = (ROPE_GY - ROPE_AY) / Math.hypot(ROPE_GX - ROPE_AX, ROPE_GY - ROPE_AY);

  // ── Состояние стадии ───────────────────────────────────────────────────────
  let mode = 'idle';                  // idle | sending | paused
  let props = { mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null };
  let approvedCount = 0, rejectedCount = 0;
  let nextCardT = 0, jobs = [];
  let looping = false, rafId = 0, tick = 0, io = null, reducedTimer = 0, cleanup = [], E = null;
  let host = null, root = null, svg = null, fxHtml = null;

  let T = 0, last = 0, speed = 0, beaconFlash = 0, dimT = 0;
  let active = 0, climbAcc = 0, topCycle = -1, packetSeq = 0, pocketBump = 0, pocketSide = 0;
  let beam = null, tipGlow = null;
  // Сценарии по состоянию площадки (state): часы реального времени и разовые эффекты
  let throwT = -1, grap = null, grapLine = null;
  let st = '', clock = 0, chargeT = -1, drainT = -1, jumpK = 0, waveK = 0, hookK = 0, moon = 0;
  let city = [], charge = null, chargeGlow = null, moonEl = null, alarm = null, alarmAnim = null;
  let px = 0, py = 0, tpx = 0, tpy = 0;

  // Пул анимируемых элементов (заполняется в bind)
  let stars = [], constDots = [], constLines = [], orbitParticles = [], staticDots = [];
  let motes = [], packets = [], burstSparks = [], rings = [];
  let orbitReady = false, orbitPaths = {};
  let shoot = { active: false, init: false, next: 0, t0: 0, dur: 1 };

  function setT(el, v) { if (el) el.setAttribute('transform', v); }
  function setO(el, v) { if (el) el.setAttribute('opacity', v); }

  // ── bind: ссылки на элементы, пулы и настройки ─────────────────────────────
  function bind() {
    const q = id => svg.querySelector('#' + id);
    E = {
      cloudsL: q('nt-cloud-left'), cloudsR: q('nt-cloud-right'),
      stars: q('nt-stars'), constellations: q('nt-constellations'),
      constL: q('nt-constellation-left'), constR: q('nt-constellation-right'),
      shooting: q('nt-shooting-star'),
      halo: q('nt-beacon-halo'), windowLight: q('nt-window-light'),
      upperResume: q('nt-upper-resume'), lowerResume: q('nt-lower-resume'),
      orbitsBehind: q('nt-orbits-behind'), orbitsFront: q('nt-orbits-front'),
      orbitUpper: q('nt-orbit-upper'), orbitOuter: q('nt-orbit-outer'), orbitRight: q('nt-orbit-right'), orbitLow: q('nt-orbit-low'),
      orbitDiag: q('nt-orbit-diagonal'), orbitCross: q('nt-orbit-crossing'), orbitSweep: q('nt-orbit-sweep'), orbitEast: q('nt-orbit-east'),
      orbitParts: q('nt-orbit-particles'),
      climber: q('nt-climber'), raisedArm: q('nt-climber-raised-arm'), hangingArm: q('nt-climber-hanging-arm'),
      legs: q('nt-climber-legs'),
      cableSlack: q('nt-cable-slack'), cableUpper: q('nt-cable-upper'), glowSlack: q('nt-glow-slack'),
      hook: q('nt-hook'), ropeFlow: q('nt-rope-flow'),
      cableFront: q('nt-cable-front'), cableFrontDot: q('nt-cable-front-dot'),
      upperPocket: q('nt-upper-pocket'), lowerPocket: q('nt-lower-pocket'),
      spire: q('nt-spire'),
      fx: q('nt-fx')
    };

    // Звёзды: каждая мерцает в своём ритме. Групповые opacity (.57/.33) остаются сверху.
    stars = [];
    E.stars.querySelectorAll('use, circle').forEach((el, i) => {
      stars.push({ el, ph: i * 1.17 + 0.4, sp: 0.9 + (i % 5) * 0.38, base: 0.55 + (i % 3) * 0.2 });
    });

    // Созвездия: линии и точки дышат
    constDots = []; constLines = [];
    [E.constL, E.constR].forEach((g, gi) => {
      if (!g) return;
      g.querySelectorAll('circle').forEach((el, i) => {
        const raw = el.getAttribute('opacity');
        constDots.push({ el, base: raw == null ? 1 : +raw, ph: gi * 2.1 + i * 1.3, sp: 0.9 + (i % 3) * 0.5 });
      });
      g.querySelectorAll('path').forEach((el, i) => {
        constLines.push({ el, ph: gi * 1.7 + i, sp: 0.5 + gi * 0.2 });
      });
    });

    // Частицы на орбитах: каждая едет по своей кривой (координаты — через getPointAtLength).
    // Вместо <use href="#nt-spark"> с блюром подставляем лёгкую пару кругов с радиальным
    // ореолом (тот же вид, но без пересчёта blur на каждом кадре). В reduced-motion
    // оставляем оригинальные <use> из исходника.
    orbitReady = false; orbitPaths = {};
    const parts = [];
    E.orbitParts.querySelectorAll('use').forEach((u, i) => {
      if (REDUCE) { parts.push(u); return; }
      const g = mk('g', {}, null);
      mk('circle', { r: 10, fill: 'url(#nt-light)' }, g);
      mk('circle', { r: 5, fill: '#6bc8ff' }, g);
      u.parentNode.replaceChild(g, u);
      parts.push(g);
    });
    const conf = [
      { path: 'orbitDiag', phase: 0.04, dur: 9.0, dir: 1, s: 0.95 },
      { path: 'orbitDiag', phase: 0.35, dur: 9.0, dir: 1, s: 0.8 },
      { path: 'orbitDiag', phase: 0.63, dur: 9.0, dir: 1, s: 1.0 },
      { path: 'orbitDiag', phase: 0.86, dur: 9.0, dir: 1, s: 0.85 },
      { path: 'orbitOuter', phase: 0.18, dur: 8.0, dir: -1, s: 1.05 },
      { path: 'orbitCross', phase: 0.25, dur: 5.5, dir: 1, s: 0.85 },
      { path: 'orbitEast', phase: 0.3, dur: 5.0, dir: 1, s: 0.8 },
      { path: 'orbitUpper', phase: 0.4, dur: 6.0, dir: 1, s: 0.7 }
    ];
    orbitParticles = parts.map((el, i) => Object.assign({ el }, conf[i % conf.length]));
    staticDots = Array.from(E.orbitParts.querySelectorAll('circle')).map((el, i) => ({
      el, ph: i * 1.9, sp: 1.2 + i * 0.4, base: 0.55 + (i % 2) * 0.2
    }));

    // Свои слои поверх орбит (внутри SVG, #nt-fx)
    E.fx.replaceChildren();
    motes = [];
    for (let i = 0; i < 16; i++) {
      const el = mk('circle', { r: 6, fill: 'url(#nt-light)', opacity: 0 }, E.fx);
      if (i < 10) {
        motes.push({
          el, rising: false,
          x: rand(470, 1130), y: rand(330, 700),
          ph: rand(0, 6.28), sp: rand(0.3, 0.8), dx: rand(7, 18), dy: rand(5, 12),
          tw: rand(0.6, 1.5), base: rand(0.22, 0.5), sc: rand(0.35, 0.75)
        });
      } else {
        motes.push({
          el, rising: true,
          x: rand(500, 1080), y: rand(470, 705),
          ph: rand(0, 6.28), sp: rand(0.045, 0.075), sway: rand(8, 22),
          rise: rand(130, 230), base: rand(0.3, 0.6), sc: rand(0.45, 0.85)
        });
      }
    }
    packets = [];
    for (let i = 0; i < 4; i++) {
      const g = mk('g', {}, E.fx);
      g.style.display = 'none';
      mk('circle', { r: 18, fill: 'url(#nt-light)' }, g);
      mk('circle', { r: 3.2, fill: '#eafcff' }, g);
      packets.push({ el: g, active: false });
    }
    burstSparks = [];
    for (let i = 0; i < 26; i++) {
      const c = mk('circle', { r: rand(1.2, 2.6).toFixed(1), fill: i % 3 === 0 ? '#e8fbff' : '#9bd8ff', opacity: 0 }, E.fx);
      c.style.display = 'none';
      burstSparks.push({ el: c, active: false });
    }
    rings = [];
    for (let i = 0; i < 3; i++) {
      const c = mk('circle', { r: 8, fill: 'none', stroke: '#8fd6ff', 'stroke-width': 1.6, opacity: 0 }, E.fx);
      c.style.display = 'none';
      rings.push({ el: c, active: false });
    }
    shoot = { active: false, init: false, next: 0, t0: 0, dur: 1 };

    // Прожектор маяка: мягкий конус света, уходящий в ночное небо (без blur-фильтра)
    const defs = svg.querySelector('defs');
    const beamGrad = mk('linearGradient', { id: 'nt-beam-grad', x1: '1', y1: '0', x2: '0', y2: '0' }, defs);
    mk('stop', { offset: '0', 'stop-color': '#8fd4ff', 'stop-opacity': '0.42' }, beamGrad);
    mk('stop', { offset: '0.5', 'stop-color': '#4aa6ff', 'stop-opacity': '0.15' }, beamGrad);
    mk('stop', { offset: '1', 'stop-color': '#3a95ff', 'stop-opacity': '0' }, beamGrad);
    beam = mk('polygon', { id: 'nt-beam', points: '0,0 -720,-110 -720,140', fill: 'url(#nt-beam-grad)', opacity: 0 }, null);
    const towerEl = q('nt-tower');
    if (towerEl && towerEl.parentNode) towerEl.parentNode.insertBefore(beam, towerEl);

    // Окна домов: зажигаются, когда по ним прошёл луч маяка (поиск вакансий в городе)
    city = [];
    const cityG = mk('g', { id: 'li-city' }, q('nt-skyline'));
    const win = (d) => {
      const el = mk('path', { d, fill: '#ffd27a', opacity: 0 }, cityG);
      return el;
    };
    const addWin = (x, y, d) => {
      const el = win(d);
      city.push({ el, ang: Math.atan2(y - 229, x - 802) * 180 / Math.PI, op: 0, lit: -1e9, kill: -1 });
    };
    [578, 598, 618, 638].forEach((y0, r) => [379, 391, 404, 416].forEach((x, c) => {
      if (r === 3 && c > 1) return;
      const y = y0 + 3 * c;
      addWin(x, y, 'm' + x + ' ' + y + ' 7 2v12l-7-2Z');
    }));
    for (let y = 532; y <= 672; y += 20) [189, 202, 215].forEach(x => addWin(x, y, 'M' + x + ' ' + y + 'h6v9h-6Z'));
    for (let y = 568; y <= 688; y += 20) [1068, 1081, 1094, 1107].forEach(x => addWin(x, y, 'M' + x + ' ' + y + 'h6v9h-6Z'));
    for (let y = 604; y <= 684; y += 20) [1152, 1166, 1180, 1194, 1238, 1252].forEach(x => addWin(x, y, 'M' + x + ' ' + y + 'h7v10h-7Z'));

    // Заряд по тросу: на старте бежит от руки к окну, на паузе стекает обратно
    const cab = q('nt-cable');
    chargeGlow = mk('path', { d: 'M652 385 795 208', stroke: '#7fd6ff', 'stroke-width': 12, 'stroke-linecap': 'round', opacity: 0, 'stroke-dasharray': '46 400' }, cab);
    charge = mk('path', { d: 'M652 385 795 208', stroke: '#f1fcff', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0, 'stroke-dasharray': '34 400' }, cab);
    // крюк-кошка для броска на старте и свободный трос за ним
    E.cable = q('nt-cable-upper');
    grapLine = mk('path', { d: 'M652 385', fill: 'none', stroke: '#8fdcff', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0 }, cab);
    grap = mk('g', { style: 'display:none' }, cab);
    mk('circle', { r: 4, fill: '#dff6ff' }, grap);
    mk('path', { d: 'M0 0v-14M0-4c-9 0-12-7-11-12M0-4c9 0 12-7 11-12M0 0c0 9-7 13-12 11M0 0c0 9 7 13 12 11', fill: 'none', stroke: '#bfeaff', 'stroke-width': 2.6, 'stroke-linecap': 'round' }, grap);

    // Луна для ожидания: выходит, когда площадка ждёт своего хода
    moonEl = mk('g', { id: 'li-moon', opacity: 0 }, null);
    q('nt-clouds').parentNode.insertBefore(moonEl, q('nt-clouds'));
    mk('circle', { cx: 955, cy: 96, r: 48, fill: 'url(#nt-light)', opacity: 0.55 }, moonEl);
    mk('circle', { cx: 955, cy: 96, r: 24, fill: '#dfeaf7' }, moonEl);
    mk('circle', { cx: 965, cy: 89, r: 21, fill: '#15243b' }, moonEl);

    // Тревога: маяк мигает янтарным, пока площадка просит проверку или упала
    alarm = mk('path', { d: 'm779 264 2-46q1-22 21-30 19-6 19 17l-1 47Z', fill: '#ffb347', opacity: 0 }, q('nt-lantern'));
    // Маячок на шпиле
    tipGlow = mk('g', { id: 'nt-tip-glow', opacity: 0.5 }, E.fx);
    mk('circle', { r: 11, fill: 'url(#nt-light)' }, tipGlow);
    mk('circle', { r: 2.4, fill: '#e8f7ff' }, tipGlow);
    if (E.spire || q('nt-spire')) setT(tipGlow, 'translate(831 82)');

    T = 0; last = 0; beaconFlash = 0; dimT = 0; active = 0; climbAcc = 0;
    topCycle = -1; packetSeq = 0; pocketBump = 0; pocketSide = 0;
    px = 0; py = 0; tpx = 0; tpy = 0;
    nextCardT = 0; jobs = [];
  }

  // ── Анимации слоёв ─────────────────────────────────────────────────────────
  function updateStars() {
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const tw = 0.5 + 0.5 * Math.sin(T * s.sp + s.ph);
      s.el.setAttribute('opacity', (s.base * (0.28 + 0.72 * tw * tw)).toFixed(3));
    }
  }
  function updateConstellations() {
    for (let i = 0; i < constDots.length; i++) {
      const d = constDots[i];
      const tw = 0.5 + 0.5 * Math.sin(T * d.sp + d.ph);
      d.el.setAttribute('opacity', (d.base * (0.45 + 0.55 * tw)).toFixed(3));
    }
    for (let i = 0; i < constLines.length; i++) {
      const l = constLines[i];
      l.el.setAttribute('stroke-opacity', (0.16 + 0.16 * (0.5 + 0.5 * Math.sin(T * l.sp + l.ph))).toFixed(3));
    }
  }
  function updateClouds() {
    const lx = Math.sin(T * 0.07) * 6 + px * 2 - 2;
    const ly = Math.sin(T * 0.05 + 1) * 1.6;
    const rx = -Math.sin(T * 0.065 + 1) * 7 + px * 2 + 2;
    const ry = Math.sin(T * 0.045 + 2) * 1.6;
    setT(E.cloudsL, 'translate(' + lx.toFixed(2) + ' ' + ly.toFixed(2) + ')');
    setT(E.cloudsR, 'translate(' + rx.toFixed(2) + ' ' + ry.toFixed(2) + ')');
    setT(E.stars, 'translate(' + (px * 3).toFixed(2) + ' ' + (py * 2).toFixed(2) + ')');
    setT(E.constellations, 'translate(' + (px * 4.5).toFixed(2) + ' ' + (py * 3).toFixed(2) + ')');
  }

  function updateOrbits() {
    if (E.orbitUpper) E.orbitUpper.setAttribute('stroke-dashoffset', (-(T * 7 % 5)).toFixed(2));
    if (E.orbitRight) E.orbitRight.setAttribute('stroke-dashoffset', (-(T * 8 % 5) + 1).toFixed(2));
    if (E.orbitLow) E.orbitLow.setAttribute('stroke-dashoffset', (-(T * 7 % 5) + 2).toFixed(2));
    if (E.orbitSweep) E.orbitSweep.setAttribute('stroke-dashoffset', (-(T * 8 % 5)).toFixed(2));
    setO(E.orbitsBehind, (0.54 + 0.18 * (0.5 + 0.5 * Math.sin(T * 0.7))).toFixed(3));
    setO(E.orbitsFront, (0.8 + 0.18 * (0.5 + 0.5 * Math.sin(T * 0.85 + 1))).toFixed(3));
    for (let i = 0; i < staticDots.length; i++) {
      const d = staticDots[i];
      setO(d.el, (d.base * (0.5 + 0.5 * Math.sin(T * d.sp + d.ph))).toFixed(3));
    }
  }

  function initOrbits() {
    const map = {
      orbitDiag: E.orbitDiag, orbitOuter: E.orbitOuter, orbitCross: E.orbitCross,
      orbitEast: E.orbitEast, orbitUpper: E.orbitUpper, orbitRight: E.orbitRight
    };
    let ok = false;
    for (const k in map) {
      const p = map[k];
      if (!p) continue;
      let len = 0;
      try { len = p.getTotalLength(); } catch (e) { len = 0; }
      if (len > 1) { orbitPaths[k] = { el: p, len }; ok = true; }
    }
    if (!ok) return false;
    orbitReady = true;
    return true;
  }
  function updateOrbitParticles() {
    if (!orbitReady && !initOrbits()) return;
    for (let i = 0; i < orbitParticles.length; i++) {
      const o = orbitParticles[i];
      const path = orbitPaths[o.path];
      if (!path) continue;
      let p = (T / o.dur + o.phase) % 1;
      if (p < 0) p += 1;
      const tt = o.dir > 0 ? p : 1 - p;
      let pt;
      try { pt = path.el.getPointAtLength(tt * path.len); } catch (e) { continue; }
      const fade = Math.pow(Math.max(0, Math.sin(Math.PI * p)), 0.6);
      const sc = o.s * (0.82 + 0.22 * Math.sin(T * 3.1 + o.phase * 6.28));
      setT(o.el, 'translate(' + pt.x.toFixed(1) + ' ' + pt.y.toFixed(1) + ') scale(' + Math.max(0.1, sc).toFixed(2) + ')');
      setO(o.el, (0.2 + 0.8 * fade).toFixed(2));
    }
  }

  function updateTower(dt) {
    const pulse = 0.5 + 0.5 * Math.sin(T * 1.15);
    const dim = 1 - 0.3 * dimT;
    const awake = 0.72 + 0.28 * active;
    const ho = (0.68 + 0.18 * pulse + 0.32 * beaconFlash) * dim * awake;
    setO(E.halo, Math.max(0, ho).toFixed(3));
    const hs = 0.95 + 0.06 * pulse + 0.14 * beaconFlash + 0.04 * active;
    setT(E.halo, 'translate(802 229) scale(' + hs.toFixed(3) + ') translate(-802 -229)');

    const flick = 0.5 + 0.5 * Math.sin(T * (2.7 + 1.4 * active) + Math.sin(T * 7.1) * 0.3);
    setO(E.windowLight, Math.min(1, (0.82 + 0.18 * flick + 0.2 * beaconFlash) * dim * awake).toFixed(3));
    const ws = 0.985 + 0.025 * flick + 0.07 * beaconFlash;
    setT(E.windowLight, 'translate(802 232) scale(' + ws.toFixed(3) + ') translate(-802 -232)');

    // Луч прожектора медленно обшаривает ночное небо, когда идёт подъём
    if (beam) {
      const ang = -((T * 26) % 360); // маяк: оборот за ~14 с хода, луч сначала идёт вниз на город
      const tip = ang + 180;
      for (let i = 0; i < city.length; i++) {
        const w = city[i];
        let d = ((tip - w.ang) % 360 + 540) % 360 - 180;
        if (active > 0.5 && st === 'run' && Math.abs(d) < 2.2 && w.kill < 0) w.lit = clock;
      }
      const bo = active * (0.66 + 0.16 * Math.sin(T * 1.7)) * dim;
      setT(beam, 'translate(802 229) rotate(' + ang.toFixed(2) + ') scale(' + (0.86 + 0.14 * active + 0.03 * pulse).toFixed(3) + ' 1)');
      setO(beam, Math.max(0, bo).toFixed(3));
    }
    // Маячок на шпиле
    if (tipGlow) {
      const tp = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(T * 2.3 + 1), 2);
      setO(tipGlow, Math.min(1, tp * (0.55 + 0.45 * active) + 0.3 * beaconFlash).toFixed(3));
      setT(tipGlow, 'translate(831 82) scale(' + (0.9 + 0.25 * tp + 0.35 * beaconFlash).toFixed(3) + ')');
    }

    // Листы резюме в карманах чуть колышутся, а при отправке сигнала подпрыгивают
    pocketBump *= Math.exp(-dt * 6.5);
    const ur = Math.sin(T * 0.85 + 0.5) * 0.8;
    const uy = Math.sin(T * 1.1 + 1) * 1.4 - (pocketSide === 0 ? 4 * pocketBump : 0);
    setT(E.upperResume, 'translate(0 ' + uy.toFixed(2) + ') rotate(' + (ur + (pocketSide === 0 ? -1.8 * pocketBump : 0)).toFixed(2) + ' 751 314)');
    const lr = Math.sin(T * 0.75 + 2.1) * 0.7;
    const ly = Math.sin(T * 0.95 + 0.3) * 1.5 - (pocketSide === 1 ? 4 * pocketBump : 0);
    setT(E.lowerResume, 'translate(0 ' + ly.toFixed(2) + ') rotate(' + (lr + (pocketSide === 1 ? -1.8 * pocketBump : 0)).toFixed(2) + ' 752 472)');
    if (E.upperPocket) setT(E.upperPocket, 'translate(0 ' + (pocketSide === 0 ? -1.8 * pocketBump : 0).toFixed(2) + ')');
    if (E.lowerPocket) setT(E.lowerPocket, 'translate(0 ' + (pocketSide === 1 ? -1.8 * pocketBump : 0).toFixed(2) + ')');

    beaconFlash *= Math.exp(-dt * 4.2);
    dimT *= Math.exp(-dt * 4.5);
  }

  // Разовые сцены по состоянию — в реальном времени, даже когда подъём стоит
  function updateScenes(dt) {
    // окна города: луч зажёг — горит ~8 с; отсев гасит одно окно с миганием
    for (let i = 0; i < city.length; i++) {
      const w = city[i];
      let target = clock - w.lit < 8 && st === 'run' ? 0.85 : 0;
      if (w.kill >= 0) {
        const k = clock - w.kill;
        target = k < 0.5 ? (Math.sin(k * 40) > 0 ? 0.9 : 0.15) : 0;
        if (k >= 0.5) { w.kill = -1; w.lit = -1e9; }
      }
      const next = w.kill >= 0 ? target : w.op + (target - w.op) * Math.min(1, dt * (target > w.op ? 9 : 1.6));
      if (Math.abs(next - w.op) > 0.004 || (next === 0 && w.op !== 0)) { w.op = next < 0.004 ? 0 : next; setO(w.el, w.op.toFixed(3)); }
    }
    // заряд по тросу (длина троса ~227)
    const runCharge = (t0, up) => {
      const k = (clock - t0) / 0.9;
      if (k >= 1) return false;
      const e = k * k * (3 - 2 * k);
      const off = up ? 34 - e * 261 : -227 + e * 261;
      charge.setAttribute('stroke-dashoffset', off.toFixed(1));
      chargeGlow.setAttribute('stroke-dashoffset', (off + 6).toFixed(1));
      const o = Math.sin(Math.PI * Math.min(1, k * 1.1));
      setO(charge, (0.95 * o).toFixed(3)); setO(chargeGlow, (0.45 * o).toFixed(3));
      return true;
    };
    // бросок крюка-кошки: летит дугой от руки к вершине и цепляется
    if (throwT >= 0 && grap) {
      const k = (clock - throwT) / 0.75, up = E.cable;
      if (k >= 1) {
        throwT = -1; grap.style.display = 'none'; setO(grapLine, 0);
        if (up) up.style.opacity = ''; if (E.ropeFlow) E.ropeFlow.style.opacity = '';
        burstAt(795, 208, 14); hookK = 1; waveK = 0.6;
      } else {
        const e = 1 - Math.pow(1 - k, 2), u = 1 - e;
        const x = u * u * 652 + 2 * u * e * 668 + e * e * 795, y = u * u * 385 + 2 * u * e * 120 + e * e * 208;
        grap.style.display = '';
        setT(grap, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + (k * 540).toFixed(0) + ')');
        grapLine.setAttribute('d', 'M652 385Q' + (652 + (x - 652) * 0.4).toFixed(1) + ' ' + (385 + (y - 385) * 0.4 + 40 * (1 - k)).toFixed(1) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1));
        setO(grapLine, 0.9);
        if (up) up.style.opacity = '0'; if (E.ropeFlow) E.ropeFlow.style.opacity = '0'; // трос ещё не натянут
      }
    }
    if (chargeT >= 0 && clock < chargeT) { /* ждёт, пока крюк зацепится */ }
    else if (chargeT >= 0 && !runCharge(chargeT, true)) {
      chargeT = -1; setO(charge, 0); setO(chargeGlow, 0);
      beaconFlash = 1; burstAt(802, 233, 12);
    }
    if (drainT >= 0 && !runCharge(drainT, false)) { drainT = -1; setO(charge, 0); setO(chargeGlow, 0); }
    // луна
    const mt = st === 'sleep' ? 1 : 0;
    if (Math.abs(mt - moon) > 0.002) {
      moon += (mt - moon) * Math.min(1, dt * 1.6);
      if (Math.abs(mt - moon) <= 0.002) moon = mt;
      setO(moonEl, moon.toFixed(3));
      setT(moonEl, 'translate(0 ' + (26 * (1 - moon)).toFixed(1) + ')');
    }
    jumpK = Math.max(0, jumpK - dt * 1.1); // рывок длится ~0.9 с: вверх и мягко назад
    waveK *= Math.exp(-dt * 3.8); if (waveK < 0.005) waveK = 0;
    hookK *= Math.exp(-dt * 5); if (hookK < 0.005) hookK = 0;
  }
  function scenesBusy() {
    return throwT >= 0 || chargeT >= 0 || drainT >= 0 || jumpK > 0 || waveK > 0 || hookK > 0 ||
      Math.abs((st === 'sleep' ? 1 : 0) - moon) > 0.002 ||
      city.some(w => w.op > 0 || w.kill >= 0) ||
      packets.some(p => p.active) || burstSparks.some(b => b.active) || rings.some(r => r.active);
  }

  function updateClimber(dt) {
    // Полный цикл подъёма: карабкается вверх по тросу → передышка у окна
    // (маяк вспыхивает) → спускается ниже → снова вверх, пока идёт отправка.
    let pull = 2 + Math.sin(T * 1.2) * 2.2;
    let climbing = false, atTop = false;
    if (mode === 'sending' && speed > 0.05) {
      climbAcc += dt * Math.min(1, speed);
    }
    if (climbAcc > 0.001) {
      const CYC = 7.4;
      const cyc = climbAcc % CYC;
      const idx = Math.floor(climbAcc / CYC);
      if (cyc < 3.6) {
        const t = cyc / 3.6;
        pull = 2 + 64 * (t * t * (3 - 2 * t));
        climbing = true;
      } else if (cyc < 4.65) {
        pull = 66;
        atTop = true;
        if (topCycle !== idx) {
          topCycle = idx;
          beaconFlash = Math.max(beaconFlash, 0.85);
          burstAt(802, 233, 5);
        }
      } else if (cyc < 6.55) {
        const t = (cyc - 4.65) / 1.9;
        pull = 66 - 64 * (t * t * (3 - 2 * t));
        climbing = true;
      } else {
        pull = 2;
      }
    }
    if (st === 'limit') { pull = 118; climbing = false; } // лимит — альпинист у самого окна
    pull = Math.min(120, pull + 34 * Math.sin(Math.PI * Math.min(1, (1 - jumpK) * 1.6)) * (jumpK > 0 ? 1 : 0));    // рывок на отклик
    const shake = Math.sin(clock * 46) * 5 * waveK; // трос вздрагивает на отсев
    const tx = -ROPE_UX * pull + shake;        // к якорю: вверх-вправо вдоль троса
    const ty = -ROPE_UY * pull;
    const tr = 'translate(' + tx.toFixed(2) + ' ' + ty.toFixed(2) + ')';
    setT(E.climber, tr);
    setT(E.cableSlack, tr);
    setT(E.glowSlack, tr);
    setT(E.cableFront, tr);
    setT(E.cableFrontDot, tr);
    const cyc2 = climbing ? climbAcc * 6.4 : T * 1.7;
    const hookSway = Math.sin(T * 1.15 + 0.5) * (climbing ? 6.0 : 4.0);
    setT(E.hook, tr + ' rotate(' + (hookSway - 24 * hookK * Math.cos(clock * 30)).toFixed(2) + ' 515 529)');
    // Рука на тросе почти не отрывается от точки хвата: амплитуда маленькая,
    // плечо вращения спрятано внутри силуэта, поэтому силуэт не рвётся.
    const armWave = climbing ? Math.sin(cyc2) * 2.0 : Math.sin(cyc2 * 0.8) * 1.0;
    const topReach = atTop ? -1.8 + Math.sin(T * 7.5) * 0.9 : 0;
    setT(E.raisedArm, 'rotate(' + (armWave + topReach).toFixed(2) + ' 592 426)');
    setT(E.hangingArm, 'rotate(' + (Math.sin(cyc2 + 1.1) * (climbing ? 4.2 : 2.2)).toFixed(2) + ' 564 438)');
    setT(E.legs, 'rotate(' + (Math.sin(cyc2 + 0.9) * (climbing ? 3.4 : 1.6)).toFixed(2) + ' 602 483)');
    if (E.ropeFlow) {
      E.ropeFlow.setAttribute('stroke-dashoffset', (-((climbAcc * 42 + T * 12) % 32)).toFixed(1));
      E.ropeFlow.setAttribute('opacity', (0.26 + 0.24 * (0.5 + 0.5 * Math.sin(T * 2.1)) + 0.2 * active).toFixed(2));
    }
  }

  function updateMotes() {
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      let x, y, op, sc;
      if (!m.rising) {
        x = m.x + Math.sin(T * m.sp + m.ph) * m.dx;
        y = m.y + Math.cos(T * m.sp * 0.8 + m.ph * 1.3) * m.dy;
        op = m.base * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(T * m.tw + m.ph)));
        sc = m.sc * (0.85 + 0.2 * Math.sin(T * m.sp + m.ph * 2));
      } else {
        const p = ((T * m.sp + m.ph / 6.28) % 1 + 1) % 1;
        x = m.x + Math.sin(p * 6.28 + m.ph) * m.sway;
        y = m.y - p * m.rise;
        op = Math.sin(Math.PI * p) * m.base;
        sc = m.sc * (0.55 + p * 0.6);
      }
      setT(m.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') scale(' + Math.max(0.05, sc).toFixed(2) + ')');
      setO(m.el, Math.max(0, op).toFixed(3));
    }
  }

  function spawnPacket() {
    let p = null;
    for (let k = 0; k < packets.length; k++) if (!packets[k].active) { p = packets[k]; break; }
    if (!p) return;
    // Сигнал стартует от резюме в кармане башни и по дуге взлетает к маяку
    const side = packetSeq++ % 2;
    pocketSide = side;
    pocketBump = 1;
    const sx = side === 0 ? 752 : 744, sy = side === 0 ? 305 : 475;
    p.active = true;
    p.t0 = T;
    p.dur = 1.15;
    p.p0 = [sx, sy];
    p.c1 = [sx + 48, sy - 92];
    p.c2 = [724, 286];
    p.p3 = [802, 234];
    p.el.style.display = '';
    burstAt(sx, sy, 4);
  }
  function updatePackets() {
    for (let k = 0; k < packets.length; k++) {
      const p = packets[k];
      if (!p.active) continue;
      const t = (T - p.t0) / p.dur;
      if (t >= 1) {
        p.active = false;
        p.el.style.display = 'none';
        burstAt(802, 233, 10);
        beaconFlash = 1;
        continue;
      }
      const q = cubicAt(p, t);
      const sc = 0.7 + 0.55 * t;
      const op = Math.min(1, t / 0.15) * (t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1);
      setT(p.el, 'translate(' + q[0].toFixed(1) + ' ' + q[1].toFixed(1) + ') scale(' + sc.toFixed(2) + ')');
      setO(p.el, op.toFixed(2));
    }
  }

  function burstAt(x, y, n) {
    let ring = null;
    for (let k = 0; k < rings.length; k++) if (!rings[k].active) { ring = rings[k]; break; }
    if (ring) {
      ring.active = true; ring.age = 0; ring.life = 0.75;
      ring.el.setAttribute('cx', x); ring.el.setAttribute('cy', y);
      ring.el.style.display = '';
    }
    for (let j = 0; j < n; j++) {
      let s = null;
      for (let k = 0; k < burstSparks.length; k++) if (!burstSparks[k].active) { s = burstSparks[k]; break; }
      if (!s) break;
      const a = rand(-Math.PI, Math.PI), sp = rand(35, 150);
      s.active = true;
      s.x = x + rand(-6, 6); s.y = y + rand(-6, 6);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 28;
      s.age = 0; s.life = rand(0.4, 0.85);
      s.el.style.display = '';
    }
  }
  function updateBursts(dt) {
    for (let k = 0; k < rings.length; k++) {
      const r = rings[k];
      if (!r.active) continue;
      r.age += dt;
      const p = r.age / r.life;
      if (p >= 1) { r.active = false; r.el.style.display = 'none'; continue; }
      const e = 1 - Math.pow(1 - p, 2.2);
      r.el.setAttribute('r', (8 + 54 * e).toFixed(1));
      setO(r.el, ((1 - p) * 0.62).toFixed(3));
    }
    for (let k = 0; k < burstSparks.length; k++) {
      const s = burstSparks[k];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 90 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      setT(s.el, 'translate(' + s.x.toFixed(1) + ' ' + s.y.toFixed(1) + ')');
      setO(s.el, Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
  }

  function updateShootingStar() {
    if (!shoot.init) {
      shoot.init = true;
      shoot.next = rand(2.2, 5.5);
      setO(E.shooting, 0);
    }
    if (shoot.active) {
      const p = (T - shoot.t0) / shoot.dur;
      if (p >= 1) {
        shoot.active = false;
        setO(E.shooting, 0);
        shoot.next = T + rand(6.5, 11);
      } else {
        const ox = lerp(85, -85, p), oy = lerp(-45, 45, p);
        setT(E.shooting, 'translate(' + ox.toFixed(1) + ' ' + oy.toFixed(1) + ')');
        setO(E.shooting, (Math.sin(Math.PI * p) * 0.85).toFixed(2));
      }
    } else if (T >= shoot.next) {
      shoot.active = true;
      shoot.t0 = T;
      shoot.dur = rand(0.85, 1.1);
    }
  }

  // ── Вакансии: каждые intervalMs — одобрена (70%) или отсеяна (30%) ─────────
  function chip(text) {
    if (!fxHtml) return;
    const c = document.createElement('span');
    c.className = 'li-why';
    c.textContent = '✕ ' + text;
    fxHtml.append(c);
    setTimeout(() => c.remove(), 1700);
  }
  function updateJobs() {
    if (queue.length && T >= nextCardT) {
      jobs.push({ t0: T, approved: queue.shift(), decided: false, done: false, dueAt: 0 });
      nextCardT = T + 1.8;
    }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const age = T - job.t0;
      if (!job.decided && age >= 0.9) {
        job.decided = true;
        if (job.approved) {
          jumpK = 1;
          if (!REDUCE) spawnPacket();
          job.dueAt = T + 1.35;
        } else {
          dimT = 1; waveK = 1;
          const lit = city.filter(w => w.op > 0.3 && w.kill < 0);
          const w = lit.length ? lit[(Math.random() * lit.length) | 0] : city[(Math.random() * city.length) | 0];
          // гаснет целый столбик окон этого дома — с красным миганием
          if (w) city.filter(v => Math.abs(v.ang - w.ang) < 1.6).forEach(v => {
            v.kill = clock; v.el.setAttribute('fill', '#ff7a5c');
            setTimeout(() => v.el.setAttribute('fill', '#ffd27a'), 650);
          });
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
    updateJobs();
    updateClimber(dt);
    updateOrbitParticles();
    updateTower(dt);
    updatePackets();
    updateBursts(dt);
    updateShootingStar();
    px += (tpx - px) * Math.min(1, dt * 4);
    py += (tpy - py) * Math.min(1, dt * 4);
    if (every2) {
      updateClouds();
      updateOrbits();
      updateMotes();
    }
    if (every4) {
      updateStars();
      updateConstellations();
    }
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
    const actTarget = mode === 'sending' || busy ? 1 : 0;
    if (actTarget > active) active += (actTarget - active) * Math.min(1, dt * 2.6);
    else active += (actTarget - active) * Math.min(1, dt * 3.6);
    if (actTarget && active > 0.997) active = 1;
    if (!actTarget && active < 0.002) active = 0;
    T += dt * speed;
    clock += dt;
    update(dt);
    updateScenes(dt);
    if (!target && speed === 0 && active === 0 && !scenesBusy()) { stopLoop(); return; } // неактивна — сцена стоит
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
    if (!E || s === prev) return;
    if (animate && !REDUCE) {
      if (s === 'run') { throwT = clock; chargeT = clock + 0.8; hookK = 1; drainT = -1; } // сначала бросок крюка, потом заряд по тросу
      else if (prev === 'run') { drainT = clock; chargeT = -1; }
    }
    const warn = s === 'error' || s === 'blocked';
    if (warn && !alarmAnim && !REDUCE) alarmAnim = alarm.animate([{ opacity: 0 }, { opacity: 0.85 }, { opacity: 0 }], { duration: 1400, iterations: Infinity });
    if (!warn && alarmAnim) { alarmAnim.cancel(); alarmAnim = null; }
    if (REDUCE) setO(moonEl, s === 'sleep' ? 1 : 0);
    wake();
  }

  function info(d) {
    if (!E || !d) return;
    const q = id => svg.querySelector('#' + id);
    // этажи башни: окно за отклик снизу вверх, вершина — дневной лимит
    const fl = q('li-floors'), n = Math.max(1, Math.min(12, d.limit || 12));
    const lit = d.limit ? Math.min(n, Math.round(d.sent / d.limit * n)) : Math.min(n, d.sent || 0);
    if (fl.dataset.n !== String(n)) {
      fl.textContent = ''; fl.dataset.n = n;
      const top = 326, bot = 584, step = (bot - top) / n;
      for (let i = 0; i < n; i++) {
        const y = bot - (i + 1) * step + 2, h = step - 4;
        const glow = mk('rect', { x: 846, y: y - 4, width: 23, height: h + 8, rx: 5, fill: '#ffc861', opacity: 0 }, fl);
        const win = mk('rect', { x: 852, y, width: 11, height: h, rx: 2, fill: '#16283d', stroke: '#2f4a66', 'stroke-width': 1 }, fl);
        win.glow = glow; win.cy = y + h / 2;
      }
    }
    const wins = Array.from(fl.querySelectorAll('rect[stroke]'));
    let fresh = -1;
    wins.forEach((r, i) => {
      const on = i < lit, was = r.dataset.on === '1';
      r.setAttribute('fill', on ? '#ffd27a' : '#16283d');
      r.setAttribute('stroke', on ? '#fff1c2' : '#2f4a66');
      setO(r.glow, on ? (i === n - 1 ? 0.55 : 0.28) : 0);
      r.dataset.on = on ? '1' : '0';
      if (on && !was && fl.dataset.ready) fresh = i;
    });
    // новый отклик: огонёк поднимается по прорези, как лифт, и зажигает свой этаж
    if (fresh >= 0 && !REDUCE) {
      const r = wins[fresh], dot = mk('circle', { cx: 857.5, cy: 590, r: 6, fill: '#fff4cf' }, fl);
      dot.animate([{ transform: 'translate(0, 0)', opacity: 1 }, { transform: `translate(0, ${(r.cy - 590).toFixed(1)}px)`, opacity: 1 }, { transform: `translate(0, ${(r.cy - 590).toFixed(1)}px)`, opacity: 0 }],
        { duration: 900, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => dot.remove();
      r.animate([{ fill: '#16283d' }, { fill: '#16283d', offset: 0.7 }, { fill: '#fffbe8' }, { fill: '#ffd27a' }], { duration: 1200 });
      r.glow.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 0.9 }, { opacity: r.glow.getAttribute('opacity') }], { duration: 1300 });
    }
    fl.dataset.ready = '1';
    svgWrap(q('li-say'), d.say, 7, 17);
    svgWrap(q('li-hint'), d.hint, 11, 11);
    q('li-say').setAttribute('fill', d.warn ? '#ffc061' : '#9fd0ff');
    q('li-hint').setAttribute('fill', d.warn ? '#ffd79a' : '#7fa7cc');
  }
  function verdicts(ok, cut) {
    const add = [];
    for (let i = 0; i < Math.min(ok, 4); i++) add.push(true);
    for (let i = 0; i < Math.min(cut, 3); i++) add.push(false);
    queue = queue.concat(add).slice(-6);
    if (!jobs.length && nextCardT < T) nextCardT = T;
    wake();
  }

  // ── Публичный API (как у прежних стадий) ───────────────────────────────────
  function unmount() {
    stopLoop();
    if (io) { io.disconnect(); io = null; }
    cleanup.forEach(fn => { try { fn(); } catch (e) {} });
    cleanup = [];
    if (reducedTimer) { clearInterval(reducedTimer); reducedTimer = 0; }
    if (alarmAnim) { alarmAnim.cancel(); alarmAnim = null; }
    E = null; svg = null; fxHtml = null; host = null; root = null;
  }

  function mount(el, p) {
    if (!el) return;
    unmount();
    props = Object.assign({ mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null }, p || {});
    mode = props.mode === 'sending' || props.mode === 'paused' ? props.mode : 'idle';
    approvedCount = 0; rejectedCount = 0;

    el.innerHTML = SVG + '<div class="li-fx" aria-hidden="true"></div>';
    root = el;
    svg = el.querySelector('svg.li-svg');
    fxHtml = el.querySelector('.li-fx');
    host = el.closest('.linkedin-card') || el;
    bind();

    speed = mode === 'sending' ? 1 : 0;
    queue = []; jobs = []; nextCardT = 0;
    throwT = -1; st = ''; clock = 0; chargeT = -1; drainT = -1; jumpK = 0; waveK = 0; hookK = 0; moon = 0;
    const fit = () => svg && svg.setAttribute('viewBox', host.clientWidth / Math.max(1, host.clientHeight) < 1.3 ? '430 49 660 658' : '67 49 1210 658');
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
      // Статичный кадр исходника; счётчики идут без анимации.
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
    props = Object.assign({}, props, p);
    if (p.mode !== undefined) setMode(p.mode);
  }

  window.LinkedInTowerStage = { mount, update: updateProps, info, verdicts, state, unmount };
})();
