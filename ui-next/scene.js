// Сцена «Конвейер резюме» для блока HH.
// Единая SVG-сцена, управляемая конечным автоматом (state machine).
//
// Цепочка одного листочка (последовательно, без наложений):
//   EXTRACTED (extracting)      — лист плавно выезжает из папки и ложится на ленту;
//   MOVING_TO_SCAN (feeding)    — едет по ленте к точке под штампом (ролики крутятся);
//   SCANNING (scanning)         — лента стоит, робот опускает штамп, вспышка/вердикт;
//   APPROVED / REJECTED         — едет по верхней рампе в шлюз «ОТПРАВЛЕНО» или
//                                 вниз по жёлобу в корзину «ОТСЕВ».
//
// Публичный API (совместим с прежним Scene и дополнен):
//   mount / set / push / burst / pushJob / resolveJob / setJobStatus /
//   counts / note / envelope / clear / on / state / queue / sent / cut / jobState.
//
// pushJob({ id, status: 'pending' | 'approved' | 'rejected', ... })
//   — ставит вакансию в очередь; 'pending' ждёт resolveJob(id, 'approved' | 'rejected').
// push(ev) — обёртка: status = ev.reason ? 'rejected' : 'approved'.
(function () {
  'use strict';

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="cv-svg" viewBox="39 39 1266 678" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <title>Конвейер резюме</title>
  <desc>Робот со штампом, оператор, красные папки и две ветки сортировочного конвейера.</desc>
  <defs>
    <clipPath id="cv-frame"><rect x="39" y="39" width="1266" height="678" rx="0"/></clipPath>
    <radialGradient id="cv-border-bg"><stop stop-color="#222a35"/><stop offset="1" stop-color="#10151d"/></radialGradient>
    <radialGradient id="cv-room" cx=".51" cy=".61" r=".66"><stop stop-color="#422d36"/><stop offset=".47" stop-color="#232733"/><stop offset="1" stop-color="#111925"/></radialGradient>
    <radialGradient id="cv-heat"><stop stop-color="#ff644c" stop-opacity=".65"/><stop offset=".35" stop-color="#eb4035" stop-opacity=".27"/><stop offset="1" stop-color="#ff5148" stop-opacity="0"/></radialGradient>
    <radialGradient id="cv-green-glow"><stop stop-color="#94ffb5" stop-opacity=".73"/><stop offset="1" stop-color="#55dca4" stop-opacity="0"/></radialGradient>
    <radialGradient id="cv-vignette" cx=".53" cy=".57" r=".67"><stop offset=".48" stop-color="#050913" stop-opacity="0"/><stop offset="1" stop-color="#050913" stop-opacity=".44"/></radialGradient>
    <linearGradient id="cv-steel" x2=".62" y2="1"><stop stop-color="#4a5363"/><stop offset=".46" stop-color="#2c3645"/><stop offset="1" stop-color="#131e2b"/></linearGradient>
    <linearGradient id="cv-edge" x1="0" y1="1" x2=".85" y2="0"><stop stop-color="#d06d65"/><stop offset=".42" stop-color="#6a525d"/><stop offset="1" stop-color="#465467"/></linearGradient>
    <linearGradient id="cv-red-metal" x2=".56" y2=".84"><stop stop-color="#9f5b60"/><stop offset=".29" stop-color="#674b55"/><stop offset=".64" stop-color="#303c4c"/><stop offset="1" stop-color="#151e2a"/></linearGradient>
    <linearGradient id="cv-belt"><stop stop-color="#3c4653"/><stop offset=".56" stop-color="#75565d"/><stop offset=".83" stop-color="#a9605c"/><stop offset="1" stop-color="#5a4b54"/></linearGradient>
    <linearGradient id="cv-branch" x1="0" y1="1" x2=".86" y2="0"><stop stop-color="#785056"/><stop offset=".56" stop-color="#4e555e"/><stop offset="1" stop-color="#3f5a5b"/></linearGradient>
    <linearGradient id="cv-folder" x1=".16" y1="1" x2=".77" y2="0"><stop stop-color="#ae342f"/><stop offset=".45" stop-color="#e24738"/><stop offset=".87" stop-color="#fa6857"/><stop offset="1" stop-color="#ff9580"/></linearGradient>
    <linearGradient id="cv-paper-red" x2=".3" y2="1"><stop stop-color="#fff0dd"/><stop offset=".48" stop-color="#ffbbac"/><stop offset="1" stop-color="#f08578"/></linearGradient>
    <linearGradient id="cv-paper-green" x2=".3" y2="1"><stop stop-color="#e5ffe1"/><stop offset=".46" stop-color="#c4eccb"/><stop offset="1" stop-color="#95cfac"/></linearGradient>
    <linearGradient id="cv-chute" x2=".85" y2="1"><stop stop-color="#80545f"/><stop offset=".46" stop-color="#434652"/><stop offset="1" stop-color="#253541"/></linearGradient>
    <g id="cv-roller"><circle r="10" fill="#303d4c" stroke="#566170" stroke-width="2"/><circle r="5.5" fill="#1a2735"/></g>
    <g id="cv-rivet"><circle r="4.2" fill="#435262"/></g>
    <g id="cv-bolt-joint"><circle r="21" fill="url(#cv-edge)" stroke="#231e27" stroke-width="2.7"/><circle r="15" fill="url(#cv-steel)" stroke="#1b2631" stroke-width="2.4"/><circle r="9" fill="#526171" stroke="#111e2a" stroke-width="2"/></g>
    <g id="cv-profile-ink" fill="currentColor">
      <rect x="9" y="8" width="25" height="24" rx="1.5" opacity=".36"/>
      <path d="M16 16a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Zm-3 14c0-11 17-11 17 0Z" opacity=".74"/>
      <path d="M40 11h24m-24 7h22m-22 7h19M9 39h53m-53 6h48m-48 6h39" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".61"/>
    </g>
    <g id="cv-sheet-approved">
      <path d="M0 0h63l11 10v58H0Z" fill="#142e2d" opacity=".58" transform="translate(3 7)"/>
      <path d="M0 3h63l11 10v58H0Z" fill="#78b795"/>
      <path d="M0 0h63l11 10v58H0Z" fill="url(#cv-paper-green)"/>
      <path d="M63 0v10h11" fill="#9ec9ad"/>
      <use href="#cv-profile-ink" color="#52846a"/>
      <path d="m33 57 6 4 12-8" fill="none" stroke="#448468" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>
    </g>
    <g id="cv-sheet-red">
      <path d="M0 3h63l11 10v58H0Z" fill="#c1645b"/>
      <path d="M0 0h63l11 10v58H0Z" fill="url(#cv-paper-red)"/>
      <path d="M63 0v10h11" fill="#e79988"/>
      <use href="#cv-profile-ink" color="#b84e47"/>
    </g>
    <g id="cv-folder-back">
      <path d="M7 61 8 7Q8 0 14 0h29l10 8h42q7 0 7 7l-3 49Z" fill="#a63c38" stroke="#612b2d" stroke-width="2"/>
      <path d="M16 15h76q5 0 5 5v48H17Z" fill="#f2a99f" stroke="#d66d64" stroke-width="2"/>
    </g>
    <path id="cv-folder-front" d="M1 24q-1-6 5-6h43q4 0 7 6h33q5 0 6 6l5 44H9Q5 74 4 67Z"/>
  
    <linearGradient id="cv-belt-uni" gradientUnits="userSpaceOnUse" x1="39" y1="0" x2="1272" y2="0">
      <stop offset="0" stop-color="#2e3744"/><stop offset=".26" stop-color="#3a3f4c"/><stop offset=".46" stop-color="#5a444f"/>
      <stop offset=".6" stop-color="#6f4b53"/><stop offset=".73" stop-color="#7a5258"/><stop offset=".86" stop-color="#4e404c"/><stop offset="1" stop-color="#303845"/>
    </linearGradient>
    <linearGradient id="cv-portal-fade" gradientUnits="userSpaceOnUse" x1="1100" y1="0" x2="1126" y2="0">
      <stop offset="0" stop-color="#071019" stop-opacity="0"/><stop offset="1" stop-color="#071019" stop-opacity="1"/>
    </linearGradient>
    <clipPath id="cv-belt-clip"><path d="M39 445H778.5A28.5 28.5 0 0 1 778.5 502H39Z"/></clipPath>
    <clipPath id="cv-accepted-clip"><path d="M783.8 444.5 785.4 444.5 786.8 444.5 788.2 444.4 789.6 444.4 791.0 444.3 792.4 444.2 793.7 444.1 795.1 443.9 796.5 443.8 797.9 443.6 799.3 443.4 800.7 443.2 802.0 443.0 803.4 442.7 804.8 442.4 806.1 442.2 807.5 441.9 808.9 441.5 810.2 441.2 811.6 440.9 812.9 440.5 814.3 440.1 815.6 439.7 816.9 439.3 818.2 438.8 819.6 438.4 845.9 429.0 872.3 419.6 898.6 410.2 925.0 400.8 951.3 391.4 977.7 382.0 1004.1 372.7 1030.4 363.3 1056.8 353.9 1083.1 344.5 1085.2 343.8 1087.2 343.1 1089.3 342.5 1091.3 341.8 1093.4 341.2 1095.5 340.6 1097.6 340.1 1099.7 339.6 1101.8 339.1 1103.9 338.6 1106.0 338.2 1108.1 337.8 1110.2 337.4 1112.4 337.0 1114.5 336.7 1116.6 336.4 1118.8 336.1 1120.9 335.9 1123.1 335.7 1125.2 335.5 1127.4 335.4 1129.5 335.2 1131.7 335.1 1133.8 335.1 1136.0 335.0 1138.1 335.0 1145.9 335.0 1153.6 335.0 1161.3 335.0 1169.1 335.0 1176.8 335.0 1184.5 335.0 1192.3 335.0 1200.0 335.0 1208.2 391.8 1215.7 388.4 1221.9 383.0 1226.4 376.0 1228.7 368.1 1228.7 359.9 1226.4 352.0 1221.9 345.0 1215.7 339.6 1208.2 336.2 1200.0 393.0 1192.3 393.0 1184.5 393.0 1176.8 393.0 1169.1 393.0 1161.3 393.0 1153.6 393.0 1145.9 393.0 1138.2 393.0 1136.8 393.0 1135.4 393.0 1134.0 393.1 1132.6 393.1 1131.2 393.2 1129.8 393.3 1128.4 393.4 1127.0 393.6 1125.6 393.7 1124.2 393.9 1122.9 394.1 1121.5 394.3 1120.1 394.5 1118.7 394.8 1117.4 395.1 1116.0 395.3 1114.6 395.6 1113.3 396.0 1111.9 396.3 1110.6 396.6 1109.2 397.0 1107.9 397.4 1106.6 397.8 1105.2 398.2 1103.9 398.7 1102.6 399.1 1076.2 408.5 1049.9 417.9 1023.5 427.3 997.2 436.7 970.8 446.1 944.4 455.5 918.1 464.8 891.7 474.2 865.4 483.6 839.0 493.0 837.0 493.7 834.9 494.4 832.9 495.0 830.8 495.7 828.7 496.3 826.7 496.9 824.6 497.4 822.5 497.9 820.4 498.4 818.3 498.9 816.2 499.3 814.0 499.7 811.9 500.1 809.8 500.5 807.7 500.8 805.5 501.1 803.4 501.4 801.2 501.6 799.1 501.8 796.9 502.0 794.8 502.1 792.6 502.3 790.5 502.4 788.3 502.4 786.2 502.5 784.2 502.5 776.0 501.4 768.5 498.0 762.2 492.6 757.7 485.7 755.3 477.8 755.3 469.6 757.5 461.6 762.0 454.7 768.2 449.2 775.6 445.7Z"/></clipPath>
    <clipPath id="cv-chute-clip"><path d="M784.3 465.0 787.9 465.0 791.8 465.2 795.6 465.4 799.5 465.8 803.4 466.2 807.2 466.7 811.0 467.3 814.9 468.1 818.6 468.9 822.4 469.8 826.2 470.8 829.9 471.9 833.6 473.0 837.3 474.3 840.9 475.7 844.5 477.1 848.1 478.7 851.6 480.3 855.1 482.0 858.5 483.8 861.9 485.7 865.3 487.7 868.5 489.7 871.8 491.8 890.7 504.6 909.6 517.4 928.5 530.1 947.4 542.9 966.4 555.6 985.3 568.4 1004.2 581.1 1023.1 593.9 999.8 642.0 1007.4 643.3 1015.0 642.3 1022.1 639.3 1028.0 634.4 1032.3 628.0 1034.6 620.7 1034.8 613.0 1032.8 605.6 1028.8 599.1 992.9 638.7 974.0 625.9 955.1 613.1 936.2 600.4 917.2 587.6 898.3 574.9 879.4 562.1 860.5 549.4 841.6 536.6 839.5 535.2 837.3 533.9 835.1 532.6 832.9 531.3 830.6 530.2 828.3 529.0 826.0 528.0 823.7 527.0 821.3 526.0 818.9 525.1 816.5 524.3 814.1 523.5 811.7 522.8 809.2 522.1 806.7 521.5 804.2 521.0 801.7 520.5 799.2 520.1 796.7 519.8 794.2 519.5 791.6 519.3 789.1 519.1 786.5 519.0 783.7 519.0 776.1 517.8 769.1 514.5 763.4 509.4 759.3 502.9 757.2 495.5 757.3 487.8 759.6 480.5 763.8 474.1 769.7 469.1 776.7 466.0Z"/></clipPath>
  </defs>
  <g clip-path="url(#cv-frame)">
    <rect x="39" y="39" width="1266" height="678" fill="url(#cv-room)"/>
    <g id="cv-architecture" fill="none">
      <path d="M123 39v678m62-678v306m269-306v256m404-256v163m160-163v126m163-126v678m-39-270v252M304 39l44 40 44-40m225 0 36 38m276-38 48 41m56-5 40-36" stroke="#131e2a" stroke-width="6" opacity=".88"/>
      <path d="M354 96v414m721-409v578M44 534h1257" stroke="#4c5161" stroke-width="4" opacity=".25"/>
      <path d="M433 38v98q0 34-38 34H273q-48 0-48 46v31m251-209v117q0 34-40 34H272q-29 0-29 27v33" stroke="#101923" stroke-width="11"/>
      <path d="M474 151q0 38-40 38H274q-30 0-30 29v20" stroke="#845459" stroke-width="3" opacity=".64"/>
      <path d="M1012 40v91q0 43 45 43h248" stroke="#101923" stroke-width="27"/>
      <path d="M1177 43v128q0 45 43 45h86" stroke="#382f39" stroke-width="6"/>
      <path d="M1178 168q-1 47 42 47h86" stroke="#795252" stroke-width="2" opacity=".59"/>
      <path d="M130 89v151m-7-71h13m-14 30h14m863-63h28m31 24v33m39-26v27" stroke="#533d42" stroke-width="6" opacity=".52"/>
    </g>
    <ellipse id="cv-stamp-atmosphere" cx="691" cy="426" rx="275" ry="245" fill="url(#cv-heat)" opacity=".64"/>
    <g id="cv-wall-lights" fill="#aab6c3" opacity=".59">
      <path d="M410 216v9m-4-5h8m102 17h6m-3-3v6m-67 37v7m-4-4h8m98 1v4m-2-2h4m-227 91v7m-3-4h7m710-142v4m-2-2h4m-216 92v5m-2-2h5m401 156v8m-4-4h8" stroke="#aab6c3" stroke-width="1"/>
      <path d="m499 305 1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm415-113 1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm76 95 1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm-130 7 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" fill="#f77d72"/>
      <circle cx="574" cy="361" r="2" fill="#d78c89"/><circle cx="944" cy="294" r="1.2"/>
    </g>

    <g id="cv-left-equipment">
      <path d="M271 303h93q17 0 17 17v127H271Z" fill="#30303b" stroke="#51424c" stroke-width="3"/>
      <path d="M298 326h23m-23 11h17m-17 12h24m14-10h26m-26 17h26" stroke="#55414a" stroke-width="5" stroke-linecap="round"/>
      <g id="cv-equipment-lights" fill="#f56b61"><circle cx="321" cy="337" r="4"/><circle cx="340" cy="324" r="5"/><circle cx="358" cy="324" r="5"/></g>
      <path d="M38 242h225q20 0 20 22v193H38Z" fill="url(#cv-red-metal)" stroke="#4f4651" stroke-width="2"/>
      <path d="M38 243h202q21 0 21 23v181H38Z" fill="url(#cv-steel)"/>
      <path d="M39 318h77q16 0 16 15v109H39Z" fill="#101a25"/>
      <path d="M39 335h54q10 0 10 10v97H39Z" fill="#2a3441"/>
      <path d="M42 270h89m-89 12h89m-89 11h89m81-25v33m14-33v33m15-33v33" fill="none" stroke="#101b28" stroke-width="5" stroke-linecap="round"/>
      <path d="M158 320h85m-85 13h85" stroke="#161e29" stroke-width="2.5"/>
      <g id="cv-main-red-light">
        <circle cx="174" cy="285" r="26" fill="url(#cv-heat)"/><circle cx="174" cy="285" r="17" fill="#681f27" stroke="#4d4249" stroke-width="2"/>
        <circle cx="174" cy="285" r="12" fill="#ff574c"/><circle cx="174" cy="285" r="7" fill="#ff8a71"/>
        <rect x="238" y="284" width="5" height="18" rx="2.5" fill="#fb6859"/><circle cx="225" cy="324" r="4" fill="#a95956"/>
      </g>
    </g>

    <g id="cv-overhead-rail">
      <path d="M39 73h1266v21H39Z" fill="#171f2d" stroke="#374252" stroke-width="2"/>
      <path d="M39 74h1266v5H39Z" fill="#445162" opacity=".63"/>
      <path d="M39 88h1266" stroke="url(#cv-edge)" stroke-width="3" opacity=".8"/>
      <path d="M272 90h656" stroke="#ed695c" stroke-width="9" opacity=".10"/>
      <path d="M272 90h656" stroke="#ed695c" stroke-width="3.5" opacity=".2"/>
      <path d="M272 90h656" stroke="#ed695c" stroke-width="2" opacity=".36"/>
    </g>
    <g id="cv-robot" stroke-linejoin="round">
      <g id="cv-robot-cables" fill="none" stroke="#111923" stroke-width="5">
        <path d="M857 89q-2 93-74 100m15-92q25 115-2 132-24 17-56-5m-46 20q-6-73 51-67"/>
        <path d="M801 117q10 48 8 76" stroke="#a36363" stroke-width="1.25" opacity=".52"/>
      </g>
      <g id="cv-robot-carriage">
        <path d="M727 110h69l-8 19q-3 8-12 8h-37q-9 0-11-8Z" fill="url(#cv-red-metal)" stroke="#212b36" stroke-width="2"/>
        <path d="M708 82h110l-5 27q-2 11-13 11h-78q-10 0-12-10Z" fill="url(#cv-steel)" stroke="#1a2431" stroke-width="2"/>
        <path d="M709 93q0 24 10 25h70" fill="none" stroke="#b5605c" stroke-width="2.4"/>
        <rect x="704" y="59" width="119" height="35" rx="8" fill="url(#cv-steel)" stroke="#151d29" stroke-width="3"/>
        <path d="M705 69v16q0 8 10 8h94" fill="none" stroke="#895259" stroke-width="2"/>
        <circle cx="722" cy="76" r="7" fill="#415363" stroke="#152130" stroke-width="2.5"/><circle cx="804" cy="76" r="7" fill="#415363" stroke="#152130" stroke-width="2.5"/>
      </g>
      <g id="cv-robot-shoulder">
        <path d="M742 136h38v50l-19 20-18-20Z" fill="url(#cv-steel)" stroke="#111e29" stroke-width="3"/>
        <path d="M744 139v39" stroke="#ad5c60" stroke-width="2.2"/>
      </g>
      <g id="cv-robot-upper-arm">
        <path d="m751 180 25 25-94 71-27-25Z" fill="url(#cv-red-metal)" stroke="#1d222e" stroke-width="3"/>
        <path d="m663 249 90-68" stroke="#de7e70" stroke-width="2.4" opacity=".82"/>
        <path d="m688 249 72-53" stroke="#738190" stroke-width="1.5" opacity=".42"/>
        <use href="#cv-bolt-joint" x="762" y="190"/>
      </g>
      <g id="cv-robot-forearm" transform="rotate(16.4 667 263)">
        <path d="m657 265 27-14 14 60-31 9Z" fill="url(#cv-red-metal)" stroke="#23232f" stroke-width="3"/>
        <path d="m659 278 10 39 24-7" fill="none" stroke="#c87571" stroke-width="2"/>
        <use href="#cv-bolt-joint" transform="translate(667 263) scale(.95)"/>
      </g>
      <g id="cv-stamp" transform="translate(-27 0)">
        <path d="M686 313h16v29h-16Z" fill="url(#cv-red-metal)" stroke="#202734" stroke-width="2"/>
        <rect x="672" y="337" width="45" height="18" rx="6" fill="url(#cv-steel)" stroke="#242531" stroke-width="2"/>
        <path d="M645 359q0-8 9-8h80q8 0 8 8v19h-97Z" fill="url(#cv-red-metal)" stroke="#292631" stroke-width="2"/>
        <path d="M646 374v-15q0-7 9-7h56" fill="none" stroke="#eb897c" stroke-width="2.2"/>
        <rect x="644" y="374" width="99" height="11" rx="4" fill="#fa6256" opacity=".18"/>
        <rect x="649" y="377" width="89" height="6" rx="2" fill="#fa6256" opacity=".55"/>
        <rect x="649" y="375" width="89" height="7" rx="2" fill="#ff7a64"/>
      </g>
    </g>

    <g id="cv-belt-supports" fill="#172331" stroke="#101923" stroke-width="3">
      <path d="M807 532h28v192h-28Zm61-4h25v196h-25Zm266-98h20v296h-20Zm42-9h22v305h-22Z"/>
      <path d="M810 552h22v172h-22Zm326-108h6v240h-6Zm41-8h5v288h-5Z" fill="#394655" stroke="none"/>
      <path d="M721 547q13 62 70 77 38 9 83-18m-392-68v60q0 37-36 37h-52m117-115v56q0 24-27 24H375m810-145q24 77 88 76h31" fill="none" stroke-width="6"/>
      <path d="M39 598h61q20 0 20 23v104m-82-100h61q22 0 22 22v77" fill="none" stroke-width="12"/>
    </g>
    <g id="cv-reject-chute" stroke-linejoin="round">
      <path d="M784.5 457.0 788.2 457.1 792.4 457.2 796.5 457.5 800.7 457.8 804.8 458.3 809.0 458.9 813.1 459.5 817.2 460.3 821.3 461.2 825.4 462.1 829.4 463.2 833.4 464.4 837.4 465.7 841.3 467.0 845.3 468.5 849.1 470.1 853.0 471.7 856.8 473.5 860.5 475.3 864.2 477.2 867.9 479.3 871.5 481.4 875.0 483.6 878.5 485.9 897.4 498.6 916.3 511.4 935.2 524.2 954.2 536.9 973.1 549.7 992.0 562.4 1010.9 575.2 1029.8 587.9 996.2 657.4 1007.1 659.3 1018.1 657.9 1028.3 653.5 1036.9 646.5 1043.1 637.3 1046.5 626.7 1046.7 615.6 1043.8 604.9 1038.0 595.4 986.2 652.6 967.3 639.9 948.4 627.1 929.4 614.3 910.5 601.6 891.6 588.8 872.7 576.1 853.8 563.3 834.9 550.6 833.0 549.3 831.1 548.1 829.2 547.0 827.2 545.9 825.2 544.9 823.2 543.9 821.1 542.9 819.1 542.0 817.0 541.2 814.9 540.4 812.7 539.7 810.6 539.0 808.4 538.3 806.3 537.8 804.1 537.2 801.9 536.8 799.7 536.4 797.5 536.0 795.2 535.7 793.0 535.4 790.7 535.3 788.5 535.1 786.2 535.0 783.5 535.0 772.6 533.3 762.5 528.5 754.2 521.2 748.3 511.8 745.3 501.1 745.5 490.0 748.7 479.4 754.8 470.1 763.3 462.9 773.5 458.4Z" transform="translate(6 12)" fill="#0b1018" opacity=".45"/>
      <path d="M784.5 457.0 788.2 457.1 792.4 457.2 796.5 457.5 800.7 457.8 804.8 458.3 809.0 458.9 813.1 459.5 817.2 460.3 821.3 461.2 825.4 462.1 829.4 463.2 833.4 464.4 837.4 465.7 841.3 467.0 845.3 468.5 849.1 470.1 853.0 471.7 856.8 473.5 860.5 475.3 864.2 477.2 867.9 479.3 871.5 481.4 875.0 483.6 878.5 485.9 897.4 498.6 916.3 511.4 935.2 524.2 954.2 536.9 973.1 549.7 992.0 562.4 1010.9 575.2 1029.8 587.9 996.2 657.4 1007.1 659.3 1018.1 657.9 1028.3 653.5 1036.9 646.5 1043.1 637.3 1046.5 626.7 1046.7 615.6 1043.8 604.9 1038.0 595.4 986.2 652.6 967.3 639.9 948.4 627.1 929.4 614.3 910.5 601.6 891.6 588.8 872.7 576.1 853.8 563.3 834.9 550.6 833.0 549.3 831.1 548.1 829.2 547.0 827.2 545.9 825.2 544.9 823.2 543.9 821.1 542.9 819.1 542.0 817.0 541.2 814.9 540.4 812.7 539.7 810.6 539.0 808.4 538.3 806.3 537.8 804.1 537.2 801.9 536.8 799.7 536.4 797.5 536.0 795.2 535.7 793.0 535.4 790.7 535.3 788.5 535.1 786.2 535.0 783.5 535.0 772.6 533.3 762.5 528.5 754.2 521.2 748.3 511.8 745.3 501.1 745.5 490.0 748.7 479.4 754.8 470.1 763.3 462.9 773.5 458.4Z" fill="#141e2a" stroke="#344352" stroke-width="3.4"/>
      <path id="cv-chute-surface" d="M784.3 465.0 787.9 465.0 791.8 465.2 795.6 465.4 799.5 465.8 803.4 466.2 807.2 466.7 811.0 467.3 814.9 468.1 818.6 468.9 822.4 469.8 826.2 470.8 829.9 471.9 833.6 473.0 837.3 474.3 840.9 475.7 844.5 477.1 848.1 478.7 851.6 480.3 855.1 482.0 858.5 483.8 861.9 485.7 865.3 487.7 868.5 489.7 871.8 491.8 890.7 504.6 909.6 517.4 928.5 530.1 947.4 542.9 966.4 555.6 985.3 568.4 1004.2 581.1 1023.1 593.9 999.8 642.0 1007.4 643.3 1015.0 642.3 1022.1 639.3 1028.0 634.4 1032.3 628.0 1034.6 620.7 1034.8 613.0 1032.8 605.6 1028.8 599.1 992.9 638.7 974.0 625.9 955.1 613.1 936.2 600.4 917.2 587.6 898.3 574.9 879.4 562.1 860.5 549.4 841.6 536.6 839.5 535.2 837.3 533.9 835.1 532.6 832.9 531.3 830.6 530.2 828.3 529.0 826.0 528.0 823.7 527.0 821.3 526.0 818.9 525.1 816.5 524.3 814.1 523.5 811.7 522.8 809.2 522.1 806.7 521.5 804.2 521.0 801.7 520.5 799.2 520.1 796.7 519.8 794.2 519.5 791.6 519.3 789.1 519.1 786.5 519.0 783.7 519.0 776.1 517.8 769.1 514.5 763.4 509.4 759.3 502.9 757.2 495.5 757.3 487.8 759.6 480.5 763.8 474.1 769.7 469.1 776.7 466.0Z" fill="url(#cv-belt-uni)" stroke="#6b505a" stroke-width="3.2"/>
      <path d="M810.2 468.8 819.5 470.7 828.8 473.2 837.8 476.2 846.7 479.8 855.3 483.9 863.6 488.5 871.5 493.6 878.2 498.1 884.8 502.5 891.4 507.0 898.0 511.5 904.6 515.9 911.3 520.4 917.9 524.9 924.5 529.3 931.1 533.8 937.7 538.3 944.4 542.7 951.0 547.2 957.6 551.7 964.2 556.1 970.9 560.6 977.5 565.1 984.1 569.5 990.7 574.0 997.3 578.5 1004.0 582.9" fill="none" stroke="#d6a7ad" stroke-width="1.3" stroke-linecap="round" opacity=".24"/>
      <path d="M801.1 534.6 806.6 535.8 812.0 537.3 817.4 539.2 822.6 541.4 827.7 543.9 832.6 546.7 837.9 550.2 844.4 554.6 851.0 559.0 857.5 563.4 864.1 567.9 870.7 572.3 877.2 576.7 883.8 581.1 890.3 585.6 896.9 590.0 903.5 594.4 910.0 598.8 916.6 603.3 923.1 607.7 929.7 612.1 936.3 616.5 942.8 621.0 949.4 625.4 955.9 629.8 962.5 634.2 969.1 638.6" fill="none" stroke="#4c5868" stroke-width="2.4" stroke-linecap="round" opacity=".75"/>
      <g id="cv-rejected-resume" transform="matrix(.78 -.28 .91 .83 840 522)">
        <use href="#cv-sheet-red"/>
        <path d="m32 53 14 9m0-9-14 9" stroke="#bd5148" fill="none" stroke-width="2.7" stroke-linecap="round"/>
      </g>
    </g>
    <g id="cv-accepted-belt" stroke-linejoin="round">
      <path d="M783.7 437.5 785.2 437.5 786.5 437.5 787.7 437.4 788.9 437.4 790.2 437.3 791.4 437.2 792.6 437.1 793.9 437.0 795.1 436.8 796.3 436.7 797.6 436.5 798.8 436.3 800.0 436.1 801.2 435.9 802.4 435.7 803.6 435.4 804.9 435.2 806.1 434.9 807.3 434.6 808.5 434.3 809.6 433.9 810.8 433.6 812.0 433.2 813.2 432.9 814.4 432.5 815.5 432.0 841.9 422.7 868.2 413.3 894.6 403.9 921.0 394.5 947.3 385.1 973.7 375.7 1000.0 366.4 1026.4 357.0 1052.8 347.6 1079.1 338.2 1081.3 337.4 1083.5 336.7 1085.7 336.0 1087.9 335.3 1090.1 334.7 1092.4 334.1 1094.6 333.5 1096.9 332.9 1099.1 332.4 1101.4 331.9 1103.6 331.4 1105.9 331.0 1108.2 330.6 1110.5 330.2 1112.8 329.8 1115.1 329.5 1117.4 329.2 1119.7 329.0 1122.0 328.7 1124.3 328.5 1126.6 328.4 1128.9 328.2 1131.2 328.1 1133.5 328.1 1135.8 328.0 1138.1 328.0 1145.9 328.0 1153.6 328.0 1161.3 328.0 1169.1 328.0 1176.8 328.0 1184.5 328.0 1192.3 328.0 1200.0 328.0 1211.6 408.3 1222.2 403.5 1231.0 395.8 1237.3 386.0 1240.6 374.8 1240.6 363.2 1237.3 352.0 1231.0 342.2 1222.2 334.5 1211.6 329.7 1200.0 410.0 1192.3 410.0 1184.5 410.0 1176.8 410.0 1169.1 410.0 1161.3 410.0 1153.6 410.0 1145.9 410.0 1138.2 410.0 1136.9 410.0 1135.7 410.0 1134.4 410.1 1133.2 410.1 1132.0 410.2 1130.7 410.3 1129.5 410.4 1128.3 410.5 1127.0 410.7 1125.8 410.8 1124.6 411.0 1123.4 411.2 1122.1 411.4 1120.9 411.6 1119.7 411.8 1118.5 412.1 1117.3 412.3 1116.1 412.6 1114.9 412.9 1113.7 413.2 1112.5 413.6 1111.3 413.9 1110.1 414.3 1109.0 414.6 1107.8 415.0 1106.6 415.5 1080.3 424.8 1053.9 434.2 1027.5 443.6 1001.2 453.0 974.8 462.4 948.5 471.8 922.1 481.1 895.8 490.5 869.4 499.9 843.0 509.3 840.9 510.1 838.7 510.8 836.5 511.5 834.2 512.2 832.0 512.8 829.8 513.4 827.5 514.0 825.3 514.6 823.0 515.1 820.8 515.6 818.5 516.1 816.2 516.5 814.0 516.9 811.7 517.3 809.4 517.7 807.1 518.0 804.8 518.3 802.5 518.5 800.2 518.8 797.9 519.0 795.6 519.1 793.3 519.3 790.9 519.4 788.6 519.4 786.3 519.5 784.3 519.5 772.7 517.9 762.1 513.1 753.2 505.6 746.8 495.8 743.5 484.6 743.4 472.9 746.6 461.7 752.8 451.9 761.6 444.2 772.2 439.2Z" transform="translate(6 14)" fill="#0b1018" opacity=".45"/>
      <path d="M783.7 437.5 785.2 437.5 786.5 437.5 787.7 437.4 788.9 437.4 790.2 437.3 791.4 437.2 792.6 437.1 793.9 437.0 795.1 436.8 796.3 436.7 797.6 436.5 798.8 436.3 800.0 436.1 801.2 435.9 802.4 435.7 803.6 435.4 804.9 435.2 806.1 434.9 807.3 434.6 808.5 434.3 809.6 433.9 810.8 433.6 812.0 433.2 813.2 432.9 814.4 432.5 815.5 432.0 841.9 422.7 868.2 413.3 894.6 403.9 921.0 394.5 947.3 385.1 973.7 375.7 1000.0 366.4 1026.4 357.0 1052.8 347.6 1079.1 338.2 1081.3 337.4 1083.5 336.7 1085.7 336.0 1087.9 335.3 1090.1 334.7 1092.4 334.1 1094.6 333.5 1096.9 332.9 1099.1 332.4 1101.4 331.9 1103.6 331.4 1105.9 331.0 1108.2 330.6 1110.5 330.2 1112.8 329.8 1115.1 329.5 1117.4 329.2 1119.7 329.0 1122.0 328.7 1124.3 328.5 1126.6 328.4 1128.9 328.2 1131.2 328.1 1133.5 328.1 1135.8 328.0 1138.1 328.0 1145.9 328.0 1153.6 328.0 1161.3 328.0 1169.1 328.0 1176.8 328.0 1184.5 328.0 1192.3 328.0 1200.0 328.0 1211.6 408.3 1222.2 403.5 1231.0 395.8 1237.3 386.0 1240.6 374.8 1240.6 363.2 1237.3 352.0 1231.0 342.2 1222.2 334.5 1211.6 329.7 1200.0 410.0 1192.3 410.0 1184.5 410.0 1176.8 410.0 1169.1 410.0 1161.3 410.0 1153.6 410.0 1145.9 410.0 1138.2 410.0 1136.9 410.0 1135.7 410.0 1134.4 410.1 1133.2 410.1 1132.0 410.2 1130.7 410.3 1129.5 410.4 1128.3 410.5 1127.0 410.7 1125.8 410.8 1124.6 411.0 1123.4 411.2 1122.1 411.4 1120.9 411.6 1119.7 411.8 1118.5 412.1 1117.3 412.3 1116.1 412.6 1114.9 412.9 1113.7 413.2 1112.5 413.6 1111.3 413.9 1110.1 414.3 1109.0 414.6 1107.8 415.0 1106.6 415.5 1080.3 424.8 1053.9 434.2 1027.5 443.6 1001.2 453.0 974.8 462.4 948.5 471.8 922.1 481.1 895.8 490.5 869.4 499.9 843.0 509.3 840.9 510.1 838.7 510.8 836.5 511.5 834.2 512.2 832.0 512.8 829.8 513.4 827.5 514.0 825.3 514.6 823.0 515.1 820.8 515.6 818.5 516.1 816.2 516.5 814.0 516.9 811.7 517.3 809.4 517.7 807.1 518.0 804.8 518.3 802.5 518.5 800.2 518.8 797.9 519.0 795.6 519.1 793.3 519.3 790.9 519.4 788.6 519.4 786.3 519.5 784.3 519.5 772.7 517.9 762.1 513.1 753.2 505.6 746.8 495.8 743.5 484.6 743.4 472.9 746.6 461.7 752.8 451.9 761.6 444.2 772.2 439.2Z" fill="#141e2a" stroke="#344352" stroke-width="3.4"/>
      <path id="cv-accepted-surface" d="M783.8 444.5 785.4 444.5 786.8 444.5 788.2 444.4 789.6 444.4 791.0 444.3 792.4 444.2 793.7 444.1 795.1 443.9 796.5 443.8 797.9 443.6 799.3 443.4 800.7 443.2 802.0 443.0 803.4 442.7 804.8 442.4 806.1 442.2 807.5 441.9 808.9 441.5 810.2 441.2 811.6 440.9 812.9 440.5 814.3 440.1 815.6 439.7 816.9 439.3 818.2 438.8 819.6 438.4 845.9 429.0 872.3 419.6 898.6 410.2 925.0 400.8 951.3 391.4 977.7 382.0 1004.1 372.7 1030.4 363.3 1056.8 353.9 1083.1 344.5 1085.2 343.8 1087.2 343.1 1089.3 342.5 1091.3 341.8 1093.4 341.2 1095.5 340.6 1097.6 340.1 1099.7 339.6 1101.8 339.1 1103.9 338.6 1106.0 338.2 1108.1 337.8 1110.2 337.4 1112.4 337.0 1114.5 336.7 1116.6 336.4 1118.8 336.1 1120.9 335.9 1123.1 335.7 1125.2 335.5 1127.4 335.4 1129.5 335.2 1131.7 335.1 1133.8 335.1 1136.0 335.0 1138.1 335.0 1145.9 335.0 1153.6 335.0 1161.3 335.0 1169.1 335.0 1176.8 335.0 1184.5 335.0 1192.3 335.0 1200.0 335.0 1208.2 391.8 1215.7 388.4 1221.9 383.0 1226.4 376.0 1228.7 368.1 1228.7 359.9 1226.4 352.0 1221.9 345.0 1215.7 339.6 1208.2 336.2 1200.0 393.0 1192.3 393.0 1184.5 393.0 1176.8 393.0 1169.1 393.0 1161.3 393.0 1153.6 393.0 1145.9 393.0 1138.2 393.0 1136.8 393.0 1135.4 393.0 1134.0 393.1 1132.6 393.1 1131.2 393.2 1129.8 393.3 1128.4 393.4 1127.0 393.6 1125.6 393.7 1124.2 393.9 1122.9 394.1 1121.5 394.3 1120.1 394.5 1118.7 394.8 1117.4 395.1 1116.0 395.3 1114.6 395.6 1113.3 396.0 1111.9 396.3 1110.6 396.6 1109.2 397.0 1107.9 397.4 1106.6 397.8 1105.2 398.2 1103.9 398.7 1102.6 399.1 1076.2 408.5 1049.9 417.9 1023.5 427.3 997.2 436.7 970.8 446.1 944.4 455.5 918.1 464.8 891.7 474.2 865.4 483.6 839.0 493.0 837.0 493.7 834.9 494.4 832.9 495.0 830.8 495.7 828.7 496.3 826.7 496.9 824.6 497.4 822.5 497.9 820.4 498.4 818.3 498.9 816.2 499.3 814.0 499.7 811.9 500.1 809.8 500.5 807.7 500.8 805.5 501.1 803.4 501.4 801.2 501.6 799.1 501.8 796.9 502.0 794.8 502.1 792.6 502.3 790.5 502.4 788.3 502.4 786.2 502.5 784.2 502.5 776.0 501.4 768.5 498.0 762.2 492.6 757.7 485.7 755.3 477.8 755.3 469.6 757.5 461.6 762.0 454.7 768.2 449.2 775.6 445.7Z" fill="url(#cv-belt-uni)" stroke="#6b505a" stroke-width="3.2"/>
      <path d="M798.3 444.9 805.7 443.7 813.1 441.9 820.4 439.6 829.3 436.4 838.3 433.2 847.2 430.0 856.2 426.8 865.2 423.6 874.1 420.4 883.1 417.2 892.1 414.0 901.0 410.8 910.0 407.6 918.9 404.5 927.9 401.3 936.9 398.1 945.8 394.9 954.8 391.7 963.7 388.5 972.7 385.3 981.7 382.1 990.6 378.9 999.6 375.7 1008.5 372.5 1017.5 369.4 1026.5 366.2 1035.4 363.0 1044.4 359.8 1053.4 356.6 1062.3 353.4 1071.3 350.2 1080.2 347.0 1090.4 343.6 1101.4 340.6 1112.7 338.4 1124.1 337.0 1135.5 336.4 1145.5 336.4 1155.0 336.4 1164.5 336.4 1174.0 336.4" fill="none" stroke="#d6a7ad" stroke-width="1.4" stroke-linecap="round" opacity=".26"/>
      <g id="cv-accepted-rollers"><use href="#cv-roller" transform="translate(834.0 430.8) scale(0.66)"/><use href="#cv-rivet" x="864.9" y="419.3"/><use href="#cv-roller" transform="translate(896.2 408.6) scale(0.66)"/><use href="#cv-rivet" x="926.2" y="397.5"/><use href="#cv-roller" transform="translate(957.4 386.8) scale(0.66)"/><use href="#cv-rivet" x="987.4" y="375.7"/><use href="#cv-roller" transform="translate(1018.6 365.0) scale(0.66)"/><use href="#cv-rivet" x="1045.8" y="354.9"/></g>
      <g id="cv-conveyor-rail">
        <path d="M792.4 438.1 799.1 437.3 805.8 436.0 812.3 434.2 819.9 431.6 828.9 428.3 838.0 425.1 847.0 421.9 856.1 418.7 865.1 415.4 874.2 412.2 883.3 409.0 892.3 405.8 901.4 402.6 910.4 399.3 919.5 396.1 928.5 392.9 937.6 389.7 946.6 386.4 955.7 383.2 964.7 380.0 973.8 376.8 982.8 373.5 991.9 370.3 1000.9 367.1 1010.0 363.9 1019.0 360.6 1028.1 357.4 1037.2 354.2 1046.2 351.0 1055.3 347.8 1064.3 344.5 1073.4 341.3 1083.3 337.8 1095.3 334.3 1107.4 331.7 1119.8 330.0 1132.2 329.1 1143.2 329.0 1152.8 329.0 1162.4 329.0 1172.0 329.0" fill="none" stroke="#0e1926" stroke-width="7.5" stroke-linecap="round"/>
        <path d="M792.4 438.1 799.1 437.3 805.8 436.0 812.3 434.2 819.9 431.6 828.9 428.3 838.0 425.1 847.0 421.9 856.1 418.7 865.1 415.4 874.2 412.2 883.3 409.0 892.3 405.8 901.4 402.6 910.4 399.3 919.5 396.1 928.5 392.9 937.6 389.7 946.6 386.4 955.7 383.2 964.7 380.0 973.8 376.8 982.8 373.5 991.9 370.3 1000.9 367.1 1010.0 363.9 1019.0 360.6 1028.1 357.4 1037.2 354.2 1046.2 351.0 1055.3 347.8 1064.3 344.5 1073.4 341.3 1083.3 337.8 1095.3 334.3 1107.4 331.7 1119.8 330.0 1132.2 329.1 1143.2 329.0 1152.8 329.0 1162.4 329.0 1172.0 329.0" fill="none" stroke="#556579" stroke-width="2.2" stroke-linecap="round"/>
      </g>
    </g>
    <g id="cv-main-belt" stroke-linejoin="round">
      <path id="cv-main-surface" d="M39 445H778.5A28.5 28.5 0 0 1 778.5 502H39Z" fill="url(#cv-belt-uni)" stroke="#6b505a" stroke-width="3.6"/>
      <path d="M64 447.2H776A26 26 0 0 1 801.5 470" fill="none" stroke="#d6a7ad" stroke-width="1.4" stroke-linecap="round" opacity=".26"/>
      <path d="M39 502H784.5A23 23 0 0 1 784.5 548H39Z" fill="#141e2a" stroke="#344352" stroke-width="4.5"/>
      <path d="M39 503.5H783.5A21.5 21.5 0 0 1 805 525" fill="none" stroke="url(#cv-edge)" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M40 545H784" stroke="#4c5868" stroke-width="3.6" stroke-linecap="round"/>
      <g id="cv-main-rollers">
        <use href="#cv-roller" x="105" y="525"/><use href="#cv-roller" x="463" y="525"/><use href="#cv-roller" x="559" y="525"/><use href="#cv-roller" x="655" y="525"/><use href="#cv-roller" x="747" y="525"/>
        <use href="#cv-rivet" x="58" y="525"/><use href="#cv-rivet" x="415" y="525"/><use href="#cv-rivet" x="511" y="525"/><use href="#cv-rivet" x="608" y="525"/><use href="#cv-rivet" x="702" y="525"/>
      </g>
      <rect x="716" y="490" width="18" height="62" rx="9" fill="url(#cv-edge)" stroke="#2e3b4b" stroke-width="2"/>
      <circle cx="725" cy="499" r="3.2" fill="#263340"/><circle cx="725" cy="543" r="3.2" fill="#263340"/>
      <g id="cv-fork-drum">
        <circle cx="788" cy="478" r="32" fill="#0b1018" opacity=".5"/>
        <circle cx="784" cy="473.5" r="32" fill="url(#cv-steel)" stroke="#243241" stroke-width="3.5"/>
        <circle cx="784" cy="473.5" r="24" fill="none" stroke="#182431" stroke-width="2.4"/>
        <circle cx="784" cy="473.5" r="24" fill="none" stroke="#516174" stroke-width="1" opacity=".5" transform="translate(0 -.8)"/>
        <circle cx="784" cy="473.5" r="13" fill="url(#cv-edge)" stroke="#1c2733" stroke-width="2.4"/>
        <circle cx="784" cy="473.5" r="5.5" fill="#1f2c3a" stroke="#111c28" stroke-width="1.6"/>
        <circle cx="784" cy="456" r="2.4" fill="#3a4a5c"/><circle cx="801.5" cy="473.5" r="2.4" fill="#3a4a5c"/>
        <circle cx="784" cy="491" r="2.4" fill="#3a4a5c"/><circle cx="766.5" cy="473.5" r="2.4" fill="#3a4a5c"/>
      </g>
    </g>

    <g id="cv-incoming-folders" stroke-linejoin="round">
      <g id="cv-folder-1" transform="translate(67 401) scale(.98)">
        <use href="#cv-folder-back"/><use href="#cv-folder-front" fill="url(#cv-folder)" stroke="#a94d46" stroke-width="1.5"/>
      </g>
      <g id="cv-folder-2" transform="translate(209 401) scale(.99)">
        <use href="#cv-folder-back"/><use href="#cv-folder-front" fill="url(#cv-folder)" stroke="#b8534b" stroke-width="1.5"/>
      </g>
      <g id="cv-folder-3" transform="translate(350 400)">
        <use href="#cv-folder-back"/>
        <g id="cv-folder-3-resume">
          <use href="#cv-sheet-red" transform="translate(20 -32)"/>
          <use href="#cv-sheet-red" transform="translate(12 -22)"/>
        </g>
        <use href="#cv-folder-front" transform="translate(0 -3) scale(1 1.07)" fill="url(#cv-folder)" stroke="#db6054" stroke-width="1.7"/>
      </g>
      <g id="cv-folder-4" transform="translate(496 397) scale(1.015)">
        <use href="#cv-folder-back"/><use href="#cv-folder-front" transform="translate(0 -2) scale(1 1.06)" fill="url(#cv-folder)" stroke="#d86256" stroke-width="1.5"/>
      </g>
    </g>
    <g id="cv-stamp-sparks" fill="none" stroke="#fb8a78" stroke-width="2.5" stroke-linecap="round" transform="translate(-27 -2)">
      <ellipse cx="705" cy="447" rx="105" ry="60" fill="url(#cv-heat)" stroke="none"/>
      <path d="m656 413-33-21m39 26-29-5m31 17-17-2m100-32 12-18m-2 16 25-30m-20 45 19-11m-21 22 7-2" opacity=".86"/>
      <path d="m641 400 8 6m113-9 17-20m-24 49 3-4" stroke="#ffd9bf" stroke-width="1.2"/>
    </g>
    <g id="cv-stamped-resume" transform="matrix(.83 .15 -.79 .81 667 418)">
      <use href="#cv-sheet-red"/>
      <path d="m33 56 6 4 12-8" fill="none" stroke="#ba4f47" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <g id="cv-approved-resumes">
      <use id="cv-approved-1" href="#cv-sheet-approved" transform="matrix(.96 .18 -.88 .65 847 429)"/>
      <use id="cv-approved-2" href="#cv-sheet-approved" transform="matrix(.75 .30 -1 .70 1008 364)"/>
      <use id="cv-approved-3" href="#cv-sheet-approved" transform="matrix(.83 -.13 .54 .43 1080 352) scale(1.11 .94)"/>
    </g>

    <g id="cv-output-terminal" stroke-linejoin="round">
      <rect x="1112" y="250" width="164" height="164" rx="22" fill="#070b12" opacity=".5"/>
      <rect x="1106" y="238" width="164" height="164" rx="20" fill="url(#cv-steel)" stroke="#26313e" stroke-width="3"/>
      <rect x="1118" y="247" width="140" height="15" rx="7.5" fill="#3d4f63" opacity=".55"/>
      <path d="M1126 254.5H1250" stroke="#7391a8" stroke-width="1.3" opacity=".45" stroke-linecap="round"/>
      <rect x="1124" y="272" width="130" height="108" rx="12" fill="#131f2c" stroke="#2c3b4a" stroke-width="2"/>
      <rect x="1138" y="286" width="74" height="7" rx="3.5" fill="#1d3b35" stroke="#2f5f55" stroke-width="1"/>
      <path d="M1144 289.5H1206" stroke="#6ee0a0" stroke-width="1.5" stroke-linecap="round" opacity=".65"/>
      <path d="M1138 310h104M1138 318h96M1138 326h86" stroke="#223443" stroke-width="2.6" stroke-linecap="round" opacity=".75"/>
      <path d="M1138 360h62M1138 368h48" stroke="#2a3a48" stroke-width="3" stroke-linecap="round" opacity=".7"/>
      <g id="cv-terminal-lights">
        <circle cx="1236" cy="297" r="17" fill="url(#cv-green-glow)"/><circle cx="1236" cy="297" r="5.5" fill="#9ff0b8"/>
        <circle cx="1236" cy="337" r="13" fill="url(#cv-green-glow)"/><circle cx="1236" cy="337" r="4.2" fill="#8fe4ab"/>
      </g>
      <path d="M1258 284v84" stroke="#1b2733" stroke-width="2" opacity=".6"/>
      <circle cx="1120" cy="268" r="2" fill="#58707f"/><circle cx="1130" cy="268" r="2" fill="#58707f"/>
      <rect x="1082" y="320" width="78" height="88" rx="24" fill="url(#cv-steel)" stroke="#26313e" stroke-width="3"/>
      <rect x="1090" y="328" width="62" height="72" rx="17" fill="#071019" stroke="#0f1c28" stroke-width="2"/>
      <rect x="1093" y="331" width="56" height="66" rx="14" fill="none" stroke="#3f8f74" stroke-width="1.4" opacity=".35"/>
    </g>

    
    <g id="cv-reject-bin" stroke-linejoin="round">
      <path d="M966 656 Q960 642 976 635 L1042 611 Q1054 606 1068 606 H1188 Q1206 606 1204 622 L1192 666 Q1190 678 1176 683 L1148 692 V717 H988 Q972 717 974 703 Z" fill="#1a2430" stroke="#3b333c" stroke-width="3"/>
      <path d="M982 652 Q980 641 994 636 L1048 617 Q1058 613 1070 613 H1178 Q1192 613 1190 625 L1178 660 Q1176 670 1164 675 L1134 686 H1002 Q988 686 986 674 Z" fill="#0e1823" stroke="#594551" stroke-width="2.5"/>
      <path d="M1026 646 1058 626 1090 638 1084 664 1040 668Z" fill="#a75f58"/>
      <path d="M1058 626 1090 638 1084 664 1058 646Z" fill="#6f454a"/>
      <g id="cv-rejected-bin-resume" transform="translate(1101 595) rotate(24) scale(.83)">
        <use href="#cv-sheet-red"/>
      </g>
      <path d="M978 671 H1146 L1139 717 H985 Z" fill="url(#cv-red-metal)" stroke="#2a303c" stroke-width="2.5"/>
      <rect x="966" y="659" width="184" height="18" rx="7" fill="url(#cv-steel)" stroke="#3d3944" stroke-width="2"/>
      <path d="M976 663.5H1138" stroke="#a46164" stroke-width="3" stroke-linecap="round"/>
    </g>

    <g id="cv-console" stroke-linejoin="round">
      <path d="M220 570h146v154H232Z" fill="url(#cv-steel)" stroke="#141e2a" stroke-width="3"/>
      <path d="M365 577l42-85v232h-43Z" fill="#141f2a" stroke="#111c26" stroke-width="3"/>
      <path d="m257 493 150-3-53 121H207Z" fill="url(#cv-chute)" stroke="#33333e" stroke-width="3"/>
      <path d="m258 493 149-3" stroke="#b9706c" stroke-width="3.5"/>
      <path d="M221 583h138l-9 28H213Z" fill="#354453"/>
      <path d="m272 503 63 1-20 40h-64Z" fill="#222431" stroke="#191e2b" stroke-width="2.5"/>
      <g id="cv-console-screen">
        <path d="m275 509 53 1-15 28h-54Z" fill="#f17160"/>
        <path d="m268 529 10-7 7 4 10-11 8 9 16-9" fill="none" stroke="#ffb39a" stroke-width="1.6"/>
      </g>
      <path d="M344 506h12l-4 6h-12Zm16 0h12l-4 6h-12Zm-23 10h12l-4 6h-12Zm16 0h12l-4 6h-12Zm-23 10h12l-4 7h-12Zm16 0h12l-4 7h-12Z" fill="#fa7c69"/>
      <path d="m248 559 6-1-11 14h-6Zm14 0 7-1-11 14h-7Zm14 0h7l-11 14h-7Zm13 0h7l-10 14h-7Z" fill="#252933"/>
      <g id="cv-console-buttons" fill="#f66e58" stroke="#593338" stroke-width="2">
        <ellipse cx="316" cy="565" rx="9" ry="7" transform="rotate(-22 316 565)"/><ellipse cx="338" cy="564" rx="9" ry="7" transform="rotate(-22 338 564)"/>
      </g>
      <path d="m378 644 20-14m-20 23 20-14m-20 23 20-14m-20 23 20-14" stroke="#374655" stroke-width="2.5"/>
    </g>
    <g id="cv-operator">
      <g id="cv-operator-legs" fill="#091520">
        <path d="M151 565h79q5 46 8 77l5 81h-44l-7-87-10 87h-37l6-70Z"/>
        <path d="M194 615q6 45 7 106m28-135 9 115" fill="none" stroke="#222e3c" stroke-width="2.2"/>
      </g>
      <g id="cv-operator-torso">
        <path d="M177 432q15-12 36-7l15 9q18 13 22 37l-13 47-2 56q-26 19-84 5l-3-39q-18-8-13-31l13-50q7-20 29-27Z" fill="#0a1723" stroke="#111d28" stroke-width="2"/>
        <path d="M177 433q16-12 36-7l14 8q13 10 19 29m-10 117 4 57" fill="none" stroke="#8f5355" stroke-width="2.2"/>
      </g>
      <g id="cv-operator-head">
        <path d="m188 419-4-19q-6-19 10-31 11-8 27-3 13 7 23 5l-1 12-7 8-1 16q-2 15-15 21l-1 9-38-4Z" fill="#0b1722"/>
        <path d="M243 372q4 10-7 19l-1 17q-2 15-15 20" fill="none" stroke="#a36061" stroke-width="2"/>
        <path d="M221 410q-8-5-5-10 3-4 7 2l3 7Z" fill="#273442"/>
        <path d="M235 392q-8 10-6 18l-8 13 6 4q10-10 8-20Z" fill="#35414c" opacity=".71"/>
        <path d="m182 426 35 5 9 9-49-5Z" fill="#111d28"/>
      </g>
      <g id="cv-operator-arm">
        <path d="M224 452q12-3 20 13l22 55 39 18 18-3q11 0 18 8l-3 5-10-3 6 8-5 2-10-6-17 7-50-12q-9-3-14-16l-19-47q-9-21 5-29Z" fill="#0b1722"/>
        <path d="M237 453q7 5 10 16l19 51 39 17 17-3q10 1 16 7" fill="none" stroke="url(#cv-edge)" stroke-width="2.5"/>
        <path d="m247 528 12 12 41 14" fill="none" stroke="#283746" stroke-width="1.8" opacity=".75"/>
      </g>
    </g>
    <g id="cv-fx"></g>
    <rect x="39" y="39" width="1266" height="678" fill="url(#cv-vignette)" pointer-events="none"/>
  </g>
</svg>
`;

  // ── Утилиты ────────────────────────────────────────────────────────────────
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const easeOutQuad = t => 1 - (1 - t) * (1 - t);
  const smooth01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const matStr = m => 'matrix(' + m[0].toFixed(4) + ' ' + m[1].toFixed(4) + ' ' + m[2].toFixed(4) + ' ' + m[3].toFixed(4) + ' ' + m[4].toFixed(2) + ' ' + m[5].toFixed(2) + ')';
  const lerpL = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
  const rotL = (deg, s) => { const r = deg * Math.PI / 180, c = Math.cos(r) * s, sn = Math.sin(r) * s; return [c, sn, -sn, c]; };
  const poseMat = (x, y, L) => [L[0], L[1], L[2], L[3], x, y];
  const NS = 'http://www.w3.org/2000/svg';
  function mk(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function setT(el, v) { if (el) el.setAttribute('transform', v); }
  function setO(el, v) { if (el) el.setAttribute('opacity', v); }

  // ── Конфиг ключевых точек сцены (viewBox 39 39 1266 678) ───────────────────
  // Все координаты собраны здесь, чтобы легко подогнать под SVG.
  const PATH_POINTS = {
    entry: { x: 70, y: 452 },            // лист появляется слева (за оператором/пультом)
    beltDrop: { x: 420, y: 452 },        // лист выехал на открытую часть ленты
    scan: { x: 667, y: 452 },            // точка проверки строго под штампом
    fork: { x: 792, y: 450 },            // развилка после штампа
    gate: { x: 1080, y: 362 },           // вход в туннель-портал шлюза
    gateInside: { x: 1184, y: 356 },     // лист полностью скрылся в шлюзе
    approvedTrack: [                     // центры листа по верхней рампе
      { x: 792, y: 450 },
      { x: 841, y: 431 },
      { x: 980, y: 386 },
      { x: 1067, y: 358 },
      { x: 1184, y: 356 }
    ],
    rejectedTrack: [                     // центры листа по жёлобу
      { x: 792, y: 450 },
      { x: 852, y: 535 },
      { x: 900, y: 567 },
      { x: 946, y: 594 }
    ],
    chuteEnd: { x: 946, y: 594 },
    binSlots: [                          // места стопки в корзине «ОТСЕВ»
      { x: 1112, y: 632, deg: 24, s: 0.83 },
      { x: 1088, y: 644, deg: 8, s: 0.80 },
      { x: 1062, y: 650, deg: -8, s: 0.78 }
    ]
  };

  // Линейные части аффинных матриц листа [a, b, c, d] (перспектива «лёжа на ленте»)
  const SHEET_L = {
    belt: [0.78, 0.14, -0.74, 0.75],
    approved: [
      [0.96, 0.18, -0.88, 0.65],
      [0.75, 0.30, -1.00, 0.70],
      [0.9213, -0.1443, 0.5076, 0.4042]
    ],
    chute: [0.78, -0.28, 0.91, 0.83],
    bin: rotL(24, 0.83)
  };

  // Длительности фаз (секунды при скорости 1)
  const DUR = {
    extract: 0.95,       // плавный выезд листа слева по ленте
    feed: 0.85,          // движение по ленте до штампа
    scanDown: 0.42,      // плавное опускание манипулятора
    scanHold: 0.38,      // штамп опущен, вспышка/вердикт
    scanUp: 0.42,        // плавный подъём манипулятора
    apprBelt: 0.32,      // от штампа до развилки
    apprRamp: 1.15,      // по верхней рампе в шлюз
    rejBelt: 0.32,       // от штампа до развилки
    rejChute: 0.82,      // вниз по жёлобу
    rejFall: 0.55        // падение в корзину
  };

  const REASONS_FALLBACK = 'не прошло фильтр';
  const STATES = ['extracting', 'feeding', 'scanning', 'approved', 'rejected'];

  // ── Состояние и события (совместимо с прежним Scene) ───────────────────────
  const S = { st: 'pause', sent: 0, cut: 0, note: false, envId: null, h: {} };
  const emit = (n, ...a) => (S.h[n] || []).forEach(f => { try { f(...a); } catch (e) { /* обработчик не должен ломать сцену */ } });

  // ── Переменные движка ──────────────────────────────────────────────────────
  let host = null, svg = null, fxHtml = null, E = null;
  let looping = false, rafId = 0, tick = 0, io = null;
  let RT = 0, last = 0, speed = 0;
  let pressClock = 0, stampFlash = 0, terminalFlash = 0, rejectFlash = 0, flashKick = 0;
  let flashColor = 'green';
  let mainDist = 0, accDist = 0, chuteDist = 0, lastMainDist = -1, lastAccDist = -1, lastChuteDist = -1;
  let loopsStarted = false;

  // Слои и динамические элементы
  let sheetLayer = null, fgLayer = null;
  let beltMarks = null, acceptedMarks = null, chuteMarks = null, pressRod = null;
  let rollersMain = [], rollersAcc = [];
  let binFront = null;
  let sheetPool = [], binStack = [], activeSheet = null;
  let flashGreen = null, flashRed = null;
  let bursts = [], motes = [];
  let spotSmoke = null;

  // Очередь и активная вакансия
  let activeJob = null;
  const waitQ = [];
  let jobSeq = 0;
  let reducedBusy = false;

  const queueSize = () => waitQ.length + (activeJob ? 1 : 0);

  // ── SVG-помощники ──────────────────────────────────────────────────────────
  function catmull1(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }
  function pathPoint(pts, t) {
    const n = pts.length - 1;
    const u = clamp(t, 0, 1) * n;
    const i = Math.min(Math.floor(u), n - 1);
    const f = u - i;
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, n)];
    return { x: catmull1(p0.x, p1.x, p2.x, p3.x, f), y: catmull1(p0.y, p1.y, p2.y, p3.y, f) };
  }
  function pathLinear(pts, t) {
    const n = pts.length - 1;
    const u = clamp(t, 0, 1) * n;
    const i = Math.min(Math.floor(u), n - 1);
    const f = u - i;
    return { x: lerp(pts[i].x, pts[i + 1].x, f), y: lerp(pts[i].y, pts[i + 1].y, f) };
  }
  function matAlong(mats, t) {
    const n = mats.length - 1;
    const u = clamp(t, 0, 1) * n;
    const i = Math.min(Math.floor(u), n - 1);
    const f = u - i;
    return lerpL(mats[i], mats[i + 1], f);
  }

  // ── Слои сцены: папки (зад/перед), листы, передний план ────────────────────
  function createSheetEl() {
    // Внешняя группа без transform — к ней применяется clipPath шлюза в мировых
    // координатах; внутренняя группа двигается матрицей листа.
    const g = mk('g', { class: 'cv-sheet' }, null);
    const inner = mk('g', {}, g);
    const neutral = mk('g', { transform: 'translate(-37 -35.5)' }, inner);
    mk('use', { href: '#cv-sheet-red' }, neutral);
    const cross = mk('path', { d: 'm32 53 14 9m0-9-14 9', fill: 'none', stroke: '#a63a33', 'stroke-width': 3.2, 'stroke-linecap': 'round' }, neutral);
    cross.style.display = 'none';
    const approved = mk('g', { transform: 'translate(-38.5 -37.5)' }, inner);
    mk('use', { href: '#cv-sheet-approved' }, approved);
    approved.style.display = 'none';
    g._cv = { inner, neutral, approved, cross };
    g.style.display = 'none';
    g.setAttribute('opacity', '0');
    return g;
  }
  function setSheetLook(el, look) {
    const r = el._cv;
    if (!r) return;
    if (look === 'approved') {
      r.neutral.style.display = 'none';
      r.approved.style.display = '';
    } else if (look === 'rejected') {
      r.neutral.style.display = '';
      r.approved.style.display = 'none';
      r.cross.style.display = '';
    } else {
      r.neutral.style.display = '';
      r.approved.style.display = 'none';
      r.cross.style.display = 'none';
    }
  }
  function acquireSheet() {
    let el = sheetPool.pop();
    if (!el) el = createSheetEl();
    el.style.display = '';
    el.removeAttribute('clip-path');
    el.setAttribute('data-role', 'active');
    setSheetLook(el, 'neutral');
    sheetLayer.appendChild(el);
    return el;
  }
  function releaseSheet(el) {
    if (!el) return;
    el.style.display = 'none';
    el.setAttribute('opacity', '0');
    el.removeAttribute('clip-path');
    el.removeAttribute('data-role');
    delete el._cvSlot;
    sheetPool.push(el);
  }
  function clearBinStack() {
    while (binStack.length) releaseSheet(binStack.pop().el);
  }

  function bind() {
    const q = id => svg.querySelector('#' + id);
    const defs = svg.querySelector('defs');
    const fxG = q('cv-fx');

    // базовые ссылки для фона/пульта/индикаторов
    E = {
      fx: fxG,
      walls: q('cv-wall-lights'), atmosphere: q('cv-stamp-atmosphere'), mainRed: q('cv-main-red-light'),
      equipLights: q('cv-equipment-lights') ? Array.from(q('cv-equipment-lights').children) : [],
      terminalLights: q('cv-terminal-lights'),
      termLights: [],
      rejectBin: q('cv-reject-bin'), rejectBinFront: null,
      consoleScreen: q('cv-console-screen'), consoleButtons: q('cv-console-buttons'),
      opTorso: q('cv-operator-torso'), opHead: q('cv-operator-head'), opArm: q('cv-operator-arm'),
      overhead: q('cv-overhead-rail'), cables: q('cv-robot-cables'),
      upperArm: q('cv-robot-upper-arm'), forearm: q('cv-robot-forearm'),
      stamp: q('cv-stamp'), stampSparks: q('cv-stamp-sparks'),
      bins: []
    };
    const tl = q('cv-terminal-lights');
    if (tl) E.termLights = Array.from(tl.children);
    const cb = q('cv-console-buttons');
    E.buttons = cb ? Array.from(cb.children) : [];

    // Папки убраны из сцены в любом режиме
    const foldersG = q('cv-incoming-folders');
    if (foldersG) foldersG.style.display = 'none';

    if (REDUCE) {
      // В reduced-motion оставляем статичную графику (листы уже на новых ветках).
      return;
    }

    // 1. Скрываем исходные статичные листы
    ['cv-stamped-resume', 'cv-approved-resumes', 'cv-rejected-resume', 'cv-rejected-bin-resume'].forEach(id => {
      const n = q(id);
      if (n) n.style.display = 'none';
    });

    // 2. Слой листов — под пультом и оператором, но над лентами/жёлобами/корзиной:
    //    лист выезжает слева из-за пульта и плавно появляется на ленте.
    sheetLayer = mk('g', { id: 'cv-sheet-layer' }, null);
    const consoleG = q('cv-console');
    if (consoleG && consoleG.parentNode) consoleG.parentNode.insertBefore(sheetLayer, consoleG);
    else fxG.parentNode.insertBefore(sheetLayer, fxG);
    // Передний план (робот, искры штампа, стенка корзины) — перед cv-fx
    fgLayer = mk('g', { id: 'cv-fg-layer' }, null);
    fxG.parentNode.insertBefore(fgLayer, fxG);

    // 4. Подвижная разметка лент (насечки) — единый стиль для всех веток
    beltMarks = mk('g', { id: 'cv-belt-marks', 'clip-path': 'url(#cv-belt-clip)' }, null);
    let dDark = '', dLight = '';
    for (let x = -220; x <= 1280; x += 44) {
      dDark += 'M' + x + ' 444l-12 75';
      dLight += 'M' + (x + 4) + ' 444l-12 75';
    }
    mk('path', { d: dDark, stroke: '#12131c', 'stroke-width': 3, opacity: 0.44, fill: 'none' }, beltMarks);
    mk('path', { d: dLight, stroke: '#c9a3a3', 'stroke-width': 1.1, opacity: 0.15, fill: 'none' }, beltMarks);
    const mainBelt = q('cv-main-belt');
    if (mainBelt) mainBelt.insertBefore(beltMarks, mainBelt.children[1] || null);

    // Верхняя рампа: та же поверхность и та же бегущая текстура (угол рампы 19.6°)
    const accBelt = q('cv-accepted-belt');
    const accWrap = mk('g', { id: 'cv-accepted-marks-wrap', 'clip-path': 'url(#cv-accepted-clip)' }, null);
    const accRot = mk('g', { transform: 'rotate(-19.6 880 448.7)' }, accWrap);
    acceptedMarks = mk('g', { id: 'cv-accepted-marks' }, accRot);
    let aDark = '', aLight = '';
    for (let x = 560; x <= 1240; x += 44) {
      aDark += 'M' + x + ' 408l-11 86';
      aLight += 'M' + (x + 4) + ' 408l-11 86';
    }
    mk('path', { d: aDark, stroke: '#12131c', 'stroke-width': 3, opacity: 0.44, fill: 'none' }, acceptedMarks);
    mk('path', { d: aLight, stroke: '#c9a3a3', 'stroke-width': 1.1, opacity: 0.15, fill: 'none' }, acceptedMarks);
    if (accBelt) {
      const accRollers = q('cv-accepted-rollers');
      if (accRollers) accBelt.insertBefore(accWrap, accRollers);
      else accBelt.appendChild(accWrap);
    }

    // Нижний жёлоб: та же бегущая текстура, повёрнутая по углу спуска (34°)
    const chuteG = q('cv-reject-chute');
    const chuteSurface = q('cv-chute-surface');
    if (chuteG && chuteSurface) {
      const chWrap = mk('g', { id: 'cv-chute-marks-wrap', 'clip-path': 'url(#cv-chute-clip)' }, null);
      const chRot = mk('g', { transform: 'rotate(34 900 543.4)' }, chWrap);
      chuteMarks = mk('g', { id: 'cv-chute-marks' }, chRot);
      let cDark = '', cLight = '';
      for (let x = 680; x <= 1088; x += 44) {
        cDark += 'M' + x + ' 504l-11 80';
        cLight += 'M' + (x + 4) + ' 504l-11 80';
      }
      mk('path', { d: cDark, stroke: '#12131c', 'stroke-width': 3, opacity: 0.44, fill: 'none' }, chuteMarks);
      mk('path', { d: cLight, stroke: '#c9a3a3', 'stroke-width': 1.1, opacity: 0.15, fill: 'none' }, chuteMarks);
      chuteSurface.parentNode.insertBefore(chWrap, chuteSurface.nextSibling);
    }

    // 5. Ролики: собираем центры и масштабы, крутим только при движении листа
    function collectRollers(groupId, arr) {
      const g = q(groupId);
      if (!g) return;
      Array.from(g.children).forEach(el => {
        if ((el.getAttribute('href') || '') !== '#cv-roller') return;
        let cx = parseFloat(el.getAttribute('x') || '0'), cy = parseFloat(el.getAttribute('y') || '0'), s = 1;
        const tr = el.getAttribute('transform') || '';
        const mt = tr.match(/translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/);
        if (mt) { cx = +mt[1]; cy = +mt[2]; }
        const ms = tr.match(/scale\(\s*([-\d.]+)/);
        if (ms) s = +ms[1];
        el.removeAttribute('x'); el.removeAttribute('y');
        el.setAttribute('transform', 'translate(' + cx + ' ' + cy + ') scale(' + s + ')');
        arr.push({ el, cx, cy, s, ang: 0 });
      });
    }
    collectRollers('cv-main-rollers', rollersMain);
    collectRollers('cv-accepted-rollers', rollersAcc);

    // 6. Передний план: робот и искры штампа рисуются над листами
    const robotG = q('cv-robot');
    if (robotG) fgLayer.appendChild(robotG);
    const stampG = q('cv-stamp');
    if (robotG && stampG && stampG.parentNode === robotG) {
      // Выдвижной вертикальный шток пресса — соединяет предплечье и штамп при ходе вниз
      pressRod = mk('rect', { id: 'cv-press-rod', x: 659, y: 300, width: 16, height: 28, fill: 'url(#cv-red-metal)', stroke: '#202734', 'stroke-width': 2 }, null);
      robotG.insertBefore(pressRod, stampG);
    }
    const sparksG = q('cv-stamp-sparks');
    if (sparksG) fgLayer.appendChild(sparksG);

    // 7. Корзина «ОТСЕВ»: передняя стенка/бортик/надпись — поверх листов
    const binG = q('cv-reject-bin');
    binFront = mk('g', { id: 'cv-bin-front' }, fgLayer);
    if (binG) {
      const kids = Array.from(binG.children);
      for (let i = 5; i < kids.length; i++) binFront.appendChild(kids[i]);
    }
    E.rejectBinFront = binFront;
    E.bins = [binG, binFront].filter(Boolean);

    // 7b. Передняя окантовка портала шлюза — над листом, чтобы лист уходил внутрь
    const portalRim = mk('g', { id: 'cv-portal-rim' }, fgLayer);
    mk('rect', { x: 1082, y: 320, width: 78, height: 88, rx: 24, fill: 'none', stroke: '#26313e', 'stroke-width': 9 }, portalRim);
    mk('rect', { x: 1082, y: 320, width: 78, height: 88, rx: 24, fill: 'none', stroke: 'url(#cv-steel)', 'stroke-width': 5 }, portalRim);
    mk('rect', { x: 1090, y: 328, width: 62, height: 72, rx: 17, fill: 'none', stroke: '#0d1822', 'stroke-width': 2 }, portalRim);
    // мягкое затенение внутри проёма, чтобы лист растворялся в темноте шлюза
    mk('rect', { x: 1100, y: 330, width: 32, height: 68, rx: 14, fill: 'url(#cv-portal-fade)' }, portalRim);

    // 8. Clip-проём портала шлюза: лист скрывается внутри портала (x <= 1130)
    const gateClip = mk('clipPath', { id: 'cv-gate-clip' }, defs);
    mk('rect', { x: 39, y: 39, width: 1091, height: 678 }, gateClip);

    // 9. Вспышки вердикта и пулы искр/пыли в cv-fx
    const fgGrad = mk('radialGradient', { id: 'cv-flash-green-grad' }, defs);
    mk('stop', { offset: '0', 'stop-color': '#a8ffc6', 'stop-opacity': '.9' }, fgGrad);
    mk('stop', { offset: '.45', 'stop-color': '#52da8d', 'stop-opacity': '.45' }, fgGrad);
    mk('stop', { offset: '1', 'stop-color': '#52da8d', 'stop-opacity': '0' }, fgGrad);
    const frGrad = mk('radialGradient', { id: 'cv-flash-red-grad' }, defs);
    mk('stop', { offset: '0', 'stop-color': '#ffb3aa', 'stop-opacity': '.92' }, frGrad);
    mk('stop', { offset: '.45', 'stop-color': '#ff5b4f', 'stop-opacity': '.48' }, frGrad);
    mk('stop', { offset: '1', 'stop-color': '#ff5b4f', 'stop-opacity': '0' }, frGrad);
    flashGreen = mk('circle', { cx: 667, cy: 412, r: 130, fill: 'url(#cv-flash-green-grad)', opacity: 0, 'pointer-events': 'none' }, fxG);
    flashRed = mk('circle', { cx: 667, cy: 412, r: 130, fill: 'url(#cv-flash-red-grad)', opacity: 0, 'pointer-events': 'none' }, fxG);

    bursts = [];
    for (let i = 0; i < 30; i++) {
      const c = mk('circle', { r: rand(1.2, 2.5).toFixed(1), fill: '#ffd0b8', opacity: 0 }, fxG);
      c.style.display = 'none';
      bursts.push({ el: c, active: false });
    }
    motes = [];
    for (let i = 0; i < 10; i++) {
      const c = mk('circle', { r: 6, fill: 'url(#cv-heat)', opacity: 0 }, fxG);
      motes.push({
        el: c, x: rand(120, 1220), y: rand(120, 640), ph: rand(0, 6.28),
        sp: rand(0.3, 0.75), dx: rand(8, 22), dy: rand(6, 14),
        tw: rand(0.6, 1.5), base: rand(0.25, 0.55), sc: rand(0.35, 0.68)
      });
    }

    setRobotPose(0);
    updateRollersVisual(true);
    // исходное состояние фоновых индикаторов
    if (E.stampSparks) setO(E.stampSparks, '0');
    setO(flashGreen, '0');
    setO(flashRed, '0');
  }

  // ── Индикаторы/искры ───────────────────────────────────────────────────────
  function burstAt(x, y, n, kind) {
    const cols = kind === 'green' ? ['#b8ffd0', '#7df0b4', '#effff5']
      : kind === 'reject' ? ['#ffd0c2', '#ff8b80', '#ffb3aa']
      : ['#ffd6c2', '#ff9c85', '#ffe3d0'];
    for (let j = 0; j < n; j++) {
      let s = null;
      for (let k = 0; k < bursts.length; k++) if (!bursts[k].active) { s = bursts[k]; break; }
      if (!s) break;
      const a = rand(-Math.PI, Math.PI), sp = rand(35, 150);
      s.active = true;
      s.x = x + rand(-6, 6); s.y = y + rand(-6, 6);
      s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp - 30;
      s.age = 0; s.life = rand(0.36, 0.78);
      s.el.setAttribute('fill', cols[(Math.random() * cols.length) | 0]);
      s.el.style.display = '';
    }
  }
  function updateBursts(dt) {
    for (let k = 0; k < bursts.length; k++) {
      const s = bursts[k];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; s.el.style.display = 'none'; continue; }
      s.vy += 130 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      setT(s.el, 'translate(' + s.x.toFixed(1) + ' ' + s.y.toFixed(1) + ')');
      setO(s.el, Math.max(0, 1 - s.age / s.life).toFixed(2));
    }
  }
  function updateMotes() {
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const x = m.x + Math.sin(RT * m.sp + m.ph) * m.dx;
      const y = m.y + Math.cos(RT * m.sp * 0.8 + m.ph * 1.3) * m.dy;
      const op = m.base * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(RT * m.tw + m.ph)));
      const sc = m.sc * (0.85 + 0.2 * Math.sin(RT * m.sp + m.ph * 2));
      setT(m.el, 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') scale(' + Math.max(0.05, sc).toFixed(2) + ')');
      setO(m.el, Math.max(0, op).toFixed(3));
    }
  }
  function chip(text) { if (text) say('✕ ' + text, 'no'); }

  // ── Манипулятор с прессом: 2 плеча вокруг шарниров + вертикальный штамп ─────
  function setRobotPose(dip) {
    if (!E) return;
    // Верхнее плечо вращается вокруг шарнира (762,190). Предплечье развёрнуто
    // вертикально (его ось совпадает с осью штампа), а колонна штампа идёт
    // строго вниз под локтем по направляющей x=667; ход — вертикальный.
    const thDeg = -2.0 * dip, th = thDeg * Math.PI / 180;
    const c = Math.cos(th), sn = Math.sin(th);
    const dxE = -95, dyE = 73;
    const edx = dxE * c - dyE * sn - dxE;
    const edy = dxE * sn + dyE * c - dyE;
    const pressY = 42 * dip;
    setT(E.upperArm, 'rotate(' + thDeg.toFixed(3) + ' 762 190)');
    setT(E.forearm, 'translate(' + edx.toFixed(2) + ' ' + edy.toFixed(2) + ') rotate(16.4 667 263)');
    setT(E.stamp, 'translate(' + (edx - 27).toFixed(2) + ' ' + (edy + pressY).toFixed(2) + ')');
    if (pressRod) {
      setT(pressRod, 'translate(' + edx.toFixed(2) + ' ' + edy.toFixed(2) + ')');
      pressRod.setAttribute('height', (28 + pressY).toFixed(1));
    }
    if (E.stampSparks) {
      setO(E.stampSparks, (stampFlash * 0.9).toFixed(3));
      setT(E.stampSparks, 'translate(667 410) scale(' + (0.85 + 0.25 * (1 - stampFlash)).toFixed(3) + ') translate(-667 -410)');
    }
    if (E.cables) setT(E.cables, 'rotate(' + (Math.sin(RT * 0.9 + 0.5) * 0.3 + dip * 0.5).toFixed(2) + ' 800 90)');
  }

  // ── Ролики и насечки ленты: движение синхронно с листом ────────────────────
  function updateRollersVisual(force) {
    if (lastMainDist !== mainDist || force) {
      lastMainDist = mainDist;
      const ang = ((mainDist / 10) * (180 / Math.PI)) % 360;
      for (let i = 0; i < rollersMain.length; i++) {
        const r = rollersMain[i];
        r.ang = ang;
        setT(r.el, 'translate(' + r.cx + ' ' + r.cy + ') scale(' + r.s + ') rotate(' + ang.toFixed(1) + ')');
      }
      if (beltMarks) setT(beltMarks, 'translate(' + ((mainDist % 44 + 44) % 44).toFixed(2) + ' 0)');
    }
    if (lastAccDist !== accDist || force) {
      lastAccDist = accDist;
      const ang = (((accDist / 10) * (180 / Math.PI)) * 0.42) % 360;
      for (let i = 0; i < rollersAcc.length; i++) {
        const r = rollersAcc[i];
        r.ang = ang;
        setT(r.el, 'translate(' + r.cx + ' ' + r.cy + ') scale(' + r.s + ') rotate(' + ang.toFixed(1) + ')');
      }
      if (acceptedMarks) setT(acceptedMarks, 'translate(' + ((accDist % 44 + 44) % 44).toFixed(2) + ' 0)');
    }
    if (lastChuteDist !== chuteDist) {
      lastChuteDist = chuteDist;
      if (chuteMarks) setT(chuteMarks, 'translate(' + ((chuteDist % 44 + 44) % 44).toFixed(2) + ' 0)');
    }
  }

  // ── Листы: поза, вердикт, вспышка ──────────────────────────────────────────
  function applySheetPose(el, pose, opacity) {
    if (!el) return;
    const inner = el._cv ? el._cv.inner : el;
    setT(inner, matStr(poseMat(pose.x, pose.y, pose.L)));
    if (opacity != null) setO(el, clamp(opacity, 0, 1).toFixed(3));
  }
  function onVerdict(job) {
    if (job.verdictApplied) return;
    job.verdictApplied = true;
    const rejected = job.status === 'rejected';
    if (job.sheet) {
      setSheetLook(job.sheet, rejected ? 'rejected' : 'approved');
      if (rejected) job.sheet.removeAttribute('clip-path');
      else job.sheet.setAttribute('clip-path', 'url(#cv-gate-clip)');
    }
    flashColor = rejected ? 'reject' : 'green';
    sayVerdict(job);
    flashKick = 1;
    burstAt(PATH_POINTS.scan.x, PATH_POINTS.scan.y - 26, rejected ? 9 : 8, rejected ? 'reject' : 'green');
    if (rejected && !job.chipShown) {
      const reason = (job.ev && job.ev.reason) || job.reason;
      if (reason) { chip(reason); job.chipShown = true; }
    }
  }

  // ── Запуск/завершение вакансий ─────────────────────────────────────────────
  function normalizeStatus(status) {
    if (status === 'approved' || status === 'rejected' || status === 'pending') return status;
    return 'pending';
  }
  function makeJob(input, evRef, forcedStatus) {
    const src = input && typeof input === 'object' ? input : {};
    let ev;
    if (evRef) ev = evRef;
    else if (src.ev && typeof src.ev === 'object') ev = src.ev;
    else {
      ev = Object.assign({}, src);
      if (!ev.t) ev.t = src.title || src.t || ('Вакансия ' + (jobSeq + 1));
      if (!ev.c) ev.c = src.company || src.c || '';
    }
    const id = src.id != null ? src.id : (++jobSeq);
    let status = forcedStatus;
    if (status == null) {
      if (src.status != null) status = normalizeStatus(src.status);
      else if (src.reason || ev.reason) status = 'rejected';
      else if (src.approved === false) status = 'rejected';
      else if (src.approved === true) status = 'approved';
      else status = 'pending';
    }
    return {
      id, status, ev,
      reason: src.reason || ev.reason || '',
      state: 'queued', t: 0, scanStage: '', scanT: 0, dip: 0,
      verdictApplied: false, gateFlashed: false, chipShown: false,
      sheet: null, fromCenter: null, binSlot: 0,
      lookEmitted: false
    };
  }
  function statusFromEvent(ev) {
    if (ev && ev.status != null) return normalizeStatus(ev.status);
    if (ev && ev.reason) return 'rejected';
    if (ev && ev.approved === false) return 'rejected';
    if (ev && ev.approved === true) return 'approved';
    return 'approved';
  }
  function pushJob(input) {
    const job = makeJob(input);
    waitQ.push(job);
    emit('queue', queueSize());
    if (S.st === 'run') {
      if (REDUCE) reducedTick(); else startNextJob();
    }
    return job.id;
  }
  function startNextJob() {
    if (activeJob || !waitQ.length || S.st !== 'run') return;
    if (REDUCE) return;
    activeJob = waitQ.shift();
    const job = activeJob;
    job.state = 'extracting';
    job.t = 0;
    job.dip = 0;
    job.verdictApplied = false;
    job.gateFlashed = false;
    job.chipShown = false;
    job.scanStage = '';
    job.scanT = 0;
    job.fromCenter = null;
    if (!job.lookEmitted) { job.lookEmitted = true; emit('look', job.ev); }
    sayLook(job.ev);
    if (!job.sheet) {
      job.sheet = acquireSheet();
      setSheetLook(job.sheet, 'neutral');
    }
    // стартовая поза: лист ещё слева, за пультом/оператором
    applySheetPose(job.sheet, { x: PATH_POINTS.entry.x, y: PATH_POINTS.entry.y, L: SHEET_L.belt }, 1);
    setRobotPose(0);
    emit('queue', queueSize());
    if (host) host.dataset.cvJob = job.state;
  }
  function completeJob(job) {
    if (job !== activeJob) return;
    // лист уже либо вставлен в стопку корзины (rejected), либо скрыт (approved)
    if (job.status === 'rejected') {
      if (job.sheet) {
        job.sheet.removeAttribute('clip-path');
        setSheetLook(job.sheet, 'rejected');
        setO(job.sheet, '1');
        // финальная поза слота корзины
        const slot = PATH_POINTS.binSlots[Math.min(job.binSlot, PATH_POINTS.binSlots.length - 1)];
        applySheetPose(job.sheet, { x: slot.x, y: slot.y, L: rotL(slot.deg, slot.s) }, 1);
        job.sheet.removeAttribute('data-role');
        binStack.push({ el: job.sheet, slot: job.binSlot });
        job.sheet = null;
      }
      S.cut++;
      if (!job.chipShown) {
        const reason = (job.ev && job.ev.reason) || job.reason;
        if (reason) { chip(reason); job.chipShown = true; }
      }
    } else {
      S.sent++;
      if (job.sheet) { releaseSheet(job.sheet); job.sheet = null; }
    }
    activeJob = null;
    emit('queue', queueSize());
    emit('count', S.sent, S.cut, job.ev);
    if (REDUCE) sayVerdict(job);
    paintHud(); sayLater();
    if (host) delete host.dataset.cvJob;
    if (S.st === 'run' && waitQ.length) startNextJob();
  }

  function resolveJob(id, status) {
    status = normalizeStatus(status);
    if (status === 'pending') return false;
    let job = activeJob && String(activeJob.id) === String(id) ? activeJob : null;
    if (!job) job = waitQ.find(j => String(j.id) === String(id)) || null;
    if (!job) return false;
    job.status = status;
    return true;
  }

  // ── Продвижение активного листа по фазам ───────────────────────────────────
  function prepBinSlot(job) {
    if (binStack.length >= PATH_POINTS.binSlots.length) {
      const old = binStack.shift();
      releaseSheet(old.el);
    }
    // выбираем свободный слот (первый по порядку, не занятый в стопке)
    const used = new Set(binStack.map(b => b.el._cvSlot));
    let slot = 0;
    for (let i = 0; i < PATH_POINTS.binSlots.length; i++) if (!used.has(i)) { slot = i; break; }
    job.binSlot = slot;
    if (job.sheet) job.sheet._cvSlot = slot;
    return PATH_POINTS.binSlots[slot];
  }

  function tickJob(job, jdt) {
    job.t += jdt;
    let pose = null;
    let opacity = 1;
    let mainBelt = false;
    let accBelt = false;
    let chuteBelt = false;

    if (job.state === 'extracting') {
      // EXTRACTED: лист плавно выезжает слева по ленте из-за пульта/оператора
      const p = clamp(job.t / DUR.extract, 0, 1);
      const x = lerp(PATH_POINTS.entry.x, PATH_POINTS.beltDrop.x, p);
      pose = { x, y: PATH_POINTS.beltDrop.y, L: SHEET_L.belt };
      mainBelt = true;
      opacity = 1;
      if (p >= 1) { job.state = 'feeding'; job.t = 0; if (host) host.dataset.cvJob = job.state; }
    } else if (job.state === 'feeding') {
      // MOVING_TO_SCAN: линейное движение по ленте, ролики крутятся синхронно
      const p = clamp(job.t / DUR.feed, 0, 1);
      const x = lerp(PATH_POINTS.beltDrop.x, PATH_POINTS.scan.x, p);
      const y = lerp(PATH_POINTS.beltDrop.y, PATH_POINTS.scan.y, p);
      pose = { x, y, L: SHEET_L.belt };
      mainBelt = true;
      if (p >= 1) {
        job.state = 'scanning'; job.t = 0; job.scanStage = 'down'; job.scanT = 0; job.dip = 0;
        pose = { x: PATH_POINTS.scan.x, y: PATH_POINTS.scan.y, L: SHEET_L.belt };
        if (host) host.dataset.cvJob = job.state;
      }
    } else if (job.state === 'scanning') {
      pose = { x: PATH_POINTS.scan.x, y: PATH_POINTS.scan.y, L: SHEET_L.belt };
      if (job.scanStage === 'down') {
        job.scanT += jdt;
        const p = clamp(job.scanT / DUR.scanDown, 0, 1);
        job.dip = easeInOut(p);
        if (p >= 1) {
          job.dip = 1;
          stampFlash = 1;
          if (job.status !== 'pending') {
            onVerdict(job);
            job.scanStage = 'hold'; job.scanT = 0;
          } else {
            job.scanStage = 'wait'; job.scanT = 0;
          }
        }
      } else if (job.scanStage === 'wait') {
        job.dip = 1;
        if (job.status !== 'pending') {
          onVerdict(job);
          job.scanStage = 'hold'; job.scanT = 0;
        }
      } else if (job.scanStage === 'hold') {
        job.dip = 1;
        job.scanT += jdt;
        if (job.scanT >= DUR.scanHold) { job.scanStage = 'up'; job.scanT = 0; }
      } else if (job.scanStage === 'up') {
        job.scanT += jdt;
        const p = clamp(job.scanT / DUR.scanUp, 0, 1);
        job.dip = 1 - easeInOut(p);
        if (p >= 1) {
          job.dip = 0;
          if (job.status === 'rejected') {
            job.state = 'rejected'; job.t = 0; job.fromCenter = null;
            prepBinSlot(job);
            setSheetLook(job.sheet, 'rejected');
            job.sheet && job.sheet.removeAttribute('clip-path');
          } else {
            job.state = 'approved'; job.t = 0; job.fromCenter = null;
            setSheetLook(job.sheet, 'approved');
            job.sheet && job.sheet.setAttribute('clip-path', 'url(#cv-gate-clip)');
          }
          if (host) host.dataset.cvJob = job.state;
        }
      }
    } else if (job.state === 'approved') {
      // APPROVED: от штампа до развилки по ленте, затем вверх по рампе в шлюз
      if (job.t < DUR.apprBelt) {
        const p = clamp(job.t / DUR.apprBelt, 0, 1);
        pose = {
          x: lerp(PATH_POINTS.scan.x, PATH_POINTS.fork.x, p),
          y: lerp(PATH_POINTS.scan.y, PATH_POINTS.fork.y, p),
          L: SHEET_L.belt
        };
        mainBelt = true;
      } else {
        const p = clamp((job.t - DUR.apprBelt) / DUR.apprRamp, 0, 1);
        const pt = pathPoint(PATH_POINTS.approvedTrack, p);
        const mats = [SHEET_L.belt].concat(SHEET_L.approved);
        const L = matAlong(mats, p);
        pose = { x: pt.x, y: pt.y, L };
        accBelt = true;
        if (!job.gateFlashed && pt.x >= PATH_POINTS.gate.x - 12) {
          job.gateFlashed = true;
          terminalFlash = 1;
          burstAt(PATH_POINTS.gate.x, PATH_POINTS.gate.y, 7, 'green');
        }
        opacity = 1;
        if (p >= 1) {
          if (job.sheet) { setO(job.sheet, 0); job.sheet.style.display = 'none'; }
          job.done = true;
        }
      }
    } else if (job.state === 'rejected') {
      // REJECTED: до развилки по ленте, вниз по жёлобу и падение в корзину
      if (job.t < DUR.rejBelt) {
        const p = clamp(job.t / DUR.rejBelt, 0, 1);
        pose = {
          x: lerp(PATH_POINTS.scan.x, PATH_POINTS.fork.x, p),
          y: lerp(PATH_POINTS.scan.y, PATH_POINTS.fork.y, p),
          L: SHEET_L.belt
        };
        mainBelt = true;
      } else if (job.t < DUR.rejBelt + DUR.rejChute) {
        const p = clamp((job.t - DUR.rejBelt) / DUR.rejChute, 0, 1);
        const pt = pathPoint(PATH_POINTS.rejectedTrack, p);
        const L = matAlong([SHEET_L.belt, SHEET_L.chute, SHEET_L.chute, SHEET_L.chute], p);
        pose = { x: pt.x, y: pt.y, L };
        chuteBelt = true;
      } else {
        const p = clamp((job.t - DUR.rejBelt - DUR.rejChute) / DUR.rejFall, 0, 1);
        const slot = PATH_POINTS.binSlots[Math.min(job.binSlot, PATH_POINTS.binSlots.length - 1)];
        const start = PATH_POINTS.chuteEnd;
        const targetL = rotL(slot.deg, slot.s);
        const e = easeOutCubic(p);
        // лёгкий spring при падении в корзину
        const bounce = Math.exp(-5.5 * p) * Math.sin(p * 13) * 4.2;
        pose = {
          x: lerp(start.x, slot.x, easeOutQuad(p)),
          y: lerp(start.y, slot.y, e) + bounce * (1 - p),
          L: lerpL(SHEET_L.chute, targetL, smooth01(p))
        };
        if (p >= 0.74 && !job.binFlashed) {
          job.binFlashed = true;
          rejectFlash = 1;
          burstAt(slot.x - 10, slot.y, 6, 'warm');
        }
        if (p >= 1) {
          pose = { x: slot.x, y: slot.y, L: targetL };
          job.done = true;
        }
      }
    }

    if (!pose) return false;
    // накопление пути для роликов и насечек ленты (только при движении листа)
    if ((mainBelt || accBelt || chuteBelt) && job.fromCenter) {
      const ds = Math.hypot(pose.x - job.fromCenter.x, pose.y - job.fromCenter.y);
      if (ds > 0.001 && ds < 80) {
        if (mainBelt) mainDist += ds;
        if (accBelt) accDist += ds;
        if (chuteBelt) chuteDist += ds;
      }
    }
    job.fromCenter = { x: pose.x, y: pose.y };
    applySheetPose(job.sheet, pose, opacity);
    return !!job.done;
  }

  // ── Кадр и обновление окружения ────────────────────────────────────────────
  function updateAmbient(dt) {
    // оператор: дышит, при запуске нажимает кнопку пульта
    const press = pressClock > 0 ? Math.sin(Math.PI * clamp(pressClock, 0, 1)) : 0;
    const breath = Math.sin(RT * 1.05) * 1.1;
    const lean = Math.sin(RT * 0.82) * 0.4;
    setT(E.opTorso, 'rotate(' + (lean + press * 2.5).toFixed(2) + ' 205 560) translate(0 ' + (breath + press * 1.2).toFixed(2) + ')');
    setT(E.opHead, 'rotate(' + (Math.sin(RT * 0.9 + 0.7) * 1.0 + press * 2.8).toFixed(2) + ' 220 430)');
    setT(E.opArm, 'rotate(' + (Math.sin(RT * 1.5 + 1.1) * 0.8 + press * 4.2).toFixed(2) + ' 232 456)');
    if (E.buttons.length) {
      const b = E.buttons[0];
      const bx = +b.getAttribute('cx') || 316, by = +b.getAttribute('cy') || 565;
      setT(b, 'translate(' + bx + ' ' + by + ') scale(1 ' + (1 - 0.22 * press).toFixed(3) + ') translate(' + (-bx) + ' ' + (-by) + ')');
    }
    const power = speed;
    if (E.consoleScreen) setO(E.consoleScreen, Math.min(1, 0.2 + 0.7 * power + press * 0.25 + 0.14 * (0.5 + 0.5 * Math.sin(RT * 2.6))).toFixed(3));
    for (let i = 0; i < E.buttons.length; i++) setO(E.buttons[i], (0.55 + 0.4 * (0.5 + 0.5 * Math.sin(RT * 2.1 + i * 1.7))).toFixed(3));
    if (E.atmosphere) setO(E.atmosphere, Math.min(1, 0.5 + 0.1 * Math.sin(RT * 1.1) + 0.25 * stampFlash).toFixed(3));
    if (E.mainRed) setO(E.mainRed, Math.min(1, 0.76 + 0.12 * Math.sin(RT * 2.3) + 0.16 * stampFlash).toFixed(3));
    for (let i = 0; i < E.equipLights.length; i++) setO(E.equipLights[i], (0.48 + 0.52 * (0.5 + 0.5 * Math.sin(RT * 2.4 + i * 1.9))).toFixed(3));
    if (E.walls) setO(E.walls, (0.44 + 0.18 * (0.5 + 0.5 * Math.sin(RT * 0.8))).toFixed(3));
    if (E.terminalLights) {
      const tl = 0.72 + 0.14 * (0.5 + 0.5 * Math.sin(RT * 2.0)) + 0.55 * terminalFlash;
      setO(E.terminalLights, Math.min(1, tl).toFixed(3));
      setT(E.terminalLights, 'translate(1236 317) scale(' + (1 + 0.1 * terminalFlash).toFixed(3) + ') translate(-1236 -317)');
    }
    for (let i = 0; i < E.termLights.length; i++) setO(E.termLights[i], (0.78 + 0.22 * (0.5 + 0.5 * Math.sin(RT * 1.8 + i * 1.3))).toFixed(3));
    if (E.bins.length) {
      const tr = 'translate(0 ' + (-2.4 * rejectFlash).toFixed(2) + ')';
      for (let i = 0; i < E.bins.length; i++) setT(E.bins[i], tr);
    }
    if (E.overhead) setT(E.overhead, 'translate(0 ' + (Math.sin(mainDist * 1.4) * 0.3 * (speed > 0.1 ? 1 : 0)).toFixed(2) + ')');
  }
  function updateFx(dt) {
    // затухания вспышек
    stampFlash *= Math.exp(-dt * 5);
    terminalFlash *= Math.exp(-dt * 4.2);
    rejectFlash *= Math.exp(-dt * 4.2);
    flashKick *= Math.exp(-dt * 2.6);
    if (flashGreen && flashRed) {
      const isG = flashColor !== 'reject';
      const op = (flashKick * 0.95).toFixed(3);
      setO(flashGreen, isG ? op : '0');
      setO(flashRed, isG ? '0' : op);
      const sc = (0.82 + 0.35 * (1 - flashKick)).toFixed(3);
      const tr = 'translate(667 412) scale(' + sc + ') translate(-667 -412)';
      if (isG) setT(flashGreen, tr); else setT(flashRed, tr);
    }
    updateBursts(dt);
  }

  function update(dt) {
    if (!E) return;
    if (REDUCE) return;
    tick++;
    const every2 = (tick & 1) === 0;
    const every4 = (tick & 3) === 0;

    if (pressClock > 0) {
      pressClock += dt / 0.62;
      if (pressClock >= 1) pressClock = 0;
    }

    // Тайм-скейл сцены: на паузе плавно останавливается, при запуске разгоняется
    const targetSpeed = S.st === 'run' ? 1 : 0;
    if (targetSpeed > speed) speed += (targetSpeed - speed) * Math.min(1, dt * 4.2);
    else speed += (targetSpeed - speed) * Math.min(1, dt * 5.5);
    if (targetSpeed && speed > 0.997) speed = 1;
    if (!targetSpeed && speed < 0.003) speed = 0;

    const jdt = dt * speed;
    if (activeJob) {
      const done = tickJob(activeJob, jdt);
      if (done) completeJob(activeJob);
    }
    // робот: dip активной вакансии (0 в покое и после подъёма)
    setRobotPose(activeJob ? activeJob.dip : 0);
    // ролики/насечки — только если лист реально двигался по ленте
    updateRollersVisual(false);

    updateFx(dt);
    if (every2) { updateAmbient(dt); updateMotes(); }
    if (every4) { /* резерв для медленных слоёв */ }
  }

  function frame(ts) {
    rafId = 0;
    if (!looping) return;
    if (!E || !host || !host.isConnected || !host.offsetWidth) { stopLoop(); return; }
    const now = ts / 1000;
    const dt = last ? Math.min(0.1, now - last) : 0.016;
    last = now;
    RT += dt;
    update(dt);
    if (looping) rafId = window.requestAnimationFrame(frame);
  }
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

  // ── Reduced motion: статичный кадр, очередь обрабатывается без анимации ────
  function reducedTick() {
    if (!REDUCE || reducedBusy) return;
    if (!activeJob && waitQ.length && S.st === 'run') {
      activeJob = waitQ.shift();
      if (!activeJob.lookEmitted) { activeJob.lookEmitted = true; emit('look', activeJob.ev); }
      sayLook(activeJob.ev);
      emit('queue', queueSize());
    }
    if (!activeJob || S.st !== 'run') return;
    const job = activeJob;
    if (job.status === 'pending') {
      reducedBusy = true;
      setTimeout(() => { reducedBusy = false; reducedTick(); }, 80);
      return;
    }
    reducedBusy = true;
    setTimeout(() => {
      reducedBusy = false;
      if (activeJob !== job || S.st !== 'run') return;
      completeJob(job);
      reducedTick();
    }, 40);
  }

  // ── Приборы сцены: табло, лампа, рубильник, бирка корзины ──────────────────
  // Всё, что раньше висело HTML-плашками поверх рисунка, теперь часть цеха.
  // Отдельный SVG с тем же viewBox, поэтому детали стоят на своих местах при
  // любом размере карточки; декоративный SVG остаётся скрытым от чтения с экрана.
  const HUD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="cv-hud" viewBox="39 39 1266 678" preserveAspectRatio="xMidYMid slice" role="group" aria-label="Конвейер откликов hh.ru">
  <defs>
    <linearGradient id="cvh-case" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#252836"/><stop offset="1" stop-color="#11131a"/></linearGradient>
    <linearGradient id="cvh-brass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0bd78"/><stop offset=".55" stop-color="#a97f40"/><stop offset="1" stop-color="#6c4d22"/></linearGradient>
    <clipPath id="cvh-marq-clip"><rect x="412" y="185" width="226" height="22" rx="3"/></clipPath>
  </defs>
  <g class="cvh-act cvh-board" data-hud="board" role="button" tabindex="0">
    <title>Табло: отклики на hh за сегодня</title>
    <path d="M432 92v13M618 92v13" stroke="#2b2f3b" stroke-width="5"/>
    <rect class="cvh-case" x="400" y="104" width="250" height="112" rx="9" fill="url(#cvh-case)" stroke="#30344a" stroke-width="2"/>
    <g fill="#3b4052"><circle cx="409" cy="113" r="2.4"/><circle cx="641" cy="207" r="2.4"/><circle cx="409" cy="207" r="2.4"/></g>
    <text x="414" y="122" class="cvh-cap">ОТКЛИКИ СЕГОДНЯ</text>
    <circle class="cvh-glow" cx="628" cy="117" r="15"/>
    <circle class="cvh-lamp" cx="628" cy="117" r="5.5" stroke="#000" stroke-opacity=".5" stroke-width="1.2"/>
    <rect x="412" y="129" width="226" height="50" rx="4" fill="#06070b" stroke="#000"/>
    <text x="437" y="170" class="cvh-dig cvh-ghost">888/888</text>
    <text x="437" y="170" class="cvh-dig cvh-lit"><tspan class="cvh-sent">  0</tspan><tspan class="cvh-lim">/30 </tspan></text>
    <rect x="412" y="185" width="226" height="22" rx="3" fill="#040705" stroke="#000"/>
    <g clip-path="url(#cvh-marq-clip)"><text x="418" y="201" class="cvh-marq"></text></g>
  </g>
  <g class="cvh-act cvh-lever" data-hud="lever" role="button" tabindex="0">
    <title>Рубильник: запуск и пауза</title>
    <rect x="368" y="572" width="36" height="96" fill="transparent"/>
    <path d="M373 590h24v62h-24Z" fill="#1b2631" stroke="#0c131a" stroke-width="2"/>
    <text x="385" y="602" class="cvh-mark">I</text><text x="385" y="648" class="cvh-mark">O</text>
    <g class="cvh-handle">
      <path d="M385 621V585" stroke="#cfd3dc" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="385" cy="583" r="7" fill="#f2604f" stroke="#5a2626" stroke-width="1.6"/>
    </g>
    <circle cx="385" cy="621" r="4.6" fill="#8a93a3" stroke="#0c131a" stroke-width="1.5"/>
  </g>
  <g class="cvh-act cvh-bin" data-hud="bin" role="button" tabindex="0">
    <title>Корзина: что отсеяли ИИ и правила</title>
    <path d="M964 606H1204V717H964Z" fill="transparent"/>
    <g class="cvh-tag">
      <path d="M906 606 931 590 956 606" fill="none" stroke="#8c7b5a" stroke-width="1.6"/>
      <circle cx="931" cy="590" r="2.8" fill="#9aa1ad"/>
      <rect x="890" y="604" width="84" height="40" rx="5" fill="#1f2328" stroke="#6e5a3e" stroke-width="3.5"/>
      <text x="932" y="632" class="cvh-chalk">отсев <tspan class="cvh-cut">0</tspan></text>
    </g>
  </g>
  <g class="cvh-act cvh-hit" data-hud="robot" role="button" tabindex="0" aria-label="Робот-штамп — ИИ-фильтр. Открыть настройки нейросети">
    <title>Робот-штамп: ИИ решает, подходит ли вакансия</title>
    <rect x="646" y="232" width="102" height="153"/><rect x="660" y="140" width="130" height="92"/>
  </g>
  <g class="cvh-act cvh-hit" data-hud="operator" role="button" tabindex="0" aria-label="Оператор — поисковые запросы. Открыть запросы">
    <title>Оператор: что ищем на hh</title>
    <rect x="140" y="364" width="108" height="356"/>
  </g>
  <g class="cvh-plate" aria-hidden="true">
    <rect x="252" y="628" width="106" height="36" rx="4" fill="url(#cvh-brass)" stroke="#4a3416" stroke-width="1.5"/>
    <circle cx="258" cy="634" r="1.6" fill="#4a3416"/><circle cx="352" cy="658" r="1.6" fill="#4a3416"/>
    <text x="305" y="647" class="cvh-brand">hh.ru</text>
    <text x="305" y="658" class="cvh-sub">КОНВЕЙЕР ОТКЛИКОВ</text>
  </g>
</svg>`;
  const MARQ_W = 214, MARQ_FS = 14;
  const SAY = {
    run: ['поиск вакансий…', ''],
    pause: ['пауза · рубильник — пуск', 'dim'],
    night: ['сплю · рубильник — запуск', 'dim'],
    limit: ['лимит дня · продолжу завтра', 'warn'],
    wait: ['нужна капча · нажмите сюда', 'warn']
  };
  let H = null;
  function mountHud(h) {
    h.insertAdjacentHTML('beforeend', HUD_SVG);
    const root = h.querySelector('svg.cv-hud'), q = c => root.querySelector(c);
    H = { root, sent: q('.cvh-sent'), lim: q('.cvh-lim'), lit: q('.cvh-lit'), cut: q('.cvh-cut'), marq: q('.cvh-marq'),
      board: q('.cvh-board'), lever: q('.cvh-lever'), bin: q('.cvh-bin'), limit: 30, base: 0, cutBase: 0, msg: null, anim: null, back: 0 };
    const act = e => {
      const a = e.target.closest('[data-hud]');
      if (!a) return false;
      e.preventDefault(); e.stopPropagation();
      emit('hud', a.dataset.hud);
      return true;
    };
    root.addEventListener('click', act);
    root.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') act(e); });
    // мимо приборов: рубильник подсказывает, что запуск — здесь
    h.addEventListener('click', e => {
      if (e.target.closest('[data-hud], button, a')) return;
      if (REDUCE) return;
      H.lever.querySelector('.cvh-handle').animate(
        [{ rotate: '0deg' }, { rotate: '-14deg' }, { rotate: '10deg' }, { rotate: '-5deg' }, { rotate: '0deg' }],
        { duration: 620, easing: 'ease-out', composite: 'add' });
    });
    paintHud();
    sayState();
  }
  function paintHud() {
    if (!H) return;
    const sent = H.base + S.sent, cut = H.cutBase + S.cut;
    const s = String(Math.min(sent, 999)).padStart(3, ' ');
    if (H.sent.textContent !== s) {
      const first = H.sent.textContent.trim() === '';
      H.sent.textContent = s;
      if (!REDUCE && !first) H.lit.animate([{ opacity: 1, filter: 'brightness(2.2)' }, { opacity: 1, filter: 'none' }], { duration: 520, easing: 'ease-out' });
    }
    H.lim.textContent = ('/' + H.limit).padEnd(4, ' ');
    if (H.cut.textContent !== String(cut)) H.cut.textContent = cut;
    H.board.setAttribute('aria-label', (S.st === 'wait' ? 'hh просит капчу. Ввести символы. ' : '') + 'Отклики сегодня: ' + sent + ' из ' + H.limit + '. Открыть архив откликов');
    H.bin.setAttribute('aria-label', 'Отсеяно: ' + cut + '. Открыть, что и почему пропущено');
    H.lever.setAttribute('aria-label', S.st === 'run' ? 'Рубильник: поставить на паузу' : 'Рубильник: запустить отклики');
  }
  // бегущая строка табло: короткий текст стоит, длинный ездит туда-обратно
  function say(text, kind) {
    if (!H) return;
    kind = kind || '';
    clearTimeout(H.back);
    if (H.msg === text + '|' + kind) return;
    H.msg = text + '|' + kind;
    if (H.anim) { H.anim.cancel(); H.anim = null; }
    const len = text.length * MARQ_FS * 0.6; // PT Mono — моноширинный, ширина известна заранее
    const fits = Math.floor(MARQ_W / (MARQ_FS * 0.6));
    H.marq.textContent = len > MARQ_W && REDUCE ? text.slice(0, fits - 1) + '…' : text;
    H.marq.setAttribute('class', 'cvh-marq' + (kind ? ' is-' + kind : ''));
    if (len > MARQ_W && !REDUCE) {
      const d = (MARQ_W - len - 4).toFixed(1) + 'px';
      H.anim = H.marq.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(0)', offset: 0.2 }, { transform: 'translateX(' + d + ')', offset: 0.85 }, { transform: 'translateX(' + d + ')' }],
        { duration: Math.max(4200, (len - MARQ_W) * 55), iterations: Infinity, direction: 'alternate', easing: 'linear' });
    }
  }
  function sayState() {
    if (S.st === 'run' && activeJob) return;
    const [t, k] = SAY[S.st] || SAY.pause;
    say(t, k);
  }
  function sayLook(ev) { if (ev) say((ev.t || 'вакансия') + (ev.c ? ' · ' + ev.c : ''), ''); }
  function sayVerdict(job) {
    const reason = (job.ev && job.ev.reason) || job.reason;
    if (job.status === 'rejected') say('✕ ' + (reason || REASONS_FALLBACK), 'no');
    else say('✓ подходит · ' + ((job.ev && job.ev.t) || 'отклик'), 'ok');
  }
  // после вердикта, если очередь пуста, табло возвращается к «поиск вакансий…»
  function sayLater() {
    if (!H) return;
    clearTimeout(H.back);
    H.back = setTimeout(() => { if (!activeJob) sayState(); }, 2600);
  }

  // ── Публичный API ──────────────────────────────────────────────────────────
  function set(st) {
    const prev = S.st;
    S.st = st;
    if (host) host.setAttribute('data-cv-state', st);
    if (svg) svg.dataset.s = st;
    if (st === 'run' && prev !== 'run' && !REDUCE) pressClock = 0.001;
    if (REDUCE) { if (st === 'run') reducedTick(); }
    else if (st === 'run') startNextJob();
    sayState(); paintHud();
    emit('state', st);
  }
  function clear() {
    waitQ.length = 0;
    if (activeJob) {
      if (activeJob.sheet) { releaseSheet(activeJob.sheet); activeJob.sheet = null; }
      activeJob = null;
    }
    if (E && !REDUCE) { setRobotPose(0); }
    emit('queue', queueSize());
  }
  function counts(sent, cut) {
    S.sent = sent;
    S.cut = cut;
    if (sent === 0 && cut === 0) clearBinStack();
    paintHud();
    emit('count', sent, cut, null);
  }

  function mount(h) {
    if (!h) return;
    host = h;
    if (h.querySelector('svg.cv-svg')) return;
    h.setAttribute('data-cv-state', S.st);
    h.insertAdjacentHTML('afterbegin', SVG + '<div class="fx" aria-hidden="true"></div>');
    h.insertAdjacentHTML('beforeend',
      '<button type="button" class="cv-env" hidden aria-label="Ответ работодателя — открыть переписку">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m3.5 7 8.5 6 8.5-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '<span>Ответ</span></button>');
    svg = h.querySelector('svg.cv-svg');
    fxHtml = h.querySelector('.fx');
    bind();

    mountHud(h);
    const envBtn = h.querySelector('.cv-env');
    envBtn.hidden = S.envId == null;
    envBtn.addEventListener('click', e => {
      e.stopPropagation();
      const id = S.envId;
      envelope(null);
      emit('env', id);
    });

    if (REDUCE) { reducedTick(); return; }
    update(0);
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(entries => {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) startLoop(); else stopLoop();
        }
      }, { threshold: 0.01 });
      io.observe(host);
      if (host.offsetWidth > 0) startLoop();
    } else {
      startLoop();
    }
  }

  function push(ev) {
    waitQ.push(makeJob(ev, ev, statusFromEvent(ev)));
    emit('queue', queueSize());
    if (S.st === 'run') { if (REDUCE) reducedTick(); else startNextJob(); }
  }
  function burst(list) {
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) waitQ.push(makeJob(list[i], list[i], statusFromEvent(list[i])));
    emit('queue', queueSize());
    if (S.st === 'run') { if (REDUCE) reducedTick(); else startNextJob(); }
  }
  // капча: табло и лампа уже горят тревогой в состоянии wait; флаг — для совместимости
  function note(on) { S.note = !!on; }
  // итоги дня, посчитанные вне текущего запуска: табло = база + отклики этого запуска
  function day(limit, sent, cut) {
    if (!H) return;
    if (limit > 0) H.limit = limit;
    H.base = Math.max(0, sent | 0);
    H.cutBase = Math.max(0, cut | 0);
    paintHud();
  }
  function envelope(id) {
    S.envId = id;
    if (!host) return;
    const b = host.querySelector('.cv-env');
    if (b) b.hidden = id == null;
  }

  window.Scene = {
    PATH_POINTS,
    mount, set, push, burst, pushJob, resolveJob, setJobStatus: resolveJob,
    note, envelope, counts, day,
    cool() { /* оставлено для совместимости */ },
    clear,
    on(n, f) { (S.h[n] = S.h[n] || []).push(f); },
    get state() { return S.st; },
    get queue() { return queueSize(); },
    get sent() { return S.sent; },
    get cut() { return S.cut; },
    get jobState() { return activeJob ? activeJob.state : 'idle'; },
    get jobs() { return activeJob ? [activeJob].concat(waitQ) : waitQ.slice(); }
  };
})();
