/* Фирменные значки, панель действий на главной и мини-карточки откликов. */
'use strict';

// Значки площадок в переключателе вакансий.
const BRAND = {
  hh: window.CJBrandIcon ? CJBrandIcon('hh', 20) : '<img class="bmk" src="brands/hh.png" alt="">',
  tg: window.CJBrandIcon ? CJBrandIcon('telegram', 20) : '<img class="bmk" src="brands/telegram.svg" alt="">',
};
const brandMark = k => `<i class="ric brand">${BRAND[k]}</i>`;

const AI_BRANDS = { claude: 'claude.svg', openai: 'openai-white.svg', gemini: 'gemini.svg', deepseek: 'deepseek.svg', groq: 'groq.svg' };
function aiBrandMark(provider, inSettings = false) {
  const image = provider === 'openai'
    ? '<img class="ai-mark-dark" src="brands/openai-white.svg" alt=""><img class="ai-mark-light" src="brands/openai-black.svg" alt="">'
    : `<img src="brands/${AI_BRANDS[provider]}" alt="">`;
  return `<span class="ai-provider-badge${inSettings ? ' ric' : ''}" data-provider="${provider}" aria-hidden="true">${image}</span>`;
}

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

/* ---------- мини-карточки «Откликов» ---------- */
const rubShort = v => v ? `${Math.round(v / 1000)}к ₽` : '—';
function countUp(node, to) {
  if (REDUCE || !(to > 0)) { node.textContent = to; return; }
  const start = performance.now();
  const step = now => {
    const k = Math.min(1, (now - start) / 700);
    node.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function drawMinis() {
  const box = $('#hhstats'); if (!box) return;
  const s = stats.last || {}, r = stats.report, f = r?.funnel;
  const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
  const num = v => (typeof v === 'number' ? v : '…');
  const card = (k, act, color, value, label, extra = '') => `<button type="button" class="mini" data-act="${act}" data-m="${k}" style="--c:${color}">
    <span class="mi">${responseGlyph(k, 18)}</span><b class="mono" ${typeof value === 'number' ? `data-n="${value}"` : ''}>${typeof value === 'number' ? (stats.shown?.[k] ?? 0) : value}</b><small>${label}</small>${extra}</button>`;
  const ring = `<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle class="rv" cx="18" cy="18" r="15" pathLength="100" style="stroke-dasharray:${Math.min(100, (s.today || 0) / 2)} 100"/></svg>`;
  const funnel = f ? `<span class="fun">${[f.sent, f.viewed, f.invited].map(x => `<i style="--w:${Math.max(4, pct(x, f.sent))}%"></i>`).join('')}</span>` : '';
  box.innerHTML = `<div class="minis">
    ${card('today', 'report', '#E97479', num(s.today), 'сегодня из 200', ring)}
    ${card('week', 'report', '#8A9BAB', num(s.week), 'за неделю')}
    ${card('inv', 'report', '#75B79C', num(s.invitations), f ? `приглашений · ${pct(f.invited, f.sent)}%` : 'приглашений')}
    ${card('seen', 'report', '#9B9EBD', f ? `${pct(f.viewed, f.sent)}%` : '…', 'просмотрели', funnel)}
    ${card('pay', 'report', '#95A8A0', r ? rubShort(r.salary) : '…', 'медиана зарплат')}
    ${card('cut', 'cut-list', '#9C9DA6', num(stats.cut), 'отсеяно за сутки')}
    ${card('offers', 'offers', '#75B79C', num(stats.offers), 'офферы')}
    ${card('market', 'report', '#8A9BAB', '↗', 'рынок и пробелы')}</div>`;
  $$('#hhstats b[data-n]').forEach(b => {
    const k = b.closest('.mini').dataset.m, to = +b.dataset.n;
    if ((stats.shown ||= {})[k] !== to) countUp(b, to); else b.textContent = to;
    stats.shown[k] = to;
  });
}
async function loadMinis() {
  drawMinis();
  const fresh = Date.now() - (stats.at || 0) < 5 * 60e3;
  const jobs = [
    chatApi('stats').then(v => { stats.last = v; }),
    hhApi('skipped?days=1').then(v => { stats.cut = v.length; }),
    offersApi().then(v => { stats.offers = v.length; }),
  ];
  if (!fresh) jobs.push(chatApi('report').then(v => { stats.report = v; stats.at = Date.now(); }));
  await Promise.all(jobs.map(j => j.then(drawMinis).catch(e => hhFail(e.message))));
}
ACT['cut-list'] = () => skippedSheet();

/* ---------- газета: новая страница ложится сверху, верхний лист следит за курсором ---------- */
(function livePaper() {
  const seen = new WeakSet();
  new MutationObserver(() => {
    const deck = $('#deck'); if (!deck) return;
    const top = deck.lastElementChild;
    if (top?.classList.contains('paper') && !seen.has(top)) { seen.add(top); if (!REDUCE) restart(top, 'land'); }
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('pointermove', e => {
    const top = e.target.closest?.('#deck .post.paper:last-child');
    if (!top || top.classList.contains('drag') || e.pointerType !== 'mouse' || REDUCE) return;
    const r = top.getBoundingClientRect();
    top.style.setProperty('--tx', ((e.clientX - r.left) / r.width - .5).toFixed(3));
    top.style.setProperty('--ty', ((e.clientY - r.top) / r.height - .5).toFixed(3));
  });
  document.addEventListener('pointerout', e => {
    const top = e.target.closest?.('#deck .post.paper:last-child');
    if (top && !top.contains(e.relatedTarget)) { top.style.setProperty('--tx', 0); top.style.setProperty('--ty', 0); }
  });
})();

/* ---------- цветные значки: у каждого свой цвет и своё движение ---------- */
const ICON_HUE = { signIn: '#7AB6E8', company: '#9E9AE8', refresh: '#30B0C7', mail: '#5E5CE6', link: '#FF375F', spark: '#FF9F0A', sliders: '#40C8E0', filter: '#BF5AF2', gear: '#8E8E93',
  send: '#2AABEE', card: '#34C759', help: '#FFB020', globe: '#0A84FF', bag: '#C69C6D', home: '#32D74B', clock: '#FF9500', x: '#FF453A',
  check: '#30D158', bell: '#FF2D55', chat: '#007AFF', doc: '#FF6B3D', file: '#34C759', paper: '#5AC8FA', moon: '#5E5CE6', play: '#FF375F',
  lock: '#8E8E93', search: '#64D2FF', star: '#FFCC00', reply: '#AF52DE', task: '#FF9F0A', plus: '#30D158', out: '#0A84FF' };
const iconTile = (name, size = 18, glyph = ic(name, size)) => `<i class="ric tile" data-ic="${name}" style="--c:${ICON_HUE[name] || '#8E8E93'}">${glyph}</i>`;


