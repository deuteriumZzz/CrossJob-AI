'use strict';
/* CrossJob-AI · «Отклики» и недельный архив откликов.
   Работает с реальным /api/applications/hub (сводка по площадкам, лента
   откликов, отказы/приглашения и недельный архив), сохраняет переписку
   hh/Telegram из live.js и имеет демо-фолбэк для статического прототипа. */
(function () {
  if (window.__crossjobAppsHub) return;
  window.__crossjobAppsHub = true;

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const KNOWN_SOURCES = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch', 'telegram', 'direct', 'email_campaign'];
  const SOURCE_LABEL = {
    headhunter: 'hh.ru', hh: 'hh.ru', habr_career: 'Хабр Карьера', habr: 'Хабр Карьера',
    linkedin: 'LinkedIn', avito: 'Авито', geekjob: 'GeekJob', getmatch: 'GetMatch',
    telegram: 'Telegram', direct: 'Напрямую', email_campaign: 'Рассылка'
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
  const STATUS_FILTERS = [
    ['all', 'Все'], ['sent', 'Отправлены'], ['replied', 'Ответили'], ['invited', 'Приглашения'], ['rejected', 'Отказы'], ['skipped', 'Отсеяно']
  ];
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

  const AH = {
    live: false,
    data: null,
    view: 'feed',
    source: 'all',
    status: 'all',
    q: '',
    limit: 60,
    archiveIndex: 6,
    loading: false,
    installed: false,
    pendingArchive: false,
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
      close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
      spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
      list: '<path d="M4 6h16M4 12h16M4 18h10"/><circle cx="19" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
      inbox: '<path d="M4 13.5h4.5l1.5 2h4l1.5-2H20"/><path d="M5.5 5h13L20 13.5v4A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5v-4Z"/>'
    };
    return '<svg class="ah-svg" width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.list) + '</svg>';
  }
  function outcomeOf(entry) {
    const key = OUTCOME[entry.outcome] ? entry.outcome : 'sent';
    return { key: key, cls: OUTCOME[key].cls, label: entry.outcome_label || OUTCOME[key].label, ru: OUTCOME[key].ru };
  }

  /* ────────────────────────────── demo data ────────────────────────────── */
  function demoData() {
    const apps = (typeof D !== 'undefined' && Array.isArray(D.apps)) ? D.apps : [];
    const srcCycle = ['headhunter', 'habr_career', 'linkedin', 'avito', 'getmatch', 'geekjob'];
    const now = new Date();
    const entries = apps.map((a, i) => {
      const source = srcCycle[i % srcCycle.length];
      const dayOffset = Math.min(6, Math.floor(i / 2));
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOffset, 10 + (i % 8), 15 + (i * 7) % 40);
      let outcome = 'sent', label = 'ОТКЛИК';
      if (a.st === 'inv') { outcome = 'invitation'; label = 'ПРИГЛАШЕНИЕ'; }
      else if (a.st === 'msg') { outcome = 'replied'; label = 'ОТВЕТ'; }
      else if (a.st === 'no') { outcome = 'rejected'; label = 'ОТКАЗ'; }
      else if (i % 7 === 0) { outcome = 'test'; label = 'ТЕСТ'; }
      return {
        source: source, source_label: SOURCE_LABEL[source], external_id: 'demo-' + a.id,
        company: a.c, title: a.t, link: 'https://hh.ru/vacancy/' + (140000000 + a.id),
        salary: a.sal || '', status: 'applied', stage: outcome === 'replied' ? 'replied' : outcome === 'invitation' ? 'interview' : outcome === 'rejected' ? 'rejected' : outcome === 'test' ? 'test_task' : null,
        stage_at: null, last_known_state: a.st === 'no' ? 'Отказ' : a.st === 'inv' ? 'Приглашение на интервью' : null,
        applied_at: dt.toISOString(), score: 7 + (i % 3), gaps: outcome === 'rejected' ? ['Не совпал стек'] : [],
        outcome: outcome, outcome_label: label, cover_letter: typeof LETTER === 'function' ? LETTER(a.t) : '', resume_id: 'r1',
        demo_id: a.id
      };
    });
    const skipped = [
      { source: 'headhunter', source_label: 'hh.ru', external_id: 'demo-skip-1', company: 'Демо Банк', title: 'Java-разработчик', salary: '280 000 ₽', status: 'skipped_low_fit', applied_at: new Date(now.getTime() - 3600e3 * 5).toISOString(), score: 2, gaps: ['Основной язык — Java, не Python'], outcome: 'skipped', outcome_label: 'ОТСЕЯНО', link: '' },
      { source: 'habr_career', source_label: 'Хабр Карьера', external_id: 'demo-skip-2', company: 'Образец Трейд', title: 'Менеджер по продажам', salary: '', status: 'skipped_low_fit', applied_at: new Date(now.getTime() - 3600e3 * 9).toISOString(), score: 1, gaps: ['Другая профессия'], outcome: 'skipped', outcome_label: 'ОТСЕЯНО', link: '' }
    ];
    const dailyMap = {};
    for (let i = 0; i < 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
      const key = localDateKey(d);
      dailyMap[key] = { date: key, weekday: WEEKDAYS_SHORT[d.getDay()], label: d.getDate() + ' ' + ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][d.getMonth()], is_today: i === 6, is_yesterday: i === 5, applied: 0, replies: 0, invitations: 0, rejections: 0, skipped: 0 };
    }
    const sources = {};
    entries.forEach(e => {
      const row = sources[e.source] || (sources[e.source] = { id: e.source, label: sourceLabel(e.source), applied_today: 0, applied_week: 0, replies_week: 0, invitations_week: 0, rejections_week: 0, skipped_week: 0, total_applied: 0 });
      row.applied_week++; row.total_applied++;
      const key = localDateKey(new Date(e.applied_at));
      if (key === localDateKey(now)) row.applied_today++;
      if (dailyMap[key]) {
        dailyMap[key].applied++;
        if (e.outcome === 'replied' || e.outcome === 'test') { dailyMap[key].replies++; row.replies_week++; }
        if (e.outcome === 'invitation' || e.outcome === 'offer') { dailyMap[key].replies++; dailyMap[key].invitations++; row.replies_week++; row.invitations_week++; }
        if (e.outcome === 'rejected') { dailyMap[key].replies++; dailyMap[key].rejections++; row.replies_week++; row.rejections_week++; }
      }
    });
    const todayKey = localDateKey(now);
    const daily = Object.keys(dailyMap).sort().map(k => dailyMap[k]);
    const week = entries.length;
    const summary = {
      today: entries.filter(e => localDateKey(new Date(e.applied_at)) === todayKey).length,
      week: week, prev_week: 11, total_applied: 58, skipped_today: 2, skipped_week: 7, dry_run_week: 0,
      replies: entries.filter(e => ['replied', 'invitation', 'test', 'offer', 'rejected'].includes(e.outcome)).length,
      invitations: entries.filter(e => e.outcome === 'invitation' || e.outcome === 'offer').length,
      offers: entries.filter(e => e.outcome === 'offer').length,
      rejections: entries.filter(e => e.outcome === 'rejected').length
    };
    return {
      days: 7, generated_at: now.toISOString(), summary: summary,
      sources: Object.values(sources).sort((a, b) => KNOWN_SOURCES.indexOf(a.id) - KNOWN_SOURCES.indexOf(b.id)),
      source_order: KNOWN_SOURCES, daily: daily, archive_entries: entries.slice(),
      applications: entries.slice(), skipped_recent: skipped,
      skipped_reasons: [{ reason: 'ИИ-фильтр', count: 5 }, { reason: 'Стоп-слово', count: 2 }],
      funnel: { applied: 58, replied: 5, interview: 2, test_task: 1, offer: 0, rejected: 4 }, funnel_daily: [2, 5, 3, 7, 4, 1, 2]
    };
  }

  /* ────────────────────────────── data loading ────────────────────────────── */
  async function fetchHub() {
    const r = await fetch('/api/applications/hub?days=7&feed=' + (AH.feed || 400), { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function loadData(force, silent) {
    if (AH.loading) return;
    AH.loading = true;
    try {
      const d = await fetchHub();
      AH.live = true;
      AH.data = d;
    } catch (e) {
      AH.live = false;
      if (!AH.data || force) AH.data = demoData();
    }
    AH.loading = false;
    updateHomePromo();
    const stats = document.getElementById('stats');
    if (stats && !stats.hidden && !silent) renderStats();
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
  function sourceOrder() {
    const order = (AH.data && AH.data.source_order) || KNOWN_SOURCES;
    return order;
  }
  function sourceCounts(list) {
    const map = {};
    (list || []).forEach(e => { map[e.source] = (map[e.source] || 0) + 1; });
    return map;
  }
  function summary() {
    return (AH.data && AH.data.summary) || { today: 0, week: 0, prev_week: 0, total_applied: 0, replies: 0, invitations: 0, rejections: 0, skipped_week: 0, skipped_today: 0, offers: 0 };
  }
  function feedEntries() {
    if (!AH.data) return [];
    let list = AH.status === 'skipped' ? (AH.data.skipped_recent || []) : (AH.data.applications || []);
    if (AH.source !== 'all') list = list.filter(e => e.source === AH.source);
    if (AH.status !== 'all' && AH.status !== 'skipped') {
      list = list.filter(e => {
        const o = outcomeOf(e).key;
        if (AH.status === 'sent') return o === 'sent';
        if (AH.status === 'replied') return o === 'replied' || o === 'test';
        if (AH.status === 'invited') return o === 'invitation' || o === 'offer';
        if (AH.status === 'rejected') return o === 'rejected';
        return true;
      });
    }
    const qv = AH.q.trim().toLowerCase();
    if (qv) list = list.filter(e => (e.title + ' ' + e.company + ' ' + (e.gaps || []).join(' ')).toLowerCase().includes(qv));
    return list;
  }
  function statusCounts() {
    const list = AH.data ? (AH.data.applications || []) : [];
    const src = AH.source === 'all' ? list : list.filter(e => e.source === AH.source);
    const s = summary();
    let skipped = 0;
    if (AH.source === 'all') skipped = Number(s.skipped_week) || 0;
    else {
      const row = (AH.data && AH.data.sources || []).find(x => x.id === AH.source);
      skipped = row ? Number(row.skipped_week) || 0 : 0;
    }
    const counts = { all: src.length, sent: 0, replied: 0, invited: 0, rejected: 0, skipped: skipped };
    src.forEach(e => {
      const o = outcomeOf(e).key;
      if (o === 'sent') counts.sent++;
      else if (o === 'replied' || o === 'test') counts.replied++;
      else if (o === 'invitation' || o === 'offer') counts.invited++;
      else if (o === 'rejected') counts.rejected++;
    });
    return counts;
  }

  /* ────────────────────────────── shell ────────────────────────────── */
  const RESP_GLYPHS = {
    week: '<path d="M4 19V5m0 14h16M8 15l3-4 3 2 4-6"/>',
    reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 7 7v4"/>',
    inv: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
    reject: '<circle cx="12" cy="12" r="8.5"/><path d="m6.5 17.5 11-11"/>',
    cut: '<path d="M4.5 5.5h15l-5.7 6.7v5.5l-3.6 1.5v-7zM18 15.5h3"/>',
    offer: '<rect x="4" y="7" width="16" height="12.5" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12.5h16M11 12v2.5h2V12"/>'
  };
  function kpiIcon(name) {
    return '<svg class="ah-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (RESP_GLYPHS[name] || RESP_GLYPHS.week) + '</svg>';
  }
  function shellLoading() {
    return '<div class="wrap ah"><div class="ah-loading"><i class="ah-spin"></i><span>Собираю отклики по площадкам…</span></div></div>';
  }
  function summarySpark() {
    const daily = (AH.data && AH.data.daily) || [];
    const max = Math.max(1, ...daily.map(d => Number(d.applied) || 0));
    return daily.map((d, i) => {
      const v = Number(d.applied) || 0;
      const hgt = v ? Math.max(10, Math.round(v / max * 100)) : 4;
      return '<span class="ah-bar' + (d.is_today ? ' today' : '') + (v ? '' : ' empty') + '" style="--h:' + hgt + '%;--i:' + i + '" title="' + esc(d.label) + ': ' + v + '">' +
        (v ? '<b>' + v + '</b>' : '') + '<i></i><small>' + esc(d.weekday) + '</small></span>';
    }).join('');
  }
  function platformStripHtml() {
    if (AH.view === 'chats') return '';
    const s = summary();
    const sc = (AH.data && AH.data.sources) || [];
    const weekCountMap = {};
    sc.forEach(row => { weekCountMap[row.id] = Number(row.applied_week) || 0; });
    const known = sourceOrder().filter(id => KNOWN_SOURCES.indexOf(id) < 7 || weekCountMap[id]);
    const extras = Object.keys(weekCountMap)
      .filter(id => !known.includes(id) && !['direct', 'email_campaign'].includes(id))
      .sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b), 'ru'));
    const ids = known.concat(extras);
    const platBtns = '<button type="button" class="ah-plat' + (AH.source === 'all' ? ' on' : '') + '" data-ah-source="all" role="tab" aria-selected="' + (AH.source === 'all') + '">' +
      '<span class="ah-plat-all">' + icon('inbox', 15) + '</span><span>Все площадки</span><b class="mono">' + (s.week || 0) + '</b></button>' +
      ids.map(id => {
        const cnt = weekCountMap[id] || 0;
        return '<button type="button" class="ah-plat' + (AH.source === id ? ' on' : '') + '" data-ah-source="' + esc(id) + '" role="tab" aria-selected="' + (AH.source === id) + '">' +
          '<span class="ah-plat-ic">' + brand(id, 17) + '</span><span>' + esc(sourceLabel(id)) + '</span><b class="mono">' + cnt + '</b></button>';
      }).join('');
    return '<div class="ah-platforms" role="tablist" aria-label="Площадки">' + platBtns + '</div>';
  }
  function shellHtml() {
    const s = summary();
    const deltas = s.week - s.prev_week;
    const deltaText = s.prev_week ? (deltas >= 0 ? '+' + deltas : String(deltas)) + ' к прошлой неделе' : 'старт недели';
    const tabs = [['feed', 'Лента', 'list'], ['chats', 'Переписка', 'chat'], ['archive', 'Архив', 'paper']].map(t =>
      '<button type="button" class="ah-tab' + (AH.view === t[0] ? ' on' : '') + '" data-ah-view="' + t[0] + '" role="tab" aria-selected="' + (AH.view === t[0]) + '">' + icon(t[2], 16) + '<span>' + t[1] + '</span></button>').join('');
    return '<div class="wrap ah">' +
      '<header class="ah-hero">' +
      '<div class="ah-hero-main"><div class="ah-eyebrow"><span class="ah-live-dot"></span>CrossJob <span>/</span> <b>Отклики</b></div>' +
      '<h1>Отклики</h1><p>Вакансии, куда агент уже откликнулся, ответы и отказы — по всем площадкам.</p></div>' +
      '<div class="ah-hero-actions">' +
      '<button type="button" class="ah-btn ghost" data-ah-action="refresh">' + icon('refresh', 15) + '<span>Обновить</span></button>' +
      '</div></header>' +
      '<section class="ah-summary">' +
      '<div class="ah-hero-card">' +
      '<div class="ah-hero-card-top"><span class="ah-cap">ОТКЛИКОВ ЗА НЕДЕЛЮ</span><span class="ah-week-range">' + ((AH.data && AH.data.daily && AH.data.daily.length) ? esc(AH.data.daily[0].label) + ' — ' + esc(AH.data.daily[AH.data.daily.length - 1].label) : '7 дней') + '</span></div>' +
      '<div class="ah-big-row"><b class="ah-big mono">' + num(s.week) + '</b><span class="ah-big-unit">' + plural(s.week, 'отклик', 'отклика', 'откликов') + '</span>' +
      '<span class="ah-delta ' + (deltas >= 0 ? 'up' : 'down') + '">' + esc(deltaText) + '</span></div>' +
      '<div class="ah-spark" aria-hidden="true">' + summarySpark() + '</div>' +
      '<div class="ah-hero-meta"><span><i class="ah-mdot"></i>Сегодня: <b>' + num(s.today) + '</b></span><span>Всего в истории: <b>' + num(s.total_applied) + '</b></span>' +
      '<span>Средний темп: <b>' + num(Math.round((s.week || 0) / 7 * 10) / 10) + '</b> / день</span></div>' +
      '</div>' +
      '<div class="ah-kpis">' +
      kpiTile('reply', '#60A5FA', s.replies, 'Ответили', 'replied/week') +
      kpiTile('inv', '#34D399', s.invitations, 'Приглашения', 'invited') +
      kpiTile('reject', '#FF6B62', s.rejections, 'Отказы', 'rejected') +
      kpiTile('cut', '#A3A8B8', s.skipped_week, 'Отсеяно ИИ', 'skipped') +
      '</div></section>' +
      '<nav class="ah-tabs" role="tablist" aria-label="Разделы откликов">' + tabs + '</nav>' +
      platformStripHtml() +
      '<div id="ahBody" class="ah-body">' + bodyHtml() + '</div>' +
      '</div>';
  }
  function kpiTile(ic, color, value, label, target) {
    return '<button type="button" class="ah-kpi" style="--kc:' + color + '" data-ah-status-jump="' + target + '">' +
      '<span class="ah-kpi-ic">' + kpiIcon(ic) + '</span>' +
      '<span class="ah-kpi-txt"><b class="mono">' + num(value) + '</b><small>' + label + '</small></span>' +
      '<span class="ah-kpi-arrow">' + icon('arrow', 14) + '</span></button>';
  }
  function bodyHtml() {
    if (AH.view === 'archive') return archiveHtml();
    if (AH.view === 'chats') return chatsHtml();
    return feedHtml();
  }
  function feedHtml() {
    const counts = statusCounts();
    const list = feedEntries();
    const shown = list.slice(0, AH.limit);
    const chips = STATUS_FILTERS.map(f => '<button type="button" class="ah-chip' + (AH.status === f[0] ? ' on' : '') + '" data-ah-status="' + f[0] + '" aria-pressed="' + (AH.status === f[0]) + '">' + f[1] + ' <span class="mono">' + (counts[f[0]] || 0) + '</span></button>').join('');
    let listHtml = '';
    if (!shown.length) {
      listHtml = '<div class="ah-empty"><span class="ah-empty-art">' + icon('inbox', 34) + '</span><b>' + (AH.status === 'skipped' ? 'Ничего не отсеяно по этому фильтру' : 'Здесь пока пусто') + '</b>' +
        '<p>' + (AH.source !== 'all' ? 'На площадке ' + esc(sourceLabel(AH.source)) + ' пока нет подходящих записей. Смените площадку или статус.' : 'Отклики появятся здесь, как только агент начнёт отправлять заявки.') + '</p></div>';
    } else {
      let lastDay = null;
      listHtml = shown.map((e, idx) => {
        const dk = localDateKey(new Date(e.applied_at));
        const sep = dk !== lastDay ? '<div class="ah-day-sep"><span>' + esc(fmtDate(e.applied_at, false)) + '</span><i></i><small class="mono">' + esc(new Date(e.applied_at).getFullYear()) + '</small></div>' : '';
        lastDay = dk;
        return sep + cardHtml(e, idx);
      }).join('');
    }
    // C2: на сервере есть старые отклики, которых нет в ленте — догружаем
    const loaded = (AH.data && AH.data.applications || []).length;
    const older = AH.live && AH.status !== 'skipped' && loaded >= (AH.feed || 400) && ((AH.data.summary || {}).total_applied || 0) > loaded;
    const more = list.length > shown.length
      ? '<div class="ah-more"><button type="button" class="ah-btn outline" data-ah-action="more">Показать ещё <span class="mono">' + (list.length - shown.length) + '</span></button></div>'
      : older ? '<div class="ah-more"><button type="button" class="ah-btn outline" data-ah-action="older">Показать старые отклики</button></div>' : '';
    return '<div class="ah-feed">' +
      '<div class="ah-feed-tools"><div class="ah-status-chips" role="group" aria-label="Статус">' + chips + '</div>' +
      '<label class="ah-search">' + icon('search', 15) + '<input type="search" id="ahQ" value="' + esc(AH.q) + '" placeholder="Вакансия или компания" aria-label="Поиск по откликам">' +
      (AH.q ? '<button type="button" class="ah-search-x" data-ah-action="clear-q" aria-label="Очистить поиск">' + icon('close', 13) + '</button>' : '') + '</label></div>' +
      '<div class="ah-list" id="ahList">' + listHtml + '</div>' + more +
      '</div>';
  }
  function cardHtml(e, idx) {
    const o = outcomeOf(e);
    const sal = fmtSalary(e.salary);
    const logo = typeof coLogo === 'function' ? coLogo(e.company || e.title, '', 40) : '<i class="colg" style="--s:40px"><b>' + esc((e.company || '?').slice(0, 1).toUpperCase()) + '</b></i>';
    const score = e.score != null ? '<span class="ah-score" title="Оценка соответствия ИИ">' + scoreText(e.score) + '</span>' : '';
    const gap = (e.gaps && e.gaps.length) ? '<span class="ah-card-gap">' + esc(String(e.gaps[0]).slice(0, 74)) + '</span>' : '';
    return '<button type="button" class="ah-card ah-out-' + o.cls + '" data-ah-app="' + esc(e.source + ':' + e.external_id) + '" style="--d:' + Math.min(idx, 10) * 28 + 'ms">' +
      '<span class="ah-card-logo">' + logo + '</span>' +
      '<span class="ah-card-main"><b class="ah-card-title">' + esc(e.title || 'Вакансия') + '</b>' +
      '<span class="ah-card-sub"><span class="ah-card-co">' + esc(e.company || 'Компания не указана') + '</span>' + (sal ? '<span class="ah-card-sal mono">' + esc(sal) + '</span>' : '') + '</span>' +
      gap + '</span>' +
      '<span class="ah-card-side"><span class="ah-card-plat">' + brand(e.source, 14) + '<span>' + esc(sourceLabel(e.source)) + '</span></span>' +
      '<span class="ah-card-date">' + esc(fmtDate(e.applied_at, true)) + '</span></span>' +
      '<span class="ah-card-foot"><span class="ah-stamp ah-stamp-' + o.cls + '">' + esc(o.label) + '</span>' + score + '</span>' +
      '</button>';
  }

  /* ────────────────────────────── chats view ────────────────────────────── */
  function chatsHtml() {
    if (!AH.live) {
      const apps = (typeof D !== 'undefined' && Array.isArray(D.apps)) ? D.apps : [];
      const rows = apps.map(a => {
        const last = a.msgs && a.msgs.length ? a.msgs[a.msgs.length - 1][1] : (a.draft ? 'Агент подготовил черновик ответа' : 'Работодатель ещё не ответил');
        return '<button type="button" class="row tap ah-chat-row" data-act="app" data-id="' + esc(a.id) + '">' + (typeof coLogo === 'function' ? coLogo(a.c, a.domain, 36, a.logo) : '') +
          '<span class="t">' + esc(a.t) + '<small>' + esc(a.c) + ' · ' + esc(last.slice(0, 84)) + '</small></span>' +
          (a.unread ? '<span class="tag g">новое</span>' : '') + '</button>';
      }).join('');
      return '<div class="ah-chats"><div class="ah-chats-head"><div><span class="ah-cap">ДИАЛОГИ С РАБОТОДАТЕЛЯМИ</span><h2>Переписка</h2></div></div>' +
        '<div class="ah-chat-card card">' + (rows || '<p class="hint">Переписок пока нет.</p>') + '</div></div>';
    }
    return '<div class="ah-chats">' +
      '<div class="ah-chats-head"><div><span class="ah-cap">ДИАЛОГИ И ОТВЕТЫ HR</span><h2>Переписка</h2><p>Чаты hh.ru и Telegram из ваших откликов — с задачами, стадиями и черновиками ответов.</p></div>' +
      '<div class="ah-chat-actions">' +
      '<button type="button" class="ah-btn ghost" data-ah-action="analytics">' + kpiIcon('week') + '<span>Аналитика</span></button>' +
      '<button type="button" class="ah-btn ghost" data-ah-action="offers">' + kpiIcon('offer') + '<span>Офферы</span></button>' +
      '<button type="button" class="ah-btn ghost" data-ah-action="skipped-sheet">' + kpiIcon('cut') + '<span>Отсеяно</span></button>' +
      '<button type="button" class="ah-btn outline" data-ah-action="chats-refresh">' + icon('refresh', 14) + '<span>Обновить чаты</span></button>' +
      '</div></div>' +
      '<div class="ah-chat-card">' +
      '<div class="ah-chat-section-cap"><span class="ah-cap">HH.RU</span><span class="ah-chat-hint">поиск и разделы</span></div>' +
      '<label class="ah-search ah-chat-search">' + icon('search', 15) + '<input type="search" id="chatq" placeholder="Вакансия или компания" aria-label="Поиск по переписке"></label>' +
      '<div id="chats" class="stack"></div>' +
      '<div class="ah-chat-section-cap ah-tg-cap"><span class="ah-cap">TELEGRAM</span><span class="ah-chat-hint">ответы в личке</span></div>' +
      '<div id="tgchats" class="stack"></div>' +
      '</div></div>';
  }
  function initChats() {
    const chatq = document.getElementById('chatq');
    if (chatq) {
      chatq.oninput = e => {
        const qv = e.target.value.trim().toLowerCase();
        $$('#chats [data-act^="chat:"]').forEach(r => { r.hidden = !!qv && !r.textContent.toLowerCase().includes(qv); });
      };
    }
    if (!AH.live) return;
    try {
      if (typeof chatRows === 'function') chatRows();
      if (typeof loadChats === 'function') loadChats();
      if (typeof tgChats === 'function') tgChats();
    } catch (e) { /* live модули могли не загрузиться */ }
  }

  /* ────────────────────────────── archive view ────────────────────────────── */
  function archiveEntries() {
    return (AH.data && AH.data.archive_entries) || [];
  }
  function entriesForDay(day, source) {
    const key = day.date;
    return archiveEntries().filter(e => {
      if (source !== 'all' && e.source !== source) return false;
      return localDateKey(new Date(e.applied_at)) === key;
    });
  }
  function findLatestArchiveIndex() {
    const daily = (AH.data && AH.data.daily) || [];
    for (let i = daily.length - 1; i >= 0; i--) {
      if (entriesForDay(daily[i], AH.source).length) return i;
    }
    return daily.length - 1;
  }
  function archiveHtml() {
    const daily = (AH.data && AH.data.daily) || [];
    const allArchive = archiveEntries();
    const scoped = AH.source === 'all' ? allArchive : allArchive.filter(e => e.source === AH.source);
    const head = '<div class="ah-arch-head">' +
      '<div><span class="ah-cap">ИСТОРИЯ ЗА 7 ДНЕЙ</span><h2>Архив откликов</h2>' +
      '<p>Все отправленные отклики по дням. Выберите день — покажем вакансии, площадки и статусы.</p></div>' +
      '</div>';
    if (!scoped.length) {
      return '<div class="ah-archive">' + head +
        '<div class="ah-empty"><span class="ah-empty-art">' + icon('paper', 34) + '</span><b>' +
        (AH.source === 'all' ? 'За неделю откликов ещё нет' : 'На площадке «' + esc(sourceLabel(AH.source)) + '» за неделю откликов нет') +
        '</b><p>' + (AH.source === 'all' ? 'Как только агент отправит первые заявки, они появятся здесь по дням.' : 'Выберите другую площадку или загляните позже.') + '</p></div></div>';
    }
    if (AH.archiveIndex < 0 || AH.archiveIndex == null || AH.archiveIndex >= daily.length) {
      AH.archiveIndex = findLatestArchiveIndex();
    }
    AH.archiveIndex = Math.max(0, Math.min(daily.length - 1, AH.archiveIndex));
    const selected = daily[AH.archiveIndex] || { date: '', weekday: '', label: '' };
    const dayButtons = daily.map((d, i) => {
      const cnt = entriesForDay(d, AH.source).length;
      const cls = 'ah-day-btn' + (i === AH.archiveIndex ? ' on' : '') + (d.is_today ? ' today' : '') + (cnt ? '' : ' empty');
      return '<button type="button" class="' + cls + '" data-ah-arch-go="' + i + '" aria-pressed="' + (i === AH.archiveIndex) + '" aria-label="' + esc(d.label) + ', ' + cnt + ' откликов">' +
        '<span class="ah-day-wd">' + esc(d.weekday) + '</span><b class="ah-day-date">' + esc(d.label) + '</b>' +
        '<span class="ah-day-count mono">' + cnt + '</span></button>';
    }).join('');
    const dayEntries = entriesForDay(selected, AH.source);
    const dt = selected.date ? new Date(selected.date + 'T12:00:00') : new Date();
    const dateTitle = dt.getDate() + ' ' + MONTHS_GEN[dt.getMonth()] + ' ' + dt.getFullYear();
    const weekdayLong = WEEKDAYS[dt.getDay()];
    const meta = { replies: 0, invitations: 0, rejections: 0 };
    dayEntries.forEach(e => {
      const k = outcomeOf(e).key;
      if (k === 'replied' || k === 'test') meta.replies++;
      if (k === 'invitation' || k === 'offer') { meta.replies++; meta.invitations++; }
      if (k === 'rejected') { meta.replies++; meta.rejections++; }
    });
    const srcDay = selected.by_source && AH.source !== 'all' ? selected.by_source[AH.source] : selected;
    const skipped = Number(srcDay && srcDay.skipped) || 0;
    let dayHtml;
    if (!dayEntries.length) {
      dayHtml = '<div class="ah-empty ah-arch-empty"><span class="ah-empty-art">' + icon('inbox', 30) + '</span><b>В этот день откликов не было</b><p>' +
        (AH.source !== 'all' ? 'На площадке «' + esc(sourceLabel(AH.source)) + '» в этот день заявок не было. Выберите другой день.' : 'Выберите другой день недели — отклики за остальные дни выше.') + '</p>' +
        (skipped ? '<small class="hint">Отсеяно ИИ за день: ' + skipped + '</small>' : '') + '</div>';
    } else {
      const grouped = {};
      dayEntries.forEach(e => { (grouped[e.source] = grouped[e.source] || []).push(e); });
      const ordered = sourceOrder().filter(id => grouped[id] && grouped[id].length);
      Object.keys(grouped).forEach(id => { if (!ordered.includes(id)) ordered.push(id); });
      const rank = { offer: 0, invitation: 1, replied: 2, test: 3, rejected: 4, sent: 5 };
      const groups = ordered.map(id => {
        const items = grouped[id].slice().sort((a, b) => {
          const ra = rank[outcomeOf(a).key] ?? 9, rb = rank[outcomeOf(b).key] ?? 9;
          return ra - rb || new Date(b.applied_at) - new Date(a.applied_at);
        });
        return '<section class="ah-arch-group"><header class="ah-arch-group-head">' +
          '<span class="ah-arch-group-ic">' + brand(id, 16) + '</span><b>' + esc(sourceLabel(id)) + '</b>' +
          '<span class="mono">' + items.length + '</span></header>' +
          '<div class="ah-list">' + items.map((e, i) => cardHtml(e, i)).join('') + '</div></section>';
      }).join('');
      dayHtml = groups;
    }
    const scopeText = AH.source === 'all' ? 'по всем площадкам' : 'на площадке «' + sourceLabel(AH.source) + '»';
    const dayHead = '<div class="ah-arch-day-head"><div><span class="ah-cap">ВЫБРАННЫЙ ДЕНЬ</span>' +
      '<h3>' + esc(dateTitle) + ' · ' + esc(weekdayLong) + '</h3>' +
      '<p>' + plural(dayEntries.length, 'отклик', 'отклика', 'откликов') + ' ' + esc(scopeText) + '</p></div>' +
      '<div class="ah-arch-stats">' +
      '<span class="ah-arch-stat">Ответили: <b>' + meta.replies + '</b></span>' +
      '<span class="ah-arch-stat">Приглашения: <b>' + meta.invitations + '</b></span>' +
      '<span class="ah-arch-stat">Отказы: <b>' + meta.rejections + '</b></span>' +
      (skipped ? '<span class="ah-arch-stat">Отсеяно ИИ: <b>' + skipped + '</b></span>' : '') +
      '</div></div>';
    return '<div class="ah-archive">' + head +
      '<div class="ah-arch-days" role="tablist" aria-label="День недели">' + dayButtons + '</div>' +
      dayHead + '<div class="ah-arch-selected">' + dayHtml + '</div></div>';
  }

  /* ────────────────────────────── app detail ────────────────────────────── */
  function findEntry(source, externalId) {
    if (!AH.data) return null;
    const lists = [AH.data.applications || [], AH.data.archive_entries || [], AH.data.skipped_recent || []];
    for (const list of lists) {
      const found = list.find(e => e.source === source && String(e.external_id) === String(externalId));
      if (found) return found;
    }
    return null;
  }
  const STAGES = [['', 'Снять отметку'], ['replied', 'Ответили'], ['test_task', 'Тест'], ['interview', 'Собеседование'], ['offer', 'Оффер'], ['rejected', 'Отказ']];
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
  function openDetail(entry) {
    if (!entry) return;
    AH.openEntry = entry;
    const o = outcomeOf(entry);
    const sal = fmtSalary(entry.salary);
    const logo = typeof coLogo === 'function' ? coLogo(entry.company || entry.title, '', 42) : '';
    const statusOnSite = entry.last_known_state ? '<div class="ah-d-note"><span>Статус на площадке</span><b>' + esc(entry.last_known_state) + '</b></div>' : '';
    const stageButtons = STAGES.map(s => '<button type="button" class="ah-stage-btn' + ((entry.stage || '') === s[0] ? ' on' : '') + '" data-ah-stage="' + s[0] + '">' + esc(s[1]) + '</button>').join('');
    const gaps = (entry.gaps || []).length ? '<div class="ah-d-section"><span class="ah-cap">ПОЧЕМУ НЕ ПОДОШЛО / ЗАМЕТКИ ИИ</span><ul class="ah-gaps">' + entry.gaps.slice(0, 6).map(g => '<li>' + esc(g) + '</li>').join('') + '</ul></div>' : '';
    const letter = entry.cover_letter ? '<details class="ah-d-letter"><summary>' + icon('paper', 14) + ' Сопроводительное письмо</summary><p>' + esc(entry.cover_letter) + '</p></details>' : '';
    const skippedAction = String(entry.status || '').startsWith('skipped') && !entry.apply_anyway
      ? '<button type="button" class="ah-btn outline w" data-ah-action="apply-anyway">' + icon('send', 15) + ' Откликнуться всё равно</button>'
      : '';
    const html = '<div class="sh-head app-h ah-d-head">' +
      '<span class="ah-d-logo">' + logo + '</span>' +
      '<div class="grow"><h3 class="ell">' + esc(entry.title || 'Вакансия') + '</h3><span class="sub">' + esc(entry.company || 'Компания не указана') + '</span></div>' +
      '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
      '<div class="sh-body ah-d-body">' +
      '<div class="ah-d-hero ah-d-hero-' + o.cls + '"><span class="ah-stamp ah-stamp-' + o.cls + '">' + esc(o.label) + '</span>' +
      '<div class="ah-d-hero-meta"><span class="ah-d-plat">' + brand(entry.source, 16) + esc(sourceLabel(entry.source)) + '</span><span>' + esc(fmtDate(entry.applied_at, true)) + '</span>' +
      (sal ? '<span class="mono">' + esc(sal) + '</span>' : '') + (entry.score != null ? '<span>совпадение ' + scoreText(entry.score) + '</span>' : '') + '</div></div>' +
      (entry.link ? '<a class="ah-btn primary w" href="' + esc(entry.link) + '" target="_blank" rel="noopener noreferrer">' + icon('up', 15) + ' Открыть вакансию</a>' : '') +
      '<div class="ah-d-section"><span class="ah-cap">СУДЬБА ОТКЛИКА</span><div class="ah-stage-grid">' + stageButtons + '</div>' +
      '<div class="ah-d-stage-hint">Отметка сохраняется в журнале откликов и сразу обновляет сводку и архив.</div></div>' +
      statusOnSite + gaps + letter + skippedAction +
      (entry.feedback ? '<div class="ah-d-note"><span>Оценка отклика</span><b>' + esc(entry.feedback.verdict === 'should_skip' ? 'Лишний отклик' : 'Стоило откликнуться') + '</b></div>' : '') +
      '</div>';
    if (typeof window.open === 'function') {
      try { window.open(html, { cls: 'tall ah-drawer', label: entry.title || 'Отклик' }); } catch (e) { /* ignore */ }
    }
  }
  async function setStage(stage) {
    const entry = AH.openEntry;
    if (!entry) return;
    if (!AH.live) { toast('Демо-режим: отметка не отправлена на сервер'); return; }
    try {
      const r = await fetch('/api/applications/stage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: entry.source, external_id: entry.external_id, stage: stage })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
      entry.stage = stage || null;
      const [outcome, label] = outcomeFromStage(entry);
      entry.outcome = outcome; entry.outcome_label = label;
      AH.openEntry = null;
      if (typeof close === 'function') close();
      if (AH.data) {
        (AH.data.applications || []).forEach(e => { if (e.source === entry.source && String(e.external_id) === String(entry.external_id)) { e.stage = entry.stage; e.outcome = outcome; e.outcome_label = label; } });
        (AH.data.archive_entries || []).forEach(e => { if (e.source === entry.source && String(e.external_id) === String(entry.external_id)) { e.stage = entry.stage; e.outcome = outcome; e.outcome_label = label; } });
      }
      toast('Этап обновлён: ' + (STAGES.find(s => s[0] === stage) || ['', ''])[1]);
      renderStats();
      loadData(true, true);
    } catch (e) {
      toast('Не удалось сохранить этап: ' + (e.message || 'ошибка'));
    }
  }
  async function applyAnyway() {
    const entry = AH.openEntry;
    if (!entry) return;
    if (!AH.live) { toast('Демо-режим: отклик не отправлен'); return; }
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
    if (!AH.data) {
      box.innerHTML = shellLoading();
      loadData(false);
      return;
    }
    box.innerHTML = shellHtml();
    if (AH.view === 'chats') initChats();
  }
  function updateHomePromo() {
    if (!AH.data) return;
    const s = summary();
    const archivePromo = document.querySelector('.promo[data-act="archive"]');
    if (archivePromo) {
      const b = document.querySelector('.promo[data-act="archive"] b');
      if (b) b.innerHTML = 'Архив';
      const sm = archivePromo.querySelector('small');
      if (sm) sm.textContent = s.week ? 'откликов за неделю · ' + num(s.week) : 'откликов за неделю';
    }
    const digestPromo = document.querySelector('.promo[data-act="digest"]');
    if (digestPromo) {
      const b = digestPromo.querySelector('b');
      if (b && s.week) b.textContent = '+' + num(s.week);
    }
  }
  function openArchiveView() {
    AH.view = 'archive';
    AH.archiveIndex = -1;
    const stats = document.getElementById('stats');
    if (stats && !stats.hidden) {
      if (!AH.data) { renderStats(); }
      else { renderStats(); }
      const scr = document.getElementById('stats');
      if (scr) scr.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      AH.pendingArchive = true;
      if (typeof window.show === 'function') window.show('stats');
    }
    if (!AH.data) loadData(false);
  }
  function setView(view) {
    AH.view = view;
    if (view === 'archive') { AH.archiveIndex = -1; }
    renderStats();
    const stats = document.getElementById('stats');
    if (stats) stats.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' });
  }
  function updateShellDataOnly() {
    // после смены фильтров перерисовываем только #ahBody / платформы / табы
    if (!AH.data) return;
    const box = document.getElementById('stats');
    if (!box) return;
    const body = document.getElementById('ahBody');
    if (body) {
      body.innerHTML = bodyHtml();
        if (AH.view === 'chats') initChats();
    }
    // обновим платформенные чипы и табы
    $$('.ah-plat', box).forEach(b => {
      const on = b.dataset.ahSource === AH.source;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.ah-tab', box).forEach(b => {
      const on = b.dataset.ahView === AH.view;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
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

  /* ────────────────────────────── events ────────────────────────────── */
  function onDocClick(e) {
    const target = e.target;
    if (!target || !target.closest) return;
    const appEl = target.closest('[data-ah-app]');
    if (appEl && !target.closest('.ov')) {
      const key = appEl.dataset.ahApp || '';
      const idx = key.indexOf(':');
      const source = key.slice(0, idx), ext = key.slice(idx + 1);
      const entry = findEntry(source, ext);
      if (entry) { e.preventDefault(); openDetail(entry); }
      return;
    }
    const srcEl = target.closest('[data-ah-source]');
    if (srcEl) {
      AH.source = srcEl.dataset.ahSource;
      AH.limit = 60;
      if (AH.view === 'archive') AH.archiveIndex = -1;
      updateShellDataOnly();
      return;
    }
    const statusEl = target.closest('[data-ah-status]');
    if (statusEl) {
      AH.status = statusEl.dataset.ahStatus;
      AH.limit = 60;
      updateShellDataOnly();
      return;
    }
    const jumpEl = target.closest('[data-ah-status-jump]');
    if (jumpEl) {
      const targetStatus = jumpEl.dataset.ahStatusJump;
      AH.view = 'feed';
      if (targetStatus === 'replied/week' || targetStatus === 'invited' || targetStatus === 'rejected' || targetStatus === 'skipped') {
        AH.status = targetStatus === 'replied/week' ? 'replied' : targetStatus;
      } else AH.status = 'all';
      AH.limit = 60;
      renderStats();
      const body = document.getElementById('ahBody');
      if (body) body.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    const viewEl = target.closest('[data-ah-view]');
    if (viewEl) { setView(viewEl.dataset.ahView); return; }
    const archDay = target.closest('[data-ah-arch-go]');
    if (archDay) {
      AH.archiveIndex = Number(archDay.dataset.ahArchGo);
      const body = document.getElementById('ahBody');
      if (body) body.innerHTML = archiveHtml();
      return;
    }
    const stageEl = target.closest('[data-ah-stage]');
    if (stageEl) { setStage(stageEl.dataset.ahStage); return; }
    const actEl = target.closest('[data-ah-action]');
    if (!actEl) return;
    const action = actEl.dataset.ahAction;
    if (action === 'refresh') {
      actEl.classList.add('is-spinning');
      AH.data = null;
      renderStats();
      loadData(true).then(() => { const b = document.querySelector('[data-ah-action="refresh"]'); if (b) b.classList.remove('is-spinning'); });
      return;
    }
    if (action === 'open-archive') { openArchiveView(); return; }
    if (action === 'more') { AH.limit += 60; updateShellDataOnly(); return; }
    if (action === 'older') {
      AH.feed = (AH.feed || 400) + 400;
      AH.limit += 60;
      loadData(false, true).then(updateShellDataOnly);
      return;
    }
    if (action === 'clear-q') { AH.q = ''; updateShellDataOnly(); return; }
    if (action === 'apply-anyway') { applyAnyway(); return; }
    if (action === 'chats-refresh') {
      if (!AH.live) return;
      try {
        if (typeof loadChats === 'function') loadChats();
        if (typeof tgChats === 'function') tgChats();
      } catch (err) { /* ignore */ }
      toast('Обновляю переписку…');
      return;
    }
    if (action === 'analytics' || action === 'offers' || action === 'skipped-sheet') {
      if (typeof ACT === 'undefined') return;
      const fn = action === 'analytics' ? ACT.report : action === 'offers' ? ACT.offers : ACT['cut-list'];
      if (typeof fn === 'function') fn(); else toast('Доступно в живом режиме');
      return;
    }
  }
  function onDocInput(e) {
    if (e.target && e.target.id === 'ahQ') {
      AH.q = e.target.value;
      AH.limit = 60;
      const body = document.getElementById('ahBody');
      const oldList = document.getElementById('ahList');
      if (oldList) {
        // сохраним фокус: перерисуем только список и кнопки, не трогая поле
        const temp = document.createElement('div');
        temp.innerHTML = feedHtml();
        const newList = temp.querySelector('#ahList');
        oldList.innerHTML = newList ? newList.innerHTML : '';
        const moreOld = body.querySelector('.ah-more');
        const moreNew = temp.querySelector('.ah-more');
        if (moreOld) moreOld.remove();
        if (moreNew) body.appendChild(moreNew);
      }
    }
  }

  function attach() {
    AH.installed = true;
    document.addEventListener('click', onDocClick);
    document.addEventListener('input', onDocInput);
    try { if (typeof ACT !== 'undefined') ACT.archive = openArchiveView; } catch (e) { /* ignore */ }
    try { if (typeof ACT !== 'undefined') ACT.stats = () => { AH.view = 'feed'; if (typeof window.show === 'function') window.show('stats'); }; } catch (e) { /* ignore */ }
    window.renderStats = renderStats;
    // обёртка show: гарантируем отрисовку нового экрана при каждом входе
    if (typeof window.show === 'function' && !window.show.__ahWrapped) {
      const prev = window.show;
      const wrapped = function (v) {
        const res = prev.apply(this, arguments);
        if (v === 'stats') {
          if (AH.pendingArchive) { AH.view = 'archive'; AH.archiveIndex = -1; AH.pendingArchive = false; }
          renderStats();
          if (!AH.data && !AH.loading) loadData(false);
          else if (AH.data && !AH.loading) loadData(true, true);
        }
        return res;
      };
      wrapped.__ahWrapped = true;
      window.show = wrapped;
    }
    renderStats();
    if (!AH.data) loadData(false);
  }
  function init() {
    AH.data = null;
    attach();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { if (!AH.data) { renderStats(); loadData(false); } });
    if (typeof liveReady !== 'undefined' && liveReady && liveReady.then) {
      liveReady.then(() => { /* live.js завершит инициализацию и пришлёт cj:live-ready */ }).catch(() => {});
    }
    window.addEventListener('cj:live-ready', () => {
      try { if (typeof ACT !== 'undefined') ACT.archive = openArchiveView; } catch (e) { /* ignore */ }
      window.renderStats = renderStats;
      if (typeof window.show === 'function' && !window.show.__ahWrapped) {
        const prev = window.show;
        const wrapped = function (v) {
          const res = prev.apply(this, arguments);
          if (v === 'stats') {
            if (AH.pendingArchive) { AH.view = 'archive'; AH.archiveIndex = -1; AH.pendingArchive = false; }
            renderStats();
            loadData(true, true);
          }
          return res;
        };
        wrapped.__ahWrapped = true;
        window.show = wrapped;
      }
      renderStats();
      loadData(true);
    });
    window.CJAppsHub = { refresh: () => loadData(true), openArchive: openArchiveView, render: renderStats };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
