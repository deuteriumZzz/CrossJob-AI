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
    { key: 'automation', label: 'Автоматизация', icon: 'bolt', hint: 'Правила, приоритет площадок, окна, квоты и проверка настроек' },
    { key: 'app', label: 'Приложение', icon: 'sliders', hint: 'Тема оформления и резервная копия настроек' }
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
  const WORK_TYPES = [['1', 'На месте'], ['2', 'Удалённо'], ['3', 'Гибрид']];
  const LI_EXPERIENCE = [['1', 'Стажировка'], ['2', 'Начальный'], ['3', 'Ассоциированный'], ['4', 'Средний и старший'], ['5', 'Директор'], ['6', 'Топ-менеджмент']];
  const LI_JOB_TYPES = [['F', 'Полная'], ['P', 'Частичная'], ['C', 'Контракт'], ['T', 'Временная'], ['I', 'Стажировка'], ['V', 'Волонтёрство'], ['O', 'Другая']];
  const HH_FMT = { remote: 'Удалённо', hybrid: 'Гибрид', onsite: 'Офис', any: 'Любой' };
  const HH_EMP = { full: 'Полная', part: 'Частичная', project: 'Проект', probation: 'Стажировка', volunteer: 'Волонтёрство' };
  const HH_SCHEDULE = [['', 'Любой график'], ['fullDay', 'Полный день'], ['shift', 'Сменный'], ['flexible', 'Гибкий'], ['remote', 'Удалённый'], ['flyInFlyOut', 'Вахта']];
  const HH_EXPERIENCE = [['', 'Любой опыт'], ['noExperience', 'Без опыта'], ['between1And3', '1–3 года'], ['between3And6', '3–6 лет'], ['moreThan6', 'Более 6 лет']];
  const HH_ORDER = [['', 'По соответствию'], ['publication_time', 'Сначала новые'], ['salary_desc', 'Зарплата по убыванию'], ['salary_asc', 'Зарплата по возрастанию'], ['distance', 'По расстоянию']];
  const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const CHANNEL_OK = /^[A-Za-z0-9_]{5,32}$/;

  const PLATFORM_EDITABLE = {
    habr_career: ['search_positions', 'careful', 'qualification', 'employment_type', 'specialization_ids', 'skill_ids', 'location_ids', 'company_ids', 'salary_min', 'salary_currency', 'filter_remote', 'filter_hybrid', 'filter_onsite', 'filter_only_with_salary', 'filter_levels', 'filter_employment_types', 'filter_posted_within_days'],
    linkedin: ['search_positions', 'careful', 'locations', 'work_types', 'experience_codes', 'job_types', 'company_ids', 'industry_ids', 'function_ids', 'sort_by', 'filter_remote', 'filter_hybrid', 'filter_onsite', 'filter_only_with_salary', 'filter_levels', 'filter_employment_types', 'filter_posted_within_days'],
    avito: ['search_positions', 'careful', 'qualification', 'employment_type', 'schedule', 'tags', 'salary_min', 'salary_max', 'filter_remote', 'filter_hybrid', 'filter_onsite', 'filter_only_with_salary', 'filter_levels', 'filter_employment_types', 'filter_posted_within_days'],
    geekjob: ['search_positions', 'careful', 'search_tags', 'relocate', 'exclude_agencies', 'min_salary', 'sort', 'filter_remote', 'filter_hybrid', 'filter_onsite', 'filter_only_with_salary', 'filter_levels', 'filter_employment_types', 'filter_posted_within_days'],
    getmatch: ['search_positions', 'careful', 'specializations', 'search_locations', 'seniority', 'salary', 'filter_remote', 'filter_hybrid', 'filter_onsite', 'filter_only_with_salary', 'filter_levels', 'filter_employment_types', 'filter_posted_within_days']
  };

  /* ────────────────────────────── state ────────────────────────────── */
  const HUB = {
    live: false,
    snap: null,
    status: null,
    profiles: { active: '', profiles: [] },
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
      presetOpen: false,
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
  function toastHub(html) {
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
    HUB.ui.toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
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

  /* ────────────────────────────── demo fallback ────────────────────────────── */
  function demoSnapshot() {
    const models = {
      gemini: [{ id: 'gemini-3.6-flash', free: true, recommended: true }, { id: 'gemini-3.7-flash', free: false }, { id: 'gemini-3.5-flash-lite', free: true }],
      claude: [{ id: 'claude-haiku-5-5', free: false, recommended: true }],
      deepseek: [{ id: 'deepseek-chat', free: false, recommended: true }, { id: 'deepseek-reasoner', free: false }],
      groq: [{ id: 'openai/gpt-oss-120b', free: true, recommended: true }, { id: 'openai/gpt-oss-20b', free: true }],
      openai: [{ id: 'gpt-5-mini', free: false, recommended: true }, { id: 'gpt-4o-mini', free: false }]
    };
    const queries = ['Python-разработчик', 'Python backend developer', 'AI/ML backend engineer', 'FastAPI'];
    const params = {
      resume_id: '', queries: queries, salary: null, only_with_salary: false, fmt: ['remote'], emp: 'full', stop: [], city: [], city_any: false, reloc: [], excl: [], accr: false,
      mode: 'balance', rules: [], rule_text: '', letter_always: true, letter_mode: 'ai', letter_style: 'memorable', letter_tone: 'business',
      letter_contacts: '', letter_prompt: '', letter_own: '', letter_notes: '', letter_links: '', industry: '', metro: '', email_employer: false,
      send: false, limit: 10, careful: true, experience: '', period: 0, title_only: false, skip_tests: false, labels: [], order_by: '',
      schedule: '', employment_values: [], work_schedule_by_days: [], search_fields: [], currency: '', professional_role_ids: [], employer_ids: [],
      excluded_employer_ids: [], date_from: '', date_to: '', no_magic: false, premium: null, top_lat: null, bottom_lat: null, left_lng: null,
      right_lng: null, sort_point_lat: null, sort_point_lng: null
    };
    const sources = {};
    ['headhunter', 'geekjob', 'getmatch', 'linkedin', 'habr_career', 'avito'].forEach((id, i) => {
      sources[id] = {
        id: id, label: PLATFORM_LABEL[id] || id, schedule_enabled: i === 0 || i === 4, auto_apply: i !== 1,
        auto_reply: false, interval_hours: 2, effective_daily_limit: id === 'linkedin' ? 8 : 15,
        daily_limit_override: false, applied_today: 0, last_run: null, next_run: null, status: 'never_run', last_error: null
      };
    });
    return {
      llm: {
        provider: 'gemini', model: 'gemini-3.6-flash', models: models, api_key_previews: {}, mode: 'auto',
        fallback_enabled: true, fallback_order: ['claude', 'groq']
      },
      limits: {
        daily_application_limit: 15, linkedin_daily_application_limit: 8, total_daily_application_limit: null,
        job_max_applications: 50, job_min_score: 7.0, job_suitability_score: 8.5, application_retention_days: 0,
        cover_letter_style: 'memorable', cover_letter_prompt: '',
        cover_letter_style_labels: {
          memorable: 'Запоминающийся (высокая конверсия на приглашения)',
          neutral: 'Нейтральный (средняя конверсия на приглашения)',
          classic: 'Классический (чуть ниже средней конверсии)'
        },
        continuous_cycle_enabled: false, continuous_cycle_gap_minutes: 3
      },
      search: {
        positions: ['Python Developer', 'Python разработчик'], locations: [], company_blacklist: ['Crossover'],
        title_blacklist: ['служба по контракту'], location_blacklist: [], remote: true, hybrid: false, onsite: false,
        only_with_salary: false, apply_once_at_company: true, levels: ['middle', 'senior'], employment_types: ['full'], posted_within_days: 0
      },
      platform: {
        habr_career: { search_positions: [], careful: true, qualification: '', employment_type: '', specialization_ids: ['2'], skill_ids: [], location_ids: [], company_ids: [], salary_min: 0, salary_currency: 'RUR', filter_remote: false, filter_hybrid: false, filter_onsite: false, filter_only_with_salary: false, filter_posted_within_days: 0, filter_levels: [], filter_employment_types: [] },
        linkedin: { search_positions: [], careful: true, locations: [], work_types: ['2'], experience_codes: ['4'], job_types: ['F'], company_ids: [], industry_ids: [], function_ids: [], sort_by: '', filter_remote: false, filter_hybrid: false, filter_onsite: false, filter_only_with_salary: false, filter_levels: [], filter_employment_types: [], filter_posted_within_days: 0 },
        avito: { search_positions: [], careful: true, qualification: '', employment_type: '', schedule: '', tags: [], salary_min: 0, salary_max: 0, filter_remote: false, filter_hybrid: false, filter_onsite: false, filter_only_with_salary: false, filter_levels: [], filter_employment_types: [], filter_posted_within_days: 0 },
        geekjob: { search_positions: [], careful: true, search_tags: '', relocate: false, exclude_agencies: false, min_salary: 0, sort: 0, filter_remote: false, filter_hybrid: false, filter_onsite: false, filter_only_with_salary: false, filter_levels: [], filter_employment_types: [], filter_posted_within_days: 0 },
        getmatch: { search_positions: [], careful: true, specializations: [], search_locations: [], seniority: [], salary: 0, filter_remote: false, filter_hybrid: false, filter_onsite: false, filter_only_with_salary: false, filter_levels: [], filter_employment_types: [], filter_posted_within_days: 0 },
        headhunter: { careful: true }
      },
      sources: sources,
      hh: {
        connected: false, resumes: [],
        schedule: { notify: false, apply: false, bump: false, reply: false, per_day: 30, days: [0, 1, 2, 3, 4, 5, 6], hours: [9, 11, 13, 15, 17, 19, 21], params: params, chat_farewell: '', chat_bump: '' },
        today: { limit: 30, sent: 0, left: 30 },
        letter_styles: {
          memorable: { label: 'Запоминающийся', hint: 'Смелое письмо с переосмыслением слабого места' },
          neutral: { label: 'Нейтральный', hint: 'Уверенное совпадение без признания слабых мест' },
          classic: { label: 'Классический', hint: 'Привычная деловая структура' }
        }
      },
      telegram: {
        channels: [], max_post_age_days: 7, auto_message: false, daily_message_limit: 15, active_hours_start: null,
        active_hours_end: null, intro_message_template: '', smart_greeting: true, llm_vacancy_filter: true,
        message_delay_min_seconds: 45, message_delay_max_seconds: 180, channel_counts: {}, status: { configured: false, connected: false }
      },
      telegram_watch: {
        enabled: false, keywords: [], default_keywords: ['python', 'backend'], stop_words: [], role_bonus: '',
        forward_to: 'me', running: false, last_post_at: null, matched: 0, contacts_collected: 0, daemon_running: false,
        channel_backfill_days: 14, preview_before_send: false, night_to_morning: false
      },
      outreach: { letter_instructions: '' },
      auth: { geekjob: false, getmatch: false, habr_career: false, linkedin: false, avito: false },
      daemon_running: false
    };
  }
  function demoStatus(snap) {
    const rows = [];
    Object.keys(snap.sources || {}).forEach(id => {
      const s = snap.sources[id] || {};
      rows.push({
        name: id, label: PLATFORM_LABEL[id] || id, schedule_enabled: !!s.schedule_enabled,
        daily_limit: s.effective_daily_limit, applied_today: 0, status: 'never_run',
        next_run: null, last_run: null, paused: false, readiness: { ready: true, missing: [] },
        continuous_cycle_active: !!s.schedule_enabled
      });
    });
    return { daemon_running: false, daemon_paused: false, sources: rows, continuous_cycle_enabled: !!snap.limits.continuous_cycle_enabled };
  }
  function loadDemoFiles() {
    try {
      const raw = localStorage.getItem('cj-settings-hub-demo-v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.llm && parsed.limits && parsed.hh) return parsed;
      }
    } catch (e) { /* ignore */ }
    return demoSnapshot();
  }
  function saveDemoFiles() {
    if (HUB.live) return;
    try { localStorage.setItem('cj-settings-hub-demo-v2', JSON.stringify(HUB.snap)); } catch (e) { /* ignore */ }
  }
  const DEMO_PROFILES_KEY = 'cj-settings-hub-demo-profiles-v1';
  const DEMO_BUILTINS = [
    { id: 'builtin:python', name: 'Python Backend', description: 'Middle+ · backend-вакансии, Python/FastAPI', builtin: true },
    { id: 'builtin:ai-llm', name: 'AI/LLM', description: 'Senior · LLM, RAG и агенты', builtin: true },
    { id: 'builtin:remote-eu', name: 'Remote / EU', description: 'Удалёнка и Европа · лимиты помягче', builtin: true },
    { id: 'builtin:contract-ip', name: 'Контракт / ИП', description: 'Проектная работа и контракты · осторожный режим', builtin: true }
  ];
  function demoProfileBase() {
    const snap = demoSnapshot();
    return snap;
  }
  function demoBuiltinData(id) {
    const snap = demoProfileBase();
    if (id === 'builtin:python') {
      snap.limits.daily_application_limit = 15;
      snap.limits.linkedin_daily_application_limit = 8;
      return snap;
    }
    if (id === 'builtin:ai-llm') {
      snap.limits.job_min_score = 8.0;
      snap.limits.job_suitability_score = 9.0;
      snap.search.levels = ['senior', 'lead'];
      snap.search.positions = ['AI/LLM Engineer', 'LLM Engineer', 'Python ML Engineer'];
      Object.keys(snap.platform || {}).forEach(site => {
        if (Array.isArray(snap.platform[site].search_positions)) snap.platform[site].search_positions = ['LLM', 'RAG', 'AI', 'Python'];
      });
      snap.hh.schedule.params.queries = ['AI/LLM Engineer', 'Backend Engineer LLM', 'RAG Python', 'Python ML'];
      snap.hh.schedule.params.fmt = ['remote', 'hybrid'];
      snap.hh.schedule.params.salary = 250000;
      return snap;
    }
    if (id === 'builtin:remote-eu') {
      snap.limits.daily_application_limit = 12;
      snap.limits.linkedin_daily_application_limit = 6;
      snap.search.remote = true; snap.search.hybrid = false; snap.search.onsite = false;
      snap.search.levels = ['middle', 'senior'];
      snap.search.locations = ['Remote', 'European Union'];
      snap.platform.linkedin.work_types = ['2'];
      snap.platform.linkedin.locations = ['European Union', 'Remote'];
      snap.platform.habr_career.filter_remote = true;
      snap.platform.avito.tags = ['start_tomorrow'];
      snap.hh.schedule.params.fmt = ['remote'];
      snap.hh.schedule.params.queries = ['Python Developer Remote', 'Backend Engineer EU', 'Python Remote'];
      return snap;
    }
    if (id === 'builtin:contract-ip') {
      snap.limits.daily_application_limit = 10;
      snap.limits.linkedin_daily_application_limit = 5;
      snap.search.employment_types = ['full', 'project'];
      snap.search.remote = true; snap.search.levels = ['middle', 'senior'];
      snap.search.positions = ['Python Contractor', 'Backend Contractor', 'Python-разработчик'];
      snap.platform.linkedin.job_types = ['C', 'F'];
      snap.platform.avito.employment_type = 'full_time';
      snap.platform.avito.tags = ['daily_pay', 'start_tomorrow'];
      snap.hh.schedule.params.emp = 'full';
      snap.hh.schedule.params.queries = ['Python контракт', 'Backend Contractor', 'Python ИП'];
      snap.telegram_watch.keywords = ['контракт', 'ИП', 'project'];
      return snap;
    }
    return snap;
  }
  function loadDemoProfileStore() {
    try {
      const raw = localStorage.getItem(DEMO_PROFILES_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        return { active: String(parsed.active || ''), custom: parsed.custom && typeof parsed.custom === 'object' ? parsed.custom : {} };
      }
    } catch (e) { /* ignore */ }
    return { active: 'builtin:python', custom: {} };
  }
  function saveDemoProfileStore(store) {
    try { localStorage.setItem(DEMO_PROFILES_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ }
  }
  function demoProfileData(id, store) {
    const st = store || loadDemoProfileStore();
    if (st.custom && st.custom[id] && st.custom[id].data) return clone(st.custom[id].data);
    if (DEMO_BUILTINS.some(p => p.id === id)) return demoBuiltinData(id);
    return null;
  }
  function demoProfilesPublic() {
    const st = loadDemoProfileStore();
    const custom = Object.keys(st.custom || {}).map(pid => {
      const row = st.custom[pid];
      return { id: pid, name: row.name || 'Профиль', description: row.description || '', builtin: false, updated_at: row.updated_at || '' };
    });
    const ids = new Set(DEMO_BUILTINS.map(p => p.id).concat(custom.map(p => p.id)));
    const active = ids.has(st.active) ? st.active : '';
    return { active: active, profiles: DEMO_BUILTINS.map(p => ({ ...p })).concat(custom) };
  }
  function demoProfileNameExists(name, exceptId, store) {
    const st = store || loadDemoProfileStore();
    const low = String(name || '').trim().toLowerCase();
    if (DEMO_BUILTINS.some(p => p.name.toLowerCase() === low)) return true;
    return Object.keys(st.custom || {}).some(pid => pid !== exceptId && String(st.custom[pid].name || '').trim().toLowerCase() === low);
  }
  function demoMakeProfileId() {
    return 'p_' + Math.random().toString(36).slice(2, 10);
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
        const res = HUB.live ? await fn() : null;
        HUB.ui.lastError = '';
        saveDemoFiles();
        return res;
      } catch (e) {
        HUB.ui.lastError = e.message || 'Ошибка';
        toastHub('<b>Не сохранилось</b> — ' + h(e.message || 'Проверьте соединение'));
        if (HUB.live) scheduleResync();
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
      if (!HUB.live) return;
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
    if (!HUB.live) return;
    const llm = HUB.snap.llm;
    const res = await api('/api/settings/llm', 'POST', {
      provider: llm.provider, model: llm.model, mode: llm.mode,
      fallback_enabled: !!llm.fallback_enabled,
      fallback_order: Array.isArray(llm.fallback_order) ? llm.fallback_order : []
    });
    HUB.snap.llm = { ...HUB.snap.llm, ...res };
  }
  async function saveLimitsNow() {
    if (!HUB.live) return;
    const l = HUB.snap.limits;
    const total = l.total_daily_application_limit;
    const payload = {
      daily_application_limit: Math.max(1, Number(l.daily_application_limit) || 15),
      linkedin_daily_application_limit: Math.max(1, Number(l.linkedin_daily_application_limit) || 8),
      job_max_applications: Math.max(1, Number(l.job_max_applications) || 50),
      job_min_score: Number(l.job_min_score) || 0,
      job_suitability_score: Number(l.job_suitability_score) || 0,
      cover_letter_style: l.cover_letter_style || 'memorable',
      cover_letter_prompt: l.cover_letter_prompt || '',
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
    if (!HUB.live) return;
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
    if (!HUB.live) return;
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
    if (!HUB.live) return;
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
    if (!HUB.live) return;
    const res = await api('/api/settings/hh', 'POST', patch || {});
    if (res && res.hh) {
      if (res.hh.schedule) HUB.snap.hh.schedule = res.hh.schedule;
      if (res.hh.today) HUB.snap.hh.today = res.hh.today;
    }
    if (res && res.limits) HUB.snap.limits = { ...HUB.snap.limits, ...res.limits };
  }
  async function saveTelegramNow(patch) {
    if (!HUB.live) return;
    const prev = HUB.snap.telegram || {};
    const res = await api('/api/settings/telegram', 'POST', patch || {});
    HUB.snap.telegram = { ...prev, ...res };
  }
  async function saveWatchNow(patch) {
    if (!HUB.live) return;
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
    if (!HUB.live) return;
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
    if (window.CJSettingsAutomation && typeof window.CJSettingsAutomation.guardSave === 'function') {
      try { if (window.CJSettingsAutomation.guardSave(path) === false) return; } catch (e) { /* ignore */ }
    }
    const key = saveKeyForPath(path);
    scheduleSave(key, () => runSaveForKey(path), delay == null ? 380 : delay);
  }
  function refreshStatusSoon() {
    if (!HUB.live) return;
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
  const FALLBACK_CATALOGS = JSON.parse(`{"habr": [{"id": "2", "title": "Бэкенд-разработчик", "group": "Разработка"}, {"id": "1", "title": "Десктоп разработчик", "group": "Разработка"}, {"id": "3", "title": "Фронтенд-разработчик", "group": "Разработка"}, {"id": "4", "title": "Фулстек разработчик", "group": "Разработка"}, {"id": "5", "title": "Разработчик мобильных приложений", "group": "Разработка"}, {"id": "6", "title": "Разработчик игр", "group": "Разработка"}, {"id": "7", "title": "Инженер встраиваемых систем", "group": "Разработка"}, {"id": "8", "title": "Системный инженер", "group": "Разработка"}, {"id": "9", "title": "Технический директор", "group": "Топ-менеджмент"}, {"id": "10", "title": "Инженер по автоматизации тестирования", "group": "Тестирование"}, {"id": "11", "title": "Инженер по производительности", "group": "Тестирование"}, {"id": "12", "title": "Инженер по тестированию (QA)", "group": "Тестирование"}, {"id": "13", "title": "Инженер по обеспечению качества", "group": "Тестирование"}, {"id": "14", "title": "Аналитик по обеспечению качества", "group": "Тестирование"}], "geekjob": [{"id": "5", "title": "Backend", "group": "GeekJob"}, {"id": "6", "title": "Fullstack", "group": "GeekJob"}, {"id": "7", "title": "Frontend", "group": "GeekJob"}, {"id": "8", "title": "Mobile", "group": "GeekJob"}, {"id": "11", "title": "Ansible", "group": "GeekJob"}, {"id": "12", "title": "Chef", "group": "GeekJob"}, {"id": "13", "title": "Docker", "group": "GeekJob"}, {"id": "14", "title": "Kubernetes", "group": "GeekJob"}, {"id": "15", "title": "Nagios", "group": "GeekJob"}, {"id": "16", "title": "Puppet", "group": "GeekJob"}, {"id": "18", "title": "BSD", "group": "GeekJob"}, {"id": "19", "title": "Linux", "group": "GeekJob"}, {"id": "20", "title": "Mac", "group": "GeekJob"}, {"id": "21", "title": "Windows", "group": "GeekJob"}], "getmatch": [{"id": "qa_auto", "title": "QA Auto", "group": "GetMatch"}, {"id": "project_management", "title": "Project Manager", "group": "GetMatch"}, {"id": "engineering_management", "title": "CTO / CIO", "group": "GetMatch"}, {"id": "qa_manual", "title": "QA Manual", "group": "GetMatch"}, {"id": "information_security", "title": "Information Security", "group": "GetMatch"}, {"id": "data_science", "title": "Data Scientist & Machine Learning", "group": "GetMatch"}, {"id": "architect", "title": "Architect", "group": "GetMatch"}, {"id": "c_language", "title": "C", "group": "GetMatch"}, {"id": "sales", "title": "Sales ", "group": "GetMatch"}, {"id": "marketing", "title": "Marketing", "group": "GetMatch"}, {"id": "systems_network_engineering", "title": "Systems & Network Engineering", "group": "GetMatch"}, {"id": "embedded", "title": "Embedded", "group": "GetMatch"}, {"id": "dev_ops", "title": "DevOps", "group": "GetMatch"}, {"id": "sre", "title": "SRE", "group": "GetMatch"}]}`);
  function ensureCatalogs() {
    if (catalogPromise) return catalogPromise;
    catalogPromise = Promise.all([
      fetch('/habr-filter-catalog.json').then(r => (r.ok ? r.json() : [])).catch(() => []),
      fetch('/platform-filter-catalogs.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}))
    ]).then(([habr, plat]) => {
      HUB.catalogs = {
        habr: Array.isArray(habr) && habr.length ? habr : FALLBACK_CATALOGS.habr,
        geekjob: Array.isArray(plat.geekjob) && plat.geekjob.length ? plat.geekjob : FALLBACK_CATALOGS.geekjob,
        getmatch: Array.isArray(plat.getmatch) && plat.getmatch.length ? plat.getmatch : FALLBACK_CATALOGS.getmatch
      };
      return HUB.catalogs;
    });
    return catalogPromise;
  }
  async function loadHubData(silent) {
    if (HUB.ui.refreshing) return;
    HUB.ui.refreshing = true;
    try {
      const [snap, status, profiles, funnel] = await Promise.all([
        api('/api/settings/hub'),
        api('/api/status').catch(() => null),
        api('/api/settings/profiles').catch(() => ({ active: '', profiles: [] })),
        api('/api/analytics/funnel').catch(() => null)
      ]);
      HUB.live = true;
      HUB.snap = snap;
      HUB.status = status || demoStatus(snap);
      HUB.profiles = profiles || { active: '', profiles: [] };
      HUB.funnel = funnel || { applied: 0, replied: 0, interview: 0, test_task: 0, offer: 0, rejected: 0 };
      HUB.ui.lastError = '';
      HUB.hhCounts = null;
      ensureCatalogs();
      updateHeaderData();
      updateSideWidgets();
    } catch (e) {
      if (!HUB.snap) {
        HUB.live = false;
        HUB.snap = loadDemoFiles();
        HUB.status = demoStatus(HUB.snap);
        HUB.profiles = demoProfilesPublic();
        HUB.funnel = { applied: 14, replied: 3, interview: 2, test_task: 1, offer: 0, rejected: 3 };
        HUB.hhCounts = {};
        ensureCatalogs();
        updateHeaderData();
        updateSideWidgets();
      }
      if (!silent) toastHub('<b>Демо-режим</b> — сервер недоступен, настройки сохраняются локально');
    } finally {
      HUB.ui.refreshing = false;
    }
  }
  async function refreshAll(showToast) {
    if (HUB.ui.refreshing) return;
    await flushSaves();
    await loadHubData(true);
    updateProfilesUI();
    renderContent(false);
    renderProfilesMenu();
    if (showToast) toastHub('<b>Данные обновлены</b> — настройки синхронизированы с сервером');
  }

  /* ────────────────────────────── sidebar ────────────────────────────── */
  function ensureSidebar() {
    const tabs = document.getElementById('tabs');
    if (!tabs) return;
    if (!q('[data-tab="set"]', tabs)) {
      tabs.insertAdjacentHTML('beforeend', '<button type="button" class="tab" data-tab="set" aria-label="Настройки"><svg class="i" width="22" height="22" viewBox="0 0 24 24">' + SH_UI.spark + '</svg><span>Настройки</span></button>');
    }
    qa('.tab[data-act="forms"]', tabs).slice(1).forEach(el => el.remove());
    if (!q('.tab[data-act="forms"]', tabs)) {
      const setTab = q('[data-tab="set"]', tabs);
      const html = '<button type="button" class="tab side-only sh-nav-forms" data-act="forms" aria-label="Анкеты"><svg class="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.6"/><path d="M9 8h6M9 12h6M9 16h3"/></svg><span>Анкеты</span></button>';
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
  function updateSideWidgets() {
    const limitBox = document.getElementById('shSideLimit');
    const funBox = document.getElementById('shSideFunnel');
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
    const f = HUB.live && HUB.funnel ? HUB.funnel : { applied: 14, replied: 1, interview: 2, test_task: 0, offer: 0, rejected: 2 };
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
  function demoResumes() {
    return [
      { id: 'demo_resume_backend', title: 'Python Backend · основной', status: 'обновлено сегодня' },
      { id: 'demo_resume_llm', title: 'Python AI/LLM', status: 'обновлено 2 дня назад' }
    ];
  }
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
  function platformAccountCard(tab, index) {
    const cfg = PLATFORM_GATE_META[tab] || {};
    const label = cfg.label || tab;
    return '<section class="sh-card sh-col-12 sh-account-card" id="account-' + h(tab) + '" data-sh-anchor="account-' + h(tab) + '" style="--cat:#7FA99B;--i:' + (index || 0) + '" data-search="аккаунт сессия войти выйти ' + h(label) + '">' +
      '<div class="sh-card-body sh-account-body">' +
      '<span class="sh-account-dot">' + statusDot('ok') + '</span>' +
      '<div class="sh-account-main"><b>' + h(label) + ' подключён</b><small>Сессия сохранена на этом компьютере — можно выйти и войти другим аккаунтом</small></div>' +
      '<span class="sh-badge-soft">Сессия OK</span>' +
      '<button type="button" class="sh-btn outline sm" data-sh-action="platform-logout" data-tab="' + h(tab) + '">' + shUI('logout', 13) + '<span>Выйти</span></button>' +
      '</div></section>';
  }
  function connectDemoPlatform(tab) {
    const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
    if (!cfg) return;
    const platform = cfg.platform;
    if (platform === 'headhunter') {
      HUB.snap.hh.connected = true;
      if (!(HUB.snap.hh.resumes || []).length) HUB.snap.hh.resumes = demoResumes();
    } else if (platform === 'telegram') {
      HUB.snap.telegram = HUB.snap.telegram || {};
      HUB.snap.telegram.status = { configured: true, connected: true };
    } else {
      HUB.snap.auth = HUB.snap.auth || {};
      HUB.snap.auth[platform] = true;
    }
    HUB.ui.gate = null;
    saveDemoFiles();
    updateHeaderData();
    updateSideWidgets();
    if (HUB.ui.modal === tab) {
      HUB.ui.modal = null;
      closeOverlay();
      openPlatformModal(tab);
    }
    renderContent(true);
    updateTabsDOM();
    if (typeof window.CJSettingsAutomation !== 'undefined' && window.CJSettingsAutomation && typeof window.CJSettingsAutomation.onPlatformAuthChange === 'function') {
      try { window.CJSettingsAutomation.onPlatformAuthChange(tab, true); } catch (e) { /* ignore */ }
    }
    toastHub('<b>' + h(cfg.label) + ' подключён</b> — настройки площадки открыты');
  }
  async function handlePlatformConnectSubmit(form) {
    const tab = form.dataset.platformTab || '';
    const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
    if (!cfg) return;
    if (HUB.live) {
      if (tab === 'hh') {
        if (typeof window.onboarding === 'function') window.onboarding(0);
        else toastHub('Вход hh.ru доступен в полной версии');
        return;
      }
      if (tab === 'telegram') { closeOverlay(); openTgLogin(); return; }
      if (typeof window.openPlatformAuthLogin === 'function') {
        window.openPlatformAuthLogin(cfg.platform, function () {
          loadHubData(true).then(function () {
            if (HUB.ui.modal === tab) { refreshPlatformModalBody(); }
            renderContent(false);
            updateTabsDOM();
          });
        });
        return;
      }
      toastHub('Вход ' + h(cfg.label) + ' доступен в полной версии');
      return;
    }
    connectDemoPlatform(tab);
  }
  async function logoutPlatform(tab) {
    const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
    if (!cfg) return;
    const platform = cfg.platform;
    if (HUB.live) {
      try {
        if (platform === 'telegram') await api('/api/telegram/logout', 'POST', {});
        else if (platform === 'headhunter') await api('/api/hh/run', 'POST', { name: 'logout', confirm: true, args: {} }).catch(() => {});
        else await api('/api/platform-auth/' + encodeURIComponent(platform) + '/logout', 'POST', {}).catch(() => {});
      } catch (e) { /* ignore */ }
      try { HUB.snap = await api('/api/settings/hub'); } catch (e) { /* keep local */ }
      HUB.ui.gate = null;
      renderContent(true);
      updateTabsDOM();
      toastHub('<b>' + h(cfg.label) + '</b> — вы вышли из аккаунта');
      return;
    }
    if (platform === 'headhunter') { HUB.snap.hh.connected = false; HUB.snap.hh.resumes = []; }
    else if (platform === 'telegram') { HUB.snap.telegram.status = { configured: false, connected: false }; }
    else { HUB.snap.auth = HUB.snap.auth || {}; HUB.snap.auth[platform] = false; }
    HUB.ui.gate = null;
    saveDemoFiles();
    updateHeaderData();
    updateSideWidgets();
    renderContent(true);
    updateTabsDOM();
    if (typeof window.CJSettingsAutomation !== 'undefined' && window.CJSettingsAutomation && typeof window.CJSettingsAutomation.onPlatformAuthChange === 'function') {
      try { window.CJSettingsAutomation.onPlatformAuthChange(tab, false); } catch (e) { /* ignore */ }
    }
    toastHub('<b>' + h(cfg.label) + '</b> — вы вышли из аккаунта');
  }
  function platformAuthCard(source, connected, title, sub) {
    return accountStatus(!!connected, title, sub, connected ? 'Сессия OK' : 'Не подключён') +
      '<div class="sh-auth-host" data-sh-auth="' + h(source) + '"></div>' +
      hintLine('shield', 'Вход выполняется на сайте площадки; пароль хранится только в вашем локальном профиле.');
  }
  function mountPlatformAuth() {
    if (!HUB.live || typeof window.renderPlatformAuth !== 'function') return;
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
  function fallbackHtml() {
    const llm = HUB.snap.llm;
    if (!llm.fallback_enabled) return '';
    const order = Array.isArray(llm.fallback_order) ? llm.fallback_order.filter(id => id !== llm.provider) : [];
    const rest = PROVIDERS.map(p => p.id).filter(id => id !== llm.provider && !order.includes(id));
    const rows = order.map((id, i) => {
      const p = PROVIDERS.find(x => x.id === id) || { id: id, name: id, logo: '' };
      return '<div class="sh-fb-row">' +
        '<span class="sh-fb-num mono">' + (i + 1) + '</span>' +
        '<span class="sh-prov-logo sm"><img src="' + p.logo + '" alt=""></span>' +
        '<span class="sh-fb-name">' + h(p.name) + '</span>' +
        (providerKeyPreview(id) ? '<span class="sh-fb-ok" title="Ключ сохранён">' + shUI('check', 12) + '</span>' : '<span class="sh-fb-nok">нет ключа</span>') +
        '<span class="sh-fb-actions">' +
        '<button type="button" data-sh-action="fallback-up" data-id="' + h(id) + '" aria-label="Выше" ' + (i === 0 ? 'disabled' : '') + '>' + shUI('up', 13) + '</button>' +
        '<button type="button" data-sh-action="fallback-down" data-id="' + h(id) + '" aria-label="Ниже" ' + (i === order.length - 1 ? 'disabled' : '') + '>' + shUI('down', 13) + '</button>' +
        '<button type="button" data-sh-action="fallback-remove" data-id="' + h(id) + '" aria-label="Убрать из резерва">' + shUI('close', 13) + '</button>' +
        '</span></div>';
    }).join('');
    const adds = rest.length ? '<div class="sh-fb-add"><span>Добавить резерв:</span>' + rest.map(id => {
      const p = PROVIDERS.find(x => x.id === id);
      return '<button type="button" class="sh-fb-add-btn" data-sh-action="fallback-add" data-id="' + h(id) + '">' + providerLogo(p, 14) + h(p.name) + '</button>';
    }).join('') + '</div>' : '';
    return '<div class="sh-fallback" id="shFallback"><div class="sh-fallback-cap">Резервные провайдеры — пробуются по порядку</div>' +
      (rows || '<div class="sh-fb-empty">Пока никого — при ошибке основной модели запрос не переключится.</div>') + adds + '</div>';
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
    const keyRows = PROVIDERS.map(function (p) {
      const prev = previews[p.id] || '';
      return '<div class="sh-keyrow" data-sh-keyrow="' + p.id + '" data-valid="' + (prev ? 'true' : 'false') + '">' +
        '<span class="sh-prov-logo sm"><img src="' + p.logo + '" alt=""></span>' +
        '<span class="sh-keymeta"><b>' + h(p.name) + '</b><small>' + (prev ? 'Ключ сохранён · ' + h(prev) : 'Ключ не задан') + '</small></span>' +
        '<div class="sh-keyfield"><input class="sh-input mono" type="password" data-sh-key-input="' + p.id + '" value="" placeholder="' + (prev ? 'Новый ключ (текущий: ' + h(prev) + ')' : 'Вставьте API-ключ') + '" autocomplete="off" spellcheck="false" aria-label="API-ключ ' + h(p.name) + '">' +
        '<button type="button" class="sh-mini-btn" data-sh-action="validate-key" data-sh-provider="' + p.id + '">Проверить</button></div></div>';
    }).join('');
    return '<div class="sh-providers">' + providerCards + '</div>' +
      '<div class="sh-split">' +
      '<div class="sh-field">' + fieldLabel('Модель', '<span class="sh-field-hint">' + h(PROVIDER_LABEL[llm.provider] || '') + '</span>') + modelSelect + '</div>' +
      '<div class="sh-field">' + fieldLabel('Режим выбора модели') + seg('llm.mode', [['auto', 'Авто'], ['free', 'Бесплатные'], ['paid', 'Платные']], llm.mode) + '</div>' +
      '</div>' +
      toggleRow('llm.fallback_enabled', 'Резервная модель при сбое', 'Если основная недоступна или вернула ошибку', llm.fallback_enabled) +
      fallbackHtml() +
      '<div class="sh-acc ' + (HUB.ui.keysOpen ? 'open' : '') + '">' +
      '<button type="button" class="sh-acc-head" data-sh-action="toggle-keys" aria-expanded="' + (HUB.ui.keysOpen ? 'true' : 'false') + '">' +
      '<span class="sh-acc-title">' + shIcon('key', 15) + ' API-ключи <span class="sh-acc-count" id="shKeysCount">' + savedCount + ' из ' + PROVIDERS.length + ' сохранено</span></span>' +
      '<span class="sh-acc-chev">' + shUI('chev', 15) + '</span></button>' +
      '<div class="sh-acc-body"><div class="sh-acc-inner"><div class="sh-keyrows">' + keyRows + '</div>' +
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
      rangeField({ label: 'Пауза между ходами площадок', path: 'limits.continuous_cycle_gap_minutes', outPath: 'limits.continuous_cycle_gap_minutes', min: 1, max: 60, step: 1, value: l.continuous_cycle_gap_minutes, display: l.continuous_cycle_gap_minutes + ' мин', scale: ['1 мин', '60 мин'] }) +
      '<div class="sh-daemon-row"><span class="sh-daemon-state"><span class="sh-status-dot ' + daemonKind + '"></span><span id="shDaemonText">' + daemonText + '</span></span>' +
      '<button type="button" class="sh-btn ' + (running && !paused ? 'outline' : 'primary') + ' sm" data-sh-action="daemon-toggle">' +
      (running && !paused ? shUI('stop', 13) + ' Остановить' : paused ? shUI('play', 13) + ' Продолжить' : shUI('play', 13) + ' Запустить') + '</button></div>' +
      warning +
      hintLine('loop', 'В круге участвуют площадки с включённым расписанием. Дневные лимиты и per_day у hh сохраняются, ночью отклики тоже идут.');
  }

  function distributionRowsHtml() {
    const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
    const st = HUB.status || {};
    const statusMap = Object.fromEntries((st.sources || []).map(s => [s.name, s]));
    const continuous = !!HUB.snap.limits.continuous_cycle_enabled;
    return ids.map(id => {
      const isHH = id === 'headhunter';
      const src = HUB.snap.sources[id] || {};
      const stRow = statusMap[id] || {};
      const enabled = isHH ? !!HUB.snap.hh.schedule.apply : !!src.schedule_enabled;
      const limit = isHH ? Number(HUB.snap.hh.schedule.per_day) || 30 : (Number(stRow.daily_limit) || Number(src.effective_daily_limit) || 15);
      const applied = isHH ? Number(HUB.snap.hh.today.sent) || 0 : (Number(stRow.applied_today ?? src.applied_today) || 0);
      const override = !isHH && (stRow.daily_limit_override ?? src.daily_limit_override);
      const overrideVal = override ? (src.daily_application_limit ?? limit) : '';
      const togglePath = isHH ? 'hh.schedule.apply' : 'sources.' + id + '.schedule_enabled';
      let stateWord = 'выключена', stateKind = '';
      if (enabled) {
        const raw = isHH ? (HUB.snap.hh.connected ? 'ok' : 'idle') : stRow.status;
        if (raw === 'ok') { stateWord = 'работает'; stateKind = 'ok'; }
        else if (raw === 'error') { stateWord = 'ошибка'; stateKind = 'err'; }
        else if (raw === 'blocked' || stRow.paused) { stateWord = 'пауза'; stateKind = 'warn'; }
        else if (isHH && raw === 'ok') { stateWord = 'работает'; stateKind = 'ok'; }
        else { stateWord = isHH ? (HUB.snap.hh.connected ? 'готов' : 'не подключён') : 'ещё не запускалась'; stateKind = ''; }
      } else if (isHH && !HUB.snap.hh.connected) { stateWord = 'не подключён'; }
      let nextText = '—';
      if (enabled) {
        if (continuous) nextText = 'по кругу 24/7';
        else if (isHH) nextText = 'по календарю HH';
        else if (stRow.next_run) nextText = fmtShort(stRow.next_run);
        else nextText = 'скоро';
      }
      const errTitle = stRow.last_error && (stRow.last_error.summary || stRow.last_error) || '';
      const usedPct = limit ? Math.min(100, Math.round(applied / limit * 100)) : 0;
      const limitInput = isHH
        ? '<div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="200" data-sh-input="hh.schedule.per_day" value="' + h(limit) + '" aria-label="Откликов hh в день"><span>в день</span></div>'
        : '<div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="500" data-sh-source-limit="' + h(id) + '" value="' + h(override ? overrideVal : limit) + '" aria-label="Лимит ' + h(PLATFORM_LABEL[id]) + ' в день"><span>в день</span>' +
          (override ? '<button type="button" class="sh-mini-x" data-sh-action="clear-source-limit" data-id="' + h(id) + '" title="Вернуть общий лимит">' + shUI('close', 12) + '</button>' : '') + '</div>';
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
      '<div class="sh-hint-line">' + shIcon('info', 14) + '<span>Жмите на число лимита, чтобы задать площадке своё значение. Крестик возвращает общий лимит из «Лимитов».</span></div>';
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
      toggleRow('search.only_with_salary', 'Только с зарплатой', 'Скрывать вакансии без вилки', s.only_with_salary) +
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
      hintLine('filter', 'Запросы действуют на все площадки; у каждой можно добавить свои ключевые слова во вкладке площадки.');
  }
  function limitsBody() {
    const l = HUB.snap.limits;
    const min = Number(l.job_min_score);
    const suit = Number(l.job_suitability_score);
    return '<div class="sh-split">' +
      rangeField({ label: 'Минимальный балл ИИ', path: 'limits.job_min_score', outPath: 'limits.job_min_score', min: 0, max: 10, step: 0.1, value: min, display: min.toFixed(1) + ' / 10', scale: ['0', '10'] }) +
      rangeField({ label: 'Балл уверенного совпадения', path: 'limits.job_suitability_score', outPath: 'limits.job_suitability_score', min: 0, max: 10, step: 0.1, value: suit, display: suit.toFixed(1) + ' / 10', scale: ['0', '10'] }) +
      '</div>' +
      '<div class="sh-hint-line">' + shIcon('spark', 14) + '<span>Оценка 0–10: ниже минимального — вакансия отсеивается, между порогами уходит с пометкой «слабое совпадение».</span></div>' +
      '<div class="sh-mini-grid sh-mini-grid-3">' +
      inputField('limits.daily_application_limit', l.daily_application_limit, { type: 'number', min: 1, max: 200, labelTop: 'Лимит на площадку', suffix: 'в день', mono: true }) +
      inputField('limits.linkedin_daily_application_limit', l.linkedin_daily_application_limit, { type: 'number', min: 1, max: 100, labelTop: 'Лимит LinkedIn', suffix: 'в день', mono: true }) +
      inputField('limits.job_max_applications', l.job_max_applications, { type: 'number', min: 1, max: 500, labelTop: 'Макс. новых за прогон', suffix: 'вакансий', mono: true }) +
      '</div>' +
      '<div class="sh-mini-grid">' +
      inputField('limits.application_retention_days', l.application_retention_days, { type: 'number', min: 0, max: 3650, labelTop: 'Хранить историю откликов', suffix: 'дней · 0 — бессрочно', mono: true }) +
      '<div class="sh-field"><div class="sh-field-label"><span>Итог оценки</span><span class="sh-field-hint">порог отсева → уверенное совпадение</span></div><div class="sh-score-line"><b class="mono">' + min.toFixed(1) + '</b><i></i><b class="mono">' + suit.toFixed(1) + '</b><span>/ 10</span></div></div>' +
      '</div>';
  }
  function lettersBody() {
    const l = HUB.snap.limits;
    const labels = l.cover_letter_style_labels || {};
    const labelOf = (id) => (labels[id] || id).split('(')[0].trim();
    const styles = ['memorable', 'neutral', 'classic'].map(id => [id, labelOf(id)]);
    const cur = l.cover_letter_style || 'memorable';
    const hint = (labels[cur] || '').match(/\(([^)]+)\)/);
    return '<div class="sh-field">' + fieldLabel('Стиль письма', '<span class="sh-field-hint">' + h(hint ? hint[1] : '') + '</span>') +
      pills('limits.cover_letter_style', styles, cur, false) + '</div>' +
      textareaField('limits.cover_letter_prompt', l.cover_letter_prompt || '', 5, 'Например: пиши сдержанно, упомяни Kubernetes, без восклицаний…', 'Свои правила для письма', { right: '<span class="sh-field-hint">дополняют стиль</span>' }) +
      hintLine('letter', 'Один стиль и промт для всех площадок, включая плановые отклики hh.ru.');
  }
  function notesBody() {
    return '<div class="sh-split">' +
      '<div class="sh-field">' + fieldLabel('Тема приложения') +
      '<div class="sh-seg" data-sh-group="app-theme">' +
      [['dark', 'Тёмная', 'moon'], ['light', 'Светлая', 'sun'], ['sys', 'Системная', 'monitor']].map(function (t) {
        const on = currentTheme() === t[0];
        return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-action="set-theme" data-theme="' + t[0] + '" aria-pressed="' + on + '">' + h(t[1]) + '</button>';
      }).join('') + '</div>' + hintLine('moon', 'Тема сохраняется в этом браузере и применяется ко всему приложению.') + '</div>' +
      '<div class="sh-stack">' +
      '<div class="sh-field">' + fieldLabel('Резервная копия', '<span class="sh-field-hint">без секретов</span>') + '</div>' +
      '<div class="sh-json-actions"><button type="button" class="sh-btn outline w" data-sh-action="copy-json">' + shUI('copy', 14) + ' Скопировать JSON без ключей</button></div>' +
      hintLine('braces', 'Резервная копия всех настроек без ключей и паролей — пригодится, чтобы перенести настройки на другой компьютер. Профили сохраняют и применяют наборы настроек в один клик.') +
      '</div></div>';
  }
  function otherPlatformsBody() {
    const rows = ['geekjob', 'getmatch'].map(id => {
      const auth = !!(HUB.snap.auth || {})[id];
      const src = (HUB.snap.sources || {})[id] || {};
      return '<div class="sh-other-row">' +
        '<span class="sh-other-ic">' + brandIcon(id, 22) + '</span>' +
        '<div class="sh-other-txt"><b>' + h(PLATFORM_LABEL[id]) + '</b><small>' + (auth ? 'сессия активна' : 'нужен вход') + ' · ' + (src.schedule_enabled ? 'в расписании' : 'выключена') + '</small></div>' +
        '<span class="sh-card-badge">' + (src.schedule_enabled ? 'вкл.' : 'выкл.') + '</span>' +
        '<button type="button" class="sh-btn outline sm" data-sh-action="open-platform" data-platform="' + id + '">Настроить</button>' +
        '</div>';
    }).join('');
    return rows + '<div class="sh-hint-line">' + shIcon('info', 14) + '<span>Остальные площадки — на вкладках сверху. Здесь — оставшиеся GeekJob и GetMatch: у них свои фильтры и вход.</span></div>';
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
        shCard({ anchor: 'card-limits', icon: 'speedometer', color: '#22C55E', title: 'Лимиты и оценка ИИ', sub: 'Порог отсева, балл совпадения и суточные лимиты', cls: 'sh-col-6', index: 2, body: limitsBody(), search: 'лимиты оценка ии match score порог балл суточный лимит linkedin хранение история' }) +
        shCard({ anchor: 'card-letters', icon: 'letter', color: '#A855F7', title: 'Сопроводительные письма', sub: 'Стиль и свои правила для всех площадок', cls: 'sh-col-6', index: 3, body: lettersBody(), search: 'сопроводительные письма стиль промт правила cover letter prompt' }) +
        '</div>';
    } else if (sec === 'automation') {
      body = '<div class="sh-bento" id="shAutomationBento"></div>';
    } else {
      body = '<div class="sh-bento">' +
        shCard({ anchor: 'card-notes', icon: 'sliders', color: '#F97316', title: 'Приложение', sub: 'Тема оформления и резервная копия настроек', cls: 'sh-col-12', index: 0, body: notesBody(), search: 'тема оформление json экспорт копировать резервная копия' }) +
        '</div>';
    }
    return renderGeneralSubnav() + body;
  }

  /* ────────────────────────────── HH tab ────────────────────────────── */
  function hhParams() { return HUB.snap.hh.schedule.params || {}; }
  function hhLabelSalary(p) {
    const cur = p.currency || 'RUR';
    return p.salary > 0 ? 'от ' + shNum(p.salary) + ' ' + curSym(cur) + (p.only_with_salary ? ' · только с вилкой' : '') : (p.only_with_salary ? 'Только с зарплатой' : 'Любая');
  }
  function hhLabelGeo(p) {
    const parts = [];
    if (p.city_any) parts.push('Все города');
    else if ((p.city || []).length) parts.push(p.city.slice(0, 2).join(', ') + ((p.city || []).length > 2 ? ' +' + (p.city.length - 2) : ''));
    const fmt = (p.fmt || []).map(f => HH_FMT[f] || f).filter(Boolean);
    if (fmt.length && !fmt.includes('Любой')) parts.push(fmt.join(', '));
    return parts.join(' · ') || 'Любая география';
  }
  function hhLabelConditions(p) {
    const parts = [];
    const emp = (p.employment_values || []).map(v => HH_EMP[v] || v);
    if (emp.length) parts.push(emp.join(', '));
    if (p.schedule) parts.push((HH_SCHEDULE.find(s => s[0] === p.schedule) || [])[1] || p.schedule);
    if (p.experience) parts.push((HH_EXPERIENCE.find(s => s[0] === p.experience) || [])[1] || p.experience);
    if (Number(p.period) > 0) parts.push('за ' + p.period + ' дн.');
    return parts.join(' · ') || 'Любая занятость';
  }
  function hhLabelProfile(p) {
    const parts = [];
    if (p.mode === 'balance') parts.push('Баланс');
    if (p.careful) parts.push('осторожный режим');
    if ((p.stop || []).length) parts.push('стоп-слов: ' + p.stop.length);
    if ((p.excl || []).length) parts.push('исключений: ' + p.excl.length);
    if (p.skip_tests) parts.push('без тестов');
    return parts.join(' · ') || 'Стандартный профиль';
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
    const today = hh.today || { limit: 30, sent: 0, left: 30 };
    const selected = hhParams().resume_id || '';
    const resumes = hh.resumes || [];
    const usedPct = today.limit ? Math.round((today.limit - today.left) / today.limit * 100) : 0;
    const resumeRows = resumes.length ? '<div class="sh-resumes">' +
      resumes.map(r => '<button type="button" class="sh-resume-opt' + (selected === r.id ? ' on' : '') + '" data-sh-action="hh-set-resume" data-id="' + h(r.id || '') + '">' +
        '<span class="sh-resume-ic">' + shIcon('resume', 15) + '</span><span class="sh-resume-txt"><b>' + h(r.title || 'Резюме') + '</b><small>' + h(r.status || 'на hh.ru') + '</small></span>' +
        '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>').join('') +
      (resumes.length > 1 ? '<button type="button" class="sh-resume-opt' + (!selected ? ' on' : '') + '" data-sh-action="hh-set-resume" data-id="">' +
        '<span class="sh-resume-ic">' + shIcon('layers', 15) + '</span><span class="sh-resume-txt"><b>Все резюме по очереди</b><small>чередовать при откликах</small></span>' +
        '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>' : '') + '</div>'
      : '<div class="sh-empty-line">' + shIcon('resume', 18) + '<span>Резюме пока не загружены — обновите данные hh.ru.</span></div>';
    return resumeRows +
      '<div class="sh-limit"><div class="sh-limit-head"><span>Дневной лимит hh.ru</span><span class="mono"><b>' + h(today.left) + '</b> / ' + h(today.limit) + '</span></div>' +
      '<div class="sh-meter"><i style="width:' + usedPct + '%"></i></div>' +
      '<div class="sh-limit-foot"><span>отправлено сегодня: ' + h(today.sent) + '</span><span>лимит меняется в расписании</span></div></div>';
  }
  function hhQueriesCardBody() {
    const queries = hhParams().queries || [];
    const counts = HUB.hhCounts;
    const total = counts ? Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0) : null;
    return '<div data-sh-region="hh-queries">' + hhQueriesBody() + '</div>' +
      '<div class="sh-inline-note"><span>Суммарно по запросам: <b class="mono" id="shQueriesTotal">' + (total == null ? '—' : shNum(total)) + '</b> вакансий</span>' +
      '<button type="button" class="sh-mini-link" data-sh-action="hh-refresh-counts">' + shUI('refresh', 12) + ' обновить счётчики</button></div>';
  }
  function hhScheduleCardBody() {
    const sched = HUB.snap.hh.schedule;
    const continuous = !!HUB.snap.limits.continuous_cycle_enabled;
    const days = Array.isArray(sched.days) ? sched.days.map(String) : [];
    const hours = Array.isArray(sched.hours) ? sched.hours.map(String) : [];
    const hoursHtml = '<div class="sh-hours" data-sh-group="hh.schedule.hours">' + Array.from({ length: 24 }, (_, hh) => {
      const on = hours.includes(String(hh));
      return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-multi="hh.schedule.hours" data-sh-value="' + hh + '" aria-pressed="' + on + '" aria-label="' + hh + ':00">' + hh + '</button>';
    }).join('') + '</div>';
    const note = continuous
      ? '<div class="sh-warn-line">' + shUI('loop', 14) + '<span>Сейчас включён режим 24/7: дни и часы не используются. Отклики идут по кругу с паузой ' + h(HUB.snap.limits.continuous_cycle_gap_minutes) + ' мин, дневной лимит ' + h(sched.per_day) + ' сохраняется.</span></div>'
      : hintLine('calendar', 'Отклики идут в выбранные дни и часы; дневной лимит делится между заходами.');
    return '<div class="sh-split">' +
      inputField('hh.schedule.per_day', sched.per_day, { type: 'number', min: 1, max: 200, labelTop: 'Откликов в день', suffix: 'в день', mono: true }) +
      '<div class="sh-field"><div class="sh-field-label"><span>Ближайшее окно</span></div><div class="sh-window-line mono">' + (continuous ? 'круглосуточно 24/7' : (days.length ? days.map(d => WEEKDAYS[Number(d)] || d).join(', ') + ' · ' + h(sched.hours.length || 0) + ' заходов' : 'дни не выбраны')) + '</div></div>' +
      '</div>' +
      toggleRow('hh.schedule.apply', 'Откликаться по расписанию', continuous ? 'в режиме 24/7 — участвует в общем круге' : 'в выбранные дни и часы', sched.apply) +
      toggleRow('hh.schedule.bump', 'Поднимать резюме', 'каждые 4 часа, пока включено', sched.bump) +
      toggleRow('hh.schedule.reply', 'Отвечать ботам в чате', 'нужна подключённая нейросеть', sched.reply) +
      toggleRow('hh.schedule.notify', 'Следить за ответами HR', 'уведомления о новых ответах в чате', sched.notify) +
      '<div class="sh-field' + (continuous ? ' sh-muted' : '') + '">' + fieldLabel('Дни недели') + pills('hh.schedule.days', WEEKDAYS.map((d, i) => [String(i), d]), days, true) + '</div>' +
      '<div class="sh-field' + (continuous ? ' sh-muted' : '') + '">' + fieldLabel('Часы заходов', '<span class="sh-field-hint">' + (hours.length ? hours.length + ' заходов' : 'не выбрано') + '</span>') + hoursHtml + '</div>' +
      note +
      '<details class="sh-adv"><summary>Ещё настройки: тексты автоответов в чате</summary><div class="sh-stack">' +
      textareaField('hh.schedule.chat_farewell', sched.chat_farewell || '', 2, 'Если работодатель отказал…', 'Прощальное сообщение') +
      textareaField('hh.schedule.chat_bump', sched.chat_bump || '', 2, 'Если диалог затих…', 'Напоминание о себе') +
      '</div></details>';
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
    const searchFields = [['name', 'Название'], ['company_name', 'Компания'], ['description', 'Описание']];
    const labels = [
      ['not_from_agency', 'Без агентств'], ['low_performance', 'Мало откликов'], ['accept_labor_contract', 'Трудовой договор'],
      ['with_address', 'С адресом'], ['internship', 'Стажировка'], ['accredited_it', 'Аккредитованная IT-компания'],
      ['night_shifts', 'Ночные смены'], ['with_salary', 'С указанной зарплатой'],
      ['accept_handicapped', 'Для людей с инвалидностью'], ['accept_kids', 'Для детей'], ['accept_teens', 'Для подростков']
    ];
    const coord = (path, label) => inputField(path, p[path.split('.').pop()], { type: 'number', step: 'any', min: -180, max: 180, labelTop: label, mono: true });
    return '<div class="sh-field">' + fieldLabel('Рабочие дни', '<span class="sh-field-hint">график сменности hh.ru</span>') +
      pills('hh.schedule.params.work_schedule_by_days', workdays, p.work_schedule_by_days || [], true) + '</div>' +
      '<div class="sh-field">' + fieldLabel('Где искать запрос') + pills('hh.schedule.params.search_fields', searchFields, p.search_fields || [], true) + '</div>' +
      '<div class="sh-field">' + fieldLabel('Метки вакансий', '<span class="sh-field-hint">фильтры hh.ru</span>') + pills('hh.schedule.params.labels', labels, p.labels || [], true) + '</div>' +
      '<details class="sh-adv"><summary>Ещё настройки: ID, даты, координаты и флаги</summary><div class="sh-stack">' +
      '<div class="sh-split">' +
      '<div class="sh-field">' + fieldLabel('ID профессиональных ролей') + chipBox('hh.schedule.params.professional_role_ids', p.professional_role_ids || [], 'info', 'Например, 96 — Python') + '</div>' +
      '<div class="sh-field">' + fieldLabel('ID компаний') + chipBox('hh.schedule.params.employer_ids', p.employer_ids || [], 'info', 'Числовые ID работодателей') + '</div>' +
      '</div>' +
      '<div class="sh-field">' + fieldLabel('Исключить ID компаний') + chipBox('hh.schedule.params.excluded_employer_ids', p.excluded_employer_ids || [], 'danger', 'Числовые ID работодателей') + '</div>' +
      '<div class="sh-split">' +
      inputField('hh.schedule.params.date_from', p.date_from || '', { labelTop: 'Дата публикации с', placeholder: 'ГГГГ-ММ-ДД' }) +
      inputField('hh.schedule.params.date_to', p.date_to || '', { labelTop: 'Дата публикации по', placeholder: 'ГГГГ-ММ-ДД' }) +
      '</div>' +
      '<div class="sh-mini-grid sh-mini-grid-3">' +
      coord('hh.schedule.params.top_lat', 'Карта: сев. широта') + coord('hh.schedule.params.bottom_lat', 'Карта: юж. широта') +
      coord('hh.schedule.params.left_lng', 'Карта: зап. долгота') + coord('hh.schedule.params.right_lng', 'Карта: вост. долгота') +
      coord('hh.schedule.params.sort_point_lat', 'Точка сортировки: широта') + coord('hh.schedule.params.sort_point_lng', 'Точка сортировки: долгота') +
      '</div>' +
      '<div class="sh-split">' +
      inputField('hh.schedule.params.industry', p.industry || '', { labelTop: 'Отрасли через точку с запятой', placeholder: 'Например: 7;9' }) +
      inputField('hh.schedule.params.metro', p.metro || '', { labelTop: 'Метро через запятую', placeholder: 'Например: 1,2' }) +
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
    return '<div class="sh-bento">' +
      shCard({ anchor: 'hh-account', icon: 'resume', color: '#8FA3BF', title: 'Резюме и лимит', sub: 'Выбор резюме для откликов и дневной лимит', cls: 'sh-col-5', index: 0, body: hhAccountBody(), search: 'hh.ru резюме лимит 30 200' }) +
      shCard({ anchor: 'hh-queries', icon: 'tag', color: '#F59E0B', title: 'Ключевые запросы', sub: 'Реальные счётчики вакансий на hh.ru', badge: (p.queries || []).length + ' активных', cls: 'sh-col-7', index: 1, body: hhQueriesCardBody(), search: 'ключевые запросы hh python backend fastapi добавить запрос счётчики' }) +
      '<div class="sh-hh-filters sh-col-7">' +
      shFilterCard({ drawer: 'hh-salary', anchor: 'hh-salary', icon: 'wallet', color: '#22C55E', title: 'Зарплата', sub: 'Минимум, валюта и вилка', value: hhLabelSalary(p), index: 2 }) +
      shFilterCard({ drawer: 'hh-geo', anchor: 'hh-geo', icon: 'geo', color: '#06B6D4', title: 'География и формат', sub: 'Город, переезд, удалёнка', value: hhLabelGeo(p), index: 3 }) +
      shFilterCard({ drawer: 'hh-conditions', anchor: 'hh-conditions', icon: 'briefcase', color: '#0EA5E9', title: 'Условия и график', sub: 'Занятость, опыт, свежесть', value: hhLabelConditions(p), index: 4 }) +
      shFilterCard({ drawer: 'hh-profile', anchor: 'hh-profile', icon: 'resume', color: '#6366F1', title: 'Профиль и отбор', sub: 'Режим, стоп-слова, компании', value: hhLabelProfile(p), index: 5 }) +
      '</div>' +
      shCard({ anchor: 'hh-schedule', icon: 'calendar', color: '#F97316', title: 'Расписание и автоответы', sub: 'Дни, часы, лимит и ответы HR', cls: 'sh-col-5', index: 6, body: hhScheduleCardBody(), search: 'расписание hh дни часы откликаться поднимать резюме автоответ боты уведомления' }) +
      shCard({ anchor: 'hh-extra', icon: 'filter', color: '#0EA5E9', title: 'Дополнительные фильтры hh.ru', sub: 'Рабочие дни, поля поиска, метки, ID, даты и координаты', cls: 'sh-col-12', index: 7, body: hhExtraFiltersBody(), search: 'hh фильтры рабочие дни сменность метки id ролей компаний даты координаты карта no_magic премиум' }) +
      '</div>';
  }

  /* ────────────────────────────── Telegram tab ────────────────────────────── */
  function tgSessionBody() {
    const tg = HUB.snap.telegram || {};
    const status = tg.status || {};
    const watch = HUB.snap.telegram_watch || {};
    const configured = !!status.configured;
    const connected = !!status.connected;
    const daemon = !!(HUB.status && HUB.status.daemon_running);
    const title = !configured ? 'Telegram не настроен' : connected ? 'Аккаунт Telegram подключён' : 'Сессия не авторизована';
    const sub = !configured ? 'нужны api_id и api_hash с my.telegram.org' : connected ? (watch.running ? 'парсер слушает каналы' : 'сессия сохранена · парсер не запущен') : 'подключите аккаунт по коду из Telegram';
    return '<div class="sh-account-status">' + statusDot(connected ? 'ok' : configured ? 'warn' : '') +
      '<div><b>' + h(title) + '</b><small>' + h(sub) + '</small></div>' +
      '<span class="sh-badge-soft">' + (connected ? 'Сессия OK' : 'Нет сессии') + '</span></div>' +
      '<div class="sh-mono-line"><span>api_id</span><code>' + (configured ? 'настроен' : 'не задан') + '</code></div>' +
      '<div class="sh-mono-line"><span>сессия</span><code>' + (connected ? '.telegram_session' : '—') + '</code></div>' +
      (connected
        ? '<button type="button" class="sh-btn outline w" data-sh-action="tg-logout">' + shUI('refresh', 14) + '<span>Выйти из аккаунта</span></button>'
        : '<button type="button" class="sh-btn primary w" data-sh-action="tg-login">' + shUI('shield', 14) + '<span>' + 'Подключить' + '</span></button>') +
      hintLine('shield', daemon ? 'Планировщик работает — парсер запустится при включении сбора постов.' : 'Планировщик остановлен: включите его во вкладке «Общие», чтобы парсер и 24/7 работали.');
  }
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
      inputField('watch.role_bonus', w.role_bonus || '', { labelTop: 'Бонус за целевую должность', placeholder: 'Например: python, backend, llm', wrapClass: 'sh-field' }) +
      '<div class="sh-split">' +
      toggleRow('watch.llm_vacancy_filter', 'ИИ-фильтр вакансий', 'Проверять соответствие должности и стека', w.llm_vacancy_filter) +
      toggleRow('watch.preview_before_send', 'Показывать текст перед отправкой', 'Автоотправка готовит черновик', w.preview_before_send) +
      toggleRow('watch.night_to_morning', 'Ночные вакансии — утром', 'Откладывать уведомления до утра', w.night_to_morning) +
      '</div>' +
      '<div class="sh-mini-grid sh-mini-grid-3">' +
      inputField('watch.channel_backfill_days', w.channel_backfill_days, { type: 'number', min: 1, max: 90, labelTop: 'Глубина истории чатов', suffix: 'дней', mono: true }) +
      inputField('telegram.max_post_age_days', tg.max_post_age_days, { type: 'number', min: 1, max: 30, labelTop: 'Брать посты не старше', suffix: 'дней', mono: true }) +
      '<div class="sh-field"><div class="sh-field-label"><span>Парсер</span></div><div class="sh-window-line">' + (running ? 'работает' : 'не запущен') + (w.last_post_at ? ' · последний пост ' + h(fmtShort(w.last_post_at)) : '') + '</div></div>' +
      '</div>';
  }
  function tgChannelsBody() {
    const tg = HUB.snap.telegram || {};
    const channels = tg.channels || [];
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
        '<button type="button" class="sh-mini-x" data-sh-action="tg-remove-channel" data-channel="' + h(clean) + '" aria-label="Убрать канал @' + h(clean) + '">' + shUI('close', 13) + '</button>' +
        '</div>';
    }).join('') : '<div class="sh-empty-line">' + shIcon('channels', 18) + '<span>Каналов пока нет — добавьте первый публичный канал.</span></div>') + '</div>' +
      '<form class="sh-query-add" data-sh-form="tg-channel"><input class="sh-input" name="channel" placeholder="@канал или t.me/…" autocomplete="off" aria-label="Добавить канал">' +
      '<button type="submit" class="sh-btn primary sm">' + shUI('plus', 13) + 'Добавить канал</button></form>' +
      hintLine('info', 'Все добавленные каналы активны; чтобы выключить канал — уберите его из списка.');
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
      '<div class="sh-mini-grid">' +
      inputField('telegram.message_delay_min_seconds', tg.message_delay_min_seconds, { type: 'number', min: 1, max: 600, labelTop: 'Пауза от', suffix: 'сек', mono: true }) +
      inputField('telegram.message_delay_max_seconds', tg.message_delay_max_seconds, { type: 'number', min: 2, max: 900, labelTop: 'Пауза до', suffix: 'сек', mono: true }) +
      '</div>' +
      textareaField('telegram.intro_message_template', tg.intro_message_template || '', 4, 'Здравствуйте! Увидел вакансию…', 'Шаблон первого сообщения');
  }
  function renderTelegram() {
    if (!isPlatformConnected('telegram')) return platformGateHtml('telegram');
    const tg = HUB.snap.telegram || {};
    return '<div class="sh-bento">' +
      shCard({ anchor: 'tg-session', icon: 'shield', color: '#0EA5E9', title: 'Аккаунт Telegram', sub: 'Сессия, вход и выход из аккаунта', cls: 'sh-col-12', index: 0, body: tgSessionBody(), search: 'telegram аккаунт сессия подключить войти выйти api_id api_hash' }) +
      shCard({ anchor: 'tg-watch', icon: 'filter', color: '#8B5CF6', title: 'Парсер и фильтры постов', sub: 'Ключевые слова, стоп-слова, ИИ-отсев', cls: 'sh-col-12', index: 1, body: tgWatchBody(), search: 'telegram парсер фильтры постов ключевые слова стоп-слова ии фильтр ночные вакансии черновик' }) +
      shCard({ anchor: 'tg-channels', icon: 'channels', color: '#0EA5E9', title: 'Каналы и чаты', sub: 'Откуда агент берёт вакансии', badge: (tg.channels || []).length + ' каналов', cls: 'sh-col-7', index: 2, body: tgChannelsBody(), search: 'telegram каналы чаты добавить @канал список вакансий удалить' }) +
      shCard({ anchor: 'tg-auto', icon: 'letter', color: '#F97316', title: 'Автосообщения HR', sub: 'Лимит, часы активности, задержки и шаблон', cls: 'sh-col-5', index: 3, body: tgAutoBody(), search: 'telegram автосообщения лимит сообщений часы задержка шаблон приветствие' }) +
      '</div>';
  }

  /* ────────────────────────────── Platform filters (общие для площадок) ────────────────────────────── */
  const PLATFORM_FILTER_SUPPORT = {
    headhunter: { formats: true, salary: true, levels: true, employment: true, period: true },
    linkedin: { formats: true, salary: false, levels: true, employment: true, period: true },
    getmatch: { formats: true, salary: true, employment: false, levels: true, period: true },
    habr_career: { formats: 'remote', salary: true, levels: true, employment: 'single', period: true },
    avito: { formats: 'single', salary: false, levels: false, employment: 'single', period: false },
    geekjob: { formats: 'single', salary: true, levels: false, employment: 'single', period: true }
  };
  const CATALOG_META = {
    habr_career: { catalog: 'habr', field: 'specialization_ids', title: 'Специализации', hint: 'Каталог Хабр Карьеры: выберите направления — поиск пойдёт по каждому.', fallback: 174 },
    geekjob: { catalog: 'geekjob', field: 'search_tags', title: 'Специализации и технологии', hint: 'Теги GeekJob сохраняются как ID через запятую; выберите нужные в каталоге.', fallback: 436 },
    getmatch: { catalog: 'getmatch', field: 'specializations', title: 'Специализации', hint: 'Коды специализаций GetMatch из каталога.', fallback: 49 }
  };
  function pfToggle(source, key, title, sub, on) {
    return toggleRow('platform.' + source + '.filter_' + key, title, sub, !!on);
  }
  function platformFiltersBody(source, p) {
    const sup = PLATFORM_FILTER_SUPPORT[source] || {};
    const parts = [];
    const toggles = [];
    const nativeFormats = ['linkedin', 'getmatch'].includes(source);
    if (sup.formats && !nativeFormats) {
      if (sup.formats === 'remote') {
        toggles.push(pfToggle(source, 'remote', 'Только удалённо', 'Формат площадки: удалённая работа', p.filter_remote));
      } else if (sup.formats === 'single') {
        toggles.push(pfToggle(source, 'remote', 'Удалённо', 'Формат работы площадки', p.filter_remote));
        if (source === 'avito') toggles.push(pfToggle(source, 'hybrid', 'Гибрид', 'Формат работы площадки', p.filter_hybrid));
        toggles.push(pfToggle(source, 'onsite', 'Офис', 'Формат работы площадки', p.filter_onsite));
      } else {
        toggles.push(pfToggle(source, 'remote', 'Удалённо', 'Формат работы', p.filter_remote));
        toggles.push(pfToggle(source, 'hybrid', 'Гибрид', 'Формат работы', p.filter_hybrid));
        toggles.push(pfToggle(source, 'onsite', 'Офис', 'Формат работы', p.filter_onsite));
      }
    }
    if (sup.salary) {
      toggles.push(pfToggle(source, 'only_with_salary', 'Только с зарплатой', 'Скрывать вакансии без вилки', p.filter_only_with_salary));
    }
    if (toggles.length) parts.push('<div class="sh-split">' + toggles.join('') + '</div>');
    if (sup.levels && !['linkedin', 'getmatch'].includes(source)) {
      parts.push('<div class="sh-field">' + fieldLabel('Уровень вакансии', '<span class="sh-field-hint">свой фильтр площадки</span>') +
        pills('platform.' + source + '.filter_levels', LEVELS, p.filter_levels || [], true) + '</div>');
    }
    if (sup.employment && !['avito', 'linkedin'].includes(source)) {
      const empOpts = sup.employment === 'single' ? EMPLOYMENT.filter(e => e[0] === 'full' || e[0] === 'part') : EMPLOYMENT;
      parts.push('<div class="sh-field">' + fieldLabel('Тип занятости', '<span class="sh-field-hint">свой фильтр площадки</span>') +
        pills('platform.' + source + '.filter_employment_types', empOpts, p.filter_employment_types || [], true) + '</div>');
    }
    if (sup.period) {
      parts.push(selectField('platform.' + source + '.filter_posted_within_days', [[0, 'Любой срок'], [1, 'Сутки'], [3, '3 дня'], [7, 'Неделя'], [30, 'Месяц']], p.filter_posted_within_days || 0, 'Опубликовано за'));
    }
    return parts.join('');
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
  function platformIdListField(path, label, items, placeholder) {
    return '<div class="sh-field">' + fieldLabel(label, '<span class="sh-count-badge" data-sh-chip-count="' + h(path) + '">' + (items || []).length + '</span>') +
      chipBox(path, items || [], 'info', placeholder) + '</div>';
  }
  function platformKeywordsField(source, p) {
    return '<div class="sh-field">' + fieldLabel('Ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="platform.' + h(source) + '.search_positions">' + (p.search_positions || []).length + '</span>') +
      chipBox('platform.' + source + '.search_positions', p.search_positions || [], 'info', 'Например, Python, Backend…') + '</div>';
  }

  /* ────────────────────────────── Habr tab ────────────────────────────── */
  function renderHabr() {
    if (!isPlatformConnected('habr')) return platformGateHtml('habr');
    const p = HUB.snap.platform.habr_career || {};
    return '<div class="sh-bento">' +
      platformAccountCard('habr', 0) +
      shCard({ anchor: 'habr-search', icon: 'code', color: '#38BDF8', title: 'Поиск и фильтры', sub: 'Ключевые слова, квалификация, занятость и зарплата', cls: 'sh-col-12', index: 0,
        body: platformKeywordsField('habr_career', p) +
          '<div class="sh-split">' +
          selectField('platform.habr_career.qualification', [['', 'Любой'], ['intern', 'Стажёр'], ['junior', 'Junior'], ['middle', 'Middle'], ['senior', 'Senior'], ['lead', 'Lead']], p.qualification || '', 'Квалификация') +
          selectField('platform.habr_career.employment_type', [['', 'Любая'], ['full_time', 'Полная'], ['part_time', 'Частичная']], p.employment_type || '', 'Тип занятости') +
          '</div>' +
          '<div class="sh-split">' +
          inputField('platform.habr_career.salary_min', p.salary_min, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
          selectField('platform.habr_career.salary_currency', [['RUR', '₽ Рубль'], ['EUR', '€ Евро'], ['USD', '$ Доллар'], ['KZT', '₸ Тенге'], ['UAH', '₴ Гривна']], p.salary_currency || 'RUR', 'Валюта') +
          '</div>' +
          toggleRow('platform.habr_career.careful', 'Осторожный режим', 'Реже запросы — меньше риска блокировки', p.careful) +
          platformFiltersBody('habr_career', p) +
          hintLine('filter', 'Фильтры площадки перекрывают общие настройки из «Общих».'),
        search: 'хабр поиск фильтры ключевые слова квалификация занятость зарплата удалённо только с зарплатой уровень свежесть осторожный режим' }) +
      shCard({ anchor: 'habr-specs', icon: 'tag', color: '#F59E0B', title: 'Специализации, навыки и ID', sub: 'Каталог Хабр Карьеры, ID навыков, городов и компаний', cls: 'sh-col-12', index: 1,
        body: platformCatalogBody('habr_career') +
          '<div class="sh-split">' +
          platformIdListField('platform.habr_career.skill_ids', 'ID навыков', p.skill_ids || [], 'Например, 1 — Redis') +
          platformIdListField('platform.habr_career.location_ids', 'ID городов', p.location_ids || [], '678 — Москва, 679 — СПб') +
          '</div>' +
          platformIdListField('platform.habr_career.company_ids', 'ID компаний', p.company_ids || [], 'Числовые ID компаний Хабр Карьеры'),
        search: 'хабр специализации каталог навыки skill_ids города location_ids компании company_ids' }) +
      '</div>';
  }

  /* ────────────────────────────── LinkedIn tab ────────────────────────────── */
  function renderLinkedIn() {
    if (!isPlatformConnected('linkedin')) return platformGateHtml('linkedin');
    const p = HUB.snap.platform.linkedin || {};
    const lim = HUB.snap.limits.linkedin_daily_application_limit;
    return '<div class="sh-bento">' +
      platformAccountCard('linkedin', 0) +
      shCard({ anchor: 'li-search', icon: 'search', color: '#0A66C2', title: 'Поиск', sub: 'Должности, ключевые слова, география и лимит', cls: 'sh-col-12', index: 0,
        body: platformKeywordsField('linkedin', p) +
          '<div class="sh-field">' + fieldLabel('Страны и города', '<span class="sh-count-badge" data-sh-chip-count="platform.linkedin.locations">' + (p.locations || []).length + '</span>') +
          chipBox('platform.linkedin.locations', p.locations || [], 'amber', 'Например, Moscow, Berlin, Remote…') + '</div>' +
          '<div class="sh-split">' +
          selectField('platform.linkedin.sort_by', [['', 'По соответствию'], ['DD', 'Сначала новые']], p.sort_by || '', 'Сортировка') +
          toggleRow('platform.linkedin.careful', 'Осторожный режим', 'Более длинные паузы между запросами', p.careful) +
          '</div>' +
          '<div class="sh-mini-grid">' + inputField('limits.linkedin_daily_application_limit', lim, { type: 'number', min: 1, max: 100, labelTop: 'Дневной лимит LinkedIn', suffix: 'откликов', mono: true }) +
          '<div class="sh-window-line sh-mt8">LinkedIn строже блокирует автоматизацию — держите лимит небольшим.</div></div>',
        search: 'linkedin поиск должности ключевые слова страны города locations сортировка осторожный режим лимит' }) +
      shCard({ anchor: 'li-filters', icon: 'filter', color: '#38BDF8', title: 'Формат, опыт, занятость и ID', sub: 'Коды LinkedIn и свежесть вакансий', cls: 'sh-col-12', index: 1,
        body: '<div class="sh-field">' + fieldLabel('Формат работы') + pills('platform.linkedin.work_types', WORK_TYPES, p.work_types || [], true) + '</div>' +
          '<div class="sh-field">' + fieldLabel('Уровень опыта') + pills('platform.linkedin.experience_codes', LI_EXPERIENCE, p.experience_codes || [], true) + '</div>' +
          '<div class="sh-field">' + fieldLabel('Тип занятости') + pills('platform.linkedin.job_types', LI_JOB_TYPES, p.job_types || [], true) + '</div>' +
          platformFiltersBody('linkedin', p) +
          '<details class="sh-adv"><summary>Ещё настройки: ID компаний, отраслей и функций</summary><div class="sh-stack">' +
          platformIdListField('platform.linkedin.company_ids', 'ID компаний', p.company_ids || [], 'Числовые ID через ввод и Enter') +
          platformIdListField('platform.linkedin.industry_ids', 'ID отраслей', p.industry_ids || [], 'Числовые ID отраслей') +
          platformIdListField('platform.linkedin.function_ids', 'ID профессиональных функций', p.function_ids || [], 'Числовые ID функций') +
          '</div></details>' +
          hintLine('info', 'Поля вроде ID компаний и отраслей — числовые коды LinkedIn; поиск идёт по публичным страницам сервиса.'),
        search: 'linkedin формат работы опыт занятость easy apply id компаний отраслей функций свежесть' }) +
      '</div>';
  }

  /* ────────────────────────────── Avito tab ────────────────────────────── */
  function renderAvito() {
    if (!isPlatformConnected('avito')) return platformGateHtml('avito');
    const p = HUB.snap.platform.avito || {};
    return '<div class="sh-bento">' +
      platformAccountCard('avito', 0) +
      shCard({ anchor: 'av-search', icon: 'search', color: '#00AAFF', title: 'Поиск и условия', sub: 'Ключевые слова, опыт, занятость, график и формат', cls: 'sh-col-12', index: 0,
        body: platformKeywordsField('avito', p) +
          '<div class="sh-mini-grid sh-mini-grid-3">' +
          selectField('platform.avito.qualification', [['', 'Любой опыт'], ['no_experience', 'Без опыта'], ['under_1_year', 'До года'], ['over_1_year', 'От года'], ['over_3_years', 'От 3 лет'], ['over_5_years', 'От 5 лет'], ['over_10_years', 'От 10 лет']], p.qualification || '', 'Опыт') +
          selectField('platform.avito.employment_type', [['', 'Любая'], ['full_time', 'Полная'], ['part_time', 'Частичная'], ['temporary', 'Временная']], p.employment_type || '', 'Занятость') +
          selectField('platform.avito.schedule', [['', 'Любой график'], ['fixed', 'Фиксированный'], ['flexible', 'Гибкий'], ['shift', 'Сменный'], ['rotation', 'Вахта']], p.schedule || '', 'График') +
          '</div>' +
          toggleRow('platform.avito.careful', 'Осторожный режим', 'Реже запросы к Авито', p.careful) +
          platformFiltersBody('avito', p),
        search: 'авито avito поиск ключевые слова опыт занятость график формат удалённо гибрид офис осторожный' }) +
      shCard({ anchor: 'av-filters', icon: 'filter', color: '#10B981', title: 'Зарплата и особенности', sub: 'Вилка и теги вакансий', cls: 'sh-col-12', index: 1,
        body: '<div class="sh-mini-grid sh-mini-grid-3">' +
          inputField('platform.avito.salary_min', p.salary_min, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
          inputField('platform.avito.salary_max', p.salary_max, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата до', suffix: '₽', mono: true }) +
          '</div>' +
          hintLine('info', 'Если зарплата «от» больше «до», настройки не сохранятся — проверьте значения.') +
          '<div class="sh-field">' + fieldLabel('Особенности') + pills('platform.avito.tags', [['daily_pay', 'Ежедневные выплаты'], ['until_17', 'До 17:00'], ['no_heavy_lifting', 'Без тяжёлых нагрузок'], ['start_tomorrow', 'Начать завтра']], p.tags || [], true) + '</div>',
        search: 'авито avito зарплата вилка особенности выплаты 17:00' }) +
      '</div>';
  }

  /* ────────────────────────────── GeekJob tab ────────────────────────────── */
  function renderGeekJob() {
    if (!isPlatformConnected('geekjob')) return platformGateHtml('geekjob');
    const p = HUB.snap.platform.geekjob || {};
    return '<div class="sh-bento">' +
      platformAccountCard('geekjob', 0) +
      shCard({ anchor: 'geekjob-search', icon: 'code', color: '#65B762', title: 'Поиск и специализации', sub: 'Ключевые слова, теги, зарплата и сортировка', cls: 'sh-col-12', index: 0,
        body: platformKeywordsField('geekjob', p) +
          platformCatalogBody('geekjob') +
          '<div class="sh-split">' +
          inputField('platform.geekjob.min_salary', p.min_salary, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Минимальная зарплата', suffix: '₽', mono: true }) +
          selectField('platform.geekjob.sort', [[0, 'По соответствию'], [1, 'По дате'], [2, 'По зарплате']], String(p.sort || 0), 'Сортировка') +
          '</div>' +
          '<div class="sh-split">' +
          toggleRow('platform.geekjob.careful', 'Осторожный режим', 'Реже запросы к GeekJob', p.careful) +
          toggleRow('platform.geekjob.relocate', 'С переездом', 'Показывать вакансии с релокацией', p.relocate) +
          '</div>' +
          toggleRow('platform.geekjob.exclude_agencies', 'Без агентств', 'Скрывать кадровые агентства', p.exclude_agencies),
        search: 'geekjob гикджоб поиск ключевые слова специализации теги зарплата сортировка переезд агентства осторожный' }) +
      shCard({ anchor: 'geekjob-filters', icon: 'filter', color: '#65B762', title: 'Фильтры GeekJob', sub: 'Формат, занятость, зарплата и свежесть', cls: 'sh-col-12', index: 1,
        body: platformFiltersBody('geekjob', p) +
          hintLine('filter', 'У GeekJob нет гибрида и уровней — только удалённо/офис, полная/частичная занятость, зарплата и свежесть.'),
        search: 'geekjob фильтры формат удалённо офис занятость зарплата свежесть' }) +
      '</div>';
  }

  /* ────────────────────────────── GetMatch tab ────────────────────────────── */
  function renderGetMatch() {
    if (!isPlatformConnected('getmatch')) return platformGateHtml('getmatch');
    const p = HUB.snap.platform.getmatch || {};
    return '<div class="sh-bento">' +
      platformAccountCard('getmatch', 0) +
      shCard({ anchor: 'getmatch-search', icon: 'search', color: '#8B5CF6', title: 'Поиск и специализации', sub: 'Ключевые слова, специализации, регион, уровень и зарплата', cls: 'sh-col-12', index: 0,
        body: platformKeywordsField('getmatch', p) +
          platformCatalogBody('getmatch') +
          '<div class="sh-split">' +
          selectField('platform.getmatch.salary', [[0, 'Любая'], [150000, '150 000 ₽'], [200000, '200 000 ₽'], [250000, '250 000 ₽'], [350000, '350 000 ₽']], String(p.salary || 0), 'Минимальная зарплата') +
          toggleRow('platform.getmatch.careful', 'Осторожный режим', 'Реже запросы к GetMatch', p.careful) +
          '</div>' +
          '<div class="sh-field">' + fieldLabel('Регион и формат') + pills('platform.getmatch.search_locations', [['remote', 'Удалённо'], ['moscow', 'Москва'], ['saints_p', 'Санкт-Петербург'], ['regions_ru', 'Регионы России'], ['relocate', 'Релокация']], p.search_locations || [], true) + '</div>' +
          '<div class="sh-field">' + fieldLabel('Уровень вакансии') + pills('platform.getmatch.seniority', [['junior', 'Junior'], ['middle', 'Middle'], ['senior', 'Senior'], ['lead', 'Lead']], p.seniority || [], true) + '</div>',
        search: 'getmatch гетматч поиск ключевые слова специализации регион формат уровень зарплата осторожный' }) +
      shCard({ anchor: 'getmatch-filters', icon: 'filter', color: '#8B5CF6', title: 'Фильтры GetMatch', sub: 'Зарплата и свежесть', cls: 'sh-col-12', index: 1,
        body: platformFiltersBody('getmatch', p) +
          hintLine('filter', 'У GetMatch свои уровни (junior–lead) и регионы; уровни и занятость из общих настроек не дублируются.'),
        search: 'getmatch фильтры зарплата свежесть только с зарплатой' }) +
      '</div>';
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
  const DRAWERS = {
    'hh-salary': {
      icon: 'wallet', color: '#22C55E', title: 'Зарплата', sub: 'Минимальная зарплата, валюта и вилка',
      render() {
        const d = HUB.ui.drawerDraft || {};
        return draftRange('salary', 'Минимальная зарплата', 0, 600000, 10000, '', v => v > 0 ? shNum(v) + ' ' + curSym(d.currency || 'RUR') : 'Любая') +
          '<div class="sh-field"><div class="sh-field-label"><span>Валюта</span></div>' + draftPills('currency', [['RUR', '₽ Рубль'], ['USD', '$ Доллар'], ['EUR', '€ Евро']], 'currency', false, d.currency || 'RUR') + '</div>' +
          draftToggle('only_with_salary', 'Только с указанной зарплатой', 'Скрывать вакансии без вилки') +
          '<p class="sh-draft-hint">Порог применяется ко всем запросам hh.ru; 0 — без ограничения.</p>';
      },
      apply() { return ['salary', 'currency', 'only_with_salary']; }
    },
    'hh-geo': {
      icon: 'geo', color: '#06B6D4', title: 'География и формат', sub: 'Город, переезд и формат работы',
      render() {
        const d = HUB.ui.drawerDraft || {};
        const areas = (typeof D !== 'undefined' && Array.isArray(D.areas)) ? D.areas : [];
        return '<div class="sh-field">' + fieldLabel('Города поиска', '<span class="sh-field-hint">можно несколько</span>') +
          draftChipBox('city', d.city || [], 'info', 'Начните вводить город…', { list: 'shAreasList' }) +
          '<datalist id="shAreasList">' + areas.map(a => '<option value="' + h(a) + '"></option>').join('') + '</datalist></div>' +
          draftToggle('city_any', 'Искать по всем городам', 'Игнорировать список городов') +
          '<div class="sh-field">' + fieldLabel('Города для переезда') + draftChipBox('reloc', d.reloc || [], 'amber', 'Например, Москва…') + '</div>' +
          '<div class="sh-field">' + fieldLabel('Формат работы', '<span class="sh-field-hint">ничего — любой</span>') + draftPills('fmt', [['remote', 'Удалённо'], ['hybrid', 'Гибрид'], ['onsite', 'Офис']], 'fmt', true, d.fmt || []) + '</div>';
      },
      apply() { return ['city', 'city_any', 'reloc', 'fmt']; }
    },
    'hh-conditions': {
      icon: 'briefcase', color: '#0EA5E9', title: 'Условия и график', sub: 'Занятость, опыт, свежесть и сортировка',
      render() {
        const d = HUB.ui.drawerDraft || {};
        return '<div class="sh-field">' + fieldLabel('Занятость') + draftPills('employment_values', [['full', 'Полная'], ['part', 'Частичная'], ['project', 'Проект'], ['probation', 'Стажировка'], ['volunteer', 'Волонтёрство']], 'employment_values', true, d.employment_values || []) + '</div>' +
          '<div class="sh-split">' +
          selectField('draft:schedule', HH_SCHEDULE, d.schedule || '', 'График', { attrs: ' data-sh-draft-select="schedule"' }) +
          selectField('draft:experience', HH_EXPERIENCE, d.experience || '', 'Опыт', { attrs: ' data-sh-draft-select="experience"' }) +
          '</div>' +
          '<div class="sh-split">' +
          selectField('draft:period', [[0, 'Любой срок'], [1, 'Сутки'], [3, '3 дня'], [7, 'Неделя'], [30, 'Месяц']], String(d.period || 0), 'Опубликовано за', { attrs: ' data-sh-draft-select="period"' }) +
          selectField('draft:order_by', HH_ORDER, d.order_by || '', 'Сортировка', { attrs: ' data-sh-draft-select="order_by"' }) +
          '</div>' +
          draftToggle('skip_tests', 'Пропускать вакансии с тестом', 'Не тратить отклики на тестовые') +
          draftToggle('title_only', 'Искать только в названии', 'Не искать по описанию вакансии');
      },
      apply() { return ['employment_values', 'schedule', 'experience', 'period', 'order_by', 'skip_tests', 'title_only']; }
    },
    'hh-profile': {
      icon: 'resume', color: '#6366F1', title: 'Профиль и отбор', sub: 'Режим ИИ, стоп-слова и компании',
      render() {
        const d = HUB.ui.drawerDraft || {};
        return '<div class="sh-field">' + fieldLabel('Режим отбора') + draftPills('mode', [['normal', 'Как обычно'], ['balance', 'Баланс']], 'mode', false, d.mode || 'normal') + '</div>' +
          draftToggle('careful', 'Осторожный режим', 'Реже запросы к hh.ru') +
          draftToggle('accr', 'Только аккредитованные IT-компании', 'Фильтр hh.ru') +
          '<div class="sh-field">' + fieldLabel('Стоп-слова') + draftChipBox('stop', d.stop || [], 'danger', 'Например, 1С, продажи…') + '</div>' +
          '<div class="sh-field">' + fieldLabel('Компании-исключения') + draftChipBox('excl', d.excl || [], 'amber', 'Название компании…') + '</div>';
      },
      apply() { return ['mode', 'careful', 'accr', 'stop', 'excl']; }
    }
  };
  function openDrawer(type) {
    const def = DRAWERS[type];
    if (!def) return;
    HUB.ui.lastFocus = document.activeElement;
    HUB.ui.drawer = type;
    HUB.ui.drawerDraft = clone(hhParams());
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
    if (wasLogin && HUB.live) api('/api/telegram/login/cancel', 'POST', {}).catch(() => {});
    setTimeout(() => {
      if (!ov.classList.contains('open')) { ov.hidden = true; ov.innerHTML = ''; }
    }, REDUCE ? 0 : 240);
  }

  function openModal(html) {
    openOverlay(html, true);
  }

  /* profiles menu & modals */
  function renderProfilesMenu() {
    const menu = q('#shPresetMenu', HUB.root);
    if (!menu) return;
    const profiles = HUB.profiles.profiles || [];
    const active = HUB.profiles.active || '';
    const rows = profiles.map(p => {
      const custom = !p.builtin;
      return '<div class="sh-preset-row ' + (p.id === active ? 'on' : '') + '">' +
        '<button type="button" class="sh-preset-opt" data-sh-profile="' + h(p.id) + '">' +
        '<span class="sh-ic" style="--ic:' + (p.builtin ? '#9B9FF5' : '#38BDF8') + ';--i:0">' + shIcon(p.builtin ? 'layers' : 'save', 18) + '</span>' +
        '<span class="sh-preset-opt-txt"><b>' + h(p.name) + '</b><small>' + h(p.description || (p.builtin ? 'Встроенный профиль' : 'Мой профиль')) + '</small></span>' +
        '<span class="sh-preset-opt-check">' + shUI('check', 15) + '</span></button>' +
        '<span class="sh-preset-row-actions">' +
          (custom
            ? '<button type="button" data-sh-action="profile-update" data-id="' + h(p.id) + '" title="Обновить из текущих настроек" aria-label="Обновить профиль ' + h(p.name) + '">' + shUI('refresh', 13) + '</button>' +
              '<button type="button" data-sh-action="profile-rename" data-id="' + h(p.id) + '" title="Переименовать профиль" aria-label="Переименовать профиль ' + h(p.name) + '">' + shUI('edit', 13) + '</button>' +
              '<button type="button" data-sh-action="profile-delete" data-id="' + h(p.id) + '" data-name="' + h(p.name) + '" title="Удалить профиль" aria-label="Удалить профиль ' + h(p.name) + '">' + shUI('trash', 13) + '</button>'
            : '<button type="button" data-sh-action="profile-fork-from" data-id="' + h(p.id) + '" title="Сделать копию профиля" aria-label="Сделать копию профиля ' + h(p.name) + '">' + shUI('copy', 13) + '</button>') +
        '</span></div>';
    }).join('');
    menu.innerHTML = '<div class="sh-preset-cap">Профили под роли и рынки</div>' +
      (rows || '<div class="sh-fb-empty">Профилей пока нет.</div>') +
      '<div class="sh-preset-divider"></div>' +
      '<button type="button" class="sh-preset-add sh-preset-fork" data-sh-action="profile-fork">' + shUI('layers', 14) + ' Сделать копию профиля</button>' +
      '<button type="button" class="sh-preset-add" data-sh-action="profile-create">' + shUI('plus', 14) + ' Сохранить как новый профиль</button>';
  }
  function updateProfilesUI() {
    if (!HUB.root) return;
    const profiles = HUB.profiles.profiles || [];
    const active = profiles.find(p => p.id === HUB.profiles.active);
    const btn = q('#shPresetBtn', HUB.root);
    if (btn) {
      const b = q('.sh-preset-text b', btn);
      const ic = q('.sh-preset-icon', btn);
      if (b) b.textContent = active ? active.name : 'Текущие настройки';
      if (ic) ic.innerHTML = shIcon(active ? (active.builtin ? 'layers' : 'save') : 'sliders', 15);
    }
    renderProfilesMenu();
  }
  function openCreateProfileModal() {
    const html = '<div class="sh-modal" role="dialog" aria-modal="true" aria-label="Новый профиль настроек">' +
      '<div class="sh-modal-head">' + icTile('save', '#FF3B30') +
      '<div class="sh-card-titles"><h2>Сохранить профиль</h2><p>Снимок всех текущих настроек: площадки, лимиты, ИИ, Telegram и HH</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<form class="sh-modal-body" data-sh-form="profile-create">' +
      '<label class="sh-field"><span class="sh-field-label"><span>Название</span></span><input class="sh-input" name="name" maxlength="60" placeholder="Например, Python Senior · удалёнка" autocomplete="off" autofocus required></label>' +
      '<label class="sh-field"><span class="sh-field-label"><span>Описание</span><span class="sh-field-hint">необязательно</span></span><input class="sh-input" name="description" maxlength="180" placeholder="Чем отличается профиль" autocomplete="off"></label>' +
      '<div class="sh-modal-note">' + shUI('info', 14) + '<span>Профиль сохранит текущие настройки и станет активным. Потом его можно применить в один клик из меню «Профиль».</span></div>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="submit" class="sh-btn primary">' + shUI('save', 14) + ' Сохранить профиль</button></div></form></div>';
    openModal(html);
  }
  function openRenameProfileModal(id) {
    const p = (HUB.profiles.profiles || []).find(x => x.id === id);
    if (!p) return;
    closePresetMenu();
    const html = '<div class="sh-modal" role="dialog" aria-modal="true" aria-label="Переименовать профиль">' +
      '<div class="sh-modal-head">' + icTile('save', '#6366F1') +
      '<div class="sh-card-titles"><h2>Переименовать профиль</h2><p>Быстрое переименование без изменения текущих настроек</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      '<form class="sh-modal-body" data-sh-form="profile-rename" data-id="' + h(id) + '">' +
      '<label class="sh-field"><span class="sh-field-label"><span>Название</span></span><input class="sh-input" name="name" maxlength="60" value="' + h(p.name || '') + '" autocomplete="off" autofocus required></label>' +
      '<label class="sh-field"><span class="sh-field-label"><span>Описание</span><span class="sh-field-hint">необязательно</span></span><input class="sh-input" name="description" maxlength="180" value="' + h(p.description || '') + '" autocomplete="off"></label>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="submit" class="sh-btn primary">' + shUI('check', 14) + ' Сохранить название</button></div></form></div>';
    openModal(html);
  }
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
  function notifyAutomationProfile(kind, id, extra) {
    try {
      if (window.CJSettingsAutomation && typeof window.CJSettingsAutomation.onProfileEvent === 'function') {
        window.CJSettingsAutomation.onProfileEvent(kind, id, extra || {});
      }
    } catch (e) { /* ignore */ }
  }
  async function applyProfileById(id) {
    closePresetMenu();
    await flushSaves();
    if (!HUB.live) {
      const snap = demoProfileData(id);
      if (!snap) { toastHub('<b>Профиль не найден</b>'); return; }
      const store = loadDemoProfileStore();
      HUB.snap = snap;
      HUB.ui.lastError = '';
      HUB.hhCounts = null;
      store.active = id;
      saveDemoProfileStore(store);
      HUB.profiles = demoProfilesPublic();
      saveDemoFiles();
      updateHeaderData();
      updateProfilesUI();
      updateSideWidgets();
      renderContent(true);
      toastHub('<b>Профиль применён</b> — настройки обновлены');
      if (HUB.ui.tab === 'hh') loadHhCounts();
      notifyAutomationProfile('applied', id);
      return;
    }
    try {
      const res = await api('/api/settings/profiles/' + encodeURIComponent(id) + '/apply', 'POST', {});
      if (res && res.hub) {
        HUB.snap = res.hub;
        HUB.ui.lastError = '';
      }
      const status = await api('/api/status').catch(() => HUB.status);
      if (status) HUB.status = status;
      HUB.profiles = await api('/api/settings/profiles').catch(() => HUB.profiles);
      HUB.hhCounts = null;
      updateHeaderData();
      updateProfilesUI();
      updateSideWidgets();
      renderContent(true);
      toastHub('<b>Профиль применён</b> — настройки обновлены');
      if (HUB.ui.tab === 'hh') loadHhCounts();
      mountPlatformAuth();
      notifyAutomationProfile('applied', id);
    } catch (e) {
      toastHub('<b>Не удалось применить профиль</b> — ' + h(e.message || ''));
      await flushSaves().catch(() => {});
      await refreshAll(false).catch(() => {});
    }
  }
  async function forkProfileById(sourceId) {
    closePresetMenu();
    await flushSaves();
    const src = sourceId || HUB.profiles.active || '';
    if (!HUB.live) {
      const store = loadDemoProfileStore();
      const profiles = HUB.profiles.profiles || [];
      const srcProfile = profiles.find(p => p.id === src);
      const baseName = (srcProfile ? srcProfile.name : 'Текущие настройки') + ' (копия)';
      let name = baseName;
      let n = 2;
      while (demoProfileNameExists(name, '', store)) { name = baseName + ' ' + n; n++; }
      const id = demoMakeProfileId();
      const data = sourceId ? demoProfileData(sourceId, store) : clone(HUB.snap);
      store.custom[id] = {
        name: name,
        description: 'Копия профиля «' + (srcProfile ? srcProfile.name : 'Текущие настройки') + '»',
        updated_at: new Date().toISOString(),
        data: data || clone(HUB.snap)
      };
      store.active = id;
      saveDemoProfileStore(store);
      HUB.profiles = demoProfilesPublic();
      updateProfilesUI();
      toastHub('<b>Копия профиля создана</b> — «' + h(name) + '» со всеми текущими правилами и фильтрами');
      notifyAutomationProfile('forked', id, { sourceId: src });
      return;
    }
    try {
      const res = await api('/api/settings/profiles/fork', 'POST', { source_id: src, name: '' });
      if (res && res.profiles) HUB.profiles = res;
      else HUB.profiles = await api('/api/settings/profiles').catch(() => HUB.profiles);
      updateProfilesUI();
      const forked = res && (res.forked || (res.profiles && res.forked_id));
      toastHub('<b>Копия профиля создана</b> — готова к правкам');
      notifyAutomationProfile('forked', (res && res.forked_id) || '', { sourceId: src });
      if (res && res.forked) { /* ok */ }
    } catch (e) {
      toastHub('<b>Не удалось создать копию</b> — ' + h(e.message || ''));
    }
  }
  async function createProfileFromForm(form) {
    const name = (form.elements.name.value || '').trim();
    if (!name) { form.elements.name.classList.add('is-error'); return; }
    const description = (form.elements.description.value || '').trim();
    await flushSaves();
    if (!HUB.live) {
      const store = loadDemoProfileStore();
      if (demoProfileNameExists(name, '', store)) {
        toastHub('<b>Профиль с таким названием уже есть</b>');
        form.elements.name.classList.add('is-error');
        return;
      }
      const id = demoMakeProfileId();
      store.custom[id] = { name: name, description: description, updated_at: new Date().toISOString(), data: clone(HUB.snap) };
      store.active = id;
      saveDemoProfileStore(store);
      HUB.profiles = demoProfilesPublic();
      closeOverlay();
      updateProfilesUI();
      toastHub('<b>Профиль «' + h(name) + '» сохранён</b> — текущие настройки записаны');
      notifyAutomationProfile('created', id);
      return;
    }
    try {
      HUB.profiles = await api('/api/settings/profiles', 'POST', { name: name, description: description });
      closeOverlay();
      updateProfilesUI();
      toastHub('<b>Профиль «' + h(name) + '» сохранён</b> — текущие настройки записаны');
      notifyAutomationProfile('created', HUB.profiles.active || '');
    } catch (e) {
      toastHub('<b>Не удалось сохранить профиль</b> — ' + h(e.message || ''));
      form.elements.name.classList.add('is-error');
    }
  }
  async function renameProfileFromForm(form) {
    const id = form.dataset.id || '';
    const name = (form.elements.name.value || '').trim();
    const description = (form.elements.description.value || '').trim();
    if (!name) { form.elements.name.classList.add('is-error'); return; }
    if (!HUB.live) {
      const store = loadDemoProfileStore();
      if (!store.custom[id]) { toastHub('<b>Встроенный профиль нельзя переименовать</b> — сначала сделайте копию профиля'); return; }
      if (demoProfileNameExists(name, id, store)) {
        toastHub('<b>Профиль с таким названием уже есть</b>');
        form.elements.name.classList.add('is-error');
        return;
      }
      store.custom[id].name = name;
      store.custom[id].description = description;
      store.custom[id].updated_at = new Date().toISOString();
      saveDemoProfileStore(store);
      HUB.profiles = demoProfilesPublic();
      closeOverlay();
      updateProfilesUI();
      toastHub('<b>Профиль переименован</b> — «' + h(name) + '»');
      return;
    }
    try {
      HUB.profiles = await api('/api/settings/profiles/' + encodeURIComponent(id), 'PUT', { name: name, description: description });
      closeOverlay();
      updateProfilesUI();
      toastHub('<b>Профиль переименован</b> — «' + h(name) + '»');
    } catch (e) {
      toastHub('<b>Не удалось переименовать</b> — ' + h(e.message || ''));
      form.elements.name.classList.add('is-error');
    }
  }
  async function updateProfileById(id) {
    await flushSaves();
    if (!HUB.live) {
      const store = loadDemoProfileStore();
      if (!store.custom[id]) { toastHub('<b>Встроенный профиль нельзя перезаписать</b> — сначала сделайте копию профиля'); return; }
      store.custom[id].data = clone(HUB.snap);
      store.custom[id].updated_at = new Date().toISOString();
      saveDemoProfileStore(store);
      updateProfilesUI();
      toastHub('<b>Профиль обновлён</b> — сохранены текущие настройки');
      return;
    }
    try {
      HUB.profiles = await api('/api/settings/profiles/' + encodeURIComponent(id), 'PUT', { save_current: true });
      updateProfilesUI();
      toastHub('<b>Профиль обновлён</b> — сохранены текущие настройки');
    } catch (e) {
      toastHub('<b>Не удалось обновить профиль</b> — ' + h(e.message || ''));
    }
  }
  async function deleteProfileById(id) {
    if (!HUB.live) {
      const store = loadDemoProfileStore();
      if (!store.custom[id]) { toastHub('<b>Встроенный профиль нельзя удалить</b>'); return; }
      delete store.custom[id];
      if (store.active === id) store.active = '';
      saveDemoProfileStore(store);
      HUB.profiles = demoProfilesPublic();
      closeOverlay();
      updateProfilesUI();
      toastHub('Профиль удалён');
      notifyAutomationProfile('deleted', id);
      return;
    }
    try {
      HUB.profiles = await api('/api/settings/profiles/' + encodeURIComponent(id), 'DELETE');
      closeOverlay();
      updateProfilesUI();
      toastHub('Профиль удалён');
      notifyAutomationProfile('deleted', id);
    } catch (e) {
      toastHub('<b>Не удалось удалить</b> — ' + h(e.message || ''));
    }
  }

  /* platform modal (GeekJob / GetMatch) */
  function platformModalBody(source) {
    if (!isPlatformConnected(source)) {
      return '<div class="sh-modal-body aut-gate-modal-body">' + platformGateInnerHtml(source) + '</div>' +
        '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Закрыть</button></div>';
    }
    const d = HUB.ui.modalDraft || {};
    const cat = source === 'geekjob' ? HUB.catalogs.geekjob : HUB.catalogs.getmatch;
    const tagsField = source === 'geekjob' ? 'search_tags' : 'specializations';
    const selectedRaw = source === 'geekjob' ? String(d.search_tags || '').split(',').map(x => x.trim()).filter(Boolean) : (d.specializations || []);
    const selected = selectedRaw.map(String);
    const specList = '<div class="sh-field">' + fieldLabel(source === 'geekjob' ? 'Специализации и технологии' : 'Специализации', '<span class="sh-field-hint">' + selected.length + ' выбрано</span>') +
      '<input class="sh-input" type="search" id="shPlatCatSearch" placeholder="Поиск по каталогу…" aria-label="Поиск по каталогу">' +
      '<div class="sh-cat-list sh-cat-list-sm" id="shPlatCatList">' + (cat || []).map(it => {
        const on = selected.includes(String(it.id));
        return '<button type="button" class="sh-cat-item' + (on ? ' on' : '') + '" data-sh-modal-cat="' + h(it.id) + '" aria-pressed="' + on + '">' +
          '<span>' + h(it.group ? it.group + ' · ' + it.title : it.title) + '</span>' + shUI('check', 12) + '</button>';
      }).join('') + '</div></div>';
    const common = '<div class="sh-field">' + fieldLabel('Ключевые слова', '<span class="sh-field-hint">свои для площадки</span>') +
      '<input class="sh-input" data-sh-modal-field="search_positions" value="' + h((d.search_positions || []).join(', ')) + '" placeholder="Python, Backend…" autocomplete="off" aria-label="Ключевые слова"></div>';
    const fields = source === 'geekjob' ? (
      '<div class="sh-split">' +
      inputField('draft:min_salary', d.min_salary, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Минимальная зарплата', suffix: '₽', mono: true, attrs: ' data-sh-modal-num="min_salary"' }) +
      selectField('draft:sort', [[0, 'По соответствию'], [1, 'По дате'], [2, 'По зарплате']], String(d.sort || 0), 'Сортировка', { attrs: ' data-sh-modal-select="sort"' }) +
      '</div>' +
      '<div class="sh-split">' +
      '<div><div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">С переездом</div></div><button type="button" class="sh-switch" role="switch" aria-checked="' + (d.relocate ? 'true' : 'false') + '" data-sh-modal-toggle="relocate"><i></i></button></div>' +
      '<div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">Без агентств</div></div><button type="button" class="sh-switch" role="switch" aria-checked="' + (d.exclude_agencies ? 'true' : 'false') + '" data-sh-modal-toggle="exclude_agencies"><i></i></button></div></div>' +
      '<div><div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">Осторожный режим</div></div><button type="button" class="sh-switch" role="switch" aria-checked="' + (d.careful ? 'true' : 'false') + '" data-sh-modal-toggle="careful"><i></i></button></div></div>' +
      '</div>'
    ) : (
      '<div class="sh-split">' +
      selectField('draft:salary', [[0, 'Любая'], [150000, '150 000 ₽'], [200000, '200 000 ₽'], [250000, '250 000 ₽'], [350000, '350 000 ₽']], String(d.salary || 0), 'Минимальная зарплата', { attrs: ' data-sh-modal-select="salary"' }) +
      '<div class="sh-field"><div class="sh-field-label"><span>Режим</span></div><div class="sh-window-line">Осторожный режим</div><button type="button" class="sh-switch" role="switch" aria-checked="' + (d.careful ? 'true' : 'false') + '" data-sh-modal-toggle="careful"><i></i></button></div>' +
      '</div>' +
      '<div class="sh-field">' + fieldLabel('Регион и формат') + '<div class="sh-pills">' + [['remote', 'Удалённо'], ['moscow', 'Москва'], ['saints_p', 'Санкт-Петербург'], ['regions_ru', 'Регионы России'], ['relocate', 'Релокация']].map(function (o) {
        const on = (d.search_locations || []).includes(o[0]);
        return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" data-sh-modal-multi="search_locations" data-sh-value="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="sh-field">' + fieldLabel('Уровень вакансии') + '<div class="sh-pills">' + [['junior', 'Junior'], ['middle', 'Middle'], ['senior', 'Senior'], ['lead', 'Lead']].map(function (o) {
        const on = (d.seniority || []).includes(o[0]);
        return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" data-sh-modal-multi="seniority" data-sh-value="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
      }).join('') + '</div></div>'
    );
    return '<div class="sh-modal-body">' +
      common + specList + fields +
      '<div class="sh-modal-note">' + shUI('info', 14) + '<span>Сохранение применяет поля сразу к поиску на площадке. Вход и сессия — в блоке выше.</span></div>' +
      '</div><div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="save-platform-modal">' + shUI('save', 14) + ' Сохранить</button></div>';
  }
  function platformModalHtml(source) {
    return '<div class="sh-modal sh-modal-wide" role="dialog" aria-modal="true" aria-label="' + h(PLATFORM_LABEL[source]) + '">' +
      '<div class="sh-modal-head">' + '<span class="sh-prov-logo sm">' + brandIcon(source, 22) + '</span>' +
      '<div class="sh-card-titles"><h2>' + h(PLATFORM_LABEL[source]) + '</h2><p>Вход, ключевые слова и фильтры площадки</p></div>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
      platformModalBody(source) + '</div>';
  }
  function openPlatformModal(source) {
    HUB.ui.modal = source;
    HUB.ui.modalDraft = clone(HUB.snap.platform[source] || {});
    if (source === 'geekjob') HUB.ui.modalDraft.search_tags = HUB.ui.modalDraft.search_tags || '';
    if (source === 'getmatch') {
      HUB.ui.modalDraft.specializations = HUB.ui.modalDraft.specializations || [];
      HUB.ui.modalDraft.search_locations = HUB.ui.modalDraft.search_locations || [];
      HUB.ui.modalDraft.seniority = HUB.ui.modalDraft.seniority || [];
    }
    openModal(platformModalHtml(source));
    mountPlatformAuth();
  }
  function refreshPlatformModalBody() {
    const ov = q('#shOverlay', HUB.root);
    if (!ov || !HUB.ui.modal) return;
    const modal = q('.sh-modal', ov);
    if (!modal) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = platformModalHtml(HUB.ui.modal);
    const fresh = tmp.firstElementChild;
    if (fresh) modal.replaceWith(fresh);
    mountPlatformAuth();
  }
  async function savePlatformModal() {
    const source = HUB.ui.modal;
    if (!source) return;
    const d = HUB.ui.modalDraft || {};
    const values = {};
    if (source === 'geekjob') {
      values.search_positions = Array.isArray(d.search_positions) ? d.search_positions : String(d.search_positions || '').split(',').map(s => s.trim()).filter(Boolean);
      values.careful = !!d.careful;
      values.search_tags = String(d.search_tags || '');
      values.relocate = !!d.relocate;
      values.exclude_agencies = !!d.exclude_agencies;
      values.min_salary = Number(d.min_salary) || 0;
      values.sort = Number(d.sort) || 0;
    } else {
      values.search_positions = Array.isArray(d.search_positions) ? d.search_positions : String(d.search_positions || '').split(',').map(s => s.trim()).filter(Boolean);
      values.careful = !!d.careful;
      values.specializations = d.specializations || [];
      values.search_locations = d.search_locations || [];
      values.seniority = d.seniority || [];
      values.salary = Number(d.salary) || 0;
    }
    try {
      await execSave('platform.' + source, () => savePlatformNow(source, values));
      closeOverlay();
      renderContent(false);
      toastHub('<b>' + h(PLATFORM_LABEL[source]) + ' сохранён</b> — настройки применены');
    } catch (e) { /* toast already shown */ }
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
    closePresetMenu();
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
    { tab: 'general', section: 'filters', anchor: 'card-letters', color: '#A855F7', icon: 'letter', title: 'Сопроводительные письма', sub: 'Стиль и свои правила для всех площадок', keys: 'письма стиль промт правила cover letter' },
    { tab: 'general', section: 'app', anchor: 'card-notes', color: '#F97316', icon: 'bolt', title: 'Приложение', sub: 'Тема и резервная копия', keys: 'тема оформление json экспорт резервная копия' },
    { tab: 'general', section: 'automation', anchor: 'aut-rules-card', color: '#B08968', icon: 'bolt', title: 'Правила «Если → То»', sub: 'Автоматизация: пропуск, приоритет и ручная проверка', keys: 'правила если то автоматизация пропуск приоритет ручная проверка' },
    { tab: 'general', section: 'automation', anchor: 'aut-priority-card', color: '#8FA3BF', icon: 'layers', title: 'Дедупликация площадок', sub: 'Приоритет площадок при дубликатах', keys: 'дедупликация приоритет площадок дубликаты' },
    { tab: 'general', section: 'automation', anchor: 'aut-policy-card', color: '#8FA3BF', icon: 'filter', title: 'Как работает отбор', sub: 'Обязательные условия и оценка ИИ', keys: 'отбор обязательные условия оценка ии веса фильтров' },
    { tab: 'general', section: 'automation', anchor: 'aut-windows-card', color: '#8FA3BF', icon: 'clock', title: 'Окна парсинга и откликов', sub: 'Время работы и часовой пояс', keys: 'окна парсинг отправка часовой пояс расписание фоновый' },
    { tab: 'general', section: 'automation', anchor: 'aut-quotas-card', color: '#B7A27A', icon: 'speedometer', title: 'Квоты по статусам ответа', sub: 'Лимиты на приглашения, интервью, офферы и отказы', keys: 'квоты статусы ответа приглашения интервью офферы отказы лимиты' },
    { tab: 'general', section: 'automation', anchor: 'aut-bindings-card', color: '#9AA8B8', icon: 'letter', title: 'Резюме и письма по связкам', sub: 'Резюме и шаблон письма для площадки и запроса', keys: 'связки резюме шаблон письма площадка запрос привязка' },
    { tab: 'general', section: 'automation', anchor: 'aut-reliability-card', color: '#7FA99B', icon: 'shield', title: 'Проверка настроек', sub: 'Валидация, повторы запросов и прокси', keys: 'проверка настроек валидация надёжность повторы прокси дополнительно' },
    { tab: 'hh', anchor: 'hh-account', color: '#10B981', icon: 'resume', title: 'Резюме и лимит hh.ru', sub: 'Выбор резюме и дневной лимит', keys: 'hh.ru резюме лимит 30 200' },
    { tab: 'hh', anchor: 'hh-queries', color: '#F59E0B', icon: 'tag', title: 'Ключевые запросы hh', sub: 'Запросы и живые счётчики вакансий', keys: 'hh ключевые запросы python backend счётчики' },
    { tab: 'hh', anchor: 'hh-salary', drawer: 'hh-salary', color: '#22C55E', icon: 'wallet', title: 'Зарплата на hh', sub: 'Минимум, валюта, вилка', keys: 'hh зарплата вилка валюта' },
    { tab: 'hh', anchor: 'hh-geo', drawer: 'hh-geo', color: '#06B6D4', icon: 'geo', title: 'География и формат hh', sub: 'Город, переезд, удалёнка', keys: 'hh география город удалёнка переезд формат' },
    { tab: 'hh', anchor: 'hh-conditions', drawer: 'hh-conditions', color: '#0EA5E9', icon: 'briefcase', title: 'Условия и график hh', sub: 'Занятость, опыт, свежесть', keys: 'hh условия график занятость опыт свежесть' },
    { tab: 'hh', anchor: 'hh-profile', drawer: 'hh-profile', color: '#6366F1', icon: 'resume', title: 'Профиль и отбор hh', sub: 'Режим, стоп-слова, компании', keys: 'hh профиль отбор стоп-слова компании режим' },
    { tab: 'hh', anchor: 'hh-schedule', color: '#F97316', icon: 'calendar', title: 'Расписание и автоответы hh', sub: 'Дни, часы, лимит, автоответы HR', keys: 'hh расписание дни часы откликаться автоответ боты' },
    { tab: 'hh', anchor: 'hh-extra', color: '#0EA5E9', icon: 'filter', title: 'Дополнительные фильтры hh', sub: 'Рабочие дни, метки, ID, даты и координаты', keys: 'hh фильтры рабочие дни метки id ролей компаний даты координаты карта премиум' },
    
    { tab: 'telegram', anchor: 'tg-session', color: '#0EA5E9', icon: 'shield', title: 'Аккаунт Telegram', sub: 'Сессия, подключение и выход', keys: 'telegram аккаунт сессия подключить войти выйти api_id api_hash' },
    { tab: 'telegram', anchor: 'tg-watch', color: '#8B5CF6', icon: 'filter', title: 'Парсер и фильтры постов', sub: 'Ключевые слова, стоп-слова, ИИ-отсев', keys: 'telegram парсер фильтры постов слова ии' },
    { tab: 'telegram', anchor: 'tg-channels', color: '#0EA5E9', icon: 'channels', title: 'Каналы и чаты Telegram', sub: 'Список каналов и счётчики постов', keys: 'telegram каналы чаты добавить канал' },
    { tab: 'telegram', anchor: 'tg-auto', color: '#F97316', icon: 'letter', title: 'Автосообщения HR', sub: 'Лимит, часы, задержки, шаблон', keys: 'telegram автосообщения лимит часы задержка шаблон' },
    
    { tab: 'habr', anchor: 'habr-search', color: '#38BDF8', icon: 'code', title: 'Поиск и фильтры Хабр Карьеры', sub: 'Ключевые слова, уровень, зарплата', keys: 'хабр поиск фильтры ключевые слова уровень зарплата' },
    { tab: 'habr', anchor: 'habr-specs', color: '#F59E0B', icon: 'tag', title: 'Специализации Хабр Карьеры', sub: 'Каталог с названиями', keys: 'хабр специализации каталог' },
    
    { tab: 'linkedin', anchor: 'li-search', color: '#0A66C2', icon: 'search', title: 'Поиск LinkedIn', sub: 'Ключевые слова, страны и города', keys: 'linkedin поиск ключевые слова страны города' },
    { tab: 'linkedin', anchor: 'li-filters', color: '#38BDF8', icon: 'filter', title: 'Фильтры LinkedIn', sub: 'Формат, опыт, занятость', keys: 'linkedin фильтры формат опыт занятость' },
    
    { tab: 'avito', anchor: 'av-search', color: '#00AAFF', icon: 'search', title: 'Поиск Авито', sub: 'Ключевые слова, опыт, занятость, график', keys: 'авито avito поиск ключевые слова опыт занятость график' },
    { tab: 'avito', anchor: 'av-filters', color: '#10B981', icon: 'filter', title: 'Зарплата и особенности Авито', sub: 'Вилка и теги вакансий', keys: 'авито avito зарплата вилка особенности теги' },
    { tab: 'geekjob', anchor: 'geekjob-search', color: '#65B762', icon: 'code', title: 'Поиск и специализации GeekJob', sub: 'Ключевые слова, теги, зарплата и сортировка', keys: 'geekjob гикджоб поиск специализации теги зарплата сортировка' },
    { tab: 'geekjob', anchor: 'geekjob-filters', color: '#65B762', icon: 'filter', title: 'Фильтры GeekJob', sub: 'Формат, занятость, зарплата и свежесть', keys: 'geekjob фильтры формат занятость зарплата свежесть' },
    { tab: 'getmatch', anchor: 'getmatch-search', color: '#8B5CF6', icon: 'search', title: 'Поиск и специализации GetMatch', sub: 'Ключевые слова, регион, уровень и зарплата', keys: 'getmatch гетматч поиск специализации регион уровень зарплата' },
    { tab: 'getmatch', anchor: 'getmatch-filters', color: '#8B5CF6', icon: 'filter', title: 'Фильтры GetMatch', sub: 'Зарплата и свежесть', keys: 'getmatch фильтры зарплата свежесть' }
  ];
  HUB.searchIndex = SEARCH_INDEX;
  function paletteGroupLabel(key) {
    return TAB_LABEL[key] || (key === 'action' ? 'Быстрые действия' : String(key || ''));
  }
  function registerPaletteAction(item) {
    if (!item || !item.action) return;
    if (SEARCH_INDEX.some(x => x.action === item.action)) return;
    SEARCH_INDEX.push({
      tab: item.tab || 'action', action: item.action, anchor: null, color: item.color || '#FF3B30',
      icon: item.icon || 'bolt', title: item.title || item.action,
      sub: item.sub || '', keys: item.keys || (item.title + ' ' + (item.sub || ''))
    });
    if (HUB.ui.paletteOpen) renderPaletteResults();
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
      '<div class="sh-preset">' +
      '<button type="button" class="sh-preset-btn" id="shPresetBtn" data-sh-action="toggle-preset" aria-haspopup="menu" aria-expanded="false">' +
      '<span class="sh-preset-icon">' + shIcon('sliders', 15) + '</span>' +
      '<span class="sh-preset-text"><small>Профиль</small><b>Текущие настройки</b></span>' +
      '<span class="sh-preset-chev">' + shUI('chev', 14) + '</span></button>' +
      '<div class="sh-preset-menu" id="shPresetMenu" role="menu"></div>' +
      '</div></div></div></div>' +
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
      panel.innerHTML = '<div class="sh-loading"><span class="sh-skeleton"></span><span>Загружаю настройки с сервера…</span></div>';
      return;
    }
    let html;
    try {
      html = (RENDERERS[HUB.ui.tab] || renderGeneral)();
    } catch (err) {
      console.error('[settings-hub] render failed', err);
      html = (window.CJSettingsAutomation && typeof window.CJSettingsAutomation.errorBoundaryHtml === 'function')
        ? window.CJSettingsAutomation.errorBoundaryHtml(HUB.ui.tab, err)
        : '<div class="sh-card"><div class="sh-card-body"><div class="sh-empty-line">Не удалось отрисовать раздел. Обновите страницу.</div></div></div>';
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
    if (window.CJSettingsAutomation && typeof window.CJSettingsAutomation.onPanelRendered === 'function') {
      try { window.CJSettingsAutomation.onPanelRendered(panel, HUB.ui.tab); } catch (e) { /* ignore */ }
    }
    if (HUB.ui.tab === 'hh') loadHhCounts();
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
    updateProfilesUI();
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
  function closePresetMenu() {
    if (!HUB.root) return;
    const p = q('.sh-preset', HUB.root);
    if (p) p.classList.remove('open');
    const btn = q('#shPresetBtn', HUB.root);
    if (btn) btn.setAttribute('aria-expanded', 'false');
    HUB.ui.presetOpen = false;
  }
  function togglePresetMenu() {
    if (!HUB.root) return;
    const p = q('.sh-preset', HUB.root);
    if (!p) return;
    HUB.ui.presetOpen = !HUB.ui.presetOpen;
    if (HUB.ui.presetOpen) { renderProfilesMenu(); }
    p.classList.toggle('open', HUB.ui.presetOpen);
    const btn = q('#shPresetBtn', HUB.root);
    if (btn) btn.setAttribute('aria-expanded', HUB.ui.presetOpen ? 'true' : 'false');
  }
  function switchTab(key, opts) {
    opts = opts || {};
    if (!RENDERERS[key]) return;
    if (HUB.ui.tab === key && !opts.force) { updateLens(); return; }
    closePresetMenu();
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
    if (it.action) {
      if (window.CJSettingsAutomation && typeof window.CJSettingsAutomation.runAction === 'function') {
        window.CJSettingsAutomation.runAction(it.action);
      }
      return;
    }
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
    if (!HUB.live || HUB.hhCountsBusy) return;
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
    if (path === 'limits.job_min_score' || path === 'limits.job_suitability_score') {
      const l = HUB.snap.limits;
      const minOut = q('[data-sh-out="limits.job_min_score"]', HUB.root);
      const suitOut = q('[data-sh-out="limits.job_suitability_score"]', HUB.root);
      if (minOut) minOut.textContent = Number(l.job_min_score).toFixed(1) + ' / 10';
      if (suitOut) suitOut.textContent = Number(l.job_suitability_score).toFixed(1) + ' / 10';
      const minRange = q('[data-sh-range="limits.job_min_score"]', HUB.root);
      const suitRange = q('[data-sh-range="limits.job_suitability_score"]', HUB.root);
      if (minRange) { minRange.value = l.job_min_score; minRange.style.setProperty('--p', pct(l.job_min_score, 0, 10).toFixed(1) + '%'); }
      if (suitRange) { suitRange.value = l.job_suitability_score; suitRange.style.setProperty('--p', pct(l.job_suitability_score, 0, 10).toFixed(1) + '%'); }
      const scoreLine = q('.sh-score-line', HUB.root);
      if (scoreLine) scoreLine.innerHTML = '<b class="mono">' + Number(l.job_min_score).toFixed(1) + '</b><i></i><b class="mono">' + Number(l.job_suitability_score).toFixed(1) + '</b><span>/ 10</span>';
    }
    if (path === 'limits.continuous_cycle_gap_minutes') {
      const out = q('[data-sh-out="limits.continuous_cycle_gap_minutes"]', HUB.root);
      if (out) out.textContent = HUB.snap.limits.continuous_cycle_gap_minutes + ' мин';
    }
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
        if (HUB.live && next) {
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
      const fb = q('#shFallback', HUB.root);
      if (fb) fb.outerHTML = fallbackHtml() || '<div id="shFallback"></div>';
      else {
        const row = btn.closest('.sh-row');
        if (row && next) {
          row.insertAdjacentHTML('afterend', fallbackHtml());
        }
      }
      scheduleSave('llm', saveLLMNow, 0);
      return;
    }
    if (path === 'telegram.active_hours_start') { /* not toggle */ }
    if (path === 'hh.schedule.reply' && next && !HUB.snap.llm.api_key_previews) {
      /* сервер сам проверит, покажем ошибку при сохранении */
    }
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
    if (path === 'limits.cover_letter_style') value = String(rawValue);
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
    if (!HUB.live) {
      const fake = '••••••••' + value.slice(-4);
      HUB.snap.llm.api_key_previews = { ...(HUB.snap.llm.api_key_previews || {}), [id]: fake };
      if (row) { row.dataset.valid = 'true'; restartClass(row, 'is-valid-pulse'); }
      if (st) st.textContent = 'Ключ проверен и сохранён · ' + fake;
      if (input) { input.value = ''; input.placeholder = 'Новый ключ (текущий: ' + fake + ')'; }
      updateKeySummaryDom();
      toastHub('<b>' + h(PROVIDER_LABEL[id] || id) + '</b> — ключ принят (демо)');
      return;
    }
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
      updateProfilesUI();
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
  function moveFallback(id, dir) {
    const order = HUB.snap.llm.fallback_order || [];
    const i = order.indexOf(id);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    HUB.snap.llm.fallback_order = order;
    const fb = q('#shFallback', HUB.root);
    if (fb) fb.outerHTML = fallbackHtml() || '<div id="shFallback"></div>';
    scheduleSave('llm', saveLLMNow, 0);
  }
  function addFallback(id) {
    const order = (HUB.snap.llm.fallback_order || []).filter(x => x !== id);
    order.push(id);
    HUB.snap.llm.fallback_order = order;
    const fb = q('#shFallback', HUB.root);
    if (fb) fb.outerHTML = fallbackHtml() || '<div id="shFallback"></div>';
    scheduleSave('llm', saveLLMNow, 0);
  }
  function removeFallback(id) {
    HUB.snap.llm.fallback_order = (HUB.snap.llm.fallback_order || []).filter(x => x !== id);
    const fb = q('#shFallback', HUB.root);
    if (fb) fb.outerHTML = fallbackHtml() || '<div id="shFallback"></div>';
    scheduleSave('llm', saveLLMNow, 0);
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
    if (action === 'fallback-up') { moveFallback(button.dataset.id, -1); return; }
    if (action === 'fallback-down') { moveFallback(button.dataset.id, 1); return; }
    if (action === 'fallback-add') { addFallback(button.dataset.id); return; }
    if (action === 'fallback-remove') { removeFallback(button.dataset.id); return; }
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
        if (HUB.live) await api('/api/settings', 'POST', { source: id, clear_daily_application_limit: true });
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
    if (action === 'open-search') { openPalette(); return; }
    if (action === 'toggle-preset') { togglePresetMenu(); return; }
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
    if (action === 'open-platform') { openPlatformModal(button.dataset.platform); return; }
    if (action === 'save-platform-modal') { savePlatformModal(); return; }
    if (action === 'profile-create') { closePresetMenu(); openCreateProfileModal(); return; }
    if (action === 'profile-update') { updateProfileById(button.dataset.id); return; }
    if (action === 'profile-fork') { forkProfileById(''); return; }
    if (action === 'profile-fork-from') { forkProfileById(button.dataset.id || ''); return; }
    if (action === 'profile-rename') { openRenameProfileModal(button.dataset.id); return; }
    if (action === 'profile-delete') { openConfirmModal('Удалить профиль?', 'Профиль «' + h(button.dataset.name || '') + '» будет удалён. Текущие настройки останутся как есть.', 'profile-delete-confirm', { id: button.dataset.id }); return; }
    if (action === 'profile-delete-confirm') { deleteProfileById(button.dataset.id); return; }
    if (action === 'gate-back') {
      HUB.ui.gate = null;
      renderContent(false);
      return;
    }
    if (action === 'relogin-hh') {
      closeOverlay();
      if (typeof window.onboarding === 'function') window.onboarding(0);
      else if (HUB.live) window.location.hash = '#onboarding';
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
        if (HUB.live) await api('/api/telegram/logout', 'POST', {});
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
        if (HUB.live) await api('/api/telegram/keys', 'POST', { api_id: apiId.trim(), api_hash: apiHash.trim() });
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
        if (HUB.live) await api('/api/telegram/login/start', 'POST', { phone: phone.trim() });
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
        const res = HUB.live ? await api('/api/telegram/login/code', 'POST', { code: code.trim() }) : { connected: true };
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
        if (HUB.live) await api('/api/telegram/login/password', 'POST', { password: pass });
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
      const channels = (HUB.snap.telegram.channels || []).filter(c => String(c).replace(/^@/, '').toLowerCase() !== String(ch).toLowerCase());
      const prev = HUB.snap.telegram.channels;
      HUB.snap.telegram.channels = channels;
      renderContent(false);
      try {
        if (HUB.live) await api('/api/settings/telegram', 'POST', { channels });
        toastHub('<b>@' + h(ch) + '</b> убран из парсинга');
      } catch (err) {
        HUB.snap.telegram.channels = prev;
        renderContent(false);
        toastHub('<b>Не удалось убрать канал</b> — ' + h(err.message || ''));
      }
      return;
    }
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
    if (action === 'copy-json') {
      let json;
      if (window.CJSettingsAutomation && typeof window.CJSettingsAutomation.sanitizeJson === 'function') {
        json = window.CJSettingsAutomation.sanitizeJson(HUB.snap, false);
      } else {
        json = JSON.stringify(HUB.snap, null, 2);
      }
      const done = () => { const old = button.innerHTML; button.innerHTML = shUI('check', 14) + ' Скопировано'; toastHub('<b>JSON скопирован без ключей</b> — секреты исключены из экспорта'); setTimeout(() => { if (button.isConnected) button.innerHTML = old; }, 1600); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(json).then(done, done); else done();
      } catch (err) { done(); }
      return;
    }
  }

  /* ────────────────────────────── click handler ────────────────────────────── */
  function handleClick(e) {
    if (!HUB.root) return;
    const target = e.target;
    const inHub = target.closest && (target.closest('#shOverlay') || target.closest('#shPalette') || target.closest('.sh-wrap'));
    if (!inHub) {
      if (HUB.ui.presetOpen && !target.closest('.sh-preset')) closePresetMenu();
      return;
    }
    if (target.id === 'shOverlay' || (target.classList && target.classList.contains('sh-overlay'))) { closeOverlay(); return; }
    if (target.id === 'shPalette') { closePalette(); return; }
    if (HUB.ui.presetOpen && !target.closest('.sh-preset')) closePresetMenu();

    const result = target.closest('[data-sh-result]');
    if (result) { openSearchResult(Number(result.dataset.shResult)); return; }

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
      const modalCat = target.closest('[data-sh-modal-cat]');
      if (modalCat) {
        const id = modalCat.dataset.shModalCat;
        const source = HUB.ui.modal;
        const d = HUB.ui.modalDraft;
        if (d && source) {
          if (source === 'geekjob') {
            const arr = String(d.search_tags || '').split(',').map(x => x.trim()).filter(Boolean);
            const i = arr.indexOf(id);
            if (i >= 0) arr.splice(i, 1); else arr.push(id);
            d.search_tags = arr.join(',');
          } else {
            const arr = d.specializations || [];
            const i = arr.indexOf(id);
            if (i >= 0) arr.splice(i, 1); else arr.push(id);
            d.specializations = arr;
          }
          refreshPlatformModalBody();
        }
        return;
      }
      const modalMulti = target.closest('[data-sh-modal-multi]');
      if (modalMulti) {
        const key = modalMulti.dataset.shModalMulti;
        const val = modalMulti.dataset.shValue;
        if (HUB.ui.modalDraft) {
          const arr = HUB.ui.modalDraft[key] || [];
          const i = arr.indexOf(val);
          if (i >= 0) arr.splice(i, 1); else arr.push(val);
          HUB.ui.modalDraft[key] = arr;
          refreshPlatformModalBody();
        }
        return;
      }
      const modalToggle = target.closest('[data-sh-modal-toggle]');
      if (modalToggle) {
        const key = modalToggle.dataset.shModalToggle;
        if (HUB.ui.modalDraft) {
          HUB.ui.modalDraft[key] = !HUB.ui.modalDraft[key];
          modalToggle.setAttribute('aria-checked', HUB.ui.modalDraft[key] ? 'true' : 'false');
        }
        return;
      }
      return;
    }

    /* preset/profile menu */
    const actionEl = target.closest('[data-sh-action]');
    const profileEl = target.closest('[data-sh-profile]');
    if (actionEl && (!profileEl || actionEl.closest('.sh-preset-row-actions') || actionEl.closest('.sh-preset-add'))) {
      handleAction(actionEl.dataset.shAction, actionEl, e); return;
    }
    if (profileEl) { applyProfileById(profileEl.dataset.shProfile); return; }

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
    if (t.closest && t.closest('#shOverlay')) {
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
      if (t.id === 'shPlatCatSearch') {
        const qv = t.value.trim().toLowerCase();
        qa('#shPlatCatList .sh-cat-item', HUB.root).forEach(btn => {
          btn.style.display = !qv || btn.textContent.toLowerCase().includes(qv) ? '' : 'none';
        });
      }
      if (t.matches('[data-sh-modal-field]')) {
        const key = t.dataset.shModalField;
        if (HUB.ui.modalDraft) HUB.ui.modalDraft[key] = t.value;
      }
      if (t.matches('[data-sh-modal-num]')) {
        const key = t.dataset.shModalNum;
        if (HUB.ui.modalDraft) HUB.ui.modalDraft[key] = t.value === '' ? 0 : Number(t.value);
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
      if (path === 'limits.job_min_score') {
        if (value > Number(l.job_suitability_score)) { value = Number(l.job_suitability_score); t.value = value; }
        l.job_min_score = value;
      } else if (path === 'limits.job_suitability_score') {
        if (value < Number(l.job_min_score)) { value = Number(l.job_min_score); t.value = value; }
        l.job_suitability_score = value;
      } else {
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
    if (t.closest && t.closest('#shOverlay')) {
      if (t.matches('[data-sh-draft-select]')) {
        const key = t.dataset.shDraftSelect;
        if (HUB.ui.drawerDraft) {
          HUB.ui.drawerDraft[key] = key === 'period' || key === 'sort' || key === 'salary' ? Number(t.value) : t.value;
        }
      }
      if (t.matches('[data-sh-modal-select]')) {
        const key = t.dataset.shModalSelect;
        if (HUB.ui.modalDraft) HUB.ui.modalDraft[key] = Number(t.value);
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
      if (HUB.live) {
        api('/api/settings', 'POST', { source: id, daily_application_limit: num })
          .then(async () => {
            HUB.status = await api('/api/status').catch(() => HUB.status);
            refreshDistributionRows();
            toastHub('<b>' + h(PLATFORM_LABEL[id]) + '</b> — свой лимит ' + num + ' в день');
          })
          .catch(err => { toastHub('<b>Лимит не сохранён</b> — ' + h(err.message || '')); scheduleResync(); });
      } else refreshDistributionRows();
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
      if (HUB.ui.presetOpen) { e.preventDefault(); closePresetMenu(); return; }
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
      const channels = (HUB.snap.telegram.channels || []).slice();
      if (channels.some(c => String(c).replace(/^@/, '').toLowerCase() === raw.toLowerCase())) {
        toastHub('Канал <b>@' + h(raw) + '</b> уже в списке');
        return;
      }
      channels.push(raw);
      const prev = HUB.snap.telegram.channels;
      HUB.snap.telegram.channels = channels;
      renderContent(false);
      if (HUB.live) {
        api('/api/settings/telegram', 'POST', { channels })
          .then(res => { HUB.snap.telegram = { ...HUB.snap.telegram, ...res }; toastHub('<b>@' + h(raw) + '</b> добавлен в парсинг'); renderContent(false); })
          .catch(err => { HUB.snap.telegram.channels = prev; renderContent(false); toastHub('<b>Канал не добавлен</b> — ' + h(err.message || '')); });
      } else toastHub('<b>@' + h(raw) + '</b> добавлен в парсинг');
      return;
    }
    if (kind === 'profile-create') {
      createProfileFromForm(form);
      return;
    }
    if (kind === 'profile-rename') {
      renameProfileFromForm(form);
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
      updateProfilesUI();
      return;
    }
    ensureSidebar();
    set.innerHTML = skeletonHtml();
    HUB.root = q('#shRoot', set);
    HUB.mounted = true;
    updateProfilesUI();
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
    closePresetMenu();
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
        requestAnimationFrame(() => { updateLens(); setSaveState(); updateTabsDOM(); updateProfilesUI(); });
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
      requestAnimationFrame(() => { updateLens(); setSaveState(); updateTabsDOM(); updateProfilesUI(); });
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
    window.addEventListener('resize', () => requestAnimationFrame(updateLens));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateLens).catch(() => {});
    const tabsEl = document.getElementById('tabs');
    if (tabsEl) {
      const tabsObs = new MutationObserver(() => {
        if (!q('.sh-side', tabsEl) || qa('.tab[data-act="forms"]', tabsEl).length > 1) { ensureSidebar(); updateProfilesUI(); }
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
      updateProfilesUI();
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
            updateProfilesUI();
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
      updateProfilesUI();
      requestAnimationFrame(updateLens);
    });
    window.CJSettingsHub = {
      refresh: () => refreshAll(false),
      resync: () => loadHubData(true).then(() => { if (HUB.root) { renderContent(false); updateTabsDOM(); updateProfilesUI(); } }),
      getSnapshot: () => HUB.snap,
      getState: () => HUB,
      isLive: () => HUB.live,
      getProfiles: () => HUB.profiles,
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
      saveDemoFiles,
      logoutPlatform,
      platformAccountLabel,
      isPlatformConnected,
      registerPaletteAction,
      refreshProfiles: () => {
        if (!HUB.live) HUB.profiles = demoProfilesPublic();
        updateProfilesUI();
      },
      replaceSnapshot: (snap) => {
        HUB.snap = clone(snap);
        HUB.ui.lastError = '';
        HUB.hhCounts = null;
        if (!HUB.live) saveDemoFiles();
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
