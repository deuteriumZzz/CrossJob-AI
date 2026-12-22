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

/* ---------- календарь откликов: дни недели и часы, закрашиваются пальцем ---------- */
const CAL_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const calDays = () => ST.sch_days ?? [0, 1, 2, 3, 4, 5, 6];
const calHours = () => ST.sch_hours?.length ? ST.sch_hours : [9, 11, 13, 15, 17, 19, 21];
function calNext() {
  const now = new Date(), days = calDays(), hrs = calHours();
  for (let d = 0; d < 8; d++) {
    const day = new Date(now); day.setDate(now.getDate() + d);
    if (!days.includes((day.getDay() + 6) % 7)) continue;
    const h = hrs.find(x => d || x > now.getHours());
    if (h !== undefined) return `${d === 0 ? 'сегодня' : d === 1 ? 'завтра' : CAL_DAYS[(day.getDay() + 6) % 7].toLowerCase()} в ${h}:00`;
  }
  return '';
}
function calSummary() {
  const days = calDays(), n = calHours().length, per = Math.round((+ST.sch_per_day || 30) / n);
  const dayText = days.length === 7 ? 'каждый день' : days.join() === '0,1,2,3,4' ? 'по будням' : days.map(d => CAL_DAYS[d]).join(', ') || 'дни не выбраны';
  return days.length ? `${dayText} · ${n} ${n === 1 ? 'заход' : n < 5 ? 'захода' : 'заходов'} по ~${per} · ближайший ${calNext()}` : 'Выберите хотя бы один день';
}
const calHtml = () => {
  const now = new Date().getHours(), hrs = calHours(), days = calDays();
  return `<div class="cal" id="cal">
    <div class="cald">${CAL_DAYS.map((d, i) => `<button type="button" class="cd${days.includes(i) ? ' on' : ''}${i > 4 ? ' we' : ''}" data-day="${i}" aria-pressed="${days.includes(i)}">${d}</button>`).join('')}</div>
    <div class="calp"><button type="button" class="lnk" data-cal="work">Будни</button><button type="button" class="lnk" data-cal="all">Каждый день</button><button type="button" class="lnk" data-cal="day">Днём</button><button type="button" class="lnk" data-cal="eve">Вечером</button></div>
    <div class="calh" role="group" aria-label="Часы заходов">${Array.from({ length: 24 }, (_, h) => `<button type="button" class="ch${hrs.includes(h) ? ' on' : ''}${h === now ? ' now' : ''}${h < 7 || h > 22 ? ' night' : ''}" data-h="${h}" aria-pressed="${hrs.includes(h)}" style="--i:${h}"><span>${h}</span></button>`).join('')}</div>
    <div class="calt">${ic('clock', 14)}<span id="calsum">${esc(calSummary())}</span></div></div>`;
};
let calTimer;
function calSave() {
  const box = $('#cal'); if (!box) return;
  $$('.cd', box).forEach(b => { const on = calDays().includes(+b.dataset.day); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $$('.ch', box).forEach(b => { const on = calHours().includes(+b.dataset.h); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const sum = $('#calsum'); sum.textContent = calSummary(); restart(sum, 'flash');
  agentStore();
  clearTimeout(calTimer); calTimer = setTimeout(schSync, 400);
}
function calBind() {
  const box = $('#cal'); if (!box) return;
  const PRE = { work: [[0, 1, 2, 3, 4]], all: [[0, 1, 2, 3, 4, 5, 6]], day: [null, [10, 12, 14, 16]], eve: [null, [18, 19, 20, 21]] };
  box.onclick = e => {
    const d = e.target.closest('.cd'), p = e.target.closest('[data-cal]');
    if (d) { const i = +d.dataset.day, cur = calDays(); ST.sch_days = cur.includes(i) ? cur.filter(x => x !== i) : [...cur, i].sort(); restart(d, 'pop'); calSave(); }
    if (p) { const [days, hrs] = PRE[p.dataset.cal]; if (days) ST.sch_days = days; if (hrs) ST.sch_hours = hrs; calSave(); }
  };
  // зажали на часе и ведём — закрашиваем или стираем, смотря с какого часа начали
  let paint = null;
  const hit = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('#cal .ch');
  const set = b => {
    if (!b) return; const h = +b.dataset.h, cur = new Set(calHours());
    if (paint ? cur.has(h) : !cur.has(h)) return;
    paint ? cur.add(h) : cur.delete(h);
    if (!cur.size) return shake(b); // хотя бы один заход
    ST.sch_hours = [...cur].sort((a, b) => a - b); restart(b, 'pop'); calSave();
  };
  const grid = $('.calh', box);
  grid.onpointerdown = e => { const b = hit(e); if (!b) return; e.preventDefault(); paint = !calHours().includes(+b.dataset.h); grid.setPointerCapture(e.pointerId); set(b); };
  grid.onpointermove = e => { if (paint !== null) set(hit(e)); };
  grid.onpointerup = grid.onpointercancel = () => { paint = null; };
  grid.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.ch')) { e.preventDefault(); paint = !calHours().includes(+e.target.dataset.h); set(e.target); paint = null; } };
}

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

// Значки настроек — набор Phosphor Icons (duotone, MIT, phosphoricons.com), рисунок 256×256.
const SETTINGS_GLYPHS = {
  doc: "<path d=\"M208,88H152V32Z\" opacity=\"0.2\"/><path d=\"M213.66,82.34l-56-56A8,8,0,0,0,152,24H56A16,16,0,0,0,40,40V216a16,16,0,0,0,16,16H200a16,16,0,0,0,16-16V88A8,8,0,0,0,213.66,82.34ZM160,51.31,188.69,80H160ZM200,216H56V40h88V88a8,8,0,0,0,8,8h48V216Zm-32-80a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,136Zm0,32a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,168Z\"/>",
  signIn: "<path d=\"M200,40V216H40a16,16,0,0,1-16-16V56A16,16,0,0,1,40,40Z\" opacity=\"0.2\"/><path d=\"M141.66,133.66l-40,40a8,8,0,0,1-11.32-11.32L116.69,136H24a8,8,0,0,1,0-16h92.69L90.34,93.66a8,8,0,0,1,11.32-11.32l40,40A8,8,0,0,1,141.66,133.66ZM200,32H136a8,8,0,0,0,0,16h56V208H136a8,8,0,0,0,0,16h64a8,8,0,0,0,8-8V40A8,8,0,0,0,200,32Z\"/>",
  company: "<path d=\"M136,32V216H40V85.35a8,8,0,0,1,3.56-6.66l80-53.33A8,8,0,0,1,136,32Z\" opacity=\"0.2\"/><path d=\"M240,208H224V96a16,16,0,0,0-16-16H144V32a16,16,0,0,0-24.88-13.32L39.12,72A16,16,0,0,0,32,85.34V208H16a8,8,0,0,0,0,16H240a8,8,0,0,0,0-16ZM208,96V208H144V96ZM48,85.34,128,32V208H48ZM112,112v16a8,8,0,0,1-16,0V112a8,8,0,1,1,16,0Zm-32,0v16a8,8,0,0,1-16,0V112a8,8,0,1,1,16,0Zm0,56v16a8,8,0,0,1-16,0V168a8,8,0,0,1,16,0Zm32,0v16a8,8,0,0,1-16,0V168a8,8,0,0,1,16,0Z\"/>",
  send: "<path d=\"M223.69,42.18l-58.22,192a8,8,0,0,1-14.92,1.25L108,148,20.58,105.45a8,8,0,0,1,1.25-14.92l192-58.22A8,8,0,0,1,223.69,42.18Z\" opacity=\"0.2\"/><path d=\"M227.32,28.68a16,16,0,0,0-15.66-4.08l-.15,0L19.57,82.84a16,16,0,0,0-2.49,29.8L102,154l41.3,84.87A15.86,15.86,0,0,0,157.74,248q.69,0,1.38-.06a15.88,15.88,0,0,0,14-11.51l58.2-191.94c0-.05,0-.1,0-.15A16,16,0,0,0,227.32,28.68ZM157.83,231.85l-.05.14,0-.07-40.06-82.3,48-48a8,8,0,0,0-11.31-11.31l-48,48L24.08,98.25l-.07,0,.14,0L216,40Z\"/>",
  filter: "<path d=\"M221.9,61.38,152,136v58.65a8,8,0,0,1-3.56,6.66l-32,21.33A8,8,0,0,1,104,216V136L34.1,61.38A8,8,0,0,1,40,48H216A8,8,0,0,1,221.9,61.38Z\" opacity=\"0.2\"/><path d=\"M230.6,49.53A15.81,15.81,0,0,0,216,40H40A16,16,0,0,0,28.19,66.76l.08.09L96,139.17V216a16,16,0,0,0,24.87,13.32l32-21.34A16,16,0,0,0,160,194.66V139.17l67.74-72.32.08-.09A15.8,15.8,0,0,0,230.6,49.53ZM40,56h0Zm106.18,74.58A8,8,0,0,0,144,136v58.66L112,216V136a8,8,0,0,0-2.16-5.47L40,56H216Z\"/>",
  paper: "<path d=\"M224,64V184a16,16,0,0,1-16,16H32a16,16,0,0,0,16-16V64a8,8,0,0,1,8-8H216A8,8,0,0,1,224,64Z\" opacity=\"0.2\"/><path d=\"M88,112a8,8,0,0,1,8-8h80a8,8,0,0,1,0,16H96A8,8,0,0,1,88,112Zm8,40h80a8,8,0,0,0,0-16H96a8,8,0,0,0,0,16ZM232,64V184a24,24,0,0,1-24,24H32A24,24,0,0,1,8,184.11V88a8,8,0,0,1,16,0v96a8,8,0,0,0,16,0V64A16,16,0,0,1,56,48H216A16,16,0,0,1,232,64Zm-16,0H56V184a23.84,23.84,0,0,1-1.37,8H208a8,8,0,0,0,8-8Z\"/>",
  mail: "<path d=\"M224,56l-96,88L32,56Z\" opacity=\"0.2\"/><path d=\"M224,48H32a8,8,0,0,0-8,8V192a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A8,8,0,0,0,224,48ZM203.43,64,128,133.15,52.57,64ZM216,192H40V74.19l82.59,75.71a8,8,0,0,0,10.82,0L216,74.19V192Z\"/>",
  link: "<path d=\"M218.34,119.6,183.6,154.34a46.58,46.58,0,0,1-44.31,12.26c-.31.34-.62.67-.95,1L103.6,202.34A46.63,46.63,0,1,1,37.66,136.4L72.4,101.66A46.6,46.6,0,0,1,116.71,89.4c.31-.34.62-.67,1-1L152.4,53.66a46.63,46.63,0,0,1,65.94,65.94Z\" opacity=\"0.2\"/><path d=\"M240,88.23a54.43,54.43,0,0,1-16,37L189.25,160a54.27,54.27,0,0,1-38.63,16h-.05A54.63,54.63,0,0,1,96,119.84a8,8,0,0,1,16,.45A38.62,38.62,0,0,0,150.58,160h0a38.39,38.39,0,0,0,27.31-11.31l34.75-34.75a38.63,38.63,0,0,0-54.63-54.63l-11,11A8,8,0,0,1,135.7,59l11-11A54.65,54.65,0,0,1,224,48,54.86,54.86,0,0,1,240,88.23ZM109,185.66l-11,11A38.41,38.41,0,0,1,70.6,208h0a38.63,38.63,0,0,1-27.29-65.94L78,107.31A38.63,38.63,0,0,1,144,135.71a8,8,0,0,0,7.78,8.22H152a8,8,0,0,0,8-7.78A54.86,54.86,0,0,0,144,96a54.65,54.65,0,0,0-77.27,0L32,130.75A54.62,54.62,0,0,0,70.56,224h0a54.28,54.28,0,0,0,38.64-16l11-11A8,8,0,0,0,109,185.66Z\"/>",
  search: "<path d=\"M192,112a80,80,0,1,1-80-80A80,80,0,0,1,192,112Z\" opacity=\"0.2\"/><path d=\"M229.66,218.34,179.6,168.28a88.21,88.21,0,1,0-11.32,11.31l50.06,50.07a8,8,0,0,0,11.32-11.32ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z\"/>",
  reply: "<path d=\"M80,56v96L32,104Z\" opacity=\"0.2\"/><path d=\"M128,96H88V56a8,8,0,0,0-13.66-5.66l-48,48a8,8,0,0,0,0,11.32l48,48A8,8,0,0,0,88,152V112h40a88.1,88.1,0,0,1,88,88,8,8,0,0,0,16,0A104.11,104.11,0,0,0,128,96ZM72,132.69,43.31,104,72,75.31Z\"/>",
  spark: "<path d=\"M194.82,151.43l-55.09,20.3-20.3,55.09a7.92,7.92,0,0,1-14.86,0l-20.3-55.09-55.09-20.3a7.92,7.92,0,0,1,0-14.86l55.09-20.3,20.3-55.09a7.92,7.92,0,0,1,14.86,0l20.3,55.09,55.09,20.3A7.92,7.92,0,0,1,194.82,151.43Z\" opacity=\"0.2\"/><path d=\"M197.58,129.06,146,110l-19-51.62a15.92,15.92,0,0,0-29.88,0L78,110l-51.62,19a15.92,15.92,0,0,0,0,29.88L78,178l19,51.62a15.92,15.92,0,0,0,29.88,0L146,178l51.62-19a15.92,15.92,0,0,0,0-29.88ZM137,164.22a8,8,0,0,0-4.74,4.74L112,223.85,91.78,169A8,8,0,0,0,87,164.22L32.15,144,87,123.78A8,8,0,0,0,91.78,119L112,64.15,132.22,119a8,8,0,0,0,4.74,4.74L191.85,144ZM144,40a8,8,0,0,1,8-8h16V16a8,8,0,0,1,16,0V32h16a8,8,0,0,1,0,16H184V64a8,8,0,0,1-16,0V48H152A8,8,0,0,1,144,40ZM248,88a8,8,0,0,1-8,8h-8v8a8,8,0,0,1-16,0V96h-8a8,8,0,0,1,0-16h8V72a8,8,0,0,1,16,0v8h8A8,8,0,0,1,248,88Z\"/>",
  sliders: "<path d=\"M128,80a24,24,0,1,1-24-24A24,24,0,0,1,128,80Zm40,72a24,24,0,1,0,24,24A24,24,0,0,0,168,152Z\" opacity=\"0.2\"/><path d=\"M40,88H73a32,32,0,0,0,62,0h81a8,8,0,0,0,0-16H135a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16Zm64-24A16,16,0,1,1,88,80,16,16,0,0,1,104,64ZM216,168H199a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16h97a32,32,0,0,0,62,0h17a8,8,0,0,0,0-16Zm-48,24a16,16,0,1,1,16-16A16,16,0,0,1,168,192Z\"/>",
  gear: "<path d=\"M230.1,108.76,198.25,90.62c-.64-1.16-1.31-2.29-2-3.41l-.12-36A104.61,104.61,0,0,0,162,32L130,49.89c-1.34,0-2.69,0-4,0L94,32A104.58,104.58,0,0,0,59.89,51.25l-.16,36c-.7,1.12-1.37,2.26-2,3.41l-31.84,18.1a99.15,99.15,0,0,0,0,38.46l31.85,18.14c.64,1.16,1.31,2.29,2,3.41l.12,36A104.61,104.61,0,0,0,94,224l32-17.87c1.34,0,2.69,0,4,0L162,224a104.58,104.58,0,0,0,34.08-19.25l.16-36c.7-1.12,1.37-2.26,2-3.41l31.84-18.1A99.15,99.15,0,0,0,230.1,108.76ZM128,168a40,40,0,1,1,40-40A40,40,0,0,1,128,168Z\" opacity=\"0.2\"/><path d=\"M128,80a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Zm109.94-52.79a8,8,0,0,0-3.89-5.4l-29.83-17-.12-33.62a8,8,0,0,0-2.83-6.08,111.91,111.91,0,0,0-36.72-20.67,8,8,0,0,0-6.46.59L128,41.85,97.88,25a8,8,0,0,0-6.47-.6A111.92,111.92,0,0,0,54.73,45.15a8,8,0,0,0-2.83,6.07l-.15,33.65-29.83,17a8,8,0,0,0-3.89,5.4,106.47,106.47,0,0,0,0,41.56,8,8,0,0,0,3.89,5.4l29.83,17,.12,33.63a8,8,0,0,0,2.83,6.08,111.91,111.91,0,0,0,36.72,20.67,8,8,0,0,0,6.46-.59L128,214.15,158.12,231a7.91,7.91,0,0,0,3.9,1,8.09,8.09,0,0,0,2.57-.42,112.1,112.1,0,0,0,36.68-20.73,8,8,0,0,0,2.83-6.07l.15-33.65,29.83-17a8,8,0,0,0,3.89-5.4A106.47,106.47,0,0,0,237.94,107.21Zm-15,34.91-28.57,16.25a8,8,0,0,0-3,3c-.58,1-1.19,2.06-1.81,3.06a7.94,7.94,0,0,0-1.22,4.21l-.15,32.25a95.89,95.89,0,0,1-25.37,14.3L134,199.13a8,8,0,0,0-3.91-1h-.19c-1.21,0-2.43,0-3.64,0a8.1,8.1,0,0,0-4.1,1l-28.84,16.1A96,96,0,0,1,67.88,201l-.11-32.2a8,8,0,0,0-1.22-4.22c-.62-1-1.23-2-1.8-3.06a8.09,8.09,0,0,0-3-3.06l-28.6-16.29a90.49,90.49,0,0,1,0-28.26L61.67,97.63a8,8,0,0,0,3-3c.58-1,1.19-2.06,1.81-3.06a7.94,7.94,0,0,0,1.22-4.21l.15-32.25a95.89,95.89,0,0,1,25.37-14.3L122,56.87a8,8,0,0,0,4.1,1c1.21,0,2.43,0,3.64,0a8,8,0,0,0,4.1-1l28.84-16.1A96,96,0,0,1,188.12,55l.11,32.2a8,8,0,0,0,1.22,4.22c.62,1,1.23,2,1.8,3.06a8.09,8.09,0,0,0,3,3.06l28.6,16.29A90.49,90.49,0,0,1,222.9,142.12Z\"/>",
  card: "<path d=\"M232,96v96a8,8,0,0,1-8,8H32a8,8,0,0,1-8-8V96Z\" opacity=\"0.2\"/><path d=\"M224,48H32A16,16,0,0,0,16,64V192a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V64A16,16,0,0,0,224,48Zm0,16V88H32V64Zm0,128H32V104H224v88Zm-16-24a8,8,0,0,1-8,8H168a8,8,0,0,1,0-16h32A8,8,0,0,1,208,168Zm-64,0a8,8,0,0,1-8,8H120a8,8,0,0,1,0-16h16A8,8,0,0,1,144,168Z\"/>",
  help: "<path d=\"M224,128a96,96,0,1,1-96-96A96,96,0,0,1,224,128Z\" opacity=\"0.2\"/><path d=\"M140,180a12,12,0,1,1-12-12A12,12,0,0,1,140,180ZM128,72c-22.06,0-40,16.15-40,36v4a8,8,0,0,0,16,0v-4c0-11,10.77-20,24-20s24,9,24,20-10.77,20-24,20a8,8,0,0,0-8,8v8a8,8,0,0,0,16,0v-.72c18.24-3.35,32-17.9,32-35.28C168,88.15,150.06,72,128,72Zm104,56A104,104,0,1,1,128,24,104.11,104.11,0,0,1,232,128Zm-16,0a88,88,0,1,0-88,88A88.1,88.1,0,0,0,216,128Z\"/>",
  globe: "<path d=\"M128,24a80,80,0,0,0-80,80c0,72,80,128,80,128s80-56,80-128A80,80,0,0,0,128,24Zm0,112a32,32,0,1,1,32-32A32,32,0,0,1,128,136Z\" opacity=\"0.2\"/><path d=\"M128,64a40,40,0,1,0,40,40A40,40,0,0,0,128,64Zm0,64a24,24,0,1,1,24-24A24,24,0,0,1,128,128Zm0-112a88.1,88.1,0,0,0-88,88c0,31.4,14.51,64.68,42,96.25a254.19,254.19,0,0,0,41.45,38.3,8,8,0,0,0,9.18,0A254.19,254.19,0,0,0,174,200.25c27.45-31.57,42-64.85,42-96.25A88.1,88.1,0,0,0,128,16Zm0,206c-16.53-13-72-60.75-72-118a72,72,0,0,1,144,0C200,161.23,144.53,209,128,222Z\"/>",
  bag: "<path d=\"M224,118.31V200a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V118.31h0A191.14,191.14,0,0,0,128,144,191.08,191.08,0,0,0,224,118.31Z\" opacity=\"0.2\"/><path d=\"M104,112a8,8,0,0,1,8-8h32a8,8,0,0,1,0,16H112A8,8,0,0,1,104,112ZM232,72V200a16,16,0,0,1-16,16H40a16,16,0,0,1-16-16V72A16,16,0,0,1,40,56H80V48a24,24,0,0,1,24-24h48a24,24,0,0,1,24,24v8h40A16,16,0,0,1,232,72ZM96,56h64V48a8,8,0,0,0-8-8H104a8,8,0,0,0-8,8ZM40,72v41.62A184.07,184.07,0,0,0,128,136a184,184,0,0,0,88-22.39V72ZM216,200V131.63A200.25,200.25,0,0,1,128,152a200.19,200.19,0,0,1-88-20.36V200H216Z\"/>",
  home: "<path d=\"M216,120v96H152V152H104v64H40V120a8,8,0,0,1,2.34-5.66l80-80a8,8,0,0,1,11.32,0l80,80A8,8,0,0,1,216,120Z\" opacity=\"0.2\"/><path d=\"M219.31,108.68l-80-80a16,16,0,0,0-22.62,0l-80,80A15.87,15.87,0,0,0,32,120v96a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V160h32v56a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V120A15.87,15.87,0,0,0,219.31,108.68ZM208,208H160V152a8,8,0,0,0-8-8H104a8,8,0,0,0-8,8v56H48V120l80-80,80,80Z\"/>",
  clock: "<path d=\"M224,128a96,96,0,1,1-96-96A96,96,0,0,1,224,128Z\" opacity=\"0.2\"/><path d=\"M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm64-88a8,8,0,0,1-8,8H128a8,8,0,0,1-8-8V72a8,8,0,0,1,16,0v48h48A8,8,0,0,1,192,128Z\"/>",
  x: "<path d=\"M224,128a96,96,0,1,1-96-96A96,96,0,0,1,224,128Z\" opacity=\"0.2\"/><path d=\"M165.66,101.66,139.31,128l26.35,26.34a8,8,0,0,1-11.32,11.32L128,139.31l-26.34,26.35a8,8,0,0,1-11.32-11.32L116.69,128,90.34,101.66a8,8,0,0,1,11.32-11.32L128,116.69l26.34-26.35a8,8,0,0,1,11.32,11.32ZM232,128A104,104,0,1,1,128,24,104.11,104.11,0,0,1,232,128Zm-16,0a88,88,0,1,0-88,88A88.1,88.1,0,0,0,216,128Z\"/>",
  check: "<path d=\"M216,56v56c0,96-88,120-88,120S40,208,40,112V56a8,8,0,0,1,8-8H208A8,8,0,0,1,216,56Z\" opacity=\"0.2\"/><path d=\"M208,40H48A16,16,0,0,0,32,56v56c0,52.72,25.52,84.67,46.93,102.19,23.06,18.86,46,25.26,47,25.53a8,8,0,0,0,4.2,0c1-.27,23.91-6.67,47-25.53C198.48,196.67,224,164.72,224,112V56A16,16,0,0,0,208,40Zm0,72c0,37.07-13.66,67.16-40.6,89.42A129.3,129.3,0,0,1,128,223.62a128.25,128.25,0,0,1-38.92-21.81C61.82,179.51,48,149.3,48,112l0-56,160,0ZM82.34,141.66a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32l-56,56a8,8,0,0,1-11.32,0Z\"/>",
  bell: "<path d=\"M208,192H48a8,8,0,0,1-6.88-12C47.71,168.6,56,139.81,56,104a72,72,0,0,1,144,0c0,35.82,8.3,64.6,14.9,76A8,8,0,0,1,208,192Z\" opacity=\"0.2\"/><path d=\"M221.8,175.94C216.25,166.38,208,139.33,208,104a80,80,0,1,0-160,0c0,35.34-8.26,62.38-13.81,71.94A16,16,0,0,0,48,200H88.81a40,40,0,0,0,78.38,0H208a16,16,0,0,0,13.8-24.06ZM128,216a24,24,0,0,1-22.62-16h45.24A24,24,0,0,1,128,216ZM48,184c7.7-13.24,16-43.92,16-80a64,64,0,1,1,128,0c0,36.05,8.28,66.73,16,80Z\"/>",
  refresh: "<path d=\"M216,128a88,88,0,1,1-88-88A88,88,0,0,1,216,128Z\" opacity=\"0.2\"/><path d=\"M224,48V96a8,8,0,0,1-8,8H168a8,8,0,0,1,0-16h28.69L182.06,73.37a79.56,79.56,0,0,0-56.13-23.43h-.45A79.52,79.52,0,0,0,69.59,72.71,8,8,0,0,1,58.41,61.27a96,96,0,0,1,135,.79L208,76.69V48a8,8,0,0,1,16,0ZM186.41,183.29a80,80,0,0,1-112.47-.66L59.31,168H88a8,8,0,0,0,0-16H40a8,8,0,0,0-8,8v48a8,8,0,0,0,16,0V179.31l14.63,14.63A95.43,95.43,0,0,0,130,222.06h.53a95.36,95.36,0,0,0,67.07-27.33,8,8,0,0,0-11.18-11.44Z\"/>",
  chat: "<path d=\"M224,64V192a8,8,0,0,1-8,8H80L45.15,230.11A8,8,0,0,1,32,224V64a8,8,0,0,1,8-8H216A8,8,0,0,1,224,64Z\" opacity=\"0.2\"/><path d=\"M216,48H40A16,16,0,0,0,24,64V224a15.85,15.85,0,0,0,9.24,14.5A16.13,16.13,0,0,0,40,240a15.89,15.89,0,0,0,10.25-3.78l.09-.07L83,208H216a16,16,0,0,0,16-16V64A16,16,0,0,0,216,48ZM40,224h0ZM216,192H80a8,8,0,0,0-5.23,1.95L40,224V64H216ZM88,112a8,8,0,0,1,8-8h64a8,8,0,0,1,0,16H96A8,8,0,0,1,88,112Zm0,32a8,8,0,0,1,8-8h64a8,8,0,1,1,0,16H96A8,8,0,0,1,88,144Z\"/>",
  moon: "<path d=\"M227.89,147.89A96,96,0,1,1,108.11,28.11,96.09,96.09,0,0,0,227.89,147.89Z\" opacity=\"0.2\"/><path d=\"M233.54,142.23a8,8,0,0,0-8-2,88.08,88.08,0,0,1-109.8-109.8,8,8,0,0,0-10-10,104.84,104.84,0,0,0-52.91,37A104,104,0,0,0,136,224a103.09,103.09,0,0,0,62.52-20.88,104.84,104.84,0,0,0,37-52.91A8,8,0,0,0,233.54,142.23ZM188.9,190.34A88,88,0,0,1,65.66,67.11a89,89,0,0,1,31.4-26A106,106,0,0,0,96,56,104.11,104.11,0,0,0,200,160a106,106,0,0,0,14.92-1.06A89,89,0,0,1,188.9,190.34Z\"/>",
  file: "<path d=\"M208,72V184a8,8,0,0,1-8,8H176V104L136,64H80V40a8,8,0,0,1,8-8h80Z\" opacity=\"0.2\"/><path d=\"M213.66,66.34l-40-40A8,8,0,0,0,168,24H88A16,16,0,0,0,72,40V56H56A16,16,0,0,0,40,72V216a16,16,0,0,0,16,16H168a16,16,0,0,0,16-16V200h16a16,16,0,0,0,16-16V72A8,8,0,0,0,213.66,66.34ZM168,216H56V72h76.69L168,107.31v84.53c0,.06,0,.11,0,.16s0,.1,0,.16V216Zm32-32H184V104a8,8,0,0,0-2.34-5.66l-40-40A8,8,0,0,0,136,56H88V40h76.69L200,75.31Zm-56-32a8,8,0,0,1-8,8H88a8,8,0,0,1,0-16h48A8,8,0,0,1,144,152Zm0,32a8,8,0,0,1-8,8H88a8,8,0,0,1,0-16h48A8,8,0,0,1,144,184Z\"/>",
  play: "<path d=\"M128,32a96,96,0,1,0,96,96A96,96,0,0,0,128,32ZM108,168V88l64,40Z\" opacity=\"0.2\"/><path d=\"M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm48.24-94.78-64-40A8,8,0,0,0,100,88v80a8,8,0,0,0,12.24,6.78l64-40a8,8,0,0,0,0-13.56ZM116,153.57V102.43L156.91,128Z\"/>",
  task: "<path d=\"M208,48V216a8,8,0,0,1-8,8H56a8,8,0,0,1-8-8V48a8,8,0,0,1,8-8H96a39.83,39.83,0,0,0-8,24v8h80V64a39.83,39.83,0,0,0-8-24h40A8,8,0,0,1,208,48Z\" opacity=\"0.2\"/><path d=\"M168,152a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,152Zm-8-40H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm56-64V216a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V48A16,16,0,0,1,56,32H92.26a47.92,47.92,0,0,1,71.48,0H200A16,16,0,0,1,216,48ZM96,64h64a32,32,0,0,0-64,0ZM200,48H173.25A47.93,47.93,0,0,1,176,64v8a8,8,0,0,1-8,8H88a8,8,0,0,1-8-8V64a47.93,47.93,0,0,1,2.75-16H56V216H200Z\"/>",
  lock: "<path d=\"M216,96V208a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V96a8,8,0,0,1,8-8H208A8,8,0,0,1,216,96Z\" opacity=\"0.2\"/><path d=\"M208,80H176V56a48,48,0,0,0-96,0V80H48A16,16,0,0,0,32,96V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V96A16,16,0,0,0,208,80ZM96,56a32,32,0,0,1,64,0V80H96ZM208,208H48V96H208V208Zm-68-56a12,12,0,1,1-12-12A12,12,0,0,1,140,152Z\"/>",
};
function settingsGlyph(name, size) {
  const paths = SETTINGS_GLYPHS[name];
  if (!paths) return ic(name, size);
  return `<svg class="i ph" width="${size}" height="${size}" viewBox="0 0 256 256" aria-hidden="true">${paths}</svg>`;
}
function settingsTile(name, size = 20) {
  return iconTile(name, size, settingsGlyph(name, size));
}

/* ---------- настройки по площадкам: сверху переключатель, у каждой свои разделы ---------- */
const HABR = '<svg class="bmk" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="16" fill="#5B8FB9"/><path d="M10 9v14M22 9v14M10 16h12" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>';
const LINKEDIN = '<img class="bmk brand-icon" src="linkedin-brand.png" alt="" aria-hidden="true">';
const SITES = '<svg class="bmk" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="16" fill="#E0A24C"/><circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M8 16h16M16 8c3 3 3 13 0 16-3-3-3-13 0-16Z" fill="none" stroke="#fff" stroke-width="1.8"/></svg>';
let setPlat = localStorage.getItem('cj-set-plat') || 'all';
function platTabs() {
  if (document.getElementById('shRoot')) return;
  const wrap = $('#set .wrap'); if (!wrap || wrap.classList.contains('sh-wrap') || $('.plats', wrap)) return;
  const tabs = [
    ['all', 'Общие', settingsTile('gear', 14)],
    ['hh', 'hh.ru', BRAND.hh], ['tg', 'Telegram', BRAND.tg], ['habr', 'Хабр', HABR],
    ['linkedin', 'LinkedIn', LINKEDIN], ['avito', 'Авито', '<span class="platform-mark avito-mark">' + ic('avito', 19) + '</span>'],
    ['getmatch', 'GetMatch', '<img class="bmk brand-icon" src="getmatch-brand.svg" alt="" aria-hidden="true">'],
    ['geekjob', 'GeekJob', '<span class="platform-mark geekjob-mark">' + ic('geekjob', 19) + '</span>'],
    ['sites', 'Сайты', SITES], ['direct', 'Компании', settingsTile('company', 14)]
  ];
  if (!tabs.some(([key]) => key === setPlat)) setPlat = 'hh';
  const siteIds = { habr: 'habr_career', linkedin: 'linkedin', avito: 'avito', getmatch: 'getmatch', geekjob: 'geekjob' };
  const parts = $$(':scope > section, :scope > .card', wrap);
  parts.forEach(s => {
    const cap = ($('.cap', s)?.textContent || '').toLowerCase();
    s.dataset.plat = /приложение/.test(cap) ? 'all' : /другие каналы/.test(cap) ? 'gone' : 'hh';
  });
  $$('[data-plat="gone"]', wrap).forEach(e => e.remove());
  $$(':scope > details', wrap).forEach(e => { e.dataset.plat = 'hh'; });
  $$(':scope > p.hint', wrap).forEach(e => { e.dataset.plat = 'hh'; });
  wrap.insertAdjacentHTML('beforeend',
    '<section data-plat="tg"><h2 class="cap">Вакансии из Telegram</h2><div class="card">' +
    navRow('tg-channels', 'Каналы', String(TG.channels.length || ''), 'откуда агент берёт вакансии') +
    navRow('tg-settings', 'Отсев и парсер', '', 'ключевые слова, стоп-слова, лимит сообщений') +
    navRow('tg-posts', 'Газета вакансий', '', 'листать новые посты') + '</div></section>' +
    Object.entries(siteIds).map(([key, id]) =>
      '<section data-plat="' + key + '"><h2 class="cap">Аккаунт</h2><div class="card pad" data-platform-auth="' + id + '"></div></section>' +
      '<section class="platform-settings-section" data-plat="' + key + '"><div data-platform-settings="' + id + '"></div></section>'
    ).join('') +
    '<section data-plat="sites"><div class="soon">' + SITES + '<b>Сайты компаний</b><p class="t2 sm">Настройки сайтов компаний.</p></div></section>' +
    '<section data-plat="direct"><h2 class="cap">Напрямую компаниям</h2><div class="card">' +
    navRow('direct', 'Письма и контакты HR', '', 'черновики, контакты, рассылки, импорт') + '</div></section>');
  mountGeneralSettings(wrap);
  const first = $(':scope > section', wrap);
  first.insertAdjacentHTML('beforebegin', '<div class="platform-switcher">' +
    '<button type="button" class="platform-scroll" data-direction="-1" aria-label="Прокрутить площадки влево">' + ic('back', 16) + '</button>' +
    '<div class="plats" role="tablist" aria-label="Площадка">' +
    tabs.map(([key, name, mark]) => '<button type="button" role="tab" data-plat-tab="' + key +
      '" aria-selected="' + (key === setPlat) + '" tabindex="' + (key === setPlat ? '0' : '-1') + '">' + mark + '<span>' + name + '</span></button>').join('') + '<i class="plens"></i></div>' +
    '<button type="button" class="platform-scroll" data-direction="1" aria-label="Прокрутить площадки вправо">' + ic('right', 16) + '</button></div>');
  bindPlatformScroller($('.platform-switcher', wrap));
  $('.plats', wrap).onclick = e => {
    const b = e.target.closest('[data-plat-tab]'); if (!b) return;
    setPlat = b.dataset.platTab; localStorage.setItem('cj-set-plat', setPlat); platShow(true);
  };
  platShow(false);
  settingsIcons();
}
function platShow(anim) {
  if (document.getElementById('shRoot')) return;
  const wrap = $('#set .wrap'); if (!wrap || wrap.classList.contains('sh-wrap')) return;
  $$('.plats [data-plat-tab]', wrap).forEach(b => {
    const active = b.dataset.platTab === setPlat;
    b.setAttribute('aria-selected', active); b.tabIndex = active ? 0 : -1;
  });
  const on = $('[data-plat-tab="' + setPlat + '"]', wrap), lens = $('.plens', wrap);
  const previousPlatform = wrap.dataset.activePlatform;
  wrap.dataset.activePlatform = setPlat;
  if (on && lens) {
    lens.style.width = on.offsetWidth + 'px'; lens.style.transform = 'translateX(' + on.offsetLeft + 'px)';
  }
  let sectionOrder = 0;
  $$('[data-plat]:not([data-plat-tab])', wrap).forEach(s => {
    s.hidden = s.dataset.plat !== setPlat;
    if (!s.hidden && anim && !REDUCE && s.tagName === 'SECTION') {
      s.style.setProperty('--section-order', Math.min(sectionOrder++, 3));
      restart(s, 'platIn');
    }
  });
  if (setPlat === 'all') loadGeneralSettings(previousPlatform !== 'all');
  const auth = $('[data-plat="' + setPlat + '"] [data-platform-auth]', wrap);
  if (auth && !auth.dataset.loaded) { auth.dataset.loaded = '1'; window.renderPlatformAuth?.(auth); }
  const host = $('[data-plat="' + setPlat + '"] [data-platform-settings]', wrap);
  if (host && !host.dataset.loaded) {
    host.dataset.loaded = '1'; host.textContent = 'Загрузка настроек…';
    ACT['platform-filters'](host, host.dataset.platformSettings).catch(() => { delete host.dataset.loaded; });
  }
  if (anim) $('#set')?.scrollTo({ top: 0, behavior: 'auto' });
  if (anim || !$('.set-nav', wrap)) settingsNav();
}
addEventListener('resize', () => platShow(false));
