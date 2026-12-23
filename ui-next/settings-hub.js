'use strict';
/* CrossJob-AI · Settings Hub
   Реальный раздел «Настройки»: читает и пишет work_preferences.yaml,
   hh/schedule.json, Telegram-настройки, профили и лимиты через API.
   Каждое изменение сохраняется автоматически; внизу страницы никакой
   панели нет. Интерфейс — тёмный graphite, коралловый акцент, Inter +
   JetBrains Mono, официальные значки площадок. */

(function () {
  if (window.__crossjobSettingsHub) return;
  window.__crossjobSettingsHub = true;

  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAB_KEY = 'cj-settings-hub-tab';

  /* ────────────────────────────── иконки ────────────────────────────── */
  const SH_ICONS = {
    user: '<circle class="sh-duo" cx="12" cy="8.5" r="3.8"/><path d="M4.8 20c.9-3.7 3.7-5.6 7.2-5.6s6.3 1.9 7.2 5.6"/>',
    ai: '<path class="sh-duo" d="M10.8 3.4 12.5 8l4.6 1.7-4.6 1.7-1.7 4.6L9.1 11.4 4.5 9.7 9.1 8Z"/><circle cx="18.3" cy="17" r="1.6"/><circle cx="5.7" cy="18" r="1.4"/><path d="M14.3 14.7 16.8 16M8.8 16.4 6.9 17.4"/>',
    key: '<circle class="sh-duo" cx="8" cy="8.2" r="4.1"/><path d="m11.1 11.3 8.4 8.4m-3.2-3.2 2.4-2.4m-4.3.1 2.1-2.1"/>',
    shield: '<path class="sh-duo" d="M12 3.2 19 5.8v5.4c0 4.4-2.9 7.8-7 9.6-4.1-1.8-7-5.2-7-9.6V5.8Z"/><path d="m8.8 12 2.2 2.2 4.4-4.6"/>',
    tag: '<path class="sh-duo" d="M4 5.4V11l8.2 8.2a1.8 1.8 0 0 0 2.6 0l4.4-4.4a1.8 1.8 0 0 0 0-2.6L11 4H5.4A1.4 1.4 0 0 0 4 5.4Z"/><circle cx="7.6" cy="7.6" r="1.2"/><path d="m15.6 11.4-4.4 4.4"/>',
    wallet: '<rect class="sh-duo" x="3.2" y="6" width="17.6" height="13" rx="3"/><path d="M3.5 9.8h17M15.6 12.4h5.2v3.2h-5.2a1.6 1.6 0 0 1 0-3.2Z"/>',
    geo: '<path class="sh-duo" d="M12 21s6.2-5.7 6.2-10.6A6.2 6.2 0 0 0 5.8 10.4C5.8 15.3 12 21 12 21Z"/><circle cx="12" cy="10.4" r="2.3"/><path d="M4 6.2c3.2-3.5 11.6-3.5 15.8.2"/>',
    briefcase: '<rect class="sh-duo" x="3.2" y="7.2" width="17.6" height="12.6" rx="2.8"/><path d="M9 7.2V5.6a1.8 1.8 0 0 1 1.8-1.8h2.4A1.8 1.8 0 0 1 15 5.6v1.6M3.5 12.2h17m-8.5 0V15"/>',
    resume: '<rect class="sh-duo" x="4" y="3.2" width="16" height="17.6" rx="2.6"/><path d="M8 8.2h8M8 12h8M8 15.8h5"/>',
    calendar: '<rect class="sh-duo" x="3.5" y="4.6" width="17" height="15.9" rx="2.8"/><path d="M7.5 2.8v3.4M16.5 2.8v3.4M3.8 9.2h16.4M8 13l1.5 1.5L8 16M12.5 13v4m0-4-1.6 1.6m1.6-1.6L14 14.6"/>',
    stop: '<path class="sh-duo" d="M3.2 5.2h17.6l-6.8 7.5v5.5l-4 1.9v-7.4Z"/><path d="m15.7 12.7 4.1 4.1m0-4.1-4.1 4.1"/>',
    letter: '<path class="sh-duo" d="M20.2 3.8c-6.6.5-11.8 2.5-14 6.6-1.7 3.2-.7 6.6 1.7 8.5 2.5-2.3 4.2-4.8 5.2-7.2 1.2 2.5.5 5.7-2 9 3.5.3 6.8-1.7 8-5.2 1.4-4.1 1.2-8.5 1.1-11.7Z"/><path d="M4.6 20.4c2.2-3.4 5.8-7.4 9.2-10.4"/>',
    bolt: '<circle class="sh-duo" cx="12" cy="12" r="8.8"/><path d="m12.9 6.3-3.8 6.3h3.1l-.8 5.1 4.2-6.5h-3.2Z"/>',
    speedometer: '<path class="sh-duo" d="M4.2 17.2a8.8 8.8 0 1 1 15.6 0Z"/><path d="M4.2 17.2a8.8 8.8 0 1 1 15.6 0M12 13.5l3.8-3.8"/><circle cx="12" cy="13.5" r="1.3" fill="currentColor" stroke="none"/>',
    channels: '<path class="sh-duo" d="M4 10.2v3.6c0 1 .8 1.8 1.8 1.8H8l2.4 4.4c.4.7 1.5.5 1.6-.3l.4-3.8 7.2 2.3c.8.2 1.6-.4 1.6-1.2V6c0-.8-.8-1.4-1.6-1.2L8 9H5.8C4.8 9 4 9.7 4 10.2Z"/><path d="M7.8 9.3v6m11.7-5.4h1.2m-1.8 3.2h1.5"/>',
    code: '<path class="sh-duo" d="M8.2 8.2 4.5 12l3.7 3.8M15.8 8.2 19.5 12l-3.7 3.8"/><path d="M13.6 5.5l-3.2 13"/>',
    braces: '<path class="sh-duo" d="M9.6 4.6c-2.3 0-3.2 1.1-3.2 3.2v1.8c0 1.4-.7 2.2-2.1 2.4 1.4.2 2.1 1 2.1 2.4v1.8c0 2.1.9 3.2 3.2 3.2h1.6v-2H9.6c-.7 0-1-.5-1-1.2v-1.8c0-1.3-.5-2.2-1.6-2.6 1.1-.4 1.6-1.3 1.6-2.6V7.8c0-.7.3-1.2 1-1.2h1.6v-2Zm4.8 0v2h1.6c.7 0 1 .5 1 1.2v1.8c0 1.3.5 2.2 1.6 2.6-1.1.4-1.6 1.3-1.6 2.6v1.8c0 .7-.3 1.2-1 1.2h-1.6v2h1.6c2.3 0 3.2-1.1 3.2-3.2v-1.8c0-1.4.7-2.2 2.1-2.4-1.4-.2-2.1-1-2.1-2.4V7.8c0-2.1-.9-3.2-3.2-3.2Z"/>',
    sliders: '<path class="sh-duo" d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="2" fill="#13151B"/><circle cx="15" cy="12" r="2" fill="#13151B"/><circle cx="10" cy="17" r="2" fill="#13151B"/>',
    filter: '<path class="sh-duo" d="M3.8 5h16.4l-6.2 7v5.2l-4 1.8V12Z"/>',
    chat: '<path class="sh-duo" d="M20 11.5a7.5 7.5 0 0 1-10.9 6.6L4.6 19.5l1.5-3.8A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8.5 10.5h7m-7 3h4.5"/>',
    layers: '<path class="sh-duo" d="m12 3.5 8.5 4.4L12 12.3 3.5 7.9Z"/><path d="m4.5 11.5 7.5 3.9 7.5-3.9M4.5 15.5l7.5 3.9 7.5-3.9"/>',
    clock: '<circle class="sh-duo" cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.1 1.8"/>',
    loop: '<path class="sh-duo" d="M17.5 4.5 21 8l-3.5 3.5"/><path d="M3 11V9.5A2.5 2.5 0 0 1 5.5 7H21M6.5 19.5 3 16l3.5-3.5"/><path d="M21 13v1.5a2.5 2.5 0 0 1-2.5 2.5H3"/>',
    save: '<path class="sh-duo" d="M5 4.5h11.5L19.5 8v11.5H5Z"/><path d="M8 4.5v5h7v-5M8 19.5v-6h8v6"/>',
    trash: '<path class="sh-duo" d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path class="sh-duo" d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
    monitor: '<rect class="sh-duo" x="3" y="4.5" width="18" height="12" rx="2.4"/><path d="M8 20h8M12 16.5V20"/>',
    check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>'
  };
  const SH_UI = {
    search: '<circle cx="11" cy="11" r="6.4"/><path d="m20 20-4.3-4.3"/>',
    chev: '<path d="m7 9.5 5 5 5-5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>',
    copy: '<rect x="8" y="8" width="11" height="11" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    save: '<path d="M5 12.5 9.5 17 19 7.5"/>',
    trash: '<path d="M5 7h14M9.5 7V5h5v2M7.5 7l.9 12h7.2l.9-12"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
    up: '<path d="m6 14 6-6 6 6"/>',
    down: '<path d="m6 10 6 6 6-6"/>',
    play: '<path d="M8 5v14l11-7z"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    send: '<path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="m10 13 4.5-4.5"/>',
    logout: '<path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10"/><path d="m15 8 4 4-4 4M19 12H9"/>'
  };
  function shIcon(name, size, cls) {
    const s = size || 20;
    return '<svg class="sh-svg ' + (cls || '') + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (SH_ICONS[name] || SH_ICONS.sliders) + '</svg>';
  }
  function shUI(name, size) {
    const s = size || 16;
    return '<svg class="sh-svg" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (SH_UI[name] || '') + '</svg>';
  }

  /* ────────────────────────────── константы ────────────────────────────── */
  const TABS = [
    { key: 'general', label: 'Общие', accent: '#6366F1' },
    { key: 'hh', label: 'hh.ru', accent: '#EF4444' },
    { key: 'telegram', label: 'Telegram', accent: '#0EA5E9' },
    { key: 'habr', label: 'Хабр', accent: '#38BDF8' },
    { key: 'linkedin', label: 'LinkedIn', accent: '#0A66C2' },
    { key: 'avito', label: 'Авито', accent: '#10B981' },
    { key: 'geekjob', label: 'GeekJob', accent: '#65B762' },
    { key: 'getmatch', label: 'GetMatch', accent: '#8B5CF6' }
  ];
  const GENERAL_SECTIONS = [
    { key: 'ai', label: 'ИИ и отклики', icon: 'ai', hint: 'Провайдеры ИИ, круглосуточный режим и лимиты площадок' },
    { key: 'filters', label: 'Отбор вакансий', icon: 'filter', hint: 'Формат, запросы, оценка ИИ и сопроводительные письма' },
    { key: 'app', label: 'Приложение', icon: 'sliders', hint: 'Тема оформления' }
  ];
  const GENERAL_SECTION_KEY = 'cj-settings-general-section';
  const TAB_LABEL = Object.fromEntries(TABS.map(t => [t.key, t.label]));
  const TAB_ACCENT = Object.fromEntries(TABS.map(t => [t.key, t.accent]));
  const PROVIDERS = [
    { id: 'gemini', name: 'Gemini', logo: 'brands/gemini.svg', hint: 'Google AI Studio' },
    { id: 'claude', name: 'Anthropic', logo: 'brands/claude.svg', hint: 'Claude' },
    { id: 'deepseek', name: 'DeepSeek', logo: 'brands/deepseek.svg', hint: 'DeepSeek' },
    { id: 'groq', name: 'Groq', logo: 'brands/groq.svg', hint: 'быстрый, бесплатный тариф' },
    { id: 'openai', name: 'OpenAI', logo: 'brands/openai-white.svg', hint: 'ChatGPT' }
  ];
  const PROVIDER_LABEL = Object.fromEntries(PROVIDERS.map(p => [p.id, p.name]));
  const PLATFORM_LABEL = {
    headhunter: 'hh.ru', hh: 'hh.ru', telegram: 'Telegram', habr_career: 'Хабр Карьера',
    habr: 'Хабр Карьера', linkedin: 'LinkedIn', avito: 'Авито',
    geekjob: 'GeekJob', getmatch: 'GetMatch', direct: 'Компании', sites: 'Сайты'
  };
  const LEVELS = [['intern', 'Стажёр'], ['junior', 'Junior'], ['middle', 'Middle'], ['senior', 'Senior'], ['lead', 'Lead']];
  const EMPLOYMENT = [['full', 'Полная'], ['part', 'Частичная'], ['project', 'Проект'], ['internship', 'Стажировка']];
  const FORMATS = [['remote', 'Удалённо'], ['hybrid', 'Гибрид'], ['onsite', 'Офис']];
  const HH_SCHEDULE = [['', 'Любой график'], ['fullDay', 'Полный день'], ['shift', 'Сменный'], ['flexible', 'Гибкий'], ['remote', 'Удалённый'], ['flyInFlyOut', 'Вахта']];
  const HH_ORDER = [['', 'По соответствию'], ['publication_time', 'Сначала новые'], ['salary_desc', 'Зарплата по убыванию'], ['salary_asc', 'Зарплата по возрастанию'], ['distance', 'По расстоянию']];
  const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const CHANNEL_OK = /^[A-Za-z0-9_]{5,32}$/;

  // Формат, уровень, занятость, свежесть и «только с зарплатой» — только в Общих:
  // своих копий у площадок нет (filters.py переводит общие для каждого сайта).
  const PLATFORM_EDITABLE = {
    habr_career: ['search_positions', 'specialization_ids', 'skill_ids', 'location_ids', 'company_ids', 'salary_min', 'salary_currency'],
    linkedin: ['search_positions', 'locations', 'company_ids', 'sort_by'],
    avito: ['search_positions', 'qualification', 'employment_type', 'schedule', 'tags', 'salary_min', 'salary_max'],
    geekjob: ['search_positions', 'search_tags', 'relocate', 'exclude_agencies', 'min_salary', 'sort'],
    getmatch: ['search_positions', 'specializations', 'salary']
  };

  /* ────────────────────────────── state ────────────────────────────── */
  const HUB = {
    snap: null,
    status: null,
    catalogs: { habr: [], geekjob: [], getmatch: [] },
    funnel: null,
    hhCounts: null,
    hhCountsBusy: false,
    queue: {},
    pending: new Set(),
    ui: {
      tab: localStorage.getItem(TAB_KEY) || 'general',
      generalSection: localStorage.getItem(GENERAL_SECTION_KEY) || 'ai',
      keysOpen: false,
      paletteOpen: false,
      paletteSel: 0,
      drawer: null,
      drawerDraft: null,
      modal: null,
      modalDraft: null,
      login: null,
      lastFocus: null,
      saveState: 'saved',
      saving: 0,
      lastError: '',
      toastTimer: 0,
      gate: null,
      tabTimer: 0,
      refreshTimer: 0,
      refreshing: false
    },
    root: null,
    observer: null,
    mounted: false,
    searchIndex: []
  };
  if (!TAB_LABEL[HUB.ui.tab]) HUB.ui.tab = 'general';
  if (!GENERAL_SECTIONS.some(x => x.key === HUB.ui.generalSection)) HUB.ui.generalSection = 'ai';

  /* ────────────────────────────── helpers ────────────────────────────── */
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function h(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function q(sel, scope) { return (scope || document).querySelector(sel); }
  function qa(sel, scope) { return Array.from((scope || document).querySelectorAll(sel)); }
  function getPath(obj, path) { return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
  function setPath(obj, path, value) {
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = value;
  }
  function shNum(n) { return Number(n || 0).toLocaleString('ru-RU'); }
  function pct(value, min, max) { return Math.max(0, Math.min(100, ((Number(value) - min) / (max - min)) * 100)); }
  function curSym(cur) { return cur === 'USD' ? '$' : cur === 'EUR' ? '€' : '₽'; }
  function plural(n, a, b, c) { const m = n % 10, hh = n % 100; return n + ' ' + (m === 1 && hh !== 11 ? a : m >= 2 && m <= 4 && (hh < 12 || hh > 14) ? b : c); }
  function fmtWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function fmtShort(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const diff = (d.getTime() - Date.now()) / 60000;
    if (Math.abs(diff) < 1) return 'сейчас';
    if (diff > 0) {
      if (diff < 60) return 'через ' + Math.round(diff) + ' мин';
      if (diff < 1440) return 'через ' + Math.round(diff / 60) + ' ч';
      return fmtWhen(iso);
    }
    const past = -diff;
    if (past < 60) return Math.round(past) + ' мин назад';
    if (past < 2880) return Math.round(past / 60) + ' ч назад';
    return fmtWhen(iso);
  }
  function statusDotColor(kind) {
    return kind === 'ok' || kind === 'green' ? '#34D399' : kind === 'warn' || kind === 'orange' ? '#F59E0B' : kind === 'err' || kind === 'red' ? '#FF5B52' : '#5B6170';
  }
  function brandIcon(key, size) {
    if (window.CJBrandIcon) {
      const img = window.CJBrandIcon(key, size || 20);
      if (img) return img;
    }
    return shIcon(key === 'general' ? 'sliders' : 'layers', size || 18);
  }
  function providerLogo(p, size) {
    return '<img src="' + p.logo + '" alt="" width="' + (size || 20) + '" height="' + (size || 20) + '" loading="lazy" decoding="async">';
  }
  function toastHub(html, ms) {
    const setEl = document.getElementById('set');
    if (setEl && setEl.hidden && !document.body.classList.contains('sh-active')) return;
    let t = q('#shToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'shToast';
      t.className = 'sh-toast';
      t.setAttribute('role', 'status');
      document.body.append(t);
    }
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(HUB.ui.toastTimer);
    HUB.ui.toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2800);
  }
  function restartClass(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }
  async function api(path, method, body) {
    const opts = { method: method || 'GET' };
    if (body !== undefined) {
      opts.headers = { 'Content-Type': 'application/json' };
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(path, opts);
    let data = null;
    try { data = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) {
      let msg = data && data.detail;
      if (Array.isArray(msg)) msg = msg.map(x => x && (x.msg || JSON.stringify(x))).join('; ');
      if (msg && typeof msg === 'object') msg = JSON.stringify(msg);
      throw new Error(msg || ('Сервер ответил ' + r.status));
    }
    return data;
  }

  /* ────────────────────────────── API save ────────────────────────────── */
  function setSaveState() {
    const el = q('#shHeaderState', HUB.root);
    const dot = q('#shSaveDot', HUB.root);
    if (!el) return;
    const pending = HUB.ui.saving > 0 || Object.keys(HUB.queue).length > 0;
    let text = 'Все изменения сохранены';
    let cls = '';
    if (pending) { text = 'Сохраняю…'; cls = 'dirty'; }
    else if (HUB.ui.lastError) { text = 'Ошибка сохранения'; cls = 'error'; }
    el.textContent = text;
    el.classList.toggle('dirty', cls === 'dirty');
    el.classList.toggle('error', cls === 'error');
    if (dot) {
      dot.style.background = pending ? '#F59E0B' : HUB.ui.lastError ? '#FF5B3A' : '#34D399';
      dot.classList.toggle('sh-pulse-ring', pending);
    }
  }
  function execSave(key, fn) {
    const p = (async () => {
      HUB.ui.saving++;
      setSaveState();
      try {
        const res = await fn();
        HUB.ui.lastError = '';
        return res;
      } catch (e) {
        HUB.ui.lastError = e.message || 'Ошибка';
        toastHub('<b>Не сохранилось</b> — ' + h(e.message || 'Проверьте соединение'));
        scheduleResync();
        throw e;
      } finally {
        HUB.ui.saving = Math.max(0, HUB.ui.saving - 1);
        setSaveState();
      }
    })();
    HUB.pending.add(p);
    p.catch(() => {}).finally(() => HUB.pending.delete(p));
    return p;
  }
  function scheduleSave(key, fn, delay) {
    const q0 = HUB.queue[key] || (HUB.queue[key] = {});
    clearTimeout(q0.timer);
    q0.fn = fn;
    HUB.ui.saveState = 'saving';
    setSaveState();
    const run = () => {
      const cur = HUB.queue[key];
      if (!cur) return;
      clearTimeout(cur.timer);
      delete HUB.queue[key];
      if (cur.fn) execSave(key, cur.fn).catch(() => {});
    };
    if (!delay) run();
    else q0.timer = setTimeout(run, delay);
  }
  async function flushSaves() {
    const jobs = [];
    Object.keys(HUB.queue).forEach(key => {
      const cur = HUB.queue[key];
      clearTimeout(cur.timer);
      delete HUB.queue[key];
      if (cur.fn) jobs.push(execSave(key, cur.fn).catch(() => {}));
    });
    await Promise.all(jobs);
    if (HUB.pending.size) await Promise.allSettled([...HUB.pending]);
  }
  function scheduleResync() {
    clearTimeout(HUB.ui.refreshTimer);
    HUB.ui.refreshTimer = setTimeout(async () => {
      try {
        const [snap, status] = await Promise.all([api('/api/settings/hub'), api('/api/status').catch(() => HUB.status)]);
        HUB.snap = snap;
        if (status) HUB.status = status;
        if (!HUB.ui.drawer && !HUB.ui.modal && !HUB.ui.paletteOpen) {
          renderContent(false);
          updateHeaderData();
          updateSideWidgets();
        }
      } catch (e) { /* остаёмся на текущем состоянии */ }
    }, 700);
  }

  async function saveLLMNow() {
    const llm = HUB.snap.llm;
    const res = await api('/api/settings/llm', 'POST', {
      provider: llm.provider, model: llm.model, mode: llm.mode,
      fallback_enabled: !!llm.fallback_enabled,
      fallback_order: Array.isArray(llm.fallback_order) ? llm.fallback_order : []
    });
    HUB.snap.llm = { ...HUB.snap.llm, ...res };
  }
  async function saveLimitsNow() {
    const l = HUB.snap.limits;
    const total = l.total_daily_application_limit;
    const payload = {
      daily_application_limit: Math.max(1, Number(l.daily_application_limit) || 15),
      linkedin_daily_application_limit: Math.max(1, Number(l.linkedin_daily_application_limit) || 8),
      job_max_applications: Math.max(1, Number(l.job_max_applications) || 50),
      job_min_score: Number(l.job_min_score) || 0,
      job_suitability_score: Number(l.job_suitability_score) || 0,
      cover_letter_style: l.cover_letter_style || 'neutral',
      cover_letter_prompt: l.cover_letter_prompt || '',
      cover_letter_tone: l.cover_letter_tone || 'natural',
      cover_letter_notes: l.cover_letter_notes || '',
      cover_letter_contacts: l.cover_letter_contacts || '',
      cover_letter_mode: l.cover_letter_mode === 'own' ? 'own' : 'ai',
      cover_letter_own: l.cover_letter_own || '',
      selection_rules: l.selection_rules || '',
      continuous_cycle_enabled: !!l.continuous_cycle_enabled,
      continuous_cycle_gap_minutes: Math.max(1, Number(l.continuous_cycle_gap_minutes) || 3),
      application_retention_days: Math.max(0, Number(l.application_retention_days) || 0),
      total_daily_application_limit: total ? Math.max(1, Number(total) || 1) : 0
    };
    if (l.job_min_score > l.job_suitability_score) {
      throw new Error('Минимальный балл не может быть выше балла уверенного совпадения');
    }
    const res = await api('/api/settings/limits', 'POST', payload);
    HUB.snap.limits = { ...HUB.snap.limits, ...res };
  }
  async function saveSearchNow() {
    const s = HUB.snap.search;
    const payload = {
      positions: s.positions || [], locations: s.locations || [],
      company_blacklist: s.company_blacklist || [], title_blacklist: s.title_blacklist || [],
      location_blacklist: s.location_blacklist || [],
      levels: (s.levels || []).filter(x => LEVELS.some(l => l[0] === x)),
      employment_types: (s.employment_types || []).filter(x => EMPLOYMENT.some(l => l[0] === x)),
      remote: !!s.remote, hybrid: !!s.hybrid, onsite: !!s.onsite,
      only_with_salary: !!s.only_with_salary,
      apply_once_at_company: !!s.apply_once_at_company,
      posted_within_days: Number(s.posted_within_days) || 0
    };
    const res = await api('/api/settings/search', 'POST', payload);
    HUB.snap.search = { ...HUB.snap.search, ...res };
  }
  async function saveSourceNow(id) {
    const src = HUB.snap.sources[id] || {};
    const payload = {
      source: id,
      schedule_enabled: !!src.schedule_enabled,
      auto_apply: !!src.auto_apply,
      auto_reply: !!src.auto_reply,
      interval_hours: Number(src.interval_hours) || 2
    };
    if (src.daily_limit_override && src.daily_application_limit != null) payload.daily_application_limit = Number(src.daily_application_limit);
    await api('/api/settings', 'POST', payload);
    refreshStatusSoon();
  }
  async function savePlatformNow(source, values) {
    const p = HUB.snap.platform[source] || {};
    const editable = PLATFORM_EDITABLE[source] || [];
    const out = {};
    if (values) {
      Object.keys(values).forEach(k => { if (editable.includes(k)) out[k] = values[k]; });
    } else {
      editable.forEach(k => { out[k] = p[k]; });
    }
    if (out.salary_min != null) out.salary_min = Math.max(0, Number(out.salary_min) || 0);
    if (out.salary_max != null) out.salary_max = Math.max(0, Number(out.salary_max) || 0);
    if (out.min_salary != null) out.min_salary = Math.max(0, Number(out.min_salary) || 0);
    if (out.salary != null) out.salary = Number(out.salary) || 0;
    if (out.filter_posted_within_days != null) out.filter_posted_within_days = Number(out.filter_posted_within_days) || 0;
    if (source === 'geekjob') out.sort = Number(out.sort) || 0;
    try {
      const res = await api('/api/settings/platform-search/' + source, 'POST', { values: out });
      HUB.snap.platform[source] = { ...HUB.snap.platform[source], ...(res[source] || {}) };
    } catch (e) {
      throw e;
    }
  }
  async function saveHHNow(patch) {
    const res = await api('/api/settings/hh', 'POST', patch || {});
    if (res && res.hh) {
      if (res.hh.schedule) HUB.snap.hh.schedule = res.hh.schedule;
      if (res.hh.today) HUB.snap.hh.today = res.hh.today;
    }
    if (res && res.limits) HUB.snap.limits = { ...HUB.snap.limits, ...res.limits };
  }
  async function saveTelegramNow(patch) {
    const prev = HUB.snap.telegram || {};
    const res = await api('/api/settings/telegram', 'POST', patch || {});
    HUB.snap.telegram = { ...prev, ...res };
  }
  async function saveWatchNow(patch) {
    const res = await api('/api/settings/telegram-watch', 'POST', patch || {});
    const prev = HUB.snap.telegram_watch || {};
    HUB.snap.telegram_watch = { ...prev, ...res };
    if (HUB.snap.telegram) {
      ['auto_message', 'smart_greeting', 'llm_vacancy_filter', 'daily_message_limit', 'active_hours_start', 'active_hours_end', 'message_delay_min_seconds', 'message_delay_max_seconds'].forEach(k => {
        if (k in res) HUB.snap.telegram[k] = res[k];
      });
    }
    refreshStatusSoon();
  }
  async function saveOutreachNow(patch) {
    const res = await api('/api/settings/outreach', 'POST', patch || {});
    const o = HUB.snap.outreach || {};
    ['letter_instructions'].forEach(k => {
      if (res && k in res) o[k] = res[k];
    });
    HUB.snap.outreach = o;
  }

  function saveKeyForPath(path) {
    if (path.startsWith('llm.')) return 'llm';
    if (path.startsWith('limits.')) return 'limits';
    if (path.startsWith('search.')) return 'search';
    if (path.startsWith('platform.')) return 'platform.' + path.split('.')[1];
    if (path.startsWith('hh.')) return 'hh';
    if (path.startsWith('watch.')) return 'watch';
    if (path.startsWith('telegram.')) return 'telegram';
    if (path.startsWith('outreach.')) return 'outreach';
    if (path.startsWith('sources.')) return 'source.' + path.split('.')[1];
    return 'misc';
  }
  function runSaveForKey(path) {
    if (path.startsWith('llm.')) return saveLLMNow();
    if (path.startsWith('limits.')) return saveLimitsNow();
    if (path.startsWith('search.')) return saveSearchNow();
    if (path.startsWith('platform.')) return savePlatformNow(path.split('.')[1]);
    if (path.startsWith('hh.schedule.params.')) {
      const field = path.split('.')[3];
      return saveHHNow({ params: { [field]: clone(HUB.snap.hh.schedule.params[field]) } }).then(() => refreshStatusSoon());
    }
    if (path.startsWith('hh.schedule.')) {
      const field = path.split('.')[2];
      return saveHHNow({ [field]: clone(HUB.snap.hh.schedule[field]) }).then(() => refreshStatusSoon());
    }
    if (path.startsWith('watch.')) {
      const field = path.slice(6);
      return saveWatchNow({ [field]: clone(HUB.snap.telegram_watch[field]) });
    }
    if (path.startsWith('telegram.')) {
      const field = path.slice(9);
      if (field === 'max_post_age_days') {
        // одно поле «Смотреть посты за последние N дней» задаёт и глубину истории каналов
        const days = clone(HUB.snap.telegram[field]);
        if (HUB.snap.telegram_watch) HUB.snap.telegram_watch.channel_backfill_days = days;
        return Promise.all([saveTelegramNow({ [field]: days }), saveWatchNow({ channel_backfill_days: days })]);
      }
      return saveTelegramNow({ [field]: clone(HUB.snap.telegram[field]) });
    }
    if (path.startsWith('outreach.')) {
      const field = path.slice(9);
      return saveOutreachNow({ [field]: clone(HUB.snap.outreach[field]) });
    }
    if (path.startsWith('sources.')) {
      const id = path.split('.')[1];
      return saveSourceNow(id);
    }
    return Promise.resolve();
  }
  function queuePathSave(path, delay) {
    const key = saveKeyForPath(path);
    scheduleSave(key, () => runSaveForKey(path), delay == null ? 380 : delay);
  }
  function refreshStatusSoon() {
    clearTimeout(HUB.ui.refreshTimer);
    HUB.ui.refreshTimer = setTimeout(async () => {
      try {
        const status = await api('/api/status');
        HUB.status = status;
        updateHeaderData();
        if (HUB.ui.tab === 'general' && !HUB.ui.drawer && !HUB.ui.modal) {
          const scr = document.getElementById('set');
          const top = scr ? scr.scrollTop : 0;
          const cycleVisual = q('.sh-cycle-visual', HUB.root);
          if (cycleVisual) renderCycleVisualIn(cycleVisual);
          refreshDistributionRows();
          if (scr) scr.scrollTop = top;
        }
      } catch (e) { /* ignore */ }
    }, 500);
  }

  /* ────────────────────────────── data loading ────────────────────────────── */
  let catalogPromise = null;
  function ensureCatalogs() {
    if (catalogPromise) return catalogPromise;
    catalogPromise = Promise.all([
      fetch('/habr-filter-catalog.json').then(r => (r.ok ? r.json() : [])).catch(() => []),
      fetch('/platform-filter-catalogs.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}))
    ]).then(([habr, plat]) => {
      HUB.catalogs = {
        habr: Array.isArray(habr) ? habr : [],
        geekjob: Array.isArray(plat.geekjob) ? plat.geekjob : [],
        getmatch: Array.isArray(plat.getmatch) ? plat.getmatch : []
      };
      if (!HUB.catalogs.habr.length) catalogPromise = null; // не загрузилось — попробуем при следующем обновлении
      return HUB.catalogs;
    });
    return catalogPromise;
  }
  async function loadHubData(silent) {
    if (HUB.ui.refreshing) return;
    HUB.ui.refreshing = true;
    try {
      const [snap, status, funnel] = await Promise.all([
        api('/api/settings/hub'),
        api('/api/status').catch(() => null),
        api('/api/analytics/funnel').catch(() => null)
      ]);
      HUB.snap = snap;
      HUB.status = status;
      HUB.ui.loadError = '';
      HUB.funnel = funnel || { applied: 0, replied: 0, interview: 0, test_task: 0, offer: 0, rejected: 0 };
      HUB.ui.lastError = '';
      HUB.hhCounts = null;
      ensureCatalogs();
      updateHeaderData();
      updateSideWidgets();
    } catch (e) {
      // Без сервера показывать нечего: настройки живут только в нём.
      HUB.ui.loadError = e.message || 'Сервер не отвечает';
      if (!HUB.snap && HUB.root) renderContent(false);
      else if (!silent) toastHub('<b>Не обновилось</b> — ' + h(HUB.ui.loadError));
    } finally {
      HUB.ui.refreshing = false;
    }
  }
  async function refreshAll(showToast) {
    if (HUB.ui.refreshing) return;
    await flushSaves();
    await loadHubData(true);
    renderContent(false);
    if (showToast) toastHub('<b>Данные обновлены</b> — настройки синхронизированы с сервером');
  }

  /* ────────────────────────────── sidebar ────────────────────────────── */
  function ensureSidebar() {
    const tabs = document.getElementById('tabs');
    if (!tabs) return;
    if (!q('[data-tab="set"]', tabs)) {
      tabs.insertAdjacentHTML('beforeend', '<button type="button" class="tab" data-tab="set" aria-label="Настройки"><svg class="i" width="22" height="22" viewBox="0 0 24 24">' + SH_UI.spark + '</svg><span>Настройки</span></button>');
    }
    qa('.tab[data-tab="co"]', tabs).slice(1).forEach(el => el.remove());
    if (!q('.tab[data-tab="co"]', tabs)) {
      const setTab = q('[data-tab="set"]', tabs);
      const html = '<button type="button" class="tab side-only sh-nav-forms" data-tab="co" aria-label="Компании"><svg class="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20.5h16M6 20.5V6.5l7-3v17M13 9.5h5v11"/><path d="M9 9h1M9 12.5h1M9 16h1M15.5 13h0M15.5 16.5h0"/></svg><span>Компании</span></button>';
      if (setTab) setTab.insertAdjacentHTML('beforebegin', html); else tabs.insertAdjacentHTML('beforeend', html);
    }
    if (!q('.sh-side', tabs)) {
      tabs.insertAdjacentHTML('beforeend',
        '<div class="sh-side" aria-label="Сводка CrossJob">' +
        '<div class="sh-side-card sh-side-limit" id="shSideLimit"></div>' +
        '<div class="sh-side-card sh-side-funnel" id="shSideFunnel"></div>' +
        '</div>');
    }
    updateSideWidgets();
  }
  // L18: на карточках площадок на Главной — настоящие цифры вместо демо-констант сцен.
  const HOME_STATS = { habr_career: ['hb', 'habr'], linkedin: ['li', 'linkedin'], avito: ['avito', 'avito'], geekjob: ['geekjob', 'geekjob'], getmatch: ['getmatch', 'getmatch'] };
  function updateHomeStats() {
    if (!HUB.snap || !HUB.snap.sources) return;
    Object.keys(HOME_STATS).forEach(id => {
      const [pre, tab] = HOME_STATS[id];
      const sent = document.getElementById(pre + 'Sent'), state = document.getElementById(pre + 'State'), cutEl = document.getElementById(pre + 'Cut');
      if (!sent || !state) return;
      const s = sourceState(id);
      const row = ((HUB.status || {}).sources || []).find(r => r.name === id) || {};
      const cut = Number((row.last_summary || {}).low_fit) || 0;
      sent.textContent = s.applied + ' из ' + s.limit + ' сегодня';
      state.textContent = isPlatformConnected(tab) ? s.stateWord : 'не подключена';
      if (cutEl) cutEl.textContent = cut; // отсеяно ИИ в последний заход
    });
  }
  function updateSideWidgets() {
    const limitBox = document.getElementById('shSideLimit');
    const funBox = document.getElementById('shSideFunnel');
    updateHomeStats();
    if (!limitBox || !funBox || !HUB.snap) return;
    const today = HUB.snap.hh.today || { limit: 30, sent: 0, left: 30 };
    const used = Math.max(0, Number(today.limit) - Number(today.left));
    const usedPct = today.limit ? Math.min(100, Math.round(used / today.limit * 100)) : 0;
    limitBox.innerHTML =
      '<div class="sh-side-cap"><span>Сегодня · hh.ru</span><span class="sh-side-dot" style="background:' + (HUB.snap.hh.connected ? '#34D399' : '#5B6170') + '"></span></div>' +
      '<div class="sh-side-big mono">' + h(today.left) + '</div>' +
      '<div class="sh-side-label">откликов осталось<br>до суточного лимита</div>' +
      '<div class="sh-side-meter"><i style="width:' + usedPct + '%"></i></div>' +
      '<div class="sh-side-foot"><span>' + h(used) + ' из ' + h(today.limit) + '</span><b class="mono">' + usedPct + '%</b></div>';
    const f = HUB.funnel || {};
    const applied = Number(f.applied) || 0;
    const responses = (Number(f.replied) || 0) + (Number(f.interview) || 0) + (Number(f.test_task) || 0) + (Number(f.offer) || 0) + (Number(f.rejected) || 0);
    const invites = (Number(f.interview) || 0) + (Number(f.offer) || 0);
    const rejects = Number(f.rejected) || 0;
    const row = (label, val, color, max) => {
      const p = max ? Math.max(3, Math.round(val / max * 100)) : 0;
      return '<div class="sh-fun-row"><span>' + label + '</span><b>' + shNum(val) + '</b><div class="sh-fun-bar"><i style="width:' + Math.min(100, p) + '%;--fc:' + color + '"></i></div></div>';
    };
    funBox.innerHTML = '<div class="sh-side-cap"><span>Воронка · всё время</span></div>' +
      row('Отправлено', applied, '#6366F1', applied) +
      row('Ответили', responses, '#38BDF8', applied) +
      row('Приглашения', invites, '#34D399', applied) +
      row('Отказы', rejects, '#FF3B30', applied);
  }

  /* ────────────────────────────── UI builders ────────────────────────────── */
  function icTile(icon, color) {
    return '<span class="sh-ic" style="--ic:' + color + '">' + shIcon(icon, 20) + '</span>';
  }
  function shCard(o) {
    const cls = 'sh-card' + (o.cls ? ' ' + o.cls : '');
    const style = '--cat:' + (o.color || '#6366F1') + ';--i:' + (o.index || 0);
    return '<section class="' + cls + '" style="' + style + '"' +
      (o.anchor ? ' data-sh-anchor="' + h(o.anchor) + '" id="' + h(o.anchor) + '"' : '') +
      ' data-search="' + h(o.search || (o.title + ' ' + (o.sub || ''))) + '">' +
      '<div class="sh-card-head">' + icTile(o.icon, o.color) +
      '<div class="sh-card-titles"><div class="sh-card-title">' + h(o.title) +
      (o.badge ? '<span class="sh-card-badge"' + (o.badgeId ? ' id="' + h(o.badgeId) + '"' : '') + '>' + h(o.badge) + '</span>' : '') +
      '</div><div class="sh-card-sub">' + h(o.sub || '') + '</div></div></div>' +
      '<div class="sh-card-body">' + (o.body || '') + '</div>' +
      '</section>';
  }
  function shFilterCard(o) {
    return '<button type="button" class="sh-card sh-filter-card" style="--cat:' + o.color + ';--i:' + (o.index || 0) + '"' +
      ' data-sh-drawer="' + h(o.drawer) + '" data-sh-anchor="' + h(o.anchor) + '"' +
      ' data-search="' + h(o.title + ' ' + o.sub + ' ' + o.value) + '">' +
      '<span class="sh-card-head">' + icTile(o.icon, o.color) +
      '<span class="sh-card-titles"><span class="sh-card-title">' + h(o.title) + '</span><span class="sh-card-sub">' + h(o.sub) + '</span></span>' +
      '<span class="sh-filter-chev">' + shUI('chev', 16) + '</span></span>' +
      '<span class="sh-filter-value">' + h(o.value) + '</span>' +
      '<span class="sh-filter-hint">' + h(o.hint || 'Нажмите, чтобы настроить') + '</span>' +
      '</button>';
  }
  function toggleRow(path, title, sub, value, extraClass) {
    return '<div class="sh-row ' + (extraClass || '') + '">' +
      '<div class="sh-row-text"><div class="sh-row-title">' + h(title) + '</div>' +
      (sub ? '<div class="sh-row-sub">' + h(sub) + '</div>' : '') + '</div>' +
      '<button type="button" class="sh-switch" role="switch" aria-checked="' + (value ? 'true' : 'false') + '" aria-label="' + h(title) + '" data-sh-toggle="' + h(path) + '"><i></i></button>' +
      '</div>';
  }
  function seg(path, options, value, cls) {
    return '<div class="sh-seg ' + (cls || '') + '" data-sh-group="' + h(path) + '" role="group">' + options.map(function (opt) {
      const v = Array.isArray(opt) ? opt[0] : opt;
      const l = Array.isArray(opt) ? opt[1] : opt;
      const on = String(v) === String(value);
      return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-choose="' + h(path) + '" data-sh-value="' + h(v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + h(l) + '</button>';
    }).join('') + '</div>';
  }
  function pills(path, options, selected, multi, cls) {
    const sel = Array.isArray(selected) ? selected : [selected];
    return '<div class="sh-pills ' + (cls || '') + '" data-sh-group="' + h(path) + '">' + options.map(function (opt) {
      const v = Array.isArray(opt) ? opt[0] : opt;
      const l = Array.isArray(opt) ? opt[1] : opt;
      const on = sel.map(String).includes(String(v));
      return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" ' +
        (multi ? 'data-sh-multi' : 'data-sh-choose') + '="' + h(path) + '" data-sh-value="' + h(v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + h(l) + '</button>';
    }).join('') + '</div>';
  }
  function chipTag(path, value, tone) {
    return '<span class="sh-tag ' + (tone || '') + '" data-sh-chip-item="' + h(value) + '">' + h(value) +
      '<button type="button" data-sh-chip-remove="' + h(path) + '" data-sh-value="' + h(value) + '" aria-label="Убрать ' + h(value) + '">' + shUI('close', 11) + '</button></span>';
  }
  function chipBox(path, items, tone, placeholder, opts) {
    opts = opts || {};
    const list = Array.isArray(items) ? items : [];
    return '<div class="sh-chip-box" data-sh-chip-box="' + h(path) + '">' +
      list.map(v => chipTag(path, v, tone)).join('') +
      '<input type="text" data-sh-chip-add="' + h(path) + '" placeholder="' + h(placeholder || 'Добавить…') + '" autocomplete="off" aria-label="' + h(placeholder || 'Добавить') + '"' +
      (opts.list ? ' list="' + h(opts.list) + '"' : '') + '>' +
      '</div>';
  }
  function fieldLabel(text, right) {
    return '<div class="sh-field-label"><span>' + h(text) + '</span>' + (right || '') + '</div>';
  }
  function rangeField(o) {
    const min = Number(o.min), max = Number(o.max), val = Number(o.value);
    const fill = pct(val, min, max).toFixed(1);
    const outAttr = o.outPath ? ' data-sh-out="' + h(o.outPath) + '"' : '';
    return '<div class="sh-field' + (o.wrapClass ? ' ' + o.wrapClass : '') + '">' +
      fieldLabel(o.label, '<output class="sh-range-val mono"' + outAttr + '>' + h(o.display || val) + '</output>') +
      '<input type="range" class="sh-range" min="' + min + '" max="' + max + '" step="' + (o.step || 1) + '" value="' + val + '"' +
      ' data-sh-range="' + h(o.path) + '" style="--p:' + fill + '%" aria-label="' + h(o.label) + '">' +
      (o.scale ? '<div class="sh-range-scale"><span>' + h(o.scale[0]) + '</span><span>' + h(o.scale[1]) + '</span></div>' : '') +
      '</div>';
  }
  function inputField(path, value, opts) {
    opts = opts || {};
    const val = value == null ? '' : value;
    const suffix = opts.suffix ? '<i>' + h(opts.suffix) + '</i>' : '';
    const control = '<input class="sh-input' + (opts.mono ? ' mono' : '') + '" type="' + (opts.type || 'text') + '"' +
      (opts.min != null ? ' min="' + opts.min + '"' : '') + (opts.max != null ? ' max="' + opts.max + '"' : '') +
      (opts.step != null ? ' step="' + opts.step + '"' : '') +
      ' data-sh-input="' + h(path) + '" value="' + h(val) + '" placeholder="' + h(opts.placeholder || '') + '"' +
      (opts.inputmode ? ' inputmode="' + h(opts.inputmode) + '"' : '') +
      (opts.label ? ' aria-label="' + h(opts.label) + '"' : '') +
      (opts.attrs || '') + ' autocomplete="off" spellcheck="false">';
    return '<label class="sh-mini-field ' + (opts.wrapClass || '') + '">' + (opts.labelTop ? '<span>' + h(opts.labelTop) + '</span>' : '') +
      (suffix ? '<div class="sh-num-wrap">' + control + suffix + '</div>' : control) + '</label>';
  }
  function selectField(path, options, value, label, opts) {
    opts = opts || {};
    const cur = value == null ? '' : String(value);
    const has = options.some(o => String(o[0]) === cur);
    const list = !has ? [[cur, cur || '—']].concat(options) : options;
    return '<label class="sh-mini-field ' + (opts.wrapClass || '') + '">' + (label ? '<span>' + h(label) + '</span>' : '') +
      '<select class="sh-select" data-sh-select="' + h(path) + '"' + (opts.attrs || '') + ' aria-label="' + h(label || path) + '">' +
      list.map(o => '<option value="' + h(o[0]) + '"' + (String(o[0]) === cur ? ' selected' : '') + '>' + h(o[1]) + '</option>').join('') +
      '</select></label>';
  }
  function textareaField(path, value, rows, placeholder, label, opts) {
    opts = opts || {};
    return '<div class="sh-field ' + (opts.wrapClass || '') + '">' +
      (label ? fieldLabel(label, opts.right || '') : '') +
      '<textarea class="sh-textarea" rows="' + (rows || 4) + '" data-sh-input="' + h(path) + '" placeholder="' + h(placeholder || '') + '" aria-label="' + h(label || path) + '">' + h(value || '') + '</textarea></div>';
  }
  function hintLine(icon, text) {
    return '<div class="sh-hint-line">' + shIcon(icon || 'bolt', 14) + '<span>' + text + '</span></div>';
  }
  function inlineNote(left, right) {
    return '<div class="sh-inline-note"><span>' + left + '</span><span>' + right + '</span></div>';
  }
  function statusDot(kind) {
    return '<span class="sh-status-dot ' + kind + '"></span>';
  }
  function accountStatus(connected, title, sub, badge) {
    return '<div class="sh-account-status">' + statusDot(connected ? 'ok' : '') +
      '<div><b>' + h(title) + '</b><small>' + h(sub) + '</small></div>' +
      (badge ? '<span class="sh-badge-soft">' + h(badge) + '</span>' : '') + '</div>';
  }
  /* ── подключение площадок: основная карточка входа и компактный выход ── */
  const PLATFORM_GATE_META = {
    hh: {
      platform: 'headhunter', brand: 'hh', label: 'hh.ru', icon: 'shield',
      title: 'Подключите hh.ru',
      sub: 'Войдите в аккаунт hh.ru по номеру телефона и коду из SMS — после входа откроются запросы, резюме, фильтры и расписание откликов.',
      submit: 'Войти',
      points: ['Вход по телефону и коду из SMS', 'Пароль не сохраняется в настройках', 'После входа открываются все настройки hh.ru']
    },
    telegram: {
      platform: 'telegram', brand: 'telegram', label: 'Telegram', icon: 'channels',
      title: 'Подключите Telegram',
      sub: 'Укажите api_id и api_hash с my.telegram.org, затем войдите по коду из Telegram.',
      submit: 'Подключить',
      points: ['Вход по коду из Telegram', 'api_id и api_hash хранятся только локально', 'После входа откроются парсер, каналы и автосообщения']
    },
    habr: {
      platform: 'habr_career', brand: 'habr', label: 'Хабр Карьера', icon: 'code',
      title: 'Подключите Хабр Карьеру',
      sub: 'Войдите по email и паролю Хабр Аккаунта прямо в форме — без окна Chrome. Если Хабр попросит проверку «Я не робот», откроется окно браузера только для неё.',
      submit: 'Войти',
      points: ['Вход по форме Хабр Аккаунта на сайте', 'При капче или 2FA откроется окно Chrome', 'Пароль не сохраняется в настройках CrossJob']
    },
    linkedin: {
      platform: 'linkedin', brand: 'linkedin', label: 'LinkedIn', icon: 'search',
      title: 'Подключите LinkedIn',
      sub: 'Вход откроется в отдельном окне Chrome. Войдите в аккаунт LinkedIn — после входа откроются поиск, география, формат работы и лимиты.',
      submit: 'Войти',
      points: ['Вход вручную в окне Chrome', 'Email, пароль и 2FA — только на сайте LinkedIn', 'После входа открываются фильтры и дневной лимит']
    },
    avito: {
      platform: 'avito', brand: 'avito', label: 'Авито', icon: 'filter',
      title: 'Подключите Авито',
      sub: 'Вход откроется в отдельном окне Chrome. Войдите по телефону или почте и пройдите проверку — после входа откроются поиск, зарплата, особенности и фильтры.',
      submit: 'Войти',
      points: ['Вход вручную в окне Chrome', 'Телефон/SMS или почта и проверка на сайте Авито', 'Пароль не сохраняется в настройках CrossJob']
    },
    geekjob: {
      platform: 'geekjob', brand: 'geekjob', label: 'GeekJob', icon: 'code',
      title: 'Подключите GeekJob',
      sub: 'Введите email — GeekJob пришлёт одноразовый код для входа. Всё происходит в форме настроек, без окна Chrome.',
      submit: 'Войти',
      points: ['Вход по одноразовому коду из письма', 'Окно браузера не требуется', 'После входа открываются фильтры GeekJob']
    },
    getmatch: {
      platform: 'getmatch', brand: 'getmatch', label: 'GetMatch', icon: 'search',
      title: 'Подключите GetMatch',
      sub: 'Укажите почту или Telegram и введите код из сообщения прямо в форме — без окна Chrome.',
      submit: 'Войти',
      points: ['Вход по коду из Telegram или письма', 'Окно браузера не требуется', 'После входа открываются фильтры GetMatch']
    }
  };
  const TAB_TO_PLATFORM_KEY = { hh: 'headhunter', telegram: 'telegram', habr: 'habr_career', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };
  function isPlatformConnected(tab) {
    if (!HUB.snap) return false;
    const platform = TAB_TO_PLATFORM_KEY[tab] || tab;
    if (platform === 'headhunter') return !!(HUB.snap.hh && HUB.snap.hh.connected);
    if (platform === 'telegram') return !!(((HUB.snap.telegram || {}).status || {}).connected);
    return !!(HUB.snap.auth && HUB.snap.auth[platform]);
  }
  function platformAccountLabel(tab) {
    if (!HUB.snap) return '';
    const platform = TAB_TO_PLATFORM_KEY[tab] || tab;
    if (platform === 'headhunter' && HUB.snap.hh && HUB.snap.hh.resumes && HUB.snap.hh.resumes.length) return HUB.snap.hh.resumes.length + ' резюме';
    return '';
  }
  function platformGateInnerHtml(tab) {
    const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
    if (!cfg) return '';
    return '<div class="aut-platform-gate" data-platform-gate="' + h(tab) + '">' +
      '<div class="aut-gate-grid">' +
      '<div class="aut-gate-intro">' +
      '<span class="aut-gate-brand">' + brandIcon(cfg.brand, 40) + '</span>' +
      '<span class="aut-gate-status"><span class="sh-status-dot"></span>Не подключено</span>' +
      '<h2>' + h(cfg.title) + '</h2>' +
      '<p class="aut-gate-sub">' + h(cfg.sub) + '</p>' +
      '<ul class="aut-gate-points">' + (cfg.points || []).map(function (pt) { return '<li>' + h(pt) + '</li>'; }).join('') + '</ul>' +
      '</div>' +
      '<form class="aut-gate-form" novalidate data-sh-form="platform-connect" data-platform-tab="' + h(tab) + '" data-platform="' + h(cfg.platform) + '">' +
      '<div class="aut-gate-error" role="alert" hidden></div>' +
      '<button type="submit" class="aut-btn primary w">' + h(cfg.submit) + '</button>' +
      '<div class="aut-gate-note">' + (cfg.platform === 'headhunter' || cfg.platform === 'telegram'
        ? 'Вход выполняется на стороне площадки. Пароль не сохраняется в настройках CrossJob.'
        : (cfg.platform === 'geekjob' || cfg.platform === 'getmatch' || cfg.platform === 'habr_career')
          ? 'Вход выполняется через форму на сайте площадки. Пароль не сохраняется в настройках CrossJob.'
          : 'Откроется отдельное окно Chrome. Введите данные и код на сайте площадки — CrossJob не сохраняет пароль.') + '</div>' +
      '</form></div></div>';
  }
  function platformGateHtml(tab) {
    return '<div class="sh-bento aut-gate-bento"><section class="sh-card sh-col-12 aut-platform-gate-card" style="--cat:#7FA99B"><div class="sh-card-body">' + platformGateInnerHtml(tab) + '</div></section></div>';
  }
  /* ── общий каркас вкладки площадки (G1) ──
     Шапка: значок, состояние, «Площадка работает», «сегодня N из M», «Выйти».
     Дальше разделы всегда в одном порядке: Что ищу · Фильтры · Резюме ·
     Сообщения и ответы · Расписание · Ещё. Пустой раздел не показывается. */
  const TAB_SOURCE = { hh: 'headhunter', habr: 'habr_career', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };
  function platformHead(tab) {
    const cfg = PLATFORM_GATE_META[tab] || {};
    const id = TAB_SOURCE[tab];
    let sub, toggle, today = '', kind = 'ok';
    if (id) {
      const s = sourceState(id);
      kind = s.enabled ? (s.stateKind || 'ok') : 'off';
      const extra = platformAccountLabel(tab);
      sub = (s.enabled ? s.stateWord : 'не откликается') + (extra ? ' · ' + extra : '') + (s.enabled ? ' · следующий ход: ' + s.nextText : '');
      toggle = { path: s.togglePath, on: s.enabled };
      today = '<div class="sh-ph-today"><span class="sh-ph-k">Сегодня</span>' +
        '<span class="sh-ph-num mono"><b>' + h(s.applied) + '</b> из</span>' + sourceLimitInput(id, s) +
        '<span class="sh-ph-meter"><i style="width:' + s.usedPct + '%"></i></span></div>';
    } else {
      const w = HUB.snap.telegram_watch || {};
      kind = w.enabled ? (w.running ? 'ok' : 'warn') : 'off';
      sub = w.enabled ? (w.running ? 'слушает каналы' : 'включён, парсер ещё не запущен') : 'не собирает посты';
      toggle = { path: 'watch.enabled', on: !!w.enabled };
    }
    return '<section class="sh-card sh-col-12 sh-plat-head" id="' + h(tab) + '-head" data-sh-anchor="' + h(tab) + '-head" style="--cat:#7FA99B" data-search="' + h((cfg.label || tab) + ' аккаунт площадка работает лимит сегодня выйти') + '">' +
      '<span class="sh-ph-brand">' + brandIcon(cfg.brand || tab, 34) + '</span>' +
      '<div class="sh-ph-main"><b>' + h(cfg.label || tab) + '</b><small>' + statusDot(kind) + h(sub) + '</small></div>' +
      today +
      '<label class="sh-ph-switch"><span>Площадка работает</span><button type="button" class="sh-switch" role="switch" aria-checked="' + (toggle.on ? 'true' : 'false') + '" aria-label="Площадка работает" data-sh-toggle="' + h(toggle.path) + '"><i></i></button></label>' +
      '<button type="button" class="sh-btn ghost sm" data-sh-action="platform-logout" data-tab="' + h(tab) + '">' + shUI('logout', 13) + '<span>Выйти</span></button>' +
      '</section>';
  }
  const PLAT_SECTIONS = [
    ['search', 'Что ищу'], ['filters', 'Фильтры'], ['resume', 'Резюме'],
    ['messages', 'Сообщения и ответы'], ['schedule', 'Расписание'], ['more', 'Ещё']
  ];
  function platformShell(tab, parts) {
    let n = 0, index = 0;
    const body = PLAT_SECTIONS.map(([key, title]) => {
      const cards = (parts[key] || []).filter(Boolean);
      if (!cards.length) return '';
      n += 1;
      return '<div class="sh-sec-label sh-col-12"><span class="mono">' + String(n).padStart(2, '0') + '</span> · ' + h(title) + '</div>' +
        cards.map(c => typeof c === 'string' ? c : shCard({ cls: 'sh-col-12', index: ++index, ...c })).join('');
    }).join('');
    return '<div class="sh-bento sh-plat">' + platformHead(tab) + body + '</div>';
  }
  async function handlePlatformConnectSubmit(form) {
    const tab = form.dataset.platformTab || '';
    const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
    if (!cfg) return;
    if (tab === 'hh') {
      if (typeof window.onboarding === 'function') window.onboarding(0);
      return;
    }
    if (tab === 'telegram') { closeOverlay(); openTgLogin(); return; }
    if (typeof window.openPlatformAuthLogin === 'function') {
      window.openPlatformAuthLogin(cfg.platform, function () {
        loadHubData(true).then(function () {
          renderContent(false);
          updateTabsDOM();
        });
      });
    }
  }
  async function logoutPlatform(tab) {
    const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
    if (!cfg) return;
    const platform = cfg.platform;
    try {
      if (platform === 'telegram') await api('/api/telegram/logout', 'POST', {});
      else if (platform === 'headhunter') await api('/api/hh/run', 'POST', { name: 'logout', confirm: true, args: {} });
      else await api('/api/platform-auth/' + encodeURIComponent(platform) + '/logout', 'POST', {});
    } catch (e) {
      toastHub('<b>Не вышли из ' + h(cfg.label) + '</b> — ' + h(e.message || ''));
      return;
    }
    try { HUB.snap = await api('/api/settings/hub'); } catch (e) { scheduleResync(); }
    HUB.ui.gate = null;
    updateHeaderData();
    updateSideWidgets();
    renderContent(true);
    updateTabsDOM();
    toastHub('<b>' + h(cfg.label) + '</b> — вы вышли из аккаунта');
  }
  function platformAuthCard(source, connected, title, sub) {
    return accountStatus(!!connected, title, sub, connected ? 'Сессия OK' : 'Не подключён') +
      '<div class="sh-auth-host" data-sh-auth="' + h(source) + '"></div>' +
      hintLine('shield', 'Вход выполняется на сайте площадки; пароль хранится только в вашем локальном профиле.');
  }
  function mountPlatformAuth() {
    if (typeof window.renderPlatformAuth !== 'function') return;
    qa('[data-sh-auth]', HUB.root).forEach(host => {
      if (host.dataset.mounted === '1') return;
      host.dataset.mounted = '1';
      const id = host.dataset.shAuth;
      const tmp = document.createElement('div');
      tmp.dataset.platformAuth = id;
      host.replaceChildren(tmp);
      window.renderPlatformAuth(tmp);
    });
  }

  /* ────────────────────────────── General tab ────────────────────────────── */
  function providerModels(id) {
    const raw = (HUB.snap.llm.models || {})[id] || [];
    const list = Array.isArray(raw) ? raw.map(m => (typeof m === 'string' ? { id: m } : m)) : [];
    const cur = HUB.snap.llm.model;
    if (cur && !list.some(m => m.id === cur)) list.unshift({ id: cur });
    return list;
  }
  function providerKeyPreview(id) {
    const raw = (HUB.snap.llm.api_key_previews || {})[id] || '';
    if (!raw) return '';
    const cleaned = String(raw).replace(/^[•*\s]+/, '');
    const tail = cleaned.length >= 4 ? cleaned.slice(-4) : cleaned;
    return '••••••••' + tail;
  }
  function providerStatus(id) {
    const prev = providerKeyPreview(id);
    if (!prev) return 'Нужен ключ';
    return 'Ключ сохранён';
  }
  function aiBody() {
    const llm = HUB.snap.llm;
    const previews = llm.api_key_previews || {};
    const savedCount = PROVIDERS.filter(p => previews[p.id]).length;
    const providerCards = PROVIDERS.map(function (p) {
      const on = llm.provider === p.id;
      return '<button type="button" class="sh-provider ' + (on ? 'on' : '') + '" data-sh-provider="' + p.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="sh-prov-logo">' + providerLogo(p, 22) + '</span>' +
        '<span class="sh-prov-meta"><b>' + h(p.name) + '</b><small data-sh-prov-status="' + p.id + '">' + h(providerStatus(p.id)) + '</small></span>' +
        '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>';
    }).join('');
    const models = providerModels(llm.provider);
    const modelSelect = '<select class="sh-select mono" data-sh-select="llm.model" aria-label="Модель ИИ">' +
      models.map(m => '<option value="' + h(m.id) + '"' + (m.id === llm.model ? ' selected' : '') + '>' +
        h(m.id) + (m.recommended ? ' · рекомендуемая' : m.free ? ' · бесплатная' : '') + '</option>').join('') + '</select>';
    const keyRow = function (p) {
      const prev = previews[p.id] || '';
      return '<div class="sh-keyrow" data-sh-keyrow="' + p.id + '" data-valid="' + (prev ? 'true' : 'false') + '">' +
        '<span class="sh-prov-logo sm"><img src="' + p.logo + '" alt=""></span>' +
        '<span class="sh-keymeta"><b>' + h(p.name) + '</b><small>' + (prev ? 'Ключ сохранён · ' + h(prev) : 'Ключ не задан') + '</small></span>' +
        '<div class="sh-keyfield"><input class="sh-input mono" type="password" data-sh-key-input="' + p.id + '" value="" placeholder="' + (prev ? 'Новый ключ (текущий: ' + h(prev) + ')' : 'Вставьте API-ключ') + '" autocomplete="off" spellcheck="false" aria-label="API-ключ ' + h(p.name) + '">' +
        '<button type="button" class="sh-mini-btn" data-sh-action="validate-key" data-sh-provider="' + p.id + '">Проверить</button></div></div>';
    };
    const cur = PROVIDERS.find(p => p.id === llm.provider) || PROVIDERS[0];
    const otherRows = PROVIDERS.filter(p => p !== cur).map(keyRow).join('');
    return '<div class="sh-providers">' + providerCards + '</div>' +
      '<div class="sh-field">' + fieldLabel('Модель', '<span class="sh-field-hint">' + h(PROVIDER_LABEL[llm.provider] || '') + '</span>') + modelSelect + '</div>' +
      '<div class="sh-keyrows">' + keyRow(cur) + '</div>' +
      toggleRow('llm.fallback_enabled', 'Если ИИ не отвечает — пробовать другие ключи', 'Берём по очереди остальные сохранённые ключи', llm.fallback_enabled) +
      '<div class="sh-acc ' + (HUB.ui.keysOpen ? 'open' : '') + '">' +
      '<button type="button" class="sh-acc-head" data-sh-action="toggle-keys" aria-expanded="' + (HUB.ui.keysOpen ? 'true' : 'false') + '">' +
      '<span class="sh-acc-title">' + shIcon('key', 15) + ' Другие ключи <span class="sh-acc-count" id="shKeysCount">' + savedCount + ' из ' + PROVIDERS.length + ' сохранено</span></span>' +
      '<span class="sh-acc-chev">' + shUI('chev', 15) + '</span></button>' +
      '<div class="sh-acc-body"><div class="sh-acc-inner"><div class="sh-keyrows">' + otherRows + '</div>' +
      '<div class="sh-hint-line">' + shIcon('shield', 14) + '<span>Ключ проверяется реальным запросом к провайдеру и сохраняется только на этом компьютере.</span></div></div></div></div>';
  }

  function activeCycleSources() {
    const src = HUB.snap.sources || {};
    const hhOn = !!(HUB.snap.hh && HUB.snap.hh.schedule && HUB.snap.hh.schedule.apply);
    const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
    return ids.filter(id => (id === 'headhunter' ? hhOn : !!(src[id] && src[id].schedule_enabled)));
  }
  function cycleVisualHtml() {
    const on = !!HUB.snap.limits.continuous_cycle_enabled;
    const running = HUB.status && HUB.status.daemon_running && !HUB.status.daemon_paused;
    const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
    const orbit = ids.map((id, i) => {
      const active = activeCycleSources().includes(id);
      const angle = (i / ids.length) * Math.PI * 2 - Math.PI / 2;
      const radius = 43;
      const x = 50 + Math.cos(angle) * radius;
      const y = 50 + Math.sin(angle) * radius;
      return '<span class="sh-orbit-node ' + (active ? 'on' : '') + '" style="--x:' + x.toFixed(1) + '%;--y:' + y.toFixed(1) + '%;--i:' + i + '">' + brandIcon(id, 17) + '</span>';
    }).join('');
    return '<div class="sh-cycle ' + (on ? 'is-on' : '') + (running ? ' is-running' : '') + '">' +
      '<div class="sh-orbit-ring"></div><div class="sh-orbit-ring r2"></div>' + orbit +
      '<div class="sh-orbit-core">' + shIcon('loop', 24) + '<span>' + (on ? (running ? '24/7' : 'ВКЛ') : 'ВЫКЛ') + '</span></div>' +
      '</div>';
  }
  function cycleBody() {
    const l = HUB.snap.limits;
    const st = HUB.status || {};
    const running = !!st.daemon_running;
    const paused = !!st.daemon_paused;
    const active = activeCycleSources();
    const daemonText = paused ? 'Планировщик на паузе' : running ? 'Планировщик работает' : 'Планировщик остановлен';
    const daemonKind = paused ? 'warn' : running ? 'ok' : '';
    const warning = l.continuous_cycle_enabled && !running
      ? '<div class="sh-warn-line">' + shUI('info', 14) + '<span>Режим 24/7 включён, но планировщик не запущен — отклики не идут. Нажмите «Запустить».</span></div>' : '';
    const nextRuns = ((st.sources || []).filter(s => s.next_run && active.includes(s.name)).map(s => s.next_run).sort())[0];
    return '<div class="sh-cycle-wrap">' + cycleVisualHtml() + '</div>' +
      '<div class="sh-cycle-stats"><span><b>' + active.length + '</b> из 6 площадок в круге</span>' +
      '<span>' + (nextRuns ? 'ближайший ход ' + h(fmtShort(nextRuns)) : (l.continuous_cycle_enabled ? 'ходы идут по кругу' : 'расписание выключено')) + '</span></div>' +
      toggleRow('limits.continuous_cycle_enabled', 'Работать круглосуточно', 'Площадки идут по кругу 24/7, не только по расписанию', l.continuous_cycle_enabled) +
      '<div class="sh-daemon-row"><span class="sh-daemon-state"><span class="sh-status-dot ' + daemonKind + '"></span><span id="shDaemonText">' + daemonText + '</span></span>' +
      '<button type="button" class="sh-btn ' + (running && !paused ? 'outline' : 'primary') + ' sm" data-sh-action="daemon-toggle">' +
      (running && !paused ? shUI('stop', 13) + ' Остановить' : paused ? shUI('play', 13) + ' Продолжить' : shUI('play', 13) + ' Запустить') + '</button></div>' +
      warning +
      hintLine('loop', 'В круге участвуют площадки с включённым расписанием. Дневные лимиты и per_day у hh сохраняются, ночью отклики тоже идут.');
  }

  /* Состояние площадки для таблицы распределения и шапки вкладки. */
  function sourceState(id) {
    const isHH = id === 'headhunter';
    const st = HUB.status || {};
    const stRow = (st.sources || []).find(s => s.name === id) || {};
    const src = HUB.snap.sources[id] || {};
    const continuous = !!HUB.snap.limits.continuous_cycle_enabled;
    const enabled = isHH ? !!HUB.snap.hh.schedule.apply : !!src.schedule_enabled;
    const limit = isHH ? Number(HUB.snap.hh.schedule.per_day) || 30 : (Number(stRow.daily_limit) || Number(src.effective_daily_limit) || 15);
    const applied = isHH ? Number(HUB.snap.hh.today.sent) || 0 : (Number(stRow.applied_today ?? src.applied_today) || 0);
    const override = !isHH && !!(stRow.daily_limit_override ?? src.daily_limit_override);
    let stateWord = 'выключена', stateKind = '';
    if (enabled) {
      const raw = isHH ? (HUB.snap.hh.connected ? 'ok' : 'idle') : stRow.status;
      if (raw === 'ok') { stateWord = 'работает'; stateKind = 'ok'; }
      else if (raw === 'error') { stateWord = 'ошибка'; stateKind = 'err'; }
      else if (raw === 'blocked' || stRow.paused) { stateWord = 'пауза'; stateKind = 'warn'; }
      else { stateWord = isHH ? (HUB.snap.hh.connected ? 'готов' : 'не подключён') : 'ещё не запускалась'; }
    } else if (isHH && !HUB.snap.hh.connected) { stateWord = 'не подключён'; }
    let nextText = '—';
    if (enabled) nextText = continuous ? 'по кругу 24/7' : isHH ? 'по календарю HH' : stRow.next_run ? fmtShort(stRow.next_run) : 'скоро';
    return {
      isHH, enabled, limit, applied, override, continuous, stateWord, stateKind, nextText,
      overrideVal: override ? (src.daily_application_limit ?? limit) : '',
      togglePath: isHH ? 'hh.schedule.apply' : 'sources.' + id + '.schedule_enabled',
      errTitle: stRow.last_error && (stRow.last_error.summary || stRow.last_error) || '',
      usedPct: limit ? Math.min(100, Math.round(applied / limit * 100)) : 0
    };
  }
  function sourceLimitInput(id, s) {
    return s.isHH
      ? '<div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="200" data-sh-input="hh.schedule.per_day" value="' + h(s.limit) + '" aria-label="Откликов hh в день"><span>в день</span></div>'
      : '<div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="500" data-sh-source-limit="' + h(id) + '" value="' + h(s.override ? s.overrideVal : s.limit) + '" aria-label="Лимит ' + h(PLATFORM_LABEL[id]) + ' в день"><span>в день</span>' +
        (s.override ? '<button type="button" class="sh-mini-x" data-sh-action="clear-source-limit" data-id="' + h(id) + '" title="Вернуть общий лимит">' + shUI('close', 12) + '</button>' : '') + '</div>';
  }
  function distributionRowsHtml() {
    const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
    return ids.map(id => {
      const s = sourceState(id);
      const { enabled, limit, applied, continuous, stateWord, stateKind, nextText, errTitle, usedPct, togglePath } = s;
      const limitInput = sourceLimitInput(id, s);
      return '<div class="sh-dist-row ' + (enabled ? '' : 'is-off') + '" data-sh-dist-row="' + h(id) + '">' +
        '<div class="sh-dist-plat"><span class="sh-dist-ic">' + brandIcon(id, 20) + '</span><div><b>' + h(PLATFORM_LABEL[id] || id) + '</b><small>' + (continuous && enabled ? 'участвует в круге 24/7' : 'своё расписание') + '</small></div></div>' +
        '<div class="sh-dist-toggle"><button type="button" class="sh-switch" role="switch" aria-checked="' + (enabled ? 'true' : 'false') + '" aria-label="' + h(PLATFORM_LABEL[id]) + ' в расписании" data-sh-toggle="' + h(togglePath) + '"><i></i></button></div>' +
        '<div class="sh-dist-limit-cell">' + limitInput + '</div>' +
        '<div class="sh-dist-today"><span class="mono"><b>' + h(applied) + '</b> / ' + h(limit) + '</span><div class="sh-dist-meter"><i style="width:' + usedPct + '%"></i></div></div>' +
        '<div class="sh-dist-status"><span class="sh-status-dot ' + stateKind + '"></span><span title="' + h(errTitle) + '">' + h(stateWord) + '</span></div>' +
        '<div class="sh-dist-next">' + h(nextText) + '</div>' +
        '</div>';
    }).join('');
  }
  function distributionBody() {
    const l = HUB.snap.limits;
    const totalOn = !!l.total_daily_application_limit;
    const st = HUB.status || {};
    const running = !!st.daemon_running && !st.daemon_paused;
    return '<div class="sh-dist-top">' +
      '<div class="sh-dist-total">' +
      '<div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">Общий дневной лимит</div><div class="sh-row-sub">Единый бюджет на все площадки — «Распределить» раздаст его по включённым</div></div>' +
      '<button type="button" class="sh-switch" role="switch" aria-checked="' + (totalOn ? 'true' : 'false') + '" aria-label="Общий дневной лимит" data-sh-action="toggle-total-limit"><i></i></button></div>' +
      '<div class="sh-dist-total-row"><div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="1000" data-sh-input="limits.total_daily_application_limit" value="' + h(totalOn ? l.total_daily_application_limit : '') + '" placeholder="' + (totalOn ? '20' : 'выкл.') + '"' + (totalOn ? '' : ' disabled') + ' aria-label="Общий дневной лимит"><span>откликов в день</span></div>' +
      '<button type="button" class="sh-btn outline sm" data-sh-action="distribute"' + (totalOn ? '' : ' disabled') + '>' + shUI('spark', 13) + ' Распределить</button></div></div>' +
      '<div class="sh-dist-summary"><span>' + (running ? statusDot('ok') + ' Планировщик работает' : statusDot('warn') + ' Планировщик не запущен') + '</span><span>Сегодня всего: <b class="mono">' + h(st.total_applied_today ?? 0) + '</b>' + (st.total_daily_limit ? ' из ' + h(st.total_daily_limit) : '') + '</span></div>' +
      '</div>' +
      '<div class="sh-dist-head"><span>Площадка</span><span>Вкл.</span><span>Лимит в день</span><span>Сегодня</span><span>Статус</span><span>Следующий ход</span></div>' +
      '<div class="sh-dist-body" id="shDistRows">' + distributionRowsHtml() + '</div>' +
      '<div class="sh-hint-line">' + shIcon('info', 14) + '<span>Число в строке — лимит площадки в день. Крестик возвращает значение по умолчанию.</span></div>';
  }

  function selectionBody() {
    const s = HUB.snap.search;
    return '<div class="sh-field">' + fieldLabel('Формат работы', '<span class="sh-field-hint">ничего не выбрано — любой</span>') +
      '<div class="sh-pills" data-sh-group="search-formats">' + FORMATS.map(function (f) {
        const on = !!s[f[0]];
        return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" data-sh-search-format="' + f[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + h(f[1]) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="sh-split">' +
      '<div class="sh-field">' + fieldLabel('Уровни') + pills('search.levels', LEVELS, s.levels || [], true) + '</div>' +
      '<div class="sh-field">' + fieldLabel('Занятость') + pills('search.employment_types', EMPLOYMENT, s.employment_types || [], true) + '</div>' +
      '</div>' +
      '<div class="sh-split">' +
      selectField('search.posted_within_days', [[0, 'Любой срок'], [1, 'За сутки'], [3, 'За 3 дня'], [7, 'За неделю'], [30, 'За месяц']], s.posted_within_days, 'Опубликовано за') +
      '<div class="sh-field">' +
      toggleRow('search.only_with_salary', 'Только с зарплатой', 'Выключено — откликаемся и там, где зарплата не указана', s.only_with_salary) +
      toggleRow('search.apply_once_at_company', 'Один отклик в компанию', 'Не писать в одну компанию дважды', s.apply_once_at_company) +
      '</div></div>';
  }
  function queriesBody() {
    const s = HUB.snap.search;
    return '<div class="sh-field">' + fieldLabel('Должности и ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="search.positions">' + (s.positions || []).length + '</span>') +
      chipBox('search.positions', s.positions || [], 'info', 'Например, Python-разработчик…') + '</div>' +
      '<div class="sh-field">' + fieldLabel('Стоп-слова в названии', '<span class="sh-count-badge" data-sh-chip-count="search.title_blacklist">' + (s.title_blacklist || []).length + '</span>') +
      chipBox('search.title_blacklist', s.title_blacklist || [], 'danger', 'Например, стажировка, 1С…') + '</div>' +
      '<div class="sh-field">' + fieldLabel('Компании-исключения', '<span class="sh-count-badge" data-sh-chip-count="search.company_blacklist">' + (s.company_blacklist || []).length + '</span>') +
      chipBox('search.company_blacklist', s.company_blacklist || [], 'amber', 'Название компании…') + '</div>' +
      hintLine('filter', 'Должности, стоп-слова и компании-исключения действуют на все площадки, включая hh.ru.');
  }
  // B6/B7: один ползунок «Насколько строго отбирать» вместо двух порогов.
  const STRICT_PRESETS = [[3, 'Мягко', 'отсекать только явные несовпадения'], [6, 'Баланс', 'пропускать не про мою профессию · рекомендуем'], [8, 'Строго', 'только уверенные совпадения']];
  function strictHint(v) {
    const sc = HUB.scoreSample;
    if (!sc) return 'Считаем по журналу откликов…';
    if (!sc.length) return 'Оценок в журнале пока нет — подсказка появится после первых откликов.';
    const pass = sc.filter(x => x >= v).length;
    return 'Из последних ' + sc.length + ' оценённых вакансий прошли бы <b class="mono">' + pass + '</b>';
  }
  function strictnessBody() {
    const v = Number(HUB.snap.limits.job_min_score) || 0;
    if (!HUB.scoreSample) loadScoreSample();
    return rangeField({ label: 'Насколько строго отбирать', path: 'limits.strictness', outPath: 'limits.strictness', min: 0, max: 10, step: 0.5, value: v, display: v.toFixed(1) + ' / 10', scale: ['всё подряд', 'только уверенные'] }) +
      '<div class="sh-hint-line" id="shStrictHint">' + shIcon('spark', 14) + '<span>' + strictHint(v) + '</span></div>' +
      '<div class="sh-pills">' + STRICT_PRESETS.map(p => '<button type="button" class="sh-pill' + (Math.abs(v - p[0]) < 0.01 ? ' on' : '') + '" data-sh-action="strict-preset" data-v="' + p[0] + '" title="' + h(p[2]) + '">' + h(p[1]) + '</button>').join('') + '</div>' +
      hintLine('info', 'ИИ ставит каждой вакансии балл 0–10. Ниже порога — не откликаемся. На hh.ru работает так же.') +
      textareaField('limits.selection_rules', HUB.snap.limits.selection_rules || '', 3, 'По одному правилу в строке', 'На что не откликаться — своими словами', { right: '<span class="sh-field-hint">для всех площадок</span>' }) +
      '<div class="sh-pills" aria-label="Примеры правил">' + RULE_EXAMPLES.map(r => '<button type="button" class="sh-pill" data-sh-action="rule-add" data-rule="' + h(r) + '">+ ' + h(r) + '</button>').join('') + '</div>';
  }
  const RULE_EXAMPLES = ['без кадровых агентств и аутстаффа', 'только продуктовые компании', 'не банки, госкомпании и казино', 'без ночных смен и переработок', 'не руководящие позиции', 'английский не выше B1', 'только оформление по ТК'];
  function addRule(rule) {
    const l = HUB.snap.limits;
    const lines = String(l.selection_rules || '').split('\n').map(x => x.trim()).filter(Boolean);
    if (lines.includes(rule)) return;
    l.selection_rules = [...lines, rule].join('\n');
    const ta = q('[data-sh-input="limits.selection_rules"]', HUB.root);
    if (ta) { ta.value = l.selection_rules; restartClass(ta, 'sh-pop'); }
    queuePathSave('limits.selection_rules', 0);
  }
  async function loadScoreSample() {
    HUB.scoreSample = [];
    try { HUB.scoreSample = (await api('/api/settings/score-sample')).scores || []; } catch (e) { /* подсказка просто скажет, что оценок нет */ }
    const box = q('#shStrictHint span', HUB.root);
    if (box) box.innerHTML = strictHint(Number(HUB.snap.limits.job_min_score) || 0);
  }
  function setStrictness(v, final) {
    const l = HUB.snap.limits;
    l.job_min_score = v;
    l.job_suitability_score = Math.min(10, v + 2);
    const out = q('[data-sh-out="limits.strictness"]', HUB.root);
    if (out) out.textContent = v.toFixed(1) + ' / 10';
    const r = q('[data-sh-range="limits.strictness"]', HUB.root);
    if (r) { r.value = v; r.style.setProperty('--p', pct(v, 0, 10).toFixed(1) + '%'); }
    const hint = q('#shStrictHint span', HUB.root);
    if (hint) hint.innerHTML = strictHint(v);
    qa('[data-sh-action="strict-preset"]', HUB.root).forEach(b => b.classList.toggle('on', Math.abs(Number(b.dataset.v) - v) < 0.01));
    queuePathSave('limits.job_min_score', final ? 0 : 400);
    // hh отбирает своим ИИ в процентах: тот же порог и режим.
    if (HUB.snap.hh && HUB.snap.hh.connected) {
      const patch = { mode: v >= 5 ? 'balance' : 'normal', min_fit: Math.round(v * 10) };
      Object.assign(hhParams(), patch);
      scheduleSave('hh-strict', () => saveHHNow({ params: patch }), final ? 0 : 600);
    }
  }
  // I/L12/L13: одни настройки писем для всех площадок, включая hh.ru
  function lettersBody() {
    const l = HUB.snap.limits;
    const labels = l.cover_letter_style_labels || {};
    const labelOf = (id) => (labels[id] || id).split('(')[0].trim();
    const styles = ['neutral', 'memorable', 'classic'].map(id => [id, labelOf(id)]);
    const cur = l.cover_letter_style || 'neutral';
    const hint = (labels[cur] || '').match(/\(([^)]+)\)/);
    const own = l.cover_letter_mode === 'own';
    const body = own
      ? textareaField('limits.cover_letter_own', l.cover_letter_own || '', 7, 'Здравствуйте! Меня заинтересовала вакансия…', 'Текст письма', { right: '<span class="sh-field-hint">одно письмо для всех, ИИ его не трогает</span>' })
      : '<div class="sh-field">' + fieldLabel('Стиль', '<span class="sh-field-hint">' + h(hint ? hint[1] : '') + '</span>') + pills('limits.cover_letter_style', styles, cur, false) + '</div>' +
        '<div class="sh-field">' + fieldLabel('Тон') + pills('limits.cover_letter_tone', [['business', 'Деловой'], ['natural', 'Естественный'], ['lively', 'Живой']], l.cover_letter_tone || 'natural', false) + '</div>' +
        textareaField('limits.cover_letter_prompt', l.cover_letter_prompt || '', 4, 'Например: пишу коротко, без восклицаний, на «вы»…', 'Мой голос', { right: '<span class="sh-field-hint">как вы пишете</span>' }) +
        inputField('limits.cover_letter_notes', l.cover_letter_notes || '', { labelTop: 'Пожелания', placeholder: 'Например: упоминай удалёнку, не пиши про зарплату' });
    return '<div class="sh-field">' + fieldLabel('Кто пишет письмо') + pills('limits.cover_letter_mode', [['ai', 'ИИ под вакансию'], ['own', 'Свой текст']], own ? 'own' : 'ai', false) + '</div>' +
      body +
      textareaField('limits.cover_letter_contacts', l.cover_letter_contacts || '', 2, 'Телеграм: @nickname\nGitHub: github.com/…', 'Контакты в конце письма', { right: '<span class="sh-field-hint">до 300 символов</span>' }) +
      hintLine('letter', 'Контакты дописываются дословно. Настройки общие для всех площадок, включая hh.ru.') +
      '<button type="button" class="sh-btn" data-sh-action="letter-preview">' + shIcon('sparkles', 15) + 'Показать пример на настоящей вакансии</button>' +
      '<div id="shLetterPreview" aria-live="polite"></div>';
  }
  async function letterPreview(btn) {
    const box = q('#shLetterPreview', HUB.root);
    if (!box) return;
    btn.disabled = true;
    box.innerHTML = '<div class="sh-hint-line">' + shIcon('sparkles', 14) + '<span>Пишу письмо… никуда не отправляется</span></div>';
    try {
      const r = await api('/api/settings/letter-preview', 'POST', {});
      box.innerHTML = '<div class="sh-letter-sample"><div class="sh-field-hint">' + h(r.title) + (r.company ? ' · ' + h(r.company) : '') + '</div><p>' + h(r.text) + '</p></div>';
    } catch (e) {
      box.innerHTML = '<div class="sh-hint-line">' + shIcon('info', 14) + '<span>' + h(e.message || 'Не получилось') + '</span></div>';
    } finally { btn.disabled = false; }
  }
  function notesBody() {
    return '<div class="sh-split">' +
      '<div class="sh-field">' + fieldLabel('Тема приложения') +
      '<div class="sh-seg" data-sh-group="app-theme">' +
      [['dark', 'Тёмная', 'moon'], ['light', 'Светлая', 'sun'], ['sys', 'Системная', 'monitor']].map(function (t) {
        const on = currentTheme() === t[0];
        return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-action="set-theme" data-theme="' + t[0] + '" aria-pressed="' + on + '">' + h(t[1]) + '</button>';
      }).join('') + '</div>' + hintLine('moon', 'Тема сохраняется в этом браузере и применяется ко всему приложению.') + '</div>' +
      '<div class="sh-field">' + fieldLabel('Первая настройка') +
      '<button type="button" class="sh-btn" data-sh-action="first-run">' + shIcon('sparkles', 15) + 'Пройти заново</button>' +
      hintLine('bolt', 'Нейросеть, должности и площадки — по шагам.') + '</div>' +
      '</div>';
  }
  function currentTheme() {
    try { return localStorage.getItem('cj-theme') || (typeof ST !== 'undefined' && ST.theme) || 'dark'; } catch (e) { return 'dark'; }
  }
  function renderGeneralSubnav() {
    const cur = HUB.ui.generalSection || 'ai';
    const active = GENERAL_SECTIONS.find(x => x.key === cur) || GENERAL_SECTIONS[0];
    return '<nav class="sh-subnav-wrap" aria-label="Разделы общих настроек">' +
      '<div class="sh-subnav" role="tablist">' +
      GENERAL_SECTIONS.map(function (sec) {
        const on = sec.key === cur;
        return '<button type="button" class="sh-subnav-btn' + (on ? ' on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-sh-action="general-section" data-sh-section="' + h(sec.key) + '">' +
          shIcon(sec.icon, 15) + '<span>' + h(sec.label) + '</span></button>';
      }).join('') +
      '</div>' +
      '<p class="sh-subnav-hint">' + h(active.hint) + '</p>' +
      '</nav>';
  }
  function renderGeneral() {
    const sec = HUB.ui.generalSection || 'ai';
    let body = '';
    if (sec === 'ai') {
      body = '<div class="sh-bento">' +
        shCard({ anchor: 'card-ai', icon: 'ai', color: '#6366F1', title: 'Нейросети и провайдеры', sub: 'Маршрутизация запросов, модели и ключи', cls: 'sh-col-7', index: 0, body: aiBody(), search: 'нейросети провайдеры gemini anthropic claude deepseek groq openai модель резервная api ключи' }) +
        shCard({ anchor: 'card-cycle', icon: 'loop', color: '#FF3B30', title: 'Отклики 24/7', sub: 'Круглосуточный конвейер по площадкам', cls: 'sh-col-5', index: 1, body: cycleBody(), search: '24/7 круглосуточно постоянный цикл расписание планировщик пауза ходов' }) +
        shCard({ anchor: 'card-distribution', icon: 'layers', color: '#0EA5E9', title: 'Распределение по площадкам', sub: 'Лимиты, включение площадок и общий дневной бюджет', cls: 'sh-col-12', index: 2, body: distributionBody(), search: 'распределение лимиты площадки hh хабр linkedin авито geekjob getmatch общий дневной лимит distribute' }) +
        '</div>';
    } else if (sec === 'filters') {
      body = '<div class="sh-bento">' +
        shCard({ anchor: 'card-selection', icon: 'stop', color: '#F43F5E', title: 'Отбор вакансий', sub: 'Формат, уровни, занятость, свежесть и дубликаты', cls: 'sh-col-6', index: 0, body: selectionBody(), search: 'отбор вакансий формат работы уровни занятость свежесть только с зарплатой один отклик в компанию дубликаты' }) +
        shCard({ anchor: 'card-queries', icon: 'tag', color: '#F59E0B', title: 'Запросы и исключения', sub: 'Должности, стоп-слова и компании-исключения', cls: 'sh-col-6', index: 1, body: queriesBody(), search: 'запросы должности стоп-слова компании исключения blacklist positions title_blacklist' }) +
        shCard({ anchor: 'card-limits', icon: 'speedometer', color: '#22C55E', title: 'Строгость отбора', sub: 'Какие вакансии ИИ пропускает к отклику', cls: 'sh-col-6', index: 2, body: strictnessBody(), search: 'лимиты оценка ии match score порог балл суточный лимит linkedin хранение история' }) +
        shCard({ anchor: 'card-letters', icon: 'letter', color: '#A855F7', title: 'Письма', sub: 'Кто пишет, стиль, тон и контакты — для всех площадок', cls: 'sh-col-6', index: 3, body: lettersBody(), search: 'сопроводительные письма стиль тон голос пожелания контакты свой текст cover letter prompt' }) +
        shCard({ anchor: 'card-resume', icon: 'resume', color: '#8FA3BF', title: 'Моё резюме', sub: 'PDF, по которому ИИ пишет письма на площадках без своего резюме', cls: 'sh-col-12', index: 4, body: resumeSlot('primary'), search: 'резюме pdf основное загрузить заменить cv' }) +
        '</div>';
    } else {
      body = '<div class="sh-bento">' +
        shCard({ anchor: 'card-notes', icon: 'sliders', color: '#F97316', title: 'Приложение', sub: 'Тема оформления', cls: 'sh-col-12', index: 0, body: notesBody(), search: 'тема оформление первая настройка мастер' }) +
        '</div>';
    }
    return renderGeneralSubnav() + body;
  }

  /* ────────────────────────────── HH tab ────────────────────────────── */
  function hhParams() { return HUB.snap.hh.schedule.params || {}; }
  // Очередь категорий опыта: первой — та, куда попадает стаж в профессии;
  // лимит откликов тратится слева направо.
  const HH_BUCKET = { noExperience: 'без опыта', between1And3: '1–3 года', between3And6: '3–6 лет', moreThan6: 'более 6 лет' };
  function hhExperienceQueue() {
    const e = (HUB.snap.hh && HUB.snap.hh.experience) || {};
    const queue = e.queue || [];
    if (!queue.length) return hintLine('briefcase', 'Опыт: уровни в Общих не выбраны — ищем по всем вакансиям.');
    const steps = queue.map((b, i) => '<span class="sh-xq' + (i === 0 ? ' main' : '') + '" style="--i:' + i + '">' + h(HH_BUCKET[b] || b) + '</span>').join('<span class="sh-xq-arrow" aria-hidden="true">→</span>');
    return '<div class="sh-xq-line">' + shIcon('briefcase', 14) + '<span class="sh-xq-cap">Опыт по очереди</span>' + steps +
      (e.profession ? '<span class="sh-xq-note">первой — по стажу в профессии: ' + h(e.profession) + '</span>' : '') + '</div>';
  }
  function hhLabelSalary(p) {
    const cur = p.currency || 'RUR';
    return p.salary > 0 ? 'от ' + shNum(p.salary) + ' ' + curSym(cur) : 'Любая';
  }
  function hhLabelGeo(p) {
    const parts = [];
    if (p.city_any) parts.push('Все города');
    else if ((p.city || []).length) parts.push(p.city.slice(0, 2).join(', ') + ((p.city || []).length > 2 ? ' +' + (p.city.length - 2) : ''));
    if ((p.reloc || []).length) parts.push('переезд: ' + p.reloc.length);
    return parts.join(' · ') || 'Любая география';
  }
  function hhLabelConditions(p) {
    const parts = [];
    if (p.schedule) parts.push((HH_SCHEDULE.find(s => s[0] === p.schedule) || [])[1] || p.schedule);
    if (p.skip_tests) parts.push('без тестов');
    if (p.title_only) parts.push('только в названии');
    if (p.accr) parts.push('аккредитованные IT');
    return parts.join(' · ') || 'Любой график';
  }
  function hhQueriesBody() {
    const queries = hhParams().queries || [];
    const counts = HUB.hhCounts || null;
    return '<div class="sh-query-chips" data-sh-query-list>' +
      (queries.length ? queries.map((text, i) => {
        let cnt = null;
        if (counts && Object.prototype.hasOwnProperty.call(counts, text)) cnt = counts[text];
        return '<span class="sh-query-chip" data-sh-query-index="' + i + '" data-sh-query-text="' + h(text) + '">' +
          '<span class="sh-query-text">' + h(text) + '</span>' +
          '<span class="sh-query-count mono' + (counts === null ? ' loading' : '') + '" data-sh-query-count="' + i + '">' + (counts === null ? '[…]' : cnt != null ? '[' + shNum(cnt) + ']' : '[—]') + '</span>' +
          '<button type="button" class="sh-query-x" data-sh-action="hh-remove-query" data-index="' + i + '" aria-label="Удалить запрос ' + h(text) + '">' + shUI('close', 11) + '</button></span>';
      }).join('') : '<span class="sh-query-empty">Запросов пока нет — добавьте первый.</span>') +
      '</div>' +
      '<form class="sh-query-add" data-sh-form="hh-query"><input class="sh-input" name="query" placeholder="Например, Python Backend" autocomplete="off" aria-label="Новый ключевой запрос">' +
      '<button type="submit" class="sh-btn primary sm">' + shUI('plus', 13) + 'Добавить запрос</button></form>';
  }
  function hhAccountBody() {
    const hh = HUB.snap.hh;
    const selected = hhParams().resume_id || '';
    const resumes = hh.resumes || [];
    const rows = resumes.length ? '<div class="sh-resumes">' +
      resumes.map(r => '<button type="button" class="sh-resume-opt' + (selected === r.id ? ' on' : '') + '" data-sh-action="hh-set-resume" data-id="' + h(r.id || '') + '">' +
        '<span class="sh-resume-ic">' + shIcon('resume', 15) + '</span><span class="sh-resume-txt"><b>' + h(r.title || 'Резюме') + '</b><small>' + h(r.status || 'на hh.ru') + '</small></span>' +
        '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>').join('') +
      (resumes.length > 1 ? '<button type="button" class="sh-resume-opt' + (!selected ? ' on' : '') + '" data-sh-action="hh-set-resume" data-id="">' +
        '<span class="sh-resume-ic">' + shIcon('layers', 15) + '</span><span class="sh-resume-txt"><b>Все резюме по очереди</b><small>чередовать при откликах</small></span>' +
        '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>' : '') + '</div>'
      : '<div class="sh-empty-line">' + shIcon('resume', 18) + '<span>Резюме пока не загружены — обновите данные hh.ru.</span></div>';
    return rows + toggleRow('hh.schedule.bump', 'Поднимать резюме', 'каждые 4 часа, пока приложение открыто', hh.schedule.bump);
  }
  function hhQueriesCardBody() {
    const queries = hhParams().queries || [];
    const counts = HUB.hhCounts;
    const total = counts ? Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0) : null;
    const base = (HUB.snap.search && HUB.snap.search.positions) || [];
    return (base.length ? hintLine('tag', 'Сначала ищем по должностям из <button type="button" class="sh-link" data-sh-action="goto-general-filters">Общих</button>: ' + h(base.join(', ')) + '. Запросы ниже — дополнительно.') : '') +
      '<div data-sh-region="hh-queries">' + hhQueriesBody() + '</div>' +
      '<div class="sh-inline-note"><span>Суммарно по запросам: <b class="mono" id="shQueriesTotal">' + (total == null ? '—' : shNum(total)) + '</b> вакансий</span>' +
      '<button type="button" class="sh-mini-link" data-sh-action="hh-refresh-counts">' + shUI('refresh', 12) + ' обновить счётчики</button></div>';
  }
  function hhScheduleBody() {
    const sched = HUB.snap.hh.schedule;
    const continuous = !!HUB.snap.limits.continuous_cycle_enabled;
    const days = Array.isArray(sched.days) ? sched.days.map(String) : [];
    const hours = Array.isArray(sched.hours) ? sched.hours.map(String) : [];
    const hoursHtml = '<div class="sh-hours" data-sh-group="hh.schedule.hours">' + Array.from({ length: 24 }, (_, hh) => {
      const on = hours.includes(String(hh));
      return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-multi="hh.schedule.hours" data-sh-value="' + hh + '" aria-pressed="' + on + '" aria-label="' + hh + ':00">' + hh + '</button>';
    }).join('') + '</div>';
    const note = continuous
      ? '<div class="sh-warn-line">' + shUI('loop', 14) + '<span>Включён режим 24/7 (Общие → ИИ и отклики): отклики идут по кругу, дневной лимит сохраняется.</span></div>'
      : hintLine('calendar', 'Отклики идут в выбранные дни и часы; дневной лимит делится между заходами.');
    if (continuous) return note;
    return '<div class="sh-field">' + fieldLabel('Дни недели') + pills('hh.schedule.days', WEEKDAYS.map((d, i) => [String(i), d]), days, true) + '</div>' +
      '<div class="sh-field">' + fieldLabel('Часы заходов', '<span class="sh-field-hint">' + (hours.length ? hours.length + ' заходов' : 'не выбрано') + '</span>') + hoursHtml + '</div>' +
      note;
  }
  function hhMessagesBody() {
    const sched = HUB.snap.hh.schedule;
    const bots = !!sched.reply;
    const opts = [['off', 'Не переписываться', 'ИИ только откликается, переписку ведёте вы — безопаснее всего'], ['bots', 'Только с чат-ботами', 'ИИ отвечает роботам работодателей, людям — вы · рекомендуем']];
    return '<div class="sh-field">' + fieldLabel('Переписка', replierLine(sched)) +
      '<div class="sh-choice2" data-sh-group="hh.schedule.reply">' + opts.map(o => {
        const on = (o[0] === 'bots') === bots;
        return '<button type="button" class="sh-choice' + (on ? ' on' : '') + '" data-sh-choose="hh.schedule.reply" data-sh-value="' + o[0] + '" aria-pressed="' + on + '"><b>' + h(o[1]) + '</b><small>' + h(o[2]) + '</small></button>';
      }).join('') + '</div></div>' +
      (bots ? toggleRow('hh.schedule.remind', 'Напоминать о себе, если 2 дня тишина', 'ИИ напишет работодателю, если тот не ответил', sched.remind) : '') +
      toggleRow('hh.schedule.notify', 'Сообщать о новых ответах', 'раз в полчаса проверять чаты', sched.notify) +
      '<details class="sh-adv"><summary>Тексты автоответов</summary><div class="sh-stack">' +
      textareaField('hh.schedule.chat_farewell', sched.chat_farewell || '', 2, 'Если работодатель отказал…', 'Прощальное сообщение') +
      textareaField('hh.schedule.chat_bump', sched.chat_bump || '', 2, 'Например: коротко, без извинений', 'Пожелания к напоминанию о себе') +
      '</div></details>';
  }
  // K4: работает ли автоответчик — одной строкой
  function replierLine(sched) {
    if (!sched.reply) return '';
    const r = sched.replier || {};
    const since = r.started ? new Date(r.started).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
    const text = { wait: 'автоответчик работает' + (since ? ' с ' + since : ''), captcha: 'автоответчик ждёт капчу', code: 'автоответчик ждёт код входа', input: 'автоответчик ждёт ответа', error: 'автоответчик остановился с ошибкой' }[r.stage] || 'автоответчик запустится в течение минуты';
    return '<span class="sh-field-hint">' + h(text) + '</span>';
  }

  /* ─────────── подсказки фильтров: пишешь название — сохраняется ID ─────────── */
  const SUG_LABELS = (() => { try { return JSON.parse(localStorage.getItem('cj-suggest-labels') || '{}'); } catch (e) { return {}; } })();
  const SUG_DICTS = ['hh_role', 'hh_industry', 'hh_metro'];
  function sugRemember(kind, id, title) {
    (SUG_LABELS[kind] = SUG_LABELS[kind] || {})[id] = title;
    try { localStorage.setItem('cj-suggest-labels', JSON.stringify(SUG_LABELS)); } catch (e) { /* ignore */ }
  }
  function sugValues(path, sep) {
    const v = getPath(HUB.snap, path);
    return Array.isArray(v) ? v.map(String) : String(v || '').split(sep).map(x => x.trim()).filter(Boolean);
  }
  function sugChips(path, kind, vals, tone) {
    return vals.map(id => '<span class="sh-tag ' + tone + '" data-sh-sug-item="' + h(id) + '">' + h((SUG_LABELS[kind] || {})[id] || id) +
      '<button type="button" data-sh-sug-remove="' + h(id) + '" aria-label="Убрать">' + shUI('close', 11) + '</button></span>').join('');
  }
  // sep задаёт хранение строкой (отрасли «;», метро «,»); без него — список
  function suggestField(path, kind, label, placeholder, o) {
    o = o || {};
    const sep = o.sep || ',';
    const vals = sugValues(path, sep);
    return '<div class="sh-field sh-suggest" data-sh-sug="' + h(path) + '" data-kind="' + h(kind) + '" data-sep="' + h(sep) + '" data-tone="' + (o.tone || 'info') + '">' +
      fieldLabel(label, sep === 'point' ? '' : '<span class="sh-count-badge" data-sh-sug-count>' + vals.length + '</span>') +
      '<div class="sh-chip-box">' + sugChips(path, kind, vals, o.tone || 'info') +
      '<input type="text" data-sh-sug-input placeholder="' + h(placeholder) + '" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="' + h(label) + '"></div>' +
      '<div class="sh-suggest-list" role="listbox" hidden></div></div>';
  }
  function sugSet(field, vals) {
    const path = field.dataset.shSug;
    const sep = field.dataset.sep;
    const cur = getPath(HUB.snap, path);
    setPath(HUB.snap, path, Array.isArray(cur) ? vals : vals.join(sep === ';' ? '; ' : ', '));
    qa('.sh-tag', field).forEach(t => t.remove());
    const input = q('[data-sh-sug-input]', field);
    input.insertAdjacentHTML('beforebegin', sugChips(path, field.dataset.kind, vals, field.dataset.tone));
    const count = q('[data-sh-sug-count]', field);
    count.textContent = String(vals.length);
    restartClass(count, 'sh-pop');
    if (field.dataset.sep === 'point') return;
    queuePathSave(path, 0);
  }
  function sugClose(field) {
    const list = q('.sh-suggest-list', field);
    if (list) list.hidden = true;
    const input = q('[data-sh-sug-input]', field);
    if (input) input.setAttribute('aria-expanded', 'false');
  }
  function sugRender(field, items, note) {
    const list = q('.sh-suggest-list', field);
    HUB.ui.sugItems = items;
    list.innerHTML = items.length ? items.map((it, i) =>
      '<button type="button" class="sh-suggest-item" role="option" data-sh-sug-pick="' + i + '">' +
      (it.color ? '<i class="sh-suggest-dot" style="background:' + h(it.color) + '"></i>' : '') +
      '<span>' + h(it.title) + (it.sub ? '<small>' + h(it.sub) + '</small>' : '') + '</span></button>').join('')
      : '<div class="sh-suggest-empty">' + h(note || 'Ничего не нашлось') + '</div>';
    list.hidden = false;
    q('[data-sh-sug-input]', field).setAttribute('aria-expanded', 'true');
  }
  async function sugFetch(field, kind, text) {
    const seq = HUB.ui.sugSeq = (HUB.ui.sugSeq || 0) + 1;
    try {
      const res = await api('/api/suggest?kind=' + encodeURIComponent(kind) + '&q=' + encodeURIComponent(text));
      if (seq === HUB.ui.sugSeq) sugRender(field, res.items || []);
    } catch (e) {
      if (seq === HUB.ui.sugSeq) sugRender(field, [], e.message || 'Площадка не ответила');
    }
  }
  function sugPick(field, it) {
    const input = q('[data-sh-sug-input]', field);
    input.value = '';
    sugClose(field);
    if (field.dataset.sep === 'point') { nearSet(it.lat, it.lng, nearRadius(), it.title); return; }
    sugRemember(field.dataset.kind, String(it.id), it.title);
    const vals = sugValues(field.dataset.shSug, field.dataset.sep);
    if (!vals.includes(String(it.id))) vals.push(String(it.id));
    sugSet(field, vals);
    input.focus();
  }
  // названия уже сохранённых ID справочников hh — один запрос на поле
  function sugHydrate() {
    qa('[data-sh-sug]', HUB.root).forEach(field => {
      const kind = field.dataset.kind;
      if (!SUG_DICTS.includes(kind) || field.dataset.sep === 'point') return;
      const ids = sugValues(field.dataset.shSug, field.dataset.sep).filter(id => /^[0-9.]+$/.test(id) && !(SUG_LABELS[kind] || {})[id]);
      if (!ids.length) return;
      api('/api/suggest?kind=' + kind + '&ids=' + encodeURIComponent(ids.join(','))).then(res => {
        Object.entries(res.labels || {}).forEach(([id, title]) => sugRemember(kind, id, title));
        qa('[data-sh-sug-item]', field).forEach(tag => {
          const title = (SUG_LABELS[kind] || {})[tag.dataset.shSugItem];
          if (title) tag.firstChild.textContent = title;
        });
      }).catch(() => {});
    });
  }
  function sugClick(target) {
    const pick = target.closest('[data-sh-sug-pick]');
    if (pick) { sugPick(pick.closest('[data-sh-sug]'), HUB.ui.sugItems[Number(pick.dataset.shSugPick)]); return true; }
    const rm = target.closest('[data-sh-sug-remove]');
    if (rm) {
      const field = rm.closest('[data-sh-sug]');
      sugSet(field, sugValues(field.dataset.shSug, field.dataset.sep).filter(v => v !== rm.dataset.shSugRemove));
      return true;
    }
    qa('.sh-suggest-list:not([hidden])', HUB.root).forEach(l => { if (!l.parentNode.contains(target)) sugClose(l.parentNode); });
    return false;
  }
  function sugInput(t) {
    const field = t.closest('[data-sh-sug]');
    clearTimeout(HUB.ui.sugTimer);
    const text = t.value.trim();
    if (text.length < 2) { sugClose(field); return; }
    HUB.ui.sugTimer = setTimeout(() => sugFetch(field, field.dataset.kind, text), 300);
  }
  function sugKeydown(e, t) {
    const field = t.closest('[data-sh-sug]');
    if (e.key === 'Escape') { sugClose(field); return; }
    if (e.key === 'ArrowDown') { const first = q('.sh-suggest-item', field); if (first) { e.preventDefault(); first.focus(); } return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const list = q('.sh-suggest-list', field);
    if (field.dataset.sep === 'point' && t.value.trim().length >= 3) {
      clearTimeout(HUB.ui.sugTimer);
      sugFetch(field, 'address', t.value.trim()); // адрес — только по Enter
    } else if (!list.hidden && HUB.ui.sugItems && HUB.ui.sugItems.length) {
      sugPick(field, HUB.ui.sugItems[0]);
    }
  }

  /* ─────────── «Искать рядом»: точка + радиус → рамка hh и сортировка ─────────── */
  const NEAR_KEYS = ['top_lat', 'bottom_lat', 'left_lng', 'right_lng', 'sort_point_lat', 'sort_point_lng'];
  const KM_LAT = 111.32;
  function nearRadius() {
    const p = hhParams();
    if (p.top_lat != null && p.bottom_lat != null) return Math.max(1, Math.min(30, Math.round((p.top_lat - p.bottom_lat) / 2 * KM_LAT)));
    return HUB.ui.nearRadius || 5;
  }
  function nearBox(lat, lng, r) {
    const dLat = r / KM_LAT;
    const dLng = r / (KM_LAT * Math.max(0.05, Math.cos(lat * Math.PI / 180)));
    const f = v => Math.round(v * 1e6) / 1e6;
    return { top_lat: f(lat + dLat), bottom_lat: f(lat - dLat), left_lng: f(lng - dLng), right_lng: f(lng + dLng), sort_point_lat: f(lat), sort_point_lng: f(lng) };
  }
  function nearSet(lat, lng, r, title) {
    const p = hhParams();
    const patch = lat == null ? Object.fromEntries(NEAR_KEYS.map(k => [k, null])) : nearBox(lat, lng, r);
    // без точки сортировка «по расстоянию» не работает — включаем и выключаем вместе
    if (lat != null && !p.order_by) patch.order_by = 'distance';
    if (lat == null && p.order_by === 'distance') patch.order_by = '';
    Object.assign(p, patch);
    if (title != null) HUB.ui.nearTitle = title;
    const body = q('[data-sh-near]', HUB.root);
    if (body) body.outerHTML = nearBody();
    scheduleSave('hh-near', () => saveHHNow({ params: patch }).then(() => refreshStatusSoon()), 450);
  }
  // карта OSM без библиотек: тайлы вокруг точки, круг радиуса, клик — новая точка
  function nearMap(lat, lng, r) {
    const z = Math.max(3, Math.min(16, Math.floor(Math.log2(156543.03 * Math.cos(lat * Math.PI / 180) * 80 / (r * 1000)))));
    const n = 256 * Math.pow(2, z);
    const x = (lng + 180) / 360 * n;
    const s = Math.sin(lat * Math.PI / 180);
    const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    const rPx = r * 1000 / (156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z));
    const W = 1024, H = 240, max = Math.pow(2, z);
    let tiles = '';
    for (let tx = Math.floor((x - W / 2) / 256); tx <= Math.floor((x + W / 2) / 256); tx++) {
      for (let ty = Math.floor((y - H / 2) / 256); ty <= Math.floor((y + H / 2) / 256); ty++) {
        if (ty < 0 || ty >= max) continue;
        tiles += '<img alt="" draggable="false" src="https://tile.openstreetmap.org/' + z + '/' + ((tx % max) + max) % max + '/' + ty + '.png" style="left:' + Math.round(tx * 256 - x + W / 2) + 'px;top:' + Math.round(ty * 256 - y + H / 2) + 'px">';
      }
    }
    return '<div class="sh-map" data-sh-map data-z="' + z + '" data-x="' + x + '" data-y="' + y + '" aria-hidden="true">' +
      '<div class="sh-map-tiles">' + tiles + '</div>' +
      '<span class="sh-map-circle" style="width:' + Math.round(rPx * 2) + 'px;height:' + Math.round(rPx * 2) + 'px"></span><span class="sh-map-pin"></span>' +
      '<span class="sh-map-copy">© OpenStreetMap</span>' +
      '<div class="sh-map-fail">Карта не загрузилась — выберите станцию метро или найдите адрес выше.</div></div>';
  }
  function nearMapClick(el, e) {
    const rect = el.getBoundingClientRect();
    const z = Number(el.dataset.z), n = 256 * Math.pow(2, z);
    const X = Number(el.dataset.x) + (e.clientX - rect.left - rect.width / 2);
    const Y = Number(el.dataset.y) + (e.clientY - rect.top - rect.height / 2);
    const lng = X / n * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / n))) * 180 / Math.PI;
    nearSet(lat, lng, nearRadius(), '');
  }
  function nearBody() {
    const p = hhParams();
    const has = p.sort_point_lat != null && p.sort_point_lng != null;
    const r = nearRadius();
    const lat = has ? p.sort_point_lat : 55.7558, lng = has ? p.sort_point_lng : 37.6173;
    const where = HUB.ui.nearTitle ? '«' + HUB.ui.nearTitle + '»' : 'точки ' + lat.toFixed(4) + ', ' + lng.toFixed(4);
    return '<div class="sh-stack" data-sh-near>' +
      suggestField('hh.near', 'hh_metro', 'Адрес или станция метро', 'Станция — подсказки сразу, адрес — Enter', { sep: 'point' }) +
      '<div class="sh-near-map' + (has ? '' : ' off') + '">' + nearMap(lat, lng, r) + '</div>' +
      '<div class="sh-field"><div class="sh-field-label"><span>Радиус</span><span class="sh-field-hint" data-sh-near-out>' + r + ' км</span></div>' +
      '<input class="sh-range" type="range" min="1" max="30" step="1" value="' + r + '" style="--p:' + pct(r, 1, 30).toFixed(1) + '%" data-sh-near-radius aria-label="Радиус поиска, км"></div>' +
      (has
        ? hintLine('geo', h('Ищем вакансии в ' + r + ' км от ' + where + ', ближние — первыми.')) +
          '<button type="button" class="sh-btn ghost sm" data-sh-action="near-clear">Искать везде</button>'
        : hintLine('geo', 'Точка не выбрана — расстояние не учитываем. Нажмите на карту или выберите станцию.')) +
      '</div>';
  }
  function nearRadiusInput(t, final) {
    const r = Number(t.value);
    HUB.ui.nearRadius = r;
    t.style.setProperty('--p', pct(r, 1, 30).toFixed(1) + '%');
    const out = q('[data-sh-near-out]', HUB.root);
    if (out) out.textContent = r + ' км';
    const p = hhParams();
    const has = p.sort_point_lat != null && p.sort_point_lng != null;
    const lat = has ? p.sort_point_lat : 55.7558, lng = has ? p.sort_point_lng : 37.6173;
    if (final && has) { nearSet(lat, lng, r); return; }
    const box = q('.sh-near-map', HUB.root);
    if (box && final) box.innerHTML = nearMap(lat, lng, r);
    const map = q('[data-sh-map]', HUB.root), circle = q('.sh-map-circle', HUB.root);
    if (map && circle) {
      const px = 2 * r * 1000 / (156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, Number(map.dataset.z)));
      circle.style.width = circle.style.height = Math.round(px) + 'px';
    }
  }


  /* ─────────── Резюме: места для PDF с перетаскиванием ─────────── */
  const RESUME_META = {
    primary: { title: 'Основное резюме', sub: 'По нему ИИ пишет письма и оценивает вакансии на Хабре, Авито, GeekJob и GetMatch' },
    linkedin: { title: 'Резюме для LinkedIn', sub: 'Английский PDF: Easy Apply прикладывает его к отклику' },
    telegram_ru: { title: 'Русское', sub: 'Уходит HR, если вакансия на русском' },
    telegram_en: { title: 'Английское', sub: 'Уходит HR, если вакансия на английском' },
    extra: { title: 'Ещё файл', sub: 'Для кнопки «👋 + 📎» в Telegram' }
  };
  const DOC_SVG = '<svg class="sh-doc" viewBox="0 0 40 48" aria-hidden="true"><path class="sh-doc-body" d="M7 2h19l11 11v31a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path class="sh-doc-fold" d="M26 2v11h11"/><path class="sh-doc-lines" d="M11 22h18M11 28h18M11 34h11"/></svg>';
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ'; }
  function fmtWhen(iso) {
    const d = new Date(iso), now = new Date();
    const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
    if (days === 0) return 'обновлено сегодня';
    if (days === 1) return 'обновлено вчера';
    return 'обновлено ' + d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  function resumeState() { return HUB.resume || null; }
  function resumeLoad(force) {
    if (HUB.resumePromise && !force) return HUB.resumePromise;
    HUB.resumePromise = api('/api/resume/slots').then(res => {
      HUB.resume = { slots: res.slots || {}, extra: res.extra || [], preview: (HUB.resume || {}).preview || {} };
      qa('[data-sh-drop]', HUB.root).forEach(z => resumeRefresh(z.dataset.shDrop));
      qa('[data-sh-resume-info]', HUB.root).forEach(el => { el.outerHTML = resumeInfo(el.dataset.shResumeInfo); });
      const ex = q('[data-sh-resume-extra]', HUB.root);
      if (ex) ex.outerHTML = resumeExtraList();
    }).catch(() => { HUB.resumePromise = null; });
    return HUB.resumePromise;
  }
  function resumeSlot(kind) {
    const m = RESUME_META[kind];
    const st = resumeState() && resumeState().slots[kind];
    const has = !!(st && st.exists);
    let meta;
    if (kind === 'extra') meta = 'Перетащите PDF сюда или выберите файл';
    else if (!resumeState()) meta = 'Загружаю…';
    else if (has) meta = st.name + ' · ' + fmtSize(st.size) + ' · ' + fmtWhen(st.updated_at) + (st.default ? ' · взят запасной' : '');
    else meta = 'Перетащите PDF сюда или выберите файл';
    const own = has && !st.default;
    return '<div class="sh-drop' + (has ? ' has' : '') + (kind === 'extra' ? ' sm' : '') + '" data-sh-drop="' + kind + '">' +
      '<input type="file" accept="application/pdf,.pdf" hidden data-sh-drop-input>' +
      '<span class="sh-drop-doc">' + DOC_SVG + '<i class="sh-drop-scan"></i>' +
      '<svg class="sh-drop-ring" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" pathLength="1"/><path d="M7.5 12.5l3 3 6-6.5" pathLength="1"/></svg></span>' +
      '<span class="sh-drop-txt"><b>' + h(m.title) + '</b><small data-sh-drop-meta aria-live="polite" title="' + h(meta) + '">' + h(meta) + '</small><small class="sh-drop-sub">' + h(m.sub) + '</small></span>' +
      '<span class="sh-drop-acts">' +
      (has && kind !== 'extra' ? '<button type="button" class="sh-btn ghost sm" data-sh-action="resume-view" data-kind="' + kind + '">Текст</button>' : '') +
      '<button type="button" class="sh-btn outline sm" data-sh-action="resume-pick">' + (has && kind !== 'extra' ? 'Заменить' : 'Выбрать PDF') + '</button>' +
      (own && kind !== 'primary' && kind !== 'extra' ? '<button type="button" class="sh-icon-btn" data-sh-action="resume-delete" data-kind="' + kind + '" aria-label="Убрать: ' + h(m.title) + '">' + shUI('trash', 14) + '</button>' : '') +
      '</span></div>';
  }
  function resumeRefresh(kind, cls) {
    const zone = q('[data-sh-drop="' + kind + '"]', HUB.root);
    if (!zone) return;
    zone.outerHTML = resumeSlot(kind);
    if (!cls) return;
    const fresh = q('[data-sh-drop="' + kind + '"]', HUB.root);
    restartClass(fresh, cls);
    setTimeout(() => fresh.classList.remove(cls), 1400);
  }
  // по чему ИИ пишет письма на площадке без своего места для резюме
  const RESUME_ON = { habr: 'Хабр Карьере', avito: 'Авито', geekjob: 'GeekJob', getmatch: 'GetMatch' };
  function resumeInfo(platform) {
    const st = resumeState() && resumeState().slots.primary;
    const label = RESUME_ON[platform] || platform;
    const line = !resumeState() ? 'Загружаю…'
      : st && st.exists ? 'Основное резюме · ' + st.name + ' · ' + fmtWhen(st.updated_at)
      : 'Основное резюме не загружено — без него письма не пишутся.';
    return '<div class="sh-stack" data-sh-resume-info="' + h(platform) + '">' +
      '<div class="sh-resume-src">' + shIcon('resume', 18) + '<span><b>' + h(line) + '</b><small>Письма и оценка вакансий на ' + h(label) + ' — по нему. Своё резюме с площадки пока не читаем.</small></span></div>' +
      '<div class="sh-row-btns">' + (st && st.exists ? '<button type="button" class="sh-btn ghost sm" data-sh-action="resume-view" data-kind="primary">Посмотреть текст</button>' : '') +
      '<button type="button" class="sh-btn outline sm" data-sh-action="goto-resume">' + (st && st.exists ? 'Заменить в Общих' : 'Загрузить в Общих') + '</button></div></div>';
  }
  function resumeExtraList() {
    const extra = (resumeState() && resumeState().extra) || [];
    return '<div class="sh-stack" data-sh-resume-extra>' +
      (extra.length ? '<div class="sh-file-list">' + extra.map(f =>
        '<div class="sh-file">' + shIcon('resume', 15) + '<span>' + h(f.name) + '<small>' + fmtSize(f.size) + '</small></span>' +
        '<button type="button" class="sh-icon-btn" data-sh-action="resume-extra-delete" data-name="' + h(f.name) + '" aria-label="Удалить ' + h(f.name) + '">' + shUI('trash', 14) + '</button></div>').join('') + '</div>' : '') +
      resumeSlot('extra') + '</div>';
  }
  function linkedinRead() {
    const pv = resumeState() && resumeState().preview.linkedin;
    if (!pv) return '<div class="sh-ai-read" data-sh-ai-read></div>';
    return '<div class="sh-ai-read on" data-sh-ai-read><div class="sh-field-label"><span>Что прочитал ИИ</span><span class="sh-field-hint">' + pv.chars + ' символов</span></div>' +
      (pv.name ? '<div class="sh-ai-name">' + h(pv.name) + '</div>' : '') +
      (pv.skills.length ? '<div class="sh-spec-tags">' + pv.skills.map((s, i) => '<span class="sh-tag info" style="--i:' + i + '">' + h(s) + '</span>').join('') + '</div>'
        : '<div class="sh-empty-line">' + shIcon('tag', 18) + '<span>Навыков не нашёл — проверьте, что PDF с текстом, а не картинкой.</span></div>') + '</div>';
  }
  async function resumeReadLinkedin() {
    const zone = q('[data-sh-drop="linkedin"]', HUB.root);
    if (zone) zone.classList.add('scanning');
    try {
      resumeState().preview.linkedin = await api('/api/resume/preview?kind=linkedin');
      const box = q('[data-sh-ai-read]', HUB.root);
      if (box) box.outerHTML = linkedinRead();
    } catch (e) { /* без превью карточка всё равно рабочая */ }
    if (zone) zone.classList.remove('scanning');
  }
  async function resumeCheck(file) {
    if (!file) return 'Файл не выбран';
    if (file.size > 20 * 1024 * 1024) return 'Файл больше 20 МБ — его не примут';
    const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    if (String.fromCharCode.apply(null, head) !== '%PDF-') return 'Это не PDF — нужен файл в формате PDF';
    return '';
  }
  function resumeFail(zone, msg) {
    zone.classList.remove('busy');
    restartClass(zone, 'bad');
    setTimeout(() => zone.classList.remove('bad'), 700);
    const m = q('[data-sh-drop-meta]', zone);
    if (m) { m.textContent = msg; m.classList.add('err'); }
  }
  function resumeSend(url, file, zone) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', url);
      x.upload.onprogress = ev => { if (ev.lengthComputable) zone.style.setProperty('--prog', (ev.loaded / ev.total).toFixed(3)); };
      x.onload = () => {
        let d = null;
        try { d = JSON.parse(x.responseText); } catch (e) { /* not json */ }
        if (x.status < 300) resolve(d); else reject(new Error((d && d.detail) || 'Не загрузилось'));
      };
      x.onerror = () => reject(new Error('Нет связи с приложением'));
      const fd = new FormData();
      fd.append('file', file);
      x.send(fd);
    });
  }
  async function resumeUpload(zone, file) {
    const kind = zone.dataset.shDrop;
    const err = await resumeCheck(file);
    if (err) { resumeFail(zone, err); return; }
    zone.classList.add('busy');
    restartClass(zone, 'dropped');
    zone.style.setProperty('--prog', '0');
    try {
      if (kind === 'extra') {
        await resumeSend('/api/telegram/resumes', file, zone);
        await resumeLoad(true);
        toastHub('<b>Файл добавлен</b> — ' + h(file.name));
        return;
      }
      const res = await resumeSend('/api/resume/upload?kind=' + kind, file, zone);
      resumeState().slots[kind] = res.slot;
      resumeRefresh(kind, 'done');
      undoToast('<b>' + h(RESUME_META[kind].title) + '</b> — загружено', kind);
      if (kind === 'linkedin') resumeReadLinkedin();
      if (kind === 'primary') qa('[data-sh-resume-info]', HUB.root).forEach(el => { el.outerHTML = resumeInfo(el.dataset.shResumeInfo); });
    } catch (e) { resumeFail(zone, e.message); }
  }
  function undoToast(html, kind) {
    toastHub(html + ' <button type="button" class="sh-toast-btn" data-sh-undo-resume="' + kind + '">Отменить</button>', 5000);
  }
  async function resumeUndo(kind) {
    try {
      const res = await api('/api/resume/undo?kind=' + kind, 'POST');
      resumeState().slots[kind] = res.slot;
      resumeRefresh(kind, 'done');
      if (kind === 'linkedin') resumeReadLinkedin();
      toastHub('<b>Вернули прежний файл</b>');
    } catch (e) { toastHub('<b>Не получилось отменить</b> — ' + h(e.message || '')); }
  }
  async function resumeDelete(kind) {
    try {
      const res = await api('/api/resume/' + kind, 'DELETE');
      resumeState().slots[kind] = res.slot;
      resumeRefresh(kind);
      if (kind === 'linkedin') { resumeState().preview.linkedin = null; const b = q('[data-sh-ai-read]', HUB.root); if (b) b.outerHTML = linkedinRead(); }
      undoToast('<b>' + h(RESUME_META[kind].title) + '</b> — убрано', kind);
    } catch (e) { toastHub('<b>Не убрали</b> — ' + h(e.message || '')); }
  }
  async function resumeExtraDelete(btn) {
    if (!btn.classList.contains('confirm')) { // файл удаляется насовсем — второй нажим подтверждает
      btn.classList.add('confirm');
      btn.setAttribute('aria-label', 'Нажмите ещё раз, чтобы удалить');
      setTimeout(() => btn.classList.remove('confirm'), 3000);
      return;
    }
    try {
      await api('/api/telegram/resumes/' + encodeURIComponent(btn.dataset.name), 'DELETE');
      await resumeLoad(true);
    } catch (e) { toastHub('<b>Не удалили</b> — ' + h(e.message || '')); }
  }
  async function resumeView(kind) {
    openOverlay('<div class="sh-drawer sh-drawer-wide" role="dialog" aria-modal="true" aria-label="Текст резюме">' +
      '<div class="sh-drawer-head">' + icTile('resume', '#8FA3BF') + '<div class="sh-card-titles"><h2>' + h(RESUME_META[kind].title) + '</h2><p>Тот же текст, по которому ИИ пишет письма</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<div class="sh-drawer-body" id="shDrawerBody"><div class="sh-loading"><span class="sh-skeleton"></span><span>Читаю PDF…</span></div></div></div>', false);
    HUB.ui.drawer = 'resume';
    const body = q('#shDrawerBody', HUB.root);
    try {
      const pv = await api('/api/resume/preview?kind=' + kind);
      if (!body.isConnected) return;
      body.innerHTML = (pv.name ? '<div class="sh-ai-name">' + h(pv.name) + '</div>' : '') +
        (pv.skills.length ? '<div class="sh-spec-tags">' + pv.skills.map((s, i) => '<span class="sh-tag info" style="--i:' + i + '">' + h(s) + '</span>').join('') + '</div>' : '') +
        (pv.chars ? '<pre class="sh-resume-text">' + h(pv.text) + '</pre>' : '<div class="sh-empty-line">' + shIcon('resume', 18) + '<span>В PDF нет текста — похоже, это картинка. ИИ его не прочитает, сохраните резюме как текстовый PDF.</span></div>');
    } catch (e) {
      if (body.isConnected) body.innerHTML = '<div class="sh-empty-line">' + h(e.message || 'Не прочиталось') + '</div>';
    }
  }
  // перетаскивание файла: места «примагничивают» — ближайшее к курсору подсвечено
  function dragHasFiles(e) { return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')); }
  function dropZones() { return HUB.root ? qa('[data-sh-drop]', HUB.root).filter(z => z.offsetParent) : []; }
  function dragEnd() {
    document.body.classList.remove('sh-dragging');
    dropZones().forEach(z => z.classList.remove('near'));
  }
  function onDragOver(e) {
    if (!dragHasFiles(e)) return;
    const zones = dropZones();
    if (!zones.length) return;
    e.preventDefault();
    document.body.classList.add('sh-dragging');
    clearTimeout(HUB.ui.dragTimer);
    HUB.ui.dragTimer = setTimeout(dragEnd, 250); // dragover идёт непрерывно; затих — файл унесли
    let best = null, bd = Infinity;
    zones.forEach(z => {
      const r = z.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
      if (d < bd) { bd = d; best = z; }
    });
    const near = bd < 140 ? best : null;
    zones.forEach(z => z.classList.toggle('near', z === near));
    e.dataTransfer.dropEffect = near ? 'copy' : 'none';
  }
  function onDrop(e) {
    if (!dragHasFiles(e) || !dropZones().length) return;
    e.preventDefault(); // иначе браузер откроет PDF вместо приложения
    const zone = dropZones().find(z => z.classList.contains('near'));
    dragEnd();
    if (zone) resumeUpload(zone, e.dataTransfer.files[0]);
  }

  function hhExtraFiltersBody() {
    const p = hhParams();
    const workdays = [
      ['FIVE_ON_TWO_OFF', '5/2'], ['TWO_ON_TWO_OFF', '2/2'], ['SIX_ON_ONE_OFF', '6/1'],
      ['THREE_ON_THREE_OFF', '3/3'], ['FOUR_ON_FOUR_OFF', '4/4'], ['FOUR_ON_THREE_OFF', '4/3'],
      ['FOUR_ON_TWO_OFF', '4/2'], ['THREE_ON_TWO_OFF', '3/2'], ['TWO_ON_ONE_OFF', '2/1'],
      ['ONE_ON_THREE_OFF', '1/3'], ['ONE_ON_TWO_OFF', '1/2'], ['WEEKEND', 'Выходные'],
      ['FLEXIBLE', 'Гибкий'], ['OTHER', 'Другой']
    ];
    const labels = [
      ['not_from_agency', 'Без агентств'], ['low_performance', 'Мало откликов'], ['accept_labor_contract', 'Трудовой договор'],
      ['with_address', 'С адресом'], ['internship', 'Стажировка'], ['night_shifts', 'Ночные смены'],
      ['accept_handicapped', 'Для людей с инвалидностью'], ['accept_kids', 'Для детей'], ['accept_teens', 'Для подростков']
    ];
    return '<div class="sh-field">' + fieldLabel('Рабочие дни', '<span class="sh-field-hint">график сменности hh.ru</span>') +
      pills('hh.schedule.params.work_schedule_by_days', workdays, p.work_schedule_by_days || [], true) + '</div>' +
      '<div class="sh-field">' + fieldLabel('Метки вакансий', '<span class="sh-field-hint">фильтры hh.ru</span>') + pills('hh.schedule.params.labels', labels, p.labels || [], true) + '</div>' +
      '<details class="sh-adv"><summary>Роли, компании, отрасли и метро</summary><div class="sh-stack">' +
      '<div class="sh-split">' +
      suggestField('hh.schedule.params.professional_role_ids', 'hh_role', 'Профессиональные роли', 'Например, программист') +
      suggestField('hh.schedule.params.employer_ids', 'hh_company', 'Только эти компании', 'Название компании') +
      '</div>' +
      suggestField('hh.schedule.params.excluded_employer_ids', 'hh_company', 'Не откликаться в компании', 'Название компании', { tone: 'danger' }) +
      '<div class="sh-split">' +
      suggestField('hh.schedule.params.industry', 'hh_industry', 'Отрасли', 'Например, банк', { sep: ';' }) +
      suggestField('hh.schedule.params.metro', 'hh_metro', 'Станции метро', 'Например, Курская', { sep: ',' }) +
      '</div>' +
      '<div class="sh-split">' +
      toggleRow('hh.schedule.params.no_magic', 'Без автоматического расширения поиска', 'Не расширять запросы синонимами', !!p.no_magic) +
      toggleRow('hh.schedule.params.premium', 'Только премиум-вакансии', 'Фильтр hh.ru', !!p.premium) +
      '</div>' +
      toggleRow('hh.schedule.params.email_employer', 'Письмо на почту работодателя', 'Вместе с откликом, без отдельной проверки', !!p.email_employer) +
      '</div></details>';
  }
  function renderHH() {
    if (!isPlatformConnected('hh')) return platformGateHtml('hh');
    const p = hhParams();
    return platformShell('hh', {
      search: [{ anchor: 'hh-queries', icon: 'tag', color: '#F59E0B', title: 'Запросы', sub: 'По каждому запросу — живой счётчик вакансий на hh.ru', badge: (p.queries || []).length + ' активных', body: hhQueriesCardBody(), search: 'ключевые запросы hh python backend fastapi добавить запрос счётчики' }],
      filters: [
        '<div class="sh-col-12">' + generalFiltersNote('headhunter') + hhExperienceQueue() + '</div>' +
        '<div class="sh-hh-filters sh-col-12">' +
        shFilterCard({ drawer: 'hh-salary', anchor: 'hh-salary', icon: 'wallet', color: '#22C55E', title: 'Зарплата', sub: 'Минимум и валюта', value: hhLabelSalary(p), index: 2 }) +
        shFilterCard({ drawer: 'hh-geo', anchor: 'hh-geo', icon: 'geo', color: '#06B6D4', title: 'Где', sub: 'Город, переезд, удалёнка', value: hhLabelGeo(p), index: 3 }) +
        shFilterCard({ drawer: 'hh-conditions', anchor: 'hh-conditions', icon: 'briefcase', color: '#0EA5E9', title: 'График и выдача', sub: 'График, тесты, поиск в названии, сортировка', value: hhLabelConditions(p), index: 4 }) +
        '</div>'
      ],
      resume: [{ anchor: 'hh-account', icon: 'resume', color: '#8FA3BF', title: 'Резюме с hh.ru', sub: 'С каким резюме откликаться', body: hhAccountBody(), search: 'hh.ru резюме поднимать' },
        '<div class="sh-col-12">' + shFilterCard({ drawer: 'hh-profile', anchor: 'hh-profile', icon: 'user', color: '#A78BFA', title: 'Анкета о себе · ' + profileFilled(), sub: 'Ответы ИИ на тесты и вопросы работодателей', value: profileSummary(), hint: 'Пустые поля ИИ не использует', index: 1 }) + '</div>'],
      messages: [{ anchor: 'hh-chat', icon: 'letter', color: '#F97316', title: 'Чат с работодателем', sub: 'Переписка, напоминания и уведомления', body: hhMessagesBody(), search: 'hh чат переписка автоответ боты уведомления прощание напоминание' }],
      schedule: [{ anchor: 'hh-schedule', icon: 'calendar', color: '#F97316', title: 'Когда откликаться', sub: 'Дни и часы заходов', body: hhScheduleBody(), search: 'расписание hh дни часы заходы' }],
      more: [
        { anchor: 'hh-near', icon: 'geo', color: '#10B981', title: 'Искать рядом', sub: 'Точка на карте и радиус — ближние вакансии первыми', body: nearBody(), search: 'рядом карта радиус метро адрес расстояние координаты точка' },
        { anchor: 'hh-extra', icon: 'filter', color: '#0EA5E9', title: 'Редкие фильтры hh.ru', sub: 'Рабочие дни, метки, роли, компании, отрасли, метро', body: hhExtraFiltersBody(), search: 'hh фильтры рабочие дни сменность метки роли компании отрасли метро no_magic премиум' }
      ]
    });
  }

  /* ────────────────────────────── Telegram tab ────────────────────────────── */
  function tgWatchBody() {
    const w = HUB.snap.telegram_watch || {};
    const tg = HUB.snap.telegram || {};
    const defaults = (w.default_keywords || []).slice(0, 6);
    const running = !!w.running;
    const warn = w.enabled && !running ? '<div class="sh-warn-line">' + shUI('info', 14) + '<span>Сбор постов включён, но парсер сейчас не запущен — он поднимется вместе с планировщиком.</span></div>' : '';
    return toggleRow('watch.enabled', 'Собирать новые посты', 'Парсер слушает каналы в реальном времени', w.enabled) + warn +
      '<div class="sh-field">' + fieldLabel('Ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="watch.keywords">' + (w.keywords || []).length + '</span>') +
      chipBox('watch.keywords', w.keywords || [], 'info', 'Добавить слово…') +
      (defaults.length && !(w.keywords || []).length ? '<div class="sh-field-hint sh-mt6">По умолчанию из должностей: ' + h(defaults.join(', ')) + '</div>' : '') + '</div>' +
      '<div class="sh-field">' + fieldLabel('Стоп-слова', '<span class="sh-count-badge" data-sh-chip-count="watch.stop_words">' + (w.stop_words || []).length + '</span>') +
      chipBox('watch.stop_words', w.stop_words || [], 'danger', 'Добавить стоп-слово…') + '</div>' +
      '<div class="sh-split">' +
      toggleRow('watch.llm_vacancy_filter', 'ИИ-фильтр вакансий', 'Проверять соответствие должности и стека', w.llm_vacancy_filter) +
      toggleRow('watch.preview_before_send', 'Показывать текст перед отправкой', 'Автоотправка готовит черновик', w.preview_before_send) +
      toggleRow('watch.night_to_morning', 'Ночные вакансии — утром', 'Откладывать уведомления до утра', w.night_to_morning) +
      '</div>' +
      '<div class="sh-mini-grid sh-mini-grid-3">' +
      inputField('telegram.max_post_age_days', tg.max_post_age_days, { type: 'number', min: 1, max: 30, labelTop: 'Смотреть посты за последние', suffix: 'дней', mono: true }) +
      '<div class="sh-field"><div class="sh-field-label"><span>Парсер</span></div><div class="sh-window-line">' + (running ? 'работает' : 'не запущен') + (w.last_post_at ? ' · последний пост ' + h(fmtShort(w.last_post_at)) : '') + '</div></div>' +
      '</div>';
  }
  function tgChannelsBody(list) {
    list = list || 'channels';
    const tg = HUB.snap.telegram || {};
    const channels = tg[list] || [];
    const counts = tg.channel_counts || {};
    const ckey = s => String(s || '').trim().replace(/^@/, '').toLowerCase();
    const countMap = {};
    Object.keys(counts).forEach(k => { countMap[ckey(k)] = counts[k]; });
    return '<div class="sh-channel-list" data-sh-channel-list>' + (channels.length ? channels.map(function (c) {
      const clean = String(c).replace(/^@/, '');
      const count = countMap[ckey(clean)] || 0;
      return '<div class="sh-channel">' +
        '<span class="sh-channel-ava">' + shIcon('channels', 15) + '</span>' +
        '<span class="sh-channel-meta"><b>@' + h(clean) + '</b><small><a class="sh-channel-link" href="https://t.me/' + encodeURIComponent(clean) + '" target="_blank" rel="noopener noreferrer">открыть канал ↗</a></small></span>' +
        '<span class="sh-channel-count"><span>' + shNum(count) + '</span><small>постов</small></span>' +
        '<button type="button" class="sh-mini-x" data-sh-action="tg-remove-channel" data-list="' + list + '" data-channel="' + h(clean) + '" aria-label="Убрать канал @' + h(clean) + '">' + shUI('close', 13) + '</button>' +
        '</div>';
    }).join('') : '<div class="sh-empty-line">' + shIcon('channels', 18) + '<span>Каналов пока нет — добавьте первый публичный канал.</span></div>') + '</div>' +
      '<form class="sh-query-add" data-sh-form="tg-channel" data-list="' + list + '"><input class="sh-input" name="channel" placeholder="@канал или t.me/…" autocomplete="off" aria-label="Добавить канал">' +
      '<button type="submit" class="sh-btn primary sm">' + shUI('plus', 13) + 'Добавить канал</button></form>' +
      hintLine('info', list === 'web_channels'
        ? 'Читаются раз в час с открытой страницы t.me/s/… — без подписки и без аккаунта. Почта из проверенных вакансий попадает в Базу, письма пишет «Почтальон».'
        : 'Все добавленные каналы активны; чтобы выключить канал — уберите его из списка.');
  }
  function tgAutoBody() {
    const tg = HUB.snap.telegram || {};
    const hourOpts = [['', '—']].concat(Array.from({ length: 24 }, (_, i) => [String(i), String(i).padStart(2, '0') + ':00']));
    return toggleRow('telegram.auto_message', 'Автоотправка сообщений', 'Писать HR без ручного подтверждения', tg.auto_message) +
      toggleRow('telegram.smart_greeting', 'ИИ-приветствие', 'Адаптировать первый текст под вакансию', tg.smart_greeting) +
      '<div class="sh-mini-grid sh-mini-grid-3">' +
      inputField('telegram.daily_message_limit', tg.daily_message_limit, { type: 'number', min: 1, max: 200, labelTop: 'Сообщений в сутки', suffix: 'не больше', mono: true }) +
      selectField('telegram.active_hours_start', hourOpts, tg.active_hours_start == null ? '' : String(tg.active_hours_start), 'Активен с', { attrs: ' data-sh-nullable="start"' }) +
      selectField('telegram.active_hours_end', hourOpts, tg.active_hours_end == null ? '' : String(tg.active_hours_end), 'Активен до', { attrs: ' data-sh-nullable="end"' }) +
      '</div>' +
      textareaField('telegram.intro_message_template', tg.intro_message_template || '', 4, 'Здравствуйте! Увидел вакансию…', 'Шаблон первого сообщения');
  }
  function renderTelegram() {
    if (!isPlatformConnected('telegram')) return platformGateHtml('telegram');
    const tg = HUB.snap.telegram || {};
    return platformShell('telegram', {
      search: [{ anchor: 'tg-watch', icon: 'filter', color: '#8B5CF6', title: 'Какие посты брать', sub: 'Ключевые слова, стоп-слова и отсев ИИ', body: tgWatchBody(), search: 'telegram парсер ключевые слова стоп-слова ии отсев' }],
      filters: [{ anchor: 'tg-channels', icon: 'channels', color: '#0EA5E9', title: 'Каналы и чаты', sub: 'Откуда брать вакансии', badge: (tg.channels || []).length + ' каналов', body: tgChannelsBody(), search: 'telegram каналы чаты добавить канал' },
        { anchor: 'tg-web-channels', icon: 'channels', color: '#0EA5E9', title: 'Каналы без подписки', sub: 'Только почты из вакансий, читаются через веб', badge: (tg.web_channels || []).length + ' каналов', body: tgChannelsBody('web_channels'), search: 'telegram каналы без подписки почта веб' }],
      resume: [{ anchor: 'tg-resume', icon: 'resume', color: '#8FA3BF', title: 'Резюме для откликов в Telegram', sub: 'Файл уходит HR вместе с сообщением — по языку вакансии',
        body: '<div class="sh-split">' + resumeSlot('telegram_ru') + resumeSlot('telegram_en') + '</div>' +
          '<div class="sh-field-label"><span>Ещё файлы</span><span class="sh-field-hint">для кнопки «👋 + 📎»</span></div>' + resumeExtraList(),
        search: 'telegram резюме pdf русское английское файлы' }],
      messages: [{ anchor: 'tg-auto', icon: 'letter', color: '#F97316', title: 'Первое сообщение HR', sub: 'Лимит, часы активности и шаблон', body: tgAutoBody(), search: 'telegram автосообщения hr лимит часы шаблон приветствие' }]
    });
  }

  /* ────────────────────────────── Platform filters (общие для площадок) ────────────────────────────── */
  const CATALOG_META = {
    habr_career: { catalog: 'habr', field: 'specialization_ids', title: 'Специализации', hint: 'Каталог Хабр Карьеры: выберите направления — поиск пойдёт по каждому.', fallback: 174 },
    geekjob: { catalog: 'geekjob', field: 'search_tags', title: 'Специализации и технологии', hint: 'Теги GeekJob сохраняются как ID через запятую; выберите нужные в каталоге.', fallback: 436 },
    getmatch: { catalog: 'getmatch', field: 'specializations', title: 'Специализации', hint: 'Коды специализаций GetMatch из каталога.', fallback: 49 }
  };
  // Что из Общих сайт фильтрует сам, что частично, чего на сайте нет.
  // Источник — FILTER_SUPPORT в src/job_sources/filters.py (через снимок).
  const GENERAL_FILTERS = [['formats', 'Формат'], ['levels', 'Уровень'], ['employment', 'Занятость'], ['period', 'Свежесть'], ['salary', 'С зарплатой']];
  const SUPPORT_TIP = { remote: 'только «Удалённо»', single: 'один вариант за раз' };
  function generalFiltersNote(source) {
    const sup = ((HUB.snap && HUB.snap.filter_support) || {})[source] || {};
    const chips = GENERAL_FILTERS.map(([key, label]) => {
      const v = sup[key];
      const tone = v === true ? 'on' : v ? 'part' : 'off';
      const tip = v === true ? 'сайт фильтрует сам' : v ? 'частично: ' + (SUPPORT_TIP[v] || v) : 'на этом сайте такого фильтра нет';
      return '<span class="sh-gf ' + tone + '" title="' + h(tip) + '">' + (tone === 'on' ? shUI('check', 11) : '') + h(label) + '</span>';
    }).join('');
    return '<div class="sh-gf-note">' + hintLine('filter', 'Формат, уровень, занятость, свежесть и «только с зарплатой» — из <button type="button" class="sh-link" data-sh-action="goto-general-filters">Общих</button>, одни на все площадки.') +
      '<div class="sh-gf-chips">' + chips + '</div></div>';
  }
  function platformCatalogIds(source, p) {
    const meta = CATALOG_META[source];
    if (!meta) return [];
    if (meta.field === 'search_tags') return String(p.search_tags || '').split(',').map(x => x.trim()).filter(Boolean);
    return Array.isArray(p[meta.field]) ? p[meta.field].map(String) : [];
  }
  function platformCatalogBody(source) {
    const p = (HUB.snap.platform || {})[source] || {};
    const meta = CATALOG_META[source];
    if (!meta) return '';
    const ids = platformCatalogIds(source, p);
    const cat = HUB.catalogs[meta.catalog] || [];
    const tags = ids.map(id => {
      const found = cat.find(x => String(x.id) === String(id));
      return '<span class="sh-tag info">' + h(found ? found.title : '#' + id) +
        '<button type="button" data-sh-action="platform-cat-remove" data-source="' + h(source) + '" data-id="' + h(id) + '" aria-label="Убрать ' + h(found ? found.title : id) + '">' + shUI('close', 11) + '</button></span>';
    }).join('');
    return '<div class="sh-field">' + fieldLabel(meta.title, '<span class="sh-field-hint">выбрано: ' + ids.length + '</span>') +
      (tags ? '<div class="sh-spec-tags">' + tags + '</div>' : '<div class="sh-empty-line">' + shIcon('tag', 18) + '<span>Не выбрано — ищем по всем специализациям.</span></div>') +
      '<button type="button" class="sh-btn outline w mt10" data-sh-drawer="catalog:' + h(source) + '">' + shUI('layers', 14) + ' Выбрать из каталога</button></div>' +
      hintLine('tag', meta.hint + ' В каталоге ' + (cat.length || meta.fallback) + ' направлений.');
  }
  function platformKeywordsField(source, p) {
    return '<div class="sh-field">' + fieldLabel('Ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="platform.' + h(source) + '.search_positions">' + (p.search_positions || []).length + '</span>') +
      chipBox('platform.' + source + '.search_positions', p.search_positions || [], 'info', 'Например, Python, Backend…') + '</div>';
  }

  const AVITO_TAGS = [['daily_pay', 'Ежедневные выплаты'], ['until_17', 'До 17:00'], ['no_heavy_lifting', 'Без тяжёлых нагрузок'], ['start_tomorrow', 'Начать завтра']];

  /* ────────────────────────────── Habr tab ────────────────────────────── */
  function renderHabr() {
    if (!isPlatformConnected('habr')) return platformGateHtml('habr');
    const p = HUB.snap.platform.habr_career || {};
    return platformShell('habr', {
      resume: [{ anchor: 'habr-resume', icon: 'resume', color: '#F59E0B', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('habr'), search: 'резюме pdf письма оценка' }],
      search: [{ anchor: 'habr-search', icon: 'code', color: '#38BDF8', title: 'Должности и специализации', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('habr_career', p) + platformCatalogBody('habr_career'), search: 'хабр ключевые слова специализации каталог' }],
      filters: [{ anchor: 'habr-filters', icon: 'filter', color: '#F59E0B', title: 'Фильтры Хабра', sub: 'Зарплата, навыки, города и компании',
        body: generalFiltersNote('habr_career') +
          '<div class="sh-split">' +
          inputField('platform.habr_career.salary_min', p.salary_min, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
          selectField('platform.habr_career.salary_currency', [['RUR', '₽ Рубль'], ['EUR', '€ Евро'], ['USD', '$ Доллар'], ['KZT', '₸ Тенге'], ['UAH', '₴ Гривна']], p.salary_currency || 'RUR', 'Валюта') +
          '</div>' +
          '<div class="sh-split">' +
          suggestField('platform.habr_career.skill_ids', 'habr_skill', 'Навыки', 'Например, Redis') +
          suggestField('platform.habr_career.location_ids', 'habr_city', 'Города', 'Например, Москва', { tone: 'amber' }) +
          '</div>' +
          suggestField('platform.habr_career.company_ids', 'habr_company', 'Только эти компании', 'Название компании'),
        search: 'хабр фильтры опыт квалификация занятость зарплата валюта навыки города компании' }]
    });
  }

  /* ────────────────────────────── LinkedIn tab ────────────────────────────── */
  function renderLinkedIn() {
    if (!isPlatformConnected('linkedin')) return platformGateHtml('linkedin');
    const p = HUB.snap.platform.linkedin || {};
    return platformShell('linkedin', {
      resume: [{ anchor: 'li-resume', icon: 'resume', color: '#0A66C2', title: 'Резюме для LinkedIn', sub: 'PDF для Easy Apply и писем на LinkedIn', body: resumeSlot('linkedin') + linkedinRead(), search: 'linkedin резюме pdf easy apply английское' }],
      search: [{ anchor: 'li-search', icon: 'search', color: '#0A66C2', title: 'Должности', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('linkedin', p), search: 'linkedin должности ключевые слова' }],
      filters: [{ anchor: 'li-filters', icon: 'filter', color: '#38BDF8', title: 'Фильтры LinkedIn', sub: 'Где, сортировка и компании',
        body: generalFiltersNote('linkedin') +
          suggestField('platform.linkedin.locations', 'li_geo', 'Страны и города', 'Например, Berlin', { tone: 'amber' }) +
          selectField('platform.linkedin.sort_by', [['', 'По соответствию'], ['DD', 'Сначала новые']], p.sort_by || '', 'Сортировка') +
          suggestField('platform.linkedin.company_ids', 'li_company', 'Только эти компании', 'Название компании, например Revolut'),
        search: 'linkedin страны города формат опыт занятость сортировка компании свежесть' }]
    });
  }

  /* ────────────────────────────── Avito tab ────────────────────────────── */
  function renderAvito() {
    if (!isPlatformConnected('avito')) return platformGateHtml('avito');
    const p = HUB.snap.platform.avito || {};
    return platformShell('avito', {
      resume: [{ anchor: 'av-resume', icon: 'resume', color: '#00AAFF', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('avito'), search: 'резюме pdf письма оценка' }],
      search: [{ anchor: 'av-search', icon: 'search', color: '#00AAFF', title: 'Должности', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('avito', p), search: 'авито ключевые слова должности' }],
      filters: [{ anchor: 'av-filters', icon: 'filter', color: '#10B981', title: 'Фильтры Авито', sub: 'Точный опыт, график, зарплата и особенности',
        body: generalFiltersNote('avito') +
          '<div class="sh-mini-grid sh-mini-grid-3">' +
          selectField('platform.avito.qualification', [['', 'По уровню из Общих'], ['no_experience', 'Без опыта'], ['under_1_year', 'До года'], ['over_1_year', 'От года'], ['over_3_years', 'От 3 лет'], ['over_5_years', 'От 5 лет']], p.qualification || '', 'Опыт') +
          selectField('platform.avito.employment_type', [['', 'Как в Общих'], ['temporary', 'Временная']], p.employment_type || '', 'Занятость') +
          selectField('platform.avito.schedule', [['', 'Любой график'], ['fixed', 'Фиксированный'], ['flexible', 'Гибкий'], ['shift', 'Сменный'], ['rotation', 'Вахта']], p.schedule || '', 'График') +
          '</div>' +
          '<div class="sh-split">' +
          inputField('platform.avito.salary_min', p.salary_min, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
          inputField('platform.avito.salary_max', p.salary_max, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата до', suffix: '₽', mono: true }) +
          '</div>' +
          '<div class="sh-field">' + fieldLabel('Особенности') + pills('platform.avito.tags', AVITO_TAGS, p.tags || [], true) + '</div>',
        search: 'авито опыт занятость график формат удалённо гибрид офис зарплата особенности выплаты' }]
    });
  }

  /* ────────────────────────────── GeekJob tab ────────────────────────────── */
  function renderGeekJob() {
    if (!isPlatformConnected('geekjob')) return platformGateHtml('geekjob');
    const p = HUB.snap.platform.geekjob || {};
    return platformShell('geekjob', {
      resume: [{ anchor: 'geekjob-resume', icon: 'resume', color: '#65B762', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('geekjob'), search: 'резюме pdf письма оценка' }],
      search: [{ anchor: 'geekjob-search', icon: 'code', color: '#65B762', title: 'Должности и специализации', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('geekjob', p) + platformCatalogBody('geekjob'), search: 'geekjob ключевые слова специализации теги' }],
      filters: [{ anchor: 'geekjob-filters', icon: 'filter', color: '#65B762', title: 'Фильтры GeekJob', sub: 'Зарплата, сортировка, переезд и агентства',
        body: generalFiltersNote('geekjob') +
          '<div class="sh-split">' +
          inputField('platform.geekjob.min_salary', p.min_salary, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
          selectField('platform.geekjob.sort', [[0, 'По соответствию'], [1, 'По дате'], [2, 'По зарплате']], String(p.sort || 0), 'Сортировка') +
          '</div>' +
          '<div class="sh-split">' +
          toggleRow('platform.geekjob.relocate', 'С переездом', 'Показывать вакансии с релокацией', p.relocate) +
          toggleRow('platform.geekjob.exclude_agencies', 'Без агентств', 'Скрывать кадровые агентства', p.exclude_agencies) +
          '</div>',
        search: 'geekjob формат удалённо офис занятость зарплата сортировка переезд агентства свежесть' }]
    });
  }

  /* ────────────────────────────── GetMatch tab ────────────────────────────── */
  function renderGetMatch() {
    if (!isPlatformConnected('getmatch')) return platformGateHtml('getmatch');
    const p = HUB.snap.platform.getmatch || {};
    return platformShell('getmatch', {
      resume: [{ anchor: 'getmatch-resume', icon: 'resume', color: '#8B5CF6', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('getmatch'), search: 'резюме pdf письма оценка' }],
      search: [{ anchor: 'getmatch-search', icon: 'search', color: '#8B5CF6', title: 'Должности и специализации', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('getmatch', p) + platformCatalogBody('getmatch'), search: 'getmatch ключевые слова специализации' }],
      filters: [{ anchor: 'getmatch-filters', icon: 'filter', color: '#8B5CF6', title: 'Фильтры GetMatch', sub: 'Зарплата от',
        body: generalFiltersNote('getmatch') +
          inputField('platform.getmatch.salary', p.salary || '', { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }),
        search: 'getmatch регион формат опыт уровень зарплата свежесть' }]
    });
  }

  const RENDERERS = { general: renderGeneral, hh: renderHH, telegram: renderTelegram, habr: renderHabr, linkedin: renderLinkedIn, avito: renderAvito, geekjob: renderGeekJob, getmatch: renderGetMatch };

  /* ────────────────────────────── Drawers / modals ────────────────────────────── */
  function draftChipBox(field, items, tone, placeholder, opts) {
    opts = opts || {};
    return '<div class="sh-chip-box" data-sh-draft-chip-box="' + h(field) + '">' +
      (items || []).map(v => '<span class="sh-tag ' + (tone || '') + '">' + h(v) + '<button type="button" data-sh-draft-chip-remove="' + h(field) + '" data-sh-value="' + h(v) + '" aria-label="Убрать ' + h(v) + '">' + shUI('close', 11) + '</button></span>').join('') +
      '<input type="text" data-sh-draft-chip-add="' + h(field) + '" placeholder="' + h(placeholder || 'Добавить…') + '" autocomplete="off" aria-label="' + h(placeholder || 'Добавить') + '"' + (opts.list ? ' list="' + h(opts.list) + '"' : '') + '>' +
      '</div>';
  }
  function draftRange(field, label, min, max, step, suffix, displayFn) {
    const d = HUB.ui.drawerDraft || {};
    const val = Number(d[field] || 0);
    const disp = displayFn ? displayFn(val) : val + (suffix || '');
    return '<div class="sh-field">' + fieldLabel(label, '<output class="sh-range-val mono" data-sh-draft-out="' + h(field) + '">' + h(disp) + '</output>') +
      '<input type="range" class="sh-range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-sh-draft-range="' + h(field) + '" style="--p:' + pct(val, min, max).toFixed(1) + '%" aria-label="' + h(label) + '">' +
      '<div class="sh-range-scale"><span>' + h(min) + '</span><span>' + h(max) + '</span></div></div>';
  }
  function draftPills(field, options, draftKey, multi, current) {
    const sel = multi ? (current || []) : [current];
    return '<div class="sh-pills" data-sh-draft-group="' + h(draftKey) + '">' + options.map(function (o) {
      const v = Array.isArray(o) ? o[0] : o;
      const l = Array.isArray(o) ? o[1] : o;
      const on = sel.map(String).includes(String(v));
      return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" ' + (multi ? 'data-sh-draft-multi' : 'data-sh-draft-single') + '="' + h(draftKey) + '" data-sh-value="' + h(v) + '" aria-pressed="' + on + '">' + h(l) + '</button>';
    }).join('') + '</div>';
  }
  function draftToggle(field, title, sub) {
    const d = HUB.ui.drawerDraft || {};
    return '<div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">' + h(title) + '</div>' + (sub ? '<div class="sh-row-sub">' + h(sub) + '</div>' : '') + '</div>' +
      '<button type="button" class="sh-switch" role="switch" aria-checked="' + (d[field] ? 'true' : 'false') + '" aria-label="' + h(title) + '" data-sh-draft-toggle="' + h(field) + '"><i></i></button></div>';
  }
  /* L17: анкета о себе — кнопками, а не полями */
  const PROFILE_PICK = {
    relocate: ['Нет', 'Да', 'Возможен'],
    trips: ['Нет', 'Иногда', 'Да'],
    english: ['Не владею', 'A1 — Начальный', 'A2 — Элементарный', 'B1 — Средний', 'B2 — Средне-продвинутый', 'C1 — Продвинутый', 'C2 — В совершенстве'],
    citizenship: ['Россия', 'Беларусь', 'Казахстан', 'Узбекистан', 'Киргизия', 'Армения', 'Другое'],
  };
  const PROFILE_PH = { salary: 'например, 200000', start: 'например, сразу или через 2 недели', city: 'например, Москва', years: 'например, 2 года 3 мес.', education: 'например, высшее техническое' };
  const PROFILE_LONG = ['reason', 'strengths', 'about'];
  function profileData() { return (HUB.snap.hh && HUB.snap.hh.profile) || { fields: {}, values: {} }; }
  function profileFilled() {
    const p = profileData(), keys = Object.keys(p.fields);
    return keys.filter(k => String(p.values[k] || '').trim()).length + ' из ' + (keys.length || 12);
  }
  function profileSummary() {
    const v = profileData().values;
    const bits = [v.years && 'опыт ' + v.years, v.english && 'английский ' + v.english, v.relocate && 'переезд: ' + String(v.relocate).toLowerCase(), v.salary && 'от ' + shNum(Number(String(v.salary).replace(/\D/g, '')) || 0) + ' ₽'].filter(Boolean);
    return bits.length ? bits.join(' · ') : 'Не заполнена';
  }
  function profileFromResume() { try { return JSON.parse(localStorage.getItem('cj-prof-src') || '[]'); } catch (e) { return []; } }
  function profileDrawerBody() {
    const p = profileData(), d = HUB.ui.drawerDraft || {}, src = profileFromResume();
    const label = (k, extra) => '<div class="sh-field-label"><span>' + h(String(p.fields[k] || k).replace(', ₽', ' (₽)')) + '</span>' +
      (src.includes(k) && d[k] === p.values[k] && d[k] ? '<span class="sh-from-resume">из резюме</span>' : '') + (extra || '') + '</div>';
    const keys = Object.keys(p.fields);
    return '<div class="sh-hint-line">' + shUI('info', 14) + '<span>Ответы уходят ИИ, когда работодатель спрашивает в тесте или чате. Пустые поля не используются.</span></div>' +
      keys.map(k => {
        if (PROFILE_PICK[k]) {
          const opts = PROFILE_PICK[k].concat(d[k] && !PROFILE_PICK[k].includes(d[k]) ? [d[k]] : []);
          return '<div class="sh-field">' + label(k) + draftPills(k, [['', 'Не указано']].concat(opts.map(o => [o, o])), k, false, d[k] || '') + '</div>';
        }
        if (PROFILE_LONG.includes(k)) return '<div class="sh-field">' + label(k) + '<textarea class="sh-textarea" rows="2" maxlength="500" data-sh-draft-text="' + h(k) + '">' + h(d[k] || '') + '</textarea></div>';
        return '<div class="sh-field">' + label(k) + '<input class="sh-input" maxlength="500" data-sh-draft-text="' + h(k) + '" value="' + h(d[k] || '') + '" placeholder="' + h(PROFILE_PH[k] || '') + '"' + (k === 'salary' ? ' inputmode="numeric"' : '') + '></div>';
      }).join('');
  }
  const DRAWERS = {
    'hh-profile': {
      icon: 'user', color: '#A78BFA', title: 'Анкета о себе', sub: 'Чего нет в резюме hh — ИИ отвечает по этим данным',
      draft() { return clone(profileData().values); },
      render: profileDrawerBody,
      async save(draft) {
        const before = profileData().values;
        const src = profileFromResume().filter(k => draft[k] === before[k]); // поправили руками — уже не «из резюме»
        localStorage.setItem('cj-prof-src', JSON.stringify(src));
        const r = await fetch('/api/hh/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
        HUB.snap.hh.profile = j;
        return 'Анкета сохранена — ' + profileFilled();
      }
    },
    'hh-salary': {
      icon: 'wallet', color: '#22C55E', title: 'Зарплата', sub: 'Минимальная зарплата и валюта — «только с зарплатой» в Общих',
      render() {
        const d = HUB.ui.drawerDraft || {};
        return draftRange('salary', 'Минимальная зарплата', 0, 600000, 10000, '', v => v > 0 ? shNum(v) + ' ' + curSym(d.currency || 'RUR') : 'Любая') +
          '<div class="sh-field"><div class="sh-field-label"><span>Валюта</span></div>' + draftPills('currency', [['RUR', '₽ Рубль'], ['USD', '$ Доллар'], ['EUR', '€ Евро']], 'currency', false, d.currency || 'RUR') + '</div>' +
          '<p class="sh-draft-hint">Порог применяется ко всем запросам hh.ru; 0 — без ограничения.</p>';
      },
      apply() { return ['salary', 'currency']; }
    },
    'hh-geo': {
      icon: 'geo', color: '#06B6D4', title: 'География', sub: 'Город и переезд — формат работы в Общих',
      render() {
        const d = HUB.ui.drawerDraft || {};
        const areas = (typeof D !== 'undefined' && Array.isArray(D.areas)) ? D.areas : [];
        return '<div class="sh-field">' + fieldLabel('Города поиска', '<span class="sh-field-hint">пусто — во всех городах</span>') +
          draftChipBox('city', d.city || [], 'info', 'Начните вводить город…', { list: 'shAreasList' }) +
          '<datalist id="shAreasList">' + areas.map(a => '<option value="' + h(a) + '"></option>').join('') + '</datalist></div>' +
          draftToggle('city_any', 'Удалёнка из любых городов', 'Удалённые вакансии — без привязки к списку городов') +
          '<div class="sh-field">' + fieldLabel('Города для переезда') + draftChipBox('reloc', d.reloc || [], 'amber', 'Например, Москва…') + '</div>';
      },
      apply() { return ['city', 'city_any', 'reloc']; }
    },
    'hh-conditions': {
      icon: 'briefcase', color: '#0EA5E9', title: 'График и выдача', sub: 'Занятость, опыт и свежесть — в Общих',
      render() {
        const d = HUB.ui.drawerDraft || {};
        return '<div class="sh-split">' +
          selectField('draft:schedule', HH_SCHEDULE, d.schedule || '', 'График', { attrs: ' data-sh-draft-select="schedule"' }) +
          selectField('draft:order_by', HH_ORDER, d.order_by || '', 'Сортировка', { attrs: ' data-sh-draft-select="order_by"' }) +
          '</div>' +
          draftToggle('skip_tests', 'Пропускать вакансии с тестом', 'Не тратить отклики на тестовые') +
          draftToggle('title_only', 'Искать только в названии', 'Не искать по описанию вакансии') +
          draftToggle('accr', 'Только аккредитованные IT-компании', 'Фильтр hh.ru');
      },
      apply() { return ['schedule', 'order_by', 'skip_tests', 'title_only', 'accr']; }
    }
  };
  function openDrawer(type) {
    const def = DRAWERS[type];
    if (!def) return;
    HUB.ui.lastFocus = document.activeElement;
    HUB.ui.drawer = type;
    HUB.ui.drawerDraft = def.draft ? def.draft() : clone(hhParams());
    const html = '<div class="sh-drawer" role="dialog" aria-modal="true" aria-label="' + h(def.title) + '">' +
      '<div class="sh-drawer-head">' + icTile(def.icon, def.color) +
      '<div class="sh-card-titles"><h2>' + h(def.title) + '</h2><p>' + h(def.sub) + '</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<div class="sh-drawer-body" id="shDrawerBody">' + def.render() + '</div>' +
      '<div class="sh-drawer-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="apply-drawer">Применить</button></div></div>';
    openOverlay(html, false);
  }
  function refreshDrawerBody() {
    if (!HUB.ui.drawer) return;
    const box = q('#shDrawerBody', HUB.root);
    if (!box) return;
    const top = box.scrollTop;
    if (HUB.ui.drawer === 'catalog' || HUB.ui.drawer === 'habr-specs') {
      box.innerHTML = catalogDrawerBody();
      box.scrollTop = top;
      return;
    }
    const def = DRAWERS[HUB.ui.drawer];
    if (!def) return;
    box.innerHTML = def.render();
    box.scrollTop = top;
  }
  async function applyDrawer() {
    if (!HUB.ui.drawer || !HUB.ui.drawerDraft) return;
    const def = DRAWERS[HUB.ui.drawer];
    if (def && def.save) {
      const draft = HUB.ui.drawerDraft;
      closeOverlay();
      try { toastHub('<b>' + h(await def.save(draft)) + '</b>'); } catch (err) { toastHub('<b>Не сохранилось</b> — ' + h(err.message)); }
      renderContent(false);
      return;
    }
    const keys = def && def.apply ? def.apply() : [];
    const params = hhParams();
    const patch = {};
    keys.forEach(k => {
      const v = clone(HUB.ui.drawerDraft[k]);
      params[k] = v;
      patch[k] = v;
    });
    const wasType = HUB.ui.drawer;
    closeOverlay();
    renderContent(false);
    await execSave('hh', () => saveHHNow({ params: patch })).catch(() => {});
    refreshStatusSoon();
    if (wasType) toastHub('<b>Сохранено</b> — фильтры hh.ru обновлены');
  }

  function catalogDrawerBody() {
    const source = HUB.ui.catalogSource || 'habr_career';
    const meta = CATALOG_META[source] || CATALOG_META.habr_career;
    const selected = (HUB.ui.drawerDraft && HUB.ui.drawerDraft.selected) || [];
    const cat = HUB.catalogs[meta.catalog] || [];
    const groups = {};
    cat.forEach(item => {
      const g = item.group || 'Другое';
      (groups[g] = groups[g] || []).push(item);
    });
    const chips = selected.length ? selected.map(id => {
      const found = cat.find(x => String(x.id) === String(id));
      return '<span class="sh-tag info" data-sh-cat-chip="' + h(id) + '">' + h(found ? found.title : '#' + id) +
        '<button type="button" data-sh-draft-cat-remove="' + h(id) + '" aria-label="Убрать">' + shUI('close', 11) + '</button></span>';
    }).join('') : '<span class="sh-query-empty">Ничего не выбрано — все специализации.</span>';
    const list = Object.keys(groups).map(g =>
      '<div class="sh-cat-group" data-sh-cat-group><div class="sh-cat-cap">' + h(g) + '</div><div class="sh-cat-items">' +
      groups[g].map(it => '<button type="button" class="sh-cat-item' + (selected.map(String).includes(String(it.id)) ? ' on' : '') + '" data-sh-draft-cat="' + h(it.id) + '" aria-pressed="' + selected.map(String).includes(String(it.id)) + '">' +
        '<span>' + h(it.title) + '</span>' + shUI('check', 12) + '</button>').join('') +
      '</div></div>').join('');
    return '<div class="sh-field"><input class="sh-input" type="search" id="shCatSearch" placeholder="Поиск специализации…" aria-label="Поиск специализации"></div>' +
      '<div class="sh-field"><div class="sh-field-label"><span>Выбрано</span><span class="sh-field-hint" id="shCatCount">' + selected.length + '</span></div><div class="sh-spec-tags" id="shCatSelected">' + chips + '</div></div>' +
      '<div class="sh-cat-list" id="shCatList">' + (list || '<div class="sh-empty-line">' + shIcon('tag', 18) + '<span>Каталог не загрузился — попробуйте обновить страницу.</span></div>') + '</div>';
  }
  function openCatalogDrawer(source) {
    source = CATALOG_META[source] ? source : 'habr_career';
    const meta = CATALOG_META[source];
    const p = (HUB.snap.platform || {})[source] || {};
    HUB.ui.drawer = 'catalog';
    HUB.ui.catalogSource = source;
    HUB.ui.drawerDraft = { selected: platformCatalogIds(source, p).slice() };
    const html = '<div class="sh-drawer sh-drawer-wide" role="dialog" aria-modal="true" aria-label="' + h(meta.title) + ' · ' + h(PLATFORM_LABEL[source] || source) + '">' +
      '<div class="sh-drawer-head">' + icTile('tag', source === 'getmatch' ? '#8B5CF6' : source === 'geekjob' ? '#65B762' : '#F59E0B') +
      '<div class="sh-card-titles"><h2>' + h(meta.title) + ' · ' + h(PLATFORM_LABEL[source] || source) + '</h2><p>Выберите направления — поиск пойдёт по каждому</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<div class="sh-drawer-body" id="shDrawerBody">' + catalogDrawerBody() + '</div>' +
      '<div class="sh-drawer-foot"><button type="button" class="sh-btn ghost" data-sh-action="catalog-clear">Очистить</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="apply-catalog">Применить</button></div></div>';
    openOverlay(html, false);
  }
  async function applyCatalogDrawer() {
    const source = HUB.ui.catalogSource || 'habr_career';
    const meta = CATALOG_META[source] || CATALOG_META.habr_career;
    const ids = ((HUB.ui.drawerDraft && HUB.ui.drawerDraft.selected) || []).slice();
    HUB.snap.platform[source] = HUB.snap.platform[source] || {};
    if (meta.field === 'search_tags') HUB.snap.platform[source][meta.field] = ids.join(',');
    else HUB.snap.platform[source][meta.field] = ids;
    closeOverlay();
    renderContent(false);
    await execSave('platform.' + source, () => savePlatformNow(source)).catch(() => {});
    toastHub('<b>Сохранено</b> — ' + h(meta.title.toLowerCase()) + ' обновлены');
  }
  async function removeCatalogItem(source, id) {
    const meta = CATALOG_META[source];
    if (!meta) return;
    const p = HUB.snap.platform[source] = HUB.snap.platform[source] || {};
    const ids = platformCatalogIds(source, p).filter(x => String(x) !== String(id));
    if (meta.field === 'search_tags') p[meta.field] = ids.join(',');
    else p[meta.field] = ids;
    renderContent(false);
    await execSave('platform.' + source, () => savePlatformNow(source)).catch(() => {});
  }

  function openOverlay(html, center) {
    if (!HUB.root) return;
    const ov = q('#shOverlay', HUB.root);
    ov.className = 'sh-overlay' + (center ? ' sh-center' : '');
    ov.innerHTML = html;
    ov.hidden = false;
    requestAnimationFrame(() => {
      ov.classList.add('open');
      const focus = q('[autofocus]', ov) || q('input, textarea, select', ov) || q('[data-sh-action="close-overlay"]', ov);
      if (focus && !ov.contains(document.activeElement)) focus.focus({ preventScroll: true });
    });
  }
  function closeOverlay() {
    if (!HUB.root) return;
    const ov = q('#shOverlay', HUB.root);
    if (!ov || ov.hidden) return;
    ov.classList.remove('open');
    const wasLogin = HUB.ui.login;
    HUB.ui.drawer = null;
    HUB.ui.drawerDraft = null;
    HUB.ui.catalogSource = null;
    HUB.ui.modal = null;
    HUB.ui.modalDraft = null;
    HUB.ui.login = null;
    if (wasLogin) api('/api/telegram/login/cancel', 'POST', {}).catch(() => {});
    setTimeout(() => {
      if (!ov.classList.contains('open')) { ov.hidden = true; ov.innerHTML = ''; }
    }, REDUCE ? 0 : 240);
  }

  function openModal(html) {
    openOverlay(html, true);
  }

  /* modals */
  function openConfirmModal(title, text, action, data) {
    const html = '<div class="sh-modal sh-modal-sm" role="dialog" aria-modal="true" aria-label="' + h(title) + '">' +
      '<div class="sh-modal-head">' + icTile('trash', '#FF3B30') +
      '<div class="sh-card-titles"><h2>' + h(title) + '</h2></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<div class="sh-modal-body"><p class="sh-modal-text">' + text + '</p>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn danger" data-sh-action="' + h(action) + '"' + Object.entries(data || {}).map(([k, v]) => ' data-' + k + '="' + h(v) + '"').join('') + '>Подтвердить</button></div></div></div>';
    openModal(html);
  }

  /* Telegram login wizard */
  function tgLoginModalBody() {
    const step = HUB.ui.login ? HUB.ui.login.step : 'keys';
    const configured = !!((HUB.snap.telegram || {}).status || {}).configured;
    if (step === 'keys') {
      return '<div class="sh-modal-body">' +
        '<div class="sh-modal-note">' + shUI('info', 14) + '<span>Создайте приложение на my.telegram.org → API development tools и вставьте api_id и api_hash. Ключи хранятся локально в secrets.yaml.</span></div>' +
        '<label class="sh-field"><span class="sh-field-label"><span>api_id</span></span><input class="sh-input mono" id="shTgApiId" inputmode="numeric" placeholder="16863054" autocomplete="off" autofocus></label>' +
        '<label class="sh-field"><span class="sh-field-label"><span>api_hash</span></span><input class="sh-input mono" id="shTgApiHash" placeholder="32 символа a–f и 0–9" autocomplete="off"></label>' +
        '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
        '<button type="button" class="sh-btn primary" data-sh-action="tg-login-keys">Сохранить и продолжить</button></div></div>';
    }
    if (step === 'phone') {
      return '<div class="sh-modal-body">' +
        '<p class="sh-modal-text">Введите номер телефона аккаунта Telegram — код придёт в приложение или в чат с Telegram.</p>' +
        '<label class="sh-field"><span class="sh-field-label"><span>Номер телефона</span></span><input class="sh-input mono" id="shTgPhone" inputmode="tel" placeholder="+7 900 000-00-00" autocomplete="tel" autofocus></label>' +
        '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
        '<button type="button" class="sh-btn primary" data-sh-action="tg-login-start">Отправить код</button></div></div>';
    }
    if (step === 'code') {
      return '<div class="sh-modal-body">' +
        '<p class="sh-modal-text">Telegram отправил код подтверждения. Введите его сюда.</p>' +
        '<label class="sh-field"><span class="sh-field-label"><span>Код из Telegram</span></span><input class="sh-input mono" id="shTgCode" inputmode="numeric" placeholder="12345" autocomplete="one-time-code" autofocus></label>' +
        '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
        '<button type="button" class="sh-btn primary" data-sh-action="tg-login-code">Войти</button></div></div>';
    }
    return '<div class="sh-modal-body">' +
      '<p class="sh-modal-text">У аккаунта включена двухфакторная защита — введите пароль облачного пароля Telegram.</p>' +
      '<label class="sh-field"><span class="sh-field-label"><span>Пароль 2FA</span></span><input class="sh-input" id="shTgPass" type="password" autocomplete="current-password" autofocus></label>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="tg-login-password">Войти</button></div></div>';
  }
  function openTgLogin() {
    const configured = !!((HUB.snap.telegram || {}).status || {}).configured;
    HUB.ui.login = { step: configured ? 'phone' : 'keys' };
    const html = '<div class="sh-modal" role="dialog" aria-modal="true" aria-label="Подключение Telegram">' +
      '<div class="sh-modal-head">' + icTile('channels', '#0EA5E9') +
      '<div class="sh-card-titles"><h2>Подключение Telegram</h2><p>Вход по коду, как в приложении Telegram</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<div id="shTgLoginBody">' + tgLoginModalBody() + '</div></div>';
    openModal(html);
  }
  function refreshTgLoginBody() {
    const body = q('#shTgLoginBody', HUB.root);
    if (body) body.innerHTML = tgLoginModalBody();
  }

  /* ────────────────────────────── command palette ────────────────────────────── */
  const SEARCH_INDEX = [
    { tab: 'general', section: 'ai', anchor: 'card-ai', color: '#6366F1', icon: 'ai', title: 'Нейросети и провайдеры', sub: 'Gemini, Anthropic, DeepSeek, Groq, OpenAI · модель и резервная модель', keys: 'нейросети ии провайдер gemini anthropic claude deepseek groq openai модель mode fallback ключи api' },
    { tab: 'general', section: 'ai', anchor: 'card-cycle', color: '#FF3B30', icon: 'loop', title: 'Отклики 24/7', sub: 'Круглосуточный конвейер, пауза между ходами, планировщик', keys: '24/7 круглосуточно постоянный цикл расписание планировщик пауза ходов' },
    { tab: 'general', section: 'ai', anchor: 'card-distribution', color: '#0EA5E9', icon: 'layers', title: 'Распределение по площадкам', sub: 'Лимиты, включение площадок, общий дневной лимит', keys: 'распределение лимиты площадки общий дневной лимит distribute' },
    { tab: 'general', section: 'filters', anchor: 'card-selection', color: '#F43F5E', icon: 'stop', title: 'Отбор вакансий', sub: 'Формат, уровни, занятость, свежесть, дубликаты', keys: 'отбор формат уровни занятость свежесть дубликаты зарплата' },
    { tab: 'general', section: 'filters', anchor: 'card-queries', color: '#F59E0B', icon: 'tag', title: 'Запросы и исключения', sub: 'Должности, стоп-слова, компании-исключения', keys: 'запросы должности стоп-слова компании исключения blacklist' },
    { tab: 'general', section: 'filters', anchor: 'card-limits', color: '#22C55E', icon: 'speedometer', title: 'Лимиты и оценка ИИ', sub: 'Порог отсева, балл совпадения, суточные лимиты', keys: 'лимиты оценка ии match score порог балл суточный лимит linkedin' },
    { tab: 'general', section: 'filters', anchor: 'card-letters', color: '#A855F7', icon: 'letter', title: 'Письма', sub: 'Кто пишет, стиль, тон и контакты', keys: 'письма стиль тон голос пожелания контакты свой текст cover letter' },
    { tab: 'general', section: 'filters', anchor: 'card-resume', color: '#8FA3BF', icon: 'resume', title: 'Моё резюме', sub: 'Основной PDF для писем', keys: 'резюме pdf загрузить заменить cv' },
    { tab: 'general', section: 'app', anchor: 'card-notes', color: '#F97316', icon: 'bolt', title: 'Приложение', sub: 'Тема и первая настройка', keys: 'тема оформление первая настройка мастер' },
    { tab: 'hh', anchor: 'hh-head', color: '#10B981', icon: 'speedometer', title: 'hh.ru: площадка работает и лимит', sub: 'Включить, сегодня N из M, выйти', keys: 'hh.ru лимит в день площадка работает выйти' },
    { tab: 'hh', anchor: 'hh-account', color: '#8FA3BF', icon: 'resume', title: 'Резюме с hh.ru', sub: 'С каким резюме откликаться, поднимать резюме', keys: 'hh.ru резюме поднимать' },
    { tab: 'hh', anchor: 'hh-queries', color: '#F59E0B', icon: 'tag', title: 'Ключевые запросы hh', sub: 'Запросы и живые счётчики вакансий', keys: 'hh ключевые запросы python backend счётчики' },
    { tab: 'hh', anchor: 'hh-salary', drawer: 'hh-salary', color: '#22C55E', icon: 'wallet', title: 'Зарплата на hh', sub: 'Минимум и валюта', keys: 'hh зарплата валюта' },
    { tab: 'hh', anchor: 'hh-geo', drawer: 'hh-geo', color: '#06B6D4', icon: 'geo', title: 'География hh', sub: 'Город, переезд, удалёнка', keys: 'hh география город удалёнка переезд' },
    { tab: 'hh', anchor: 'hh-conditions', drawer: 'hh-conditions', color: '#0EA5E9', icon: 'briefcase', title: 'График и выдача hh', sub: 'График, тесты, сортировка', keys: 'hh график тесты сортировка аккредитованные' },
    { tab: 'hh', anchor: 'hh-schedule', color: '#F97316', icon: 'calendar', title: 'Когда откликаться на hh', sub: 'Дни и часы заходов', keys: 'hh расписание дни часы заходы' },
    { tab: 'hh', anchor: 'hh-chat', color: '#F97316', icon: 'letter', title: 'Чат с работодателем hh', sub: 'Автоответ ботам и уведомления', keys: 'hh чат автоответ боты уведомления прощание напоминание' },
    { tab: 'hh', anchor: 'hh-near', color: '#10B981', icon: 'geo', title: 'Искать рядом', sub: 'Точка на карте, метро или адрес и радиус', keys: 'hh рядом карта радиус метро адрес расстояние' },
    { tab: 'hh', anchor: 'hh-extra', color: '#0EA5E9', icon: 'filter', title: 'Редкие фильтры hh', sub: 'Рабочие дни, метки, роли, компании, отрасли, метро', keys: 'hh рабочие дни метки роли компании отрасли метро премиум' },
    
    { tab: 'telegram', anchor: 'telegram-head', color: '#0EA5E9', icon: 'shield', title: 'Telegram: площадка работает', sub: 'Сбор постов и выход из аккаунта', keys: 'telegram аккаунт сессия выйти парсер' },
    { tab: 'telegram', anchor: 'tg-watch', color: '#8B5CF6', icon: 'filter', title: 'Парсер и фильтры постов', sub: 'Ключевые слова, стоп-слова, ИИ-отсев', keys: 'telegram парсер фильтры постов слова ии' },
    { tab: 'telegram', anchor: 'tg-channels', color: '#0EA5E9', icon: 'channels', title: 'Каналы и чаты Telegram', sub: 'Список каналов и счётчики постов', keys: 'telegram каналы чаты добавить канал' },
    { tab: 'telegram', anchor: 'tg-auto', color: '#F97316', icon: 'letter', title: 'Автосообщения HR', sub: 'Лимит, часы, задержки, шаблон', keys: 'telegram автосообщения лимит часы задержка шаблон' },
    
    { tab: 'habr', anchor: 'habr-search', color: '#38BDF8', icon: 'code', title: 'Поиск и фильтры Хабр Карьеры', sub: 'Ключевые слова, уровень, зарплата', keys: 'хабр поиск фильтры ключевые слова уровень зарплата' },
    
    { tab: 'linkedin', anchor: 'li-search', color: '#0A66C2', icon: 'search', title: 'Поиск LinkedIn', sub: 'Ключевые слова, страны и города', keys: 'linkedin поиск ключевые слова страны города' },
    { tab: 'linkedin', anchor: 'li-filters', color: '#38BDF8', icon: 'filter', title: 'Фильтры LinkedIn', sub: 'Где, сортировка и компании', keys: 'linkedin фильтры страны города сортировка компании' },
    
    { tab: 'avito', anchor: 'av-search', color: '#00AAFF', icon: 'search', title: 'Поиск Авито', sub: 'Ключевые слова, опыт, занятость, график', keys: 'авито avito поиск ключевые слова опыт занятость график' },
    { tab: 'avito', anchor: 'av-filters', color: '#10B981', icon: 'filter', title: 'Зарплата и особенности Авито', sub: 'Вилка и теги вакансий', keys: 'авито avito зарплата вилка особенности теги' },
    { tab: 'geekjob', anchor: 'geekjob-search', color: '#65B762', icon: 'code', title: 'Поиск и специализации GeekJob', sub: 'Ключевые слова, теги, зарплата и сортировка', keys: 'geekjob гикджоб поиск специализации теги зарплата сортировка' },
    { tab: 'geekjob', anchor: 'geekjob-filters', color: '#65B762', icon: 'filter', title: 'Фильтры GeekJob', sub: 'Зарплата, сортировка, переезд и агентства', keys: 'geekjob фильтры формат занятость зарплата свежесть' },
    { tab: 'getmatch', anchor: 'getmatch-search', color: '#8B5CF6', icon: 'search', title: 'Поиск и специализации GetMatch', sub: 'Ключевые слова, регион, уровень и зарплата', keys: 'getmatch гетматч поиск специализации регион уровень зарплата' },
    { tab: 'getmatch', anchor: 'getmatch-filters', color: '#8B5CF6', icon: 'filter', title: 'Фильтры GetMatch', sub: 'Зарплата и свежесть', keys: 'getmatch фильтры зарплата свежесть' }
  ];
  HUB.searchIndex = SEARCH_INDEX;
  function paletteGroupLabel(key) {
    return TAB_LABEL[key] || (key === 'action' ? 'Быстрые действия' : String(key || ''));
  }

  /* ────────────────────────────── skeleton / header ────────────────────────────── */
  function tabsHtml() {
    return TABS.map(function (t) {
      const on = t.key === HUB.ui.tab;
      const st = tabDot(t.key);
      return '<button type="button" class="sh-tab ' + (on ? 'on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '" data-sh-tab="' + t.key + '" style="--tab-accent:' + t.accent + '">' +
        '<span class="sh-tab-ic">' + (t.key === 'general' ? shIcon('sliders', 18) : brandIcon(t.key, 18)) + '</span><span>' + h(t.label) + '</span>' +
        (st ? '<span class="sh-tab-dot sh-dot-' + st + '"></span>' : '') + '</button>';
    }).join('');
  }
  function tabDot(key) {
    const snap = HUB.snap;
    if (!snap) return null;
    if (key === 'hh') return snap.hh && snap.hh.connected ? 'green' : 'gray';
    if (key === 'telegram') {
      const st = (snap.telegram || {}).status || {};
      return st.connected ? 'green' : st.configured ? 'orange' : 'gray';
    }
    if (key === 'habr') return (snap.auth || {}).habr_career ? 'green' : 'gray';
    if (key === 'linkedin') return (snap.auth || {}).linkedin ? 'green' : 'gray';
    if (key === 'avito') return (snap.auth || {}).avito ? 'green' : 'gray';
    if (key === 'geekjob') return (snap.auth || {}).geekjob ? 'green' : 'gray';
    if (key === 'getmatch') return (snap.auth || {}).getmatch ? 'green' : 'gray';
    return null;
  }
  function skeletonHtml() {
    return '<div class="wrap sh-wrap" id="shRoot">' +
      '<header class="sh-hero">' +
      '<div><div class="sh-eyebrow"><span class="sh-live-dot"></span>CrossJob <span>/</span> <b>Настройки</b></div>' +
      '<h1>Настройки</h1><p>ИИ, отбор, площадки и круглосуточный конвейер откликов. Каждое изменение сохраняется сразу.</p></div>' +
      '<div class="sh-hero-meta">' +
      '<button type="button" class="sh-icon-btn sh-refresh-btn" data-sh-action="refresh" aria-label="Обновить данные" title="Обновить с сервера">' + shUI('refresh', 15) + '</button>' +
      '<span class="sh-meta-chip"><span class="sh-status-dot" id="shSaveDot"></span><span class="sh-save-state" id="shHeaderState">Все изменения сохранены</span></span>' +
      '</div></header>' +
      '<div class="sh-dock-wrap"><div class="sh-dock" role="navigation" aria-label="Настройки площадок">' +
      '<div class="sh-tabs" role="tablist" aria-label="Площадки"><span class="sh-tab-lens"></span>' + tabsHtml() + '</div>' +
      '<div class="sh-dock-actions">' +
      '<button type="button" class="sh-search" data-sh-action="open-search" aria-label="Поиск по настройкам">' + shUI('search', 15) + '<span class="sh-search-text">Поиск по настройкам</span><kbd>⌘K</kbd></button>' +
      '</div></div></div>' +
      '<div class="sh-panel" id="shPanel" data-tab="' + h(HUB.ui.tab) + '"></div>' +
      '<div class="sh-overlay" id="shOverlay" hidden></div>' +
      '<div class="sh-palette" id="shPalette" hidden>' +
      '<div class="sh-palette-box" role="dialog" aria-modal="true" aria-label="Поиск по настройкам">' +
      '<div class="sh-palette-input-row">' + shUI('search', 17) + '<input class="sh-palette-input" id="shPaletteInput" type="text" placeholder="Найти настройку: 24/7, ключи, лимиты, лимит…" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>' +
      '<div class="sh-palette-results" id="shPaletteResults"></div>' +
      '<div class="sh-palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> выбрать · <kbd>Enter</kbd> открыть</span><span>поиск по всем площадкам</span></div>' +
      '</div></div>' +
      '</div>';
  }

  /* ────────────────────────────── render/sync ────────────────────────────── */
  function renderContent(animate) {
    const panel = q('#shPanel', HUB.root);
    if (!panel) return;
    panel.dataset.tab = HUB.ui.tab;
    panel.dataset.section = HUB.ui.tab === 'general' ? (HUB.ui.generalSection || 'ai') : '';
    if (!HUB.snap) {
      panel.innerHTML = HUB.ui.loadError
        ? '<div class="sh-card"><div class="sh-card-body"><div class="sh-empty-line">Не удалось загрузить настройки: ' + h(HUB.ui.loadError) + '</div>' +
          '<button type="button" class="sh-btn outline sm" data-sh-action="retry-load">Повторить</button></div></div>'
        : '<div class="sh-loading"><span class="sh-skeleton"></span><span>Загружаю настройки с сервера…</span></div>';
      return;
    }
    let html;
    try {
      html = (RENDERERS[HUB.ui.tab] || renderGeneral)();
    } catch (err) {
      console.error('[settings-hub] render failed', err);
      html = '<div class="sh-card"><div class="sh-card-body"><div class="sh-empty-line">Не удалось отрисовать раздел. Обновите страницу.</div></div></div>';
    }
    panel.innerHTML = html;
    if (animate && !REDUCE) {
      panel.classList.remove('sh-in');
      void panel.offsetWidth;
      panel.classList.add('sh-in');
      clearTimeout(HUB.ui.tabTimer);
      HUB.ui.tabTimer = setTimeout(() => panel.classList.remove('sh-in'), 320);
    }
    mountPlatformAuth();
    if (HUB.ui.tab === 'hh') loadHhCounts();
    sugHydrate();
    if (q('[data-sh-drop], [data-sh-resume-info]', panel)) {
      resumeLoad().then(() => {
        const li = resumeState() && resumeState().slots.linkedin;
        if (q('[data-sh-ai-read]', panel) && li && li.exists && !resumeState().preview.linkedin) resumeReadLinkedin();
      });
    }
    updateTabsDOM();
  }
  function rerenderKeepScroll(animate) {
    const scr = document.getElementById('set');
    const top = scr ? scr.scrollTop : 0;
    renderContent(animate);
    if (scr) scr.scrollTop = top;
    updateTabsDOM();
    requestAnimationFrame(updateLens);
  }
  function updateTabsDOM() {
    if (!HUB.root) return;
    qa('.sh-tab', HUB.root).forEach(function (b) {
      const on = b.dataset.shTab === HUB.ui.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      let dot = q('.sh-tab-dot', b);
      const key = b.dataset.shTab;
      const kind = tabDot(key);
      if (!dot && kind) {
        dot = document.createElement('span');
        dot.className = 'sh-tab-dot';
        b.appendChild(dot);
      }
      if (dot) { dot.className = 'sh-tab-dot' + (kind ? ' sh-dot-' + kind : ''); dot.style.display = kind ? '' : 'none'; }
    });
  }
  function updateHeaderData() {
    if (!HUB.root) return;
    updateTabsDOM();
    if (HUB.ui.tab === 'general' && q('#shDistRows', HUB.root)) {
      q('#shDistRows', HUB.root).innerHTML = distributionRowsHtml();
      const visual = q('.sh-cycle-visual', HUB.root);
      if (visual) renderCycleVisualIn(visual);
    }
    setSaveState();
  }
  function renderCycleVisualIn(host) {
    if (!host) return;
    host.innerHTML = cycleVisualHtml();
  }
  function refreshDistributionRows() {
    if (!HUB.root) return;
    const box = q('#shDistRows', HUB.root);
    if (box) box.innerHTML = distributionRowsHtml();
    const daemonText = q('#shDaemonText', HUB.root);
    if (daemonText) {
      const st = HUB.status || {};
      daemonText.textContent = st.daemon_paused ? 'Планировщик на паузе' : st.daemon_running ? 'Планировщик работает' : 'Планировщик остановлен';
    }
    const visual = q('.sh-cycle-visual', HUB.root);
    if (visual) renderCycleVisualIn(visual);
  }
  function updateLens() {
    if (!HUB.root) return;
    const tabsEl = q('.sh-tabs', HUB.root);
    const active = q('.sh-tab.on', HUB.root);
    const lens = q('.sh-tab-lens', HUB.root);
    if (!tabsEl || !active || !lens) return;
    const left = active.offsetLeft;
    const width = active.offsetWidth;
    if (!width) return;
    lens.style.width = width + 'px';
    lens.style.transform = 'translateX(' + left + 'px)';
    if (tabsEl.scrollWidth > tabsEl.clientWidth + 1) {
      const target = Math.max(0, left - (tabsEl.clientWidth - width) / 2);
      if (typeof tabsEl.scrollTo === 'function') tabsEl.scrollTo({ left: target, behavior: REDUCE ? 'auto' : 'smooth' });
      else tabsEl.scrollLeft = target;
    }
    const accent = TAB_ACCENT[HUB.ui.tab] || '#FF3B30';
    lens.style.borderColor = 'color-mix(in srgb, ' + accent + ' 32%, rgba(255,255,255,.08))';
    lens.style.background = 'linear-gradient(180deg, color-mix(in srgb, ' + accent + ' 10%, #1A1D26), #1A1D26)';
  }
  function switchTab(key, opts) {
    opts = opts || {};
    if (!RENDERERS[key]) return;
    if (HUB.ui.tab === key && !opts.force) { updateLens(); return; }
    HUB.ui.tab = key;
    try { localStorage.setItem(TAB_KEY, key); } catch (e) { /* ignore */ }
    updateTabsDOM();
    if (!HUB.root) return;
    const panel = q('#shPanel', HUB.root);
    if (!panel) return;
    const scr = document.getElementById('set');
    if (opts.instant || REDUCE) {
      renderContent(false);
      updateLens();
      if (scr) scr.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    panel.classList.remove('sh-in');
    panel.classList.add('sh-out');
    updateLens();
    if (scr) scr.scrollTo({ top: 0, behavior: 'auto' });
    clearTimeout(HUB.ui.tabTimer);
    HUB.ui.tabTimer = setTimeout(() => {
      renderContent(true);
      panel.classList.remove('sh-out');
      updateLens();
    }, 90);
  }

  function setGeneralSection(key, opts) {
    opts = opts || {};
    if (!GENERAL_SECTIONS.some(x => x.key === key)) return;
    HUB.ui.generalSection = key;
    try { localStorage.setItem(GENERAL_SECTION_KEY, key); } catch (e) { /* ignore */ }
    if (HUB.ui.tab !== 'general') {
      switchTab('general', { instant: true, force: true });
      return;
    }
    if (!HUB.root) return;
    const panel = q('#shPanel', HUB.root);
    const scr = document.getElementById('set');
    if (panel) panel.classList.remove('sh-in', 'sh-out');
    renderContent(false);
    if (panel && !opts.quiet && !REDUCE) {
      panel.classList.add('sh-in');
      clearTimeout(HUB.ui.sectionTimer);
      HUB.ui.sectionTimer = setTimeout(() => panel.classList.remove('sh-in'), 300);
    }
    if (scr && !opts.keepScroll) scr.scrollTo({ top: 0, behavior: 'auto' });
    updateLens();
  }

  /* ────────────────────────────── palette ────────────────────────────── */
  function openPalette() {
    if (!HUB.root) return;
    HUB.ui.lastFocus = document.activeElement;
    HUB.ui.paletteOpen = true;
    HUB.ui.paletteSel = 0;
    const pal = q('#shPalette', HUB.root);
    const input = q('#shPaletteInput', HUB.root);
    if (!pal) return;
    pal.hidden = false;
    if (input) input.value = '';
    renderPaletteResults();
    requestAnimationFrame(() => {
      pal.classList.add('open');
      if (input) input.focus();
    });
  }
  function closePalette() {
    if (!HUB.root) return;
    const pal = q('#shPalette', HUB.root);
    if (!pal || pal.hidden) return;
    HUB.ui.paletteOpen = false;
    pal.classList.remove('open');
    setTimeout(() => { if (!HUB.ui.paletteOpen) pal.hidden = true; }, REDUCE ? 0 : 180);
  }
  function highlight(text, tokens) {
    if (!tokens.length) return h(text);
    let out = h(text);
    tokens.forEach(tok => {
      if (!tok) return;
      const re = new RegExp('(' + tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function paletteMatches(query) {
    const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return SEARCH_INDEX.slice();
    return SEARCH_INDEX.map((it, idx) => {
      const title = String(it.title || '').toLowerCase();
      const sub = String(it.sub || '').toLowerCase();
      const keys = String(it.keys || '').toLowerCase();
      const hay = title + ' ' + sub + ' ' + keys + ' ' + paletteGroupLabel(it.tab).toLowerCase();
      if (!tokens.every(tok => hay.includes(tok))) return null;
      let score = 0;
      tokens.forEach(tok => {
        if (title === tok || title.startsWith(tok)) score += 10;
        else if (title.includes(tok)) score += 6;
        if (sub.includes(tok)) score += 2;
        if (keys.includes(tok)) score += 1;
      });
      return { it, idx, score };
    }).filter(Boolean).sort((a, b) => b.score - a.score || a.idx - b.idx).map(x => x.it);
  }
  function renderPaletteResults() {
    if (!HUB.root) return;
    const box = q('#shPaletteResults', HUB.root);
    const input = q('#shPaletteInput', HUB.root);
    if (!box) return;
    const query = input ? input.value : '';
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = paletteMatches(query).slice(0, 16);
    if (!list.length) {
      box.innerHTML = '<div class="sh-palette-empty">Ничего не найдено.<br>Попробуйте «24/7», «ключи», «лимиты» или «telegram».</div>';
      return;
    }
    let lastTab = null, html = '';
    list.forEach((it, i) => {
      if (it.tab !== lastTab) { html += '<div class="sh-palette-group">' + h(paletteGroupLabel(it.tab)) + '</div>'; lastTab = it.tab; }
      html += '<button type="button" class="sh-palette-item' + (i === HUB.ui.paletteSel ? ' on' : '') + '" data-sh-result="' + SEARCH_INDEX.indexOf(it) + '" style="--pc:' + it.color + '">' +
        '<span class="sh-palette-item-ic">' + shIcon(it.icon, 15) + '</span>' +
        '<span class="sh-palette-item-txt"><b>' + highlight(it.title, tokens) + '</b><small>' + highlight(it.sub, tokens) + '</small></span>' +
        '<span class="sh-palette-item-path">' + h(it.action ? 'Действие' : paletteGroupLabel(it.tab)) + '</span></button>';
    });
    box.innerHTML = html;
  }
  function updatePaletteSelection() {
    if (!HUB.root) return;
    qa('.sh-palette-item', HUB.root).forEach((el, i) => {
      el.classList.toggle('on', i === HUB.ui.paletteSel);
      if (i === HUB.ui.paletteSel) el.scrollIntoView({ block: 'nearest' });
    });
  }
  function openSearchResult(idx) {
    const it = SEARCH_INDEX[idx];
    if (!it) return;
    closePalette();
    const run = () => {
      if (it.drawer === 'habr-specs') { openCatalogDrawer('habr_career'); return; }
      if (it.drawer) { openDrawer(it.drawer); return; }
      const anchor = q('[data-sh-anchor="' + it.anchor + '"]', HUB.root) || document.getElementById(it.anchor);
      if (anchor) {
        let parent = anchor.parentElement;
        while (parent) {
          if (parent.tagName === 'DETAILS') parent.open = true;
          parent = parent.parentElement;
        }
        anchor.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'center' });
        restartClass(anchor, 'sh-flash');
      }
    };
    if (it.tab === 'general' && it.section && (HUB.ui.tab !== 'general' || HUB.ui.generalSection !== it.section)) {
      setGeneralSection(it.section, { quiet: true });
      setTimeout(run, REDUCE ? 0 : 60);
    } else if (HUB.ui.tab !== it.tab) {
      switchTab(it.tab, { instant: true });
      setTimeout(run, REDUCE ? 0 : 80);
    } else run();
  }

  /* ────────────────────────────── HH counts ────────────────────────────── */
  async function loadHhCounts(force) {
    if (HUB.hhCountsBusy) return;
    const params = hhParams();
    const queries = params.queries || [];
    if (!queries.length) { HUB.hhCounts = {}; updateQueryCountsDom(); return; }
    if (!HUB.snap.hh.connected) { HUB.hhCounts = {}; updateQueryCountsDom(); return; }
    HUB.hhCountsBusy = true;
    if (force) HUB.hhCounts = null;
    HUB.hhCounts = null;
    updateQueryCountsDom();
    try {
      const res = await api('/api/hh/counts', 'POST', params);
      HUB.hhCounts = res && typeof res === 'object' ? res : {};
    } catch (e) {
      HUB.hhCounts = {};
    }
    HUB.hhCountsBusy = false;
    updateQueryCountsDom();
  }
  function updateQueryCountsDom() {
    if (!HUB.root) return;
    const counts = HUB.hhCounts;
    qa('[data-sh-query-index]', HUB.root).forEach(chip => {
      const idx = Number(chip.dataset.shQueryIndex);
      const text = chip.dataset.shQueryText || (hhParams().queries || [])[idx];
      const cntEl = q('[data-sh-query-count]', chip);
      if (!cntEl) return;
      if (counts === null) { cntEl.textContent = '[…]'; cntEl.classList.add('loading'); return; }
      cntEl.classList.remove('loading');
      const val = counts && Object.prototype.hasOwnProperty.call(counts, text) ? counts[text] : null;
      cntEl.textContent = val != null ? '[' + shNum(val) + ']' : '[—]';
      if (val != null) restartClass(cntEl, 'bump');
    });
    const totalEl = q('#shQueriesTotal', HUB.root);
    if (totalEl) {
      if (counts) totalEl.textContent = shNum(Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0));
      else totalEl.textContent = '—';
    }
  }

  /* ────────────────────────────── mutations ────────────────────────────── */
  function coerceValue(path, raw, old) {
    if (Array.isArray(old)) return raw;
    if (typeof old === 'number') return raw === '' ? null : Number(raw);
    if (path === 'hh.schedule.per_day' || path === 'limits.daily_application_limit' || path === 'limits.linkedin_daily_application_limit' || path === 'limits.job_max_applications' || path === 'limits.application_retention_days' || path === 'limits.continuous_cycle_gap_minutes' || path === 'limits.total_daily_application_limit' || path.endsWith('max_post_age_days') || path.endsWith('channel_backfill_days') || path.endsWith('daily_message_limit') || path.endsWith('message_delay_min_seconds') || path.endsWith('message_delay_max_seconds') || path.endsWith('salary_min') || path.endsWith('salary_max') || path.endsWith('min_salary') || path.endsWith('.salary') || path.endsWith('.sort') || path.endsWith('filter_posted_within_days')) {
      return raw === '' || raw == null ? (path === 'limits.total_daily_application_limit' ? null : 0) : Number(raw);
    }
    if (path === 'telegram.active_hours_start' || path === 'telegram.active_hours_end') return raw === '' ? null : Number(raw);
    return raw;
  }
  function updateDerivedUI(path) {
    if (path === 'platform.habr_career.tags' || path === 'platform.avito.tags') { /* pills updated in place */ }
  }
  function setToggleElement(btn, on) {
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  async function handleTogglePath(path, btn) {
    const old = getPath(HUB.snap, path);
    const next = !old;
    setPath(HUB.snap, path, next);
    setToggleElement(btn, next);
    if (path === 'limits.continuous_cycle_enabled') {
      updateCycleVisualDOM();
      scheduleSave('limits', saveLimitsNow, 0);
      try {
        await flushSaves();
        if (next) {
          const st = HUB.status || {};
          if (!st.daemon_running) await api('/api/daemon/start', 'POST', {});
          else if (st.daemon_paused) await api('/api/daemon/resume', 'POST', {});
          HUB.status = await api('/api/status').catch(() => HUB.status);
        }
      } catch (e) { /* toast shown in execSave */ }
      rerenderKeepScroll(false);
      toastHub(next ? '<b>Режим 24/7 включён</b> — площадки идут по кругу' : '<b>Режим 24/7 выключен</b> — работает обычное расписание');
      return;
    }
    if (path === 'llm.fallback_enabled') {
      scheduleSave('llm', saveLLMNow, 0);
      return;
    }
    if (path === 'telegram.active_hours_start') { /* not toggle */ }
    queuePathSave(path, 0);
    if (path.startsWith('sources.') || path === 'hh.schedule.apply') {
      const row = btn.closest('.sh-dist-row');
      if (row) row.classList.toggle('is-off', !next);
      updateCycleVisualDOM();
      setTimeout(() => { refreshDistributionRows(); }, 450);
    }
    if (path === 'watch.enabled') {
      setTimeout(() => { if (HUB.ui.tab === 'telegram') rerenderKeepScroll(false); }, 450);
    }
    if (path === 'telegram.auto_message' || path === 'telegram.smart_greeting') { /* no rerender */ }
    if (path.startsWith('plat') || path.startsWith('hh.schedule') || path.startsWith('search.')) {
      updateCycleVisualDOM();
    }
  }
  function updateCycleVisualDOM() {
    if (!HUB.root) return;
    const host = q('.sh-cycle-visual', HUB.root);
    if (host) renderCycleVisualIn(host);
    const stats = q('.sh-cycle-stats', HUB.root);
    if (stats) {
      const active = activeCycleSources();
      const b = q('b', stats);
      if (b) b.textContent = String(active.length);
      const chip = q('.sh-card-badge', q('[data-sh-anchor="card-distribution"]', HUB.root));
      if (chip) chip.textContent = active.length + ' из 6 в круге';
    }
  }
  function handleChoosePath(path, rawValue, btn) {
    if (path === 'app-theme') return;
    const old = getPath(HUB.snap, path);
    let value = coerceValue(path, rawValue, old);
    if (path.startsWith('limits.cover_letter_')) value = String(rawValue);
    if (path === 'hh.schedule.reply') value = rawValue === 'bots';
    if (path === 'platform.habr_career.qualification' || path === 'platform.habr_career.employment_type' || path === 'platform.linkedin.sort_by' || path === 'platform.avito.qualification' || path === 'platform.avito.employment_type' || path === 'platform.avito.schedule' || path === 'llm.mode' || path === 'llm.provider' || path === 'llm.model') {
      value = String(rawValue);
    }
    if (path === 'search.posted_within_days') value = Number(rawValue);
    setPath(HUB.snap, path, value);
    const group = btn.closest('[data-sh-group]') || btn.parentElement;
    if (group) qa('button', group).forEach(b => {
      const on = String(b.dataset.shValue) === String(rawValue);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) restartClass(b, 'sh-pop');
    });
    if (path === 'limits.cover_letter_style') {
      const hint = q('[data-sh-anchor="card-letters"] .sh-field-hint', HUB.root);
      const labels = HUB.snap.limits.cover_letter_style_labels || {};
      const m = String(labels[value] || '').match(/\(([^)]+)\)/);
      if (hint && m) hint.textContent = m[1];
    }
    queuePathSave(path, 0);
    if (path === 'hh.schedule.reply') {
      const cardBody = q('#hh-chat .sh-card-body', HUB.root);
      if (cardBody) cardBody.innerHTML = hhMessagesBody();
    }
    if (path === 'limits.cover_letter_mode') {
      const cardBody = q('[data-sh-anchor="card-letters"] .sh-card-body', HUB.root);
      if (cardBody) cardBody.innerHTML = lettersBody();
    }
    if (path.startsWith('platform.habr_career') && HUB.ui.tab === 'habr') {
      const sub = q('[data-sh-drawer="habr-specs"] .sh-spec-tags', HUB.root);
      void sub;
    }
  }
  function handleMultiPath(path, rawValue, btn) {
    const old = getPath(HUB.snap, path);
    const arr = Array.isArray(old) ? old.slice() : [];
    const numeric = path === 'hh.schedule.days' || path === 'hh.schedule.hours';
    const value = numeric ? Number(rawValue) : rawValue;
    const idx = arr.map(String).indexOf(String(rawValue));
    if (idx >= 0) arr.splice(idx, 1); else arr.push(value);
    if (numeric) arr.sort((a, b) => Number(a) - Number(b));
    setPath(HUB.snap, path, arr);
    const on = arr.map(String).includes(String(rawValue));
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) restartClass(btn, 'sh-pop');
    queuePathSave(path, 0);
  }
  function handleSearchFormats(path, rawValue, btn) {
    const s = HUB.snap.search;
    const key = rawValue;
    const next = !s[key];
    s[key] = next;
    btn.classList.toggle('on', next);
    btn.setAttribute('aria-pressed', next ? 'true' : 'false');
    if (next) restartClass(btn, 'sh-pop');
    queuePathSave('search.formats', 0);
  }
  async function selectProvider(id) {
    if (!PROVIDERS.some(p => p.id === id)) return;
    const llm = HUB.snap.llm;
    if (llm.provider === id) return;
    llm.provider = id;
    const models = providerModels(id).filter(m => !m.custom);
    const rec = models.find(m => m.recommended) || models[0];
    llm.model = rec ? rec.id : (llm.model || '');
    llm.fallback_order = (llm.fallback_order || []).filter(p => p !== id);
    renderContent(false);
    await execSave('llm', saveLLMNow).catch(() => {});
    toastHub('<b>' + h(PROVIDER_LABEL[id]) + '</b> — выбран провайдер, модель ' + h(llm.model));
  }
  function updateKeySummaryDom() {
    const previews = HUB.snap.llm.api_key_previews || {};
    const count = PROVIDERS.filter(p => previews[p.id]).length;
    const el = q('#shKeysCount', HUB.root);
    if (el) el.textContent = count + ' из ' + PROVIDERS.length + ' сохранено';
    PROVIDERS.forEach(p => {
      const st = q('[data-sh-prov-status="' + p.id + '"]', HUB.root);
      if (st) st.textContent = providerStatus(p.id);
    });
  }
  async function validateKey(button) {
    const id = button.dataset.shProvider;
    const row = button.closest('.sh-keyrow');
    const input = row ? q('[data-sh-key-input="' + id + '"]', row) : null;
    const value = input ? input.value.trim() : '';
    const st = row ? q('.sh-keymeta small', row) : null;
    if (!value) {
      if (row) { row.classList.remove('is-checking'); row.classList.add('is-error'); }
      if (st) st.textContent = 'Введите ключ';
      if (input) { restartClass(input, 'is-error'); input.focus(); }
      return;
    }
    if (button.classList.contains('is-checking')) return;
    button.classList.add('is-checking');
    button.disabled = true;
    const oldLabel = button.textContent;
    button.textContent = 'Проверяю…';
    if (row) { row.classList.remove('is-error'); row.classList.add('is-checking'); }
    if (st) st.textContent = 'Проверяю реальным запросом…';
    try {
      const res = await api('/api/settings/llm-key/validate', 'POST', { provider: id, api_key: value });
      if (res && res.llm) HUB.snap.llm = { ...HUB.snap.llm, ...res.llm };
      if (row) { row.classList.remove('is-checking'); row.dataset.valid = 'true'; restartClass(row, 'is-valid-pulse'); }
      const prev = providerKeyPreview(id);
      if (st) st.textContent = prev ? 'Ключ проверен и сохранён · ' + prev : 'Ключ проверен и сохранён';
      if (input) { input.value = ''; input.placeholder = prev ? 'Новый ключ (текущий: ' + prev + ')' : 'Вставьте API-ключ'; }
      updateKeySummaryDom();
      toastHub('<b>' + h(PROVIDER_LABEL[id] || id) + '</b> — ключ принят' + (res && res.detected && res.detected !== id ? ' (' + h(PROVIDER_LABEL[res.detected] || res.detected) + ')' : ''));
    } catch (e) {
      if (row) { row.classList.remove('is-checking'); row.classList.add('is-error'); row.dataset.valid = 'false'; }
      if (st) st.textContent = e.message || 'Ключ не подошёл';
      if (input) restartClass(input, 'is-error');
      toastHub('<b>Ключ не подошёл</b> — ' + h(e.message || ''));
    } finally {
      button.classList.remove('is-checking');
      button.disabled = false;
      button.textContent = oldLabel || 'Проверить';
    }
  }
  async function toggleContinuousAction(btn) { /* handled by generic toggle */ }

  async function handleAction(action, button, e) {
    if (action === 'toggle-keys') {
      HUB.ui.keysOpen = !HUB.ui.keysOpen;
      const acc = button.closest('.sh-acc');
      if (acc) acc.classList.toggle('open', HUB.ui.keysOpen);
      button.setAttribute('aria-expanded', HUB.ui.keysOpen ? 'true' : 'false');
      return;
    }
    if (action === 'validate-key') { validateKey(button); return; }
    if (action === 'letter-preview') { letterPreview(button); return; }
    if (action === 'rule-add') { addRule(button.dataset.rule); return; }
    if (action === 'near-clear') { nearSet(null, null, 0, ''); return; }
    if (action === 'resume-pick') { q('[data-sh-drop-input]', button.closest('[data-sh-drop]')).click(); return; }
    if (action === 'resume-view') { resumeView(button.dataset.kind); return; }
    if (action === 'resume-delete') { resumeDelete(button.dataset.kind); return; }
    if (action === 'resume-extra-delete') { resumeExtraDelete(button); return; }
    if (action === 'goto-general-filters') { openSearchResult(SEARCH_INDEX.findIndex(x => x.anchor === 'card-selection')); return; }
    if (action === 'goto-resume') { openSearchResult(SEARCH_INDEX.findIndex(x => x.anchor === 'card-resume')); return; }
    if (action === 'strict-preset') { setStrictness(Number(button.dataset.v), true); return; }
    if (action === 'toggle-total-limit') {
      const l = HUB.snap.limits;
      const on = !l.total_daily_application_limit;
      l.total_daily_application_limit = on ? (Number(l.daily_application_limit) || 15) * 2 : null;
      renderContent(false);
      await execSave('limits', saveLimitsNow).catch(() => {});
      return;
    }
    if (action === 'distribute') {
      const total = HUB.snap.limits.total_daily_application_limit;
      if (!total) { toastHub('Сначала включите общий дневной лимит'); return; }
      await flushSaves();
      button.disabled = true;
      try {
        const res = await api('/api/settings/limits/distribute', 'POST', {});
        const shares = (res && res.shares) || {};
        Object.keys(shares).forEach(id => {
          if (HUB.snap.sources[id]) {
            HUB.snap.sources[id].daily_limit_override = true;
            HUB.snap.sources[id].daily_application_limit = shares[id];
            HUB.snap.sources[id].effective_daily_limit = shares[id];
          }
        });
        HUB.status = await api('/api/status').catch(() => HUB.status);
        const text = Object.keys(shares).map(id => (PLATFORM_LABEL[id] || id) + ' — ' + shares[id]).join(' · ');
        toastHub('<b>Лимиты распределены</b> — ' + h(text));
        rerenderKeepScroll(false);
      } catch (err) {
        toastHub('<b>Не удалось распределить</b> — ' + h(err.message || ''));
      } finally { button.disabled = false; }
      return;
    }
    if (action === 'clear-source-limit') {
      const id = button.dataset.id;
      const src = HUB.snap.sources[id];
      if (src) { src.daily_limit_override = false; delete src.daily_application_limit; }
      refreshDistributionRows();
      try {
        await api('/api/settings', 'POST', { source: id, clear_daily_application_limit: true });
        HUB.status = await api('/api/status').catch(() => HUB.status);
        refreshDistributionRows();
        toastHub('<b>' + h(PLATFORM_LABEL[id]) + '</b> — снова общий лимит');
      } catch (err) { toastHub('<b>Не удалось сбросить лимит</b> — ' + h(err.message || '')); }
      return;
    }
    if (action === 'daemon-toggle') {
      const st = HUB.status || {};
      button.disabled = true;
      try {
        if (st.daemon_running && st.daemon_paused) { await api('/api/daemon/resume', 'POST', {}); toastHub('<b>Планировщик продолжает работу</b>'); }
        else if (st.daemon_running) { await api('/api/daemon/stop', 'POST', {}); toastHub('<b>Планировщик остановлен</b>'); }
        else { await api('/api/daemon/start', 'POST', {}); toastHub('<b>Планировщик запущен</b> — 24/7 и расписания работают'); }
        HUB.status = await api('/api/status').catch(() => HUB.status);
        rerenderKeepScroll(false);
      } catch (err) {
        toastHub('<b>Планировщик не ответил</b> — ' + h(err.message || ''));
        button.disabled = false;
      }
      return;
    }
    if (action === 'refresh') {
      button.classList.add('is-spinning');
      await refreshAll(true);
      button.classList.remove('is-spinning');
      return;
    }
    if (action === 'general-section') { setGeneralSection(button.dataset.shSection || '', {}); return; }
    if (action === 'retry-load') { HUB.ui.loadError = ''; renderContent(false); loadHubData(true).then(() => renderContent(true)); return; }
    if (action === 'open-search') { openPalette(); return; }
    if (action === 'close-overlay') { closeOverlay(); return; }
    if (action === 'apply-drawer') { applyDrawer(); return; }
    if (action === 'apply-catalog') { applyCatalogDrawer(); return; }
    if (action === 'catalog-clear' || action === 'habr-spec-clear') {
      if (HUB.ui.drawerDraft) HUB.ui.drawerDraft.selected = [];
      refreshDrawerBody();
      return;
    }
    if (action === 'platform-cat-remove' || action === 'habr-spec-remove') {
      const source = button.dataset.source || 'habr_career';
      await removeCatalogItem(source, button.dataset.id);
      return;
    }
    if (action === 'gate-back') {
      HUB.ui.gate = null;
      renderContent(false);
      return;
    }
    if (action === 'relogin-hh') {
      closeOverlay();
      if (typeof window.onboarding === 'function') window.onboarding(0);
      else window.location.hash = '#onboarding';
      return;
    }
    if (action === 'hh-set-resume') {
      const id = button.dataset.id || '';
      HUB.snap.hh.schedule.params.resume_id = id;
      qa('.sh-resume-opt', HUB.root).forEach(b => b.classList.toggle('on', (b.dataset.id || '') === id));
      await execSave('hh', () => saveHHNow({ params: { resume_id: id } })).catch(() => {});
      toastHub('<b>Резюме выбрано</b>');
      return;
    }
    if (action === 'hh-remove-query') {
      const idx = Number(button.dataset.index);
      const queries = HUB.snap.hh.schedule.params.queries || [];
      queries.splice(idx, 1);
      renderContent(false);
      await execSave('hh', () => saveHHNow({ params: { queries: queries.slice() } })).catch(() => {});
      loadHhCounts();
      return;
    }
    if (action === 'hh-refresh-counts') { loadHhCounts(true); return; }
    if (action === 'platform-logout') {
      const tabKey = button.dataset.tab || '';
      const cfg = PLATFORM_GATE_META[tabKey] || {};
      openConfirmModal('Выйти из аккаунта?', 'Сессия ' + h(cfg.label || 'площадки') + ' будет удалена с этого компьютера. Настройки сохранятся — войти можно снова в любой момент.', 'platform-logout-confirm', { tab: tabKey });
      return;
    }
    if (action === 'platform-logout-confirm') {
      const tabKey = button.dataset.tab || '';
      closeOverlay();
      await logoutPlatform(tabKey);
      return;
    }
    if (action === 'tg-login') { openTgLogin(); return; }
    if (action === 'tg-logout') {
      openConfirmModal('Выйти из Telegram?', 'Сессия Telegram будет удалена с этого компьютера. Новые посты перестанут приходить до повторного входа.', 'tg-logout-confirm', {});
      return;
    }
    if (action === 'tg-logout-confirm') {
      try {
        await api('/api/telegram/logout', 'POST', {});
        if (HUB.snap.telegram && HUB.snap.telegram.status) HUB.snap.telegram.status.connected = false;
        closeOverlay();
        rerenderKeepScroll(false);
        toastHub('<b>Вы вышли из Telegram</b>');
      } catch (err) { toastHub('<b>Не удалось выйти</b> — ' + h(err.message || '')); }
      return;
    }
    if (action === 'tg-login-keys') {
      const apiId = (q('#shTgApiId', HUB.root) || {}).value || '';
      const apiHash = (q('#shTgApiHash', HUB.root) || {}).value || '';
      if (!/^\d+$/.test(apiId.trim()) || !/^[0-9a-fA-F]{32}$/.test(apiHash.trim())) {
        toastHub('api_id — число, api_hash — 32 hex-символа');
        return;
      }
      button.disabled = true;
      try {
        await api('/api/telegram/keys', 'POST', { api_id: apiId.trim(), api_hash: apiHash.trim() });
        HUB.snap.telegram.status = { ...(HUB.snap.telegram.status || {}), configured: true };
        HUB.ui.login = { step: 'phone' };
        refreshTgLoginBody();
      } catch (err) {
        button.disabled = false;
        toastHub('<b>Ключи не приняты</b> — ' + h(err.message || ''));
      }
      return;
    }
    if (action === 'tg-login-start') {
      const phone = (q('#shTgPhone', HUB.root) || {}).value || '';
      if (!phone.trim()) { toastHub('Введите номер телефона'); return; }
      button.disabled = true;
      button.textContent = 'Отправляю код…';
      try {
        await api('/api/telegram/login/start', 'POST', { phone: phone.trim() });
        HUB.ui.login = { step: 'code' };
        refreshTgLoginBody();
      } catch (err) {
        button.disabled = false; button.textContent = 'Отправить код';
        toastHub('<b>Код не отправлен</b> — ' + h(err.message || ''));
      }
      return;
    }
    if (action === 'tg-login-code') {
      const code = (q('#shTgCode', HUB.root) || {}).value || '';
      if (!code.trim()) { toastHub('Введите код из Telegram'); return; }
      button.disabled = true;
      try {
        const res = await api('/api/telegram/login/code', 'POST', { code: code.trim() });
        if (res && res.needs_password) { HUB.ui.login = { step: 'password' }; refreshTgLoginBody(); return; }
        HUB.snap.telegram.status = { ...(HUB.snap.telegram.status || {}), configured: true, connected: true };
        HUB.ui.login = null;
        closeOverlay();
        rerenderKeepScroll(false);
        toastHub('<b>Telegram подключён</b>');
      } catch (err) {
        button.disabled = false;
        toastHub('<b>Неверный код</b> — ' + h(err.message || ''));
      }
      return;
    }
    if (action === 'tg-login-password') {
      const pass = (q('#shTgPass', HUB.root) || {}).value || '';
      if (!pass) { toastHub('Введите пароль 2FA'); return; }
      button.disabled = true;
      try {
        await api('/api/telegram/login/password', 'POST', { password: pass });
        HUB.snap.telegram.status = { ...(HUB.snap.telegram.status || {}), configured: true, connected: true };
        HUB.ui.login = null;
        closeOverlay();
        rerenderKeepScroll(false);
        toastHub('<b>Telegram подключён</b>');
      } catch (err) {
        button.disabled = false;
        toastHub('<b>Пароль не подошёл</b> — ' + h(err.message || ''));
      }
      return;
    }
    if (action === 'tg-remove-channel') {
      const ch = button.dataset.channel;
      const list = button.dataset.list || 'channels';
      const channels = (HUB.snap.telegram[list] || []).filter(c => String(c).replace(/^@/, '').toLowerCase() !== String(ch).toLowerCase());
      const prev = HUB.snap.telegram[list];
      HUB.snap.telegram[list] = channels;
      renderContent(false);
      try {
        await api('/api/settings/telegram', 'POST', { [list]: channels });
        toastHub('<b>@' + h(ch) + '</b> убран из парсинга');
      } catch (err) {
        HUB.snap.telegram[list] = prev;
        renderContent(false);
        toastHub('<b>Не удалось убрать канал</b> — ' + h(err.message || ''));
      }
      return;
    }
    if (action === 'first-run') { if (window.CJFirstRun) window.CJFirstRun.open(); return; }
    if (action === 'set-theme') {
      const theme = button.dataset.theme || 'dark';
      if (typeof ST !== 'undefined') ST.theme = theme;
      try { localStorage.setItem('cj-theme', theme); } catch (err) { /* ignore */ }
      if (typeof applyTheme === 'function') applyTheme();
      const group = button.closest('[data-sh-group]');
      if (group) qa('button', group).forEach(b => {
        const on = b === button;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      return;
    }
  }

  /* ────────────────────────────── click handler ────────────────────────────── */
  function handleClick(e) {
    if (!HUB.root) return;
    const target = e.target;
    const undoBtn = target.closest && target.closest('[data-sh-undo-resume]');
    if (undoBtn) { q('#shToast').classList.remove('show'); resumeUndo(undoBtn.dataset.shUndoResume); return; }
    const inHub = target.closest && (target.closest('#shOverlay') || target.closest('#shPalette') || target.closest('.sh-wrap'));
    if (!inHub) {
      return;
    }
    if (target.id === 'shOverlay' || (target.classList && target.classList.contains('sh-overlay'))) { closeOverlay(); return; }
    if (target.id === 'shPalette') { closePalette(); return; }

    const result = target.closest('[data-sh-result]');
    if (result) { openSearchResult(Number(result.dataset.shResult)); return; }
    if (sugClick(target)) return;
    const dropEl = target.closest('[data-sh-drop]');
    if (dropEl && target.tagName !== 'INPUT' && !target.closest('[data-sh-action]')) { q('[data-sh-drop-input]', dropEl).click(); return; }
    const mapEl = target.closest('[data-sh-map]');
    if (mapEl && !mapEl.classList.contains('failed')) { nearMapClick(mapEl, e); return; }

    /* overlay-specific clicks */
    if (target.closest('#shOverlay')) {
      const actionEl = target.closest('[data-sh-action]');
      if (actionEl) { handleAction(actionEl.dataset.shAction, actionEl, e); return; }
      const draftSingle = target.closest('[data-sh-draft-single]');
      if (draftSingle) {
        const key = draftSingle.dataset.shDraftSingle;
        if (HUB.ui.drawerDraft) {
          HUB.ui.drawerDraft[key] = String(draftSingle.dataset.shValue);
          const group = draftSingle.closest('[data-sh-draft-group]');
          if (group) qa('button', group).forEach(b => { const on = b === draftSingle; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
          const out = q('[data-sh-draft-out="salary"]', HUB.root);
          if (out && key === 'currency') out.textContent = (HUB.ui.drawerDraft.salary > 0 ? shNum(HUB.ui.drawerDraft.salary) + ' ' : '') + curSym(HUB.ui.drawerDraft.currency);
        }
        return;
      }
      const draftMulti = target.closest('[data-sh-draft-multi]');
      if (draftMulti) {
        const key = draftMulti.dataset.shDraftMulti;
        if (HUB.ui.drawerDraft) {
          const arr = Array.isArray(HUB.ui.drawerDraft[key]) ? HUB.ui.drawerDraft[key] : [];
          const val = String(draftMulti.dataset.shValue);
          const i = arr.indexOf(val);
          if (i >= 0) arr.splice(i, 1); else arr.push(val);
          HUB.ui.drawerDraft[key] = arr;
          const on = arr.includes(val);
          draftMulti.classList.toggle('on', on); draftMulti.setAttribute('aria-pressed', on ? 'true' : 'false');
          if (on) restartClass(draftMulti, 'sh-pop');
        }
        return;
      }
      const draftToggle = target.closest('[data-sh-draft-toggle]');
      if (draftToggle) {
        const key = draftToggle.dataset.shDraftToggle;
        if (HUB.ui.drawerDraft) {
          HUB.ui.drawerDraft[key] = !HUB.ui.drawerDraft[key];
          draftToggle.setAttribute('aria-checked', HUB.ui.drawerDraft[key] ? 'true' : 'false');
        }
        return;
      }
      const draftChipRemove = target.closest('[data-sh-draft-chip-remove]');
      if (draftChipRemove) {
        const key = draftChipRemove.dataset.shDraftChipRemove;
        const val = draftChipRemove.dataset.shValue;
        if (HUB.ui.drawerDraft) {
          HUB.ui.drawerDraft[key] = (HUB.ui.drawerDraft[key] || []).filter(x => String(x) !== String(val));
          refreshDrawerBody();
        }
        return;
      }
      const draftCatRemove = target.closest('[data-sh-draft-cat-remove]');
      if (draftCatRemove) {
        const id = draftCatRemove.dataset.shDraftCatRemove;
        if (HUB.ui.drawerDraft && Array.isArray(HUB.ui.drawerDraft.selected)) {
          HUB.ui.drawerDraft.selected = HUB.ui.drawerDraft.selected.filter(x => String(x) !== String(id));
          refreshDrawerBody();
        }
        return;
      }
      const draftCat = target.closest('[data-sh-draft-cat]');
      if (draftCat) {
        const id = draftCat.dataset.shDraftCat;
        if (HUB.ui.drawerDraft) {
          const arr = Array.isArray(HUB.ui.drawerDraft.selected) ? HUB.ui.drawerDraft.selected : [];
          const i = arr.map(String).indexOf(String(id));
          if (i >= 0) arr.splice(i, 1); else arr.push(String(id));
          HUB.ui.drawerDraft.selected = arr;
          refreshDrawerBody();
        }
        return;
      }
      return;
    }

    const actionEl = target.closest('[data-sh-action]');
    if (actionEl) { handleAction(actionEl.dataset.shAction, actionEl, e); return; }

    const tab = target.closest('[data-sh-tab]');
    if (tab) { switchTab(tab.dataset.shTab, {}); return; }
    const providerEl = target.closest('.sh-provider');
    if (providerEl && q('.sh-providers', HUB.root)?.contains(providerEl)) { selectProvider(providerEl.dataset.shProvider); return; }
    const drawerEl = target.closest('[data-sh-drawer]');
    if (drawerEl) {
      const type = drawerEl.dataset.shDrawer;
      if (type === 'habr-specs') openCatalogDrawer('habr_career');
      else if (type.indexOf('catalog:') === 0) openCatalogDrawer(type.slice(8));
      else openDrawer(type);
      return;
    }
    if (actionEl) { handleAction(actionEl.dataset.shAction, actionEl, e); return; }
    const toggleEl = target.closest('[data-sh-toggle]');
    if (toggleEl) { handleTogglePath(toggleEl.dataset.shToggle, toggleEl); return; }
    const searchFormat = target.closest('[data-sh-search-format]');
    if (searchFormat) { handleSearchFormats('', searchFormat.dataset.shSearchFormat, searchFormat); return; }
    const multiEl = target.closest('[data-sh-multi]');
    if (multiEl) { handleMultiPath(multiEl.dataset.shMulti, multiEl.dataset.shValue, multiEl); return; }
    const chooseEl = target.closest('[data-sh-choose]');
    if (chooseEl) { handleChoosePath(chooseEl.dataset.shChoose, chooseEl.dataset.shValue, chooseEl); return; }
    const chipRemove = target.closest('[data-sh-chip-remove]');
    if (chipRemove) { removeChip(chipRemove); return; }
  }
  function handleInput(e) {
    if (!HUB.root) return;
    const t = e.target;
    if (t.matches && t.matches('[data-sh-sug-input]')) { sugInput(t); return; }
    if (t.matches && t.matches('[data-sh-near-radius]')) { nearRadiusInput(t, false); return; }
    if (t.closest && t.closest('#shOverlay')) {
      if (t.matches('[data-sh-draft-text]') && HUB.ui.drawerDraft) { HUB.ui.drawerDraft[t.dataset.shDraftText] = t.value; return; }
      if (t.matches('[data-sh-draft-range]')) {
        const key = t.dataset.shDraftRange;
        if (HUB.ui.drawerDraft) {
          HUB.ui.drawerDraft[key] = Number(t.value);
          t.style.setProperty('--p', pct(t.value, Number(t.min), Number(t.max)).toFixed(1) + '%');
          const out = q('[data-sh-draft-out="' + key + '"]', HUB.root);
          if (out) {
            if (key === 'salary') out.textContent = HUB.ui.drawerDraft.salary > 0 ? shNum(HUB.ui.drawerDraft.salary) + ' ' + curSym(HUB.ui.drawerDraft.currency || 'RUR') : 'Любая';
            else if (key === 'safetyCap') out.textContent = HUB.ui.drawerDraft.safetyCap + ' / день';
          }
        }
      }
      if (t.id === 'shCatSearch') {
        const qv = t.value.trim().toLowerCase();
        qa('[data-sh-cat-group]', HUB.root).forEach(group => {
          let any = false;
          qa('.sh-cat-item', group).forEach(btn => {
            const show = !qv || btn.textContent.toLowerCase().includes(qv);
            btn.style.display = show ? '' : 'none';
            if (show) any = true;
          });
          group.style.display = any ? '' : 'none';
        });
      }
      return;
    }
    if (t.closest && t.closest('#shPalette')) {
      if (t.id === 'shPaletteInput') {
        HUB.ui.paletteSel = 0;
        renderPaletteResults();
      }
      return;
    }
    if (!t.closest('.sh-wrap')) return;

    if (t.matches('[data-sh-range]')) {
      const path = t.dataset.shRange;
      let value = Number(t.value);
      const l = HUB.snap.limits;
      if (path === 'limits.strictness') { setStrictness(value); return; }
      {
        setPath(HUB.snap, path, value);
      }
      t.style.setProperty('--p', pct(value, Number(t.min), Number(t.max)).toFixed(1) + '%');
      updateDerivedUI(path);
      queuePathSave(path, 220);
      return;
    }
    if (t.matches('[data-sh-input]')) {
      const path = t.dataset.shInput;
      if (t.type === 'number') {
        if (t.value === '' && path === 'limits.total_daily_application_limit') {
          HUB.snap.limits.total_daily_application_limit = null;
          t.classList.remove('is-error');
        } else if (t.value === '' && (path === 'telegram.active_hours_start' || path === 'telegram.active_hours_end' || /_(lat|lng)$/.test(path))) {
          setPath(HUB.snap, path, null);
        } else {
          const num = Number(t.value);
          const min = t.min !== '' ? Number(t.min) : -Infinity;
          const max = t.max !== '' ? Number(t.max) : Infinity;
          if (!isFinite(num) || num < min || num > max) { t.classList.add('is-error'); return; }
          t.classList.remove('is-error');
          setPath(HUB.snap, path, num);
        }
      } else {
        setPath(HUB.snap, path, t.value);
      }
      if (path === 'hh.schedule.params.queries' || path === 'hh.schedule.per_day') {
        /* per_day also appears in distribution table; leave until blur */
      }
      if (path.endsWith('.salary')) updateDerivedUI(path);
      const delay = t.tagName === 'TEXTAREA' || t.type !== 'number' ? 550 : 380;
      queuePathSave(path, delay);
      return;
    }
    if (t.matches('[data-sh-chip-add]')) {
      /* handled on Enter/comma; optional live suggestions nothing */
      return;
    }
    if (t.matches('[data-sh-draft-chip-add]')) {
      return;
    }
    if (t.matches('[data-sh-key-input]')) {
      const row = t.closest('.sh-keyrow');
      if (row) { row.classList.remove('is-error'); }
      return;
    }
  }
  function handleChange(e) {
    if (!HUB.root) return;
    const t = e.target;
    if (t.matches && t.matches('[data-sh-near-radius]')) { nearRadiusInput(t, true); return; }
    if (t.matches && t.matches('[data-sh-drop-input]')) { const f = t.files[0]; t.value = ''; resumeUpload(t.closest('[data-sh-drop]'), f); return; }
    if (t.closest && t.closest('#shOverlay')) {
      if (t.matches('[data-sh-draft-select]')) {
        const key = t.dataset.shDraftSelect;
        if (HUB.ui.drawerDraft) {
          HUB.ui.drawerDraft[key] = key === 'period' || key === 'sort' || key === 'salary' ? Number(t.value) : t.value;
        }
      }
      return;
    }
    if (!t.closest || !t.closest('.sh-wrap')) return;
    if (t.matches('[data-sh-select]')) {
      const path = t.dataset.shSelect;
      const old = getPath(HUB.snap, path);
      let value = coerceValue(path, t.value, old);
      if (path === 'telegram.active_hours_start' || path === 'telegram.active_hours_end') value = t.value === '' ? null : Number(t.value);
      if (path === 'llm.model' || path === 'llm.mode' || path === 'llm.provider' || path === 'limits.cover_letter_style' || path === 'platform.habr_career.salary_currency') value = String(t.value);
      setPath(HUB.snap, path, value);
      queuePathSave(path, 0);
      return;
    }
    if (t.matches('[data-sh-source-limit]')) {
      const id = t.dataset.shSourceLimit;
      const num = Number(t.value);
      if (!isFinite(num) || num < 1) { t.classList.add('is-error'); return; }
      t.classList.remove('is-error');
      const src = HUB.snap.sources[id];
      if (src) { src.daily_limit_override = true; src.daily_application_limit = num; src.effective_daily_limit = num; }
      api('/api/settings', 'POST', { source: id, daily_application_limit: num })
        .then(async () => {
          HUB.status = await api('/api/status').catch(() => HUB.status);
          refreshDistributionRows();
          toastHub('<b>' + h(PLATFORM_LABEL[id]) + '</b> — свой лимит ' + num + ' в день');
        })
        .catch(err => { toastHub('<b>Лимит не сохранён</b> — ' + h(err.message || '')); scheduleResync(); });
      return;
    }
    if (t.matches('[data-sh-input]')) {
      /* flush pending queued input immediately on blur/change */
      const path = t.dataset.shInput;
      const key = saveKeyForPath(path);
      if (HUB.queue[key]) {
        clearTimeout(HUB.queue[key].timer);
        const fn = HUB.queue[key].fn;
        delete HUB.queue[key];
        execSave(key, fn).then(() => refreshStatusSoon()).catch(() => {});
      }
      if (path === 'limits.daily_application_limit' || path === 'limits.linkedin_daily_application_limit' || path === 'hh.schedule.per_day') {
        refreshStatusSoon();
      }
      return;
    }
  }
  function addChipFromInput(input, draft) {
    const path = draft ? input.dataset.shDraftChipAdd : input.dataset.shChipAdd;
    const raw = input.value.trim();
    if (!path || !raw) return;
    const value = raw.replace(/,$/, '').trim();
    if (!value) return;
    if (draft) {
      const arr = Array.isArray(HUB.ui.drawerDraft[path]) ? HUB.ui.drawerDraft[path] : [];
      if (!arr.map(x => String(x).toLowerCase()).includes(value.toLowerCase())) arr.push(value);
      HUB.ui.drawerDraft[path] = arr;
      refreshDrawerBody();
      const nextInput = q('[data-sh-draft-chip-add="' + path + '"]', HUB.root);
      if (nextInput) nextInput.focus();
      return;
    }
    const arr = getPath(HUB.snap, path);
    if (!Array.isArray(arr)) return;
    if (arr.map(x => String(x).toLowerCase()).includes(value.toLowerCase())) { input.value = ''; return; }
    arr.push(value);
    input.value = '';
    const box = input.closest('.sh-chip-box');
    if (box) {
      const tmp = document.createElement('div');
      tmp.innerHTML = chipTag(path, value, chipTone(path));
      const el = tmp.firstElementChild;
      el.classList.add('sh-enter');
      box.insertBefore(el, input);
      const count = q('[data-sh-chip-count="' + path + '"]', HUB.root);
      if (count) { count.textContent = String(arr.length); restartClass(count, 'sh-pop'); }
    }
    queuePathSave(path, 380);
  }
  function chipTone(path) {
    if (/stop|blacklist/.test(path)) return 'danger';
    if (/reloc|locations|tags/.test(path)) return 'amber';
    return 'info';
  }
  function removeChip(button) {
    const path = button.dataset.shChipRemove;
    const value = button.dataset.shValue;
    const arr = getPath(HUB.snap, path);
    if (!Array.isArray(arr)) return;
    const i = arr.map(String).indexOf(String(value));
    if (i >= 0) arr.splice(i, 1);
    const tag = button.closest('.sh-tag');
    if (tag) tag.remove();
    const count = q('[data-sh-chip-count="' + path + '"]', HUB.root);
    if (count) { count.textContent = String(arr.length); restartClass(count, 'sh-pop'); }
    queuePathSave(path, 0);
  }
  function handleKeydown(e) {
    if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
      const setVisible = !document.getElementById('set')?.hidden;
      if (!setVisible && HUB.ui.tab !== 'set') {
        if (document.body.classList.contains('sh-active')) { /* still allow */ } else return;
      }
      e.preventDefault();
      if (HUB.ui.paletteOpen) closePalette(); else openPalette();
      return;
    }
    if (!HUB.root) return;
    if (e.key === 'Escape') {
      if (HUB.ui.paletteOpen) { e.preventDefault(); closePalette(); return; }
      if (HUB.ui.drawer || HUB.ui.modal) { e.preventDefault(); closeOverlay(); return; }
    }
    if (HUB.ui.paletteOpen) {
      const items = qa('.sh-palette-item', HUB.root);
      if (!items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); HUB.ui.paletteSel = (HUB.ui.paletteSel + 1) % items.length; updatePaletteSelection(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); HUB.ui.paletteSel = (HUB.ui.paletteSel - 1 + items.length) % items.length; updatePaletteSelection(); return; }
      if (e.key === 'Enter') { e.preventDefault(); const idx = Number(items[Math.min(HUB.ui.paletteSel, items.length - 1)].dataset.shResult); openSearchResult(idx); return; }
    }
    const t = e.target;
    const tabEl = t && t.closest && t.closest('.sh-tab');
    if (tabEl && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const tabs = qa('.sh-tab', HUB.root);
      const idx = tabs.indexOf(tabEl);
      const next = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : e.key === 'ArrowLeft' ? (idx - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : tabs.length - 1;
      tabs[next].focus();
      switchTab(tabs[next].dataset.shTab, {});
      return;
    }
    if (t && t.matches && t.matches('[data-sh-sug-input]')) { sugKeydown(e, t); return; }
    if (t && t.matches && t.matches('.sh-suggest-item') && e.key === 'Escape') { sugClose(t.closest('[data-sh-sug]')); return; }
    if (t && t.matches && t.matches('[data-sh-chip-add]') && (e.key === 'Enter' || e.key === ',')) {
      e.preventDefault();
      addChipFromInput(t, false);
      return;
    }
    if (t && t.matches && t.matches('[data-sh-draft-chip-add]') && (e.key === 'Enter' || e.key === ',')) {
      e.preventDefault();
      addChipFromInput(t, true);
      return;
    }
    if (t && t.matches && t.matches('[data-sh-chip-add]') && e.key === 'Backspace' && !t.value) {
      const box = t.closest('.sh-chip-box');
      const last = box ? qa('.sh-tag', box).pop() : null;
      if (last) { const btn = q('[data-sh-chip-remove]', last); if (btn) { e.preventDefault(); removeChip(btn); } }
    }
  }
  function handleSubmit(e) {
    if (!HUB.root) return;
    const form = e.target;
    if (!form.matches || !form.matches('[data-sh-form]')) return;
    e.preventDefault();
    const kind = form.dataset.shForm;
    if (kind === 'hh-query') {
      const input = form.elements.namedItem('query');
      const text = input ? input.value.trim() : '';
      if (!text) { if (input) restartClass(input, 'is-error'); return; }
      const queries = HUB.snap.hh.schedule.params.queries || [];
      if (!queries.map(x => x.toLowerCase()).includes(text.toLowerCase())) queries.push(text);
      HUB.snap.hh.schedule.params.queries = queries;
      renderContent(false);
      execSave('hh', () => saveHHNow({ params: { queries: queries.slice() } })).then(() => loadHhCounts()).catch(() => {});
      return;
    }
    if (kind === 'tg-channel') {
      const input = form.elements.namedItem('channel');
      let raw = input ? input.value.trim() : '';
      if (!raw) { if (input) restartClass(input, 'is-error'); return; }
      raw = raw.replace(/^https?:\/\/(t\.me\/)?/i, '').replace(/^@/, '').split('/')[0].trim();
      if (!CHANNEL_OK.test(raw)) {
        toastHub('Канал — публичный username 5–32 символа: @python_jobs');
        if (input) restartClass(input, 'is-error');
        return;
      }
      const list = form.dataset.list || 'channels';
      const channels = (HUB.snap.telegram[list] || []).slice();
      if (channels.some(c => String(c).replace(/^@/, '').toLowerCase() === raw.toLowerCase())) {
        toastHub('Канал <b>@' + h(raw) + '</b> уже в списке');
        return;
      }
      channels.push(raw);
      const prev = HUB.snap.telegram[list];
      HUB.snap.telegram[list] = channels;
      renderContent(false);
      api('/api/settings/telegram', 'POST', { [list]: channels })
        .then(res => { HUB.snap.telegram = { ...HUB.snap.telegram, ...res }; toastHub('<b>@' + h(raw) + '</b> добавлен в парсинг'); renderContent(false); })
        .catch(err => { HUB.snap.telegram[list] = prev; renderContent(false); toastHub('<b>Канал не добавлен</b> — ' + h(err.message || '')); });
      return;
    }
    if (kind === 'platform-connect') {
      handlePlatformConnectSubmit(form);
      return;
    }
  }

  /* ────────────────────────────── mounting ────────────────────────────── */
  function mountHub() {
    const set = document.getElementById('set');
    if (!set) return;
    if (q('#shRoot', set) && HUB.mounted) {
      updateLens();
      updateTabsDOM();
      return;
    }
    ensureSidebar();
    set.innerHTML = skeletonHtml();
    HUB.root = q('#shRoot', set);
    HUB.mounted = true;
    renderContent(false);
    requestAnimationFrame(() => {
      updateLens();
      setSaveState();
      updateTabsDOM();
      if (!set.hidden) requestAnimationFrame(updateLens);
    });
    if (HUB.observer) HUB.observer.disconnect();
    HUB.observer = new MutationObserver(() => {
      if (!document.getElementById('set')) return;
      if (!q('#shRoot', set)) {
        HUB.mounted = false;
        mountHub();
      }
    });
    HUB.observer.observe(set, { childList: true });
  }
  function closeHubOverlays() {
    closePalette();
    closeOverlay();
  }
  function wrapShow() {
    if (typeof window.show !== 'function' || window.show.__shWrapped) return;
    const prevShow = window.show;
    const wrapped = function (v) {
      const res = prevShow.apply(this, arguments);
      const isSet = v === 'set';
      document.body.classList.toggle('sh-active', isSet);
      if (isSet) {
        ensureSidebar();
        if (!q('#shRoot', document.getElementById('set') || document)) {
          HUB.mounted = false;
          mountHub();
        }
        requestAnimationFrame(() => { updateLens(); setSaveState(); updateTabsDOM(); });
      } else {
        closeHubOverlays();
      }
      return res;
    };
    wrapped.__shWrapped = true;
    window.show = wrapped;
  }
  function installLiveHooks() {
    try {
      if (typeof LIVE !== 'undefined' && !LIVE && typeof schSync === 'function' && !window.schSync.__shWrapped) {
        window.schSync = Object.assign(function () { return Promise.resolve(true); }, { __shWrapped: true });
      }
    } catch (e) { /* ignore */ }
    // В живом режиме старый live.js вызывает renderSet() после онбординга
    // и автозаполнения — не даём ему затирать хаб.
    try {
      if (typeof window.renderSet === 'function' && !window.renderSet.__shWrapped) {
        const prevRenderSet = window.renderSet;
        const wrappedSet = function () {
          const setEl = document.getElementById('set');
          if (!setEl) return;
          if (!q('#shRoot', setEl)) { HUB.mounted = false; mountHub(); }
        };
        wrappedSet.__shWrapped = true;
        window.renderSet = wrappedSet;
      }
      if (typeof window.schSync === 'function' && !window.schSync.__shWrapped) {
        window.schSync = Object.assign(function () { return Promise.resolve(true); }, { __shWrapped: true });
      }
    } catch (e) { /* ignore */ }
    wrapShow();
  }
  function syncActiveScreen() {
    const setEl = document.getElementById('set');
    if (!setEl) return;
    const visible = !setEl.hidden;
    document.body.classList.toggle('sh-active', visible);
    if (visible) {
      ensureSidebar();
      if (!q('#shRoot', setEl)) { HUB.mounted = false; mountHub(); }
      requestAnimationFrame(() => { updateLens(); setSaveState(); updateTabsDOM(); });
    }
  }
  function initHub() {
    installLiveHooks();
    ensureSidebar();
    mountHub();
    document.addEventListener('click', handleClick, true);
    document.addEventListener('input', handleInput);
    document.addEventListener('change', handleChange);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    // тайл карты не загрузился — показываем запасной путь (метро или адрес)
    document.addEventListener('error', e => { const m = e.target.closest && e.target.closest('[data-sh-map]'); if (m) m.classList.add('failed'); }, true);
    window.addEventListener('resize', () => requestAnimationFrame(updateLens));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateLens).catch(() => {});
    const tabsEl = document.getElementById('tabs');
    if (tabsEl) {
      const tabsObs = new MutationObserver(() => {
        if (!q('.sh-side', tabsEl) || qa('.tab[data-tab="co"]', tabsEl).length > 1) { ensureSidebar(); }
      });
      tabsObs.observe(tabsEl, { childList: true });
    }
    const setScreen = document.getElementById('set');
    if (setScreen) {
      const visObs = new MutationObserver(syncActiveScreen);
      visObs.observe(setScreen, { attributes: true, attributeFilter: ['hidden'] });
    }
    syncActiveScreen();
    loadHubData(false).then(() => {
      renderContent(false);
      updateTabsDOM();
      requestAnimationFrame(() => { updateLens(); setSaveState(); });
    });
    if (typeof liveReady !== 'undefined' && liveReady && liveReady.then) {
      liveReady.then(() => {
        setTimeout(() => {
          window.dispatchEvent(new Event('cj:settings-ready'));
          installLiveHooks();
          const setNow = document.getElementById('set');
          if (setNow) {
            if (!q('#shRoot', setNow)) { HUB.mounted = false; mountHub(); }
            updateTabsDOM();
            requestAnimationFrame(updateLens);
          }
        }, 1200);
      }).catch(() => {});
    }
    window.addEventListener('cj:live-ready', () => {
      installLiveHooks();
      const setNow = document.getElementById('set');
      if (setNow && !q('#shRoot', setNow)) { HUB.mounted = false; mountHub(); }
      updateTabsDOM();
      requestAnimationFrame(updateLens);
    });
    window.CJSettingsHub = {
      refresh: () => refreshAll(false),
      resync: () => loadHubData(true).then(() => { if (HUB.root) { renderContent(false); updateTabsDOM(); } }),
      getSnapshot: () => HUB.snap,
      openTab: (key) => { if (key) switchTab(key); },
      openProfile: () => { if (typeof window.show === 'function') window.show('set'); switchTab('hh'); setTimeout(() => openDrawer('hh-profile'), 80); },
      getState: () => HUB,
      api: (path, method, body) => api(path, method, body),
      toast: (html) => toastHub(html),
      esc: (v) => h(v),
      clone: (v) => clone(v),
      rerender: (animate) => { if (HUB.root) renderContent(animate !== false); },
      rerenderKeepScroll: () => { if (HUB.root) rerenderKeepScroll(false); },
      renderContent,
      switchTab,
      queuePathSave,
      flushSaves,
      runSaveForKey: (path) => runSaveForKey(path),
      setSaveState: () => setSaveState(),
      logoutPlatform,
      platformAccountLabel,
      isPlatformConnected,
      replaceSnapshot: (snap) => {
        HUB.snap = clone(snap);
        HUB.ui.lastError = '';
        HUB.hhCounts = null;
        updateHeaderData();
        updateSideWidgets();
        if (HUB.root) renderContent(false);
        updateTabsDOM();
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHub);
  else initHub();
})();
