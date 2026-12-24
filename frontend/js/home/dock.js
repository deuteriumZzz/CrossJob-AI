/* Фирменные значки и кнопка «Прожарка» на Главной. */
'use strict';

// Значки площадок в переключателе вакансий.
const BRAND = {
  hh: CJBrandIcon('hh', 20),
  tg: CJBrandIcon('telegram', 20),
};

const FLAME = `<svg class="flame" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="flG" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF2E3D"/><stop offset=".6" stop-color="#FF7A1A"/><stop offset="1" stop-color="#FFC233"/></linearGradient></defs>
  <path class="fo" fill="url(#flG)" d="M16 2.5c1 5 7.5 8 7.5 15.5a7.5 7.5 0 0 1-15 0c0-4.2 2.1-6.4 3.2-8.4.5 2.1 1.6 3.2 3.2 3.2-1-4.2 0-7.4 1.1-10.3z"/>
  <path class="fi" fill="#FFE08A" d="M16 14.5c.5 2.6 3.7 4.2 3.7 7.8a3.7 3.7 0 0 1-7.4 0c0-2.1 1-3.3 1.7-4.2.3 1 .8 1.6 1.6 1.6-.5-2.1 0-3.8.4-5.2z"/></svg>`;

function dockHtml() {
  return `<div class="dock">
    <button type="button" class="dk dfire" data-act="dock-roast"><span class="dki">${FLAME}</span><span class="dkt"><b>Прожарка</b><small>честный разбор резюме</small></span></button></div>`;
}
ACT['dock-roast'] = b => {
  if (!REDUCE) {
    const icon = $('.dki', b);
    for (let i = 0; i < 9; i++) {
      const spark = el(`<span class="ember" style="--x:${Math.round(Math.random() * 44 - 22)}px;--d:${Math.round(Math.random() * 250)}ms"></span>`);
      icon.append(spark); setTimeout(() => spark.remove(), 1200);
    }
    restart(b, "pop");
  }
  setTimeout(() => ACT.roast(), REDUCE ? 0 : 450);
};
