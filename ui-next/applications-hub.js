'use strict';
/* CrossJob-AI · «Отклики».
   Работает с /api/applications/hub: счётчики за неделю / месяц / всё время
   (totals — одна шкала на весь экран, H5), лента откликов с полосой дней
   (C1 — вместо отдельного архива), шторка отклика с этапом, оценкой и
   собеседованием (C7, H2). Без сервера — «Нет связи · Повторить» (C8),
   без демо-данных. Переписка hh/Telegram — из live.js. */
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
  // ключ чипа → ключ счётчика в totals
  const STATUS_FILTERS = [
    ['all', 'Все', 'sent'], ['sent', 'Ждут ответа', 'waiting'], ['replied', 'Ответили', 'replied'],
    ['invited', 'Приглашения', 'invited'], ['rejected', 'Отказы', 'rejected'], ['skipped', 'Отсеяно ИИ', 'skipped']
  ];
  const PERIODS = [['week', 'Неделя', 7], ['month', 'Месяц', 30], ['all', 'Всё время', 0]];
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const POLL_MS = 45000;

  const AH = {
    live: false,
    error: '',
    data: null,
    view: 'feed',
    source: 'all',
    status: 'all',
    period: localStorage.getItem('cj.ah.period') || 'week',
    day: null,
    q: '',
    limit: 60,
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


  /* ────────────────────────────── data loading ────────────────────────────── */
  async function fetchHub() {
    const r = await fetch('/api/applications/hub?days=30&feed=' + AH.feed, { headers: { Accept: 'application/json' } });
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
      repeatCompanies();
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
  function sourceOrder() {
    return (AH.data && AH.data.source_order) || KNOWN_SOURCES;
  }
  // L4: «уже откликались» — в эту компанию уходил и другой отклик
  function repeatCompanies() {
    const count = {};
    (AH.data.applications || []).forEach(e => {
      const k = String(e.company || '').trim().toLowerCase();
      if (k) count[k] = (count[k] || 0) + 1;
    });
    AH.repeat = count;
  }
  function periodStart() {
    const days = (PERIODS.find(p => p[0] === AH.period) || PERIODS[0])[2];
    if (!days) return null;
    const now = new Date();
    return localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)));
  }
  function inPeriod(e) {
    const key = localDateKey(new Date(e.applied_at));
    if (AH.day) return key === AH.day;
    const start = periodStart();
    return !start || key >= start;
  }
  function totals(source) {
    const t = ((AH.data && AH.data.totals) || {})[AH.period] || {};
    return t[source || AH.source] || { sent: 0, waiting: 0, replied: 0, invited: 0, rejected: 0, skipped: 0 };
  }
  function matchStatus(e, status) {
    const o = outcomeOf(e).key;
    if (status === 'sent') return o === 'sent';
    if (status === 'replied') return o === 'replied' || o === 'test';
    if (status === 'invited') return o === 'invitation' || o === 'offer';
    if (status === 'rejected') return o === 'rejected';
    return true;
  }
  function feedEntries() {
    if (!AH.data) return [];
    let list = AH.status === 'skipped' ? (AH.data.skipped_recent || []) : (AH.data.applications || []);
    list = list.filter(inPeriod);
    if (AH.source !== 'all') list = list.filter(e => e.source === AH.source);
    if (AH.status !== 'all' && AH.status !== 'skipped') list = list.filter(e => matchStatus(e, AH.status));
    const qv = AH.q.trim().toLowerCase();
    if (qv) list = list.filter(e => (e.title + ' ' + e.company + ' ' + (e.gaps || []).join(' ')).toLowerCase().includes(qv));
    return list;
  }
  // Счётчики чипов: за период — с сервера (точные), за выбранный день —
  // по ленте (в ней все отклики последних 30 дней).
  function statusCounts() {
    if (!AH.day) {
      const t = totals();
      const out = {};
      STATUS_FILTERS.forEach(f => { out[f[0]] = t[f[2]] || 0; });
      return out;
    }
    const pick = list => (list || []).filter(e => inPeriod(e) && (AH.source === 'all' || e.source === AH.source));
    const sent = pick(AH.data.applications);
    const out = { all: sent.length, skipped: pick(AH.data.skipped_recent).length };
    ['sent', 'replied', 'invited', 'rejected'].forEach(k => { out[k] = sent.filter(e => matchStatus(e, k)).length; });
    return out;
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
  function updatedText() {
    const at = AH.data && AH.data.generated_at ? new Date(AH.data.generated_at) : null;
    return at && !isNaN(at) ? 'обновлено ' + String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0') : '';
  }
  // C1: полоса дней с мини-столбиками; нажатие на день фильтрует ленту
  function dayStripHtml() {
    if (AH.period === 'all') return '';
    const daily = ((AH.data && AH.data.daily) || []).slice(AH.period === 'week' ? -7 : -30);
    const val = d => AH.source === 'all' ? Number(d.applied) || 0 : Number(((d.by_source || {})[AH.source] || {}).applied) || 0;
    const max = Math.max(1, ...daily.map(val));
    return '<div class="ah-days' + (AH.period === 'month' ? ' month' : '') + '" role="group" aria-label="Дни">' + daily.map((d, i) => {
      const v = val(d);
      const on = AH.day === d.date;
      const hgt = v ? Math.max(12, Math.round(v / max * 100)) : 5;
      return '<button type="button" class="ah-bar' + (d.is_today ? ' today' : '') + (v ? '' : ' empty') + (on ? ' on' : '') + '" data-ah-day="' + esc(d.date) + '" aria-pressed="' + on + '" style="--h:' + hgt + '%;--i:' + i + '" title="' + esc(d.label) + ': ' + v + '">' +
        (v ? '<b>' + v + '</b>' : '') + '<i></i><small>' + esc(AH.period === 'week' ? d.weekday : (i % 5 === 4 || d.is_today ? d.label.split(' ')[0] : '')) + '</small></button>';
    }).join('') + '</div>';
  }
  // L2: одна строка сводки за выбранный период и площадку
  function summaryHtml() {
    const c = AH.day ? statusCounts() : null;
    const t = c ? { sent: c.all, invited: c.invited, rejected: c.rejected, replied: c.replied } : totals();
    const rate = t.sent ? Math.round(t.invited / t.sent * 1000) / 10 : 0;
    const dayLabel = AH.day ? ((AH.data.daily || []).find(d => d.date === AH.day) || {}).label : '';
    return '<div class="ah-sum">' +
      '<b class="mono">' + num(t.sent) + '</b> ' + plural(t.sent, 'отклик', 'отклика', 'откликов').replace(/^\d+ /, '') +
      '<i>·</i><b class="mono">' + num(t.invited) + '</b> ' + plural(t.invited, 'приглашение', 'приглашения', 'приглашений').replace(/^\d+ /, '') +
      '<i>·</i><b class="mono">' + String(rate).replace('.', ',') + '%</b> в приглашение' +
      (dayLabel ? '<button type="button" class="ah-day-chip" data-ah-action="clear-day">' + esc(dayLabel) + ' ' + icon('close', 11) + '</button>' : '') +
      '</div>' + dayStripHtml();
  }
  function platformStripHtml() {
    if (AH.view === 'chats') return '';
    const t = ((AH.data && AH.data.totals) || {})[AH.period] || {};
    const has = id => (t[id] || {}).sent || (t[id] || {}).skipped;
    const ids = sourceOrder().filter(id => KNOWN_SOURCES.indexOf(id) < 7 || has(id))
      .concat(Object.keys(t).filter(id => id !== 'all' && !sourceOrder().includes(id) && has(id)));
    const btn = (id, label, ic) => '<button type="button" class="ah-plat' + (AH.source === id ? ' on' : '') + '" data-ah-source="' + esc(id) + '" role="tab" aria-selected="' + (AH.source === id) + '">' +
      ic + '<span>' + esc(label) + '</span><b class="mono">' + num((t[id] || {}).sent || 0) + '</b></button>';
    return '<div class="ah-platforms" role="tablist" aria-label="Площадки">' +
      btn('all', 'Все площадки', '<span class="ah-plat-all">' + icon('inbox', 15) + '</span>') +
      ids.map(id => btn(id, sourceLabel(id), '<span class="ah-plat-ic">' + brand(id, 17) + '</span>')).join('') + '</div>';
  }
  function shellHtml() {
    const tabs = [['feed', 'Лента', 'list'], ['chats', 'Переписка', 'chat']].map(t =>
      '<button type="button" class="ah-tab' + (AH.view === t[0] ? ' on' : '') + '" data-ah-view="' + t[0] + '" role="tab" aria-selected="' + (AH.view === t[0]) + '">' + icon(t[2], 16) + '<span>' + t[1] + '</span></button>').join('');
    const periods = PERIODS.map(p => '<button type="button" class="' + (AH.period === p[0] ? 'on' : '') + '" data-ah-period="' + p[0] + '" aria-pressed="' + (AH.period === p[0]) + '">' + p[1] + '</button>').join('');
    // C6: одна строка шапки, живой индикатор вместо «Обновить»
    return '<div class="wrap ah">' +
      '<header class="ah-top"><h1>Отклики</h1><span class="ah-live" title="Лента обновляется сама"><i></i><span id="ahUpdated">' + esc(updatedText()) + '</span></span>' +
      '<span class="grow"></span>' +
      '<div class="ah-period" role="group" aria-label="Период" style="--i:' + Math.max(0, PERIODS.findIndex(p => p[0] === AH.period)) + '"><i class="ah-period-thumb"></i>' + periods + '</div>' +
      '<a class="ah-btn ghost sq" href="/api/export/applied-log" download title="Скачать журнал откликов" aria-label="Скачать журнал откликов">' + icon('down', 15) + '</a>' +
      '</header>' +
      '<div id="ahSum">' + (AH.view === 'feed' ? summaryHtml() : '') + '</div>' +
      '<nav class="ah-tabs" role="tablist" aria-label="Разделы откликов">' + tabs + '</nav>' +
      '<div id="ahPlat">' + platformStripHtml() + '</div>' +
      '<div id="ahBody" class="ah-body">' + bodyHtml() + '</div>' +
      '</div>';
  }
  function bodyHtml() {
    return AH.view === 'chats' ? chatsHtml() : feedHtml();
  }
  function feedHtml() {
    const counts = statusCounts();
    const list = feedEntries();
    const shown = list.slice(0, AH.limit);
    const chips = STATUS_FILTERS.map(f => '<button type="button" class="ah-chip' + (AH.status === f[0] ? ' on' : '') + '" data-ah-status="' + f[0] + '" aria-pressed="' + (AH.status === f[0]) + '">' + f[1] + ' <span class="mono">' + num(counts[f[0]] || 0) + '</span></button>').join('');
    let listHtml = '';
    if (!shown.length) {
      const period = AH.day ? 'в этот день' : AH.period === 'week' ? 'за неделю' : AH.period === 'month' ? 'за месяц' : '';
      listHtml = '<div class="ah-empty"><span class="ah-empty-art">' + icon('inbox', 34) + '</span><b>' + (AH.status === 'skipped' ? 'Ничего не отсеяно ' + period : 'Здесь пока пусто') + '</b>' +
        '<p>' + (AH.period !== 'all' && !AH.q ? 'Откликов ' + period + ' с такими условиями нет. <button type="button" class="ah-link" data-ah-period="all">Показать за всё время</button>' : AH.source !== 'all' ? 'На площадке ' + esc(sourceLabel(AH.source)) + ' подходящих записей нет.' : 'Отклики появятся здесь, как только агент начнёт отправлять заявки.') + '</p></div>';
    } else {
      let lastDay = null;
      listHtml = shown.map((e, idx) => {
        const dk = localDateKey(new Date(e.applied_at));
        const sep = dk !== lastDay ? '<div class="ah-day-sep"><span>' + esc(fmtDate(e.applied_at, false)) + '</span><i></i><small class="mono">' + esc(new Date(e.applied_at).getFullYear()) + '</small></div>' : '';
        lastDay = dk;
        return sep + cardHtml(e, idx);
      }).join('');
    }
    // C2: за «всё время» догружаем старые отклики с сервера
    const loaded = (AH.data && AH.data.applications || []).length;
    const older = AH.live && AH.period === 'all' && AH.status !== 'skipped' && loaded >= AH.feed && totals('all').sent > loaded;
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
    const again = o.key !== 'skipped' && ((AH.repeat || {})[String(e.company || '').trim().toLowerCase()] || 0) > 1 ? '<span class="ah-tag">уже откликались</span>' : '';
    const verdict = e.feedback && e.feedback.verdict ? '<span class="ah-tag ' + (e.feedback.verdict === 'should_skip' ? 'bad' : 'good') + '">' + (e.feedback.verdict === 'should_skip' ? 'лишний' : 'стоило') + '</span>' : '';
    return '<button type="button" class="ah-card ah-out-' + o.cls + '" data-ah-app="' + esc(e.source + ':' + e.external_id) + '" style="--d:' + Math.min(idx, 10) * 28 + 'ms">' +
      '<span class="ah-card-logo">' + logo + '</span>' +
      '<span class="ah-card-main"><b class="ah-card-title">' + esc(e.title || 'Вакансия') + '</b>' +
      '<span class="ah-card-sub"><span class="ah-card-co">' + esc(e.company || 'Компания не указана') + '</span>' + (sal ? '<span class="ah-card-sal mono">' + esc(sal) + '</span>' : '') + '</span>' +
      gap + '</span>' +
      '<span class="ah-card-side"><span class="ah-card-plat">' + brand(e.source, 14) + '<span>' + esc(sourceLabel(e.source)) + '</span></span>' +
      '<span class="ah-card-date">' + esc(fmtDate(e.applied_at, true)) + '</span></span>' +
      '<span class="ah-card-foot"><span class="ah-stamp ah-stamp-' + o.cls + '">' + esc(o.label) + '</span>' + again + verdict + score + '</span>' +
      '</button>';
  }

  /* ────────────────────────────── chats view ────────────────────────────── */
  function chatsHtml() {
    // C5: в переписке только переписка — аналитика, офферы и отсеянное ушли
    return '<div class="ah-chats"><div class="ah-chat-card">' +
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


  /* ────────────────────────────── detail ────────────────────────────── */
  function findEntry(source, externalId) {
    if (!AH.data) return null;
    const lists = [AH.data.applications || [], AH.data.archive_entries || [], AH.data.skipped_recent || []];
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
  function detailBody(entry) {
    const o = outcomeOf(entry);
    const sal = fmtSalary(entry.salary);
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
      '</div>' : '';
    const statusOnSite = entry.last_known_state ? '<div class="ah-d-note"><span>Статус на площадке</span><b>' + esc(entry.last_known_state) + '</b></div>' : '';
    const gaps = (entry.gaps || []).length ? '<div class="ah-d-section"><span class="ah-cap">' + (isSkipped ? 'ПОЧЕМУ ОТСЕЯНО' : 'ЗАМЕТКИ ИИ') + '</span><ul class="ah-gaps">' + entry.gaps.slice(0, 6).map(g => '<li>' + esc(g) + '</li>').join('') + '</ul></div>' : '';
    const letter = entry.cover_letter ? '<details class="ah-d-letter"><summary>' + icon('paper', 14) + ' Сопроводительное письмо</summary><p>' + esc(entry.cover_letter) + '</p></details>' : '';
    const skippedAction = isSkipped && !entry.apply_anyway
      ? '<button type="button" class="ah-btn outline w" data-ah-action="apply-anyway">' + icon('send', 15) + ' Откликнуться всё равно</button>' : '';
    return '<div class="ah-d-hero ah-d-hero-' + o.cls + '"><span class="ah-stamp ah-stamp-' + o.cls + '">' + esc(o.label) + '</span>' +
      '<div class="ah-d-hero-meta"><span class="ah-d-plat">' + brand(entry.source, 16) + esc(sourceLabel(entry.source)) + '</span><span>' + esc(fmtDate(entry.applied_at, true)) + '</span>' +
      (sal ? '<span class="mono">' + esc(sal) + '</span>' : '') + (entry.score != null ? '<span>совпадение ' + scoreText(entry.score) + '</span>' : '') + '</div></div>' +
      (entry.link ? '<a class="ah-btn primary w" href="' + esc(entry.link) + '" target="_blank" rel="noopener noreferrer">' + icon('up', 15) + ' Открыть вакансию</a>' : '') +
      stage + interview + statusOnSite + fb + gaps + letter + skippedAction;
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
    if (box && AH.openEntry) box.innerHTML = detailBody(AH.openEntry);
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
      updateShellDataOnly();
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
      updateShellDataOnly();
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
    if (!AH.data) {
      box.innerHTML = AH.error ? shellOffline() : shellLoading();
      if (!AH.error) loadData(false);
      return;
    }
    const top = box.scrollTop;
    box.innerHTML = shellHtml();
    box.scrollTop = top;
    if (AH.view === 'chats') initChats();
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
  // Главная «Архив» и «Отклики» ведут сюда — архив стал полосой дней (C1)
  function openFeed() {
    AH.view = 'feed';
    if (typeof window.show === 'function') window.show('stats');
  }
  function setView(view) {
    AH.view = view;
    renderStats();
    const stats = document.getElementById('stats');
    if (stats) stats.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' });
  }
  function updateShellDataOnly() {
    if (!AH.data) return;
    const box = document.getElementById('stats');
    if (!box || !box.querySelector('.ah')) return;
    const set = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
    set('ahSum', AH.view === 'feed' ? summaryHtml() : '');
    set('ahPlat', platformStripHtml());
    set('ahUpdated', esc(updatedText()));
    set('ahBody', bodyHtml());
    if (AH.view === 'chats') initChats();
    const per = box.querySelector('.ah-period');
    if (per) {
      per.style.setProperty('--i', Math.max(0, PERIODS.findIndex(p => p[0] === AH.period)));
      $$('button', per).forEach(b => { const on = b.dataset.ahPeriod === AH.period; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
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

  function toastAct(msg, act) {
    if (typeof window.toast === 'function') { try { window.toast(msg, act); return; } catch (e) { /* ignore */ } }
    toast(msg);
  }

  /* ────────────────────────────── events ────────────────────────────── */
  function onDocClick(e) {
    const target = e.target;
    if (!target || !target.closest) return;
    const appEl = target.closest('[data-ah-app]');
    if (appEl && !target.closest('.ov')) {
      const key = appEl.dataset.ahApp || '';
      const idx = key.indexOf(':');
      const entry = findEntry(key.slice(0, idx), key.slice(idx + 1));
      if (entry) { e.preventDefault(); openDetail(entry); }
      return;
    }
    const pick = (sel, fn) => { const n = target.closest(sel); if (n) { fn(n); return true; } return false; };
    if (pick('[data-ah-source]', n => { AH.source = n.dataset.ahSource; AH.limit = 60; updateShellDataOnly(); })) return;
    if (pick('[data-ah-status]', n => { AH.status = n.dataset.ahStatus; AH.limit = 60; updateShellDataOnly(); })) return;
    if (pick('[data-ah-period]', n => { AH.period = n.dataset.ahPeriod; AH.day = null; AH.limit = 60; localStorage.setItem('cj.ah.period', AH.period); updateShellDataOnly(); })) return;
    if (pick('[data-ah-day]', n => { AH.day = AH.day === n.dataset.ahDay ? null : n.dataset.ahDay; AH.limit = 60; updateShellDataOnly(); })) return;
    if (pick('[data-ah-view]', n => setView(n.dataset.ahView))) return;
    if (pick('[data-ah-stage]', n => setStage(n.dataset.ahStage))) return;
    if (pick('[data-ah-fb]', n => setFeedback(n.dataset.ahFb))) return;
    const actEl = target.closest('[data-ah-action]');
    if (!actEl) return;
    const action = actEl.dataset.ahAction;
    if (action === 'retry') { AH.error = ''; renderStats(); return; }
    if (action === 'more') { AH.limit += 60; updateShellDataOnly(); return; }
    if (action === 'older') { AH.feed += 400; AH.limit += 60; loadData(true).then(updateShellDataOnly); return; }
    if (action === 'clear-q') { AH.q = ''; updateShellDataOnly(); return; }
    if (action === 'clear-day') { AH.day = null; updateShellDataOnly(); return; }
    if (action === 'apply-anyway') { applyAnyway(); return; }
    if (action === 'ics') { downloadIcs(); return; }
    if (action === 'prep') { prep(actEl); return; }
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

  // C6: лента обновляется сама, пока экран открыт и человек ничего не вводит
  function poll() {
    const stats = document.getElementById('stats');
    if (!stats || stats.hidden || document.hidden || AH.loading || AH.openEntry) return;
    if (document.activeElement && stats.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    loadData(true).then(changed => { if (changed) updateShellDataOnly(); else if (AH.data) { const n = document.getElementById('ahUpdated'); if (n) n.textContent = updatedText(); } });
  }
  function wrapShow() {
    if (typeof window.show !== 'function' || window.show.__ahWrapped) return;
    const prev = window.show;
    const wrapped = function (v) {
      const res = prev.apply(this, arguments);
      if (v === 'stats') { renderStats(); if (AH.data) loadData(true).then(changed => { if (changed) updateShellDataOnly(); }); }
      return res;
    };
    wrapped.__ahWrapped = true;
    window.show = wrapped;
  }
  function bindActs() {
    try { if (typeof ACT !== 'undefined') { ACT.archive = openFeed; ACT.stats = openFeed; } } catch (e) { /* ignore */ }
    window.renderStats = renderStats;
    wrapShow();
  }
  function init() {
    document.addEventListener('click', onDocClick);
    document.addEventListener('input', onDocInput);
    bindActs();
    window.addEventListener('cj:live-ready', () => { bindActs(); loadData(false); });
    setInterval(poll, POLL_MS);
    renderStats();
    window.CJAppsHub = { refresh: () => loadData(false), openArchive: openFeed, render: renderStats };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
