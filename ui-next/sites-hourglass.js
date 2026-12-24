// Сцена «Золотые песочные часы» для карточки «Сайты компаний» (заглушка).
// Графика — готовый SVG (golden-hourglass.svg): карточки-анкеты входят в верхнюю
// воронку часов, песок течёт вниз, светящиеся конверты падают в сундук.
// Оживляем слои без библиотек:
//   — песок в струе течёт (бегущий пунктир), верхняя и нижняя насыпи дышат;
//   — шестерни вращаются, карточки в верхнем лотке въезжают и тают (clip-path);
//   — фоновые карточки и листы парят, конверты-результаты покачиваются по краям,
//     конверты внутри часов кружатся и падают к сундуку, крышка сундука приподнимается;
//   — звёзды, искры и созвездия мерцают, атмосферное свечение пульсирует;
//   — песок течёт, пока агент правда работает; конверт падает в сундук только
//     когда на сервере выросло число отправленных писем — verdicts(ok);
//   — пока агент ищет, карточки сайтов по одной въезжают в верхний лоток;
//   — пришёл ответ компании — replies(n): из сундука вверх вылетает
//     светящийся конверт, надпись «ОТВЕТИЛИ» вспыхивает;
//   — цифры выбиты на постаменте — info(): писем ушло и сколько ответили.
//     Агент стоит — сцена стоит.
//
// Наружу: window.SitesHourglassStage = { mount, update, info, verdicts, replies, unmount }.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="si-svg" viewBox="42 42 1260 672" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Золотые песочные часы</title>
  <desc>Карточки входят в золотые часы, а светящиеся конверты падают в сундук.</desc>
  <defs>
    <clipPath id="hg-frame"><rect x="42" y="42" width="1260" height="672" rx="0"/></clipPath>
    <radialGradient id="hg-margin"><stop stop-color="#263038"/><stop offset="1" stop-color="#0f1820"/></radialGradient>
    <radialGradient id="hg-room" cx=".5" cy=".55" r=".52"><stop stop-color="#52432f"/><stop offset=".37" stop-color="#352e28"/><stop offset=".66" stop-color="#14202a"/><stop offset="1" stop-color="#0b1420"/></radialGradient>
    <radialGradient id="hg-amber"><stop stop-color="#ffd477" stop-opacity=".60"/><stop offset=".47" stop-color="#e79335" stop-opacity=".26"/><stop offset="1" stop-color="#ffbd59" stop-opacity="0"/></radialGradient>
    <radialGradient id="hg-speck"><stop stop-color="#fff1be"/><stop offset=".25" stop-color="#ffe3a1"/><stop offset="1" stop-color="#ffc25b" stop-opacity="0"/></radialGradient>
    <linearGradient id="hg-brass"><stop stop-color="#654124"/><stop offset=".19" stop-color="#bd8645"/><stop offset=".35" stop-color="#efbf66"/><stop offset=".51" stop-color="#a46e36"/><stop offset=".76" stop-color="#714522"/><stop offset="1" stop-color="#492c1b"/></linearGradient>
    <linearGradient id="hg-metal-edge" x2="0" y2="1"><stop stop-color="#ffe7a0"/><stop offset=".21" stop-color="#daa557"/><stop offset=".58" stop-color="#8f5f32"/><stop offset="1" stop-color="#5f3c23"/></linearGradient>
    <linearGradient id="hg-pillar"><stop stop-color="#684121"/><stop offset=".2" stop-color="#9b672f"/><stop offset=".43" stop-color="#e7b569"/><stop offset=".58" stop-color="#ffd998"/><stop offset=".76" stop-color="#996431"/><stop offset="1" stop-color="#4d2b1a"/></linearGradient>
    <linearGradient id="hg-glass"><stop stop-color="#f9e3ae" stop-opacity=".40"/><stop offset=".24" stop-color="#fff5d5" stop-opacity=".10"/><stop offset=".50" stop-color="#f9c26e" stop-opacity=".07"/><stop offset=".71" stop-color="#fbce82" stop-opacity=".26"/><stop offset="1" stop-color="#fff5d5" stop-opacity=".43"/></linearGradient>
    <linearGradient id="hg-sand" x2=".2" y2="1"><stop stop-color="#e8b85a"/><stop offset=".37" stop-color="#ffd77a"/><stop offset=".65" stop-color="#ca8e37"/><stop offset="1" stop-color="#ffe3a3"/></linearGradient>
    <linearGradient id="hg-paper" x2=".26" y2="1"><stop stop-color="#fff1d0"/><stop offset=".55" stop-color="#e6d0a8"/><stop offset="1" stop-color="#b79567"/></linearGradient>
    <linearGradient id="hg-envelope" x2=".38" y2="1"><stop stop-color="#fff3b8"/><stop offset=".51" stop-color="#ffdd85"/><stop offset="1" stop-color="#d19a47"/></linearGradient>
    <linearGradient id="hg-stone" x2=".5" y2="1"><stop stop-color="#77604a"/><stop offset=".5" stop-color="#574a40"/><stop offset="1" stop-color="#282c30"/></linearGradient>
    <linearGradient id="hg-trail"><stop stop-color="#d49e4e" stop-opacity="0"/><stop offset="1" stop-color="#e1ad5c"/></linearGradient>
    <pattern id="hg-mesh" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M-4 4 4 12M0 0l9 9m-4-14 9 9M-5 5 5-5M0 9l9-9m-4 14L14 5" fill="none" stroke="#b78951" stroke-width=".8"/></pattern>
    <pattern id="hg-grain" width="31" height="29" patternUnits="userSpaceOnUse"><g fill="#fff0bc"><circle cx="2" cy="5" r=".65"/><circle cx="16" cy="3" r=".8"/><circle cx="24" cy="12" r=".55"/><circle cx="7" cy="19" r=".9"/><circle cx="28" cy="25" r=".75"/><circle cx="16" cy="23" r=".5"/><circle cx="11" cy="12" r=".55"/></g></pattern>
    <filter id="hg-blur" x="-.7" y="-.7" width="2.4" height="2.4"><feGaussianBlur stdDeviation="7"/></filter>
    <path id="hg-bulb" d="M570 260h204c2 67-25 104-64 134-16 13-20 23-18 35 2 14 14 24 27 36 34 33 58 68 55 124-14 36-181 40-203 1-4-57 19-92 54-125 13-12 24-22 27-36 2-12-2-22-19-35-38-30-65-66-63-134Z"/>
    <clipPath id="hg-glass-clip"><use href="#hg-bulb"/></clipPath>
    <path id="hg-upper-sand-shape" d="M590 340q9 34 48 60c18 13 28 24 33 40 5-16 15-27 33-40q39-26 51-61Z"/>
    <ellipse id="hg-tray-shape" cx="672" cy="211" rx="132" ry="29"/>
    <clipPath id="hg-tray-clip"><path d="M513 75h324v135c-6 16-69 26-165 26-88 0-147-10-159-25Z"/></clipPath>
    <path id="hg-star" d="M0-6Q1-1 6 0 1 1 0 6-1 1-6 0-1-1 0-6Z"/>
    <g id="hg-light-dot"><circle r="9" fill="url(#hg-speck)" opacity=".74"/><circle r="2" fill="#f6d491"/></g>
    <g id="hg-envelope-shape">
      <rect x="-21" y="-15" width="42" height="30" rx="5" fill="#ffd87b" opacity=".22"/>
      <rect x="-19" y="-13" width="38" height="26" rx="3" fill="#ffd87b" opacity=".26"/>
      <rect x="-18" y="-12" width="36" height="24" rx="1.7" fill="url(#hg-envelope)" stroke="#c79142"/>
      <path d="m-17 11 12-11m22 11L5 0m-22-11L-3 2q3 3 6 0l14-13" fill="none" stroke="#a56d2b" stroke-width="1.2" opacity=".77"/>
    </g>
    <g id="hg-doc-detail" fill="#796a56">
      <path d="M9 10h21v20H9z" opacity=".43"/>
      <path d="M36 14h25m-25 6h21m-21 6h26M10 39h51m-51 6h48m-48 6h38m-38 6h28" fill="none" stroke="#8c785b" stroke-width="1.7" stroke-linecap="round" opacity=".74"/>
      <path d="M43 56h17v16H43z" fill="#b48b55" opacity=".63"/>
    </g>
    <g id="hg-background-doc">
      <path d="M0 0h51l14 12v70H0Z" fill="url(#hg-paper)" stroke="#c7ac81" stroke-width=".7"/>
      <path d="M51 0v12h14" fill="#fbebc7" opacity=".7"/>
      <use href="#hg-doc-detail" transform="translate(1 2) scale(.91)"/>
    </g>
    <g id="hg-gear-shape">
      <path d="M-5-46h10v9H-5zm0 83H5v9H-5zM-46-5h9V5h-9zm83 0h9V5h-9zM-5-46h10v9H-5zm0 83H5v9H-5z" fill="url(#hg-metal-edge)"/>
      <path d="M-5-46h10v9H-5zm0 83H5v9H-5zM-46-5h9V5h-9zm83 0h9V5h-9z" transform="rotate(30)" fill="url(#hg-metal-edge)"/>
      <path d="M-5-46h10v9H-5zm0 83H5v9H-5zM-46-5h9V5h-9zm83 0h9V5h-9z" transform="rotate(60)" fill="url(#hg-metal-edge)"/>
      <circle r="38" fill="none" stroke="#4b2f1d" stroke-width="10"/><circle r="37" fill="none" stroke="url(#hg-metal-edge)" stroke-width="7"/>
      <path d="M-31-18 31 18m0-36-62 36M0-36v72" stroke="url(#hg-metal-edge)" stroke-width="5"/>
      <circle r="14" fill="#503722" stroke="#b68b4d" stroke-width="3"/><circle r="7" fill="url(#hg-pillar)" stroke="#52331e" stroke-width="2"/>
    </g>
    <g id="hg-post-shape" stroke="#50321d" stroke-width="2" stroke-linejoin="round">
      <path d="M-9 0h18l-4 44q-2 25 3 55 6 31-4 44 9 19 5 37-6 27-6 55l4 90H-7l4-90q0-28-6-55-4-18 5-37-10-13-4-44 5-30 3-55Z" fill="url(#hg-pillar)"/>
      <rect x="-11" y="-7" width="22" height="18" rx="7" fill="url(#hg-metal-edge)"/>
      <rect x="-10" y="139" width="20" height="9" rx="4" fill="url(#hg-brass)"/>
      <ellipse cy="163" rx="14" ry="16" fill="url(#hg-pillar)"/>
      <ellipse cy="161" rx="8" ry="11" fill="url(#hg-metal-edge)" stroke-width="1"/>
      <rect x="-10" y="177" width="20" height="7" rx="3" fill="url(#hg-brass)"/>
      <rect x="-9" y="314" width="18" height="9" rx="4" fill="url(#hg-pillar)"/>
      <path d="M-9 323h18l3 12c-2 7-22 7-24 0Z" fill="url(#hg-brass)"/>
      <path d="M-1 20q-4 52-3 103m2 67q-3 54 0 112" fill="none" stroke="#ffe4a3" opacity=".45" stroke-width="1.5"/>
    </g>
  </defs>

  <g clip-path="url(#hg-frame)">
    <rect x="42" y="42" width="1260" height="672" fill="url(#hg-room)"/>
    <ellipse id="hg-atmosphere" cx="673" cy="382" rx="364" ry="367" fill="url(#hg-amber)" opacity=".31"/>
    <path id="hg-input-haze" d="M330 42h682q-77 20-111 85-15 25-44 28-30 2-55 51H540q-17-47-62-54-61-18-103-79Z" fill="#c28e4d" opacity=".065"/>

    <g id="hg-constellations" fill="none" stroke="#c0a16e" stroke-width="1" stroke-opacity=".57">
      <g id="hg-constellation-left">
        <path d="m336 309 23-53 46 38-31 42-38-27m38 27 43 52 22-34 40-16"/>
        <use href="#hg-light-dot" x="336" y="309"/><use href="#hg-light-dot" x="359" y="256"/><use href="#hg-light-dot" x="405" y="294"/><use href="#hg-light-dot" x="374" y="336"/><use href="#hg-light-dot" x="417" y="388"/><use href="#hg-light-dot" x="438" y="354"/><use href="#hg-light-dot" x="479" y="338"/>
      </g>
      <g id="hg-constellation-right">
        <path d="m852 259 21-17 37 30 52-42 47 32m-47-32-12-56m-37 241 25 26 25-7m-25 7q-13 38-39 49"/>
        <use href="#hg-light-dot" x="873" y="242"/><use href="#hg-light-dot" x="910" y="272"/><use href="#hg-light-dot" transform="translate(962 230) scale(1.4)"/><use href="#hg-light-dot" x="1009" y="262"/><use href="#hg-light-dot" x="950" y="174"/><use href="#hg-light-dot" x="913" y="415"/><use href="#hg-light-dot" x="938" y="441"/>
      </g>
    </g>
    <g id="hg-background-sparks" fill="#e6b76d">
      <use href="#hg-light-dot" transform="translate(229 191) scale(.7)"/><use href="#hg-light-dot" x="465" y="255"/><use href="#hg-light-dot" transform="translate(397 469) scale(.75)"/><use href="#hg-light-dot" x="830" y="302"/><use href="#hg-light-dot" transform="translate(898 181) scale(.78)"/><use href="#hg-light-dot" transform="translate(950 326) scale(.75)"/>
      <path d="M380 201h2v2h-2zm38 4h2v3h-2zm72 80h2v3h-2zm30-6h2v3h-2zM330 430h2v2h-2zm109-14h2v3h-2zm22 66h2v3h-2zm424-30h2v3h-2zm-19 47h2v3h-2zm208-67h2v3h-2zm-30-124h2v3h-2zm115-116h2v2h-2z" opacity=".66"/>
    </g>

    <g id="hg-pedestal" stroke-linejoin="round">
      <path d="m477 623 196-69 194 69v25l-10 5v77H486v-78l-9-5Z" fill="#222a32" stroke="#151c23" stroke-width="3"/>
      <path d="m487 653 183 64 187-64v77H487Z" fill="url(#hg-stone)" opacity=".48"/>
      <path d="m477 622 195-71 195 71-195 84Z" fill="url(#hg-stone)" stroke="#554a3e" stroke-width="2"/>
      <path d="m477 622 195 84 195-84-195 74Z" fill="#a2825c" opacity=".55"/>
      <path d="m503 660 6 19 12 5 11 18m294-42 2 18-13 18-5 19m38-42-16 11m-163 29-10-16" fill="none" stroke="#1a2025" stroke-width="1.5" opacity=".72"/>
      <ellipse cx="676" cy="617" rx="148" ry="45" fill="#101921" opacity=".72"/>
      <g id="si-drums"></g>
    </g>
    <g id="hg-gears">
      <use id="hg-gear-left" href="#hg-gear-shape" transform="translate(541 426) scale(1.16) rotate(-5)" opacity=".84"/>
      <use id="hg-gear-small-left" href="#hg-gear-shape" transform="translate(595 424) scale(.55) rotate(10)" opacity=".37"/>
      <use id="hg-gear-right" href="#hg-gear-shape" transform="translate(808 416) scale(.74) rotate(9)" opacity=".72"/>
      <use id="hg-gear-top-right" href="#hg-gear-shape" transform="translate(844 364) scale(.63) rotate(-7)" opacity=".86"/>
    </g>
    <g id="hg-bottom-cap" stroke="#4f301c" stroke-width="2" stroke-linejoin="round">
      <path d="M535 594c0-22 61-39 137-39s137 17 137 39v18c0 25-61 43-137 43s-137-18-137-43Z" fill="url(#hg-brass)"/>
      <path d="M537 605c9 23 67 40 135 40s125-17 135-40" fill="none" stroke="#ae7941" stroke-width="1.5"/>
      <ellipse cx="672" cy="593" rx="137" ry="40" fill="url(#hg-metal-edge)"/>
      <ellipse cx="672" cy="591" rx="111" ry="32" fill="#77502d" stroke="#f0c37d" stroke-width="2"/>
      <path d="M537 592c0 22 61 38 135 38 73 0 132-17 135-38" fill="none" stroke="#f0c074" stroke-width="1.7"/>
      <path d="M547 619q30 21 90 23m-84-17q17 10 40 15m131 3q50-5 72-21" fill="none" stroke="#eab764" stroke-width=".8" opacity=".46"/>
    </g>

    <g id="hg-hourglass">
      <use id="hg-glass-body" href="#hg-bulb" fill="url(#hg-glass)" stroke="#604b34" stroke-width="6"/>
      <g clip-path="url(#hg-glass-clip)">
        <ellipse cx="670" cy="539" rx="118" ry="141" fill="url(#hg-amber)" opacity=".8"/>
        <ellipse cx="673" cy="344" rx="109" ry="108" fill="url(#hg-amber)" opacity=".58"/>
        <g id="hg-sand-upper">
          <use href="#hg-upper-sand-shape" fill="url(#hg-sand)"/>
          <use href="#hg-upper-sand-shape" fill="url(#hg-grain)" opacity=".78"/>
          <ellipse cx="672" cy="340" rx="80" ry="21" fill="#c19250" stroke="#ffe29a" stroke-width="1.8" transform="rotate(3 672 340)"/>
          <ellipse cx="672" cy="340" rx="78" ry="20" fill="url(#hg-grain)" opacity=".73"/>
          <path d="M597 341q28 26 84 22 48-2 71-22" fill="none" stroke="#fff1b0" stroke-width="1.2" opacity=".65"/>
        </g>
        <g id="hg-sand-stream" fill="none" stroke-linecap="round">
          <path d="M672 401q-8 24 0 53 4 16-4 61" stroke="#ffd265" stroke-width="12" opacity=".16"/>
          <path d="M672 401q-8 24 0 53 4 16-4 61" stroke="#ffd265" stroke-width="4.5" opacity=".42"/>
          <path d="M672 405q-7 22 0 47 5 15-3 55m7-76q-1 19 1 36m-12-29q-1 20-5 32" stroke="#ffdb85" stroke-width="1.3" stroke-dasharray="1 5" opacity=".93"/>
          <path d="M669 424q-2 10 1 21 4 14 0 28" stroke="#ffeab1" stroke-width="1.5"/>
        </g>
        <g id="hg-sand-lower">
          <ellipse cx="672" cy="585" rx="105" ry="31" fill="#b98b48"/>
          <path d="M572 582q22-12 48-17 24-5 52-27 21 14 48 22 42 11 52 24c-13 33-175 43-200-2Z" fill="url(#hg-sand)"/>
          <ellipse cx="672" cy="587" rx="98" ry="28" fill="url(#hg-grain)" opacity=".85"/>
          <path d="M580 584q18-15 60-18m74 1q38 6 52 17" fill="none" stroke="#ffe2a0" opacity=".74" stroke-width="1.4"/>
        </g>
        <g id="hg-upper-contents">
          <path d="m646 277 60-17 6 28-60 16Z" fill="#f3dec0" opacity=".55"/>
          <use id="hg-envelope-upper" href="#hg-envelope-shape" transform="translate(627 313) rotate(20) scale(.9)"/>
          <g id="hg-email-first" transform="translate(661 329) rotate(-18)">
            <rect width="93" height="23" rx="5" fill="#ffe3a4"/><text x="6" y="15.5" fill="#473223" font-family="Arial,sans-serif" font-size="12.5">be@etrige.com</text>
          </g>
          <g id="hg-email-second" transform="translate(613 338) rotate(15)">
            <rect width="79" height="22" rx="5" fill="#ffe9b7"/><text x="5" y="14.6" fill="#49311f" font-family="Arial,sans-serif" font-size="12.5">Nerofon@...</text>
          </g>
        </g>
        <g id="hg-chest" stroke="#593520" stroke-width="2" stroke-linejoin="round">
          <ellipse cx="678" cy="586" rx="62" ry="20" fill="#8e5628" stroke="none" opacity=".61"/>
          <g id="hg-chest-lid">
            <path d="m675 489 12-5 51 13 12 14-8 26-12 4-14-16-52-17Z" fill="#a5753d"/>
            <path d="m675 489 66 16-11 36-66-19Z" fill="url(#hg-brass)"/>
            <path d="m681 495 54 14-7 24-54-15Z" fill="#553722" stroke="#be9051" stroke-width="1.5"/>
            <path d="m683 501 46 11m-50-5 45 14" fill="none" stroke="#795335" stroke-width="1.2"/>
          </g>
          <path d="m611 542 64-29 59 23-50 27Z" fill="#5e3b22"/>
          <g id="hg-envelopes-in-chest" stroke="none">
            <use id="hg-envelope-cache-1" href="#hg-envelope-shape" transform="translate(661 524) rotate(-25) scale(.86)"/>
            <use id="hg-envelope-cache-2" href="#hg-envelope-shape" transform="translate(699 524) rotate(19) scale(.88)"/>
            <use id="hg-envelope-cache-3" href="#hg-envelope-shape" transform="translate(658 543) rotate(16) scale(.93)"/>
            <use id="hg-envelope-cache-4" href="#hg-envelope-shape" transform="translate(690 544) rotate(-18) scale(.77)"/>
          </g>
          <path d="m612 542 72 19 50-25-1 42-49 26-72-22Z" fill="url(#hg-brass)"/>
          <path d="m684 561 50-25-1 42-49 26Z" fill="#62422c"/>
          <path d="m613 542 72 18 49-24m-121 7v39l71 22v-43m0 39 48-25" fill="none" stroke="#e3b36e" stroke-width="2"/>
          <path d="m618 551 58 16v26l-58-17Zm72 15 37-20v26l-37 20Z" fill="none" stroke="#ad7c4b" stroke-width="1.3"/>
          <path d="m639 554 15 4-2 11q-2 8-10 3l-3-6Z" fill="#d5a361" stroke-width="1.3"/>
          <path d="m646 560 1 7" stroke="#593521" stroke-width="1.6"/>
        </g>
        <g id="hg-falling-envelopes">
          <use id="hg-envelope-fall-1" href="#hg-envelope-shape" transform="translate(671 453) rotate(-64) scale(.67)"/>
          <use id="hg-envelope-fall-2" href="#hg-envelope-shape" transform="translate(647 493) rotate(37) scale(.85)"/>
          <use id="hg-envelope-fall-3" href="#hg-envelope-shape" transform="translate(695 488) rotate(-39) scale(.86)"/>
        </g>
        <g id="hg-inner-sparks" fill="#ffdf94">
          <use href="#hg-star" x="714" y="299"/><use href="#hg-star" x="623" y="514"/><use href="#hg-star" x="677" y="474"/><use href="#hg-star" transform="translate(708 570) scale(.68)"/>
          <use href="#hg-light-dot" transform="translate(592 542) scale(.64)"/><use href="#hg-light-dot" transform="translate(748 588) scale(.55)"/><use href="#hg-light-dot" transform="translate(657 476) scale(.62)"/>
        </g>
      </g>
      <use id="hg-glass-rim" href="#hg-bulb" fill="none" stroke="#f8e6ba" stroke-width="3.2" stroke-opacity=".84"/>
      <g id="hg-glass-reflections" fill="none" stroke-linecap="round">
        <path d="M594 282q-3 28 11 55m42 64q20 17 12 37-5 15-30 40-50 48-44 98" stroke="#fff3d1" stroke-width="13" opacity=".29"/>
        <path d="M755 290q-5 58-56 99m12 80q52 48 48 102" stroke="#fff0c2" stroke-width="5" opacity=".29"/>
        <path d="M575 590q27 24 99 23 70-1 96-25" stroke="#fff1d3" stroke-width="2.5" opacity=".72"/>
      </g>
    </g>
    <g id="hg-supports"><use id="hg-left-post" href="#hg-post-shape" transform="translate(553 260)"/><use id="hg-right-post" href="#hg-post-shape" transform="translate(791 260)"/></g>

    <g id="hg-top-cap" stroke-linejoin="round">
      <path d="M529 210h286v16c0 30-67 48-143 48s-143-18-143-48Z" fill="url(#hg-metal-edge)" stroke="#52331f" stroke-width="2.5"/>
      <path d="M530 212h284v9c0 25-64 43-142 43s-142-18-142-43Z" fill="url(#hg-brass)" stroke="#644022" stroke-width="2"/>
      <ellipse cx="672" cy="211" rx="143" ry="38" fill="url(#hg-metal-edge)" stroke="#e3b772" stroke-width="2"/>
      <use href="#hg-tray-shape" fill="#65462c" stroke="#614023" stroke-width="2"/>
      <use href="#hg-tray-shape" fill="url(#hg-mesh)" opacity=".88"/>
      <path d="M532 221q28 28 138 28 109 0 142-28m-278 13q30 26 136 26 91 0 135-24" fill="none" stroke="#ffcf80" stroke-width="1.25" opacity=".77"/>
      <path d="M552 247q33 16 111 17m48 0q56-1 88-19" fill="none" stroke="#dda962" stroke-width="1" opacity=".56"/>
    </g>
    <g id="hg-background-cards">
      <g id="hg-card-back-left" transform="translate(436 93) rotate(-35) skewX(7) scale(.97)" opacity=".62">
        <path d="M0 0q28 0 49 5l20 16q-19 32-6 53-37-4-61-15Q10 29 0 0Z" fill="url(#hg-paper)"/>
        <path d="m49 5-3 15 23 1" fill="none" stroke="#806f57"/>
        <use href="#hg-doc-detail" transform="translate(2 3) scale(.78)"/>
      </g>
      <use id="hg-card-back-middle-left" href="#hg-background-doc" transform="translate(562 62) rotate(-17) scale(1.14)" opacity=".77"/>
      <use id="hg-card-back-middle-right" href="#hg-background-doc" transform="translate(710 51) rotate(15) scale(1.01)" opacity=".68"/>
      <g id="hg-card-back-right" transform="translate(829 47) rotate(29)" opacity=".63">
        <path d="M0 0h58q-11 38-6 81H-13Q-17 40 0 0Z" fill="url(#hg-paper)"/>
        <use href="#hg-doc-detail" transform="translate(-10 -1) scale(.92)"/>
      </g>
    </g>
    <g id="hg-input-cards" clip-path="url(#hg-tray-clip)" font-family="Arial,sans-serif">
      <g id="hg-card-greenhouse" transform="translate(539 145) rotate(-22) skewX(2)">
        <path d="M0 0h67q-9 39 1 87H4Q-1 48 0 0Z" fill="url(#hg-paper)" stroke="#dfc69a"/>
        <text x="8" y="14" font-size="9.5" fill="#476145">greenhouse</text>
        <use href="#hg-doc-detail" transform="translate(1 9) scale(.94)"/>
      </g>
      <g id="hg-card-lever" transform="translate(635 117) rotate(-2)">
        <path d="M0 0h48l15 13v85H2Z" fill="url(#hg-paper)" stroke="#e9d4ad"/>
        <path d="M48 0v14l15-1" fill="#d3b993" stroke="#947c60" stroke-width=".75"/>
        <path d="m7 19 8-10 4 2-7 10Z" fill="#979c93"/>
        <text x="22" y="19" font-size="7" font-weight="700" letter-spacing="1" fill="#485151">LEVER</text>
        <path d="M8 31h24m-24 6h47m-47 6h46m-46 6h37m-37 7h30" fill="none" stroke="#9d8b73" stroke-width="2" opacity=".65"/>
      </g>
      <g id="hg-card-workable" transform="translate(731 132) rotate(20)">
        <path d="M0 0h67q-4 50 1 88H2Q-1 35 0 0Z" fill="url(#hg-paper)" stroke="#f3dcb0"/>
        <path d="M7 7q0 9 4 8 6-1 4-7-1-4-4-1-2 5 4 7 4 1 5-3" fill="none" stroke="#45382a" stroke-width="1.6"/>
        <text x="23" y="15" font-size="9.5" fill="#43372a">workable</text>
        <use href="#hg-doc-detail" transform="translate(1 11) scale(.93)"/>
      </g>
      <g id="hg-card-ashby" transform="translate(628 199) rotate(-17)">
        <path d="M0 0h61l5 61H0Z" fill="url(#hg-paper)" stroke="#e9dabc"/>
        <text x="8" y="17" font-size="14.5" font-family="Georgia,serif" font-weight="700" fill="#754b6a">Ashby</text>
        <use href="#hg-doc-detail" transform="translate(2 11) scale(.87)"/>
      </g>
    </g>
    <g id="hg-input-arrows" fill="none" stroke="url(#hg-trail)" stroke-width="3" stroke-linecap="round">
      <path d="M516 63q27 8 42 48m103-67q12 14 10 46m235 16q-27 2-51 25M475 153q49 1 76 51m310-57q-47 10-70 57"/>
      <path d="m545 105 14 11 2-18-6 8Zm118-26 7 15 8-14-8 4Zm193 42-6 13 16-3-10-2Zm-317 75 15 11-1-18-5 9Zm250-8-3 18 15-12-10 4Z" stroke="none" fill="#d9a75b"/>
    </g>

    <g id="hg-output-trails" fill="none" stroke="url(#hg-trail)" stroke-linecap="round">
      <path d="M540 527q-52 3-91 34m87-17q-85 23-107 117m76-92q-44 18-54 48M745 522q85 3 140 57m-33-1q21 11 37 38m104 11q63 9 112-49" stroke-width="1.7" opacity=".76"/>
      <path d="m449 551-7 14 16-5-10-1Zm-25 101 4 14 9-12-8 4Zm457-49 11 17-14-8 9 1Z" fill="#c69b5b" stroke="none"/>
    </g>
    <g id="hg-output-envelopes">
      <use id="hg-envelope-out-left" href="#hg-envelope-shape" transform="translate(513 546) rotate(-24) scale(1.03)"/>
      <use id="hg-envelope-out-right" href="#hg-envelope-shape" transform="translate(832 550) rotate(23) scale(1.02)"/>
    </g>
    <g id="hg-output-papers" fill="url(#hg-paper)">
      <path id="hg-paper-out-left-1" d="M146 637q28 11 47-2-3 13-18 21-17-5-29-19Z" opacity=".17"/>
      <path id="hg-paper-out-left-2" d="M226 610q16 6 25-6 11 16 28 16-16 17-30 11-15-8-23-21Z" opacity=".37"/>
      <g id="hg-paper-out-left-3" transform="translate(295 639) rotate(32)" opacity=".72">
        <path d="M0 0h41q0 32-11 55h-49Q-3 34 0 0Z"/><path d="M3 9h32M1 14h32M0 20h34m-36 6h33m-35 6h27m-31 7h29" fill="none" stroke="#8c795f" stroke-width="1.3"/>
      </g>
      <path id="hg-paper-out-left-4" d="M331 592q24-4 34-18 6 9 25 13-12 22-34 25-15-6-25-20Z" opacity=".76"/>
      <path id="hg-paper-out-left-5" d="M377 657q18-2 30-10-1 26-20 41-12 9-36 7 22-9 26-38Z" opacity=".62"/>
      <path id="hg-paper-out-left-6" d="M407 605q5-14 24-20l4 14q-16 7-19 22Z" fill="#d2a355" opacity=".87"/>
      <g id="hg-paper-out-right-1" opacity=".86">
        <path d="M884 583l24-21q21 12 30 29l-15 25q-11-20-39-33Z"/><path d="m899 579 9-9m-5 12 10-9m-6 12 10-9m-6 12 10-9m-6 13 10-9m-7 12 10-9" stroke="#a1855f" stroke-width="1.2" opacity=".56"/>
      </g>
      <path id="hg-paper-out-right-2" d="M909 638q17 3 26 13 7 24-9 45l-29-17q13-16 12-41Z" fill="#a46c49" opacity=".64"/>
      <g id="hg-paper-out-right-3" opacity=".52">
        <path d="M977 665q27 24 55 29l-14 34q-37-4-58-29Z"/><path d="m980 683-9 16m14-13-10 17m15-14-9 17m14-14-9 17m15-14-9 18" stroke="#716957" stroke-width="1.4"/>
      </g>
      <path id="hg-paper-out-right-4" d="M973 626q21 2 35-10 12 13 21 15-17 13-32 13-13-4-24-18Z" opacity=".73"/>
      <path id="hg-paper-out-right-5" d="M1006 598q16-3 22-13l20 4q-4 10-18 15-13 1-24-6Z" opacity=".39"/>
      <g id="hg-paper-out-right-6" opacity=".62">
        <path d="M1049 652q25-7 39-18 19 21 43 32l-38 24q-23-8-44-38Z"/><path d="m1059 653 25-13m-21 17 25-14m-21 18 24-14m-20 18 25-14m-21 18 24-14m-20 18 16-9" stroke="#796c57" stroke-width="1.2"/>
      </g>
      <path id="hg-paper-out-right-7" d="M1108 618q34-2 50-19 18 10 29 9-11 20-36 32-21-4-43-22Z" opacity=".17"/>
    </g>
    <g id="hg-floating-sparks" fill="#ebc57e">
      <use href="#hg-light-dot" transform="translate(738 426) scale(.79)"/><use href="#hg-star" transform="translate(594 454) scale(.57)"/><use href="#hg-star" transform="translate(958 645) scale(.81)"/>
      <circle cx="758" cy="399" r="1.7"/><circle cx="727" cy="450" r="1.3"/><circle cx="294" cy="630" r="1.6"/><circle cx="411" cy="563" r="1.3"/><circle cx="945" cy="601" r="1.6"/><circle cx="1009" cy="664" r="1.5"/><circle cx="1084" cy="575" r="1.2"/>
      <path d="m350 653 14-8-5 13Zm608-74 12 9-8 6Z" fill="#976152" opacity=".65"/>
    </g>
    <g id="hg-fx"></g>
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

  let queue = []; // письма, ушедшие на сервере, по одному конверту

  // ── Состояние стадии ───────────────────────────────────────────────────────
  let mode = 'idle';                  // idle | sending | paused
  let props = { mode: 'idle', intervalMs: 1800, onApprovedCountChange: null, onRejectedCountChange: null };
  let approvedCount = 0, rejectedCount = 0;
  let nextCardT = 0, jobs = [];
  let looping = false, rafId = 0, tick = 0, io = null, reducedTimer = 0, cleanup = [], E = null;
  let host = null, root = null, svg = null, fxHtml = null;

  let T = 0, last = 0, speed = 0, bump = 0, dimT = 0;
  let active = 0, activeSlow = 0, lid = 0, leverKick = 0;
  let leverEl = null, lampAmber = null, lampGreen = null, chestBeam = null;
  let lastLeverAng = 999, lastLampA = -1, lastLampG = -1, beamVisible = false;

  // Пулы (заполняются в bind)
  let gears = [], twinkles = [], lines = [], dashedSand = [], sandGlow = null;
  let upperBits = [], fallEnvs = [], bgCards = [], inCards = [], outEnvs = [];
  let motes = [], fxEnvs = [], burstSparks = [], rings = [], grains = [], arrivals = [];
  let chestSlots = [], chestFilled = 0, inputPtr = 0;
  // ответы компаний — в реальном времени, даже когда агент стоит
  let flipT = -1, drums = null, modeSeen = false;
  let clock = 0, nextScan = 0, replyQ = 0, nextReply = 0, rep = [], repliedEl = null;

  function setT(el, v) { if (el) el.setAttribute('transform', v); }
  function setO(el, v) { if (el) el.setAttribute('opacity', v); }

  // ── bind ───────────────────────────────────────────────────────────────────
  function bind() {
    const q = id => svg.querySelector('#' + id);
    E = {
      atmosphere: q('hg-atmosphere'), inputHaze: q('hg-input-haze'),
      constL: q('hg-constellation-left'), constR: q('hg-constellation-right'),
      bgSparks: q('hg-background-sparks'), floatSparks: q('hg-floating-sparks'),
      sandUpper: q('hg-sand-upper'), sandLower: q('hg-sand-lower'), sandStream: q('hg-sand-stream'),
      upperContents: q('hg-upper-contents'),
      reflections: q('hg-glass-reflections'),
      envelopeUpper: q('hg-envelope-upper'), emailFirst: q('hg-email-first'), emailSecond: q('hg-email-second'),
      chest: q('hg-chest'), chestLid: q('hg-chest-lid'), innerSparks: q('hg-inner-sparks'),
      arrowsIn: q('hg-input-arrows'), trailsOut: q('hg-output-trails'),
      envOutL: q('hg-envelope-out-left'), envOutR: q('hg-envelope-out-right'),
      fx: q('hg-fx')
    };

    // Убираем статичные нарисованные листочки и конверты, не участвующие в сценарии:
    // остаются только очередь анкет в лотке, песочные часы, механизм и сундук.
    if (!REDUCE) {
      ['hg-background-cards', 'hg-output-papers', 'hg-output-envelopes', 'hg-output-trails', 'hg-input-arrows', 'hg-upper-contents'].forEach(id => {
        const n = q(id);
        if (n) n.style.display = 'none';
      });
    }
    // Стопка в сундуке: конверты появляются по одному после каждого одобрения
    const chestPile = q('hg-envelopes-in-chest');
    chestSlots = [];
    if (chestPile) {
      Array.from(chestPile.children).forEach(el => {
        chestSlots.push({ el, base: el.getAttribute('transform') || '' });
        if (!REDUCE) el.style.display = 'none';
      });
    }
    chestFilled = 0; inputPtr = 0;

    // Шестерни: [центр, масштаб, базовый угол, скорость °/с]
    gears = [
      { el: q('hg-gear-left'), x: 541, y: 426, s: 1.16, rot: -5, rate: 10 },
      { el: q('hg-gear-small-left'), x: 595, y: 424, s: 0.55, rot: 10, rate: -22 },
      { el: q('hg-gear-right'), x: 808, y: 416, s: 0.74, rot: 9, rate: -11 },
      { el: q('hg-gear-top-right'), x: 844, y: 364, s: 0.63, rot: -7, rate: 17 }
    ].filter(g => g.el);

    // Мерцающие точки: созвездия, фоновые искры, искры внутри и снаружи
    twinkles = []; lines = [];
    [E.constL, E.constR].forEach((g, gi) => {
      if (!g) return;
      g.querySelectorAll('use').forEach((el, i) => twinkles.push({ el, base: 1, ph: gi * 2.3 + i * 1.1, sp: 1.0 + (i % 3) * 0.4 }));
      g.querySelectorAll('path').forEach((el, i) => lines.push({ el, ph: gi * 1.7 + i, sp: 0.5 + gi * 0.15 }));
    });
    [E.bgSparks, E.floatSparks, E.innerSparks].forEach((g, gi) => {
      if (!g) return;
      Array.from(g.children).forEach((el, i) => {
        if (el.tagName !== 'use' && el.tagName !== 'circle' && el.tagName !== 'path') return;
        const raw = el.getAttribute('opacity');
        twinkles.push({ el, base: raw == null ? 1 : +raw, ph: gi * 1.9 + i * 1.37 + 0.4, sp: 0.8 + (i % 5) * 0.35 });
      });
    });

    // Струя песка: пунктирные линии бегут вниз, блик дышит
    dashedSand = Array.from(E.sandStream.querySelectorAll('path[stroke-dasharray]'));
    sandGlow = E.sandStream.querySelector('path');

    // Конверт и письма в верхней колбе
    upperBits = [
      { el: E.envelopeUpper, x: 627, y: 313, rot: 20, sc: 0.9, ax: 4, ay: 3, ar: 8, sp: 0.8, ph: 0.3 },
      { el: E.emailFirst, x: 661, y: 329, rot: -18, sc: 1, ax: 3, ay: 2.5, ar: 5, sp: 0.7, ph: 1.2 },
      { el: E.emailSecond, x: 613, y: 338, rot: 15, sc: 1, ax: 3, ay: 2.5, ar: 5, sp: 0.75, ph: 2.4 }
    ].filter(b => b.el);

    // Конверты, падающие в сундук внутри колбы
    const fe = [
      [q('hg-envelope-fall-1'), 671, 453, -64, 0.67, 0.02, 2.55, -55],
      [q('hg-envelope-fall-2'), 647, 493, 37, 0.82, 0.36, 2.85, 65],
      [q('hg-envelope-fall-3'), 695, 488, -39, 0.84, 0.68, 2.65, 55]
    ];
    fallEnvs = fe.filter(x => x[0]).map(x => ({ el: x[0], x: x[1], y: x[2], rot: x[3], sc: x[4], phase: x[5], dur: x[6], tumble: x[7] }));

    // Фоновые карточки (парят)
    bgCards = [
      { el: q('hg-card-back-left'), x: 436, y: 93, rot: -35, tail: ' skewX(7) scale(.97)', op: 0.62, ph: 0.2 },
      { el: q('hg-card-back-middle-left'), x: 562, y: 62, rot: -17, tail: ' scale(1.14)', op: 0.77, ph: 1.4 },
      { el: q('hg-card-back-middle-right'), x: 710, y: 51, rot: 15, tail: ' scale(1.01)', op: 0.68, ph: 2.6 },
      { el: q('hg-card-back-right'), x: 829, y: 47, rot: 29, tail: '', op: 0.63, ph: 3.7 }
    ].filter(b => b.el);

    // Карточки-анкеты в верхнем лотке: въезжают и тают в воронке (clip по лотку)
    inCards = [
      { el: q('hg-card-greenhouse'), x: 539, y: 145, rot: -22, tail: ' skewX(2)', state: 'rest' },
      { el: q('hg-card-lever'), x: 635, y: 117, rot: -2, tail: '', state: 'rest' },
      { el: q('hg-card-workable'), x: 731, y: 132, rot: 20, tail: '', state: 'rest' },
      { el: q('hg-card-ashby'), x: 628, y: 199, rot: -17, tail: '', state: 'rest' }
    ].filter(c => c.el);

    // Конверты по краям сундука (покачиваются)
    outEnvs = [
      { el: E.envOutL, x: 513, y: 546, rot: -24, sc: 1.03, ax: 5, ay: 5, ar: 7, sp: 0.62, ph: 0.2 },
      { el: E.envOutR, x: 832, y: 550, rot: 23, sc: 1.02, ax: 5, ay: 5, ar: 7, sp: 0.7, ph: 1.9 }
    ].filter(b => b.el);

    // Рычаг запуска на цоколе: неподвижное основание с гнездом и качающийся рычаг
    const ped = q('hg-pedestal');
    if (ped) {
      const root = mk('g', { id: 'hg-lever' }, ped);
      setT(root, 'translate(822 690)');
      mk('ellipse', { cx: 0, cy: 2, rx: 20, ry: 8.5, fill: '#1b130d', stroke: '#8f6a3b', 'stroke-width': 1.5 }, root);
      mk('ellipse', { cx: 0, cy: 1, rx: 9.5, ry: 4, fill: '#0e0906', stroke: '#c99e5c', 'stroke-width': 1.3 }, root);
      mk('circle', { cx: -13, cy: 2, r: 1.4, fill: '#b8894c' }, root);
      mk('circle', { cx: 13, cy: 2, r: 1.4, fill: '#b8894c' }, root);
      mk('path', { d: 'M-8 1H8', stroke: '#5a3e20', 'stroke-width': 2.4, 'stroke-linecap': 'round' }, root);
      leverEl = mk('g', {}, root);
      mk('path', { d: 'M0 0L0 -37', stroke: '#5e3d1f', 'stroke-width': 8.5, 'stroke-linecap': 'round' }, leverEl);
      mk('path', { d: 'M0 0L0 -37', stroke: '#d9ae6a', 'stroke-width': 4.8, 'stroke-linecap': 'round' }, leverEl);
      mk('circle', { cy: -40, r: 8.5, fill: '#f0c37a', stroke: '#6e4a25', 'stroke-width': 2 }, leverEl);
      mk('circle', { cx: -2.3, cy: -42.3, r: 2.8, fill: '#fff2c8', opacity: 0.75 }, leverEl);
      setT(leverEl, 'rotate(-24)');
      const lamp = mk('g', {}, ped);
      mk('rect', { x: 843, y: 661, width: 28, height: 14, rx: 4, fill: '#2b1f15', stroke: '#b8894c', 'stroke-width': 1.6 }, lamp);
      mk('circle', { cx: 857, cy: 668, r: 4.6, fill: '#3a2a1a' }, lamp);
      lampAmber = mk('circle', { cx: 857, cy: 668, r: 3.5, fill: '#e0a24e' }, lamp);
      lampGreen = mk('circle', { cx: 857, cy: 668, r: 3.5, fill: '#8ff2b0', opacity: 0 }, lamp);
    }

    // ── Свой слой #hg-fx: свет из сундука, тёплые пылинки, конверты-результаты, вспышки ──
    E.fx.replaceChildren();
    chestBeam = mk('ellipse', { cx: 674, cy: 502, rx: 78, ry: 108, fill: 'url(#hg-amber)', opacity: 0 }, E.fx);
    motes = [];
    for (let i = 0; i < 14; i++) {
      const el = mk('circle', { r: 6, fill: 'url(#hg-speck)', opacity: 0 }, E.fx);
      if (i < 9) {
        motes.push({
          el, rising: false,
          x: rand(340, 1010), y: rand(240, 640),
          ph: rand(0, 6.28), sp: rand(0.3, 0.8), dx: rand(7, 18), dy: rand(5, 12),
          tw: rand(0.6, 1.5), base: rand(0.25, 0.55), sc: rand(0.35, 0.72)
        });
      } else {
        motes.push({
          el, rising: true,
          x: rand(470, 920), y: rand(470, 660),
          ph: rand(0, 6.28), sp: rand(0.05, 0.09), sway: rand(8, 22),
          rise: rand(110, 200), base: rand(0.3, 0.6), sc: rand(0.4, 0.75)
        });
      }
    }
    fxEnvs = [];
    for (let i = 0; i < 4; i++) {
      const u = mk('use', { href: '#hg-envelope-shape', opacity: 0 }, E.fx);
      u.style.display = 'none';
      fxEnvs.push({ el: u, active: false });
    }
    burstSparks = [];
    for (let i = 0; i < 24; i++) {
      const c = mk('circle', { r: rand(1.2, 2.6).toFixed(1), fill: i % 3 === 0 ? '#fff1c8' : '#ffd27f', opacity: 0 }, E.fx);
      c.style.display = 'none';
      burstSparks.push({ el: c, active: false });
    }
    rings = [];
    for (let i = 0; i < 3; i++) {
      const c = mk('circle', { r: 8, fill: 'none', stroke: '#ffd88a', 'stroke-width': 1.6, opacity: 0 }, E.fx);
      c.style.display = 'none';
      rings.push({ el: c, active: false });
    }

    // Поток песчинок в струе между колбами
    grains = [];
    for (let i = 0; i < 18; i++) {
      const c = mk('circle', { r: rand(0.9, 1.9).toFixed(2), fill: i % 3 === 0 ? '#fff3c4' : '#ffe09a', opacity: 0 }, E.fx);
      grains.push({
        el: c, ph: rand(0, 1), sp: rand(0.55, 0.95),
        dx: rand(1.5, 5.5), y0: rand(398, 410), y1: rand(555, 585)
      });
    }
    // Входящие анкеты-конверты падают внутрь верхней колбы (внутри клипа стекла)
    arrivals = [];
    const glassLayer = E.upperContents ? E.upperContents.parentNode : E.fx;
    for (let i = 0; i < 3; i++) {
      const u = mk('use', { href: '#hg-envelope-shape', opacity: 0 }, null);
      u.style.display = 'none';
      if (E.upperContents && E.upperContents.nextSibling) glassLayer.insertBefore(u, E.upperContents.nextSibling);
      else glassLayer.appendChild(u);
      arrivals.push({ el: u, active: false });
    }

    T = 0; last = 0; bump = 0; dimT = 0; active = 0; activeSlow = 0; lid = 0; leverKick = 0;
    lastLeverAng = 999; lastLampA = -1; lastLampG = -1; beamVisible = false;
    nextCardT = 0; jobs = [];
  }

  // ── Анимации слоёв ─────────────────────────────────────────────────────────
  function updateTwinkles() {
    for (let i = 0; i < twinkles.length; i++) {
      const t = twinkles[i];
      const tw = 0.5 + 0.5 * Math.sin(T * t.sp + t.ph);
      t.el.setAttribute('opacity', (t.base * (0.28 + 0.72 * tw * tw)).toFixed(3));
    }
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      l.el.setAttribute('stroke-opacity', (0.28 + 0.24 * (0.5 + 0.5 * Math.sin(T * l.sp + l.ph))).toFixed(3));
    }
  }

  function updateGears() {
    const mult = 0.15 + 1.8 * active;
    for (let i = 0; i < gears.length; i++) {
      const g = gears[i];
      const ang = g.rot + (REDUCE ? 0 : T * g.rate * mult);
      setT(g.el, 'translate(' + g.x + ' ' + g.y + ') scale(' + g.s + ') rotate(' + ang.toFixed(2) + ')');
    }
  }

  function updateSand(slow) {
    const flow = clamp(activeSlow, 0, 1);
    for (let i = 0; i < dashedSand.length; i++) {
      dashedSand[i].setAttribute('stroke-dashoffset', (-(T * (8 + 36 * active) % 6)).toFixed(2));
    }
    if (sandGlow) setO(sandGlow, (0.04 + 0.2 * active + 0.1 * (0.5 + 0.5 * Math.sin(T * 3.1))).toFixed(3));
    if (E.sandStream) setO(E.sandStream, (0.03 + 0.97 * Math.pow(flow, 0.85)).toFixed(3));
    if (!slow) return;
    // Песок пересыпается только когда механизм работает
    const drain = (0.5 - 0.5 * Math.cos((T / 17) * Math.PI * 2)) * clamp(activeSlow, 0, 1);
    if (E.sandUpper) {
      const sy = 1 - 0.095 * drain;
      setT(E.sandUpper, 'translate(672 401) scale(1 ' + sy.toFixed(4) + ') translate(-672 -401)');
      setO(E.sandUpper, (0.94 + 0.06 * (0.5 + 0.5 * Math.sin(T * 1.3))).toFixed(3));
    }
    if (E.sandLower) {
      const ly = 1 + 0.055 * drain;
      setT(E.sandLower, 'translate(672 595) scale(' + (1 + 0.015 * drain).toFixed(4) + ' ' + ly.toFixed(4) + ') translate(-672 -595)');
      setO(E.sandLower, (0.95 + 0.05 * (0.5 + 0.5 * Math.sin(T * 0.9 + 1))).toFixed(3));
    }
  }

  function updateGrains() {
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      const p = ((T * g.sp * (0.5 + 1.2 * active) + g.ph) % 1 + 1) % 1;
      const y = lerp(g.y0, g.y1, Math.pow(p, 1.12));
      const x = 672 + Math.sin(p * 9 + g.ph * 6.28) * g.dx * (0.3 + p);
      setT(g.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
      setO(g.el, (Math.sin(Math.PI * p) * activeSlow * 0.85).toFixed(3));
    }
  }

  function updateUpperBits() {
    for (let i = 0; i < upperBits.length; i++) {
      const b = upperBits[i];
      const ph = T * b.sp + b.ph;
      const dx = Math.sin(ph) * b.ax;
      const dy = Math.sin(ph * 1.3 + 0.7) * b.ay;
      const rot = b.rot + Math.sin(ph * 1.1) * b.ar;
      setT(b.el, 'translate(' + (b.x + dx).toFixed(2) + ' ' + (b.y + dy).toFixed(2) + ') rotate(' + rot.toFixed(2) + ') scale(' + b.sc + ')');
    }
  }

  function updateFallEnvs() {
    for (let i = 0; i < fallEnvs.length; i++) {
      const f = fallEnvs[i];
      const p = ((T / f.dur + f.phase) % 1 + 1) % 1;
      const yStart = 404 + (i % 2) * 6;
      const yEnd = 496 + (i % 3) * 6;
      const e = p * p * 0.35 + p * 0.65;
      const x = f.x + Math.sin(p * 7 + f.phase * 6) * 7 + (672 - f.x) * p * 0.3;
      const y = lerp(yStart, yEnd, e);
      const rot = f.rot + p * f.tumble * 1.45;
      const op = Math.min(1, p / 0.12) * (p > 0.78 ? 1 - (p - 0.78) / 0.22 : 1) * clamp(activeSlow * 1.2, 0, 1);
      setT(f.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + (f.sc * (0.86 + 0.1 * p)).toFixed(3) + ')');
      setO(f.el, Math.max(0, op).toFixed(3));
    }
  }

  function updateBgCards() {
    for (let i = 0; i < bgCards.length; i++) {
      const b = bgCards[i];
      const ph = T * 0.7 + b.ph;
      const dx = Math.sin(ph * 0.8) * 3;
      const dy = Math.sin(ph * 1.1 + 0.5) * 3.5;
      const rot = b.rot + Math.sin(ph) * 2.2;
      setT(b.el, 'translate(' + (b.x + dx).toFixed(2) + ' ' + (b.y + dy).toFixed(2) + ') rotate(' + rot.toFixed(2) + ')' + b.tail);
      setO(b.el, (b.op * (0.86 + 0.14 * (0.5 + 0.5 * Math.sin(ph * 1.4)))).toFixed(3));
    }
  }

  function triggerInputCard() {
    let c = null;
    for (let k = 0; k < inCards.length; k++) {
      const idx = (inputPtr + k) % inCards.length;
      if (inCards[idx].state === 'rest') { c = inCards[idx]; inputPtr = (idx + 1) % inCards.length; break; }
    }
    if (!c) {
      // Партия анкет в лотке закончилась — приходит новая
      for (let i = 0; i < inCards.length; i++) {
        inCards[i].state = 'rest';
        inCards[i].el.style.display = '';
      }
      c = inCards[inputPtr % inCards.length];
      inputPtr = (inputPtr + 1) % inCards.length;
    }
    c.state = 'drop';
    c.dropT0 = T;
    c.dropDur = 0.9;
    c.el.style.display = '';
  }
  function updateInCards() {
    for (let i = 0; i < inCards.length; i++) {
      const c = inCards[i];
      if (c.state === 'rest') {
        setT(c.el, 'translate(' + c.x + ' ' + c.y + ') rotate(' + c.rot + ')' + c.tail);
        setO(c.el, '1');
        continue;
      }
      if (c.state !== 'drop') continue;
      const p = (T - c.dropT0) / c.dropDur;
      if (p >= 1) {
        c.state = 'hidden';
        c.el.style.display = 'none';
        continue;
      }
      const e = p * p * (3 - 2 * p);
      const x = lerp(c.x, 672 + (c.x - 672) * 0.26, e * 0.92) + Math.sin(p * 6 + c.x) * 2.0;
      const y = lerp(c.y, 232, e);
      const rot = c.rot + e * 24;
      const fade = clamp((p - 0.58) / 0.4, 0, 1);
      const op = Math.min(1, p / 0.08) * (1 - fade * fade * (3 - 2 * fade));
      setT(c.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + (1 - 0.1 * e).toFixed(3) + ')' + c.tail);
      setO(c.el, Math.max(0, op).toFixed(3));
    }
  }

  function updateOutEnvs() {
    for (let i = 0; i < outEnvs.length; i++) {
      const b = outEnvs[i];
      const ph = T * b.sp + b.ph;
      const dx = Math.sin(ph) * b.ax;
      const dy = Math.sin(ph * 1.3 + 0.7) * b.ay;
      const rot = b.rot + Math.sin(ph * 1.1) * b.ar;
      setT(b.el, 'translate(' + (b.x + dx).toFixed(2) + ' ' + (b.y + dy).toFixed(2) + ') rotate(' + rot.toFixed(2) + ') scale(' + b.sc + ')');
    }
  }

  function updateGlowAndChest(dt) {
    const pulse = 0.5 + 0.5 * Math.sin(T * 0.8);
    const dim = 1 - 0.35 * dimT;
    setO(E.atmosphere, Math.max(0, (0.25 + 0.09 * pulse) * dim).toFixed(3));
    setT(E.atmosphere, 'translate(673 382) scale(' + (0.97 + 0.04 * pulse).toFixed(3) + ') translate(-673 -382)');
    if (E.inputHaze) setO(E.inputHaze, (0.045 + 0.03 * (0.5 + 0.5 * Math.sin(T * 0.6 + 1))).toFixed(3));
    if (E.arrowsIn) setO(E.arrowsIn, (0.62 + 0.28 * (0.5 + 0.5 * Math.sin(T * 1.6))).toFixed(3));
    if (E.trailsOut) setO(E.trailsOut, (0.56 + 0.3 * (0.5 + 0.5 * Math.sin(T * 1.4 + 1))).toFixed(3));
    if (E.reflections) setO(E.reflections, (0.72 + 0.28 * (0.5 + 0.5 * Math.sin(T * 1.1 + 0.5))).toFixed(3));

    bump *= Math.exp(-dt * 6.5);
    dimT *= Math.exp(-dt * 4.5);
    lid *= Math.exp(-dt * 3.0);
    leverKick *= Math.exp(-dt * 2.2);
    if (bump > 0.002 || lid > 0.002) {
      if (E.chest) setT(E.chest, 'translate(0 ' + (-3.2 * Math.max(bump, lid * 0.65)).toFixed(2) + ')');
      if (E.chestLid) setT(E.chestLid, 'translate(0 ' + (-3.6 * lid).toFixed(2) + ') rotate(' + (-12 * lid).toFixed(2) + ' 704 516)');
    }
    if (lid > 0.002) {
      if (chestBeam) {
        const bl = lid * (0.72 + 0.18 * Math.sin(T * 9)) * (1 - 0.35 * dimT);
        setO(chestBeam, Math.max(0, bl * 0.46).toFixed(3));
        setT(chestBeam, 'translate(674 502) scale(' + (0.66 + 0.44 * lid).toFixed(3) + ' ' + (0.66 + 0.34 * lid).toFixed(3) + ') translate(-674 -502)');
      }
      beamVisible = true;
    } else if (beamVisible) {
      if (chestBeam) setO(chestBeam, '0');
      beamVisible = false;
    }
    // Рычаг на цоколе: качается вокруг пальца, основание остаётся на месте
    if (leverEl) {
      const pk = flipT >= 0 ? (clock - flipT) / 0.5 : 1;
      const ang = -24 + 42 * active + Math.sin(T * 26) * 3.2 * leverKick + (pk < 1 ? 46 * Math.sin(Math.PI * pk) : 0);
      if (Math.abs(ang - lastLeverAng) > 0.035 || leverKick > 0.004 || pk < 1) {
        lastLeverAng = ang;
        setT(leverEl, 'rotate(' + ang.toFixed(2) + ')');
      }
    }
    if (lampAmber && lampGreen) {
      const on = clamp(active, 0, 1);
      const la = (1 - 0.75 * on) * (0.85 + 0.15 * Math.sin(T * 2.2));
      const lg = on * (0.72 + 0.28 * Math.sin(T * 4.5));
      if (Math.abs(la - lastLampA) > 0.03) { lastLampA = la; setO(lampAmber, la.toFixed(3)); }
      if (Math.abs(lg - lastLampG) > 0.03) { lastLampG = lg; setO(lampGreen, lg.toFixed(3)); }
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

  // ── Входящий конверт-анкета падает в верхнюю колбу при новой вакансии ──────
  function spawnArrival() {
    let p = null;
    for (let k = 0; k < arrivals.length; k++) if (!arrivals[k].active) { p = arrivals[k]; break; }
    if (!p) return;
    p.active = true;
    p.t0 = T;
    p.dur = 1.25;
    p.side = Math.random() < 0.5 ? -1 : 1;
    p.p0 = [664 + rand(-10, 10), 238];
    p.c1 = [672 + p.side * 18, 260];
    p.c2 = [642 + p.side * 22, 284];
    p.p3 = [640 + p.side * 18, 318];
    p.rot0 = rand(-28, 28);
    p.rot1 = p.rot0 + rand(65, 130) * p.side;
    p.el.style.display = '';
  }
  function updateArrivals() {
    for (let k = 0; k < arrivals.length; k++) {
      const p = arrivals[k];
      if (!p.active) continue;
      const t = (T - p.t0) / p.dur;
      if (t >= 1) { p.active = false; p.el.style.display = 'none'; continue; }
      let x, y, rot, sc, op;
      if (t < 0.5) {
        const u = t / 0.5;
        const q = cubicAt(p, u);
        x = q[0]; y = q[1];
        rot = lerp(p.rot0, p.rot1, u);
        sc = lerp(0.62, 0.86, u);
        op = Math.min(1, u / 0.18);
      } else {
        // анкета крутится в верхней колбе и уходит в песочную воронку
        const u = (t - 0.5) / 0.5;
        x = p.p3[0] + Math.sin(u * 6.8 + p.side) * 9 * (1 - u * 0.4);
        y = p.p3[1] + u * 66;
        rot = p.rot1 + p.side * u * 150;
        sc = lerp(0.86, 0.55, u);
        op = 1 - Math.pow(u, 2.2);
      }
      setT(p.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + sc.toFixed(2) + ')');
      setO(p.el, Math.max(0, op).toFixed(3));
    }
  }
  function revealChestEnvelope() {
    if (chestFilled >= chestSlots.length) return;
    const s = chestSlots[chestFilled];
    chestFilled++;
    s.el.style.display = '';
    s.el.setAttribute('opacity', '1');
  }

  // ── Конверты-результаты (одобренные анкеты) и вспышки у сундука ────────────
  function spawnFxEnvelope() {
    let p = null;
    for (let k = 0; k < fxEnvs.length; k++) if (!fxEnvs[k].active) { p = fxEnvs[k]; break; }
    if (!p) return;
    const sx = rand(640, 704), sy = rand(446, 468);
    const ex = 674 + rand(-14, 14), ey = 522 + rand(-4, 6);
    p.active = true;
    p.t0 = T;
    p.dur = 1.1;
    p.rot0 = rand(-60, 60);
    p.rot1 = p.rot0 + rand(120, 220) * (Math.random() < 0.5 ? -1 : 1);
    p.p0 = [sx, sy];
    p.c1 = [sx + rand(-24, 24), sy + 20];
    p.c2 = [ex + rand(-24, 24), ey - 24];
    p.p3 = [ex, ey];
    p.el.style.display = '';
  }
  function updateFxEnvs() {
    for (let k = 0; k < fxEnvs.length; k++) {
      const p = fxEnvs[k];
      if (!p.active) continue;
      const t = (T - p.t0) / p.dur;
      if (t >= 1) {
        p.active = false;
        p.el.style.display = 'none';
        revealChestEnvelope();
        burstAt(674, 521, 9);
        bump = 1;
        lid = 1;
        continue;
      }
      const q = cubicAt(p, t);
      const sc = 0.72 + 0.2 * t;
      const rot = lerp(p.rot0, p.rot1, t);
      const op = Math.min(1, t / 0.14) * (t > 0.86 ? 1 - (t - 0.86) / 0.14 : 1);
      setT(p.el, 'translate(' + q[0].toFixed(1) + ' ' + q[1].toFixed(1) + ') rotate(' + rot.toFixed(1) + ') scale(' + sc.toFixed(2) + ')');
      setO(p.el, Math.max(0, op).toFixed(3));
    }
  }
  function burstAt(x, y, n) {
    let ring = null;
    for (let k = 0; k < rings.length; k++) if (!rings[k].active) { ring = rings[k]; break; }
    if (ring) {
      ring.active = true; ring.age = 0; ring.life = 0.74;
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
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 32;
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
      r.el.setAttribute('r', (8 + 52 * e).toFixed(1));
      setO(r.el, ((1 - p) * 0.62).toFixed(3));
    }
    for (let k = 0; k < burstSparks.length; k++) {
      const s = burstSparks[k];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 95 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      setT(s.el, 'translate(' + s.x.toFixed(1) + ' ' + s.y.toFixed(1) + ')');
      setO(s.el, Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
  }

  // ── Логика анкет ───────────────────────────────────────────────────────────
  function chip(text) {
    if (!fxHtml) return;
    const c = document.createElement('span');
    c.className = 'si-why';
    c.textContent = '✕ ' + text;
    fxHtml.append(c);
    setTimeout(() => c.remove(), 1700);
  }
  function updateJobs() {
    if (mode === 'sending' && !queue.length && !jobs.length && T >= nextScan) { // агент перебирает сайты
      if (!REDUCE) triggerInputCard();
      nextScan = T + 2.6;
    }
    if (queue.length && T >= nextCardT) {
      jobs.push({ t0: T, approved: queue.shift(), decided: false, done: false, dueAt: 0 });
      if (!REDUCE) { triggerInputCard(); spawnArrival(); }
      nextCardT = T + 1.8;
    }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const age = T - job.t0;
      if (!job.decided && age >= 0.9) {
        job.decided = true;
        if (job.approved) {
          if (!REDUCE) spawnFxEnvelope();
          job.dueAt = T + 1.15;
        } else {
          dimT = 1;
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

  // ── Ответ компании: из сундука вылетает светящийся конверт ─────────────────
  function makeReply() {
    const g = mk('g', { style: 'display:none' }, E.fx || svg);
    mk('circle', { r: 46, fill: 'url(#hg-speck)', opacity: 0.85 }, g);
    mk('rect', { x: -24, y: -16, width: 48, height: 32, rx: 4, fill: '#eafff2', stroke: '#7ef0b0', 'stroke-width': 2.4 }, g);
    mk('path', { d: 'M-22-13 0 4l22-17', fill: 'none', stroke: '#5ad79a', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, g);
    return { el: g, on: false };
  }
  function updateReplies(dt) {
    if (replyQ > 0 && clock >= nextReply) {
      let r = rep.find(x => !x.on);
      if (!r) { r = makeReply(); rep.push(r); }
      replyQ--; nextReply = clock + 1.1;
      r.on = true; r.t0 = clock; r.side = Math.random() < 0.5 ? -1 : 1; r.el.style.display = '';
      lid = 1; bump = 1; burstAt(674, 506, 10);
      if (repliedEl) repliedEl.animate([{ fill: '#2a1d12', stroke: '#c99e5c' }, { fill: '#1d6b45', stroke: '#8dffc0' }, { fill: '#1d6b45', stroke: '#8dffc0', offset: 0.6 }, { fill: '#2a1d12', stroke: '#c99e5c' }], { duration: 1800 });
    }
    rep.forEach(r => {
      if (!r.on) return;
      const k = (clock - r.t0) / 1.7;
      if (k >= 1) { r.on = false; r.el.style.display = 'none'; return; }
      const e = 1 - Math.pow(1 - k, 2);
      const x = 674 + r.side * (40 * Math.sin(Math.PI * k) + 70 * e), y = 506 - 430 * e;
      setT(r.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + (r.side * (-12 + 20 * Math.sin(k * 9))).toFixed(1) + ') scale(' + (0.7 + 0.5 * Math.sin(Math.PI * Math.min(1, k * 1.4))).toFixed(3) + ')');
      setO(r.el, (k < 0.1 ? k / 0.1 : k > 0.8 ? (1 - k) / 0.2 : 1).toFixed(3));
    });
  }
  const repliesBusy = () => replyQ > 0 || rep.some(r => r.on) || lid > 0.01 || burstSparks.some(q => q.active) || rings.some(q => q.active);
  function replies(n) {
    replyQ = Math.min(4, replyQ + Math.min(n, 4));
    if (nextReply < clock) nextReply = clock;
    wake();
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
    updateSand(every4);
    updateFallEnvs();
    updateArrivals();
    updateGlowAndChest(dt);
    updateFxEnvs();
    updateBursts(dt);
    if (every2) {
      updateGrains();
      updateGears();
      updateInCards();
      updateMotes();
    }
    if (every4) updateTwinkles();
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
    if (actTarget > active) active += (actTarget - active) * Math.min(1, dt * 2.4);
    else active += (actTarget - active) * Math.min(1, dt * 3.4);
    if (actTarget && active > 0.997) active = 1;
    if (!actTarget && active < 0.002) active = 0;
    activeSlow += (active - activeSlow) * Math.min(1, dt * 4.2);
    T += dt * speed;
    clock += dt;
    if (flipT >= 0 && E.core) { // оборот часов: разгон, полный круг, мягкая посадка с покачиванием
      const k = (clock - flipT - 0.25) / 1.3;
      if (k >= 1) { flipT = -1; E.core.removeAttribute('transform'); }
      else if (k > 0) {
        const e = k < 0.85 ? (1 - Math.cos(Math.PI * k / 0.85)) / 2 : 1, wob = k >= 0.85 ? Math.sin((k - 0.85) / 0.15 * Math.PI * 2) * 4 * (1 - k) / 0.15 : 0;
        E.core.setAttribute('transform', 'rotate(' + (360 * e + wob).toFixed(2) + ' 672 372)');
      }
    }
    updateReplies(dt);
    update(dt);
    if (!target && speed === 0 && active === 0 && activeSlow < 0.002 && leverKick < 0.01 && flipT < 0 && !repliesBusy()) { stopLoop(); return; } // агент стоит — сцена стоит
    if (looping) rafId = window.requestAnimationFrame(frame);
  }

  function setMode(m) {
    if (m !== 'idle' && m !== 'sending' && m !== 'paused') m = 'idle';
    const prev = mode;
    mode = m;
    if (m !== prev && !REDUCE) leverKick = 1;
    if (m === 'sending' && prev !== 'sending' && E && modeSeen && !REDUCE) flipT = clock; // пуск: рычаг до упора, часы делают оборот (не при первой загрузке)
    modeSeen = true;
    if (m !== prev) wake();
  }
  function wake() { if (!REDUCE && host && host.offsetWidth) startLoop(); }

  // Латунный счётчик с барабанами на грани цоколя: цифры катятся вперёд, 9 → 0
  function makeDrum(parent, tf, n, icon, ink) {
    const g = mk('g', { transform: tf }, parent);
    const W = 17, H = 24, w = 26 + n * W;
    const plate = mk('rect', { x: -4, y: -H / 2 - 5, width: w + 6, height: H + 10, rx: 6, fill: '#2a1d12', stroke: '#c99e5c', 'stroke-width': 2 }, g);
    if (icon === 'mail') { mk('rect', { x: 2, y: -6, width: 16, height: 12, rx: 2, fill: 'none', stroke: ink, 'stroke-width': 1.8 }, g); mk('path', { d: 'M2-5l8 6 8-6', fill: 'none', stroke: ink, 'stroke-width': 1.8 }, g); }
    else mk('path', { d: 'M3 0l5 5 9-10', fill: 'none', stroke: ink, 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
    const win = mk('rect', { x: 24, y: -H / 2, width: n * W, height: H, rx: 3, fill: '#0e0905' }, g);
    const cp = mk('clipPath', { id: 'si-drum-' + icon }, g); mk('rect', { x: 24, y: -H / 2, width: n * W, height: H }, cp);
    const wheels = mk('g', { 'clip-path': 'url(#si-drum-' + icon + ')' }, g);
    const cols = [];
    for (let i = 0; i < n; i++) {
      if (i) mk('path', { d: 'M' + (24 + i * W) + ' ' + (-H / 2) + 'v' + H, stroke: '#3c2a19', 'stroke-width': 1.5 }, wheels);
      const col = mk('g', {}, wheels);
      for (let k = 0; k <= 10; k++) {
        const t = mk('text', { x: 24 + i * W + W / 2, y: 7 + k * H, 'text-anchor': 'middle', 'font-family': "'JetBrains Mono', 'PT Mono', ui-monospace, monospace", 'font-size': 19, 'font-weight': 700, fill: '#f3e2bd' }, col);
        t.textContent = k % 10;
      }
      col.style.transition = REDUCE ? 'none' : 'transform .8s cubic-bezier(.3,1.3,.5,1)';
      cols.push(col);
    }
    mk('rect', { x: 24, y: -H / 2, width: n * W, height: 7, fill: '#000', opacity: 0.35 }, g);
    mk('rect', { x: 24, y: H / 2 - 7, width: n * W, height: 7, fill: '#000', opacity: 0.35 }, g);
    let cur = -1;
    return {
      plate,
      set(v) {
        v = Math.max(0, Math.min(Math.pow(10, n) - 1, v | 0));
        const up = cur >= 0 && v > cur, ds = String(v).padStart(n, '0');
        cols.forEach((col, i) => {
          const dgt = +ds[i], was = col.dataset.d;
          if (was === String(dgt)) return;
          col.dataset.d = dgt;
          if (up && was !== undefined && dgt < +was && !REDUCE) { // вперёд через 9 → 0, потом тихо на место
            col.style.transform = 'translateY(' + (-10 * H) + 'px)';
            col.addEventListener('transitionend', () => {
              if (col.dataset.d !== String(dgt)) return;
              col.style.transition = 'none'; col.style.transform = 'translateY(' + (-dgt * H) + 'px)';
              col.getBoundingClientRect(); col.style.transition = 'transform .8s cubic-bezier(.3,1.3,.5,1)';
            }, { once: true });
          } else col.style.transform = 'translateY(' + (-dgt * H) + 'px)';
        });
        cur = v;
      }
    };
  }
  function info(d) {
    if (!E || !d) return;
    if (!drums) {
      const box = svg.querySelector('#si-drums');
      drums = { sent: makeDrum(box, 'translate(512 668) rotate(19.3)', 4, 'mail', '#e9c27a'), replied: makeDrum(box, 'translate(706 707) rotate(-19.3) scale(.92)', 3, 'check', '#7ef0b0') };
      repliedEl = drums.replied.plate;
    }
    drums.sent.set(d.sent || 0);
    drums.replied.set(d.replied || 0);
  }
  function verdicts(ok) {
    for (let i = 0; i < Math.min(ok, 4); i++) queue.push(true);
    queue = queue.slice(-6);
    if (!jobs.length && nextCardT < T) nextCardT = T;
    wake();
  }

  // ── Публичный API ──────────────────────────────────────────────────────────
  function unmount() {
    stopLoop();
    clock = 0; replyQ = 0; rep = []; repliedEl = null; nextScan = 0; drums = null; flipT = -1;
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

    el.innerHTML = SVG + '<div class="si-fx" aria-hidden="true"></div>';
    root = el;
    svg = el.querySelector('svg.si-svg');
    fxHtml = el.querySelector('.si-fx');
    host = el.closest('.sites-card') || el;
    bind();
    repliedEl = null; drums = null; flipT = -1; modeSeen = false;
    // часы целиком — в одну группу, чтобы рычаг мог их перевернуть
    const core = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const inCards = svg.querySelector('#hg-input-cards');
    inCards.parentNode.insertBefore(core, inCards);
    ['hg-bottom-cap', 'hg-hourglass', 'hg-supports', 'hg-top-cap', 'hg-input-cards'].forEach(id => { const n = svg.querySelector('#' + id); if (n) core.appendChild(n); });
    E.core = core;

    speed = mode === 'sending' ? 1 : 0;
    queue = []; nextCardT = 0;
    const fit = () => svg && svg.setAttribute('viewBox', host.clientWidth / Math.max(1, host.clientHeight) < 1.3 ? '402 66 540 672' : '42 66 1260 672');
    fit();
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(fit); ro.observe(host); cleanup.push(() => ro.disconnect()); }

    if (REDUCE) {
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

  window.SitesHourglassStage = { mount, update: updateProps, info, verdicts, replies, unmount };
})();
