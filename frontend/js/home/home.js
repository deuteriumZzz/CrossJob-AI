'use strict';
/* Главная: карточки, площадки и сцена. */

const ART = {
  news: '<rect x="10" y="16" width="52" height="56" rx="7" fill="currentColor"/><rect x="18" y="26" width="36" height="8" rx="2" fill="#0d0f16" opacity=".5"/><rect x="18" y="40" width="15" height="22" rx="2" fill="#0d0f16" opacity=".3"/><rect x="38" y="40" width="16" height="4" rx="2" fill="#0d0f16" opacity=".3"/><rect x="38" y="48" width="16" height="4" rx="2" fill="#0d0f16" opacity=".3"/><rect x="38" y="56" width="10" height="4" rx="2" fill="#0d0f16" opacity=".3"/>',
  funnel: '<path d="M6 12h68L46 44v24l-12 8V44z" fill="currentColor"/>',
  q: '<circle cx="40" cy="40" r="32" fill="currentColor"/><path d="M30 31a10 10 0 1 1 14 9c-3 1.5-4 3-4 7" stroke="#0d0f16" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="40" cy="60" r="4.5" fill="#0d0f16"/>',
  stack: '<rect x="22" y="8" width="44" height="54" rx="5" fill="currentColor" opacity=".4"/><rect x="15" y="15" width="44" height="54" rx="5" fill="currentColor" opacity=".7"/><rect x="8" y="22" width="44" height="54" rx="5" fill="currentColor"/>',
  play: '<circle cx="40" cy="40" r="32" fill="currentColor"/><path d="M33 26v28l22-14z" style="fill:var(--bg-0)"/>',
};
const PROMOS = [
  { act: 'analytics', big: '…', c: 'var(--money)', s: 'откликов за неделю', art: 'news' },
  { act: 'filter', big: 'Фильтры', c: 'var(--red)', s: 'отбор вакансий', art: 'funnel', glow: 1 },
  { act: 'whynot', big: 'Почему', c: 'var(--queue)', s: 'не откликнулся?', art: 'q' },
  { act: 'stories', big: 'Как это', c: 'var(--t1)', s: 'работает', art: 'play' },
];
const SRC = [['hh', 'hh.ru', 'search', 0, '#DE2030', 'rgba(255,46,61,.32)'], ['habr', 'Хабр', 'bag', 0, '#128073', 'rgba(66,220,200,.32)'],
  ['linkedin', 'LinkedIn', 'linkedin', 0, '#1F6FD0', 'rgba(47,143,255,.32)'],
  ['sites', 'Сайты', 'globe', 0, '#9A6416', 'rgba(224,162,76,.32)'], ['avito', 'Avito', 'avito', 0, '#0B76B0', 'rgba(0,170,255,.32)'],
  ['geekjob', 'GeekJob', 'geekjob', 0, '#2E7F52', 'rgba(79,192,122,.32)'], ['getmatch', 'GetMatch', 'getmatch', 0, '#7A57C9', 'rgba(142,106,214,.32)'],
  ['tg', 'Каналы', 'send', 0, '#1B78AE', 'rgba(42,171,238,.32)']];
const SRC_BRAND = { hh: 'hh', habr: 'habr', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch', sites: 'sites', tg: 'telegram' };

function renderHome() {
  const promo = p => `<button type="button" class="promo ${p.glow ? 'glow' : ''}" data-act="${p.act}" style="--c:${p.c}"><b>${p.big}</b>${p.s ? `<small>${p.s}</small>` : ''}<svg class="art" viewBox="0 0 80 80" aria-hidden="true">${ART[p.art]}</svg></button>`;
  const swb = ([k, l, i, lock, c, g]) => `<button type="button" class="swb ${k === APP.src ? 'on' : ''} ${lock ? 'lock' : ''}" style="--c:${c};--g:${g}" data-src="${k}" role="tab" aria-selected="${k === APP.src}" aria-label="${l}"><span class="swi">${SRC_BRAND[k] && window.CJBrandIcon ? CJBrandIcon(SRC_BRAND[k], 20) : ic(i, 19)}${lock ? `<span class="swk">${ic('lock', 9)}</span>` : ''}</span><span class="swl"><span>${l}</span></span></button>`;
  $('#home').innerHTML = `<div class="wrap home"><div class="colA">
    <div class="promos">${PROMOS.map(promo).join('')}</div>
    <div class="agsec">
      <div class="panes">
        <div class="pane" data-pane-src="hh">
          <div class="scene" id="scene">
          </div>
        </div>
        <div class="pane" data-pane-src="habr" hidden>${habrCard()}</div>
        <div class="pane" data-pane-src="linkedin" hidden>${linkedinCard()}</div>
        <div class="pane" data-pane-src="sites" hidden>${sitesCard()}</div>
        <div class="pane" data-pane-src="avito" hidden>${avitoCard()}</div>
        <div class="pane" data-pane-src="geekjob" hidden>${geekjobCard()}</div>
        <div class="pane" data-pane-src="getmatch" hidden>${getmatchCard()}</div>
        <div class="pane" data-pane-src="tg" hidden><div class="npc is-wait"><div class="npc-sheet"><div class="npc-mast"><b>Вестник Telegram</b></div><h3 class="npc-head">Печатаем выпуск…</h3></div></div></div>
      </div>
      <div class="sw" role="tablist" aria-label="Площадки">${SRC.map(swb).join('')}</div>
    </div>
  </div><div class="colB">
    <div class="hnav"><button type="button" class="rb" data-tab="set"><i>${ic('cog', 22)}</i>Настройки</button><button type="button" class="rb" data-tab="stats"><i>${ic('chat', 22)}</i>Общение</button><button type="button" class="rb" data-act="analytics"><i>${ic('stats', 22)}</i>Аналитика</button><button type="button" class="rb" data-act="need"><i>${ic('bell', 22)}<b class="rbadge" data-need></b></i>Действия</button><button type="button" class="rb" data-act="forms"><i>${ic('doc', 22)}</i>Компании</button></div>
  </div></div>`;
  Scene.mount($('#scene'));
  const homeBrand = (sel, key) => {
    const node = $(sel);
    if (node && window.CJBrandIcon && !$('.pane-brand', node)) {
      node.insertAdjacentHTML('afterbegin', `<span class="pane-brand">${CJBrandIcon(key, 19)}</span>`);
    }
  };
  homeBrand('.habr-card .hb-title h2', 'habr');
  homeBrand('.linkedin-card .li-title h2', 'linkedin');
  homeBrand('.avito-card .av-title h2', 'avito');
  homeBrand('.geekjob-card .gj-title h2', 'geekjob');
  homeBrand('.getmatch-card .gm-title h2', 'getmatch');
  if (typeof initHabrCard === 'function') initHabrCard();
  if (typeof initLinkedInCard === 'function') initLinkedInCard();
  if (typeof initSitesCard === 'function') initSitesCard();
  if (typeof initAvitoCard === 'function') initAvitoCard();
  if (typeof initGeekJobCard === 'function') initGeekJobCard();
  if (typeof initGetMatchCard === 'function') initGetMatchCard();
}
function switchSrc(k) {
  if (k === APP.src) return;
  const order = SRC.map(s => s[0]), dir = order.indexOf(k) > order.indexOf(APP.src) ? 'inR' : 'inL';
  APP.src = k;
  document.documentElement.dataset.src = k; // тема площадки (habr.css)
  $$('.swb').forEach(b => { const on = b.dataset.src === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $$('.pane').forEach(p => { const on = p.dataset.paneSrc === k; p.hidden = !on; if (on) restart(p, dir); });
  window.dispatchEvent(new Event('cj:src'));
}

/* сцена: счёт и состояние показывают сами приборы цеха (stages/headhunter.js) */
let onLiveCount = null; // счёт сцены живёт по событиям поиска
let nightT;
function onState(st) {
  clearTimeout(nightT);
  if (st === 'pause') nightT = setTimeout(() => Scene.state === 'pause' && Scene.set('night'), 30000); // долгий простой — ночь
}
