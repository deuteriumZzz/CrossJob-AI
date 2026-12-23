'use strict';
/* CrossJob-AI · «Отклики».
   Работает с /api/applications/hub: счётчики за неделю / месяц / всё время
   (totals — одна шкала на весь экран, H5), лента откликов с полосой дней
   (C1 — вместо отдельного архива), шторка отклика с этапом, оценкой и
   собеседованием (C7, H2). Без сервера — «Нет связи · Повторить» (C8),
   без демо-данных. Раздел «Общение» (#stats) — диалоги всех площадок,
   на компьютере список и чат рядом; «Аналитика» — слой из левого меню. */
(function () {
  if (window.__crossjobAppsHub) return;
  window.__crossjobAppsHub = true;

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SOURCE_LABEL = {
    headhunter: 'hh.ru', hh: 'hh.ru', habr_career: 'Хабр Карьера', habr: 'Хабр Карьера',
    linkedin: 'LinkedIn', avito: 'Авито', geekjob: 'GeekJob', getmatch: 'GetMatch',
    telegram: 'Telegram', direct: 'Напрямую', email_campaign: 'Рассылка', djinni: 'Djinni'
  };
  const OUTCOME = {
    sent: { cls: 'sent', label: 'ОТКЛИК', ru: 'Отправлен' },
    replied: { cls: 'replied', label: 'ОТВЕТ', ru: 'Ответили' },
    invitation: { cls: 'invitation', label: 'ПРИГЛАШЕНИЕ', ru: 'Приглашение' },
    test: { cls: 'test', label: 'ТЕСТ', ru: 'Тестовое' },
    offer: { cls: 'offer', label: 'ОФФЕР', ru: 'Оффер' },
    rejected: { cls: 'rejected', label: 'ОТКАЗ', ru: 'Отказ' },
    skipped: { cls: 'skipped', label: 'ОТСЕЯНО', ru: 'Отсеяно ИИ' }
  };
  const PERIODS = [['week', 'Неделя', 7], ['month', 'Месяц', 30], ['all', 'Всё время', 0]];
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const POLL_MS = 45000;

  const AH = {
    live: false,
    error: '',
    data: null,
    feed: 400,
    loading: false,
    openEntry: null,
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.from((r || document).querySelectorAll(s)); }
  function num(n) { return Number(n || 0).toLocaleString('ru-RU'); }
  function plural(n, a, b, c) { const m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); }
  function brand(key, size) {
    if (window.CJBrandIcon) {
      const img = window.CJBrandIcon(key, size || 18);
      if (img) return img;
    }
    return '';
  }
  function sourceLabel(id) {
    if (SOURCE_LABEL[id]) return SOURCE_LABEL[id];
    const row = AH.data && (AH.data.sources || []).find(s => s.id === id);
    return row ? row.label : id;
  }
  function icon(name, size) {
    const paths = {
      refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
      paper: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h4"/><path d="M3 7v13h3M21 7v13h-3"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
      chat: '<path d="M20 11.5a7.5 7.5 0 0 1-10.9 6.6L4.6 19.5l1.5-3.8A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8.5 10.5h7m-7 3h4.5"/>',
      send: '<path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="m10 13 4.5-4.5"/>',
      reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 7 7v4"/>',
      inv: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
      reject: '<circle cx="12" cy="12" r="8.5"/><path d="m6.5 17.5 11-11"/>',
      cut: '<path d="M4.5 5.5h15l-5.7 6.7v5.5l-3.6 1.5v-7zM18 15.5h3"/>',
      offer: '<rect x="4" y="7" width="16" height="12.5" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12.5h16M11 12v2.5h2V12"/>',
      clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
      arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
      up: '<path d="M7 17 17 7M9 7h8v8"/>',
      down: '<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>',
      chev: '<path d="m6 9 6 6 6-6"/>',
      edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
      close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
      spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
      list: '<path d="M4 6h16M4 12h16M4 18h10"/><circle cx="19" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
      check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
      lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
      chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
      inbox: '<path d="M4 13.5h4.5l1.5 2h4l1.5-2H20"/><path d="M5.5 5h13L20 13.5v4A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5v-4Z"/>'
    };
    return '<svg class="ah-svg" width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.list) + '</svg>';
  }
  function outcomeOf(entry) {
    const key = OUTCOME[entry.outcome] ? entry.outcome : 'sent';
    return { key: key, cls: OUTCOME[key].cls, label: entry.outcome_label || OUTCOME[key].label, ru: OUTCOME[key].ru };
  }


  /* ────────────────────────────── data loading ────────────────────────────── */
  async function fetchHub() {
    const r = await fetch('/api/applications/hub?feed=' + AH.feed, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function loadData(silent) {
    if (AH.loading) return false;
    AH.loading = true;
    const before = AH.data && AH.data.generated_at;
    try {
      AH.data = await fetchHub();
      AH.live = true;
      AH.error = '';
    } catch (e) {
      AH.live = false;
      AH.error = e.message || 'нет связи';
    }
    AH.loading = false;
    updateHomePromo();
    const stats = document.getElementById('stats');
    if (stats && !stats.hidden && !silent) renderStats();
    return !!AH.data && AH.data.generated_at !== before;
  }

  /* ────────────────────────────── helpers ────────────────────────────── */
  // C3: журнал хранит оценку ИИ 0–10 — показываем «7/10», а не «7%»
  function scoreText(v) { return esc(String(Math.round(Number(v) * 10) / 10)) + '/10'; }
  function localDateKey(d) {
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function fmtDate(iso, withTime) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const today = new Date();
    const key = localDateKey(d), todayKey = localDateKey(today);
    const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    let dayLabel;
    if (key === todayKey) dayLabel = 'Сегодня';
    else if (key === localDateKey(yest)) dayLabel = 'Вчера';
    else dayLabel = d.getDate() + ' ' + MONTHS_GEN[d.getMonth()];
    if (!withTime) return dayLabel;
    return dayLabel + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function fmtSalary(raw) {
    if (raw == null || raw === '') return '';
    if (typeof raw === 'number') return num(raw) + ' ₽';
    const s = String(raw).trim();
    if (!s) return '';
    if (/^\d+$/.test(s)) return num(Number(s)) + ' ₽';
    return s;
  }

  /* ────────────────────────────── shell ────────────────────────────── */
  function shellLoading() {
    return '<div class="wrap ah"><div class="ah-loading"><i class="ah-spin"></i><span>Собираю отклики по площадкам…</span></div></div>';
  }
  // C8: без сервера — честный экран, а не выдуманная лента
  function shellOffline() {
    return '<div class="wrap ah"><div class="ah-empty ah-offline"><span class="ah-empty-art">' + icon('inbox', 34) + '</span>' +
      '<b>Нет связи с приложением</b><p>Отклики хранятся у вас на компьютере — запустите CrossJob и повторите.</p>' +
      '<button type="button" class="ah-btn outline" data-ah-action="retry">' + icon('refresh', 14) + '<span>Повторить</span></button></div></div>';
  }
  // «Общение»: диалоги всех площадок; на компьютере чат открывается справа от списка
  function shellHtml() {
    return '<div class="wrap ah ah-inbox">' +
      '<header class="ah-top"><h1>Общение</h1><span class="ah-now-slot" id="ahNow">' + nowHtml() + '</span><span class="grow"></span>' +
      '<button type="button" class="ah-btn outline ah-an-btn" data-act="analytics">' + icon('chart', 15) + '<span>Аналитика</span></button></header>' +
      '<div class="ah-split"><div class="ah-split-list">' + chatsHtml() + '</div>' +
      '<div class="ah-pane" id="ahPane" aria-live="polite">' + paneEmptyHtml() + '</div></div></div>';
  }
  function paneEmptyHtml() {
    return '<div class="ah-pane-empty"><span class="ah-empty-art">' + icon('chat', 30) + '</span><b>Выберите диалог</b><p>Переписка, черновик агента и этап отклика откроются здесь.</p></div>';
  }

  /* ─────────────── «Аналитика»: только цифры — карточки живут в «Общении» ─────────────── */
  const AN = { period: localStorage.getItem('cj.ah.period') || 'week', data: null, error: '', seq: 0 };
  const PER_WORD = { week: 'за неделю', month: 'за месяц', all: 'за всё время' };
  const PREV_WORD = { week: 'прошлой неделе', month: 'прошлому месяцу' };
  const SCREEN_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05'];
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  // число «докручивается» до значения: data-count, а текст — уже итог (без JS и при reduced motion)
  function countHtml(n, cls) { return '<b class="' + (cls || '') + ' mono" data-count="' + (Number(n) || 0) + '">' + num(n) + '</b>'; }
  function ringHtml(p, color) {
    const r = 15, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, p));
    return '<svg class="an-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="' + r + '" class="an-ring-bg"/>' +
      '<circle cx="18" cy="18" r="' + r + '" class="an-ring-v" stroke="' + color + '" stroke-dasharray="' + c.toFixed(1) + '" style="--off:' + (c * (1 - v / 100)).toFixed(1) + ';--full:' + c.toFixed(1) + '"/></svg>';
  }
  function anCard(cls, title, sub, body, i) {
    return '<section class="an-card ' + cls + '" style="--d:' + (i * 70) + 'ms"><header><h4>' + title + '</h4>' + (sub ? '<p>' + sub + '</p>' : '') + '</header>' + body + '</section>';
  }
  function anHero(d) {
    const k = d.kpi, prev = k.prev_sent, diff = prev == null ? null : k.sent - prev;
    const delta = diff == null ? '' : '<span class="an-delta ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '">' +
      (diff === 0 ? 'столько же, сколько' : (diff > 0 ? '↑ ' : '↓ ') + num(Math.abs(diff)) + (diff > 0 ? ' больше, чем' : ' меньше, чем')) + ' по ' + PREV_WORD[d.period] + '</span>';
    const seen = k.sent + k.screened;
    const tile = (label, n, p, sub, color) => '<div class="an-kpi">' + ringHtml(p, color) + '<span><small>' + label + '</small>' + countHtml(n) + '<em>' + sub + '</em></span></div>';
    return '<section class="an-hero" style="--d:0ms"><div class="an-hero-main"><span class="an-cap">ОТКЛИКИ ' + esc(PER_WORD[d.period].toUpperCase()) + '</span>' +
      countHtml(k.sent, 'an-big') + delta + '</div><div class="an-kpis">' +
      tile('Ответили', k.replied, pct(k.replied, k.sent), pct(k.replied, k.sent) + '% откликов', '#e76624') +
      tile('Позвали дальше', k.invited, pct(k.invited, k.sent), pct(k.invited, k.sent) + '% откликов', '#00a888') +
      tile('Отсеял агент', k.screened, pct(k.screened, seen), seen ? 'из ' + num(seen) + ' вакансий' : 'вакансий не было', '#338ced') +
      '</div></section>';
  }
  function anFunnel(d, i) {
    const top = d.funnel[0].n || 1;
    const rows = d.funnel.map((f, j) => {
      const prev = j ? d.funnel[j - 1].n : 0;
      const conv = j ? '<span class="an-conv">' + (prev ? pct(f.n, prev) + '%' : '—') + '</span>' : '<span class="an-conv"></span>';
      return '<div class="an-frow" style="--w:' + Math.max(f.n ? 2 : 0, f.n / top * 100).toFixed(1) + '%;--j:' + j + '"><span class="an-flabel">' + esc(f.label) + '</span>' +
        '<span class="an-ftrack"><i class="an-fbar"></i></span>' + countHtml(f.n, 'an-fn') + conv + '</div>';
    }).join('');
    return anCard('an-funnel', 'Воронка', 'Как далеко доходят отклики · справа — сколько прошло с прошлого шага', rows, i);
  }
  function anTime(d, i) {
    const max = Math.max(1, ...d.timeline.map(t => t.sent));
    const unit = d.period === 'all' ? 'неделя с ' : '';
    const cols = d.timeline.map((t, j) => {
      const tip = unit + t.label + ': ' + plural(t.sent, 'отклик', 'отклика', 'откликов') + (t.sent ? ', ответили на ' + t.replied : '');
      return '<button type="button" class="an-col" style="--h:' + (t.sent / max * 100).toFixed(1) + '%;--r:' + (t.sent ? t.replied / t.sent * 100 : 0).toFixed(1) + '%;--j:' + j + '" data-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '">' +
        '<i class="an-colbar"><i class="an-colrep"></i></i><small>' + (j % Math.ceil(d.timeline.length / 8) === 0 || j === d.timeline.length - 1 ? esc(t.label) : '') + '</small></button>';
    }).join('');
    const legend = '<div class="an-legend"><span><i style="background:#338ced"></i>Отклики</span><span><i style="background:#e76624"></i>из них ответили</span></div>';
    return anCard('an-time', 'Ход поиска', d.period === 'all' ? 'Отклики по неделям' : 'Отклики по дням', legend + '<div class="an-cols" role="group" aria-label="Отклики по ' + (d.period === 'all' ? 'неделям' : 'дням') + '">' + cols + '<span class="an-tip" hidden></span></div>', i);
  }
  function anPlatforms(d, i) {
    if (!d.platforms.length) return '';
    const max = Math.max(1, ...d.platforms.map(p => p.sent));
    const rows = d.platforms.slice(0, 8).map((p, j) => '<div class="an-prow" style="--w:' + (p.sent / max * 100).toFixed(1) + '%;--j:' + j + '">' +
      '<span class="an-plabel">' + brand(p.id, 16) + '<span>' + esc(sourceLabel(p.id) || p.label) + '</span></span><span class="an-ptrack"><i></i></span>' +
      countHtml(p.sent, 'an-pn') + '<span class="an-prate' + (p.replied ? '' : ' none') + '">' + (p.replied ? pct(p.replied, p.sent) + '% ответов' : 'ответов нет') + '</span></div>').join('');
    return anCard('an-plat', 'Площадки', 'Куда ушли отклики и где отвечают', rows, i);
  }
  function anScores(d, i) {
    const bands = d.scores.filter(b => b.sent);
    if (bands.reduce((s, b) => s + b.sent, 0) < 10) return '';
    const rates = d.scores.map(b => b.sent ? b.replied / b.sent * 100 : 0), max = Math.max(1, ...rates);
    // вывод — только если разница заметная, а не шум в пару процентов
    const solid = d.scores.map((b, j) => b.sent >= 20 ? rates[j] : null).filter(v => v != null);
    const best = d.scores[rates.indexOf(Math.max(...rates))];
    const note = solid.length > 1 && Math.max(...solid) - Math.min(...solid) < 4
      ? 'Ответы почти не зависят от оценки — работодатели отвечают одинаково часто'
      : 'Чаще всего отвечают на отклики с оценкой ' + best.band;
    const cols = d.scores.map((b, j) => '<div class="an-scol" style="--h:' + (rates[j] / max * 100).toFixed(1) + '%;--j:' + j + '"><b class="mono">' + (b.sent ? Math.round(rates[j]) + '%' : '—') + '</b>' +
      '<i class="an-sbar"></i><span>' + esc(b.band) + '</span><small>' + plural(b.sent, 'отклик', 'отклика', 'откликов') + '</small></div>').join('');
    return anCard('an-score', 'Оценка ИИ и ответы', 'Как часто отвечают при разной оценке совпадения', '<div class="an-scols">' + cols + '</div>' +
      '<p class="an-note">' + icon('spark', 13) + esc(note) + '</p>', i);
  }
  function anScreened(d, i) {
    const total = d.screened.reduce((s, r) => s + r.count, 0);
    if (!total) return anCard('an-screen', 'Агент отсеял', '', '<p class="an-empty-line">' + esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' агент ничего не отсеивал.</p>', i);
    const segs = d.screened.map((r, j) => '<i style="--w:' + (r.count / total * 100).toFixed(2) + '%;--c:' + SCREEN_COLORS[j % 4] + ';--j:' + j + '" title="' + esc(r.reason + ': ' + num(r.count)) + '"></i>').join('');
    const list = d.screened.map((r, j) => '<li><i style="background:' + SCREEN_COLORS[j % 4] + '"></i><span>' + esc(r.reason) + '</span><b class="mono">' + num(r.count) + '</b><small>' + pct(r.count, total) + '%</small></li>').join('');
    return anCard('an-screen', 'Агент отсеял', 'Вакансии, на которые агент не стал откликаться', countHtml(total, 'an-mid') + '<div class="an-seg">' + segs + '</div><ul class="an-reasons">' + list + '</ul>' +
      '<button type="button" class="ah-link" data-act="skips">Посмотреть отсеянное</button>', i);
  }
  function anAgent(d, i) {
    const a = d.agent;
    const tile = (n, label, ic) => '<div class="an-atile">' + icon(ic, 16) + countHtml(n) + '<span>' + label + '</span></div>';
    return anCard('an-agent', 'Кейс сделал сам', esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' · по журналу агента',
      '<div class="an-agent-row">' + kase(a.bot_replies + a.drafts + a.forms_sent ? 'done' : 'idle', 'Кейс') + '<div class="an-atiles">' +
      tile(a.bot_replies, 'ответил чат-ботам', 'reply') + tile(a.drafts, 'написал черновиков', 'edit') +
      tile(a.forms_sent, 'отправил анкет', 'send') + tile(a.learned, 'ответов помнит', 'check') + '</div></div>', i);
  }
  function anHtml() {
    const d = AN.data;
    if (!d) return AN.error ? shellOffline() : shellLoading();
    if (!d.kpi.sent && !d.kpi.screened && d.period !== 'all') {
      return '<div class="an">' + anHero(d) + '<div class="ah-empty"><span class="ah-empty-art">' + icon('chart', 30) + '</span><b>' + esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' откликов не было</b>' +
        '<p><button type="button" class="ah-link" data-ah-period="all">Показать за всё время</button></p></div>' + anAgent(d, 1) + '</div>';
    }
    let i = 1;
    return '<div class="an">' + anHero(d) + anFunnel(d, i++) + anTime(d, i++) +
      '<div class="an-two">' + anPlatforms(d, i++) + anScores(d, i++) + '</div>' +
      '<div class="an-two">' + anScreened(d, i++) + anAgent(d, i++) + '</div></div>';
  }
  async function loadAnalytics() {
    const seq = ++AN.seq;
    try {
      const r = await fetch('/api/analytics?period=' + encodeURIComponent(AN.period), { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      if (seq !== AN.seq) return;
      AN.data = d; AN.error = '';
    } catch (e) {
      if (seq !== AN.seq) return;
      AN.error = e.message || 'нет связи';
    }
    refreshLayer();
  }
  // motion: карточки всплывают по очереди, полосы растут, числа докручиваются
  function animateAn(box) {
    if (REDUCE) return;
    box.classList.remove('an-in'); void box.offsetWidth; box.classList.add('an-in');
    $$('[data-count]', box).forEach(el => {
      const to = Number(el.dataset.count) || 0;
      if (to < 2) return;
      const t0 = performance.now(), dur = 900 + Math.min(500, to);
      const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = num(Math.round(to * e)); if (p < 1) requestAnimationFrame(step); };
      el.textContent = '0'; requestAnimationFrame(step);
    });
  }
  function updatedText() {
    const at = AN.data && AN.data.generated_at ? new Date(AN.data.generated_at) : null;
    return at && !isNaN(at) ? 'обновлено ' + String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0') : '';
  }
  function layerHtml() {
    const periods = PERIODS.map(p => '<button type="button" class="' + (AN.period === p[0] ? 'on' : '') + '" data-ah-period="' + p[0] + '" aria-pressed="' + (AN.period === p[0]) + '">' + p[1] + '</button>').join('');
    return '<div class="sh-head ah-layer-head"><div class="grow"><h3>Аналитика</h3><div class="sub"><span class="ah-live"><i></i><span id="ahUpdated">' + esc(updatedText()) + '</span></span></div></div>' +
      '<div class="ah-period" role="group" aria-label="Период" style="--i:' + Math.max(0, PERIODS.findIndex(p => p[0] === AN.period)) + '"><i class="ah-period-thumb"></i>' + periods + '</div>' +
      '<a class="ah-btn ghost sq" href="/api/export/applied-log" download title="Скачать журнал откликов" aria-label="Скачать журнал откликов">' + icon('down', 15) + '</a>' +
      '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
      '<div class="sh-body ah ah-an" id="ahLayer">' + anHtml() + '</div>';
  }
  function sideOn(on) {
    document.querySelectorAll('[data-act="analytics"].tab').forEach(b => b.classList.toggle('on', on));
  }
  function openLayer() {
    if (document.getElementById('ahLayer')) return;
    try { window.open(layerHtml(), { kind: 'side', cls: 'ah-side', label: 'Аналитика', onClose: () => { sideOn(false); AH.openEntry = null; } }); } catch (e) { return; }
    sideOn(true);
    const box = document.getElementById('ahLayer');
    if (box && AN.data) animateAn(box);
    loadAnalytics();
  }
  function refreshLayer() {
    const box = document.getElementById('ahLayer');
    if (!box) return;
    const sheet = box.closest('.sheet') || box.parentNode;
    const per = sheet.querySelector('.ah-period');
    if (per) {
      per.style.setProperty('--i', Math.max(0, PERIODS.findIndex(p => p[0] === AN.period)));
      $$('button', per).forEach(b => { const on = b.dataset.ahPeriod === AN.period; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
    const up = document.getElementById('ahUpdated');
    if (up) up.textContent = updatedText();
    const html = anHtml();
    if (box._html === html) return;
    box._html = html;
    box.innerHTML = html;
    animateAn(box);
  }
  function setPeriod(p) {
    AN.period = p; localStorage.setItem('cj.ah.period', p);
    refreshLayer(); loadAnalytics();
  }
  // подсказка над столбиком — вместо системного title, сразу и у курсора
  function anTip(e) {
    const col = e.target.closest && e.target.closest('.an-col');
    const box = col && col.closest('.an-cols');
    const tip = (box || document).querySelector('.an-tip');
    document.querySelectorAll('.an-tip').forEach(t => { if (t !== tip) t.hidden = true; });
    if (!col || !tip) return;
    tip.textContent = col.dataset.tip; tip.hidden = false;
    const b = box.getBoundingClientRect(), c = col.getBoundingClientRect();
    tip.style.left = Math.max(0, Math.min(b.width - tip.offsetWidth, c.left - b.left + c.width / 2 - tip.offsetWidth / 2)) + 'px';
  }

  /* ─────────────── переписка: одна на все площадки (M3.2) ─────────────── */
  // Диалоги с /api/chats в одном формате; у каждой площадки свой адаптер на
  // сервере. Здесь только список, фильтры и один чат-лист.
  const CH = { items: [], next: '', loading: false, loaded: false, errors: {}, platforms: [], platform: 'all', kind: 'all', q: '', forms: {}, formsRunning: false, formRun: '', act: {}, cur: null };
  // вкладка Настроек для «Подключить» (settings-hub.js TAB_TO_PLATFORM_KEY)
  const SETTINGS_TAB = { headhunter: 'hh', telegram: 'telegram', habr_career: 'habr', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };
  // категории Переписки: чей ход и чем кончилось. Фильтр по предикату — приглашение может быть и «Нужно действие»
  const CHAT_KINDS = [
    ['all', 'Все', () => true],
    ['need', 'Нужно действие', c => chatKind(c) === 'need'],
    ['invited', 'Приглашения', c => c.state === 'invited' || c.state === 'hired'],
    ['wrote', 'Ответили', c => chatKind(c) === 'wrote'],
    ['silent', 'Ждём ответа', c => chatKind(c) === 'silent'],
    ['discard', 'Отказы', c => chatKind(c) === 'discard']
  ];
  function kindPred(k) { return (CHAT_KINDS.find(x => x[0] === k) || CHAT_KINDS[0])[2]; }
  // одна метка статуса на диалог — в строке списка и в шапке чата
  function chatStatus(c) {
    const days = c.time ? Math.floor((Date.now() - new Date(c.time)) / 864e5) : 0;
    if (c.state === 'hired') return { cls: 'offer', label: 'Приняли', note: 'Работодатель отметил, что вас приняли' };
    if (c.state === 'invited') return { cls: 'invitation', label: c.state_label === 'собеседование' ? 'Собеседование' : 'Приглашение', note: 'Работодатель пригласил — договоритесь о времени собеседования' };
    if (c.state === 'rejected') return { cls: 'rejected', label: 'Отказ', note: 'Работодатель отказал — писать сюда больше не нужно' };
    const task = chatTaskOf(c), fs = task ? formStateOf(task) : '';
    if (fs === 'gone') return { cls: 'replied', label: 'Анкета отправлена', note: 'Анкета ушла — ждём ответа работодателя', url: task.url };
    if (fs === 'check') return { cls: 'test', label: 'Анкета заполнена', note: 'проверьте и отправьте', url: task.url };
    if (fs === 'fill' || fs === 'queued') return { cls: 'test', label: 'Агент заполняет', note: 'анкета на ' + new URL(task.url).host, url: task.url };
    if (task) return { cls: 'test', label: task.label, note: task.note, url: task.url };
    if (c.unread) return { cls: 'sent', label: 'Новое', note: '' };
    if (chatKind(c) === 'wrote') return { cls: 'replied', label: 'Ответили', note: '' };
    return { cls: 'wait', label: days > 0 ? 'Ждём · ' + days + ' дн.' : 'Ждём ответа', note: '' };
  }
  // L1: задача из письма работодателя — анкета по ссылке или «напишите в Telegram»
  function chatTaskOf(c) {
    if (c.mine || !c.last || c.state === 'rejected') return null;
    const link = (c.last.match(/https:\/\/(?!hh\.ru)[^\s)<>"]+[^\s)<>".,;]/) || [])[0];
    if (link && (!URL.canParse || URL.canParse(link))) return { label: 'Анкета', note: 'заполнить на ' + new URL(link).host, url: link };
    const nick = (c.last.match(/(?:t\.me\/|(?<![\w.])@)([A-Za-z]\w{4,})/) || [])[1];
    if (nick && c.platform !== 'telegram') return { label: 'Написать', note: 'написать в Telegram @' + nick, url: 'https://t.me/' + nick };
    return null;
  }
  // состояние анкеты из письма: отправленная (вами или агентом) дел больше не требует
  function formStateOf(task) { const f = task && CH.forms && CH.forms[task.url]; return CH.formRun === (task && task.url) ? 'fill' : f ? f.state || '' : ''; }
  function chatKind(c) {
    if (c.state === 'rejected') return 'discard';
    const task = chatTaskOf(c), sent = task && formStateOf(task) === 'gone';
    if ((task && !sent) || c.unread || c.state === 'invited') return 'need';
    if (sent) return 'silent'; // своё сделали — ждём работодателя
    if (c.mine || !c.last) return 'silent';
    return 'wrote';
  }
  // старые части live.js («Напомнить», значок на вкладке) читают CHAT.items
  function syncLive() {
    try {
      if (typeof CHAT !== 'undefined') CHAT.items = CH.items.filter(c => c.raw).map(c => c.raw);
      if (typeof sideNeed === 'function') sideNeed();
    } catch (e) { /* live.js не загрузился */ }
    const n = CH.items.filter(c => chatKind(c) === 'need').length;
    const tab = document.querySelector('#tabs [data-tab="stats"]');
    const badge = tab && tab.querySelector('.tbadge');
    if (badge) { badge.textContent = n > 99 ? '99+' : n; badge.hidden = !n; }
    document.querySelectorAll('[data-need]').forEach(x => { x.textContent = n; x.hidden = !n; });
  }
  // анкеты агента: состояние каждой формы по ссылке (/api/forms)
  const FORM_HOSTS = ['docs.google.com/forms', 'forms.gle', 'forms.yandex.ru'];
  function isAgentForm(url) { return FORM_HOSTS.some(h => url.includes(h)); }
  async function loadForms() {
    try {
      const r = await fetch('/api/forms', { headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      const d = await r.json();
      CH.forms = {};
      (d.items || []).forEach(f => { CH.forms[f.link] = f; });
      CH.formsRunning = !!d.running;
    } catch (e) { /* без доски анкет карточка просто ведёт по ссылке */ }
    syncLive(); // отправленная анкета уходит из «Нужно действие» — и счётчики вместе с ней
    renderChats();
    clearTimeout(CH.formsTimer);
    if (CH.formsRunning) CH.formsTimer = setTimeout(loadForms, 2000); // пока агент работает — следим за ходом
  }
  // анкета — ход агента прямо в ленте чата (как у ChatGPT): строка раскрывается, внутри — настоящие шаги и ответы
  function actOf(link) { return CH.act[link] || (CH.act[link] = { open: false, steps: [], seenA: 0, seenS: 0, t0: 0 }); }
  function actState(task) { const f = CH.forms[task.url] || {}; return CH.formRun === task.url ? 'fill' : f.state === 'queued' && CH.formsRunning && f.source === 'chat' ? 'fill' : f.state || 'new'; }
  function actKey(task) { const f = CH.forms[task.url] || {}; return actState(task) + '|' + (f.note || '') + '|' + Object.keys(f.answers || {}).length + '|' + (CH.formsRunning ? 1 : 0); }
  function actHtml(c, task) {
    const f = CH.forms[task.url] || {}, st = actState(task), a = actOf(task.url);
    const host = new URL(task.url).host, url = esc(task.url), key = esc(c.platform + ':' + c.id);
    if (st === 'fill') {
      if (!a.t0) a.t0 = Date.now();
      const note = f.note && f.note !== 'Агент заполняет' && f.note !== 'В очереди' ? f.note : 'Запускаю браузер';
      if (a.steps[a.steps.length - 1] !== note) a.steps.push(note);
    }
    const ans = Object.entries(f.answers || {});
    const fresh = (i, seen) => i >= seen ? ' class="new" style="--d:' + (i - seen) * 70 + 'ms"' : '';
    const steps = a.steps.map((t, i) => '<li' + fresh(i, a.seenS) + (st === 'fill' && i === a.steps.length - 1 ? ' data-now' : '') + '><i>' + icon('check', 11) + '</i>' + esc(t) + '</li>').join('');
    const fields = f.fields || [];
    const edit = st === 'check' || st === 'need';
    const answers = fields.length ? formCopyHtml(fields, a, edit) : ans.map(([q, v], i) => '<div' + fresh(i, a.seenA) + '><dt>' + esc(q) + '</dt><dd>' + esc(v) + '</dd></div>').join('');
    a.seenS = a.steps.length; a.seenA = fields.length ? fields.filter(x => x.value).length : ans.length;
    const p = Math.round(f.confidence || 0);
    const ring = p ? '<span class="ah-ring" style="--p:' + p + '"><svg viewBox="0 0 36 36"><circle r="15.5" cx="18" cy="18"/><circle class="fg" r="15.5" cx="18" cy="18" pathLength="100"/></svg><b class="mono">' + p + '</b></span>' : '';
    const time = a.t0 ? '<span class="mono ah-act-time" data-ah-t0="' + a.t0 + '">' + clock(Date.now() - a.t0) + '</span>' : '';
    const T = {
      new: ['Анкета на ' + host, 'агент заполнит по резюме и анкете о себе'],
      fill: ['Заполняю анкету', ''],
      check: ['Анкета заполнена', plural(ans.length, 'ответ', 'ответа', 'ответов') + ' · проверьте и отправьте'],
      need: ['Нужна ваша помощь', f.note || ''],
      gone: [f.by === 'agent' ? 'Агент отправил анкету' : 'Анкета отправлена', ans.length ? plural(ans.length, 'ответ', 'ответа', 'ответов') : ''],
      fail: ['Анкета не ушла', f.note || ''],
    }[st] || ['Анкета на ' + host, ''];
    const ic = st !== 'gone' ? buddy('form', { new: 'idle', fill: 'work', check: 'done', need: 'oops', fail: 'oops' }[st] || 'idle') : '<span class="ah-fx-ok"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7.5 12.5 3 3 6-6.5"/></svg><i></i><i></i><i></i><i></i><i></i><i></i></span>';
    if (st === 'new') {
      return '<div class="ah-act-head"><span class="ah-act-ic">' + ic + '</span><span class="ah-act-t"><b>' + esc(T[0]) + '</b><small>' + esc(T[1]) + '</small></span>' +
        '<a class="ah-act-link" href="' + url + '" target="_blank" rel="noopener noreferrer" title="Открыть анкету" aria-label="Открыть анкету">' + icon('up', 13) + '</a></div>' +
        '<button type="button" class="ah-act-go" data-ah-form-run="' + key + '"' + (CH.formsRunning ? ' disabled title="Агент занят другой анкетой"' : '') + '>' + icon('spark', 14) + '<span>Заполнить с агентом</span><i aria-hidden="true"></i></button>';
    }
    const acts = st === 'check' || st === 'need'
      ? '<div class="ah-act-do"><button type="button" class="ah-btn primary ah-go" data-ah-form-open="' + url + '">Проверить и отправить ' + icon('arrow', 13) + '</button><button type="button" class="ah-btn ghost" data-ah-form-mark="gone" data-link="' + url + '">' + icon('check', 13) + ' Отправил</button></div>'
      : st === 'fail' ? '<div class="ah-act-do"><button type="button" class="ah-btn outline" data-ah-form-run="' + key + '">' + icon('refresh', 13) + ' Ещё раз</button></div>' : '';
    return '<button type="button" class="ah-act-head" data-ah-act-toggle aria-expanded="' + a.open + '"><span class="ah-act-ic">' + ic + '</span>' +
      '<span class="ah-act-t"><b' + (st === 'fill' ? ' class="ah-shimmer"' : '') + '>' + esc(T[0]) + '</b><small>' + (st === 'fill' ? esc(a.steps[a.steps.length - 1] || '') : esc(T[1])) + '</small></span>' +
      (st === 'fill' ? time : ring) + '<span class="ah-act-chev">' + icon('chev', 14) + '</span></button>' +
      '<div class="ah-act-body"><div>' + (steps ? '<ol class="ah-act-steps">' + steps + '</ol>' : '') + (answers ? '<dl class="ah-act-ans' + (fields.length ? ' is-form' : '') + '">' + answers + '</dl>' : '') +
      acts + '<a class="ah-act-src" href="' + url + '" target="_blank" rel="noopener noreferrer">' + esc(host) + ' ' + icon('up', 11) + '</a></div></div>';
  }
  // живая копия анкеты: вопрос → ответ печатается, рядом откуда он взят; пустые — «ваш ответ»
  const SRC = { resume: 'из резюме', profile: 'из анкеты о себе', learned: 'вы отвечали раньше', inferred: 'вывел сам', you: 'вы' };
  function formCopyHtml(fields, a, edit) {
    let n = 0;
    return fields.map((x, i) => {
      const filled = !!x.value, isNew = filled && n++ >= a.seenA;
      const low = filled && x.src !== 'you' && x.conf < 70;
      const tag = filled ? '<span class="ah-fq-src' + (x.src === 'you' ? ' you' : x.src === 'learned' ? ' learned' : low ? ' low' : '') + '">' + esc(SRC[x.src] || 'по резюме') + (x.src !== 'you' && x.conf ? ' · ' + x.conf + '%' : '') + '</span>'
        : x.required ? '<span class="ah-fq-src need">нужен ваш ответ</span>' : '<span class="ah-fq-src">необязательный</span>';
      const val = filled ? '<span class="ah-fq-v' + (isNew ? ' typing' : '') + '"' + (isNew ? ' style="--n:' + Math.min(60, x.value.length) + ';--d:' + (n - 1 - a.seenA) * 260 + 'ms"' : '') + '>' + esc(x.value) + '</span>' : '<span class="ah-fq-v blank">—</span>';
      const pen = edit ? '<button type="button" class="ah-fq-edit" data-ah-fq="' + i + '" aria-label="Изменить ответ">' + icon('edit', 12) + '</button>' : '';
      // нет ответа, но есть варианты — Кейс спрашивает кнопками
      const opts = x.kind === 'check' ? ['да', 'нет'] : x.options || [];
      const ask = edit && !filled && (x.kind === 'one' || x.kind === 'select' || x.kind === 'check') && opts.length && opts.length <= 6
        ? '<div class="ah-fq-ask">' + buddy('form', 'idle') + opts.map(o => '<button type="button" class="chip" data-ah-fqa="' + i + '" data-v="' + esc(o) + '">' + esc(o) + '</button>').join('') + '</div>' : '';
      return '<div class="ah-fq' + (filled ? '' : ' is-empty') + (x.required && !filled ? ' is-need' : '') + '"><dt>' + esc(x.label) + (x.required ? '<i aria-label="обязательный">*</i>' : '') + '</dt><dd>' + (ask ? tag + pen : val + tag + pen) + '</dd>' + ask + '</div>';
    }).join('') + (edit ? '<p class="ah-fq-learn">' + icon('spark', 11) + 'Ваши ответы Кейс запомнит — в следующих анкетах ответит сам' + (CH.learned ? ' · уже знает ' + plural(CH.learned, 'ответ', 'ответа', 'ответов') : '') + '</p>' : '');
  }
  async function saveAnswer(i, value) {
    const task = CH.cur && CH.cur.task, f = task && CH.forms[task.url], x = f && (f.fields || [])[i];
    if (!x) return;
    try {
      const rec = await post('/api/forms/answer', { link: task.url, label: x.label, value: value });
      CH.forms[task.url] = rec; CH.learned = rec.learned || CH.learned;
      if (value.trim() && x.value !== value.trim()) toast('Планшет запомнил ответ — в следующий раз ответит сам');
      loadAgent();
    } catch (e) { toast(e.message); }
    paintAct(true);
  }
  function editAnswer(btn) {
    const task = CH.cur && CH.cur.task, f = task && CH.forms[task.url], x = f && (f.fields || [])[+btn.dataset.ahFq];
    if (!x) return;
    const dd = btn.closest('dd'), opts = x.kind === 'check' ? ['да', 'нет'] : x.options || [];
    const ctl = (x.kind === 'one' || x.kind === 'select' || x.kind === 'check') && opts.length
      ? '<select class="field">' + ['<option value="">—</option>'].concat(opts.map(o => '<option' + (o === x.value ? ' selected' : '') + '>' + esc(o) + '</option>')).join('') + '</select>'
      : '<input class="field" value="' + esc(x.value || '') + '"' + (x.kind === 'many' && opts.length ? ' placeholder="' + esc(opts.join(' | ')) + '"' : '') + '>';
    dd.innerHTML = '<form class="ah-fq-form">' + ctl + '<button class="ah-btn primary sq" aria-label="Сохранить">' + icon('check', 13) + '</button></form>';
    const form = dd.firstChild, input = form.firstChild;
    input.focus();
    const save = () => { if (!form.dataset.busy) { form.dataset.busy = 1; saveAnswer(+btn.dataset.ahFq, input.value); } };
    form.onsubmit = e => { e.preventDefault(); save(); };
    input.onkeydown = e => { if (e.key === 'Escape') paintAct(true); };
    if (input.tagName === 'SELECT') input.onchange = save;
  }
  function clock(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function paintAct(force) {
    const box = document.getElementById('ahFormBox');
    if (!box || !CH.cur) return;
    const k = actKey(CH.cur.task), a = actOf(CH.cur.task.url), st = actState(CH.cur.task);
    if (!force && box.dataset.k === k) return; // без смены шага не перерисовываем — анимации не сбиваются
    const was = box.dataset.st;
    box.dataset.k = k; box.dataset.st = st;
    if (was && was !== st && st !== 'new') a.open = st !== 'gone'; // начал работу или закончил — раскрываем ход
    box.className = 'ah-act s-' + st + (a.open && was ? ' open' : '');
    box.innerHTML = actHtml(CH.cur.c, CH.cur.task);
    const pill = document.getElementById('ahChatSt'), cs = chatStatus(CH.cur.c);
    if (pill && pill.textContent !== cs.label) { pill.className = 'ah-st ah-st-' + cs.cls; pill.textContent = cs.label; }
    if (a.open && !box.classList.contains('open')) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('open')));
  }
  setInterval(() => document.querySelectorAll('[data-ah-t0]').forEach(n => { n.textContent = clock(Date.now() - +n.dataset.ahT0); }), 1000);
  async function runForm(c, task) {
    const a = actOf(task.url); a.steps = []; a.seenS = a.seenA = 0; a.t0 = Date.now();
    CH.formRun = task.url; renderChats();
    try {
      await post('/api/forms/run', { link: task.url, company: c.platform === 'telegram' ? c.title : (c.company || c.title), title: c.title, chat_id: String(c.id), platform: c.platform });
      toast('Агент заполняет анкету — отправит только по вашему режиму в Анкетах');
    } catch (e) { toast(e.message); }
    CH.formRun = '';
    loadForms(); loadAgent();
  }
  async function loadChats() {
    if (CH.loading) return;
    CH.loading = true;
    renderChats();
    try {
      let cursor = '', items = [], errors = {};
      for (let i = 0; i < 5; i++) {
        const r = await fetch('/api/chats' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const page = await r.json();
        items = items.concat(page.items || []);
        errors = Object.assign(errors, page.errors || {});
        if (page.platforms) CH.platforms = page.platforms;
        cursor = page.next || '';
        Object.assign(CH, { items: items, next: cursor, errors: errors, loaded: true });
        syncLive();
        renderChats();
        if (!cursor) break;
      }
    } catch (e) {
      CH.errors = { all: e.message || 'нет связи' };
    }
    CH.loading = false;
    renderChats();
    loadForms();
    loadAgent();
  }
  // журнал агента: «что Кейс делает сейчас» в шапке и лента «что делал и почему»
  const AG = { events: [], now: null, since: 0, timer: 0, key: '', branches: [], seat: '' };
  /* P5: дерево агентов. Каждая ветка — агент (чаты, поиск, анкеты, письма); огонёк горит, пока агент правда
     работает (по серверу: живой процесс, поток, рассылка). Кейс сидит на ветке, где сейчас дело или только что
     что-то случилось, и перепрыгивает, когда дело переходит на другую ветку. Тишина — Кейс у корня. */
  const BR_IC = { bot: 'reply', search: 'search', form: 'paper', mail: 'send' };
  function seatOf() {
    const t = x => (x.at ? new Date(x.at).getTime() : 0) || 0;
    const on = AG.branches.filter(x => x.state === 'on');
    const pool = on.length ? on : AG.branches.filter(x => Date.now() - t(x) < 15 * 60e3);
    const best = pool.slice().sort((a, b) => t(b) - t(a))[0];
    return best ? best.key : '';
  }
  function treeHtml(big) {
    const seat = AG.seat, i = AG.branches.findIndex(x => x.key === seat);
    const tips = AG.branches.map(x => '<span class="ag-tip b-' + x.key + ' s-' + x.state + (x.key === seat ? ' is-seat' : '') + '"' +
      (big ? '' : ' title="' + esc(x.label + ' — ' + x.text) + '"') + '><span class="ag-node"><i class="ag-light"></i>' + icon(BR_IC[x.key] || 'spark', big ? 15 : 11) + '</span>' +
      (big ? '<span class="ag-cap"><b>' + esc(x.label) + '</b><small>' + esc(x.text) + '</small></span>' : '') + '</span>').join('');
    const n = AG.branches.length || 4;
    const pos = i < 0 ? '0px' : 'calc(var(--root) + (100% - var(--root)) * ' + ((i + .5) / n).toFixed(4) + ' - var(--ks) / 2)';
    return '<span class="ag-tree' + (big ? ' big' : '') + (i < 0 ? ' at-root' : '') + '" style="--n:' + n + ';--pos:' + pos + '" role="img" aria-label="' +
      esc(AG.branches.map(x => x.label + ': ' + (x.state === 'on' ? 'работает' : x.state === 'armed' ? 'ждёт' : 'выключен')).join('; ')) + '">' +
      '<span class="ag-trunk" aria-hidden="true"></span>' + tips + '<span class="ag-kase">' + (AG.branches[i] ? buddy(seat, buddyMood(AG.branches[i])) : kase('idle')) + '</span></span>';
  }
  // Кейс прыгает дугой с того места, где сидел, на новую ветку; без движения — просто пересаживается
  const kaseX = () => [...document.querySelectorAll('[data-ag-tree] .ag-kase')].map(el => el.getBoundingClientRect().left);
  function hop(old) {
    if (REDUCE) return;
    document.querySelectorAll('[data-ag-tree] .ag-kase').forEach((el, k) => {
      const dx = old[k] == null ? 0 : old[k] - el.getBoundingClientRect().left;
      if (Math.abs(dx) < 2) return;
      el.animate([{ transform: 'translate(' + dx + 'px, 0)' }, { transform: 'translate(' + dx / 2 + 'px, -16px) rotate(' + (dx > 0 ? -10 : 10) + 'deg)', offset: .45 },
        { transform: 'translate(0, 2px) scale(1.06, .92)', offset: .85 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3, .7, .4, 1)' });
    });
  }
  function paintTrees() {
    document.querySelectorAll('[data-ag-tree]').forEach(box => { box.innerHTML = treeHtml(box.dataset.agTree === 'big'); });
    paintNav();
  }
  /* Агенты у разделов меню: у каждого агента свой персонаж рядом с разделом, где он работает (чаты — у «Общения»,
     поиск — у «Главной», анкеты и письма — у «Компаний»). Работает — живёт своей анимацией; без дела — спит прямо
     на названии. Наведение — карточка «что делает», клик закрепляет её с кнопками «туда» и «журнал». */
  const NAV_HOST = { search: '[data-tab="home"]', bot: '[data-tab="stats"]', form: '[data-act="forms"]', mail: '[data-act="forms"]' };
  const NAV_GO = { bot: ['Открыть чаты', () => show('stats')], search: ['К поиску', () => show('home')], form: ['К анкетам', () => ACT.forms()], mail: ['К рассылке', () => ACT.forms()] };
  const NAV_SAY = { on: 'работает', armed: 'ждёт дела · дремлет', off: 'выключен · спит' };
  const ART = {
    bot: '<path d="M6 4.5h12a3 3 0 0 1 3 3V14a3 3 0 0 1-3 3h-5.5L8 20.5V17H6a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3z"/><g class="p-dots" fill="currentColor" stroke="none"><circle cx="8.2" cy="10.8" r="1.3"/><circle cx="12" cy="10.8" r="1.3"/><circle cx="15.8" cy="10.8" r="1.3"/></g><path class="p-shut" d="M7 10.6q1.5 1.3 3 0M14 10.6q1.5 1.3 3 0"/>',
    search: '<g class="p-loupe"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/><path class="p-glint" d="M7.8 8.8a3.2 3.2 0 0 1 2.8-2.2"/><path class="p-shut" d="M8.2 11q2.3 1.7 4.6 0"/></g>',
    form: '<rect x="3.5" y="3" width="12.5" height="17" rx="2.2"/><path class="p-l p-l1" d="M6.5 8h6.5"/><path class="p-l p-l2" d="M6.5 11.5h6.5"/><path class="p-l p-l3" d="M6.5 15h3.5"/><g class="p-pen"><path d="M13.6 18.4l6.6-6.6a1.4 1.4 0 0 1 2 2l-6.6 6.6-2.6.6z"/></g>',
    mail: '<g class="p-env"><rect x="2.5" y="8" width="15" height="11" rx="2"/><path d="M3 9.2l7 5 7-5"/></g><path class="p-plane" d="M12.5 7.6L21.5 3l-2.7 9.2-2.5-3.3z"/>'
  };
  const art = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ART[k] || '') + '</svg><b class="nag-z" aria-hidden="true">z</b>';
  function paintNav() {
    if (!AG.branches.length) return;
    AG.branches.forEach(b => {
      const host = document.querySelector('#tabs ' + (NAV_HOST[b.key] || '#none'));
      if (!host) return;
      const at = NAV_HOST[b.key];
      let box = [...document.querySelectorAll('#tabs .nags')].find(x => x.dataset.for === at);
      if (!box) { box = document.createElement('div'); box.className = 'nags side-only'; box.dataset.for = at; }
      if (host.nextElementSibling !== box) host.after(box); // меню дописывает разделы позже — держимся своего
      let n = box.querySelector('[data-nag="' + b.key + '"]');
      if (!n) { n = document.createElement('button'); n.type = 'button'; n.className = 'nag n-' + b.key; n.dataset.nag = b.key; n.innerHTML = art(b.key); box.append(n); }
      const was = n.dataset.state;
      if (was === b.state && n.dataset.text === b.text) return;
      n.dataset.state = b.state; n.dataset.text = b.text;
      ['on', 'armed', 'off'].forEach(x => n.classList.toggle('s-' + x, b.state === x));
      n.setAttribute('aria-label', b.label + ' — ' + NAV_SAY[b.state] + ': ' + b.text);
      // проснулся: подпрыгнул и встряхнулся
      if (was && was !== 'on' && b.state === 'on' && !REDUCE) n.animate([{ transform: 'scale(.7) rotate(-8deg)' }, { transform: 'translateY(-5px) scale(1.2) rotate(6deg)', offset: .5 }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.3, .7, .4, 1)' });
    });
    if (POP.key) fillPop();
    paintChips();
  }
  /* Агент внутри раздела — плашка как у Кейса в шапке «Общения»: свой персонаж, что делает сейчас; клик — журнал.
     Место под неё — любой [data-ag-chips="search"] или "form,mail". */
  const CHIP_SUB = { on: 'работает · журнал', armed: 'ждёт дела', off: 'выключен' };
  function chipHtml(b) {
    return '<button type="button" class="ah-now ag-chip n-' + b.key + (b.state === 'on' ? ' is-on' : '') + '" data-ah-journal data-sig="' + esc(b.state + b.text) + '" title="' + esc(BUDDY[b.key] + ' — ' + b.label.toLowerCase()) + '">' +
      buddy(b.key, buddyMood(b), BUDDY[b.key]) + '<span><b>' + esc(b.text) + '</b><small>' + esc(BUDDY[b.key] + ' · ' + CHIP_SUB[b.state]) + '</small></span></button>';
  }
  function paintChips() {
    document.querySelectorAll('[data-ag-chips]').forEach(box => {
      box.dataset.agChips.split(',').forEach(key => {
        const b = AG.branches.find(x => x.key === key);
        if (!b) return;
        const c = box.querySelector('.n-' + key);
        if (!c) { box.insertAdjacentHTML('beforeend', chipHtml(b)); return; }
        if (c.dataset.sig === b.state + b.text) return;
        const k = c.querySelector('.kase'), mood = buddyMood(b);
        c.classList.toggle('is-on', b.state === 'on'); c.dataset.sig = b.state + b.text;
        c.querySelector('b').textContent = b.text; c.querySelector('small').textContent = BUDDY[b.key] + ' · ' + CHIP_SUB[b.state];
        if (k && k.dataset.mood !== mood) k.dataset.mood = mood; // меняется только настроение — анимация не перезапускается
      });
    });
  }
  const POP = { key: '', pinned: false, anchor: null };
  function popEl() {
    let p = document.getElementById('nagPop');
    if (!p) { p = document.createElement('div'); p.id = 'nagPop'; p.className = 'nag-pop'; p.setAttribute('role', 'dialog'); document.body.append(p); }
    return p;
  }
  function fillPop() {
    const b = AG.branches.find(x => x.key === POP.key), p = popEl();
    if (!b) return hidePop();
    const sig = b.key + b.state + POP.pinned;
    if (p.dataset.sig !== sig) {
      p.dataset.sig = sig;
      p.className = 'nag-pop is-in' + (POP.pinned ? ' is-pinned' : '');
      p.setAttribute('aria-label', b.label);
      p.innerHTML = '<span class="nag big n-' + b.key + ' s-' + b.state + '">' + art(b.key) + '</span><span class="nag-pop-t"><b></b><small></small><em class="s-' + b.state + '"></em></span>' +
        (POP.pinned ? '<span class="nag-pop-acts"><button type="button" class="ah-btn" data-nag-go>' + esc(NAV_GO[b.key][0]) + '</button><button type="button" class="ah-btn ghost" data-ah-journal>Журнал агента</button></span>' : '');
    }
    p.querySelector('.nag-pop-t b').textContent = b.label;
    p.querySelector('.nag-pop-t small').textContent = b.text;
    p.querySelector('.nag-pop-t em').textContent = NAV_SAY[b.state];
    const r = POP.anchor.getBoundingClientRect(), side = document.getElementById('tabs').getBoundingClientRect();
    p.style.left = side.right + 10 + 'px';
    p.style.top = Math.max(8, Math.min(innerHeight - p.offsetHeight - 8, r.top + r.height / 2 - p.offsetHeight / 2)) + 'px';
  }
  function showPop(n, pinned) { POP.key = n.dataset.nag; POP.pinned = pinned; POP.anchor = n; fillPop(); }
  function hidePop() { POP.key = ''; POP.pinned = false; const p = document.getElementById('nagPop'); if (p) { p.className = 'nag-pop'; p.dataset.sig = ''; } }
  document.addEventListener('pointerover', e => { const n = e.target.closest && e.target.closest('#tabs .nag'); if (n && !POP.pinned) showPop(n, false); });
  document.addEventListener('pointerout', e => { const n = e.target.closest && e.target.closest('#tabs .nag'); if (n && !POP.pinned && !(e.relatedTarget && n.contains(e.relatedTarget))) hidePop(); });
  document.addEventListener('focusin', e => { const n = e.target.closest && e.target.closest('#tabs .nag'); if (n && !POP.pinned) showPop(n, false); });
  document.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('#tabs .nag') && !POP.pinned) hidePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && POP.key) hidePop(); });
  document.addEventListener('click', e => {
    const t = e.target; if (!t || !t.closest) return;
    const n = t.closest('#tabs .nag');
    if (n) {
      e.stopPropagation();
      if (POP.pinned && POP.key === n.dataset.nag) hidePop(); else showPop(n, true);
      return;
    }
    if (t.closest('[data-nag-go]')) { e.stopPropagation(); const go = NAV_GO[POP.key]; hidePop(); if (go) go[1](); return; }
    if (t.closest('#nagPop [data-ah-journal]')) { setTimeout(hidePop); return; }
    if (POP.pinned && !t.closest('#nagPop')) hidePop();
  }, true);
  function nowHtml() {
    const last = AG.events[AG.events.length - 1];
    const fresh = last && Date.now() - new Date(last.at) < 15 * 60e3;
    const mood = AG.now ? (AG.now.kind === 'form' ? 'pen' : 'think') : fresh && /^(Нужна|Не смог|Не узнал|Форма просит)/.test(last.text) ? 'oops' : 'idle';
    const t = AG.now ? AG.now.text : fresh ? last.text : 'Кейс на месте';
    const sub = AG.now ? AG.now.step || 'работает…' : fresh ? (last.why || chatTime(last.at)) : AG.events.length ? 'что делал и почему' : 'всё, что делает агент, видно здесь';
    const seat = AG.branches.find(x => x.key === AG.seat);
    const head = seat && seat.state === 'on' && !AG.now ? seat.text : t;
    const botB = AG.branches.find(x => x.key === 'bot');
    const face0 = AG.now || mood === 'oops' || !botB ? mood : buddyMood(botB);
    return '<button type="button" class="ah-now' + (AG.now ? ' is-busy' : '') + '" data-ah-journal title="Что делает агент">' + kase(face0) + '<span><b>' + esc(head) + '</b><small>' + esc(sub) + '</small></span></button>';
  }
  async function loadAgent() {
    clearTimeout(AG.timer);
    try {
      const r = await fetch('/api/agent/journal?since=' + AG.since, { headers: { Accept: 'application/json' } });
      if (r.ok) {
        const d = await r.json();
        AG.events = AG.events.concat(d.events || []).slice(-80);
        if (AG.events.length) AG.since = AG.events[AG.events.length - 1].id;
        AG.now = d.now || null;
        AG.branches = d.branches || [];
      }
    } catch (e) { /* без журнала Кейс просто «на месте» */ }
    const slot = document.getElementById('ahNow');
    const from = AG.seat;
    AG.seat = seatOf();
    const key = JSON.stringify([AG.now, AG.since, AG.branches, AG.seat]);
    if (key !== AG.key) {
      const had = !!AG.key, old = kaseX(); AG.key = key;
      if (slot) { slot.innerHTML = nowHtml(); if (had || AG.events.some(e => e.kind === 'bot')) renderChats(); }
      paintTrees();
      if (had && from !== AG.seat) hop(old);
    }
    const busy = AG.now || AG.branches.some(x => x.state === 'on');
    clearTimeout(AG.timer); // два обновления разом не должны заводить два опроса
    if (slot || document.querySelector('[data-ag-tree], #tabs .nags, [data-ag-chips]')) AG.timer = setTimeout(loadAgent, document.hidden ? 20000 : busy ? 3000 : 8000);
  }
  function openJournal() {
    const ic = { form: 'paper', draft: 'chat', learn: 'edit', bot: 'reply' };
    const rows = AG.events.slice().reverse().map(e => '<li class="ah-j-row"><span class="ah-j-ic">' + icon(ic[e.kind] || 'spark', 15) + '</span><span class="ah-j-t"><b>' + esc(e.text) + '</b>' +
      (e.why ? '<span class="ah-j-why">' + icon('spark', 11) + esc(e.why) + '</span>' : '') + '<small>' + esc(chatTime(e.at)) + (e.conf != null ? ' · уверенность ' + e.conf + '%' : '') + '</small></span>' +
      (journalChat(e) ? '<button type="button" class="ah-btn ghost sq" data-ah-jopen="' + esc(String(e.id)) + '" aria-label="Открыть чат">' + icon('up', 13) + '</button>' : '') + '</li>').join('');
    const now = AG.now ? '<div class="ah-j-now">' + (AG.now.kind === 'form' ? buddy('form', 'work') : kase('think')) + '<span><b>' + esc(AG.now.text) + '</b><small>' + esc(AG.now.step || '') + '</small></span></div>' : '';
    window.open('<div class="sh-head"><span class="ah-j-head">' + kase(AG.now ? 'pen' : 'idle') + '</span><div class="grow"><h3>Что делает агент</h3><span class="sub">каждое решение и почему так</span></div><button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
      '<div class="sh-body"><div class="ag-wrap" data-ag-tree="big">' + treeHtml(true) + '</div>' + now + (rows ? '<ol class="ah-j">' + rows + '</ol>' : '<div class="ah-empty"><b>Пока тихо</b><p>Попросите Кейса ответить в чате или заполнить анкету — здесь появится, что он сделал и почему.</p></div>') + '</div>', { cls: 'tall', label: 'Что делает агент' });
  }
  function journalChat(e) {
    if (e.chat && e.chat.includes(':')) return chatByKey(e.chat);
    return e.link ? CH.items.find(c => (chatTaskOf(c) || {}).url === e.link) : null;
  }
  function chatTime(t) {
    if (!t) return '';
    const d = new Date(t);
    return isNaN(d) ? '' : d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  // аватар компании со значком площадки в углу — как в мессенджерах
  // площадку показывает полупрозрачный знак справа на карточке; в шапке чата и «Нужно действие» — значок на логотипе
  function avatar(c, size, plain) {
    const logo = typeof coLogo === 'function' ? coLogo(c.platform === 'telegram' ? c.title.replace(/^@/, '') : c.company || c.title, '', size, c.logo) : '';
    const name = c.platform === 'telegram' ? c.title : c.company || c.title || '';
    let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360; // цвет буквы, если нет фото
    const open = '<span class="ah-ava' + (c.platform === 'telegram' ? ' is-photo' : '') + '" style="--s:' + size + 'px;--h:' + h + '">';
    if (plain) return open + logo + '</span>';
    return open + logo + '<span class="ah-ava-plat" title="' + esc(sourceLabel(c.platform)) + '">' + brand(c.platform, Math.round(size * .42)) + '</span></span>';
  }
  function shortTime(t) {
    const d = t ? new Date(t) : null;
    if (!d || isNaN(d)) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
  }
  // последнее «наше» сообщение отправил автоответчик — по журналу агента (± 3 минуты)
  function byAgent(c) {
    const key = c.platform + ':' + c.id, t = new Date(c.time).getTime();
    return !isNaN(t) && AG.events.some(e => e.kind === 'bot' && e.chat === key && Math.abs(new Date(e.at) - t) < 180e3);
  }
  function chatRowHtml(c, i) {
    const mark = brand(c.platform, 96);
    const logo = avatar(c, 42, !!mark);
    // непрочитанные — значком на правом верхнем углу самой карточки
    const unread = c.unread ? '<span class="ah-card-badge mono" aria-label="Непрочитанных: ' + c.unread + '">' + (c.unread > 99 ? '99+' : c.unread) + '</span>' : '';
    const sub = c.platform === 'telegram' ? sourceLabel(c.platform) : c.company;
    const st = chatStatus(c);
    return '<div class="ah-chat-item s-' + st.cls + ' p-' + esc(c.platform) + '" style="--d:' + Math.min(i, 10) * 24 + 'ms"><button type="button" class="ah-chat-row2" data-ah-chat="' + esc(c.platform + ':' + c.id) + '" aria-label="' + esc(sourceLabel(c.platform) + ': ' + c.title) + '">' +
      (mark ? '<span class="ah-wm-clip" aria-hidden="true"><span class="ah-wm">' + mark + '</span></span>' : '') + unread + logo +
      '<span class="ah-chat-t"><b>' + esc(c.title) + '</b><small>' + esc(sub) + '</small>' +
      '<span class="ah-st ah-st-' + st.cls + '">' + esc(st.label) + '</span>' +
      (c.last ? '<small class="ah-chat-last">' + (c.mine ? (byAgent(c) ? '<span class="ah-by-agent">' + kase('done') + 'Кейс:</span> ' : 'Вы: ') : '') + esc(c.last.slice(0, 110)) + '</small>' : '') + '</span>' +
      '<span class="ah-chat-side"><time class="mono">' + esc(shortTime(c.time)) + '</time></span></button>' +
      '</div>';
  }
  function chatsListHtml() {
    if (!CH.loaded) {
      return CH.errors.all ? '<div class="ah-empty"><b>Не удалось загрузить переписку</b><p>' + esc(CH.errors.all) + '</p><button type="button" class="ah-btn outline" data-ah-action="chats-retry">Повторить</button></div>'
        : '<div class="ah-loading"><i class="ah-spin"></i><span>Собираю переписку с площадок…</span></div>';
    }
    const byPlat = CH.platform === 'all' ? CH.items : CH.items.filter(c => c.platform === CH.platform);
    const qv = CH.q.trim().toLowerCase();
    const scoped = qv ? byPlat.filter(c => (c.title + ' ' + c.company + ' ' + c.last).toLowerCase().includes(qv)) : byPlat;
    const list = scoped.filter(kindPred(CH.kind));
    // все площадки: читаем переписку — счётчик; подключена, но чат не читаем — «скоро»; не подключена — замок
    const plats = CH.platforms.length ? CH.platforms : Array.from(new Set(CH.items.map(c => c.platform))).map(id => ({ id: id, connected: true, chats: true }));
    const chip = p => {
      const on = CH.platform === p.id, live = p.connected && p.chats;
      const tail = live ? '<span class="mono">' + CH.items.filter(c => c.platform === p.id).length + '</span>'
        : p.connected ? '<em>скоро</em>' : icon('lock', 12);
      const title = live ? '' : p.connected ? 'Переписку этой площадки агент пока не читает' : 'Площадка не подключена';
      return '<button type="button" class="ah-chip ah-pchip' + (live ? '' : p.connected ? ' soon' : ' off') + (on ? ' on' : '') + '" data-ah-chat-plat="' + p.id + '" aria-pressed="' + on + '"' + (title ? ' title="' + title + '"' : '') + '>' + brand(p.id, 14) + esc(sourceLabel(p.id)) + ' ' + tail + '</button>';
    };
    const pchips = '<div class="ah-status-chips ah-pchips" role="group" aria-label="Площадка">' +
      '<button type="button" class="ah-chip' + (CH.platform === 'all' ? ' on' : '') + '" data-ah-chat-plat="all" aria-pressed="' + (CH.platform === 'all') + '">Все <span class="mono">' + CH.items.length + '</span></button>' +
      plats.map(chip).join('') + '</div>';
    const pick = plats.find(p => p.id === CH.platform);
    if (pick && !(pick.connected && pick.chats)) {
      const go = pick.connected ? '' : '<button type="button" class="ah-btn primary" data-ah-connect="' + esc(pick.id) + '">' + icon('lock', 14) + '<span>Подключить ' + esc(sourceLabel(pick.id)) + '</span></button>';
      return '<div class="ah-feed-tools">' + pchips + '</div><div class="ah-empty ah-plat-gate"><span class="ah-empty-art">' + brand(pick.id, 34) + '</span>' +
        '<b>' + (pick.connected ? 'Переписка ' + esc(sourceLabel(pick.id)) + ' — скоро' : esc(sourceLabel(pick.id)) + ' не подключена') + '</b>' +
        '<p>' + (pick.connected ? 'Площадка подключена и отклики уходят, но сообщения работодателей отсюда агент пока не читает. Ответы по откликам видны в Аналитике.' : 'Подключите площадку в Настройках — после входа её отклики и переписка появятся здесь.') + '</p>' + go + '</div>';
    }
    const kchips = '<div class="ah-status-chips" role="group" aria-label="Что с диалогом">' + CHAT_KINDS.map(k =>
      (n => '<button type="button" class="ah-chip k-' + k[0] + (CH.kind === k[0] ? ' on' : '') + (k[0] === 'need' && n ? ' hot' : '') + '" data-ah-chat-kind="' + k[0] + '" aria-pressed="' + (CH.kind === k[0]) + '">' + k[1] + ' <span class="mono">' + n + '</span></button>')(scoped.filter(k[2]).length)).join('') + '</div>';
    const errs = Object.keys(CH.errors).filter(k => k !== 'all').map(k => '<div class="ah-d-note ah-err-note"><span>' + esc(sourceLabel(k)) + '</span><b>' + esc(CH.errors[k]) + '</b><button type="button" class="ah-btn outline" data-ah-action="chats-retry">' + icon('refresh', 13) + ' Повторить</button></div>').join('');
    const remind = CH.kind === 'silent' && typeof dueChats === 'function' && dueChats().length ? '<button type="button" class="ah-btn outline" data-ah-action="remind">' + icon('clock', 14) + '<span>Напомнить молчащим на hh · ' + dueChats().length + '</span></button>' : '';
    const rows = list.length ? list.map(chatRowHtml).join('') : '<div class="ah-empty"><span class="ah-empty-art">' + icon('chat', 30) + '</span><b>' + (CH.items.length ? 'Здесь пусто' : 'Переписок пока нет') + '</b><p>' + (CH.items.length ? 'Смените фильтр.' : 'Когда работодатель напишет на hh или в Telegram, диалог появится здесь.') + '</p></div>';
    return '<div class="ah-feed-tools">' + pchips + kchips +
      '<label class="ah-search">' + icon('search', 15) + '<input type="search" id="ahChatQ" value="' + esc(CH.q) + '" placeholder="Вакансия, компания или текст" aria-label="Поиск по переписке"></label></div>' +
      errs + remind + '<div class="ah-chat-list" id="ahChatList">' + rows + '</div>' +
      (CH.loading ? '<div class="ah-more"><span class="ah-live"><i></i>загружаю ещё…</span></div>' : '');
  }
  // «Нужно действие» — один фильтр списка, без отдельного окна: колокольчик и значок раздела ведут сюда
  function openNeed() {
    if (typeof show === 'function') show('stats');
    CH.kind = 'need';
    renderChats();
    const list = document.getElementById('ahChatList');
    if (list) list.scrollTop = 0;
    if (!CH.loaded && !CH.loading) loadChats();
  }
  function chatsHtml() {
    return '<div class="ah-chats" id="ahChats">' + chatsListHtml() + '</div>';
  }
  function renderChats() {
    const box = document.getElementById('ahChats');
    if (box) { box.innerHTML = chatsListHtml(); markOpenRow(); }
    paintAct(false);
  }
  function initChats() {
    if (!CH.loaded && !CH.loading) loadChats();
  }
  function chatByKey(key) {
    const i = key.indexOf(':');
    return CH.items.find(c => c.platform === key.slice(0, i) && String(c.id) === key.slice(i + 1));
  }
  function chatForEntry(entry) {
    return CH.items.find(c => c.platform === entry.source && c.external_id && String(c.external_id) === String(entry.external_id));
  }
  function bubble(m, c) {
    return '<div class="bw ' + (m.mine ? 'me' : '') + '"><div class="b ' + (m.mine ? 'me' : '') + '">' + esc(m.text) + '</div><div class="b-time">' +
      (m.mine ? (m.letter ? 'Ваш отклик · ' : '') : esc(m.who || c.company || c.title) + ' · ') + esc(chatTime(m.time)) + '</div></div>';
  }
  // L3: отклик открывается как чат — сверху вакансия и статус, первым — наше
  // письмо, внизу поле ввода; этап и оценка отклика — прямо здесь
  // Кейс — лицо агента, одинаковый везде. Поза = что агент делает: idle на месте, think пишет ответ,
  // pen заполняет анкету, done готово, oops не вышло / нужны вы, sleep здесь агент не пишет
  // у каждой копии свой id градиента: с общим id браузер берёт первый в документе, а он бывает в скрытом блоке — тело чернеет
  let GID = 0;
  function kase(mood, label) {
    const g = 'kaseG' + (++GID);
    return '<span class="kase" data-mood="' + (mood || 'idle') + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '>' +
      '<svg viewBox="0 0 44 44"><defs><linearGradient id="' + g + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F0734F"/><stop offset="1" stop-color="#C9472A"/></linearGradient></defs>' +
      '<g class="k-z"><text x="33" y="9">z</text><text x="38" y="4">z</text></g>' +
'<g class="k-all"><path d="M16 11V8.2A3.2 3.2 0 0 1 19.2 5h5.6A3.2 3.2 0 0 1 28 8.2V11" fill="none" stroke="#7A2E17" stroke-width="2.4"/>' +
      '<rect x="4" y="11" width="36" height="29" rx="8" fill="url(#' + g + ')"/>' +
      '<g class="k-papers"><rect x="10" y="9" width="12" height="14" rx="1.5" fill="#F6F4EE" transform="rotate(-8 16 16)"/><rect x="20" y="8" width="12" height="14" rx="1.5" fill="#fff" transform="rotate(7 26 15)"/><path d="M22.5 11.5h6M22.5 14h6M22.5 16.5h4" stroke="#B4B2A9" stroke-width="1" transform="rotate(7 26 15)"/></g>' +
            '<g class="k-lid"><path d="M4 19V18.8C4 14.5 7.5 11 11.8 11h20.4C36.5 11 40 14.5 40 18.8V19z" fill="#F38A63"/><path d="M4 19h36" stroke="#8E3218" stroke-width="1.4"/><rect x="18.5" y="16" width="7" height="5.6" rx="1.4" fill="#FFC861" stroke="#8E3218" stroke-width=".8"/></g>' +
      '<g class="k-face"><g class="k-open"><ellipse cx="15.5" cy="28.5" rx="3.6" ry="4.1" fill="#fff"/><ellipse cx="28.5" cy="28.5" rx="3.6" ry="4.1" fill="#fff"/><g class="k-pupils"><circle cx="16" cy="29" r="1.9" fill="#1B1712"/><circle cx="29" cy="29" r="1.9" fill="#1B1712"/></g></g>' +
      '<path class="k-happy" d="M12.3 29.5q3.2-3.6 6.4 0M25.3 29.5q3.2-3.6 6.4 0" stroke="#1B1712" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
      '<path class="k-shut" d="M12.5 29h6M25.5 29h6" stroke="#1B1712" stroke-width="1.6" stroke-linecap="round"/>' +
      '<circle cx="10.5" cy="34" r="1.8" fill="#FF4F6D" opacity=".5"/><circle cx="33.5" cy="34" r="1.8" fill="#FF4F6D" opacity=".5"/>' +
      '<path class="k-mouth" d="M19.8 35q2.2 1.8 4.4 0" stroke="#1B1712" stroke-width="1.4" fill="none" stroke-linecap="round"/>' +
      '<path class="k-o" d="M21 35.5a1.4 1.4 0 1 0 2 0" stroke="#1B1712" stroke-width="1.4" fill="none"/></g>' +
      '<path class="k-sweat" d="M37 22c1.4 2 2 3 2 3.8a2 2 0 0 1-4 0c0-.8.6-1.8 2-3.8z" fill="#8FD0FF"/>' +
      '<g class="k-pen"><rect x="36" y="22" width="3.4" height="15" rx="1" fill="#FFC861" transform="rotate(28 37.7 29.5)"/><path d="M33.3 35.6l-1.2 3.6 3-2.3z" fill="#1B1712"/></g></g></svg></span>';
  }
  /* Семья агентов: у каждого своё тело, костюм и рабочая анимация, лицо общее с Кейсом (глаза следят за курсором,
     моргают, щёки). Кейс — чаты, Сыщик — поиск вакансий, Планшет — анкеты, Почтальон — письма HR. Классы частей те же,
     что у Кейса (k-all, k-open, k-pupils, k-shut, k-z…), поэтому сон, радость, испуг и взгляд работают у всех. */
  const BUDDY = { bot: 'Кейс', search: 'Сыщик', form: 'Планшет', mail: 'Почтальон' };
  function face(cx, cy, ring) {
    const o = ring ? ' stroke="' + ring + '" stroke-width=".8"' : '';
    return '<g class="k-face"><g class="k-open"><ellipse cx="' + (cx - 6.5) + '" cy="' + cy + '" rx="3.6" ry="4.1" fill="#fff"' + o + '/><ellipse cx="' + (cx + 6.5) + '" cy="' + cy + '" rx="3.6" ry="4.1" fill="#fff"' + o + '/>' +
      '<g class="k-pupils"><circle cx="' + (cx - 6) + '" cy="' + (cy + .5) + '" r="1.9" fill="#1B1712"/><circle cx="' + (cx + 7) + '" cy="' + (cy + .5) + '" r="1.9" fill="#1B1712"/></g></g>' +
      '<path class="k-happy" d="M' + (cx - 9.7) + ' ' + (cy + 1) + 'q3.2-3.6 6.4 0M' + (cx + 3.3) + ' ' + (cy + 1) + 'q3.2-3.6 6.4 0" stroke="#1B1712" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
      '<path class="k-shut" d="M' + (cx - 9.5) + ' ' + (cy + .5) + 'h6M' + (cx + 3.5) + ' ' + (cy + .5) + 'h6" stroke="#1B1712" stroke-width="1.6" stroke-linecap="round"/>' +
      '<circle cx="' + (cx - 11.5) + '" cy="' + (cy + 5.5) + '" r="1.8" fill="#FF4F6D" opacity=".5"/><circle cx="' + (cx + 11.5) + '" cy="' + (cy + 5.5) + '" r="1.8" fill="#FF4F6D" opacity=".5"/>' +
      '<path class="k-mouth" d="M' + (cx - 2.2) + ' ' + (cy + 6.5) + 'q2.2 1.8 4.4 0" stroke="#1B1712" stroke-width="1.4" fill="none" stroke-linecap="round"/>' +
      '<path class="k-o" d="M' + (cx - 1) + ' ' + (cy + 7) + 'a1.4 1.4 0 1 0 2 0" stroke="#1B1712" stroke-width="1.4" fill="none"/></g>';
  }
  const ZZ = '<g class="k-z"><text x="33" y="9">z</text><text x="38" y="4">z</text></g>';
  const SWEAT = '<path class="k-sweat" d="M37 20c1.4 2 2 3 2 3.8a2 2 0 0 1-4 0c0-.8.6-1.8 2-3.8z" fill="#8FD0FF"/>';
  const grad = (id, a, b) => '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs>';
  const BODY = {
    // Сыщик: капсула в охотничьей шапке, лупа в руке
    search: grad('budS', '#3FE0BC', '#00876D') + ZZ + '<g class="k-all"><rect x="6" y="15" width="30" height="25" rx="12" fill="url(#budS)"/>' + face(20.5, 28) + SWEAT +
      '<g class="k-hat"><path d="M8.5 17.5Q9 8 21 8t12.5 9.5z" fill="#7A6142"/><path d="M12 12.8q9-3 18 0" stroke="#5C482F" stroke-width="1.2" fill="none"/><circle cx="21" cy="8.3" r="1.4" fill="#5C482F"/><path d="M5.5 17.8h31" stroke="#4E3D27" stroke-width="2.2" stroke-linecap="round"/></g>' +
      '<g class="k-glass"><path d="M37.6 36.6l3 3.4" stroke="#4E3D27" stroke-width="2.6" stroke-linecap="round"/><circle cx="35" cy="33" r="4.6" fill="rgba(190,240,255,.3)" stroke="#E6EDF5" stroke-width="1.8"/><path class="k-glint" d="M32.6 31.3a2.8 2.8 0 0 1 2.3-1.5" stroke="#fff" stroke-width="1.1" fill="none" stroke-linecap="round"/></g></g>',
    // Планшет: планшет с листом, круглые очки, карандаш за ухом
    form: grad('budF', '#B6AAFF', '#6F5DD6') + ZZ + '<g class="k-all"><rect x="6" y="9" width="32" height="31" rx="6" fill="url(#budF)"/><rect x="9.5" y="13" width="25" height="24.5" rx="2.5" fill="#F7F5FF"/>' +
      '<rect x="12.4" y="15.7" width="2.8" height="2.8" rx=".6" fill="none" stroke="#B9B0E8" stroke-width=".9"/><path class="k-ln" d="M17 17.1h13" stroke="#CFC8F5" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path class="k-tick" d="M12.7 17l1.1 1.1 2-2.3" stroke="#16A34A" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' + face(22, 28.5, '#D5CEF7') +
      '<g class="k-specs"><circle cx="15.5" cy="28.5" r="4.7" fill="none" stroke="#3D3191" stroke-width="1.3"/><circle cx="28.5" cy="28.5" r="4.7" fill="none" stroke="#3D3191" stroke-width="1.3"/><path d="M20.2 28.1q1.8-1.2 3.6 0" stroke="#3D3191" stroke-width="1.2" fill="none"/></g>' +
      '<rect x="18.5" y="4.4" width="7" height="3.6" rx="1.6" fill="none" stroke="#3D3191" stroke-width="1.4"/><rect x="15" y="6.2" width="14" height="6.4" rx="2.2" fill="#3D3191"/>' + SWEAT +
      '<g class="k-pencil"><rect x="36.4" y="14.5" width="3.2" height="15" rx="1" fill="#FFC861" transform="rotate(24 38 22)"/><path d="M33.6 28.4l-.9 3.6 2.8-2z" fill="#1B1712"/></g></g>',
    // Почтальон: конверт в фуражке, внутри — самолётик
    mail: grad('budM', '#FFF4EA', '#EBCDB8') + ZZ + '<g class="k-all"><path class="k-plane" d="M17 22l10-4.6-3.2 9.4-2.6-2.8z" fill="#fff" stroke="#C9C2B8" stroke-width=".8" stroke-linejoin="round"/>' +
      '<rect x="5" y="15" width="34" height="25" rx="5" fill="url(#budM)"/><path class="k-flap" d="M5.6 16.4L22 25.6l16.4-9.2z" fill="#F6DAC6" stroke="#D6A688" stroke-width="1.1" stroke-linejoin="round"/>' + face(22, 31) +
      '<rect x="31.6" y="35" width="4.2" height="3.4" rx=".6" fill="#E76624" opacity=".85"/>' + SWEAT +
      '<g class="k-cap"><path d="M10.5 15.6Q11 6.6 22 6.6t11.6 9z" fill="#E76624"/><rect x="18.6" y="9.2" width="6.8" height="3.4" rx="1" fill="#FFC861"/><path d="M7.5 15.8h21" stroke="#7A2E17" stroke-width="2.2" stroke-linecap="round"/></g></g>'
  };
  function buddy(kind, mood, label) {
    if (!BODY[kind]) return kase(mood, label);
    const g = 'bud' + (++GID);
    return '<span class="kase bud bud-' + kind + '" data-mood="' + (mood || 'idle') + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '><svg viewBox="0 0 44 44">' + BODY[kind].replace(/bud[SFM]/g, g) + '</svg></span>';
  }
  // какой сейчас агент: работает — своя рабочая анимация, ждёт дела — бодрствует, выключен — спит
  function buddyMood(b) {
    if (/^(Нужна|Не смог|Не узнал|Форма просит|Ждёт вас|Сайт показал)/.test(b.text)) return 'oops';
    if (b.state === 'on') return b.key === 'bot' ? 'think' : 'work';
    return b.state === 'armed' ? 'idle' : 'sleep';
  }
  function setMood(host, mood) { const k = host && host.querySelector('.kase'); if (k) k.dataset.mood = mood; }
  let botLook = 0;
  document.addEventListener('pointermove', ev => {
    if (REDUCE || botLook) return;
    botLook = requestAnimationFrame(() => {
      botLook = 0;
      document.querySelectorAll('.kase:not([data-mood="sleep"])').forEach(b => {
        const r = b.getBoundingClientRect(), dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1;
        b.style.setProperty('--px', (dx / d * 1.6).toFixed(2) + 'px'); b.style.setProperty('--py', (dy / d * 1.6).toFixed(2) + 'px');
      });
    });
  }, { passive: true });
  // pre.text — первое сообщение агента сразу в поле; pre.viaPost — оно уходит через пост парсера (журнал, резюме, без повторов)
  async function openChat(c, pre) {
    pre = pre || {};
    const api = '/api/chats/' + encodeURIComponent(c.platform) + '/' + encodeURIComponent(c.id);
    const entry0 = c.external_id ? findEntry(c.platform, c.external_id) : null;
    const st = chatStatus(c);
    const stamp = '<span class="ah-st ah-st-' + st.cls + '" id="ahChatSt">' + esc(st.label) + '</span>';
    const task = st.url && isAgentForm(st.url) ? chatTaskOf(c) : null;
    CH.cur = task ? { c: c, task: task } : null;
    const banner = task ? '' : st.note ? '<div class="ah-chat-banner ah-st-' + st.cls + '">' + icon(st.cls === 'invitation' || st.cls === 'offer' ? 'inv' : st.cls === 'rejected' ? 'reject' : 'spark', 16) + '<span>' + esc(st.note) + '</span>' +
      (st.url ? '<a class="ah-btn outline" href="' + esc(st.url) + '" target="_blank" rel="noopener noreferrer">Открыть ' + icon('up', 12) + '</a>' : '') + '</div>' : '';
    const logo = avatar(c, 42);
    const sub = (c.link ? '<a class="sub ah-chat-link" href="' + esc(c.link) + '" target="_blank" rel="noopener noreferrer">' + esc(c.platform === 'telegram' ? 'Открыть в Telegram' : c.company) + ' ' + icon('up', 11) + '</a>' : '<span class="sub">' + esc(c.company) + '</span>') +
      (c.salary ? '<span class="sub mono"> · ' + esc(c.salary) + '</span>' : '');
    const html = '<div class="sh-head app-h ah-d-head"><span class="ah-d-logo">' + logo + '</span><div class="grow"><h3 class="ell">' + esc(c.title) + '</h3>' + sub + '</div>' + stamp +
      '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' + banner +
      '<div class="sh-body chat ah-chat-body' + (c.state === 'rejected' ? ' is-closed' : '') + '" id="ahChatBody" aria-busy="true"><div class="ah-skel" aria-label="Открываю переписку…"><i></i><i class="me"></i><i></i><i class="me s"></i></div></div>' +
      '<div class="ah-ai-bar" id="ahAiBar" hidden></div><form class="sh-foot chatbar ah-compose" id="ahChatBar" hidden>' +
      '<div class="ah-field"><textarea class="field" name="text" rows="1" maxlength="4000" placeholder="Сообщение работодателю" aria-label="Сообщение работодателю"></textarea></div>' +
      '<span class="ah-send-wrap"><button type="button" class="ah-bot" data-ah-ai title="' + (c.state === 'rejected' ? 'После отказа агент сам не пишет — разбудите, если нужно' : 'Кейс напишет ответ') + '" aria-label="Кейс напишет ответ">' + kase(c.state === 'rejected' ? 'sleep' : 'idle') + '</button>' +
      '<button class="send" aria-label="Отправить">' + icon('send', 18) + '</button></span></form>';
    const pane = matchMedia('(min-width:1024px)').matches && document.getElementById('ahPane');
    if (pane) {
      pane.innerHTML = '<div class="ah-pane-in" role="region" aria-label="' + esc(c.title) + '">' + html.replace('data-close aria-label="Закрыть"', 'data-ah-action="pane-close" aria-label="Закрыть диалог"') + '</div>';
      CH.open = c.platform + ':' + c.id;
      markOpenRow();
    } else {
      try { window.open(html, { cls: 'tall ah-drawer', label: c.title, onClose: () => { AH.openEntry = null; } }); } catch (e) { return; }
    }
    const box = document.getElementById('ahChatBody'), bar = document.getElementById('ahChatBar');
    const scroll = () => box.scrollTo({ top: box.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' });
    const tail = () => box.querySelector('.ah-chat-tail');
    const drafts = [];
    async function send(text, btn) {
      if (!text) return;
      if (btn) btn.disabled = true;
      // пузырь вылетает сразу, «отправляю…» → галочка; не ушло — помечаем и возвращаем текст
      tail().insertAdjacentHTML('beforebegin', bubble({ mine: true, text: text, time: new Date().toISOString() }, c));
      const b = tail().previousElementSibling;
      b.classList.add('fly', 'sending');
      b.querySelector('.b-time').insertAdjacentHTML('beforeend', '<span class="ah-sent">Отправляю…</span>');
      scroll();
      try {
        const via = pre.viaPost && !pre.viaPost.done ? pre.viaPost : null;
        if (via) { await post('/api/telegram/posts/' + encodeURIComponent(via.id) + '/send', { contact: via.contact, text: text, resume: via.resume }); via.done = true; if (via.onSent) via.onSent(); }
        else await post(api + '/send', { text: text });
        c.last = text; c.mine = true; c.time = new Date().toISOString(); c.unread = 0;
        b.classList.remove('sending');
        b.querySelector('.ah-sent').innerHTML = icon('check', 12) + 'Отправлено';
        syncLive(); renderChats();
      } catch (e) {
        b.classList.replace('sending', 'failed');
        b.querySelector('.ah-sent').textContent = 'Не ушло · нажмите, чтобы повторить';
        toast(e.message);
        if (btn && btn.closest('#ahChatBar')) throw e;
      } finally { if (btn) btn.disabled = false; }
    }
    // ответ агента пишется прямо в поле: ✦ рядом с самолётиком, текст печатается, его можно поправить и отправить
    const field = bar.elements.text, aiBar = document.getElementById('ahAiBar');
    let cur = -1, typing = 0;
    const grow = () => { field.style.height = 'auto'; field.style.height = Math.min(field.scrollHeight, 180) + 'px'; };
    function paintAi() {
      const on = cur >= 0 && field.value.trim() && field.dataset.ai === '1';
      aiBar.hidden = !on;
      if (!on) return;
      aiBar.innerHTML = '<span class="ah-ai-tag">' + icon('spark', 12) + (pre.template && cur === 0 ? 'Шаблон из настроек — ИИ не ответил, нажмите «Другой»' : pre.text && !(pre.viaPost && pre.viaPost.done) ? 'Первое сообщение агента — поправьте или отправьте' : 'Ответ агента — поправьте или отправьте') + '</span>' +
        (drafts.length > 1 ? '<span class="ah-ai-nav"><button type="button" data-ah-ai-go="-1" aria-label="Предыдущий вариант">‹</button><b class="mono">' + (cur + 1) + '/' + drafts.length + '</b><button type="button" data-ah-ai-go="1" aria-label="Следующий вариант">›</button></span>' : '') +
        '<button type="button" class="ah-ai-more" data-ah-ai>' + icon('refresh', 12) + 'Другой</button><button type="button" class="ah-ai-x" data-ah-ai-clear aria-label="Убрать ответ">' + icon('close', 12) + '</button>';
    }
    function typeIn(text) {
      const t = ++typing;
      field.dataset.ai = '1'; cur = drafts.indexOf(text);
      if (REDUCE) { field.value = text; grow(); paintAi(); return; }
      const words = text.split(/(\s+)/);
      let n = 0;
      field.value = '';
      (function next() {
        if (t !== typing) return; // пользователь начал печатать сам — не перебиваем
        n = Math.min(words.length, n + 2);
        field.value = words.slice(0, n).join(''); grow();
        if (n < words.length) setTimeout(next, Math.max(14, 900 / words.length));
        else { bar.classList.add('ai-done'); setMood(bar, 'done'); setTimeout(() => { bar.classList.remove('ai-done'); setMood(bar, 'idle'); }, 1400); paintAi(); field.focus(); }
      })();
    }
    async function draft() {
      if (bar.classList.contains('ai-busy')) return;
      const keep = field.value;
      bar.classList.add('ai-busy'); aiBar.hidden = true; setMood(bar, 'think');
      field.value = ''; field.placeholder = 'Агент пишет ответ…'; grow();
      try {
        const out = await post(api + '/draft', {});
        if (!out.drafts || !out.drafts.length) throw new Error('Агент не предложил ответа');
        drafts.push.apply(drafts, out.drafts);
        bar.classList.remove('ai-busy'); setMood(bar, 'think');
        typeIn(out.drafts[0]);
      } catch (e) { toast(e.message); field.value = keep; grow(); bar.classList.remove('ai-busy'); setMood(bar, 'oops'); setTimeout(() => setMood(bar, 'idle'), 1600); }
      finally { field.placeholder = 'Сообщение работодателю'; }
    }
    field.oninput = () => { typing++; grow(); if (!field.value.trim()) { field.dataset.ai = ''; aiBar.hidden = true; } };
    field.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); bar.requestSubmit(); } };
    bar.onclick = aiBar.onclick = ev => {
      if (ev.target.closest('[data-ah-ai]')) { draft(); return; }
      const g = ev.target.closest('[data-ah-ai-go]');
      if (g) { cur = (cur + +g.dataset.ahAiGo + drafts.length) % drafts.length; typeIn(drafts[cur]); return; }
      if (ev.target.closest('[data-ah-ai-clear]')) { typing++; field.value = ''; field.dataset.ai = ''; grow(); aiBar.hidden = true; field.focus(); }
    };
    box.onclick = ev => {
      const fb = ev.target.closest('.bw.failed');
      if (fb) { const t = fb.querySelector('.b').textContent; fb.remove(); send(t); return; }
      const o = ev.target.closest('[data-ah-opt]');
      if (o) { send(o.textContent, o); return; }
      if (ev.target.closest('[data-ah-chat-leave]')) {
        if (!confirm('Выйти из чата на hh? Вернуться в него будет нельзя.')) return;
        post(api + '/leave', {}).then(() => { CH.items = CH.items.filter(x => x !== c); syncLive(); renderChats(); if (pane) closePane(); else if (typeof close === 'function') close(); }).catch(e => toast(e.message));
      }
    };
    bar.onsubmit = ev => {
      ev.preventDefault();
      const f = field, text = f.value.trim();
      if (!text) return;
      typing++; f.value = ''; f.dataset.ai = ''; aiBar.hidden = true; grow();
      bar.classList.remove('ai-send'); void bar.offsetWidth; bar.classList.add('ai-send'); // талисман подпрыгивает вместе с самолётиком
      send(text, bar.querySelector('.send')).catch(() => { if (!f.value) { f.value = text; grow(); } });
    };
    try {
      const r = await fetch(api + (c.external_id ? '?external_id=' + encodeURIComponent(c.external_id) : ''), { headers: { Accept: 'application/json' } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || 'Сервер не ответил');
      if (!box.isConnected) return; // пока грузилось, открыли другой диалог
      c.unread = 0; syncLive(); renderChats();
      const entry = entry0 || d.application;
      AH.openEntry = entry || null;
      const letter = entry && entry.cover_letter ? bubble({ mine: true, letter: true, text: entry.cover_letter, time: entry.applied_at }, c) : '';
      const msgs = d.messages || [];
      const opts = (d.options || []).length ? '<div class="chips c-opts">' + d.options.map(o => '<button type="button" class="chip" data-ah-opt>' + esc(o) + '</button>').join('') + '</div>' : '';
      const app = entry ? '<details class="ah-chat-app"' + (entry.stage ? ' open' : '') + '><summary>' + icon('list', 14) + ' Отклик: этап и оценка</summary><div id="ahDetail" data-compact="1">' + appBlock(entry) + '</div></details>' : '';
      box.innerHTML = letter + msgs.map(m => bubble(m, c)).join('') + opts +
        '<div class="ah-chat-tail">' + (d.writable ? '' : '<p class="ah-d-stage-hint ah-sleep-hint">' + kase('sleep') + '<span>В этот чат писать нельзя — Кейс отдыхает.</span></p>') +
        app +
        (c.platform === 'headhunter' ? '<button type="button" class="ah-link ah-chat-leave" data-ah-chat-leave>Выйти из чата</button>' : '') + '</div>';
      bar.hidden = !d.writable;
      if (pre.text && d.writable) { drafts.push(pre.text); typeIn(pre.text); }
      // резюме, которое выбрал агент, — карточкой над полем, как вложение
      if (pre.viaPost && pre.viaPost.file && d.writable && !document.getElementById('ahChatAtt')) { aiBar.insertAdjacentHTML('beforebegin', '<div class="tw-att" id="ahChatAtt">' + pre.viaPost.file + '</div>'); if (!REDUCE) aiBar.previousElementSibling.firstElementChild.classList.add('in'); }
      box.removeAttribute('aria-busy');
      if (task) {
        const host = new URL(task.url).host;
        const at = [...box.querySelectorAll('.bw')].reverse().find(n => n.textContent.includes(host)) || tail().previousElementSibling;
        const el = '<div class="ah-act" id="ahFormBox" role="group" aria-label="Анкета"></div>';
        if (at) at.insertAdjacentHTML('afterend', el); else tail().insertAdjacentHTML('beforebegin', el);
        paintAct(true);
      }
      const bws = box.querySelectorAll('.bw, .c-opts .chip');
      bws.forEach((n, i) => n.style.setProperty('--d', Math.max(0, i - bws.length + 8) * 45 + 'ms')); // каскадом — только последние
      scroll();
      const last = msgs[msgs.length - 1];
      if (d.writable && !pre.text && last && !last.mine && c.state !== 'rejected' && !field.value && !(task && formStateOf(task) === 'gone')) draft(); // работодатель написал последним — агент сразу готовит ответ
    } catch (e) {
      box.innerHTML = '<div class="ah-empty"><b>Не открылось</b><p>' + esc(e.message) + '</p></div>';
    }
  }

  function markOpenRow() {
    $$('[data-ah-chat].on').forEach(n => n.classList.remove('on'));
    if (CH.open) $$('#ahChatList [data-ah-chat="' + CH.open.replace(/"/g, '') + '"]').forEach(n => n.classList.add('on'));
  }
  function closePane() {
    const pane = document.getElementById('ahPane');
    CH.open = ''; AH.openEntry = null;
    if (pane) pane.innerHTML = paneEmptyHtml();
    markOpenRow();
  }

  /* ────────────────────────────── detail ────────────────────────────── */
  function findEntry(source, externalId) {
    if (!AH.data) return null;
    const lists = [AH.data.applications || [], AH.data.skipped_recent || []];
    for (const list of lists) {
      const found = list.find(e => e.source === source && String(e.external_id) === String(externalId));
      if (found) return found;
    }
    return null;
  }
  // C7: этап — сегмент с бегунком; ошибиться не страшно — «Отменить» в уведомлении
  const STAGES = [['', 'Ждём'], ['replied', 'Ответили'], ['test_task', 'Тест'], ['interview', 'Собес'], ['offer', 'Оффер'], ['rejected', 'Отказ']];
  function outcomeFromStage(entry) {
    if (entry.stage === 'rejected') return ['rejected', 'ОТКАЗ'];
    if (entry.stage === 'offer') return ['offer', 'ОФФЕР'];
    if (entry.stage === 'interview') return ['invitation', 'ПРИГЛАШЕНИЕ'];
    if (entry.stage === 'test_task') return ['test', 'ТЕСТ'];
    if (entry.stage === 'replied') return ['replied', 'ОТВЕТ'];
    const state = String(entry.last_known_state || '').toLowerCase();
    if (state && state.includes('отказ')) return ['rejected', 'ОТКАЗ'];
    if (state && (state.includes('приглаш') || state.includes('собесед') || state.includes('интервью'))) return ['invitation', 'ПРИГЛАШЕНИЕ'];
    if (entry.status === 'skipped_low_fit' || String(entry.status || '').startsWith('skipped')) return ['skipped', 'ОТСЕЯНО'];
    if (entry.status === 'dry_run') return ['sent', 'ПРОБНЫЙ'];
    return ['sent', 'ОТКЛИК'];
  }
  function sameEntry(a, b) { return a.source === b.source && String(a.external_id) === String(b.external_id); }
  function eachCopy(entry, fn) {
    if (!AH.data) return;
    [AH.data.applications || [], AH.data.skipped_recent || []].forEach(list => list.forEach(e => { if (sameEntry(e, entry)) fn(e); }));
  }
  // этап, собеседование и оценка — одни и те же в шторке отклика и в чате
  function appBlock(entry) {
    const isSkipped = String(entry.status || '').startsWith('skipped');
    const si = Math.max(0, STAGES.findIndex(s => s[0] === (entry.stage || '')));
    const stage = isSkipped ? '' : '<div class="ah-d-section"><span class="ah-cap">ЭТАП</span>' +
      '<div class="ah-seg" role="radiogroup" aria-label="Этап отклика" style="--n:' + STAGES.length + ';--i:' + si + '"><i class="ah-seg-thumb"></i>' +
      STAGES.map((s, i) => '<button type="button" role="radio" aria-checked="' + (i === si) + '" class="' + (i === si ? 'on' : '') + '" data-ah-stage="' + s[0] + '">' + esc(s[1]) + '</button>').join('') + '</div></div>';
    // H2: «Стоило / Лишний» — ИИ учитывает отметку в следующих оценках (job_fit)
    const v = (entry.feedback || {}).verdict || '';
    const fb = '<div class="ah-d-section"><span class="ah-cap">' + (isSkipped ? 'ИИ ОТСЕЯЛ ВЕРНО?' : 'ОТКЛИК СТОИЛ ТОГО?') + '</span><div class="ah-fb">' +
      (isSkipped
        ? '<button type="button" class="' + (v === 'should_apply' ? 'on bad' : '') + '" data-ah-fb="should_apply">Зря отсеял</button>'
        : '<button type="button" class="' + (v === 'should_apply' ? 'on good' : '') + '" data-ah-fb="should_apply">Стоило</button>' +
          '<button type="button" class="' + (v === 'should_skip' ? 'on bad' : '') + '" data-ah-fb="should_skip">Лишний</button>') +
      '</div><div class="ah-d-stage-hint">ИИ учтёт отметку, когда будет оценивать следующие вакансии.</div></div>';
    const interview = entry.stage === 'interview' ? '<div class="ah-d-section ah-iv"><span class="ah-cap">СОБЕСЕДОВАНИЕ</span>' +
      '<div class="ah-iv-row"><input type="datetime-local" id="ahIvAt" aria-label="Дата и время собеседования">' +
      '<button type="button" class="ah-btn outline" data-ah-action="ics">' + icon('clock', 14) + '<span>В календарь</span></button></div>' +
      (entry.interview_prep
        ? '<details class="ah-d-letter" open><summary>' + icon('spark', 14) + ' Подготовка к собеседованию</summary><p>' + esc(entry.interview_prep) + '</p></details>'
        : '<button type="button" class="ah-btn outline w" data-ah-action="prep">' + icon('spark', 14) + '<span>Подготовиться с ИИ</span></button>') +
      '<button type="button" class="ah-btn outline w" data-ah-action="quiz">' + icon('chat', 14) + '<span>Тренажёр вопросов</span></button><div id="ahQuiz" class="ah-quiz"></div>' +
      '</div>' : '';
    return stage + interview + fb;
  }
  function detailBody(entry) {
    const o = outcomeOf(entry);
    const sal = fmtSalary(entry.salary);
    const isSkipped = String(entry.status || '').startsWith('skipped');
    const chat = chatForEntry(entry);
    const statusOnSite = entry.last_known_state ? '<div class="ah-d-note"><span>Статус на площадке</span><b>' + esc(entry.last_known_state) + '</b></div>' : '';
    const gaps = (entry.gaps || []).length ? '<div class="ah-d-section"><span class="ah-cap">' + (isSkipped ? 'ПОЧЕМУ ОТСЕЯНО' : 'ЗАМЕТКИ ИИ') + '</span><ul class="ah-gaps">' + entry.gaps.slice(0, 6).map(g => '<li>' + esc(g) + '</li>').join('') + '</ul></div>' : '';
    const letter = entry.cover_letter ? '<details class="ah-d-letter"><summary>' + icon('paper', 14) + ' Сопроводительное письмо</summary><p>' + esc(entry.cover_letter) + '</p></details>' : '';
    const skippedAction = isSkipped && !entry.apply_anyway
      ? '<button type="button" class="ah-btn outline w" data-ah-action="apply-anyway">' + icon('send', 15) + ' Откликнуться всё равно</button>' : '';
    return '<div class="ah-d-hero ah-d-hero-' + o.cls + '"><span class="ah-stamp ah-stamp-' + o.cls + '">' + esc(o.label) + '</span>' +
      '<div class="ah-d-hero-meta"><span class="ah-d-plat">' + brand(entry.source, 16) + esc(sourceLabel(entry.source)) + '</span><span>' + esc(fmtDate(entry.applied_at, true)) + '</span>' +
      (sal ? '<span class="mono">' + esc(sal) + '</span>' : '') + (entry.score != null ? '<span>совпадение ' + scoreText(entry.score) + '</span>' : '') + '</div></div>' +
      (entry.link ? '<a class="ah-btn primary w" href="' + esc(entry.link) + '" target="_blank" rel="noopener noreferrer">' + icon('up', 15) + ' Открыть вакансию</a>' : '') +
      (chat ? '<button type="button" class="ah-btn outline w" data-ah-chat="' + esc(chat.platform + ':' + chat.id) + '">' + icon('chat', 15) + '<span>Открыть чат' + (chat.unread ? ' · новое' : '') + '</span></button>' : '') +
      appBlock(entry) + statusOnSite + gaps + letter + skippedAction;
  }
  function openDetail(entry) {
    if (!entry) return;
    AH.openEntry = entry;
    const logo = typeof coLogo === 'function' ? coLogo(entry.company || entry.title, '', 42) : '';
    const html = '<div class="sh-head app-h ah-d-head">' +
      '<span class="ah-d-logo">' + logo + '</span>' +
      '<div class="grow"><h3 class="ell">' + esc(entry.title || 'Вакансия') + '</h3><span class="sub">' + esc(entry.company || 'Компания не указана') + '</span></div>' +
      '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
      '<div class="sh-body ah-d-body" id="ahDetail">' + detailBody(entry) + '</div>';
    try { window.open(html, { cls: 'tall ah-drawer', label: entry.title || 'Отклик', onClose: () => { AH.openEntry = null; } }); } catch (e) { /* ignore */ }
  }
  function refreshDetail() {
    const box = document.getElementById('ahDetail');
    if (box && AH.openEntry) box.innerHTML = box.dataset.compact ? appBlock(AH.openEntry) : detailBody(AH.openEntry);
  }
  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
    return j;
  }
  async function setStage(stage, undo) {
    const entry = AH.openEntry;
    if (!entry) return;
    const prev = entry.stage || '';
    if (prev === stage) return;
    const seg = document.querySelector('#ahDetail .ah-seg');
    if (seg) seg.style.setProperty('--i', Math.max(0, STAGES.findIndex(s => s[0] === stage)));
    try {
      await post('/api/applications/stage', { source: entry.source, external_id: entry.external_id, stage: stage });
      const [outcome, label] = outcomeFromStage(Object.assign({}, entry, { stage: stage || null }));
      eachCopy(entry, e => { e.stage = stage || null; e.outcome = outcome; e.outcome_label = label; });
      Object.assign(entry, { stage: stage || null, outcome: outcome, outcome_label: label });
      refreshDetail();
      const name = (STAGES.find(s => s[0] === stage) || ['', ''])[1];
      if (undo) toast('Вернули этап: ' + name);
      else toastAct('Этап: ' + name + ' · Отменить', () => { AH.openEntry = entry; setStage(prev, true); });
      loadData(true);
    } catch (e) {
      refreshDetail();
      toast('Не удалось сохранить этап: ' + (e.message || 'ошибка'));
    }
  }
  async function setFeedback(verdict) {
    const entry = AH.openEntry;
    if (!entry) return;
    const next = (entry.feedback || {}).verdict === verdict ? '' : verdict;
    try {
      await post('/api/applications/feedback', { source: entry.source, external_id: entry.external_id, verdict: next, reason: '' });
      const fb = next ? { verdict: next } : null;
      eachCopy(entry, e => { e.feedback = fb; });
      entry.feedback = fb;
      refreshDetail();
      toast(next ? 'Отметили — ИИ учтёт это в следующих оценках' : 'Отметку сняли');
    } catch (e) {
      toast('Не удалось отметить: ' + (e.message || 'ошибка'));
    }
  }
  function downloadIcs() {
    const entry = AH.openEntry;
    const at = (document.getElementById('ahIvAt') || {}).value;
    if (!entry || !at) { toast('Укажите дату и время собеседования'); return; }
    const a = document.createElement('a');
    a.href = '/api/applications/ics?' + new URLSearchParams({ source: entry.source, external_id: entry.external_id, start: at });
    a.download = '';
    document.body.append(a); a.click(); a.remove();
  }
  // тренажёр: вопросы по вакансии (сохраняются в журнале), ИИ разбирает ответ
  async function quiz(btn) {
    const entry = AH.openEntry, box = document.getElementById('ahQuiz');
    if (!entry || !box) return;
    btn.disabled = true;
    box.innerHTML = '<span class="ah-live"><i></i>Составляю вопросы…</span>';
    try {
      const j = await post('/api/interview/questions', { source: entry.source, external_id: entry.external_id });
      AH.quiz = j.questions || [];
      btn.hidden = true;
      box.innerHTML = AH.quiz.map((q, i) => '<div class="ah-q"><b>' + esc(q) + '</b><textarea rows="3" maxlength="3000" data-ah-q="' + i + '" placeholder="Ваш ответ" aria-label="Ваш ответ"></textarea>' +
        '<button type="button" class="ah-btn outline" data-ah-action="quiz-check" data-i="' + i + '">Разобрать ответ</button><p class="ah-q-out" hidden></p></div>').join('');
    } catch (e) { btn.disabled = false; box.textContent = e.message; }
  }
  async function quizCheck(btn) {
    const entry = AH.openEntry, i = +btn.dataset.i;
    const field = document.querySelector('[data-ah-q="' + i + '"]'), out = btn.nextElementSibling;
    if (!entry || !field || !field.value.trim()) { if (field) field.focus(); return; }
    btn.disabled = true; out.hidden = false; out.textContent = 'Разбираю…';
    try {
      const j = await post('/api/interview/feedback', { source: entry.source, external_id: entry.external_id, question: AH.quiz[i], answer: field.value.trim() });
      out.textContent = j.feedback;
    } catch (e) { out.textContent = e.message; }
    btn.disabled = false;
  }
  async function prep(btn) {
    const entry = AH.openEntry;
    if (!entry) return;
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Готовлю справку… (~20 с)';
    try {
      const j = await post('/api/applications/prep', { source: entry.source, external_id: entry.external_id });
      eachCopy(entry, e => { e.interview_prep = j.prep; });
      entry.interview_prep = j.prep;
      refreshDetail();
    } catch (e) {
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Подготовиться с ИИ';
      toast(e.message || 'ИИ не ответил');
    }
  }
  async function applyAnyway() {
    const entry = AH.openEntry;
    if (!entry) return;
    try {
      const r = await fetch('/api/applications/apply-anyway', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: entry.source, external_id: entry.external_id, on: true })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
      entry.apply_anyway = true;
      (AH.data.skipped_recent || []).forEach(e => { if (e.source === entry.source && String(e.external_id) === String(entry.external_id)) e.apply_anyway = true; });
      toast('Отметили: откликнуться всё равно — площадка увидит вакансию в следующем круге');
      if (typeof close === 'function') close();
      renderStats();
    } catch (e) {
      toast('Не удалось отметить: ' + (e.message || 'ошибка'));
    }
  }


  /* ────────────────────────────── render ────────────────────────────── */
  function renderStats() {
    const box = document.getElementById('stats');
    if (!box) return;
    if (!box.querySelector('.ah-inbox')) { box.innerHTML = shellHtml(); CH.open = ''; AG.key = ''; loadAgent(); }
    else renderChats();
    initChats();
    if (!AH.data && !AH.loading) loadData(true);
  }
  function updateHomePromo() {
    if (!AH.data) return;
    const week = (((AH.data.totals || {}).week || {}).all || {}).sent || 0;
    const digestPromo = document.querySelector('.promo[data-act="digest"]');
    if (digestPromo) {
      const b = digestPromo.querySelector('b');
      if (b && week) b.textContent = '+' + num(week);
    }
  }
  function toast(msg) {
    if (typeof window.toast === 'function') { try { window.toast(msg); return; } catch (e) { /* ignore */ } }
    const t = document.createElement('div');
    t.className = 'ah-toast';
    t.textContent = msg;
    document.body.append(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); }, 2200);
  }

  function toastAct(msg, act) {
    if (typeof window.toast === 'function') { try { window.toast(msg, act); return; } catch (e) { /* ignore */ } }
    toast(msg);
  }

  /* ────────────────────────────── events ────────────────────────────── */
  function onDocClick(e) {
    const target = e.target;
    if (!target || !target.closest) return;
    const appEl = target.closest('[data-ah-app]');
    if (appEl && !target.closest('.k-sheet, .k-page')) {
      const key = appEl.dataset.ahApp || '';
      const idx = key.indexOf(':');
      const entry = findEntry(key.slice(0, idx), key.slice(idx + 1));
      if (entry) { e.preventDefault(); openDetail(entry); }
      return;
    }
    const pick = (sel, fn) => { const n = target.closest(sel); if (n) { fn(n); return true; } return false; };
    if (pick('[data-ah-period]', n => setPeriod(n.dataset.ahPeriod))) return;
    if (pick('[data-ah-stage]', n => setStage(n.dataset.ahStage))) return;
    if (pick('[data-ah-fb]', n => setFeedback(n.dataset.ahFb))) return;
    if (pick('[data-ah-chat]', n => {
      const c = chatByKey(n.dataset.ahChat); if (!c) return;
      // из шторки или слоя Аналитики — сначала к Общению, чат откроется в ней
      if (n.closest('.ov')) { if (typeof closeAll === 'function') closeAll(); const st = document.getElementById('stats'); if (st && st.hidden && typeof window.show === 'function') window.show('stats'); }
      openChat(c);
    })) return;
    if (pick('[data-ah-action="pane-close"]', closePane)) return;
    if (pick('[data-ah-journal]', () => openJournal())) return;
    if (pick('[data-ah-jopen]', n => { const e = AG.events.find(x => String(x.id) === n.dataset.ahJopen), c = e && journalChat(e); if (c) { if (typeof close === 'function') close(); openChat(c); } })) return;
    if (pick('[data-ah-fq]', editAnswer)) return;
    if (pick('[data-ah-fqa]', n => { n.closest('.ah-fq-ask').classList.add('busy'); saveAnswer(+n.dataset.ahFqa, n.dataset.v); })) return;
    if (pick('[data-ah-act-toggle]', n => { const box = n.closest('.ah-act'), a = CH.cur && actOf(CH.cur.task.url); if (!a) return; a.open = !a.open; box.classList.toggle('open', a.open); n.setAttribute('aria-expanded', a.open); })) return;
    if (pick('[data-ah-form-run]', n => { const c = chatByKey(n.dataset.ahFormRun), t = c && chatTaskOf(c); if (t) runForm(c, t); })) return;
    if (pick('[data-ah-form-open]', n => { post('/api/forms/open', { link: n.dataset.ahFormOpen }).then(() => toast('Открыл заполненную анкету в окне Chrome — проверьте и нажмите «Отправить»')).catch(e => toast(e.message)); })) return;
    if (pick('[data-ah-form-mark]', n => { post('/api/forms/mark', { link: n.dataset.link, state: n.dataset.ahFormMark }).then(loadForms).catch(e => toast(e.message)); })) return;
    if (pick('[data-ah-chat-plat]', n => { CH.platform = n.dataset.ahChatPlat; renderChats(); })) return;
    if (pick('[data-ah-connect]', n => { const tab = SETTINGS_TAB[n.dataset.ahConnect]; if (typeof window.show === 'function') window.show('set'); setTimeout(() => { try { window.CJSettingsHub.openTab(tab); } catch (err) { /* ignore */ } }, 80); })) return;
    if (pick('[data-ah-chat-kind]', n => { CH.kind = n.dataset.ahChatKind; renderChats(); })) return;
    const actEl = target.closest('[data-ah-action]');
    if (!actEl) return;
    const action = actEl.dataset.ahAction;
    if (action === 'retry') { AN.error = ''; AH.error = ''; refreshLayer(); loadAnalytics(); loadData(true); return; }
    if (action === 'apply-anyway') { applyAnyway(); return; }
    if (action === 'ics') { downloadIcs(); return; }
    if (action === 'prep') { prep(actEl); return; }
    if (action === 'quiz') { quiz(actEl); return; }
    if (action === 'quiz-check') { quizCheck(actEl); return; }
    if (action === 'need') { openNeed(); return; }
    if (action === 'chats-retry') { CH.errors = {}; loadChats(); return; }
    if (action === 'remind') { try { if (typeof ACT !== 'undefined' && ACT.remind) ACT.remind(); } catch (err) { /* ignore */ } return; }
  }
  function onDocInput(e) {
    if (e.target && e.target.id === 'ahChatQ') {
      CH.q = e.target.value;
      const list = document.getElementById('ahChatList');
      const tmp = document.createElement('div');
      tmp.innerHTML = chatsListHtml();
      const fresh = tmp.querySelector('#ahChatList');
      if (list && fresh) list.innerHTML = fresh.innerHTML;
      return;
    }
  }

  // C6: аналитика обновляется сама, пока слой открыт
  function poll() {
    if (!document.getElementById('ahLayer') || document.hidden) return;
    loadAnalytics();
  }
  function wrapShow() {
    if (typeof window.show !== 'function' || window.show.__ahWrapped) return;
    const prev = window.show;
    const wrapped = function (v) {
      const res = prev.apply(this, arguments);
      if (v === 'stats') renderStats();
      return res;
    };
    wrapped.__ahWrapped = true;
    window.show = wrapped;
  }
  function bindActs() {
    try { if (typeof ACT !== 'undefined') { ACT.archive = openLayer; ACT.stats = openLayer; ACT.analytics = openLayer; } } catch (e) { /* ignore */ }
    window.renderStats = renderStats;
    wrapShow();
  }
  function init() {
    document.addEventListener('click', onDocClick);
    document.addEventListener('input', onDocInput);
    document.addEventListener('pointerover', anTip);
    document.addEventListener('focusin', anTip);
    bindActs();
    homeChip();
    window.addEventListener('cj:live-ready', () => { bindActs(); loadData(false); loadChats(); });
    setInterval(poll, POLL_MS);
    renderStats();
    window.CJAppsHub = { refresh: () => loadData(false), openArchive: openLayer, openAnalytics: openLayer, render: renderStats, openNeed: openNeed, kase: kase, buddy: buddy,
      openChatWith: (c, pre) => { show('stats'); setTimeout(() => openChat(c, pre), 80); }, tree: () => '<div class="ag-wrap" data-ag-tree="big">' + treeHtml(true) + '</div>', watchTree: () => { if (!AG.key) loadAgent(); else { paintTrees(); clearTimeout(AG.timer); loadAgent(); } } };
  }
  // Главная: место под Сыщика — в шапке «Отклики на HH», рядом со статусом
  function homeChip() {
    const h2 = document.querySelector('#home .hud h2');
    if (h2 && !h2.parentNode.querySelector('[data-ag-chips]')) h2.insertAdjacentHTML('afterend', '<span class="ag-chips" data-ag-chips="search"></span>');
  }
  window.addEventListener('cj:live-ready', homeChip);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
