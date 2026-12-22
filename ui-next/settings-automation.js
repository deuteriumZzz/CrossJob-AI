'use strict';
/* CrossJob-AI · Settings Automation / Debug / Reliability layer.
   Подключается после settings-hub.js. Работает поверх существующего экрана
   настроек: не заменяет вёрстку и вкладки площадок, а добавляет слои
   автоматизации, Dry-Run, версии, здоровье, валидацию и изоляцию черновиков.
   В демо-режиме все сценарии работают локально (mock + localStorage), в live
   режиме синхронизируются с API /api/settings/* (с локальным fallback). */
(function () {
  if (window.__cjSettingsAutomation) return;
  window.__cjSettingsAutomation = true;

  var STORE_KEY = 'cj-settings-automation-v1';
  var REDUCE = false;
  try { REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* ignore */ }

  /* ────────────────────────────── constants ────────────────────────────── */
  var PLATFORMS = {
    headhunter: { label: 'hh.ru', tab: 'hh', icon: 'hh', short: 'hh.ru' },
    telegram: { label: 'Telegram', tab: 'telegram', icon: 'telegram', short: 'Telegram' },
    habr_career: { label: 'Хабр Карьера', tab: 'habr', icon: 'habr', short: 'Хабр' },
    linkedin: { label: 'LinkedIn', tab: 'linkedin', icon: 'linkedin', short: 'LinkedIn' },
    avito: { label: 'Авито', tab: 'avito', icon: 'avito', short: 'Авито' },
    geekjob: { label: 'GeekJob', tab: 'geekjob', icon: 'geekjob', short: 'GeekJob' },
    getmatch: { label: 'GetMatch', tab: 'getmatch', icon: 'getmatch', short: 'GetMatch' }
  };
  var TAB_TO_PLATFORM = { hh: 'headhunter', telegram: 'telegram', habr: 'habr_career', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };
  var PLATFORM_TO_TAB = { headhunter: 'hh', telegram: 'telegram', habr_career: 'habr', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };
  var PROVIDERS = [
    { id: 'gemini', label: 'Gemini', logo: 'brands/gemini.svg' },
    { id: 'claude', label: 'Anthropic', logo: 'brands/claude.svg' },
    { id: 'deepseek', label: 'DeepSeek', logo: 'brands/deepseek.svg' },
    { id: 'groq', label: 'Groq', logo: 'brands/groq.svg' },
    { id: 'openai', label: 'OpenAI', logo: 'brands/openai-white.svg' }
  ];
  var CONDITION_LABELS = {
    company_in_blacklist: 'компания в чёрном списке',
    match_score: 'оценка ИИ',
    salary: 'зарплата > медианы'
  };
  var ACTION_LABELS = {
    skip: 'Пропустить',
    priority_telegram_alert: 'Приоритетный алерт в Telegram',
    require_manual_review: 'На ручную проверку'
  };
  var TAB_LABELS = { general: 'Общие', hh: 'hh.ru', telegram: 'Telegram', habr: 'Хабр', linkedin: 'LinkedIn', avito: 'Авито', geekjob: 'GeekJob', getmatch: 'GetMatch' };
  var SOFT_WEIGHT_LABELS = {
    level: 'Уровень / опыт',
    employment: 'Занятость',
    format: 'Формат работы',
    salary: 'Зарплата',
    freshness: 'Свежесть'
  };
  var HARD_FILTER_LABELS = [
    ['keywords_positions', 'Должности и ключевые слова'],
    ['title_stop_words', 'Стоп-слова в названии'],
    ['company_blacklist', 'Компании-исключения'],
    ['rules_skip', 'Правила «Пропустить»'],
    ['cross_source_duplicates', 'Дубликаты площадок']
  ];
  var SOFT_FILTER_LABELS = [
    ['level', 'Уровень / опыт'],
    ['employment', 'Занятость'],
    ['format', 'Формат работы'],
    ['salary', 'Зарплата'],
    ['freshness', 'Свежесть']
  ];
  var STATUS_QUOTA_META = {
    invitation: { label: 'Приглашения', hint: 'офферы / интервью' },
    interview: { label: 'Интервью', hint: 'назначенные созвоны' },
    offer: { label: 'Офферы', hint: 'финальные предложения' },
    rejection: { label: 'Отказы', hint: 'негативные ответы' }
  };
  var PERIOD_LABELS = { day: 'день', week: 'неделя', month: 'месяц' };
  var TIMEZONES = [
    ['Europe/Moscow', 'Москва (UTC+3)'],
    ['Europe/Berlin', 'Берлин (UTC+1/2)'],
    ['Europe/London', 'Лондон (UTC+0/1)'],
    ['Asia/Almaty', 'Алматы (UTC+5)'],
    ['Asia/Tbilisi', 'Тбилиси (UTC+4)'],
    ['America/New_York', 'Нью-Йорк (UTC-5/4)'],
    ['UTC', 'UTC']
  ];
  var WINDOW_DAY_LABELS = { daily: 'Ежедневно', weekdays: 'Пн–Пт', weekends: 'Сб–Вс' };

  var ICONS = {
    grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M5 7h14M9.5 7V5h5v2M7.5 7l.9 12h7.2l.9-12"/>',
    up: '<path d="m6 14 6-6 6 6"/>',
    down: '<path d="m6 10 6 6 6-6"/>',
    arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.1 1.8"/>',
    shield: '<path d="M12 3.2 19 5.8v5.4c0 4.4-2.9 7.8-7 9.6-4.1-1.8-7-5.2-7-9.6V5.8Z"/><path d="m8.8 12 2.2 2.2 4.4-4.6"/>',
    play: '<path d="M8 5v14l11-7z"/>',
    pause: '<rect x="6.5" y="5" width="3.5" height="14" rx="1"/><rect x="14" y="5" width="3.5" height="14" rx="1"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    key: '<circle cx="8" cy="8.2" r="4.1"/><path d="m11.1 11.3 8.4 8.4m-3.2-3.2 2.4-2.4m-4.3.1 2.1-2.1"/>',
    copy: '<rect x="8" y="8" width="11" height="11" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>',
    alert: '<path d="M12 4 21 20H3Z"/><path d="M12 9.5v4.7M12 17h.01"/>',
    layers: '<path d="m12 3.5 8.5 4.4L12 12.3 3.5 7.9Z"/><path d="m4.5 11.5 7.5 3.9 7.5-3.9M4.5 15.5l7.5 3.9 7.5-3.9"/>',
    bolt: '<circle cx="12" cy="12" r="8.8"/><path d="m12.9 6.3-3.8 6.3h3.1l-.8 5.1 4.2-6.5h-3.2Z"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.6M4 4.5v4h4"/><path d="M12 8v4.2l2.8 1.7"/>',
    activity: '<path d="M3 12h4l2.2-6 3.8 12 2.4-6H21"/>',
    code: '<path d="M8.2 8.2 4.5 12l3.7 3.8M15.8 8.2 19.5 12l-3.7 3.8"/><path d="M13.6 5.5l-3.2 13"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    search: '<circle cx="11" cy="11" r="6.4"/><path d="m20 20-4.3-4.3"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2.4"/><path d="M8 10V7.6a4 4 0 0 1 8 0V10"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    calendar: '<rect x="3.5" y="4.6" width="17" height="15.9" rx="2.8"/><path d="M7.5 2.8v3.4M16.5 2.8v3.4M3.8 9.2h16.4"/>',
    sliders: '<path d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="10" cy="17" r="1.8"/>',
    filter: '<path d="M3.8 5h16.4l-6.2 7v5.2l-4 1.8V12Z"/>',
    mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.6"/><path d="m4.5 7 7.5 6 7.5-6"/>',
    gauge: '<path d="M4.2 17.2a8.8 8.8 0 1 1 15.6 0Z"/><path d="M12 13.5l3.8-3.8"/><circle cx="12" cy="13.5" r="1.3" fill="currentColor" stroke="none"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    logout: '<path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10"/><path d="m15 8 4 4-4 4M19 12H9"/>'
  };
  function icon(name, size) {
    var s = size || 15;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.bolt) + '</svg>';
  }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function qs(sel, scope) { return (scope || document).querySelector(sel); }
  function qsa(sel, scope) { return Array.prototype.slice.call((scope || document).querySelectorAll(sel)); }
  function hub() { return window.CJSettingsHub || null; }
  function snap() { var b = hub(); return b && b.getSnapshot ? b.getSnapshot() : null; }
  function live() { var b = hub(); return !!(b && b.isLive && b.isLive()); }
  function getPath(obj, path) {
    return String(path || '').split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function setPath(obj, path, value) {
    var parts = String(path || '').split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      var k = parts[i];
      if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = value;
  }
  function brand(key, size) {
    if (window.CJBrandIcon) {
      var html = window.CJBrandIcon(key, size || 16);
      if (html) return html;
    }
    return '';
  }
  function providerLogo(p, size) {
    return '<img src="' + esc(p.logo) + '" alt="" width="' + (size || 16) + '" height="' + (size || 16) + '" loading="lazy" decoding="async">';
  }
  function toast(html) {
    var b = hub();
    if (b && b.toast) { b.toast(html); return; }
    try {
      var t = qs('#shToast');
      if (!t) { t = document.createElement('div'); t.id = 'shToast'; t.className = 'sh-toast'; document.body.appendChild(t); }
      t.innerHTML = html; t.classList.add('show');
      setTimeout(function () { t.classList.remove('show'); }, 2600);
    } catch (e) { /* ignore */ }
  }
  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Math.abs(h);
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function monoNum(n) { return Number(n || 0).toLocaleString('ru-RU'); }
  function maskSecret(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    var clean = raw.replace(/^(•|\*|\.|…|\s)+/, '');
    var tail = clean.length >= 4 ? clean.slice(-4) : clean;
    return '••••••••' + tail;
  }
  function maskPreviewString(raw) {
    if (!raw) return '';
    var s = String(raw).replace(/^[•*\s]+/, '');
    if (!s) return '';
    if (s.indexOf('…') >= 0 || s.indexOf('...') >= 0) {
      var parts = s.split(/…|\.\.\./);
      var tail = (parts[parts.length - 1] || '').slice(-4);
      return '••••••••' + tail;
    }
    return '••••••••' + s.slice(-4);
  }

  /* ────────────────────────────── state ────────────────────────────── */
  function seedLogs() {
    var now = Date.now();
    return [
      { at: new Date(now - 17 * 60000).toISOString(), level: 'info', source: 'headhunter', text: 'Старт прогона: 4 запроса, фильтры и правила применены' },
      { at: new Date(now - 16 * 60000).toISOString(), level: 'ok', source: 'headhunter', text: 'Найдено 54 вакансии · +14 новых · 38 отсеяно · 2 пересечения' },
      { at: new Date(now - 14 * 60000).toISOString(), level: 'warn', source: 'habr_career', text: 'Таймаут ответа парсера (15000 мс) · вкладка изолирована, черновик сохранён' },
      { at: new Date(now - 13 * 60000).toISOString(), level: 'warn', source: 'headhunter', text: 'Автопауза: выросла капча — требуется ручная проверка' },
      { at: new Date(now - 12 * 60000).toISOString(), level: 'info', source: 'llm', text: 'LLM-скоринг: 14 вакансий · средняя задержка 184 мс/вакансия' },
      { at: new Date(now - 9 * 60000).toISOString(), level: 'err', source: 'llm', text: 'Автопауза: закончились лимиты/кредиты провайдера' },
      { at: new Date(now - 8 * 60000).toISOString(), level: 'info', source: 'telegram', text: 'Дедупликация: пересечения с hh.ru пропущены по приоритету площадок' },
      { at: new Date(now - 2 * 60000).toISOString(), level: 'ok', source: 'system', text: 'Версия настроек сохранена · история ограничена 10 снимками' }
    ];
  }
  function defaultRules() {
    return [
      { id: 'rule-blacklist', enabled: true, condition: { type: 'company_in_blacklist' }, action: 'skip' },
      { id: 'rule-score', enabled: true, condition: { type: 'match_score', operator: '>', value: 8.5 }, action: 'priority_telegram_alert' },
      { id: 'rule-salary', enabled: true, condition: { type: 'salary', operator: '>', value: 'median' }, action: 'require_manual_review' }
    ];
  }
  function defaultAutomationConfig() {
    return { retry_interval_min: 15, retry_interval_max: 120, proxy_url: '', proxy_enabled: false };
  }
  function defaultFilterPolicy() {
    return {
      hardFilters: ['keywords_positions', 'title_stop_words', 'company_blacklist', 'rules_skip', 'cross_source_duplicates'],
      softFilters: ['level', 'employment', 'format', 'salary', 'freshness'],
      softWeights: { level: 1.2, employment: 0.8, format: 0.8, salary: 1.0, freshness: 0.6 }
    };
  }
  function defaultResumes() {
    return [
      { id: 'resume_backend', name: 'Python Backend · основной', meta: 'Middle+ · FastAPI, Python', active: true },
      { id: 'resume_llm', name: 'Python AI/LLM', meta: 'Senior · LLM, RAG, агенты', active: true },
      { id: 'resume_en', name: 'Backend Engineer (EN)', meta: 'Remote / EU · английская версия', active: true },
      { id: 'resume_contract', name: 'Python Contractor / ИП', meta: 'Контракт · проектная работа', active: true }
    ];
  }
  function defaultLetterTemplates() {
    return [
      { id: 'tpl_short', name: 'Короткий отклик', style: 'neutral', text: 'Здравствуйте! Увидел вакансию и откликаюсь: Python/FastAPI, опыт коммерческой разработки. Буду рад обсудить задачи команды.' },
      { id: 'tpl_llm', name: 'AI/LLM · акцент на RAG', style: 'memorable', text: 'Здравствуйте! Делал LLM-пайплайны и RAG-поиск на Python. Люблю доводить идеи до продакшена — расскажу о релевантных кейсах.' },
      { id: 'tpl_fastapi', name: 'FastAPI · практический', style: 'neutral', text: 'Здравствуйте! Пишу сервисы на FastAPI и Python, покрываю тестами и слежу за производительностью. Готов подключиться к обсуждению.' },
      { id: 'tpl_en', name: 'English short', style: 'classic', text: 'Hi! I am a Python backend engineer with FastAPI and cloud experience. I would be glad to discuss how I can help your team.' }
    ];
  }
  function defaultBindings() {
    return [
      { id: 'bind-hh-python', platform: 'headhunter', query: 'Python-разработчик', resumeId: 'resume_backend', templateId: 'tpl_short' },
      { id: 'bind-hh-backend', platform: 'headhunter', query: 'Python backend developer', resumeId: 'resume_backend', templateId: 'tpl_short' },
      { id: 'bind-hh-llm', platform: 'headhunter', query: 'AI/ML backend engineer', resumeId: 'resume_llm', templateId: 'tpl_llm' },
      { id: 'bind-hh-fastapi', platform: 'headhunter', query: 'FastAPI', resumeId: 'resume_backend', templateId: 'tpl_fastapi' }
    ];
  }
  function defaultWindows() {
    return {
      timezone: 'Europe/Moscow',
      parse: { start: '07:30', end: '23:00', days: 'daily' },
      send: { start: '09:30', end: '20:00', days: 'weekdays' }
    };
  }
  function defaultQuotas() {
    return {
      invitation: { enabled: true, limit: 5, period: 'week', used: 2 },
      interview: { enabled: true, limit: 3, period: 'week', used: 1 },
      offer: { enabled: true, limit: 1, period: 'month', used: 0 },
      rejection: { enabled: true, limit: 12, period: 'week', used: 4 }
    };
  }
  function defaultBatching() {
    return { enabled: true, debounceMs: 650, maxWaitMs: 2000 };
  }
  function defaultHealth() {
    var now = Date.now();
    return {
      headhunter: { state: 'paused', reason: 'выросла капча — нужна ручная проверка', checkedAt: new Date(now - 13 * 60000).toISOString(), attempts: 0 },
      linkedin: { state: 'paused', reason: 'сменился статус сессии — требуется повторный вход', checkedAt: new Date(now - 21 * 60000).toISOString(), attempts: 0 },
      habr_career: { state: 'error', reason: 'таймаут ответа парсера (15 000 мс)', checkedAt: new Date(now - 14 * 60000).toISOString(), attempts: 0 },
      llm: { state: 'paused', reason: 'закончились лимиты/кредиты провайдера', checkedAt: new Date(now - 9 * 60000).toISOString(), attempts: 0 },
      telegram: { state: 'ok', checkedAt: new Date(now - 5 * 60000).toISOString(), attempts: 0 },
      avito: { state: 'ok', checkedAt: new Date(now - 5 * 60000).toISOString(), attempts: 0 },
      geekjob: { state: 'ok', checkedAt: new Date(now - 5 * 60000).toISOString(), attempts: 0 },
      getmatch: { state: 'ok', checkedAt: new Date(now - 5 * 60000).toISOString(), attempts: 0 }
    };
  }
  function defaultState() {
    return {
      v: 1,
      rules: defaultRules(),
      priority: ['headhunter', 'telegram', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'],
      automationConfig: defaultAutomationConfig(),
      automationDraft: null,
      filterPolicy: defaultFilterPolicy(),
      resumes: defaultResumes(),
      letterTemplates: defaultLetterTemplates(),
      bindings: defaultBindings(),
      windows: defaultWindows(),
      quotas: defaultQuotas(),
      batching: defaultBatching(),
      platformHealth: defaultHealth(),
      drafts: {},
      versions: [],
      profileStates: {},
      activeProfileId: '__default__',
      logs: seedLogs(),
      queue: { parsing: 12, scoring: 4, latency: 184, active: true },
      healthCheck: null,
      ui: {}
    };
  }
  var AUT = (function () {
    var base = defaultState();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      base.rules = Array.isArray(parsed.rules) && parsed.rules.length ? parsed.rules : base.rules;
      base.priority = normalizePriority(parsed.priority);
      if (parsed.automationConfig && typeof parsed.automationConfig === 'object') {
        base.automationConfig = Object.assign(base.automationConfig, parsed.automationConfig);
      }
      base.automationDraft = parsed.automationDraft || null;
      if (parsed.filterPolicy && typeof parsed.filterPolicy === 'object') {
        base.filterPolicy = Object.assign(defaultFilterPolicy(), parsed.filterPolicy);
        base.filterPolicy.softWeights = Object.assign(defaultFilterPolicy().softWeights, parsed.filterPolicy.softWeights || {});
      }
      if (Array.isArray(parsed.resumes) && parsed.resumes.length) base.resumes = parsed.resumes;
      if (Array.isArray(parsed.letterTemplates) && parsed.letterTemplates.length) base.letterTemplates = parsed.letterTemplates;
      if (Array.isArray(parsed.bindings)) base.bindings = parsed.bindings;
      if (parsed.windows && typeof parsed.windows === 'object') {
        base.windows = Object.assign(defaultWindows(), parsed.windows);
        base.windows.parse = Object.assign(defaultWindows().parse, parsed.windows.parse || {});
        base.windows.send = Object.assign(defaultWindows().send, parsed.windows.send || {});
      }
      if (parsed.quotas && typeof parsed.quotas === 'object') {
        base.quotas = Object.assign(defaultQuotas(), parsed.quotas);
        Object.keys(defaultQuotas()).forEach(function (k) {
          if (parsed.quotas[k]) base.quotas[k] = Object.assign(defaultQuotas()[k], parsed.quotas[k]);
        });
      }
      if (parsed.batching && typeof parsed.batching === 'object') base.batching = Object.assign(defaultBatching(), parsed.batching);
      if (parsed.platformHealth && typeof parsed.platformHealth === 'object') {
        Object.keys(base.platformHealth).forEach(function (k) {
          if (parsed.platformHealth[k]) base.platformHealth[k] = Object.assign(base.platformHealth[k], parsed.platformHealth[k]);
        });
        Object.keys(parsed.platformHealth).forEach(function (k) { if (!base.platformHealth[k]) base.platformHealth[k] = parsed.platformHealth[k]; });
      }
      base.drafts = parsed.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : {};
      base.versions = Array.isArray(parsed.versions) ? parsed.versions : [];
      base.profileStates = parsed.profileStates && typeof parsed.profileStates === 'object' ? parsed.profileStates : {};
      base.activeProfileId = parsed.activeProfileId || '__default__';
      base.logs = Array.isArray(parsed.logs) && parsed.logs.length ? parsed.logs : base.logs;
      if (parsed.queue && typeof parsed.queue === 'object') base.queue = Object.assign(base.queue, parsed.queue);
      base.healthCheck = parsed.healthCheck || null;
      return base;
    } catch (e) { return base; }
  })();
  function normalizePriority(list) {
    var all = Object.keys(PLATFORMS);
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (id) { if (all.indexOf(id) >= 0 && out.indexOf(id) < 0) out.push(id); });
    all.forEach(function (id) { if (out.indexOf(id) < 0) out.push(id); });
    return out;
  }
  var saveTimer = 0;
  function saveState(immediate) {
    clearTimeout(saveTimer);
    var write = function () {
      try {
        var copy = Object.assign({}, AUT);
        delete copy.healthCheckMeta;
        localStorage.setItem(STORE_KEY, JSON.stringify(copy));
      } catch (e) { /* ignore quota */ }
    };
    if (immediate) write(); else saveTimer = setTimeout(write, 120);
  }
  function autCfg() {
    return AUT.automationDraft || AUT.automationConfig || defaultAutomationConfig();
  }

  /* ────────────────────────────── masking / export ────────────────────────────── */
  var SECRET_KEY_RX = /(^|_)(api_?key|apikey|api_?hash|token|tokens|secret|secrets|password|passwd|session|cookie|cookies)(_?previews?)?$/i;
  function sanitizeDeep(value, includeSecrets) {
    if (includeSecrets) return value;
    if (Array.isArray(value)) return value.map(function (v) { return sanitizeDeep(v, false); });
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (k) {
        if (SECRET_KEY_RX.test(k)) return;
        out[k] = sanitizeDeep(value[k], false);
      });
      return out;
    }
    return value;
  }
  function sanitizeJson(snapObj, includeSecrets) {
    var s = snapObj || snap() || {};
    if (includeSecrets) return JSON.stringify(s, null, 2);
    var clean = clone(sanitizeDeep(s, false));
    if (clean.llm && clean.llm.api_key_previews) delete clean.llm.api_key_previews;
    if (clean.llm) { delete clean.llm.api_key; delete clean.llm.api_keys; delete clean.llm.api_key_preview; }
    return JSON.stringify(clean, null, 2);
  }
  function redactText(text) {
    return String(text == null ? '' : text)
      .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, function (m) { return '••••' + m.slice(-4); })
      .replace(/\b\d{8,10}:[A-Za-z0-9_-]{25,}\b/g, function (m) { return '••••' + m.slice(-4); })
      .replace(/\b(?:ghp|gho|glpat|xox[baprs])_[A-Za-z0-9_-]{10,}\b/g, function (m) { return '••••' + m.slice(-4); })
      .replace(/((?:api[_-]?key|token|password|secret|api[_-]?hash)\s*[:=]\s*)([^\s"',}]+)/gi, function (_, p, v) {
        return p + (String(v).length > 4 ? '••••' + String(v).slice(-4) : '••••');
      });
  }

  /* ────────────────────────────── vacancy pool / diff / dry-run ────────────────────────────── */
  function median(nums) {
    var a = nums.filter(function (n) { return Number(n) > 0; }).sort(function (x, y) { return x - y; });
    if (!a.length) return 0;
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
  }
  function positionTokens(positions) {
    var raw = (Array.isArray(positions) ? positions : []).join(' ').toLowerCase();
    var generic = ['developer', 'engineer', 'backend', 'frontend', 'senior', 'junior', 'middle', 'lead', 'staff', 'principal', 'разработчик', 'программист', 'инженер', 'бэкенд'];
    var tokens = raw.split(/[^a-zа-яё0-9+#]+/i).map(function (x) { return x.trim(); }).filter(function (x) { return x && x.length >= 3; });
    var distinctive = tokens.filter(function (x) { return generic.indexOf(x) < 0; });
    return distinctive.length ? distinctive : tokens;
  }
  function matchesPositions(title, positions) {
    var arr = Array.isArray(positions) ? positions.filter(Boolean) : [];
    if (!arr.length) return true;
    var tokens = positionTokens(arr);
    if (!tokens.length) return true;
    var low = String(title || '').toLowerCase();
    return tokens.some(function (t) { return low.indexOf(t) >= 0; });
  }
  function findStopWord(title, stopWords) {
    var low = String(title || '').toLowerCase();
    var list = Array.isArray(stopWords) ? stopWords : [];
    for (var i = 0; i < list.length; i++) {
      var w = String(list[i] || '').trim().toLowerCase();
      if (w && low.indexOf(w) >= 0) return list[i];
    }
    return '';
  }
  function findBlacklist(company, blacklist) {
    var low = String(company || '').toLowerCase();
    var list = Array.isArray(blacklist) ? blacklist : [];
    for (var i = 0; i < list.length; i++) {
      var w = String(list[i] || '').trim().toLowerCase();
      if (w && low.indexOf(w) >= 0) return list[i];
    }
    return '';
  }
  function buildPool() {
    var pool = [];
    var seq = 1;
    var add = function (o) {
      var base = { id: seq++, source: 'headhunter', level: 'middle', employment: 'full', format: 'remote', ageDays: 1, salary: 220000, score: 8.2, overlap: false, kind: 'clean' };
      pool.push(Object.assign(base, o));
      return pool[pool.length - 1];
    };
    var sources = ['headhunter', 'telegram', 'habr_career', 'linkedin', 'avito', 'telegram'];
    var mismatch = ['1С-разработчик', 'PHP Developer', 'Java Backend Developer', 'Frontend React Developer', 'DevOps Engineer', 'Аналитик данных'];
    mismatch.forEach(function (t, i) {
      add({ title: t, company: 'Тестовая Компания ' + (i + 1), salary: 150000 + i * 10000, score: 7.8, source: sources[i % 6], level: 'middle', ageDays: 2 + i % 3, kind: 'mismatch' });
    });
    var cleanTitles = [
      'Python Developer', 'Senior Python Backend', 'Python FastAPI Backend Engineer', 'Python AI Engineer',
      'Python LLM Backend Engineer', 'Python Platform Engineer', 'Backend Python / FastAPI', 'Python Data Engineer',
      'Python Microservices Developer', 'AI/LLM Python Engineer', 'Python Team Lead', 'Backend Engineer (Python)',
      'Python Software Engineer', 'ML Engineer Python'
    ];
    var cleanCompanies = ['Яндекс', 'VK Tech', 'Ozon Tech', 'Т-Банк', 'Сбер Тех', 'Авито Tech', 'Wildberries', 'Positive Technologies', 'Kaspersky', 'МТС Digital', 'X5 Tech', 'Райффайзен', 'Selectel', 'Лаборатория Касперского'];
    var cleanSalaries = [240000, 310000, 280000, 330000, 350000, 260000, 290000, 250000, 230000, 340000, 380000, 270000, 210000, 300000];
    var cleanScores = [8.1, 8.9, 8.4, 9.2, 8.7, 8.0, 8.5, 7.8, 8.3, 9.4, 8.8, 8.2, 7.7, 8.6];
    cleanTitles.forEach(function (t, i) {
      add({
        title: t, company: cleanCompanies[i], salary: cleanSalaries[i], score: cleanScores[i],
        source: i < 4 ? 'headhunter' : sources[(i + 1) % 6], level: i % 3 === 0 ? 'senior' : 'middle', ageDays: i % 3, kind: 'clean'
      });
    });
    add({ title: 'Python Backend Engineer', company: 'Яндекс', salary: 320000, score: 9.1, source: 'headhunter', level: 'senior', ageDays: 0, overlap: true, kind: 'clean' });
    add({ title: 'Senior Python Developer', company: 'VK Tech', salary: 300000, score: 8.9, source: 'telegram', level: 'senior', ageDays: 1, overlap: true, kind: 'clean' });
    for (var i = 0; i < 6; i++) {
      add({ title: 'Python Developer — служба по контракту ' + (i + 1), company: 'ОборонТех ' + (i + 1), salary: 280000, score: 8.8, source: sources[i % 6], kind: 'stop' });
    }
    for (var b = 0; b < 6; b++) {
      add({ title: ['Python Developer', 'Backend Python Engineer', 'Senior Python Developer'][b % 3] + ' Crossover', company: 'Crossover', salary: 260000, score: 8.6, source: sources[b % 6], kind: 'blacklist' });
    }
    for (var l = 0; l < 10; l++) {
      add({ title: cleanTitles[l % cleanTitles.length] + ' #' + (l + 1), company: 'Компания ' + (l + 1), salary: 120000 + l * 12000, score: 4.2 + l * 0.28, source: sources[(l + 1) % 6], ageDays: 2 + l % 4, kind: 'score' });
    }
    for (var j = 0; j < 6; j++) {
      add({ title: 'Junior Python Developer ' + (j + 1), company: 'Стартап ' + (j + 1), salary: 90000 + j * 5000, score: 7.9, source: sources[(j + 2) % 6], level: 'junior', kind: 'junior' });
    }
    ['linkedin', 'habr_career', 'avito', 'telegram'].forEach(function (src, k) {
      add({
        title: cleanTitles[k], company: cleanCompanies[k], salary: cleanSalaries[k], score: cleanScores[k],
        source: src, level: k % 3 === 0 ? 'senior' : 'middle', ageDays: k % 3, kind: 'duplicate'
      });
    });
    return pool;
  }
  var POOL = buildPool();
  function priorityIndex(source) {
    var i = AUT.priority.indexOf(source);
    return i < 0 ? 99 : i;
  }
  function softWeightsOf(cfg) {
    var fp = (cfg && cfg.filterPolicy) || AUT.filterPolicy || defaultFilterPolicy();
    return Object.assign(defaultFilterPolicy().softWeights, fp.softWeights || {});
  }
  function quotaHolds() {
    var qs = AUT.quotas || defaultQuotas();
    var out = [];
    Object.keys(STATUS_QUOTA_META).forEach(function (k) {
      var q = qs[k];
      if (q && q.enabled && Number(q.used) >= Number(q.limit)) {
        out.push({ key: k, label: STATUS_QUOTA_META[k].label, used: Number(q.used), limit: Number(q.limit), period: q.period });
      }
    });
    return out;
  }
  function resolveBinding(platform, query, cfg) {
    var c = cfg || AUT;
    var bindings = Array.isArray(c.bindings) ? c.bindings : AUT.bindings || [];
    var resumes = Array.isArray(c.resumes) ? c.resumes : AUT.resumes || [];
    var templates = Array.isArray(c.letterTemplates) ? c.letterTemplates : AUT.letterTemplates || [];
    if (!bindings.length) return null;
    var lowQ = String(query || '').trim().toLowerCase();
    var row = bindings.find(function (b) { return b.platform === platform && String(b.query || '').trim().toLowerCase() === lowQ; });
    if (!row) {
      var patterns = [];
      if (/(^|[^a-z])llm([^a-z]|$)/.test(lowQ)) patterns.push('llm');
      if (/(^|[^a-z])(ai|ml)([^a-z]|$)/.test(lowQ) || lowQ.indexOf('ai/') >= 0 || lowQ.indexOf('ml/') >= 0) { patterns.push('ai'); patterns.push('ml'); }
      if (lowQ.indexOf('fastapi') >= 0) patterns.push('fastapi');
      for (var pi = 0; pi < patterns.length && !row; pi++) {
        var prefer = patterns[pi];
        row = bindings.find(function (b) { return b.platform === platform && String(b.query || '').toLowerCase().indexOf(prefer) >= 0; });
        if (!row) row = bindings.find(function (b) { return String(b.query || '').toLowerCase().indexOf(prefer) >= 0; });
      }
    }
    if (!row) row = bindings.find(function (b) { return b.platform === platform && lowQ.indexOf(String(b.query || '').trim().toLowerCase()) >= 0; });
    if (!row) row = bindings.find(function (b) { return b.platform === platform; });
    if (!row) row = bindings[0];
    var resume = resumes.find(function (r) { return r.id === row.resumeId; });
    var template = templates.find(function (t) { return t.id === row.templateId; });
    return {
      bindingId: row.id,
      resumeId: row.resumeId || '',
      resumeName: resume ? resume.name : (row.resumeId || '—'),
      templateId: row.templateId || '',
      templateName: template ? template.name : (row.templateId || '—')
    };
  }
  function evaluatePool(items, snapObj, aut) {
    var s = snapObj || snap() || {};
    var search = s.search || {};
    var limits = s.limits || {};
    var platform = s.platform || {};
    var cfg = aut || AUT;
    var minScore = Number(limits.job_min_score != null ? limits.job_min_score : 7);
    var hhParams = (s.hh && s.hh.schedule && s.hh.schedule.params) || {};
    var onlySalary = !!(search.only_with_salary || hhParams.only_with_salary);
    var stopWords = search.title_blacklist || [];
    var companyBlacklist = search.company_blacklist || [];
    var levels = Array.isArray(search.levels) ? search.levels : [];
    var positions = Array.isArray(search.positions) ? search.positions : [];
    var employmentTypes = Array.isArray(search.employment_types) ? search.employment_types : [];
    var selectedFormats = ['remote', 'hybrid', 'onsite'].filter(function (f) { return !!search[f]; });
    var freshnessDays = Number(search.posted_within_days || 0);
    var weights = softWeightsOf(cfg);
    var med = median(POOL.map(function (x) { return x.salary; }));
    var rules = (cfg.rules || []).filter(function (r) { return r && r.enabled; });
    var holds = quotaHolds();
    var quotaText = holds.map(function (h) { return h.label + ': ' + h.used + '/' + h.limit; }).join('; ');
    var reasonMap = {};
    var passed = [];
    var rejected = [];
    var candidates = [];
    var softAffected = 0;
    var addReason = function (item, key, label) {
      if (!reasonMap[key]) reasonMap[key] = { key: key, label: label, count: 0, samples: [] };
      reasonMap[key].count++;
      if (reasonMap[key].samples.length < 3) reasonMap[key].samples.push({ title: item.title, company: item.company, source: item.source });
    };
    var step = function (trace, stage, kind, status, label, detail, delta) {
      trace.push({ stage: stage, kind: kind, status: status, label: label, detail: detail || '', delta: delta == null ? 0 : delta });
    };
    var evaluateOne = function (item) {
      var why = [];
      var notes = [];
      var trace = [];
      var baseScore = Number(item.score || 0);
      var finalScore = baseScore;
      step(trace, 'base', 'base', 'info', 'Базовый Match Score', 'Оценка ИИ: ' + baseScore.toFixed(1) + ' / 10', 0);
      var fail = function (key, label, stage, kind) {
        why.push({ key: key, label: label });
        step(trace, stage, kind || 'hard', 'fail', label, '', 0);
      };
      // Hard-фильтры: жёсткий отсев.
      if (positions.length) {
        if (!matchesPositions(item.title, positions)) {
          fail('keywords', 'Не по ключевым словам должности', 'keywords');
        } else {
          step(trace, 'keywords', 'hard', 'pass', 'Ключевые слова', 'Должность совпала с запросом', 0);
        }
      }
      var stopHit = findStopWord(item.title, stopWords);
      if (stopHit) fail('stop', 'Стоп-слово в названии: «' + stopHit + '»', 'stop_words');
      else if (stopWords.length) step(trace, 'stop_words', 'hard', 'pass', 'Стоп-слова', 'Не найдены в названии', 0);
      var companyHit = findBlacklist(item.company, companyBlacklist);
      if (companyHit) fail('blacklist', 'Компания в чёрном списке: ' + companyHit, 'company_blacklist');
      else if (companyBlacklist.length) step(trace, 'company_blacklist', 'hard', 'pass', 'Компании-исключения', 'Компания не в списке', 0);
      if (why.length) {
        return { why: why, notes: notes, trace: trace, baseScore: baseScore, finalScore: finalScore, softDelta: 0, softKeys: [], decision: 'reject', decisionReason: why[0].label };
      }
      // Soft-фильтры: влияют на Match Score, а не отсеивают сразу.
      var soft = [];
      if (levels.length && item.level && levels.indexOf(item.level) < 0) {
        soft.push({ key: 'level', label: 'Уровень «' + item.level + '» не в списке', delta: -Number(weights.level || 0) });
      }
      if (employmentTypes.length && item.employment && employmentTypes.indexOf(item.employment) < 0) {
        soft.push({ key: 'employment', label: 'Занятость «' + item.employment + '» не выбрана', delta: -Number(weights.employment || 0) });
      }
      if (selectedFormats.length && item.format && selectedFormats.indexOf(item.format) < 0) {
        soft.push({ key: 'format', label: 'Формат «' + item.format + '» не выбран', delta: -Number(weights.format || 0) });
      }
      if (onlySalary && !(Number(item.salary) > 0)) {
        soft.push({ key: 'salary', label: 'Нет зарплаты (только с вилкой)', delta: -Number(weights.salary || 0) });
      }
      var platRow = platform[item.source === 'headhunter' ? 'headhunter' : item.source] || {};
      var pMin = Number(platRow.salary_min != null ? platRow.salary_min : (platRow.min_salary != null ? platRow.min_salary : (platRow.salary != null ? platRow.salary : 0)));
      var pMax = Number(platRow.salary_max != null ? platRow.salary_max : 0);
      if (pMin > 0 && Number(item.salary) < pMin) {
        soft.push({ key: 'salary', label: 'Зарплата ниже минимума площадки (' + monoNum(pMin) + ' ₽)', delta: -Number(weights.salary || 0) });
      }
      if (pMax > 0 && Number(item.salary) > pMax) {
        soft.push({ key: 'salary', label: 'Зарплата выше максимума площадки (' + monoNum(pMax) + ' ₽)', delta: -Number(weights.salary || 0) * 0.75 });
      }
      if (Number(hhParams.salary) > 0 && Number(item.salary) < Number(hhParams.salary)) {
        soft.push({ key: 'salary', label: 'Зарплата ниже желаемой по hh (' + monoNum(hhParams.salary) + ' ₽)', delta: -Number(weights.salary || 0) });
      }
      if (freshnessDays > 0 && Number(item.ageDays || 0) > freshnessDays) {
        soft.push({ key: 'freshness', label: 'Свежесть: ' + item.ageDays + ' дн. > ' + freshnessDays + ' дн.', delta: -Number(weights.freshness || 0) });
      }
      soft.forEach(function (adj) {
        finalScore = Math.round((finalScore + adj.delta) * 100) / 100;
        step(trace, 'soft', 'soft', 'adjust', 'Soft: ' + adj.label, 'Match Score ' + (adj.delta >= 0 ? '+' : '') + adj.delta.toFixed(1), adj.delta);
      });
      finalScore = Math.max(0, Math.min(10, finalScore));
      if (!soft.length && (selectedFormats.length || levels.length || employmentTypes.length || freshnessDays || onlySalary)) {
        step(trace, 'soft', 'soft', 'pass', 'Soft-фильтры', 'Совпадение по уровню, занятости, формату и зарплате', 0);
      }
      // Правила: skip — жёсткий отсев, остальные — пометки/приоритет.
      rules.forEach(function (r) {
        var c = r.condition || {};
        var hit = false;
        if (c.type === 'company_in_blacklist') hit = !!findBlacklist(item.company, companyBlacklist);
        else if (c.type === 'match_score') hit = Number(finalScore) > Number(c.value != null ? c.value : 8);
        else if (c.type === 'salary') hit = med > 0 && Number(item.salary) > med;
        if (!hit) return;
        if (r.action === 'skip') {
          var label = 'Правило → пропуск (' + (c.type === 'salary' ? 'зарплата > медианы' : c.type === 'match_score' ? 'оценка ИИ > ' + (c.value != null ? c.value : 8) : 'компания в чёрном списке') + ')';
          why.push({ key: 'rule', label: label });
          step(trace, 'rule_skip', 'rule', 'fail', label, '', 0);
        } else if (r.action === 'priority_telegram_alert') {
          notes.push('Приоритетный алерт в Telegram');
          step(trace, 'rule', 'rule', 'adjust', 'Правило: приоритетный алерт', 'Вакансия попадёт в приоритетный алерт Telegram', 0);
        } else {
          notes.push('На ручной проверке');
          step(trace, 'rule', 'rule', 'adjust', 'Правило: ручной разбор', 'Отклик требует подтверждения', 0);
        }
      });
      if (!why.length && Number(finalScore) < minScore) {
        var dominant = null;
        soft.forEach(function (a) { if (!dominant || a.delta < dominant.delta) dominant = a; });
        if (baseScore < minScore) {
          fail('score', 'Match Score ' + finalScore.toFixed(1) + ' < порога ' + minScore.toFixed(1), 'threshold', 'score');
        } else {
          var key = dominant ? dominant.key : 'score';
          fail(key, 'Match Score ' + finalScore.toFixed(1) + ' < ' + minScore.toFixed(1) + ' · soft: ' + (dominant ? dominant.label : 'Soft-фильтры'), 'threshold', 'score');
        }
      }
      if (!why.length) {
        step(trace, 'threshold', 'score', 'pass', 'Match Score ' + finalScore.toFixed(1) + ' ≥ ' + minScore.toFixed(1), soft.length ? 'Soft изменил оценку на ' + (finalScore - baseScore >= 0 ? '+' : '') + (finalScore - baseScore).toFixed(1) : 'Порог пройден', Number((finalScore - baseScore).toFixed(2)));
      }
      if (!why.length) {
        if (holds.length) {
          notes.push('Квота достигнута — отправка на паузе (' + quotaText + ')');
          step(trace, 'quota', 'quota', 'hold', 'Квоты по статусам ответа', 'Достигнут лимит: ' + quotaText, 0);
        } else {
          step(trace, 'quota', 'quota', 'pass', 'Квоты по статусам ответа', 'В пределах лимитов', 0);
        }
      }
      return {
        why: why, notes: notes, trace: trace,
        baseScore: baseScore, finalScore: finalScore,
        softDelta: Number((finalScore - baseScore).toFixed(2)),
        softKeys: soft.map(function (x) { return x.key; }),
        decision: why.length ? 'reject' : 'pass',
        decisionReason: why.length ? why[0].label : ''
      };
    };
    items.forEach(function (item) {
      var res = evaluateOne(item);
      if (res.softDelta < 0) softAffected++;
      var copy = Object.assign({}, item, {
        baseScore: res.baseScore, finalScore: res.finalScore, softDelta: res.softDelta, softKeys: res.softKeys,
        trace: res.trace, decision: res.decision, decisionReason: res.decisionReason, notes: res.notes,
        reasons: res.why.map(function (w) { return w.label; }),
        reasonKeys: res.why.map(function (w) { return w.key; })
      });
      if (res.why.length) {
        rejected.push(copy);
        addReason(item, res.why[0].key, res.why[0].label);
      } else {
        candidates.push(copy);
      }
    });
    candidates.sort(function (a, b) {
      var d = priorityIndex(a.source) - priorityIndex(b.source);
      return d !== 0 ? d : a.id - b.id;
    });
    var seen = {};
    candidates.forEach(function (item) {
      var key = String(item.title).toLowerCase().replace(/\s+/g, ' ').trim() + '|' + String(item.company).toLowerCase().trim();
      if (seen[key]) {
        var first = seen[key];
        var label = 'Дубликат: уже найдена на ' + (PLATFORMS[first.source] ? PLATFORMS[first.source].label : first.source);
        var copy = Object.assign({}, item, {
          reasons: [label], reasonKeys: ['duplicate'], duplicateOf: first.id,
          decision: 'reject', decisionReason: label,
          trace: (item.trace || []).concat([{ stage: 'dedup', kind: 'dedup', status: 'fail', label: 'Дедупликация площадок', detail: label, delta: 0 }])
        });
        rejected.push(copy);
        addReason(item, 'duplicate', 'Дубликат на другой площадке');
      } else {
        seen[key] = item;
        var trace = (item.trace || []).concat([{ stage: 'dedup', kind: 'dedup', status: 'pass', label: 'Дедупликация площадок', detail: 'Вакансия уникальна среди кандидатов', delta: 0 }]);
        var binding = resolveBinding(item.source, item.title, cfg);
        if (binding && (binding.resumeId || binding.templateId)) {
          trace.push({ stage: 'binding', kind: 'binding', status: 'info', label: 'Связка резюме и письма', detail: 'Резюме: ' + binding.resumeName + ' · Шаблон: ' + binding.templateName, delta: 0 });
          item.binding = binding;
        }
        item.trace = trace;
        passed.push(item);
      }
    });
    return { passed: passed, rejected: rejected, reasonMap: reasonMap, medianSalary: med, quotaHolds: holds, softAffected: softAffected };
  }
  function normalizeDryRunItem(v) {
    if (!v) return v;
    var binding = v.binding ? {
      bindingId: v.binding.bindingId || v.binding.binding_id || '',
      resumeId: v.binding.resumeId || v.binding.resume_id || '',
      resumeName: v.binding.resumeName || v.binding.resume_name || '',
      templateId: v.binding.templateId || v.binding.template_id || '',
      templateName: v.binding.templateName || v.binding.template_name || ''
    } : null;
    return Object.assign({}, v, {
      baseScore: v.baseScore != null ? v.baseScore : (v.base_score != null ? v.base_score : Number(v.score || 0)),
      finalScore: v.finalScore != null ? v.finalScore : (v.final_score != null ? v.final_score : Number(v.score || 0)),
      softDelta: v.softDelta != null ? v.softDelta : (v.soft_delta != null ? v.soft_delta : 0),
      decision: v.decision || (v.reasons && v.reasons.length ? 'reject' : 'pass'),
      decisionReason: v.decisionReason || v.decision_reason || ((v.reasons && v.reasons[0]) || ''),
      trace: Array.isArray(v.trace) ? v.trace : [],
      binding: binding,
      notes: Array.isArray(v.notes) ? v.notes : [],
      reasons: Array.isArray(v.reasons) ? v.reasons : []
    });
  }
  function computeDiff() {
    var res = evaluatePool(POOL, snap(), AUT);
    var overlap = res.passed.filter(function (x) { return x.overlap; }).length;
    var newCount = res.passed.length - overlap;
    var reasons = Object.keys(res.reasonMap).map(function (k) { return res.reasonMap[k]; }).sort(function (a, b) { return b.count - a.count; });
    return {
      total: POOL.length,
      newCount: newCount,
      filteredCount: res.rejected.length,
      overlapCount: overlap,
      reasons: reasons,
      passedCount: res.passed.length,
      quotaHolds: res.quotaHolds || [],
      softAffected: res.softAffected || 0
    };
  }
  function computeDryRunLocal(limit) {
    var slice = POOL.slice(-(limit || 50));
    var res = evaluatePool(slice, snap(), AUT);
    return {
      total: slice.length,
      passed: res.passed.map(function (x) { return Object.assign({}, x, { overlap: !!x.overlap }); }),
      rejected: res.rejected,
      overlap: res.passed.filter(function (x) { return x.overlap; }).length,
      medianSalary: res.medianSalary,
      quotaHolds: res.quotaHolds || [],
      ranAt: new Date().toISOString()
    };
  }

  /* ────────────────────────────── validation ────────────────────────────── */
  function validProxyUrl(raw) {
    var v = String(raw || '').trim();
    if (!v) return true;
    if (/\s/.test(v)) return false;
    return /^(https?|socks5?|socks4):\/\/[^\/\s]+(?::\d{1,5})?(\/.*)?$/i.test(v) && !/^[a-z0-9]+:\/\/:\d/.test(v);
  }
  function sectionKeyForPath(path) {
    var parts = String(path || '').split('.');
    if (parts[0] === 'platform' && parts[1]) return 'platform.' + parts[1];
    return parts[0] || 'misc';
  }
  function collectIssues() {
    var s = snap();
    if (!s) return [];
    var issues = [];
    var cfg = autCfg();
    var platform = s.platform || {};
    Object.keys(platform).forEach(function (site) {
      var row = platform[site] || {};
      var min = Number(row.salary_min != null ? row.salary_min : (row.min_salary != null ? row.min_salary : NaN));
      var max = Number(row.salary_max != null ? row.salary_max : NaN);
      if (isFinite(min) && isFinite(max) && min > 0 && max > 0 && min > max) {
        issues.push({
          code: 'salary_range', path: 'platform.' + site + '.salary_max', field: 'platform.' + site + '.salary_max',
          section: 'platform.' + site, message: 'Зарплата «от» (' + monoNum(min) + ' ₽) не может быть больше «до» (' + monoNum(max) + ' ₽)'
        });
      }
    });
    var l = s.limits || {};
    if (Number(l.job_min_score) > Number(l.job_suitability_score)) {
      issues.push({
        code: 'score_range', path: 'limits.job_min_score', field: 'limits.job_min_score', section: 'limits',
        message: 'Минимальный балл ИИ не может быть выше балла уверенного совпадения'
      });
    }
    var tg = s.telegram || {};
    if (Number(tg.message_delay_min_seconds) > Number(tg.message_delay_max_seconds)) {
      issues.push({
        code: 'delay_range', path: 'telegram.message_delay_max_seconds', field: 'telegram.message_delay_max_seconds', section: 'telegram',
        message: 'Максимальная пауза меньше минимальной'
      });
    }
    var rminRaw = cfg.retry_interval_min;
    var rmaxRaw = cfg.retry_interval_max;
    var rmin = Number(rminRaw);
    var rmax = Number(rmaxRaw);
    var emptyMin = rminRaw === '' || rminRaw == null || !isFinite(rmin) || rmin <= 0;
    var emptyMax = rmaxRaw === '' || rmaxRaw == null || !isFinite(rmax) || rmax <= 0;
    if (emptyMin || emptyMax) {
      issues.push({
        code: 'retry_interval_empty', path: 'retry_min', field: 'retry_min', section: 'automation',
        message: 'Пустой интервал ретраев — укажите минимум и максимум в секундах'
      });
    } else if (rmax < rmin) {
      issues.push({
        code: 'retry_interval_order', path: 'retry_max', field: 'retry_max', section: 'automation',
        message: 'Максимум ретраев (' + rmax + ' с) меньше минимума (' + rmin + ' с)'
      });
    }
    var proxy = String(cfg.proxy_url || '').trim();
    if (proxy && !validProxyUrl(proxy)) {
      issues.push({
        code: 'proxy_url_invalid', path: 'proxy_url', field: 'proxy_url', section: 'automation',
        message: 'Некорректный URL прокси — ожидается http://, https:// или socks5://host:port'
      });
    }
    var win = AUT.windows || defaultWindows();
    var timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    ['parse', 'send'].forEach(function (kind) {
      var w = win[kind] || {};
      if (!timeRe.test(String(w.start || '')) || !timeRe.test(String(w.end || ''))) {
        issues.push({
          code: 'window_time', path: 'window_' + kind, field: 'window_' + kind, section: 'automation',
          message: (kind === 'parse' ? 'Окно фонового парсинга' : 'Окно отправки откликов') + ': время в формате HH:MM'
        });
      } else if (w.start === w.end) {
        issues.push({
          code: 'window_time', path: 'window_' + kind, field: 'window_' + kind, section: 'automation',
          message: (kind === 'parse' ? 'Окно фонового парсинга' : 'Окно отправки откликов') + ': начало и конец не могут совпадать'
        });
      }
    });
    var bt = AUT.batching || defaultBatching();
    if (bt.debounceMs === '' || bt.debounceMs == null || !isFinite(Number(bt.debounceMs)) || Number(bt.debounceMs) < 100 || Number(bt.debounceMs) > 5000) {
      issues.push({
        code: 'batch_timing', path: 'batch_debounce', field: 'batch_debounce', section: 'automation',
        message: 'Debounce батча должен быть от 100 до 5000 мс'
      });
    } else if (Number(bt.maxWaitMs) < Number(bt.debounceMs)) {
      issues.push({
        code: 'batch_timing', path: 'batch_debounce', field: 'batch_debounce', section: 'automation',
        message: 'Max wait батча не может быть меньше debounce'
      });
    }
    var sw = (AUT.filterPolicy && AUT.filterPolicy.softWeights) || {};
    Object.keys(SOFT_WEIGHT_LABELS).forEach(function (k) {
      var v = Number(sw[k]);
      if (!isFinite(v) || v < 0 || v > 3) {
        issues.push({
          code: 'soft_weight', path: 'soft_' + k, field: 'soft_' + k, section: 'automation',
          message: 'Вес Soft-фильтра «' + SOFT_WEIGHT_LABELS[k] + '» — от 0 до 3'
        });
      }
    });
    return issues;
  }

  /* ────────────────────────────── debounce / батчинг фильтров ────────────────────────────── */
  var FILTER_PATH_RE = /^(search\.|platform\.|hh\.schedule\.params\.|watch\.|limits\.job_min_score$|limits\.job_suitability_score$)/;
  function isFilterPath(path) { return FILTER_PATH_RE.test(String(path || '')); }
  function saveUnitForPath(path) {
    var p = String(path || '');
    if (p.indexOf('hh.schedule.params.') === 0) return 'hh.' + (p.split('.')[3] || 'param');
    if (p.indexOf('platform.') === 0) return 'platform.' + (p.split('.')[1] || 'site');
    if (p.indexOf('search.') === 0) return 'search';
    if (p.indexOf('watch.') === 0) return 'watch';
    if (p.indexOf('limits.') === 0) return 'limits';
    return p;
  }
  var filterBatch = { paths: {}, timer: 0, firstAt: 0, count: 0, lastAt: 0, lastCount: 0, lastUnits: 0 };
  function batchConfig() { return Object.assign(defaultBatching(), AUT.batching || {}); }
  function enqueueFilterSave(path) {
    var bt = batchConfig();
    var now = Date.now();
    if (!filterBatch.count) filterBatch.firstAt = now;
    if (!filterBatch.paths[path]) filterBatch.count++;
    filterBatch.paths[path] = true;
    clearTimeout(filterBatch.timer);
    var delay = bt.enabled === false ? 0 : Math.max(100, Number(bt.debounceMs) || 650);
    var maxWait = Math.max(delay, Number(bt.maxWaitMs) || 2000);
    var elapsed = now - filterBatch.firstAt;
    if (elapsed + delay > maxWait) delay = Math.max(0, maxWait - elapsed);
    if (bt.enabled === false) delay = 0;
    filterBatch.timer = setTimeout(function () { flushFilterBatch(); }, delay);
    var head = qs('#shHeaderState');
    if (head) {
      head.textContent = 'Собираю пакет… (' + filterBatch.count + ')';
      head.classList.add('dirty');
      head.classList.remove('error');
      var dot = qs('#shSaveDot');
      if (dot) dot.style.background = '#C6A56F';
    }
    updateBatchChip();
  }
  function flushFilterBatch() {
    clearTimeout(filterBatch.timer);
    filterBatch.timer = 0;
    if (!filterBatch.count) { updateBatchChip(); return; }
    var paths = Object.keys(filterBatch.paths);
    var count = filterBatch.count;
    filterBatch.paths = {};
    filterBatch.count = 0;
    filterBatch.firstAt = 0;
    var issues = collectIssues();
    paintValidation(issues);
    var grouped = {};
    var savedPaths = [];
    paths.forEach(function (p) {
      if (issues.some(function (i) { return i.section === sectionKeyForPath(p); })) return;
      savedPaths.push(p);
      var u = saveUnitForPath(p);
      if (!grouped[u]) grouped[u] = p;
    });
    var units = Object.keys(grouped);
    var b = hub();
    if (savedPaths.length) {
      if (live() && b && b.runSaveForKey) {
        units.forEach(function (u) { try { Promise.resolve(b.runSaveForKey(grouped[u])).catch(function () {}); } catch (e) { /* ignore */ } });
      } else if (b && b.saveDemoFiles) {
        b.saveDemoFiles();
      }
      filterBatch.lastAt = Date.now();
      filterBatch.lastCount = savedPaths.length;
      filterBatch.lastUnits = units.length;
      addLog('ok', 'filters', 'Пакет сохранён: ' + savedPaths.length + ' изм. · debounce ' + batchConfig().debounceMs + ' мс · секций: ' + units.length);
      scheduleAutoVersion('Пакет фильтров: ' + savedPaths.length + ' изм.');
    }
    if (b && b.setSaveState) { try { b.setSaveState(); } catch (e) { /* ignore */ } }
    var head = qs('#shHeaderState');
    if (head && !issues.length) {
      head.textContent = 'Все изменения сохранены';
      head.classList.remove('dirty', 'error');
      var dot = qs('#shSaveDot');
      if (dot) dot.style.background = '#34D399';
    } else if (issues.length) {
      reapplyHeaderValidation();
    }
    updateBatchChip();
    refreshDiffUI(true);
  }
  function updateBatchChip() {
    var chip = qs('#autBatchChip');
    if (!chip) return;
    var bt = batchConfig();
    if (filterBatch.count > 0) {
      chip.className = 'aut-batch-chip is-pending';
      chip.innerHTML = '<span class="aut-batch-dot"></span>Пакет: ' + filterBatch.count + ' изм. · debounce ' + bt.debounceMs + ' мс';
      chip.hidden = false;
    } else if (filterBatch.lastAt && Date.now() - filterBatch.lastAt < 4500) {
      chip.className = 'aut-batch-chip is-saved';
      chip.innerHTML = icon('check', 11) + 'Пакет сохранён: ' + filterBatch.lastCount + ' изм.' + (filterBatch.lastUnits > 1 ? ' · ' + filterBatch.lastUnits + ' секц.' : '');
      chip.hidden = false;
    } else if (bt.enabled !== false) {
      chip.className = 'aut-batch-chip';
      chip.innerHTML = 'Debounce ' + bt.debounceMs + ' мс';
      chip.hidden = false;
    } else {
      chip.hidden = true;
    }
  }
  function guardSave(path) {
    if (!snap()) return true;
    var issues = collectIssues();
    var section = sectionKeyForPath(path);
    paintValidation(issues);
    var blocked = issues.some(function (i) { return i.section === section; });
    if (blocked) return false;
    var bt = batchConfig();
    if (bt.enabled !== false && isFilterPath(path)) {
      enqueueFilterSave(path);
      return false;
    }
    return true;
  }

  /* ────────────────────────────── status helpers ────────────────────────────── */
  function platformConnectedInSnap(platform) {
    var s = snap() || {};
    if (platform === 'headhunter') return !!(s.hh && s.hh.connected);
    if (platform === 'telegram') return !!(((s.telegram || {}).status || {}).connected);
    return !!(s.auth && s.auth[platform]);
  }
  function platformAccountLabelFor(platform) {
    var s = snap() || {};
    if (platform === 'headhunter' && s.hh && s.hh.resumes && s.hh.resumes.length) return s.hh.resumes.length + ' резюме';
    return '';
  }
  function accountChipHtml(platform) {
    var tab = PLATFORM_TO_TAB[platform];
    if (!tab) return '';
    if (!platformConnectedInSnap(platform)) {
      var cfg = platform === 'headhunter' ? 'hh.ru' : (PLATFORMS[platform] ? PLATFORMS[platform].label : platform);
      return '<span class="aut-account-chip is-off"><span class="aut-account-dot"></span>Не подключён</span>';
    }
    var acct = platformAccountLabelFor(platform);
    return '<span class="aut-account-chip is-on"><span class="aut-account-check">' + icon('check', 10) + '</span>Подключён' +
      (acct ? ' <em>' + esc(acct) + '</em>' : '') +
      '<button type="button" class="aut-logout-btn" data-aut="platform-logout" data-logout-tab="' + esc(tab) + '" title="Выйти из аккаунта" aria-label="Выйти из аккаунта">' + icon('logout', 13) + '</button></span>';
  }
  function healthOf(platform) {
    return (AUT.platformHealth[platform] || { state: 'ok' });
  }
  function providerKeyRaw(id) {
    var s = snap();
    return s && s.llm && s.llm.api_key_previews ? s.llm.api_key_previews[id] : '';
  }
  function currentTab() {
    var panel = qs('#shPanel');
    return panel && panel.dataset ? (panel.dataset.tab || 'general') : 'general';
  }

  /* ────────────────────────────── header: queue + tools ────────────────────────────── */
  var queueTimer = 0;
  function queueChipHtml(compact) {
    var q = AUT.queue || { parsing: 12, scoring: 4, latency: 184, active: true };
    return '<button type="button" class="aut-queue-chip' + (q.active ? ' is-active' : '') + '" data-aut="open-logs" title="Очередь задач: парсинг и LLM-скоринг · открыть логи последнего прогона">' +
      '<span class="aut-queue-pulse"></span>' +
      '<span class="aut-queue-labels">Очередь <b>' + esc(q.parsing) + '</b> парс <span class="aut-queue-sep">/</span> <b>' + esc(q.scoring) + '</b> ИИ</span>' +
      '<span class="aut-queue-sep">·</span><em>ср. ' + esc(q.latency) + ' ms</em>' +
      '</button>';
  }
  function ensureHeaderTools() {
    var hero = qs('.sh-hero');
    if (!hero) return;
    var meta = qs('.sh-hero-meta', hero);
    if (meta && !qs('.aut-hero-meta-tools', meta)) {
      var tools = document.createElement('div');
      tools.className = 'aut-hero-meta-tools';
      tools.innerHTML = queueChipHtml() +
        '<button type="button" class="aut-tool-btn" data-aut="open-history" title="История версий настроек">' + icon('history', 14) + '<span>История</span></button>' +
        '<button type="button" class="aut-tool-btn" data-aut="open-health" title="Проверить все ключи и сессии">' + icon('key', 14) + '<span>Ключи</span></button>';
      var refreshBtn = qs('.sh-refresh-btn', meta);
      if (refreshBtn) meta.insertBefore(tools, refreshBtn); else meta.insertBefore(tools, meta.firstChild);
    }
    if (!qs('.aut-mobile-strip', hero)) {
      var strip = document.createElement('div');
      strip.className = 'aut-mobile-strip';
      strip.innerHTML = queueChipHtml(true) +
        '<button type="button" class="aut-tool-btn" data-aut="open-history" aria-label="История версий" title="История версий">' + icon('history', 14) + '<span>История</span></button>' +
        '<button type="button" class="aut-tool-btn" data-aut="open-health" aria-label="Проверить ключи" title="Проверить ключи">' + icon('key', 14) + '<span>Ключи</span></button>';
      hero.appendChild(strip);
    }
    updateQueueChips();
  }
  function updateQueueChips() {
    qsa('.aut-queue-chip').forEach(function (el) {
      el.classList.toggle('is-active', !!(AUT.queue && AUT.queue.active));
      var labels = qs('.aut-queue-labels', el);
      if (labels) labels.innerHTML = 'Очередь <b>' + esc(AUT.queue.parsing) + '</b> парс <span class="aut-queue-sep">/</span> <b>' + esc(AUT.queue.scoring) + '</b> ИИ';
      var em = qs('em', el);
      if (em) em.textContent = 'ср. ' + AUT.queue.latency + ' ms';
    });
  }
  function startQueuePulse() {
    clearInterval(queueTimer);
    queueTimer = setInterval(function () {
      if (document.hidden) return;
      if (!AUT.queue || !AUT.queue.active) return;
      var t = Date.now() / 1000;
      var p = 10 + Math.round((Math.sin(t * 0.7) + 1) * 3);
      var s = 3 + Math.round((Math.sin(t * 1.1 + 1.4) + 1) * 2);
      var lat = 172 + Math.round((Math.cos(t * 0.9) + 1) * 14);
      AUT.queue.parsing = p;
      AUT.queue.scoring = s;
      AUT.queue.latency = lat;
      updateQueueChips();
      updateWindowsUI();
      updateBatchChip();
    }, 2200);
  }

  /* ────────────────────────────── sticky diff bar ────────────────────────────── */
  var lastDiff = null;
  function ensureDiffBar() {
    if (qs('#autDiffBar')) return;
    var el = document.createElement('div');
    el.id = 'autDiffBar';
    el.className = 'aut-diffbar';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Что изменилось: diff фильтров');
    el.innerHTML = '<button type="button" class="aut-diff-main" data-aut="diff-toggle" aria-expanded="false">' +
      '<span class="aut-diff-cap"><span class="aut-diff-dot"></span>Что изменилось</span>' +
      '<span class="aut-diff-chips" id="autDiffChips"></span></button>' +
      '<span class="aut-batch-chip" id="autBatchChip" hidden></span>' +
      '<div class="aut-diff-actions">' +
      '<button type="button" class="aut-btn primary sm" data-aut="dry-run" title="Dry-Run: прогнать вхолостую по последним 50 вакансиям">' + icon('play', 12) + '<span>Прогнать вхолостую</span></button>' +
      '</div>' +
      '<div class="aut-diff-pop" id="autDiffPop" role="dialog" aria-label="Разбивка diff по причинам"></div>';
    document.body.appendChild(el);
  }
  function renderDiffChips(d) {
    var chips = qs('#autDiffChips');
    if (!chips) return;
    chips.innerHTML =
      '<span class="aut-chip diff-new">+' + d.newCount + ' новых</span>' +
      '<span class="aut-chip diff-filter">−' + d.filteredCount + ' отсеяно</span>' +
      '<span class="aut-chip diff-overlap">' + d.overlapCount + ' ' + (d.overlapCount === 1 ? 'пересечение' : 'пересечения') + '</span>';
  }
  function renderDiffPop(d) {
    var pop = qs('#autDiffPop');
    if (!pop) return;
    var rows = '';
    rows += '<div class="aut-pop-reason"><span class="aut-pop-reason-c new">+' + d.newCount + '</span><div class="aut-pop-reason-t"><b>Новые вакансии</b><small>Пройдут Hard/Soft-фильтры и правила, ещё не откликались</small></div></div>';
    rows += '<div class="aut-pop-reason"><span class="aut-pop-reason-c overlap">' + d.overlapCount + '</span><div class="aut-pop-reason-t"><b>Пересечения с текущими откликами</b><small>Уже есть в истории — повторный отклик не отправляется</small></div></div>';
    d.reasons.forEach(function (r) {
      var sample = (r.samples || []).map(function (x) { return x.company + ' — ' + x.title; }).join(' · ');
      rows += '<div class="aut-pop-reason"><span class="aut-pop-reason-c">−' + r.count + '</span><div class="aut-pop-reason-t"><b>' + esc(r.label) + '</b>' + (sample ? '<small>' + esc(sample) + '</small>' : '') + '</div></div>';
    });
    if (!d.reasons.length) {
      rows += '<div class="aut-pop-reason"><span class="aut-pop-reason-c new">0</span><div class="aut-pop-reason-t"><b>Отсеянных нет</b><small>Все вакансии проходят текущие фильтры</small></div></div>';
    }
    var quotaRow = '';
    if (d.quotaHolds && d.quotaHolds.length) {
      quotaRow = '<div class="aut-pop-quota">' + icon('pause', 12) + '<span>Отправка на паузе по квотам: ' + esc(d.quotaHolds.map(function (q) { return q.label + ' ' + q.used + '/' + q.limit; }).join(' · ')) + '</span></div>';
    }
    var zeroHint = d.newCount === 0 ? '<div class="aut-pop-zero">' + icon('filter', 12) + '<span>0 совпадений — ослабьте фильтр на карточке выше.</span></div>' : '';
    var bt = batchConfig();
    var batchInfo = filterBatch.lastAt ? ' · последний пакет: ' + filterBatch.lastCount + ' изм.' : '';
    pop.innerHTML = '<div class="aut-pop-head"><div><b>Разбивка по причинам</b><small>Просканировано ' + d.total + ' последних вакансий · «' + esc(TAB_LABELS[currentTab()] || 'Настройки') + '»</small></div>' +
      '<button type="button" class="aut-pop-close" data-aut="diff-close" aria-label="Закрыть">' + icon('x', 14) + '</button></div>' +
      '<div class="aut-pop-reasons">' + rows + '</div>' + quotaRow + zeroHint +
      '<div class="aut-pop-foot"><span>Debounce ' + (bt.enabled === false ? 'выкл.' : (bt.debounceMs + ' мс')) + batchInfo + ' · Hard отсеивает, Soft меняет Match Score</span><button type="button" class="aut-link" data-aut="dry-run">Прогнать вхолостую →</button></div>';
  }
  var diffDebounce = 0;
  function refreshDiffUI(immediate) {
    clearTimeout(diffDebounce);
    var run = function () {
      if (!snap()) return;
      var d = computeDiff();
      lastDiff = AUT.lastDiff = d;
      renderDiffChips(d);
      renderDiffPop(d);
      updatePolicyStats();
      refreshZeroState();
      updateBatchChip();
    };
    if (immediate) run(); else diffDebounce = setTimeout(run, 140);
  }
  function toggleDiffPop(force) {
    var bar = qs('#autDiffBar');
    if (!bar) return;
    var open = typeof force === 'boolean' ? force : !bar.classList.contains('pop-open');
    bar.classList.toggle('pop-open', open);
    var btn = qs('[data-aut="diff-toggle"]', bar);
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  /* ────────────────────────────── rules / priority cards ────────────────────────────── */
  function ruleConditionText(rule) {
    var c = rule.condition || {};
    if (c.type === 'company_in_blacklist') return 'компания в чёрном списке';
    if (c.type === 'match_score') return 'оценка ИИ > ' + (c.value != null ? c.value : 8);
    if (c.type === 'salary') return 'зарплата > медианы';
    return '';
  }
  function rulesCardHtml() {
    var active = AUT.rules.filter(function (r) { return r.enabled; }).length;
    return '<section class="sh-card sh-col-7 aut-rules-card" id="aut-rules-card" style="--cat:#B08968;--i:3" data-search="правила если то автоматизация blacklist match score salary skip priority alert manual review">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#B08968">' + icon('bolt', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Правила «Если → То»<span class="sh-card-badge" data-aut="rules-count">' + active + ' активных</span></div>' +
      '<div class="sh-card-sub">Автоматизация поверх фильтров: приоритет, пропуск и ручная проверка</div></div>' +
      '<button type="button" class="aut-btn primary sm aut-card-head-btn" data-aut="add-rule">' + icon('plus', 12) + ' Правило</button>' +
      '</div><div class="sh-card-body">' +
      '<div class="aut-rule-list" data-aut="rule-list" data-aut-drag-list="rules" id="autRuleList">' + rulesListHtml() + '</div>' +
      '<div class="aut-card-footnote">' + icon('info', 13) + '<span>Правила применяются к каждой новой вакансии. Перетаскивайте карточки или используйте стрелки — приоритет сверху вниз.</span></div>' +
      '</div></section>';
  }
  function rulesListHtml() {
    if (!AUT.rules.length) {
      return '<div class="aut-empty">' + icon('bolt', 16) + '<span>Правил пока нет. Добавьте первое правило «Если → То».</span></div>';
    }
    return AUT.rules.map(function (r, idx) {
      var c = r.condition || {};
      var v = c.value != null ? c.value : (c.type === 'match_score' ? 8 : '');
      var scoreInput = c.type === 'match_score'
        ? '<input class="aut-input aut-score" type="number" min="0" max="10" step="0.1" value="' + esc(v) + '" data-aut="rule-score" data-rule-id="' + esc(r.id) + '" aria-label="Порог оценки ИИ">'
        : '';
      var condVal = c.type === 'salary' ? '<span class="aut-badge info">median</span>' : '';
      return '<div class="aut-rule' + (r.enabled ? '' : ' is-off') + '" draggable="true" data-aut-rule="' + esc(r.id) + '" data-aut-drag-list="rules">' +
        '<div class="aut-rule-top">' +
        '<button type="button" class="aut-grip" data-aut-drag-handle title="Перетащить правило" aria-label="Перетащить правило">' + icon('grip', 14) + '</button>' +
        '<span class="aut-rule-num">' + (idx + 1) + '</span>' +
        '<div class="aut-rule-main">' +
        '<div class="aut-rule-line">' +
        '<span class="aut-keyword">Если</span>' +
        '<select class="aut-select aut-cond" data-aut="rule-cond" data-rule-id="' + esc(r.id) + '" aria-label="Условие правила">' +
        '<option value="company_in_blacklist"' + (c.type === 'company_in_blacklist' ? ' selected' : '') + '>компания в чёрном списке</option>' +
        '<option value="match_score"' + (c.type === 'match_score' ? ' selected' : '') + '>match_score > N</option>' +
        '<option value="salary"' + (c.type === 'salary' ? ' selected' : '') + '>salary > median</option>' +
        '</select>' + scoreInput + condVal +
        '</div>' +
        '<div class="aut-rule-line aut-rule-line-then">' +
        '<span class="aut-arrow">' + icon('arrow', 13) + '</span>' +
        '<span class="aut-keyword then">То</span>' +
        '<select class="aut-select aut-action" data-aut="rule-action" data-rule-id="' + esc(r.id) + '" aria-label="Действие правила">' +
        Object.keys(ACTION_LABELS).map(function (k) {
          return '<option value="' + k + '"' + (r.action === k ? ' selected' : '') + '>' + esc(ACTION_LABELS[k]) + '</option>';
        }).join('') +
        '</select>' +
        '</div></div>' +
        '<div class="aut-rule-actions">' +
        '<button type="button" class="aut-icon-btn" role="switch" aria-checked="' + (r.enabled ? 'true' : 'false') + '" aria-label="Включить правило" title="' + (r.enabled ? 'Выключить' : 'Включить') + '" data-aut="rule-toggle" data-rule-id="' + esc(r.id) + '">' + icon(r.enabled ? 'pause' : 'play', 13) + '</button>' +
        '<button type="button" class="aut-icon-btn" data-aut="rule-up" data-rule-id="' + esc(r.id) + '" title="Выше" aria-label="Выше"' + (idx === 0 ? ' disabled' : '') + '>' + icon('up', 13) + '</button>' +
        '<button type="button" class="aut-icon-btn" data-aut="rule-down" data-rule-id="' + esc(r.id) + '" title="Ниже" aria-label="Ниже"' + (idx === AUT.rules.length - 1 ? ' disabled' : '') + '>' + icon('down', 13) + '</button>' +
        '<button type="button" class="aut-icon-btn aut-del" data-aut="rule-delete" data-rule-id="' + esc(r.id) + '" title="Удалить правило" aria-label="Удалить правило">' + icon('trash', 13) + '</button>' +
        '</div></div></div>';
    }).join('');
  }
  function priorityCardHtml() {
    return '<section class="sh-card sh-col-5 aut-priority-card" id="aut-priority-card" style="--cat:#8FA3BF;--i:4" data-search="дедупликация приоритет площадок дубликаты one vacancy priority">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#8FA3BF">' + icon('layers', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Дедупликация площадок</div>' +
      '<div class="sh-card-sub">Один отклик на вакансию — только по площадке с высшим приоритетом</div></div>' +
      '</div><div class="sh-card-body">' +
      '<div class="aut-priority-list" data-aut="priority-list" data-aut-drag-list="priority" id="autPriorityList">' + priorityListHtml() + '</div>' +
      '<div class="aut-card-footnote">' + icon('info', 13) + '<span>Если вакансия найдена на нескольких площадках, отклик уходит только по <b>первой</b> в списке. Остальные помечаются как дубликаты в Dry-Run.</span></div>' +
      '</div></section>';
  }
  function priorityListHtml() {
    return AUT.priority.map(function (id, idx) {
      var p = PLATFORMS[id] || { label: id, icon: id };
      return '<div class="aut-priority-item" draggable="true" data-aut-platform="' + esc(id) + '" data-aut-drag-list="priority">' +
        '<button type="button" class="aut-grip" data-aut-drag-handle title="Перетащить площадку" aria-label="Перетащить площадку">' + icon('grip', 14) + '</button>' +
        '<span class="aut-priority-rank">' + (idx + 1) + '</span>' +
        '<span class="aut-priority-ic">' + brand(p.icon, 16) + '</span>' +
        '<span class="aut-priority-txt"><b>' + esc(p.label) + '</b><small>' + (idx === 0 ? 'высший приоритет · отклик здесь' : 'дубликат → пропуск') + '</small></span>' +
        '<button type="button" class="aut-icon-btn" data-aut="priority-up" data-platform="' + esc(id) + '" title="Выше" aria-label="Выше"' + (idx === 0 ? ' disabled' : '') + '>' + icon('up', 13) + '</button>' +
        '<button type="button" class="aut-icon-btn" data-aut="priority-down" data-platform="' + esc(id) + '" title="Ниже" aria-label="Ниже"' + (idx === AUT.priority.length - 1 ? ' disabled' : '') + '>' + icon('down', 13) + '</button>' +
        '</div>';
    }).join('');
  }
  /* ────────────────────────────── Hard / Soft policy ────────────────────────────── */
  function policyCardHtml() {
    var fp = AUT.filterPolicy || defaultFilterPolicy();
    var sw = Object.assign(defaultFilterPolicy().softWeights, fp.softWeights || {});
    var hardChips = HARD_FILTER_LABELS.map(function (h) {
      return '<span class="aut-rule-chip hard">' + esc(h[1]) + '</span>';
    }).join('');
    var softChips = SOFT_FILTER_LABELS.map(function (h) {
      return '<span class="aut-rule-chip soft">' + esc(h[1]) + '<em>−' + Number(sw[h[0]] || 0).toFixed(1) + '</em></span>';
    }).join('');
    return '<section class="sh-card sh-col-12 aut-policy-card" id="aut-policy-card" style="--cat:#8FA3BF;--i:3" data-search="hard soft фильтры match score жесткий отсев веса">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#8FA3BF">' + icon('filter', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Фильтры: Hard и Soft<span class="sh-card-badge" data-aut="policy-stats">Hard → отсев · Soft → Match Score</span></div>' +
      '<div class="sh-card-sub">Hard отсеивает сразу. Soft не отбрасывает вакансию, а снижает итоговый Match Score</div></div>' +
      '<button type="button" class="aut-btn sm aut-card-head-btn" data-aut="open-advanced">' + icon('sliders', 12) + ' Веса →</button>' +
      '</div><div class="sh-card-body">' +
      '<div class="aut-policy-grid">' +
      '<div class="aut-policy-col"><div class="aut-policy-col-head"><span class="aut-badge hard">Hard</span><span>жёсткий отсев</span></div><div class="aut-rule-chips">' + hardChips + '</div><p class="aut-card-footnote">' + icon('stop', 12) + '<span>Вакансия исчезает из выдачи до расчёта Match Score. Правила «Пропустить» и дубликаты — тоже Hard.</span></p></div>' +
      '<div class="aut-policy-col"><div class="aut-policy-col-head"><span class="aut-badge soft">Soft</span><span>влияют на Match Score</span></div><div class="aut-rule-chips">' + softChips + '</div><p class="aut-card-footnote">' + icon('activity', 12) + '<span>Несовпадение снижает Match Score; отсев только если итоговый балл ниже порога из «Лимитов и оценки ИИ».</span></p></div>' +
      '</div></div></section>';
  }
  function updatePolicyStats() {
    var el = qs('[data-aut="policy-stats"]');
    if (!el) return;
    var d = lastDiff;
    if (!d) { el.textContent = 'Hard → отсев · Soft → Match Score'; return; }
    var hardKeys = ['keywords', 'stop', 'blacklist', 'rule', 'duplicate'];
    var hard = (d.reasons || []).reduce(function (n, r) { return n + (hardKeys.indexOf(r.key) >= 0 ? r.count : 0); }, 0);
    el.textContent = 'Hard-отсев: ' + hard + ' · Soft изменил скор: ' + (d.softAffected || 0);
  }

  /* ────────────────────────────── sparkline 7 дней ────────────────────────────── */
  function trendValues(platform) {
    var seed = hashStr(String(platform || 'platform'));
    var base = 5 + (seed % 5);
    var vals = [];
    for (var i = 0; i < 7; i++) {
      var wave = ((seed >> ((i * 3) % 18)) & 7);
      vals.push(Math.max(1, Math.round(base + wave * 0.9 + i * 0.35)));
    }
    return vals;
  }
  function sparklineHtml(platform) {
    var vals = trendValues(platform);
    var w = 64, h = 22, pad = 2;
    var max = Math.max.apply(null, vals), min = Math.min.apply(null, vals), range = (max - min) || 1;
    var pts = vals.map(function (v, i) {
      return [pad + i * (w - pad * 2) / 6, h - pad - ((v - min) / range) * (h - pad * 2)];
    });
    var d = 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L');
    var area = d + ' L' + (w - pad) + ' ' + (h - pad) + ' L' + pad + ' ' + (h - pad) + ' Z';
    var last = pts[pts.length - 1];
    return '<span class="aut-spark-wrap" title="Тренд за 7 дней: ' + vals.join(' → ') + '"><svg class="aut-spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path class="aut-spark-area" d="' + area + '"/><path class="aut-spark-line" d="' + d + '"/><circle class="aut-spark-dot" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="1.7"/></svg><em>7 дн.</em></span>';
  }

  /* ────────────────────────────── окна парсинга / отправки ────────────────────────────── */
  function timeToMin(hhmm) {
    var m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  }
  function nowInTz(tz) {
    try {
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).format(new Date());
      var m = /(\d{2}):(\d{2})/.exec(parts);
      var wdMatch = /Mon|Tue|Wed|Thu|Fri|Sat|Sun/.exec(parts);
      var wd = wdMatch ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(wdMatch[0]) : new Date().getDay();
      return { hhmm: m ? m[1] + ':' + m[2] : '--:--', minutes: m ? Number(m[1]) * 60 + Number(m[2]) : 0, weekday: wd >= 0 ? wd : 0 };
    } catch (e) {
      var now = new Date();
      return { hhmm: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'), minutes: now.getHours() * 60 + now.getMinutes(), weekday: (now.getDay() + 6) % 7 };
    }
  }
  function windowActive(win, nowInfo) {
    var w = win || {};
    var start = timeToMin(w.start), end = timeToMin(w.end), cur = nowInfo.minutes;
    var dayOk = true;
    if (w.days === 'weekdays') dayOk = nowInfo.weekday <= 4;
    else if (w.days === 'weekends') dayOk = nowInfo.weekday >= 5;
    if (!dayOk) return false;
    if (start === end) return false;
    if (start < end) return cur >= start && cur < end;
    return cur >= start || cur < end;
  }
  function timelineHtml() {
    var win = AUT.windows || defaultWindows();
    var cur = nowInTz(win.timezone);
    var seg = function (w, cls) {
      var s = timeToMin(w.start), e = timeToMin(w.end);
      if (s === e) return '';
      if (s < e) return '<i class="aut-tl-bar ' + cls + '" style="left:' + (s / 14.4).toFixed(2) + '%;width:' + ((e - s) / 14.4).toFixed(2) + '%"></i>';
      var p1 = (1440 - s) / 14.4, p2 = e / 14.4;
      return '<i class="aut-tl-bar ' + cls + '" style="left:' + (s / 14.4).toFixed(2) + '%;width:' + p1.toFixed(2) + '%"></i>' +
        '<i class="aut-tl-bar ' + cls + '" style="left:0;width:' + p2.toFixed(2) + '%"></i>';
    };
    return '<div class="aut-tl-track">' + seg(win.parse || {}, 'parse') + seg(win.send || {}, 'send') +
      '<i class="aut-tl-now" style="left:' + (cur.minutes / 14.4).toFixed(2) + '%" title="Сейчас ' + esc(cur.hhmm) + '"></i></div>' +
      '<div class="aut-tl-scale"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>' +
      '<div class="aut-tl-legend"><span><i class="parse"></i>парсинг</span><span><i class="send"></i>отправка</span><span><i class="cur"></i>сейчас в ' + esc(win.timezone || 'UTC') + ' · ' + esc(cur.hhmm) + '</span></div>';
  }
  function windowsCardHtml() {
    var win = AUT.windows || defaultWindows();
    var cur = nowInTz(win.timezone);
    var mkWindow = function (kind, title, hint) {
      var w = win[kind] || {};
      var active = windowActive(w, cur);
      return '<div class="aut-window" data-aut-window-box="' + kind + '">' +
        '<div class="aut-window-head"><span class="aut-window-dot ' + kind + '"></span><b>' + esc(title) + '</b>' +
        '<span class="aut-badge ' + (active ? 'ok' : '') + '" data-aut-window-state="' + kind + '">' + (active ? 'в окне' : 'вне окна') + '</span>' +
        '<span class="aut-field-hint">' + esc(hint) + '</span></div>' +
        '<div class="aut-window-fields">' +
        '<label class="aut-time-field"><span>с</span><input class="aut-input" type="time" data-aut-window="' + kind + '-start" value="' + esc(w.start || '') + '"></label>' +
        '<label class="aut-time-field"><span>до</span><input class="aut-input" type="time" data-aut-window="' + kind + '-end" value="' + esc(w.end || '') + '"></label>' +
        '<label class="aut-time-field aut-time-days"><span>дни</span><select class="aut-select" data-aut-window="' + kind + '-days">' +
        Object.keys(WINDOW_DAY_LABELS).map(function (k) { return '<option value="' + k + '"' + ((w.days || 'daily') === k ? ' selected' : '') + '>' + WINDOW_DAY_LABELS[k] + '</option>'; }).join('') +
        '</select></label></div></div>';
    };
    return '<section class="sh-card sh-col-7 aut-windows-card" id="aut-windows-card" style="--cat:#8FA3BF;--i:4" data-search="окна парсинг отправка часовой пояс timezone расписание фоновый">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#8FA3BF">' + icon('clock', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Окна парсинга и откликов</div>' +
      '<div class="sh-card-sub">Фоновый парсинг и отправка откликов — раздельные интервалы с учётом часового пояса</div></div>' +
      '</div><div class="sh-card-body" data-aut="windows-body">' +
      '<div class="aut-tz-row"><label class="aut-tz-field"><span>Часовой пояс</span><select class="aut-select" data-aut="tz-select">' +
      TIMEZONES.map(function (t) { return '<option value="' + esc(t[0]) + '"' + (win.timezone === t[0] ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') +
      '</select></label><span class="aut-tz-now" data-aut="tz-now">Сейчас ' + esc(cur.hhmm) + ' · ' + esc(win.timezone) + '</span></div>' +
      '<div class="aut-timeline" data-aut="timeline">' + timelineHtml() + '</div>' +
      mkWindow('parse', 'Фоновый парсинг', 'собирает вакансии в фоне') +
      mkWindow('send', 'Отправка откликов', 'реальные отклики только в этом окне') +
      '<div class="aut-card-footnote">' + icon('info', 12) + '<span>Вне окна отправки отклики не уходят, даже если вакансия прошла фильтры. Парсинг может идти отдельно — например, ночью.</span></div>' +
      '</div></section>';
  }
  function updateWindowsUI() {
    var win = AUT.windows || defaultWindows();
    var cur = nowInTz(win.timezone);
    var tzNow = qs('[data-aut="tz-now"]');
    if (tzNow) tzNow.textContent = 'Сейчас ' + cur.hhmm + ' · ' + win.timezone;
    var tl = qs('[data-aut="timeline"]');
    if (tl) tl.innerHTML = timelineHtml();
    ['parse', 'send'].forEach(function (kind) {
      var st = qs('[data-aut-window-state="' + kind + '"]');
      if (st) {
        var active = windowActive(win[kind] || {}, cur);
        st.className = 'aut-badge ' + (active ? 'ok' : '');
        st.textContent = active ? 'в окне' : 'вне окна';
      }
    });
  }

  /* ────────────────────────────── квоты по статусам ответа ────────────────────────────── */
  function quotasCardHtml() {
    var qsObj = AUT.quotas || defaultQuotas();
    var holds = quotaHolds();
    var rows = Object.keys(STATUS_QUOTA_META).map(function (key) {
      var q = qsObj[key] || defaultQuotas()[key];
      var meta = STATUS_QUOTA_META[key];
      var pct = q.limit > 0 ? Math.min(100, Math.round(Number(q.used) / Number(q.limit) * 100)) : 100;
      var over = q.enabled && Number(q.used) >= Number(q.limit);
      return '<div class="aut-quota-row' + (over ? ' is-over' : '') + (q.enabled ? '' : ' is-off') + '" data-aut-quota-row="' + key + '">' +
        '<div class="aut-quota-top"><b>' + esc(meta.label) + '</b><span class="aut-quota-used mono">' + q.used + ' / ' + q.limit + '</span>' +
        '<button type="button" class="aut-mini-switch" role="switch" aria-checked="' + (q.enabled ? 'true' : 'false') + '" aria-label="Квота ' + esc(meta.label) + '" data-aut="quota-toggle" data-status="' + key + '"><i></i></button></div>' +
        '<div class="aut-quota-meter"><i style="width:' + pct + '%"></i></div>' +
        '<div class="aut-quota-fields"><label><span>лимит</span><input class="aut-input" type="number" min="1" max="999" step="1" value="' + esc(q.limit) + '" data-aut-quota="limit" data-status="' + key + '"></label>' +
        '<label><span>период</span><select class="aut-select" data-aut-quota="period" data-status="' + key + '">' +
        Object.keys(PERIOD_LABELS).map(function (p) { return '<option value="' + p + '"' + (q.period === p ? ' selected' : '') + '>за ' + PERIOD_LABELS[p] + '</option>'; }).join('') +
        '</select></label><span class="aut-quota-state" data-aut-quota-state="' + key + '">' + (over ? 'лимит достигнут' : (q.enabled ? 'в пределах' : 'выкл.')) + '</span></div></div>';
    }).join('');
    var status = holds.length ? 'Пауза: ' + holds.map(function (h) { return h.label + ' ' + h.used + '/' + h.limit; }).join(' · ') : 'В пределах лимитов';
    return '<section class="sh-card sh-col-5 aut-quotas-card" id="aut-quotas-card" style="--cat:#B7A27A;--i:5" data-search="квоты статусы ответа приглашения интервью офферы отказы лимиты">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#B7A27A">' + icon('gauge', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Квоты по статусам ответа<span class="sh-card-badge" data-aut="quota-status">' + esc(status) + '</span></div>' +
      '<div class="sh-card-sub">При достижении лимита отправка новых откликов ставится на паузу</div></div>' +
      '</div><div class="sh-card-body">' +
      '<div class="aut-quota-list" data-aut="quota-list">' + rows + '</div>' +
      '<div class="aut-card-footnote">' + icon('info', 12) + '<span>Квоты ограничивают автоматическую отправку по ответам HR: приглашения, интервью, офферы и отказы. Ручной запуск можно сделать после снятия паузы.</span></div>' +
      '</div></section>';
  }
  function updateQuotaUI() {
    var qsObj = AUT.quotas || defaultQuotas();
    var holds = quotaHolds();
    qsa('.aut-quota-row').forEach(function (row) {
      var key = row.dataset.autQuotaRow;
      var q = qsObj[key] || defaultQuotas()[key];
      var over = q.enabled && Number(q.used) >= Number(q.limit);
      row.classList.toggle('is-over', over);
      row.classList.toggle('is-off', !q.enabled);
      var used = qs('.aut-quota-used', row);
      if (used) used.textContent = q.used + ' / ' + q.limit;
      var meter = qs('.aut-quota-meter i', row);
      if (meter) meter.style.width = (q.limit > 0 ? Math.min(100, Math.round(Number(q.used) / Number(q.limit) * 100)) : 100) + '%';
      var state = qs('[data-aut-quota-state="' + key + '"]', row);
      if (state) state.textContent = over ? 'лимит достигнут' : (q.enabled ? 'в пределах' : 'выкл.');
      var sw = qs('[data-aut="quota-toggle"]', row);
      if (sw) sw.setAttribute('aria-checked', q.enabled ? 'true' : 'false');
    });
    var badge = qs('[data-aut="quota-status"]');
    if (badge) badge.textContent = holds.length ? 'Пауза: ' + holds.map(function (h) { return h.label + ' ' + h.used + '/' + h.limit; }).join(' · ') : 'В пределах лимитов';
  }

  /* ────────────────────────────── связки площадка + запрос ────────────────────────────── */
  function collectQueryOptions() {
    var s = snap() || {};
    var out = [];
    var add = function (platform, q) {
      var query = String(q || '').trim();
      if (!platform || !query) return;
      if (out.some(function (x) { return x.platform === platform && x.query.toLowerCase() === query.toLowerCase(); })) return;
      out.push({ platform: platform, query: query });
    };
    var hhQueries = (s.hh && s.hh.schedule && s.hh.schedule.params && s.hh.schedule.params.queries) || [];
    hhQueries.forEach(function (q) { add('headhunter', q); });
    var searchPos = (s.search && s.search.positions) || [];
    searchPos.forEach(function (q) { add('headhunter', q); add('telegram', q); });
    Object.keys(s.platform || {}).forEach(function (site) {
      var p = s.platform[site] || {};
      (p.search_positions || []).forEach(function (q) { add(site === 'habr_career' ? 'habr_career' : site, q); });
    });
    var watchKey = (s.telegram_watch && s.telegram_watch.keywords) || [];
    watchKey.forEach(function (q) { add('telegram', q); });
    (AUT.bindings || []).forEach(function (b) { add(b.platform, b.query); });
    return out;
  }
  function bindingsCardHtml() {
    return '<section class="sh-card sh-col-12 aut-bindings-card" id="aut-bindings-card" style="--cat:#9AA8B8;--i:6" data-search="связки резюме шаблон письма площадка запрос привязка binding">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#9AA8B8">' + icon('mail', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Резюме и письма по связкам<span class="sh-card-badge" data-aut="bindings-count">' + (AUT.bindings || []).length + ' связок</span></div>' +
      '<div class="sh-card-sub">Для пары «площадка + запрос» — своё резюме и шаблон письма; связка видна в Trace решения</div></div>' +
      '<div class="aut-card-head-actions"><button type="button" class="aut-btn sm" data-aut="open-advanced">' + icon('edit', 12) + ' Шаблоны</button>' +
      '<button type="button" class="aut-btn primary sm" data-aut="open-binding-add">' + icon('plus', 12) + ' Связка</button></div>' +
      '</div><div class="sh-card-body">' +
      '<div class="aut-bindings-list" id="autBindingsList">' + bindingsListHtml() + '</div>' +
      '<div class="aut-card-footnote">' + icon('info', 12) + '<span>Если для пары нет точной связки — берётся первая связка площадки, затем общая. Резюме и шаблон можно заменить в один клик.</span></div>' +
      '</div></section>';
  }
  function bindingsListHtml() {
    var resumes = AUT.resumes || defaultResumes();
    var templates = AUT.letterTemplates || defaultLetterTemplates();
    var bindings = AUT.bindings || [];
    if (!bindings.length) return '<div class="aut-empty">' + icon('mail', 15) + '<span>Связок пока нет. Добавьте пару «площадка + запрос», чтобы выбирать резюме и шаблон письма автоматически.</span></div>';
    return bindings.map(function (b) {
      var P = PLATFORMS[b.platform] || { label: b.platform, icon: b.platform };
      var resumeOpts = resumes.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === b.resumeId ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('');
      var tmplOpts = templates.map(function (t) { return '<option value="' + esc(t.id) + '"' + (t.id === b.templateId ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('');
      return '<div class="aut-binding-row" data-binding-id="' + esc(b.id) + '">' +
        '<div class="aut-binding-plat"><span class="aut-binding-plat-ic">' + brand(P.icon, 15) + '</span><div><b>' + esc(P.label) + '</b><small>площадка</small></div></div>' +
        '<div class="aut-binding-query"><span>запрос</span><b title="' + esc(b.query) + '">' + esc(b.query) + '</b></div>' +
        '<span class="aut-binding-arrow">' + icon('arrow', 13) + '</span>' +
        '<label class="aut-binding-sel"><span>Резюме</span><select class="aut-select" data-aut-binding="resume" data-binding-id="' + esc(b.id) + '">' + resumeOpts + '</select></label>' +
        '<label class="aut-binding-sel"><span>Шаблон письма</span><select class="aut-select" data-aut-binding="template" data-binding-id="' + esc(b.id) + '">' + tmplOpts + '</select></label>' +
        '<button type="button" class="aut-icon-btn aut-del" data-aut="binding-delete" data-binding-id="' + esc(b.id) + '" title="Удалить связку" aria-label="Удалить связку">' + icon('trash', 13) + '</button>' +
        '</div>';
    }).join('');
  }
  function renderBindingsList() {
    var host = qs('#autBindingsList');
    if (host) host.innerHTML = bindingsListHtml();
    var cnt = qs('[data-aut="bindings-count"]');
    if (cnt) cnt.textContent = (AUT.bindings || []).length + ' связок';
  }
  function openBindingAdd() {
    var opts = collectQueryOptions();
    var resumes = AUT.resumes || defaultResumes();
    var templates = AUT.letterTemplates || defaultLetterTemplates();
    var platforms = Object.keys(PLATFORMS);
    var body = '<div class="aut-form-grid">' +
      '<label class="aut-rel-field"><span class="aut-field-label"><span>Площадка</span></span><select class="aut-select" id="autBindPlatform">' +
      platforms.map(function (id) { return '<option value="' + esc(id) + '">' + esc(PLATFORMS[id].label) + '</option>'; }).join('') + '</select></label>' +
      '<label class="aut-rel-field"><span class="aut-field-label"><span>Запрос / должность</span><span class="aut-field-hint">из текущих запросов или вручную</span></span>' +
      '<input class="aut-input" id="autBindQuery" list="autBindQueryList" placeholder="Например, Python-разработчик" autocomplete="off">' +
      '<datalist id="autBindQueryList">' + opts.map(function (o) { return '<option value="' + esc(o.query) + '">' + esc(PLATFORMS[o.platform] ? PLATFORMS[o.platform].label : o.platform) + '</option>'; }).join('') + '</datalist></label>' +
      '<label class="aut-rel-field"><span class="aut-field-label"><span>Резюме</span></span><select class="aut-select" id="autBindResume">' +
      resumes.map(function (r) { return '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="aut-rel-field"><span class="aut-field-label"><span>Шаблон письма</span></span><select class="aut-select" id="autBindTemplate">' +
      templates.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('') + '</select></label>' +
      '</div><div class="aut-dry-note">' + icon('info', 14) + '<span>Если такая пара «площадка + запрос» уже есть — обновим её резюме и шаблон.</span></div>';
    openOverlay({
      side: 'center', width: 'sm', icon: 'mail', color: '#9AA8B8',
      title: 'Новая связка', sub: 'Площадка + запрос → резюме и шаблон письма',
      view: 'binding-add', body: body,
      foot: '<span>Связка сохраняется сразу</span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn" data-aut="close-overlay">Отмена</button><button type="button" class="aut-btn primary" data-aut="binding-add-save">' + icon('check', 12) + ' Добавить связку</button></div>'
    });
  }
  function saveNewBinding() {
    var platform = (qs('#autBindPlatform') || {}).value || 'headhunter';
    var query = ((qs('#autBindQuery') || {}).value || '').trim();
    if (!query) { var qi = qs('#autBindQuery'); if (qi) { qi.classList.add('invalid'); qi.focus(); } return; }
    var resumeId = (qs('#autBindResume') || {}).value || (AUT.resumes[0] && AUT.resumes[0].id) || '';
    var templateId = (qs('#autBindTemplate') || {}).value || (AUT.letterTemplates[0] && AUT.letterTemplates[0].id) || '';
    var existing = (AUT.bindings || []).find(function (b) { return b.platform === platform && String(b.query).trim().toLowerCase() === query.toLowerCase(); });
    if (existing) { existing.resumeId = resumeId; existing.templateId = templateId; }
    else {
      AUT.bindings = AUT.bindings || [];
      AUT.bindings.push({ id: 'bind-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), platform: platform, query: query, resumeId: resumeId, templateId: templateId });
    }
    saveAutomationRemote();
    closeOverlay();
    renderBindingsList();
    refreshDiffUI(true);
    scheduleAutoVersion('Изменена связка «' + platform + ' + ' + query + '»');
  }

  /* ────────────────────────────── «0 совпадений» + ослабление ────────────────────────────── */
  function relaxActionsFor(diff) {
    var s = snap() || {};
    var search = s.search || {};
    var limits = s.limits || {};
    var actions = [];
    var seen = {};
    var add = function (a) { if (seen[a.kind + ':' + (a.value || a.id || a.platform || '')]) return; seen[a.kind + ':' + (a.value || a.id || a.platform || '')] = 1; actions.push(a); };
    var reasonKeys = (diff && diff.reasons || []).map(function (r) { return r.key; });
    var order = function (k) { var i = reasonKeys.indexOf(k); return i < 0 ? 99 : i; };
    (search.title_blacklist || []).slice(0, 2).forEach(function (w) {
      add({ kind: 'stopword', value: w, label: 'Убрать стоп-слово «' + w + '»', priority: order('stop') });
    });
    (search.company_blacklist || []).slice(0, 2).forEach(function (w) {
      add({ kind: 'blacklist', value: w, label: 'Убрать компанию «' + w + '» из исключений', priority: order('blacklist') });
    });
    if (Array.isArray(search.positions) && search.positions.length) {
      add({ kind: 'keywords', label: 'Снять ограничение по должностям', priority: order('keywords') });
    }
    if (Array.isArray(search.levels) && search.levels.length && search.levels.length < 5) {
      add({ kind: 'levels', label: 'Разрешить все уровни (junior–lead)', priority: order('level') });
    }
    if (Number(limits.job_min_score) > 0) {
      var next = Math.max(0, Math.round((Number(limits.job_min_score) - 1) * 10) / 10);
      add({ kind: 'score', label: 'Снизить порог Match Score до ' + next.toFixed(1), priority: order('score') });
    }
    if (search.only_with_salary) add({ kind: 'salary', label: 'Разрешить вакансии без зарплаты', priority: order('salary') });
    Object.keys(s.platform || {}).forEach(function (site) {
      var p = s.platform[site] || {};
      var min = Number(p.salary_min != null ? p.salary_min : (p.min_salary != null ? p.min_salary : 0));
      if (min > 0) add({ kind: 'platform-salary', platform: site, label: 'Снизить минимум зарплаты ' + (PLATFORMS[site] ? PLATFORMS[site].label : site) + ' до 0', priority: order('salary') });
    });
    (AUT.rules || []).filter(function (r) { return r.enabled && r.action === 'skip'; }).forEach(function (r) {
      add({ kind: 'rule', id: r.id, label: 'Отключить правило-пропуск «' + ruleConditionText(r) + '»', priority: order('rule') });
    });
    if (!actions.length) add({ kind: 'reset-soft', label: 'Сбросить Soft-веса к значениям по умолчанию', priority: 1 });
    actions.sort(function (a, b) { return (a.priority == null ? 99 : a.priority) - (b.priority == null ? 99 : b.priority); });
    return actions.slice(0, 4);
  }
  function zeroStateHtml(diff, compact) {
    var d = diff || { newCount: 0, filteredCount: 0, reasons: [] };
    var actions = relaxActionsFor(d);
    var topReasons = (d.reasons || []).slice(0, 3).map(function (r) {
      return '<span class="aut-reason neutral">' + esc(r.label) + ' · ' + r.count + '</span>';
    }).join('');
    var btns = actions.map(function (a) {
      return '<button type="button" class="aut-btn sm" data-aut="relax" data-kind="' + esc(a.kind) + '"' + (a.value != null ? ' data-value="' + esc(a.value) + '"' : '') + (a.id ? ' data-rule-id="' + esc(a.id) + '"' : '') + (a.platform ? ' data-platform="' + esc(a.platform) + '"' : '') + '>' + esc(a.label) + '</button>';
    }).join('');
    return '<div class="aut-zero' + (compact ? ' is-compact' : '') + '" data-aut-zero>' +
      '<div class="aut-zero-head"><span class="aut-zero-ic">' + icon('filter', compact ? 18 : 22) + '</span>' +
      '<div><h3>0 совпадений</h3><p>Текущие фильтры отсеяли все вакансии (' + (d.filteredCount || 0) + ' из ' + (d.total || 54) + '). Ослабьте один параметр — diff пересчитается сразу.</p></div></div>' +
      (topReasons ? '<div class="aut-zero-reasons">' + topReasons + '</div>' : '') +
      '<div class="aut-zero-actions">' + btns + '</div></div>';
  }
  function applyRelax(kind, opt) {
    var s = snap();
    if (!s) return;
    opt = opt || {};
    var changedPath = '';
    var desc = '';
    if (kind === 'stopword') {
      s.search.title_blacklist = (s.search.title_blacklist || []).filter(function (w) { return String(w) !== String(opt.value); });
      changedPath = 'search.title_blacklist'; desc = 'Убрано стоп-слово «' + opt.value + '»';
    } else if (kind === 'blacklist') {
      s.search.company_blacklist = (s.search.company_blacklist || []).filter(function (w) { return String(w) !== String(opt.value); });
      changedPath = 'search.company_blacklist'; desc = 'Убрана компания «' + opt.value + '» из исключений';
    } else if (kind === 'keywords') {
      s.search.positions = [];
      changedPath = 'search.positions'; desc = 'Снято ограничение по должностям';
    } else if (kind === 'levels') {
      s.search.levels = ['intern', 'junior', 'middle', 'senior', 'lead'];
      changedPath = 'search.levels'; desc = 'Разрешены все уровни';
    } else if (kind === 'score') {
      s.limits.job_min_score = Math.max(0, Math.round((Number(s.limits.job_min_score) - 1) * 10) / 10);
      if (s.limits.job_min_score > Number(s.limits.job_suitability_score)) s.limits.job_min_score = Number(s.limits.job_suitability_score);
      changedPath = 'limits.job_min_score'; desc = 'Порог Match Score снижен до ' + Number(s.limits.job_min_score).toFixed(1);
    } else if (kind === 'salary') {
      s.search.only_with_salary = false;
      changedPath = 'search.only_with_salary'; desc = 'Разрешены вакансии без зарплаты';
    } else if (kind === 'platform-salary') {
      var site = opt.platform;
      if (site && s.platform && s.platform[site]) {
        s.platform[site].salary_min = 0;
        if ('min_salary' in s.platform[site]) s.platform[site].min_salary = 0;
        if ('salary' in s.platform[site]) s.platform[site].salary = 0;
        changedPath = 'platform.' + site + '.salary_min'; desc = 'Снижен минимум зарплаты площадки';
      }
    } else if (kind === 'rule') {
      var rule = findRule(opt.id);
      if (rule) { rule.enabled = false; desc = 'Отключено правило «' + ruleConditionText(rule) + '»'; }
    } else if (kind === 'reset-soft') {
      AUT.filterPolicy = defaultFilterPolicy();
      desc = 'Soft-веса сброшены к значениям по умолчанию';
      saveAutomationRemote();
    }
    if (changedPath) {
      if (hub() && hub().queuePathSave) hub().queuePathSave(changedPath, 0);
      if (!live()) flushFilterBatch();
      else setTimeout(function () { flushFilterBatch(); }, 20);
    }
    saveState();
    refreshDiffUI(true);
    var panel = qs('#shPanel');
    if (panel && panel.dataset && panel.dataset.tab && hub() && hub().rerenderKeepScroll) {
      // перерисовать поля, чтобы значения совпали со snapshot
      hub().rerenderKeepScroll();
    }
    if (qs('#autOverlay [data-aut-view="dry-run"]')) {
      if (AUT.ui) AUT.ui.dryResult = computeDryRunLocal(50);
      renderDryRun();
    }
    captureVersion('Ослабление фильтра: ' + desc, { force: true });
    addLog('info', 'filters', '0 совпадений → ослабление: ' + desc);
    toast('<b>Фильтр ослаблен</b> — ' + esc(desc));
    scheduleAutoVersion('Ослабление фильтра: ' + desc);
  }
  function refreshZeroState() {
    var d = lastDiff || computeDiff();
    var panel = qs('#shPanel');
    if (!panel) return;
    var tab = panel.dataset ? panel.dataset.tab : 'general';
    var isGeneral = tab === 'general';
    var existing = qs('#aut-zero-state', panel);
    if (qs('.aut-platform-gate', panel) || qs('.aut-platform-gate-card', panel)) {
      if (existing) existing.remove();
      return;
    }
    if (d.newCount === 0 && !qs('.aut-local-error', panel)) {
      if (!existing) {
        var el = document.createElement('section');
        el.id = 'aut-zero-state';
        el.className = 'sh-card sh-col-12 aut-zero-card' + (isGeneral ? '' : ' aut-zero-card-tab');
        el.style.setProperty('--cat', '#C6A56F');
        var anchor = isGeneral ? (qs('#aut-rules-card', panel) || qs('#card-selection', panel)) : qs('.sh-bento', panel);
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(el, anchor);
        else panel.insertBefore(el, panel.firstChild);
        existing = el;
      }
      existing.innerHTML = '<div class="sh-card-body">' + zeroStateHtml(d, false) + '</div>';
    } else if (existing) {
      existing.remove();
    }
  }

  function reliabilityCardHtml() {
    var cfg = autCfg();
    var issues = collectIssues();
    return '<section class="sh-card sh-col-12 aut-reliability-card" id="aut-reliability-card" style="--cat:#7FA99B;--i:8" data-search="валидация надёжность ретраи прокси схема pydantic json schema дополнительно">' +
      '<div class="sh-card-head">' +
      '<span class="sh-ic" style="--ic:#7FA99B">' + icon('shield', 20) + '</span>' +
      '<div class="sh-card-titles"><div class="sh-card-title">Надёжность и валидация<span class="sh-card-badge">UI + Pydantic / JSON Schema</span></div>' +
      '<div class="sh-card-sub">Единая схема проверки: битая секция блокирует только своё сохранение, остальные настройки сохраняются</div></div>' +
      '<button type="button" class="aut-btn sm aut-card-head-btn" data-aut="open-advanced">' + icon('sliders', 12) + ' Дополнительно</button>' +
      '</div><div class="sh-card-body">' +
      '<details class="aut-adv aut-rel-adv"><summary>Дополнительно: интервал ретраев и прокси</summary>' +
      '<div class="aut-rel-grid">' +
      '<div class="aut-rel-field" data-aut-field-wrap="retry">' +
      '<div class="aut-field-label"><span>Интервал ретраев</span><span class="aut-field-hint">пустой интервал запрещён</span></div>' +
      '<div class="aut-retry-row">' +
      '<div class="aut-input-wrap"><input class="aut-input" type="number" min="1" max="3600" step="1" value="' + esc(cfg.retry_interval_min == null ? '' : cfg.retry_interval_min) + '" data-aut-input="retry_interval_min" aria-label="Минимальный интервал ретраев, сек"><em>от, сек</em></div>' +
      '<span class="aut-retry-dash">—</span>' +
      '<div class="aut-input-wrap"><input class="aut-input" type="number" min="1" max="3600" step="1" value="' + esc(cfg.retry_interval_max == null ? '' : cfg.retry_interval_max) + '" data-aut-input="retry_interval_max" aria-label="Максимальный интервал ретраев, сек"><em>до, сек</em></div>' +
      '</div></div>' +
      '<div class="aut-rel-field" data-aut-field-wrap="proxy">' +
      '<div class="aut-field-label"><span>Прокси для площадок</span><span class="aut-field-hint">http(s):// или socks5://</span></div>' +
      '<div class="aut-input-wrap"><input class="aut-input" type="text" value="' + esc(cfg.proxy_url || '') + '" placeholder="http://user:pass@host:8080 или socks5://host:1080" data-aut-input="proxy_url" aria-label="URL прокси" autocomplete="off" spellcheck="false"><em>proxy</em></div>' +
      '</div></div></details>' +
      '<div class="aut-validation-summary' + (issues.length ? ' has-errors' : '') + '" data-aut="validation-summary">' + validationSummaryInner(issues) + '</div>' +
      '<div class="aut-schema-chips" aria-label="Схема валидации">' +
      schemaChip('min_salary ≤ max_salary', issues.some(function (i) { return i.code === 'salary_range'; })) +
      schemaChip('retry interval > 0', issues.some(function (i) { return i.code === 'retry_interval_empty' || i.code === 'retry_interval_order'; })) +
      schemaChip('proxy URL', issues.some(function (i) { return i.code === 'proxy_url_invalid'; })) +
      schemaChip('match_score ≤ suitability', issues.some(function (i) { return i.code === 'score_range'; })) +
      schemaChip('окна парсинга/отправки', issues.some(function (i) { return i.code === 'window_time'; })) +
      schemaChip('debounce ≥ 100 мс', issues.some(function (i) { return i.code === 'batch_timing'; })) +
      '</div>' +
      '<div class="aut-card-footnote">' + icon('sliders', 13) + '<span>Редкие параметры — веса Soft-фильтров, debounce и шаблоны писем — вынесены в <button type="button" class="aut-link" data-aut="open-advanced">«Дополнительно»</button>. Клиентская валидация синхронизирована с Pydantic-схемами <code>settings_automation.py</code>.</span></div>' +
      '</div></section>';
  }
  function validationSummaryInner(issues) {
    if (!issues.length) return icon('check', 14) + '<span>Схема валидна — все секции можно сохранять.</span>';
    var auto = issues.filter(function (i) { return i.section === 'automation'; });
    var text = issues.map(function (i) { return esc(i.message); }).join(' · ');
    return icon('alert', 14) + '<span><b>Валидация:</b> ' + text + (auto.length ? ' · сохранение этой секции заблокировано.' : ' · битая секция не сохранится.') + '</span>';
  }
  function schemaChip(label, bad) {
    return '<span class="aut-schema-chip' + (bad ? ' err' : ' ok') + '">' + icon(bad ? 'alert' : 'check', 10) + esc(label) + '</span>';
  }
  function renderRulesList() {
    var list = qs('#autRuleList');
    if (list) list.innerHTML = rulesListHtml();
    var cnt = qs('[data-aut="rules-count"]');
    if (cnt) cnt.textContent = AUT.rules.filter(function (r) { return r.enabled; }).length + ' активных';
  }
  function renderPriorityList() {
    var list = qs('#autPriorityList');
    if (list) list.innerHTML = priorityListHtml();
  }
  function aiToolsHtml() {
    return '<div class="aut-ai-tools">' +
      '<div class="aut-ai-tools-note">' + icon('lock', 12) + ' Ключи показываются как <code>••••••••abcd</code> и не попадают в логи/экспорт без флага.</div>' +
      '<button type="button" class="aut-btn sm" data-aut="open-health">' + icon('key', 12) + ' Проверить все ключи и сессии</button>' +
      '</div>';
  }

  /* ────────────────────────────── health banners / error boundary ────────────────────────────── */
  function healthBannerHtml(platform) {
    var h = healthOf(platform);
    var info = platform === 'llm' ? { label: 'LLM', short: 'LLM' } : (PLATFORMS[platform] || { label: platform, short: platform });
    var state = h.state || 'ok';
    var checked = h.checkedAt ? ' · проверено ' + esc(fmtDate(h.checkedAt)) : '';
    var draftInfo = '';
    var tab = PLATFORM_TO_TAB[platform];
    if (tab && AUT.drafts[tab] && AUT.drafts[tab].dirty) {
      var count = Object.keys(AUT.drafts[tab].values || {}).length;
      draftInfo = '<div class="aut-health-sub">Черновик вкладки сохранён отдельно' + (count ? ' (' + count + ' пол.)' : '') + ' · правки других вкладок не затронуты.</div>';
    }
    var accountChip = platform === 'llm' ? '' : accountChipHtml(platform);
    if (state === 'ok') {
      return '<div class="aut-health-ok"><span class="aut-badge ok">Активна</span><span class="aut-health-ok-txt">' + esc(info.label) + ' · автопауза не требуется' + checked + '</span>' +
        accountChip +
        '<span class="aut-health-trend">' + sparklineHtml(platform) + '</span>' +
        '<button type="button" class="aut-link" data-aut="open-health">Проверить</button></div>';
    }
    var isError = state === 'error';
    var title = isError
      ? esc(info.label) + ': ' + esc(h.reason || 'ошибка парсера')
      : esc(info.label) + ': ' + esc(h.reason || 'автопауза');
    return '<div class="aut-health-banner' + (isError ? ' is-error' : '') + '" data-aut-health="' + esc(platform) + '">' +
      '<span class="aut-health-ic">' + icon(isError ? 'alert' : 'pause', 17) + '</span>' +
      '<div class="aut-health-body">' +
      '<div class="aut-health-title">' + title + '<span class="aut-badge ' + (isError ? 'err' : 'warn') + '">' + (isError ? 'Парсер: ошибка' : 'Paused') + '</span></div>' +
      '<div class="aut-health-sub">' + (isError ? 'Локальный error-boundary: сбой этой площадки не сбрасывает черновики других вкладок.' : 'Автопауза по сигналу здоровья: площадка не запускается до снятия паузы.') + checked + '</div>' +
      draftInfo +
      '</div>' +
      accountChip +
      '<span class="aut-health-trend">' + sparklineHtml(platform) + '</span>' +
      '<div class="aut-health-actions">' +
      '<button type="button" class="aut-btn sm" data-aut="health-retry" data-platform="' + esc(platform) + '">' + icon('refresh', 12) + ' Повторить проверку</button>' +
      '<button type="button" class="aut-btn primary sm" data-aut="health-unpause" data-platform="' + esc(platform) + '">' + icon('play', 12) + ' Снять паузу</button>' +
      (draftInfo ? '<button type="button" class="aut-btn ghost sm" data-aut="draft-reset" data-draft-tab="' + esc(tab) + '">Сбросить черновик вкладки</button>' : '') +
      '</div></div>';
  }
  function errorBoundaryHtml(tab, err) {
    var msg = err && err.message ? err.message : String(err || 'Неизвестная ошибка');
    return '<div class="sh-card aut-local-error" data-aut-error-boundary="' + esc(tab || '') + '">' +
      '<h3>Раздел временно недоступен</h3>' +
      '<p>Изолированный сбой модуля «' + esc(TAB_LABELS[tab] || tab || 'раздел') + '». Несохранённые черновики остальных площадок не сброшены.</p>' +
      '<code>' + esc(redactText(msg)) + '</code>' +
      '<div class="aut-local-error-actions" style="margin-top:12px">' +
      '<button type="button" class="aut-btn primary sm" data-aut="panel-retry" data-panel-tab="' + esc(tab || '') + '">' + icon('refresh', 12) + ' Повторить</button>' +
      '<button type="button" class="aut-btn sm" data-aut="draft-reset" data-draft-tab="' + esc(tab || '') + '">Сбросить черновик вкладки</button>' +
      '</div></div>';
  }
  function healthHostHtml(tab) {
    if (tab === 'general') {
      var llm = healthOf('llm');
      return llm.state === 'ok' ? '' : '<div class="aut-hero-banner-wrap" data-aut-health-host="llm">' + healthBannerHtml('llm') + '</div>';
    }
    var platform = TAB_TO_PLATFORM[tab];
    if (!platform) return '';
    return '<div class="aut-platform-status" data-aut-health-host="' + esc(platform) + '">' + healthBannerHtml(platform) + '</div>';
  }

  /* ────────────────────────────── panel injection / decoration ────────────────────────────── */
  function refreshHealthHost(panel, tab) {
    if (!panel) return;
    var bento = qs('.sh-bento', panel);
    if (!bento) return;
    if (tab === 'general') {
      var host = qs('[data-aut-health-host="llm"]', panel);
      if (healthOf('llm').state === 'ok') {
        if (host) host.remove();
        return;
      }
      if (host) { host.innerHTML = healthBannerHtml('llm'); return; }
      var wrap = document.createElement('div');
      wrap.className = 'aut-hero-banner-wrap';
      wrap.dataset.autHealthHost = 'llm';
      wrap.innerHTML = healthBannerHtml('llm');
      bento.parentNode.insertBefore(wrap, bento);
      return;
    }
    var platform = TAB_TO_PLATFORM[tab];
    if (!platform) return;
    var phost = qs('[data-aut-health-host="' + platform + '"]', panel);
    if (!platformConnectedInSnap(platform)) {
      if (phost) phost.remove();
      return;
    }
    if (phost) { phost.innerHTML = healthBannerHtml(platform); return; }
    bento.insertAdjacentHTML('beforebegin', '<div class="aut-platform-status" data-aut-health-host="' + esc(platform) + '">' + healthBannerHtml(platform) + '</div>');
  }
  function injectExtensions(panel, tab) {
    if (!panel) return;
    if (tab === 'general') {
      var bento = qs('.sh-bento', panel);
      if (!bento) return;
      refreshHealthHost(panel, 'general');
      var selection = qs('#card-selection', panel);
      var insertBeforeSelection = function (html, id) {
        if (qs('#' + id, panel)) return;
        if (selection) selection.insertAdjacentHTML('beforebegin', html);
        else bento.insertAdjacentHTML('beforeend', html);
      };
      insertBeforeSelection(rulesCardHtml(), 'aut-rules-card');
      insertBeforeSelection(priorityCardHtml(), 'aut-priority-card');
      insertBeforeSelection(policyCardHtml(), 'aut-policy-card');
      insertBeforeSelection(windowsCardHtml(), 'aut-windows-card');
      insertBeforeSelection(quotasCardHtml(), 'aut-quotas-card');
      var limitsCard = qs('#card-limits', panel);
      if (!qs('#aut-bindings-card', panel)) {
        if (limitsCard) limitsCard.insertAdjacentHTML('beforebegin', bindingsCardHtml());
        else bento.insertAdjacentHTML('beforeend', bindingsCardHtml());
      }
      var notes = qs('#card-notes', panel);
      if (!qs('#aut-reliability-card', panel)) {
        if (notes) notes.insertAdjacentHTML('beforebegin', reliabilityCardHtml());
        else bento.insertAdjacentHTML('beforeend', reliabilityCardHtml());
      }
      var aiBody = qs('#card-ai .sh-card-body', panel);
      if (aiBody && !qs('.aut-ai-tools', aiBody)) aiBody.insertAdjacentHTML('beforeend', aiToolsHtml());
    } else {
      var bento2 = qs('.sh-bento', panel);
      if (bento2 && TAB_TO_PLATFORM[tab]) refreshHealthHost(panel, tab);
    }
  }
  var FILTER_POLICY_BADGES = {
    general: [
      { sel: '[data-sh-group="search-formats"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-multi="search.levels"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-multi="search.employment_types"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-select="search.posted_within_days"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-toggle="search.only_with_salary"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-toggle="search.apply_once_at_company"]', cls: 'hard', label: 'Hard' },
      { sel: '[data-sh-chip-box="search.positions"]', cls: 'hard', label: 'Hard' },
      { sel: '[data-sh-chip-box="search.title_blacklist"]', cls: 'hard', label: 'Hard' },
      { sel: '[data-sh-chip-box="search.company_blacklist"]', cls: 'hard', label: 'Hard' }
    ],
    platform: [
      { sel: '[data-sh-chip-box$=".search_positions"]', cls: 'hard', label: 'Hard' },
      { sel: '[data-sh-select$=".qualification"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-select$=".employment_type"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-select$=".schedule"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-input$=".salary_min"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-input$=".salary_max"]', cls: 'soft', label: 'Soft' },
      { sel: '[data-sh-toggle$=".filter_remote"]', cls: 'soft', label: 'Soft' }
    ]
  };
  function addPolicyBadge(host, cls, label) {
    if (!host) return;
    var labelEl = qs('.sh-field-label', host) || qs('.sh-row-title', host) || qs('.aut-field-label', host);
    if (!labelEl || qs('[data-aut-policy-badge]', labelEl)) return;
    var span = document.createElement('span');
    span.className = 'aut-policy-badge ' + cls;
    span.dataset.autPolicyBadge = '1';
    span.textContent = label;
    span.title = cls === 'hard' ? 'Hard-фильтр: жёсткий отсев' : 'Soft-фильтр: влияет на Match Score';
    if (labelEl.tagName === 'DIV') {
      var wrap = document.createElement('span');
      wrap.className = 'aut-label-with-badge';
      labelEl.appendChild(wrap);
      wrap.appendChild(span);
    } else {
      labelEl.appendChild(span);
    }
  }
  function decorateFilterBadges(panel, tab) {
    if (!panel) return;
    var defs;
    if (tab === 'general') defs = FILTER_POLICY_BADGES.general;
    else if (TAB_TO_PLATFORM[tab]) defs = FILTER_POLICY_BADGES.platform;
    else return;
    defs.forEach(function (d) {
      qsa(d.sel, panel).forEach(function (el) {
        var host = el.closest('.sh-field') || el.closest('.sh-row') || el.closest('.sh-mini-field') || el.parentElement;
        addPolicyBadge(host, d.cls, d.label);
      });
    });
  }
  function decorateProgressiveDisclosure(panel, tab) {
    if (!panel) return;
    var wrapIntoDetails = function (cardSel, nodeSel, summaryText, key) {
      var card = qs(cardSel, panel);
      if (!card) return;
      var body = qs('.sh-card-body', card);
      if (!body || qs('[data-aut-rare="' + key + '"]', body)) return;
      var rawNodes = qsa(nodeSel, body).filter(function (n) { return !n.closest('[data-aut-rare]') && !n.closest('details.sh-adv'); });
      var nodes = [];
      rawNodes.forEach(function (n) {
        var box = n.matches && n.matches('button[data-sh-toggle], button[data-sh-choose]') ? (n.closest('.sh-row') || n.closest('.sh-field') || n) : n;
        if (box && nodes.indexOf(box) < 0) nodes.push(box);
      });
      if (!nodes.length) return;
      var det = document.createElement('details');
      det.className = 'aut-adv aut-rare-block';
      det.dataset.autRare = key;
      det.innerHTML = '<summary>' + esc(summaryText) + '</summary><div class="aut-rare-body"></div>';
      var host = qs('.aut-rare-body', det);
      var first = nodes[0];
      first.parentNode.insertBefore(det, first);
      nodes.forEach(function (n) { host.appendChild(n); });
      body.appendChild(det);
    };
    if (tab === 'hh') {
      wrapIntoDetails('#hh-schedule', '[data-sh-toggle="hh.schedule.bump"], [data-sh-toggle="hh.schedule.reply"], [data-sh-toggle="hh.schedule.notify"]', 'Дополнительно: поднятие резюме и автоответы', 'hh-extra');
    } else if (tab === 'telegram') {
      wrapIntoDetails('#tg-watch', '.sh-mini-grid.sh-mini-grid-3', 'Дополнительно: глубина истории и лимиты постов', 'tg-watch-extra');
      wrapIntoDetails('#tg-auto', '.sh-mini-grid:not(.sh-mini-grid-3), .sh-field', 'Дополнительно: задержки и шаблон сообщения', 'tg-auto-extra');
    }
    qsa('.aut-rare-block', panel).forEach(function (det) {
      if (qs('.aut-invalid', det)) det.open = true;
    });
  }
  function decorateDistributionSparklines(panel) {
    if (!panel) return;
    qsa('[data-sh-dist-row]', panel).forEach(function (row) {
      var id = row.dataset.shDistRow;
      var plat = qs('.sh-dist-plat', row);
      if (!plat || !id || qs('.aut-dist-spark', plat)) return;
      var span = document.createElement('span');
      span.className = 'aut-dist-spark';
      span.innerHTML = sparklineHtml(id);
      plat.appendChild(span);
    });
  }
  var OVERRIDES = [
    { tab: 'habr', type: 'chips', path: 'platform.habr_career.search_positions', globalPath: 'search.positions' },
    { tab: 'linkedin', type: 'chips', path: 'platform.linkedin.search_positions', globalPath: 'search.positions' },
    { tab: 'avito', type: 'chips', path: 'platform.avito.search_positions', globalPath: 'search.positions' },
    { tab: 'linkedin', type: 'input', path: 'limits.linkedin_daily_application_limit', globalPath: 'limits.daily_application_limit' },
    { tab: 'hh', type: 'input', path: 'hh.schedule.per_day', globalPath: 'limits.daily_application_limit' },
    { tab: 'habr', type: 'toggle', path: 'platform.habr_career.filter_remote', globalPath: 'search.remote' }
  ];
  function sameValue(a, b) {
    if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a || []) === JSON.stringify(b || []);
    if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b;
    if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
    return String(a == null ? '' : a) === String(b == null ? '' : b);
  }
  function decorateOverrides(panel, tab) {
    if (!panel) return;
    var s = snap();
    if (!s) return;
    OVERRIDES.filter(function (o) { return o.tab === tab; }).forEach(function (o) {
      var cur = getPath(s, o.path);
      var glob = getPath(s, o.globalPath);
      var inherited = o.type === 'chips' ? (!Array.isArray(cur) || cur.length === 0) : false;
      var differs = !inherited && !sameValue(cur, glob);
      if (o.type === 'chips') {
        var box = qs('.sh-chip-box[data-sh-chip-box="' + o.path + '"]', panel);
        if (!box) return;
        var field = box.closest('.sh-field');
        if (!field) return;
        qsa('.aut-override-row', field).forEach(function (x) { x.remove(); });
        var row = document.createElement('div');
        row.className = 'aut-override-row';
        if (differs) {
          row.innerHTML = '<span class="aut-badge override" title="Значение отличается от общего">Override</span>' +
            '<button type="button" class="aut-link" data-aut="reset-global" data-path="' + esc(o.path) + '" data-global="' + esc(o.globalPath) + '">Reset to global</button>';
        } else if (inherited) {
          row.innerHTML = '<span class="aut-inherit-note">Наследует общие: ' + esc((Array.isArray(glob) ? glob.slice(0, 2).join(', ') : '') || 'все должности') + '</span>';
        }
        var label = qs('.sh-field-label', field);
        if (label && label.nextSibling) field.insertBefore(row, label.nextSibling); else field.insertBefore(row, box);
      } else if (o.type === 'input') {
        var input = qs('[data-sh-input="' + o.path + '"]', panel);
        if (!input) return;
        var wrap = input.closest('.sh-mini-field') || input.closest('.sh-field') || input.closest('.sh-row');
        if (!wrap) return;
        qsa('.aut-override-row', wrap).forEach(function (x) { x.remove(); });
        if (!differs) return;
        var row2 = document.createElement('div');
        row2.className = 'aut-override-row';
        row2.innerHTML = '<span class="aut-badge override" title="Отличается от общего лимита">Override</span>' +
          '<button type="button" class="aut-link" data-aut="reset-global" data-path="' + esc(o.path) + '" data-global="' + esc(o.globalPath) + '">Reset to global</button>';
        wrap.appendChild(row2);
      } else if (o.type === 'toggle') {
        var sw = qs('[data-sh-toggle="' + o.path + '"]', panel);
        if (!sw) return;
        var r = sw.closest('.sh-row');
        var textWrap = r ? qs('.sh-row-text', r) : null;
        if (!textWrap) return;
        qsa('.aut-override-row', textWrap).forEach(function (x) { x.remove(); });
        if (!differs) return;
        var orow = document.createElement('div');
        orow.className = 'aut-override-row';
        orow.innerHTML = '<span class="aut-badge override" title="Отличается от общей настройки">Override</span>' +
          '<button type="button" class="aut-link" data-aut="reset-global" data-path="' + esc(o.path) + '" data-global="' + esc(o.globalPath) + '">Reset to global</button>';
        textWrap.appendChild(orow);
      }
    });
  }
  function lookupFieldElement(issue) {
    if (issue.field === 'retry_min' || issue.field === 'retry_max' || issue.field === 'proxy_url') {
      var key = issue.field === 'retry_min' ? 'retry_interval_min' : (issue.field === 'retry_max' ? 'retry_interval_max' : 'proxy_url');
      var el = qs('[data-aut-input="' + key + '"]');
      return el ? { control: el, container: el.closest('.aut-rel-field') || el.parentElement } : null;
    }
    if (issue.field === 'window_parse' || issue.field === 'window_send') {
      var kind = issue.field === 'window_parse' ? 'parse' : 'send';
      var box = qs('[data-aut-window-box="' + kind + '"]');
      return box ? { control: qs('[data-aut-window="' + kind + '-start"]', box) || box, container: box } : null;
    }
    if (issue.field === 'batch_debounce') {
      var bi = qs('[data-aut-input="batch_debounce"]');
      return bi ? { control: bi, container: bi.closest('.aut-rel-field') || bi.parentElement } : null;
    }
    if (issue.field && issue.field.indexOf('soft_') === 0) {
      var sw = qs('[data-aut-soft="' + issue.field.slice(5) + '"]');
      return sw ? { control: sw, container: sw.closest('.aut-rel-field') || sw.parentElement } : null;
    }
    var sel = '[data-sh-input="' + issue.field + '"], [data-sh-select="' + issue.field + '"], [data-sh-toggle="' + issue.field + '"]';
    var ctrl = qs(sel);
    if (!ctrl) return null;
    var cont = ctrl.closest('.sh-mini-field') || ctrl.closest('.sh-field') || ctrl.closest('.sh-row') || ctrl.parentElement;
    return { control: ctrl, container: cont };
  }
  function paintValidation(issuesOverride) {
    var issues = issuesOverride || collectIssues();
    AUT.lastIssues = issues;
    // clear old markers (keep settings-hub's own .is-error untouched)
    qsa('.aut-invalid').forEach(function (el) { el.classList.remove('aut-invalid'); });
    qsa('.aut-input-wrap.invalid').forEach(function (el) { el.classList.remove('invalid'); });
    qsa('.aut-field-error').forEach(function (el) { el.remove(); });
    qsa('.aut-section-error').forEach(function (el) { el.remove(); });
    qsa('.aut-card-error').forEach(function (el) { el.classList.remove('aut-card-error'); });
    var byCard = {};
    issues.forEach(function (issue) {
      var found = lookupFieldElement(issue);
      if (!found) return;
      var ctrl = found.control;
      var cont = found.container;
      cont.classList.add('aut-invalid');
      ctrl.classList.add('aut-invalid');
      if (ctrl.closest('.aut-input-wrap')) ctrl.closest('.aut-input-wrap').classList.add('invalid');
      var errEl = document.createElement('div');
      errEl.className = 'aut-field-error';
      errEl.textContent = issue.message;
      if (cont.classList.contains('sh-row')) cont.insertAdjacentElement('afterend', errEl);
      else cont.appendChild(errEl);
      var card = cont.closest('.sh-card') || (issue.section === 'automation' ? qs('.aut-reliability-card') : null);
      if (card) {
        card.classList.add('aut-card-error');
        var cid = card.id || ('card-' + Math.random().toString(36).slice(2, 7));
        card.id = cid;
        if (!byCard[cid]) byCard[cid] = { card: card, messages: [] };
        byCard[cid].messages.push(issue.message);
      }
    });
    Object.keys(byCard).forEach(function (cid) {
      var row = byCard[cid];
      var body = qs('.sh-card-body', row.card) || row.card;
      var div = document.createElement('div');
      div.className = 'aut-section-error';
      div.innerHTML = icon('alert', 13) + '<span><b>Секция не сохранена:</b> ' + esc(row.messages.join(' · ')) + '</span>';
      body.insertBefore(div, body.firstChild);
    });
    if (issues.some(function (i) { return i.section === 'automation'; })) {
      var relAdv = qs('#aut-reliability-card details.aut-rel-adv');
      if (relAdv) relAdv.open = true;
    }
    var summary = qs('[data-aut="validation-summary"]');
    if (summary) {
      summary.classList.toggle('has-errors', !!issues.length);
      summary.innerHTML = validationSummaryInner(issues);
    }
    qsa('.aut-schema-chip').forEach(function (chip) { /* status handled on re-render; update classes lazily */ });
    if (qs('.aut-reliability-card')) {
      var chips = qsa('.aut-schema-chips .aut-schema-chip', qs('.aut-reliability-card'));
      if (chips.length === 4) {
        var flags = [
          issues.some(function (i) { return i.code === 'salary_range'; }),
          issues.some(function (i) { return i.code === 'retry_interval_empty' || i.code === 'retry_interval_order'; }),
          issues.some(function (i) { return i.code === 'proxy_url_invalid'; }),
          issues.some(function (i) { return i.code === 'score_range'; })
        ];
        chips.forEach(function (c, i) { c.classList.toggle('err', flags[i]); c.classList.toggle('ok', !flags[i]); });
      }
    }
    var head = qs('#shHeaderState');
    if (head) {
      if (issues.length) {
        head.textContent = 'Сохранено частично · ошибок: ' + issues.length;
        head.classList.add('error');
        var dot = qs('#shSaveDot');
        if (dot) dot.style.background = '#FF5B3A';
      } else if (head.classList.contains('error') && /ошибок/.test(head.textContent || '')) {
        head.textContent = 'Все изменения сохранены';
        head.classList.remove('error');
      }
    }
  }
  function reapplyHeaderValidation() {
    var head = qs('#shHeaderState');
    if (!head) return;
    var issues = collectIssues();
    if (issues.length) {
      var txt = 'Сохранено частично · ошибок: ' + issues.length;
      if (head.textContent !== txt) head.textContent = txt;
      if (!head.classList.contains('error')) head.classList.add('error');
      var dot = qs('#shSaveDot');
      if (dot && dot.style.background !== 'rgb(255, 91, 58)') dot.style.background = '#FF5B3A';
    }
  }
  function observeHeaderValidation() {
    var head = qs('#shHeaderState');
    if (!head || head.dataset.autObserved === '1') return;
    head.dataset.autObserved = '1';
    new MutationObserver(function () {
      reapplyHeaderValidation();
    }).observe(head, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  function decorateDirtyFromDrafts(panel, tab) {
    if (!panel || !AUT.drafts[tab] || !AUT.drafts[tab].dirty) return;
    var values = AUT.drafts[tab].values || {};
    Object.keys(values).forEach(function (path) {
      var el = qs('[data-sh-input="' + path + '"], [data-sh-select="' + path + '"]', panel);
      if (!el) return;
      var cont = el.closest('.sh-mini-field') || el.closest('.sh-field') || el.closest('.sh-row');
      if (cont) cont.classList.add('aut-dirty');
    });
  }
  function onPanelRendered(panel, tab) {
    if (!panel) return;
    try {
      injectExtensions(panel, tab);
      decorateOverrides(panel, tab);
      decorateFilterBadges(panel, tab);
      decorateProgressiveDisclosure(panel, tab);
      decorateDistributionSparklines(panel);
      decorateDirtyFromDrafts(panel, tab);
      var issues = collectIssues();
      paintValidation(issues);
      updateTabIndicators();
      ensureHeaderTools();
      refreshDiffUI(true);
      updateWindowsUI();
      updateQuotaUI();
    } catch (e) {
      /* our layer must never break settings hub */
      console.error('[settings-automation] decorate failed', e);
    }
  }

  /* ────────────────────────────── panel mutation observer ────────────────────────────── */
  var decorateScheduled = 0;
  function scheduleDecorate() {
    clearTimeout(decorateScheduled);
    decorateScheduled = setTimeout(function () {
      ensureHeaderTools();
      ensureDiffBar();
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) {
        // re-inject only missing extension nodes; safe/idempotent
        var tab = panel.dataset.tab;
        var needs = false;
        if (tab === 'general') needs = !qs('#aut-rules-card', panel) && !!qs('.sh-bento', panel) && !qs('.aut-local-error', panel);
        else if (TAB_TO_PLATFORM[tab]) needs = !!qs('.sh-bento', panel) && !qs('[data-aut-health-host]', panel);
        if (needs) onPanelRendered(panel, tab);
        else {
          decorateOverrides(panel, tab);
          paintValidation();
          updateTabIndicators();
        }
      }
      renderRulesListIfNeeded();
    }, 30);
  }
  function renderRulesListIfNeeded() {
    // If panel was re-rendered while a rule update was pending, lists already injected with current state.
  }
  function observeDom() {
    var setEl = document.getElementById('set');
    if (!setEl) return;
    var obs = new MutationObserver(function (mutations) {
      var relevant = false;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.target && (m.target.id === 'shPanel' || m.target.id === 'shRoot' || m.target === setEl || (m.target.classList && m.target.classList.contains('sh-hero')))) {
          relevant = true; break;
        }
        if (m.type === 'attributes' && m.target && m.target.id === 'set') { relevant = true; break; }
      }
      if (relevant) scheduleDecorate();
    });
    obs.observe(setEl, { childList: true, subtree: false, attributes: true, attributeFilter: ['hidden'] });
    var panel = qs('#shPanel');
    if (panel) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].type === 'childList') { scheduleDecorate(); break; }
        }
      }).observe(panel, { childList: true });
    }
  }

  /* ────────────────────────────── profiles automation state ────────────────────────────── */
  function activeProfileId() {
    var b = hub();
    var p = b && b.getProfiles ? b.getProfiles() : null;
    return (p && p.active) || AUT.activeProfileId || '__default__';
  }
  function stateBundle() {
    return {
      rules: clone(AUT.rules),
      priority: clone(AUT.priority),
      automationConfig: clone(AUT.automationConfig),
      filterPolicy: clone(AUT.filterPolicy),
      bindings: clone(AUT.bindings),
      resumes: clone(AUT.resumes),
      letterTemplates: clone(AUT.letterTemplates),
      windows: clone(AUT.windows),
      quotas: clone(AUT.quotas),
      batching: clone(AUT.batching)
    };
  }
  function applyStateBundle(st) {
    if (!st) return;
    if (Array.isArray(st.rules)) AUT.rules = clone(st.rules);
    if (Array.isArray(st.priority)) AUT.priority = normalizePriority(st.priority);
    if (st.automationConfig) AUT.automationConfig = Object.assign(defaultAutomationConfig(), st.automationConfig);
    if (st.filterPolicy) {
      AUT.filterPolicy = Object.assign(defaultFilterPolicy(), st.filterPolicy);
      AUT.filterPolicy.softWeights = Object.assign(defaultFilterPolicy().softWeights, st.filterPolicy.softWeights || {});
    }
    if (Array.isArray(st.bindings)) AUT.bindings = clone(st.bindings);
    if (Array.isArray(st.resumes)) AUT.resumes = clone(st.resumes);
    if (Array.isArray(st.letterTemplates)) AUT.letterTemplates = clone(st.letterTemplates);
    if (st.windows) {
      AUT.windows = Object.assign(defaultWindows(), st.windows);
      AUT.windows.parse = Object.assign(defaultWindows().parse, st.windows.parse || {});
      AUT.windows.send = Object.assign(defaultWindows().send, st.windows.send || {});
    }
    if (st.quotas) {
      AUT.quotas = Object.assign(defaultQuotas(), st.quotas);
      Object.keys(defaultQuotas()).forEach(function (k) {
        if (st.quotas[k]) AUT.quotas[k] = Object.assign(defaultQuotas()[k], st.quotas[k]);
      });
    }
    if (st.batching) AUT.batching = Object.assign(defaultBatching(), st.batching);
  }
  function ensureProfileState(id) {
    if (!id) id = '__default__';
    if (!AUT.profileStates[id]) AUT.profileStates[id] = stateBundle();
    return AUT.profileStates[id];
  }
  function onProfileEvent(kind, id, extra) {
    var prev = AUT.activeProfileId || '__default__';
    if (kind === 'applied') {
      if (AUT.rules && prev) AUT.profileStates[prev] = stateBundle();
      if (id) {
        var st = AUT.profileStates[id];
        if (!st) {
          st = stateBundle();
          AUT.profileStates[id] = st;
        } else {
          applyStateBundle(st);
          AUT.automationDraft = null;
        }
        AUT.activeProfileId = id;
      }
      saveState();
      refreshDiffUI(true);
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
      captureVersion('Применён профиль «' + profileName(id) + '»', { force: true });
    } else if (kind === 'forked') {
      var src = extra && extra.sourceId ? extra.sourceId : (prev || '__default__');
      var sourceState = AUT.profileStates[src] || stateBundle();
      if (id) {
        AUT.profileStates[id] = clone(sourceState);
        AUT.activeProfileId = id;
      }
      saveState();
      refreshDiffUI(true);
      captureVersion('Fork профиля: создана копия с правилами и фильтрами', { force: true });
    } else if (kind === 'created') {
      if (id) {
        AUT.profileStates[id] = stateBundle();
        AUT.activeProfileId = id;
      }
      saveState();
      captureVersion('Создан новый профиль настроек', { force: true });
    } else if (kind === 'deleted') {
      if (id) delete AUT.profileStates[id];
      if (AUT.activeProfileId === id) AUT.activeProfileId = activeProfileId();
      saveState();
    }
  }
  function profileName(id) {
    var b = hub();
    var arr = b && b.getProfiles ? ((b.getProfiles().profiles) || []) : [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i].name;
    return id === '__default__' ? 'Текущие настройки' : (id || '—');
  }

  /* ────────────────────────────── versions history ────────────────────────────── */
  function sanitizeSnapshotForStore(s) {
    var src = s || {};
    var previews = {};
    if (src.llm && src.llm.api_key_previews) {
      Object.keys(src.llm.api_key_previews).forEach(function (k) {
        previews[k] = maskPreviewString(src.llm.api_key_previews[k]);
      });
    }
    var c = clone(sanitizeDeep(src, false));
    if (c.llm && Object.keys(previews).length) c.llm.api_key_previews = previews;
    return c;
  }
  function payloadSignature(snapObj, automation) {
    var s = sanitizeDeep(snapObj || {}, false);
    var a = {
      rules: (automation && automation.rules) || AUT.rules,
      priority: (automation && automation.priority) || AUT.priority,
      config: (automation && automation.automationConfig) || AUT.automationConfig
    };
    return JSON.stringify(s) + '|' + JSON.stringify(a);
  }
  function currentPayload() {
    return {
      snapshot: sanitizeSnapshotForStore(snap()),
      automation: Object.assign({}, stateBundle(), {
        rules: clone(AUT.rules),
        priority: clone(AUT.priority),
        automationConfig: clone(autCfg()),
        platformHealth: clone(AUT.platformHealth),
        bindings: clone(AUT.bindings),
        letterTemplates: clone(AUT.letterTemplates),
        filterPolicy: clone(AUT.filterPolicy),
        windows: clone(AUT.windows),
        quotas: clone(AUT.quotas),
        batching: clone(AUT.batching)
      })
    };
  }
  function seedVersions() {
    if (AUT.versions && AUT.versions.length) return;
    var baseSnap = sanitizeSnapshotForStore(snap());
    if (!baseSnap || !baseSnap.llm) return;
    var now = Date.now();
    var mk = function (minutesAgo, desc, mutate) {
      var s = clone(baseSnap);
      if (mutate) mutate(s);
      var auto = Object.assign({}, stateBundle(), { platformHealth: clone(AUT.platformHealth) });
      if (mutate) mutate.automation = auto;
      return {
        id: 'v_' + (now - minutesAgo * 60000).toString(36) + '_' + Math.random().toString(36).slice(2, 5),
        at: new Date(now - minutesAgo * 60000).toISOString(),
        description: desc,
        snapshot: s,
        automation: auto,
        sig: payloadSignature(s, auto)
      };
    };
    var list = [];
    list.push(mk(0, 'Текущая конфигурация', null));
    list.push(mk(180, 'Лимит LinkedIn был 10 откликов в день', function (s) { if (s.limits) s.limits.linkedin_daily_application_limit = 10; }));
    list.push(mk(1440, 'До добавления стоп-слова «служба по контракту»', function (s) {
      if (s.search && Array.isArray(s.search.title_blacklist)) s.search.title_blacklist = s.search.title_blacklist.filter(function (x) { return String(x).toLowerCase() !== 'служба по контракту'; });
    }));
    list.push(mk(2880, 'Порог оценки ИИ был 6.5', function (s) { if (s.limits) s.limits.job_min_score = 6.5; }));
    list.push(mk(4320, 'Общий дневной лимит был 20', function (s) { if (s.limits) s.limits.daily_application_limit = 20; }));
    list[0].sig = payloadSignature(baseSnap, AUT);
    AUT.versions = list.slice(0, 10);
    saveState();
  }
  function captureVersion(description, opts) {
    if (!snap() || !snap().llm) return null;
    var opts2 = opts || {};
    var payload = currentPayload();
    var sig = payloadSignature(payload.snapshot, payload.automation);
    if (!opts2.force && AUT.versions[0] && AUT.versions[0].sig === sig) return null;
    var entry = {
      id: 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      at: new Date().toISOString(),
      description: description || 'Изменены настройки',
      snapshot: payload.snapshot,
      automation: payload.automation,
      sig: sig
    };
    AUT.versions.unshift(entry);
    AUT.versions = AUT.versions.slice(0, 10);
    saveState();
    if (live() && hub() && hub().api) {
      hub().api('/api/settings/versions', 'POST', {
        description: entry.description,
        automation: {
          rules: entry.automation.rules, priority: entry.automation.priority,
          automation_config: entry.automation.automationConfig, platform_health: entry.automation.platformHealth,
          filter_policy: entry.automation.filterPolicy, bindings: entry.automation.bindings,
          letter_templates: entry.automation.letterTemplates, schedule_windows: entry.automation.windows,
          status_quotas: entry.automation.quotas, batching: entry.automation.batching
        }
      })
        .then(function (res) {
          if (res && res.version && res.version.id) { entry.remoteId = res.version.id; saveState(); }
          else if (res && res.versions && res.versions[0] && res.versions[0].id) { entry.remoteId = res.versions[0].id; saveState(); }
        }).catch(function () { /* local fallback */ });
    }
    return entry;
  }
  var autoVersionTimer = 0;
  var versionDescHint = '';
  function scheduleAutoVersion(descHint) {
    if (descHint) versionDescHint = descHint;
    clearTimeout(autoVersionTimer);
    autoVersionTimer = setTimeout(function () {
      var tab = currentTab();
      var desc = versionDescHint || ('Изменены настройки · ' + (TAB_LABELS[tab] || 'Общие'));
      versionDescHint = '';
      captureVersion(desc, { force: false });
    }, 1400);
  }
  function rollbackToVersion(id) {
    var v = (AUT.versions || []).find(function (x) { return x.id === id; });
    if (!v) return;
    captureVersion('Перед откатом к «' + v.description + '»', { force: true });
    var apply = function (snapData, autoData) {
      if (snapData && hub() && hub().replaceSnapshot) hub().replaceSnapshot(snapData);
      if (autoData) {
        applyStateBundle(autoData);
        if (autoData.platformHealth) AUT.platformHealth = clone(autoData.platformHealth);
        AUT.automationDraft = null;
      }
      saveState();
      refreshDiffUI(true);
      updateTabIndicators();
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
      toast('<b>Версия восстановлена</b> — «' + esc(v.description) + '»');
      if (qs('#autOverlay')) openHistoryDrawer(true);
    };
    if (live() && v.remoteId && hub() && hub().api) {
      hub().api('/api/settings/versions/' + encodeURIComponent(v.remoteId) + '/rollback', 'POST', {})
        .then(function (res) { apply((res && res.hub) || v.snapshot, (res && res.automation) || v.automation); })
        .catch(function () { apply(v.snapshot, v.automation); });
    } else {
      apply(v.snapshot, v.automation);
    }
  }

  /* ────────────────────────────── logs / health check ────────────────────────────── */
  function healthCheckItems() {
    var s = snap() || {};
    var llm = s.llm || {};
    var previews = llm.api_key_previews || {};
    var items = [];
    PROVIDERS.forEach(function (p) {
      var raw = previews[p.id] || '';
      var masked = raw ? maskPreviewString(raw) : '';
      var isActive = llm.provider === p.id;
      var h = healthOf('llm');
      var status = 'warn';
      var msg = 'Ключ не задан';
      if (raw) {
        if (isActive && h.state !== 'ok') {
          status = 'err';
          msg = 'Ключ ' + masked + ' · ' + (h.reason || 'лимиты/кредиты исчерпаны');
        } else {
          status = 'ok';
          msg = 'Ключ ' + masked + ' · проверен';
        }
      }
      items.push({ id: p.id, kind: 'provider', label: p.label, logo: p.logo, status: status, message: msg, secretMasked: masked || 'не задан' });
    });
    var hh = s.hh || {};
    var tg = s.telegram || {};
    var auth = s.auth || {};
    var platformDefs = [
      { id: 'headhunter', label: 'hh.ru', conn: !!hh.connected, mask: maskSecret('hh-session') },
      { id: 'telegram', label: 'Telegram', conn: !!(tg.status && tg.status.connected), mask: (tg.status && tg.status.configured) ? maskSecret('tg-session') : 'не задан' },
      { id: 'habr_career', label: 'Хабр Карьера', conn: !!auth.habr_career, mask: auth.habr_career ? maskSecret('habr-session') : 'не задан' },
      { id: 'linkedin', label: 'LinkedIn', conn: !!auth.linkedin, mask: auth.linkedin ? maskSecret('linkedin-session') : 'не задан' },
      { id: 'avito', label: 'Авито', conn: !!auth.avito, mask: auth.avito ? maskSecret('avito-session') : 'не задан' }
    ];
    platformDefs.forEach(function (p) {
      var h = healthOf(p.id);
      var status = 'warn';
      var msg = p.conn ? 'Сессия активна · ' + p.mask : 'Сессия не найдена — требуется вход';
      if (h.state === 'paused') {
        status = 'warn';
        msg = 'Пауза: ' + (h.reason || 'сигнал здоровья') + (p.conn ? ' · ' + p.mask : '');
      } else if (h.state === 'error') {
        status = 'err';
        msg = (h.reason || 'ошибка парсера') + (p.conn ? ' · ' + p.mask : '');
      } else if (p.conn) {
        status = 'ok';
      }
      items.push({ id: p.id, kind: 'platform', label: p.label, brand: PLATFORMS[p.id] ? PLATFORMS[p.id].icon : p.id, status: status, message: msg, secretMasked: p.mask });
    });
    return items;
  }
  function startHealthCheck() {
    var items = healthCheckItems().map(function (it) {
      return Object.assign({}, it, { latency: null, pending: true });
    });
    AUT.healthCheck = { at: new Date().toISOString(), running: true, items: items };
    renderHealthModal();
    var remaining = items.length;
    items.forEach(function (it) {
      var delay = REDUCE ? 20 : 70 + (hashStr(it.id + Date.now()) % 360);
      setTimeout(function () {
        it.pending = false;
        it.latency = delay + (it.kind === 'provider' ? 40 : 25);
        remaining--;
        if (remaining <= 0) AUT.healthCheck.running = false;
        saveState();
        if (qs('#autOverlay [data-aut-view="health"]')) renderHealthModal(true);
      }, delay);
    });
    if (live() && hub() && hub().api) {
      hub().api('/api/settings/health-check', 'POST', {})
        .then(function (res) {
          if (res && Array.isArray(res.items) && res.items.length) {
            AUT.healthCheck.items = res.items.map(function (x) {
              return {
                id: x.id, kind: x.kind, label: x.label, status: x.status || 'warn',
                message: x.message || '', secretMasked: x.secret_masked || x.secretMasked || '—',
                latency: x.latency_ms != null ? x.latency_ms : x.latency, pending: false,
                logo: x.logo || (x.kind === 'provider' ? ('brands/' + x.id + '.svg') : ''), brand: PLATFORMS[x.id] ? PLATFORMS[x.id].icon : ''
              };
            });
            AUT.healthCheck.running = false;
            renderHealthModal(true);
          }
        }).catch(function () { /* local results stay */ });
    }
  }
  function updatePolicyWeightChips() {
    var sw = (AUT.filterPolicy && AUT.filterPolicy.softWeights) || defaultFilterPolicy().softWeights;
    qsa('#aut-policy-card .aut-rule-chip.soft em').forEach(function (em, i) {
      var key = SOFT_FILTER_LABELS[i] ? SOFT_FILTER_LABELS[i][0] : '';
      if (key) em.textContent = '−' + Number(sw[key] || 0).toFixed(1);
    });
  }
  function openAdvancedDrawer() {
    var sw = Object.assign(defaultFilterPolicy().softWeights, (AUT.filterPolicy || {}).softWeights || {});
    var bt = batchConfig();
    var templates = AUT.letterTemplates || defaultLetterTemplates();
    var softFields = Object.keys(SOFT_WEIGHT_LABELS).map(function (k) {
      return '<label class="aut-rel-field"><span class="aut-field-label"><span>' + esc(SOFT_WEIGHT_LABELS[k]) + '</span><span class="aut-field-hint">−к скору</span></span>' +
        '<div class="aut-input-wrap"><input class="aut-input" type="number" min="0" max="3" step="0.1" value="' + esc(sw[k]) + '" data-aut-soft="' + k + '" aria-label="Вес Soft-фильтра ' + esc(SOFT_WEIGHT_LABELS[k]) + '"><em>балл</em></div></label>';
    }).join('');
    var templateRows = templates.map(function (t) {
      return '<div class="aut-template-row" data-template-id="' + esc(t.id) + '">' +
        '<div class="aut-template-head"><span class="aut-badge">' + esc(t.style || 'neutral') + '</span>' +
        '<input class="aut-input" type="text" value="' + esc(t.name) + '" data-aut-template-name="' + esc(t.id) + '" aria-label="Название шаблона"></div>' +
        '<textarea class="aut-textarea" rows="3" data-aut-template-text="' + esc(t.id) + '" aria-label="Текст шаблона письма">' + esc(t.text || '') + '</textarea>' +
        '</div>';
    }).join('');
    var body = '<div class="aut-adv-wrap">' +
      '<section class="aut-adv-section"><div class="aut-adv-title">Веса Soft-фильтров<span>снижают Match Score, а не отсеивают</span></div>' +
      '<div class="aut-soft-grid">' + softFields + '</div>' +
      '<p class="aut-card-footnote">' + icon('info', 12) + '<span>0 — Soft-фильтр не влияет на оценку. Итоговый Match Score сравнивается с порогом из «Лимиты и оценка ИИ».</span></p></section>' +
      '<section class="aut-adv-section"><div class="aut-adv-title">Debounce и батчинг фильтров<span>сохранение пачкой после паузы</span></div>' +
      '<div class="aut-rel-grid">' +
      '<label class="aut-rel-field"><span class="aut-field-label"><span>Debounce</span><span class="aut-field-hint">пауза перед сохранением</span></span><div class="aut-input-wrap"><input class="aut-input" type="number" min="100" max="5000" step="50" value="' + esc(bt.debounceMs) + '" data-aut-input="batch_debounce" aria-label="Debounce сохранения фильтров, мс"><em>мс</em></div></label>' +
      '<label class="aut-rel-field"><span class="aut-field-label"><span>Max wait</span><span class="aut-field-hint">максимум ожидания</span></span><div class="aut-input-wrap"><input class="aut-input" type="number" min="300" max="10000" step="50" value="' + esc(bt.maxWaitMs) + '" data-aut-input="batch_max_wait" aria-label="Максимальное ожидание батча, мс"><em>мс</em></div></label>' +
      '</div>' +
      '<div class="aut-toggle-line"><div><b>Батчинг включён</b><small>Изменения фильтров собираются в один пакет · сейчас ' + (bt.enabled === false ? 'выключен' : 'включён') + '</small></div>' +
      '<button type="button" class="aut-mini-switch" role="switch" aria-checked="' + (bt.enabled !== false ? 'true' : 'false') + '" data-aut="batching-toggle" aria-label="Батчинг фильтров"><i></i></button></div></section>' +
      '<section class="aut-adv-section"><div class="aut-adv-title">Шаблоны писем<span>используются в связках площадка + запрос</span></div>' +
      '<div class="aut-template-list">' + templateRows + '</div></section>' +
      '</div>';
    openOverlay({
      side: 'right', width: 'wide', icon: 'sliders', color: '#8FA3BF',
      title: 'Дополнительно', sub: 'Редкие параметры: веса Soft-фильтров, debounce/батчинг и шаблоны писем',
      view: 'advanced', body: body,
      foot: '<span>Изменения сохраняются автоматически</span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn primary" data-aut="close-overlay">Готово</button></div>'
    });
  }
  function updateBatchingField(key, raw) {
    var bt = AUT.batching || defaultBatching();
    if (key === 'batch_debounce') bt.debounceMs = raw === '' ? '' : Number(raw);
    else if (key === 'batch_max_wait') bt.maxWaitMs = raw === '' ? '' : Number(raw);
    AUT.batching = bt;
    saveState();
    paintValidation();
    updateBatchChip();
    saveAutomationRemote();
    scheduleAutoVersion('Изменены параметры батчинга фильтров');
  }
  function updateWindowField(key, raw) {
    var m = /^(parse|send)-(start|end|days)$/.exec(key || '');
    if (!m) return;
    var win = AUT.windows || defaultWindows();
    win[m[1]] = win[m[1]] || defaultWindows()[m[1]];
    win[m[1]][m[2]] = String(raw == null ? '' : raw);
    AUT.windows = win;
    saveAutomationRemote();
    paintValidation();
    updateWindowsUI();
    refreshDiffUI();
    scheduleAutoVersion('Изменено окно ' + (m[1] === 'parse' ? 'фонового парсинга' : 'отправки откликов'));
  }
  function updateQuotaField(key, raw) {
    var field = key.dataset.autQuota;
    var status = key.dataset.status;
    if (!status || !AUT.quotas || !AUT.quotas[status]) return;
    var q = AUT.quotas[status];
    if (field === 'limit') {
      var n = Number(raw);
      if (!isFinite(n)) return;
      q.limit = Math.max(1, Math.min(999, Math.round(n)));
    } else if (field === 'period') {
      q.period = raw;
    }
    saveAutomationRemote();
    paintValidation();
    updateQuotaUI();
    refreshDiffUI();
    scheduleAutoVersion('Изменены квоты по статусам ответа');
  }
  function updateSoftWeight(key, raw) {
    var n = Number(raw);
    if (!isFinite(n)) return;
    AUT.filterPolicy = AUT.filterPolicy || defaultFilterPolicy();
    AUT.filterPolicy.softWeights = Object.assign(defaultFilterPolicy().softWeights, AUT.filterPolicy.softWeights || {});
    AUT.filterPolicy.softWeights[key] = n;
    saveAutomationRemote();
    paintValidation();
    refreshDiffUI();
    updatePolicyWeightChips();
    scheduleAutoVersion('Изменены веса Soft-фильтров');
  }
  function updateTemplateField(id, field, raw) {
    var list = AUT.letterTemplates || [];
    var t = list.find(function (x) { return x.id === id; });
    if (!t) return;
    if (field === 'name') t.name = String(raw || '').trim() || t.name;
    else t.text = String(raw == null ? '' : raw);
    t.updated_at = new Date().toISOString();
    saveAutomationRemote();
    renderBindingsList();
    scheduleAutoVersion('Изменён шаблон письма');
  }
  function hydrateAutomationLive() {
    if (!live() || !hub() || !hub().api) return;
    hub().api('/api/settings/automation', 'GET').then(function (res) {
      var a = res && res.automation;
      if (!a) return;
      if (Array.isArray(a.rules) && a.rules.length) AUT.rules = a.rules;
      if (Array.isArray(a.priority)) AUT.priority = normalizePriority(a.priority);
      if (a.automation_config) AUT.automationConfig = Object.assign(defaultAutomationConfig(), a.automation_config);
      if (a.filter_policy) {
        AUT.filterPolicy = {
          hardFilters: a.filter_policy.hard_filters || defaultFilterPolicy().hardFilters,
          softFilters: a.filter_policy.soft_filters || defaultFilterPolicy().softFilters,
          softWeights: Object.assign(defaultFilterPolicy().softWeights, a.filter_policy.soft_weights || {})
        };
      }
      if (Array.isArray(a.bindings)) {
        AUT.bindings = a.bindings.map(function (b) {
          return { id: b.id, platform: b.platform, query: b.query, resumeId: b.resume_id || b.resumeId || '', templateId: b.template_id || b.templateId || '' };
        });
      }
      if (Array.isArray(a.resumes) && a.resumes.length) AUT.resumes = a.resumes;
      if (Array.isArray(a.letter_templates) && a.letter_templates.length) AUT.letterTemplates = a.letter_templates;
      if (a.schedule_windows) AUT.windows = a.schedule_windows;
      if (a.status_quotas) {
        AUT.quotas = Object.assign(defaultQuotas(), a.status_quotas);
        Object.keys(defaultQuotas()).forEach(function (k) {
          if (a.status_quotas[k]) AUT.quotas[k] = Object.assign(defaultQuotas()[k], a.status_quotas[k]);
        });
      }
      if (a.batching) AUT.batching = { enabled: a.batching.enabled !== false, debounceMs: a.batching.debounce_ms || 650, maxWaitMs: a.batching.max_wait_ms || 2000 };
      if (a.platform_health) {
        Object.keys(a.platform_health).forEach(function (k) {
          var cur = AUT.platformHealth[k] || {};
          var row = a.platform_health[k] || {};
          AUT.platformHealth[k] = Object.assign(cur, { state: row.state || 'ok', reason: row.reason || '', checkedAt: row.checked_at || row.checkedAt || cur.checkedAt, attempts: row.attempts || 0 });
        });
      }
      if (Array.isArray(a.logs) && a.logs.length) AUT.logs = a.logs;
      saveState();
      refreshDiffUI(true);
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
    }).catch(function () { /* offline/demo keeps local */ });
  }
  function openLogsDrawer() {
    var lines = (AUT.logs || []).map(function (l) {
      return '<div class="aut-log-line"><span class="aut-log-time">' + esc(fmtTime(l.at)) + '</span><span class="aut-log-lvl ' + esc(l.level || 'info') + '">' + esc(l.level || 'info') + '</span><span class="aut-log-text"><span class="aut-log-src">' + esc(l.source || 'system') + '</span> <span class="aut-log-sep">·</span> ' + esc(redactText(l.text || '')) + '</span></div>';
    }).join('');
    openOverlay({
      side: 'right', width: 'wide', icon: 'list', color: '#60A5FA',
      title: 'Логи последнего прогона', sub: 'Последние события парсинга, LLM-скоринга и автопаузы · секреты вырезаны',
      view: 'logs',
      body: '<div class="aut-log" data-aut-log>' + (lines || '<div class="aut-log-line">Логов пока нет</div>') + '</div>' +
        '<div class="aut-dry-note">' + icon('lock', 14) + '<span>Ключи, токены и cookie маскируются в логах автоматически. В экспорт попадает только redacted-текст.</span></div>',
      foot: '<span>' + (AUT.logs || []).length + ' записей</span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn" data-aut="copy-logs">' + icon('copy', 12) + ' Скопировать логи</button><button type="button" class="aut-btn primary" data-aut="close-overlay">Закрыть</button></div>'
    });
  }
  function openHealthModal() {
    if (!AUT.healthCheck || !AUT.healthCheck.items || !AUT.healthCheck.items.length || Date.now() - new Date(AUT.healthCheck.at).getTime() > 90000) {
      openOverlay({
        side: 'center', icon: 'key', color: '#F59E0B',
        title: 'Проверка ключей и сессий', sub: 'Параллельная проверка AI-провайдеров и площадок · секреты замаскированы',
        view: 'health',
        body: '<div id="autHealthBody"></div>',
        foot: '<span id="autHealthFoot">Проверка запускается…</span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn" id="autHealthRerun" data-aut="health-rerun">' + icon('refresh', 12) + ' Проверить все ключи и сессии</button><button type="button" class="aut-btn primary" data-aut="close-overlay">Закрыть</button></div>'
      });
      startHealthCheck();
    } else {
      openOverlay({
        side: 'center', icon: 'key', color: '#F59E0B',
        title: 'Проверка ключей и сессий', sub: 'Параллельная проверка AI-провайдеров и площадок · секреты замаскированы',
        view: 'health',
        body: '<div id="autHealthBody"></div>',
        foot: '<span id="autHealthFoot"></span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn" id="autHealthRerun" data-aut="health-rerun">' + icon('refresh', 12) + ' Проверить все ключи и сессии</button><button type="button" class="aut-btn primary" data-aut="close-overlay">Закрыть</button></div>'
      });
      renderHealthModal();
    }
  }
  function healthRowHtml(it) {
    var ic = it.kind === 'provider'
      ? (it.logo ? providerLogo({ logo: it.logo }, 16) : icon('bolt', 15))
      : (brand(it.brand, 16) || icon('layers', 15));
    var st = it.pending ? '' : (it.status || 'warn');
    var statusText = it.pending ? 'Проверяю…' : (it.status === 'ok' ? 'OK' : it.status === 'warn' ? 'Внимание' : 'Ошибка');
    var lat = it.pending ? '<span class="aut-hc-lat pending">… ms</span>' : '<span class="aut-hc-lat">' + (it.latency != null ? it.latency + ' ms' : '— ms') + '</span>';
    return '<div class="aut-hc-row" data-health-item="' + esc(it.id) + '">' +
      '<span class="aut-hc-ic">' + ic + '</span>' +
      '<span class="aut-hc-txt"><b>' + esc(it.label) + '<span class="aut-badge">' + (it.kind === 'provider' ? 'LLM' : 'сессия') + '</span></b><small>' + esc(redactText(it.message || 'Проверка…')) + '</small></span>' +
      '<span class="aut-hc-status ' + esc(st) + '"><span class="dot"></span>' + statusText + '</span>' + lat +
      '</div>';
  }
  function renderHealthModal(onlyBody) {
    var hc = AUT.healthCheck;
    var body = qs('#autHealthBody');
    if (!body || !hc) return;
    var items = hc.items || [];
    var pending = items.filter(function (x) { return x.pending; }).length;
    var ok = items.filter(function (x) { return !x.pending && x.status === 'ok'; }).length;
    var bad = items.filter(function (x) { return !x.pending && x.status === 'err'; }).length;
    var warn = items.filter(function (x) { return !x.pending && x.status === 'warn'; }).length;
    body.innerHTML =
      '<div class="aut-dr-summary" style="margin-bottom:11px">' +
      '<div class="aut-stat ok"><b>' + ok + '</b><span>OK</span></div>' +
      '<div class="aut-stat bad"><b>' + bad + '</b><span>ошибок</span></div>' +
      '<div class="aut-stat warn"><b>' + warn + '</b><span>предупреждений</span></div>' +
      '</div>' +
      '<div class="aut-dr-note" style="margin-bottom:10px">' + icon('lock', 14) + '<span>Ключи и токены показываются только последними 4 символами · <span class="aut-masked-code">' + esc(maskSecret('example-key')) + '</span></span></div>' +
      '<div class="aut-health-list">' + items.map(healthRowHtml).join('') + '</div>' +
      '<div class="aut-hc-legend"><span>' + (pending ? 'Параллельно проверяю оставшиеся: ' + pending : 'Проверка завершена') + '</span><span>' + esc(fmtDate(hc.at)) + '</span></div>';
    var foot = qs('#autHealthFoot');
    if (foot) foot.textContent = hc.running ? 'Проверка выполняется параллельно…' : 'Проверено ' + items.length + ' · OK ' + ok + ' · предупреждений ' + warn + ' · ошибок ' + bad;
    var btn = qs('#autHealthRerun');
    if (btn) {
      btn.disabled = !!hc.running;
      btn.classList.toggle('is-busy', !!hc.running);
    }
  }

  /* ────────────────────────────── generic overlay ────────────────────────────── */
  var overlayKeyHandlerAttached = false;
  function closeOverlay() {
    var ov = qs('#autOverlay');
    if (!ov) return;
    ov.classList.remove('open');
    document.body.classList.remove('aut-overlay-open');
    var remove = function () { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    setTimeout(remove, REDUCE ? 0 : 190);
    AUT.ui = AUT.ui || {};
    AUT.ui.overlayView = null;
  }
  function openOverlay(opts) {
    closeOverlay();
    var old = qs('#autOverlay');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.className = 'aut-overlay';
    ov.id = 'autOverlay';
    ov.innerHTML = '<div class="aut-overlay-bg" data-aut="close-overlay"></div>' +
      '<div class="aut-modal' + (opts.side === 'right' ? ' aut-drawer' : '') + (opts.width === 'wide' ? ' aut-drawer-wide' : '') + (opts.width === 'sm' ? ' aut-modal-sm' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title || '') + '"' + (opts.view ? ' data-aut-view="' + esc(opts.view) + '"' : '') + '>' +
      '<div class="aut-modal-head">' +
      '<span class="aut-modal-ic" style="--ic:' + esc(opts.color || '#FF3B30') + '">' + icon(opts.icon || 'bolt', 19) + '</span>' +
      '<div class="aut-modal-titles"><h2>' + esc(opts.title || '') + '</h2>' + (opts.sub ? '<p>' + esc(opts.sub) + '</p>' : '') + '</div>' +
      '<button type="button" class="aut-modal-close" data-aut="close-overlay" aria-label="Закрыть">' + icon('x', 15) + '</button>' +
      '</div>' +
      '<div class="aut-modal-body">' + (opts.body || '') + '</div>' +
      (opts.foot ? '<div class="aut-modal-foot">' + opts.foot + '</div>' : '') +
      '</div>';
    document.body.appendChild(ov);
    document.body.classList.add('aut-overlay-open');
    if (!overlayKeyHandlerAttached) {
      overlayKeyHandlerAttached = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && qs('#autOverlay')) { e.preventDefault(); e.stopImmediatePropagation(); closeOverlay(); }
      }, true);
    }
    requestAnimationFrame(function () { ov.classList.add('open'); });
    if (opts.onMount) opts.onMount(ov);
    return ov;
  }

  /* ────────────────────────────── dry-run drawer ────────────────────────────── */
  function openDryRun(forceRerun) {
    AUT.ui = AUT.ui || {};
    if (!forceRerun) AUT.ui.dryTab = 'passed';
    AUT.ui.dryResult = null;
    openOverlay({
      side: 'right', width: 'wide', icon: 'play', color: '#FF3B30',
      title: 'Dry-Run · последние 50 вакансий', sub: 'Прогон без реальных откликов: фильтры, правила и дедупликация',
      view: 'dry-run',
      body: '<div id="autDryBody"><div class="aut-dry-loading"><div class="aut-skel"></div><div class="aut-skel"></div><div class="aut-skel"></div><div class="aut-skel"></div></div></div>',
      foot: '<span id="autDryFoot">Вхолостую · ни один отклик не отправлен</span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn" data-aut="dry-rerun">' + icon('refresh', 12) + ' Повторить</button><button type="button" class="aut-btn primary" data-aut="close-overlay">Закрыть</button></div>'
    });
    var finish = function (res) {
      AUT.ui.dryResult = res;
      renderDryRun();
    };
    var sleep = REDUCE ? 30 : 460;
    setTimeout(function () {
      if (live() && hub() && hub().api) {
        hub().api('/api/settings/dry-run', 'POST', { limit: 50 })
          .then(function (res) {
            if (res && Array.isArray(res.passed) && Array.isArray(res.rejected)) {
              finish({
                total: res.total || 50,
                passed: res.passed.map(normalizeDryRunItem),
                rejected: res.rejected.map(normalizeDryRunItem),
                overlap: res.overlap != null ? res.overlap : 0,
                medianSalary: res.median_salary != null ? res.median_salary : 0,
                quotaHolds: res.quota_holds || res.quotaHolds || [],
                ranAt: res.ran_at || new Date().toISOString()
              });
            } else finish(computeDryRunLocal(50));
          }).catch(function () { finish(computeDryRunLocal(50)); });
      } else {
        finish(computeDryRunLocal(50));
      }
    }, sleep);
  }
  function traceHtml(v) {
    var trace = Array.isArray(v.trace) ? v.trace : [];
    var passed = v.decision === 'pass' && !(v.reasons && v.reasons.length);
    var rows = trace.map(function (st) {
      var cls = st.status === 'fail' ? 'fail' : st.status === 'hold' ? 'hold' : st.status === 'pass' ? 'pass' : st.status === 'adjust' ? 'adjust' : 'info';
      var badge = st.kind === 'hard' ? 'Hard' : st.kind === 'soft' ? 'Soft' : st.kind === 'quota' ? 'Квота' : st.kind === 'rule' ? 'Правило' : st.kind === 'dedup' ? 'Дедуп' : st.kind === 'binding' ? 'Связка' : st.kind === 'score' ? 'Порог' : 'База';
      return '<div class="aut-trace-step ' + cls + '">' +
        '<span class="aut-trace-dot"></span>' +
        '<span class="aut-trace-kind">' + esc(badge) + '</span>' +
        '<div class="aut-trace-txt"><b>' + esc(st.label) + '</b>' + (st.detail ? '<small>' + esc(st.detail) + '</small>' : '') + '</div>' +
        (st.delta ? '<span class="aut-trace-delta">' + (st.delta > 0 ? '+' : '') + Number(st.delta).toFixed(1) + '</span>' : '') +
        '</div>';
    }).join('');
    var scoreLine = '';
    if (v.baseScore != null && v.finalScore != null) {
      scoreLine = '<div class="aut-trace-score"><span>Match Score</span><b class="mono">' + Number(v.baseScore).toFixed(1) + (Math.abs(Number(v.softDelta || 0)) > 0.001 ? ' → ' + Number(v.finalScore).toFixed(1) + ' (' + (Number(v.softDelta) > 0 ? '+' : '') + Number(v.softDelta).toFixed(1) + ')' : '') + '</b></div>';
    }
    if (!trace.length) return '<div class="aut-trace-panel-inner"><div class="aut-empty">' + icon('info', 14) + '<span>Trace появится после расчёта Dry-Run.</span></div></div>';
    return '<div class="aut-trace-panel-inner">' + scoreLine +
      '<div class="aut-trace-decision ' + (passed ? 'pass' : 'fail') + '">' + icon(passed ? 'check' : 'x', 12) + '<span>' + (passed ? 'Решение: прошла отбор' : 'Решение: отклонена — ' + esc(v.decisionReason || (v.reasons && v.reasons[0]) || 'причина не указана')) + '</span></div>' +
      '<div class="aut-trace-steps">' + rows + '</div>' +
      (v.binding ? '<div class="aut-trace-binding">' + icon('mail', 12) + '<span>Связка: <b>' + esc(v.binding.resumeName || '—') + '</b> · шаблон <b>' + esc(v.binding.templateName || '—') + '</b></span></div>' : '') +
      '</div>';
  }
  function vacancyHtml(v, rejected) {
    var src = PLATFORMS[v.source] || { label: v.source, icon: v.source };
    var badges = '';
    if (rejected) {
      (v.reasons || []).forEach(function (r) { badges += '<span class="aut-reason">' + esc(r) + '</span>'; });
    } else {
      badges += '<span class="aut-reason good">' + icon('check', 10) + ' Прошла отбор</span>';
      if (v.overlap) badges += '<span class="aut-reason warn">Пересечение с текущими откликами</span>';
      if (v.notes && v.notes.length) v.notes.forEach(function (n) { badges += '<span class="aut-reason ' + (n.indexOf('Квота') >= 0 ? 'neutral' : 'note') + '">' + esc(n) + '</span>'; });
    }
    var finalScore = v.finalScore != null ? Number(v.finalScore) : Number(v.score || 0);
    var baseScore = v.baseScore != null ? Number(v.baseScore) : finalScore;
    var softDelta = Number(v.softDelta || 0);
    var scoreText = 'Match ' + finalScore.toFixed(1);
    if (Math.abs(softDelta) > 0.001) scoreText = 'Match ' + baseScore.toFixed(1) + ' → ' + finalScore.toFixed(1) + ' (' + (softDelta > 0 ? '+' : '') + softDelta.toFixed(1) + ')';
    var bindingChip = '';
    if (!rejected && v.binding && (v.binding.resumeName || v.binding.templateName)) {
      bindingChip = '<span class="aut-vac-binding" title="Связка резюме и шаблона">' + icon('mail', 11) + ' ' + esc(v.binding.resumeName || '—') + ' · ' + esc(v.binding.templateName || '—') + '</span>';
    }
    var vacId = (rejected ? 'r' : 'p') + '-' + esc(v.id);
    return '<div class="aut-vac" data-vac-id="' + vacId + '">' +
      '<div class="aut-vac-top"><span class="aut-vac-title">' + esc(v.title) + '</span>' +
      '<span class="aut-vac-src">' + brand(src.icon, 13) + esc(src.short || src.label) + '</span></div>' +
      '<div class="aut-vac-meta"><span>' + esc(v.company) + '</span><span class="mono">' + monoNum(v.salary) + ' ₽</span><span class="mono aut-vac-score">' + esc(scoreText) + '</span><span>#' + esc(v.id) + '</span></div>' +
      (bindingChip ? '<div class="aut-vac-bindings">' + bindingChip + '</div>' : '') +
      '<div class="aut-vac-foot"><div class="aut-reason-badges">' + badges + '</div>' +
      '<button type="button" class="aut-trace-btn" data-aut="vac-trace" data-vac-id="' + vacId + '" aria-expanded="false">' + icon('activity', 12) + ' Trace</button></div>' +
      '<div class="aut-trace-panel" data-trace-for="' + vacId + '" hidden>' + traceHtml(v) + '</div>' +
      '</div>';
  }
  function renderDryRun() {
    var body = qs('#autDryBody');
    var res = AUT.ui && AUT.ui.dryResult;
    if (!body || !res) return;
    var tab = AUT.ui.dryTab || 'passed';
    var list = tab === 'passed' ? res.passed : res.rejected;
    var listHtml = list.length ? list.map(function (v) { return vacancyHtml(v, tab === 'rejected'); }).join('') :
      (tab === 'passed' ? zeroStateHtml(lastDiff || { newCount: 0, filteredCount: res.rejected.length, total: res.total, reasons: [] }, true) :
        '<div class="aut-empty">' + icon('check', 15) + '<span>Отклонённых вакансий нет</span></div>');
    var holds = res.quotaHolds || (lastDiff && lastDiff.quotaHolds) || [];
    var holdNote = holds.length ? '<div class="aut-dry-note aut-dry-hold">' + icon('pause', 14) + '<span>Отправка на паузе по квотам ответов: ' + esc(holds.map(function (q) { return q.label + ' ' + q.used + '/' + q.limit; }).join(' · ')) + '. Вакансии проходят фильтры, но отклики не отправляются до снятия лимита.</span></div>' : '';
    body.innerHTML =
      '<div class="aut-dr-summary">' +
      '<div class="aut-stat ok"><b>' + res.passed.length + '</b><span>Прошли отбор</span></div>' +
      '<div class="aut-stat bad"><b>' + res.rejected.length + '</b><span>Отклонены</span></div>' +
      '<div class="aut-stat warn"><b>' + (res.overlap || 0) + '</b><span>Пересечения</span></div>' +
      '</div>' +
      '<div class="aut-dr-tabs" role="tablist">' +
      '<button type="button" class="aut-dr-tab' + (tab === 'passed' ? ' on' : '') + '" role="tab" aria-selected="' + (tab === 'passed') + '" data-aut="dry-tab" data-dr-tab="passed">Прошли отбор <b>' + res.passed.length + '</b></button>' +
      '<button type="button" class="aut-dr-tab' + (tab === 'rejected' ? ' on' : '') + '" role="tab" aria-selected="' + (tab === 'rejected') + '" data-aut="dry-tab" data-dr-tab="rejected">Отклонены <b>' + res.rejected.length + '</b></button>' +
      '</div>' +
      '<div class="aut-dry-note">' + icon('info', 14) + '<span>Hard-фильтры отсеивают сразу, Soft — снижают Match Score. Нажмите <b>Trace</b> у вакансии, чтобы увидеть каждый шаг решения.</span></div>' + holdNote +
      '<div class="aut-dr-list">' + listHtml + '</div>';
    var foot = qs('#autDryFoot');
    if (foot) foot.textContent = 'Dry-Run · ' + fmtDate(res.ranAt) + ' · реальные отклики не отправлялись';
  }

  /* ────────────────────────────── history drawer ────────────────────────────── */
  function openHistoryDrawer(keepOpen) {
    var s = snap();
    var curSig = s ? payloadSignature(sanitizeSnapshotForStore(s), { rules: AUT.rules, priority: AUT.priority, automationConfig: AUT.automationConfig }) : '';
    var rows = (AUT.versions || []).map(function (v, idx) {
      var current = v.sig === curSig && idx === 0 ? true : v.sig === curSig;
      var auto = v.automation || {};
      var rulesCount = Array.isArray(auto.rules) ? auto.rules.length : '—';
      var prof = auto.profileId ? profileName(auto.profileId) : '';
      return '<div class="aut-version' + (current ? ' is-current' : '') + '" data-version-id="' + esc(v.id) + '">' +
        '<div class="aut-version-head"><b>' + esc(v.description || 'Изменены настройки') + '</b>' +
        (current ? '<span class="aut-badge ok">Текущая версия</span>' : '<span class="aut-badge">v' + (AUT.versions.length - idx) + '</span>') +
        '</div>' +
        '<div class="aut-version-desc">' + esc(fmtDate(v.at)) + ' · снимок настроек + автоматизации</div>' +
        '<div class="aut-version-foot"><span class="aut-version-meta"><span class="aut-badge">правил: ' + esc(rulesCount) + '</span><span class="aut-badge">приоритет площадок</span>' + (prof ? '<span class="aut-badge info">' + esc(prof) + '</span>' : '') + '</span>' +
        '<span class="aut-version-actions">' +
        (current ? '' : '<button type="button" class="aut-btn sm" data-aut="version-rollback" data-id="' + esc(v.id) + '">' + icon('history', 12) + ' Откатить до этой версии</button>') +
        '</span></div></div>';
    }).join('');
    if (!rows) rows = '<div class="aut-empty">' + icon('history', 16) + '<span>Снимков пока нет. Создайте первый снимок текущих настроек.</span></div>';
    var body = '<div class="aut-version-list" id="autVersionList">' + rows + '</div>' +
      '<div class="aut-dry-note">' + icon('history', 14) + '<span>Хранятся последние 10 снимков: настройки, правила «Если → То», приоритет площадок и состояние здоровья. Откат восстанавливает всё сразу.</span></div>';
    if (keepOpen) {
      var list = qs('#autVersionList');
      if (list) { list.innerHTML = rows; return; }
    }
    openOverlay({
      side: 'right', icon: 'history', color: '#6366F1',
      title: 'История версий', sub: 'Снимки настроек и автоматизации · откат в один клик',
      view: 'history',
      body: body,
      foot: '<span>' + (AUT.versions || []).length + ' из 10 снимков</span><div class="aut-modal-foot-actions"><button type="button" class="aut-btn" data-aut="version-snapshot">' + icon('save', 12) + ' Создать снимок сейчас</button><button type="button" class="aut-btn primary" data-aut="close-overlay">Закрыть</button></div>'
    });
  }
  function addLog(level, source, text) {
    AUT.logs = AUT.logs || [];
    AUT.logs.unshift({ at: new Date().toISOString(), level: level, source: source, text: redactText(text) });
    AUT.logs = AUT.logs.slice(0, 40);
    saveState();
  }

  /* ────────────────────────────── command palette actions ────────────────────────────── */
  function registerPaletteActions() {
    var b = hub();
    if (!b || !b.registerPaletteAction) return;
    [
      { action: 'disable-scrapers', icon: 'stop', color: '#FF3B30', title: 'Отключить все скрейперы', sub: 'Выключить расписание и авто-запуск всех площадок', keys: 'отключить скрейперы парсеры площадки расписание стоп' },
      { action: 'copy-json-safe', icon: 'copy', color: '#38BDF8', title: 'Скопировать JSON без ключей', sub: 'Экспорт настроек с вырезанными секретами', keys: 'скопировать json экспорт без ключей секреты' },
      { action: 'health-check', icon: 'key', color: '#F59E0B', title: 'Проверить все ключи и сессии', sub: 'Параллельная проверка провайдеров и площадок · latency', keys: 'проверить ключи сессии healthcheck статус latency' },
      { action: 'open-logs', icon: 'list', color: '#60A5FA', title: 'Открыть логи последнего прогона', sub: 'События парсинга, скоринга и автопаузы', keys: 'логи последнего прогона log отладка' },
      { action: 'dry-run', icon: 'play', color: '#FF3B30', title: 'Запустить Dry-Run', sub: 'Тест на последних 50 вакансиях без откликов', keys: 'dry run песочница прогнать вхолостую тест' },
      { action: 'open-history', icon: 'history', color: '#6366F1', title: 'История версий настроек', sub: 'Откат к одному из последних 10 снимков', keys: 'история версий откат rollback undo снимки' }
    ].forEach(function (it) { b.registerPaletteAction(it); });
  }
  function runAction(name) {
    if (name === 'disable-scrapers') {
      var s = snap();
      if (!s) return;
      Object.keys(s.sources || {}).forEach(function (id) {
        s.sources[id].schedule_enabled = false;
        if (hub() && hub().queuePathSave) hub().queuePathSave('sources.' + id + '.schedule_enabled', 0);
      });
      if (s.hh && s.hh.schedule) s.hh.schedule.apply = false;
      if (hub() && hub().saveDemoFiles) hub().saveDemoFiles();
      if (hub() && hub().rerender) hub().rerender(false);
      addLog('warn', 'system', 'Все скрейперы отключены через Command Palette');
      captureVersion('Отключены все скрейперы', { force: true });
      toast('<b>Все скрейперы отключены</b> — расписание площадок выключено');
      return;
    }
    if (name === 'copy-json-safe') {
      var json = sanitizeJson(snap(), false);
      copyText(json);
      toast('<b>JSON скопирован без ключей</b> — секреты исключены из экспорта');
      return;
    }
    if (name === 'health-check') { openHealthModal(); return; }
    if (name === 'open-logs') { openLogsDrawer(); return; }
    if (name === 'dry-run') { openDryRun(); return; }
    if (name === 'open-history') { openHistoryDrawer(); return; }
  }
  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
        return;
      }
    } catch (e) { /* ignore */ }
    fallbackCopy(text);
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    } catch (e) { /* ignore */ }
  }

  /* ────────────────────────────── actions ────────────────────────────── */
  function findRule(id) { return AUT.rules.find(function (r) { return r.id === id; }); }
  function automationRemotePayload() {
    var fp = AUT.filterPolicy || defaultFilterPolicy();
    var win = AUT.windows || defaultWindows();
    var bt = AUT.batching || defaultBatching();
    return {
      rules: AUT.rules,
      priority: AUT.priority,
      automation_config: AUT.automationConfig,
      filter_policy: {
        hard_filters: fp.hardFilters || defaultFilterPolicy().hardFilters,
        soft_filters: fp.softFilters || defaultFilterPolicy().softFilters,
        soft_weights: fp.softWeights || defaultFilterPolicy().softWeights
      },
      bindings: (AUT.bindings || []).map(function (b) {
        return { id: b.id, platform: b.platform, query: b.query, resume_id: b.resumeId || '', template_id: b.templateId || '' };
      }),
      resumes: (AUT.resumes || []).map(function (r) {
        return { id: r.id, name: r.name, meta: r.meta || '', active: r.active !== false };
      }),
      letter_templates: (AUT.letterTemplates || []).map(function (t) {
        return { id: t.id, name: t.name, style: t.style || 'neutral', text: t.text || '' };
      }),
      schedule_windows: {
        timezone: win.timezone || 'Europe/Moscow',
        parse: { start: win.parse.start, end: win.parse.end, days: win.parse.days || 'daily' },
        send: { start: win.send.start, end: win.send.end, days: win.send.days || 'weekdays' }
      },
      status_quotas: AUT.quotas || defaultQuotas(),
      batching: { enabled: bt.enabled !== false, debounce_ms: Number(bt.debounceMs) || 650, max_wait_ms: Number(bt.maxWaitMs) || 2000 },
      platform_health: AUT.platformHealth,
      logs: (AUT.logs || []).slice(0, 40)
    };
  }
  function saveAutomationRemote() {
    saveState();
    if (live() && hub() && hub().api) {
      clearTimeout(AUT._remoteTimer);
      AUT._remoteTimer = setTimeout(function () {
        hub().api('/api/settings/automation', 'POST', automationRemotePayload()).catch(function () { /* keep local */ });
      }, 350);
    }
  }
  function addRule() {
    var id = 'rule-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    AUT.rules.push({ id: id, enabled: true, condition: { type: 'match_score', operator: '>', value: 8 }, action: 'require_manual_review' });
    renderRulesList();
    saveAutomationRemote();
    refreshDiffUI(true);
    scheduleAutoVersion('Добавлено правило «Если → То»');
    var list = qs('#autRuleList');
    if (list) {
      var last = list.lastElementChild;
      if (last && last.scrollIntoView) last.scrollIntoView({ block: 'nearest', behavior: REDUCE ? 'auto' : 'smooth' });
    }
  }
  function moveRule(id, dir) {
    var i = AUT.rules.findIndex(function (r) { return r.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= AUT.rules.length) return;
    var tmp = AUT.rules[i]; AUT.rules[i] = AUT.rules[j]; AUT.rules[j] = tmp;
    renderRulesList(); saveAutomationRemote(); refreshDiffUI(true);
    scheduleAutoVersion('Изменён приоритет правил');
  }
  function movePriority(id, dir) {
    var i = AUT.priority.indexOf(id);
    var j = i + dir;
    if (i < 0 || j < 0 || j >= AUT.priority.length) return;
    var tmp = AUT.priority[i]; AUT.priority[i] = AUT.priority[j]; AUT.priority[j] = tmp;
    renderPriorityList(); saveAutomationRemote(); refreshDiffUI(true);
    scheduleAutoVersion('Изменён приоритет площадок для дедупликации');
  }
  function handleHealthRetry(platform, btn) {
    var h = healthOf(platform);
    var info = platform === 'llm' ? { label: 'LLM' } : (PLATFORMS[platform] || { label: platform });
    if (btn) { btn.disabled = true; btn.classList.add('is-busy'); var old = btn.innerHTML; btn.innerHTML = icon('refresh', 12) + ' Проверяю…'; }
    setTimeout(function () {
      h.attempts = (h.attempts || 0) + 1;
      h.checkedAt = new Date().toISOString();
      addLog(h.state === 'ok' ? 'ok' : 'warn', platform, 'Повторная проверка: ' + (h.state === 'ok' ? 'сигналов нет' : (h.reason || 'сигнал сохраняется')));
      saveAutomationRemote();
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
      toast('<b>' + esc(info.label) + '</b> — ' + (h.state === 'ok' ? 'проверка пройдена' : 'сигнал сохраняется: ' + esc(h.reason || '')));
    }, REDUCE ? 40 : 820);
  }
  function handleHealthUnpause(platform) {
    var info = platform === 'llm' ? { label: 'LLM' } : (PLATFORMS[platform] || { label: platform });
    AUT.platformHealth[platform] = { state: 'ok', checkedAt: new Date().toISOString(), attempts: healthOf(platform).attempts || 0 };
    addLog('ok', platform, 'Пауза снята вручную — площадка снова активна');
    saveAutomationRemote();
    updateTabIndicators();
    var panel = qs('#shPanel');
    if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
    captureVersion('Снята автопауза: ' + info.label, { force: true });
    toast('<b>' + esc(info.label) + ': пауза снята</b> — площадка снова активна');
  }
  function resetDraft(tab) {
    if (tab) delete AUT.drafts[tab];
    saveState();
    addLog('info', tab || 'general', 'Черновик вкладки сброшен');
    if (live() && hub() && hub().resync) hub().resync();
    else if (hub() && hub().rerender) hub().rerender(false);
    toast('Черновик вкладки сброшен');
  }
  function resetToGlobal(path, globalPath) {
    var s = snap();
    if (!s) return;
    var val = clone(getPath(s, globalPath));
    setPath(s, path, val);
    var panel = qs('#shPanel');
    var tab = panel && panel.dataset ? panel.dataset.tab : currentTab();
    if (AUT.drafts[tab] && AUT.drafts[tab].values) delete AUT.drafts[tab].values[path];
    saveState();
    if (hub() && hub().queuePathSave) hub().queuePathSave(path, 0);
    flushFilterBatch();
    if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
    refreshDiffUI(true);
    scheduleAutoVersion('Сброшен override к глобальному значению: ' + path);
    toast('<b>Reset to global</b> — поле вернулось к общему значению');
  }
  function updateAutomationConfigField(key, rawValue) {
    var draft = AUT.automationDraft || Object.assign({}, AUT.automationConfig);
    draft[key] = rawValue;
    AUT.automationDraft = draft;
    var issues = collectIssues().filter(function (i) { return i.section === 'automation'; });
    paintValidation();
    if (!issues.length) {
      var numKeys = { retry_interval_min: 1, retry_interval_max: 1 };
      var cfg = Object.assign({}, AUT.automationConfig);
      Object.keys(draft).forEach(function (k) {
        if (numKeys[k]) cfg[k] = draft[k] === '' || draft[k] == null ? null : Number(draft[k]);
        else cfg[k] = draft[k];
      });
      AUT.automationConfig = cfg;
      AUT.automationDraft = null;
      saveAutomationRemote();
      refreshDiffUI(true);
      scheduleAutoVersion('Изменены параметры надёжности');
    } else {
      saveState();
    }
  }
  function removeOverrideInputValue() { /* placeholder */ }

  /* ────────────────────────────── drag & drop ────────────────────────────── */
  var dragState = null;
  function bindDragAndDrop() {
    document.addEventListener('dragstart', function (e) {
      var item = e.target && e.target.closest ? e.target.closest('.aut-rule, .aut-priority-item') : null;
      if (!item) return;
      var list = item.closest('[data-aut-drag-list]');
      if (!list) return;
      dragState = { list: list.dataset.autDragList, id: item.dataset.autRule || item.dataset.autPlatform, el: item };
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragState.id || ''); } catch (err) { /* ignore */ }
      item.classList.add('is-dragging');
    });
    document.addEventListener('dragover', function (e) {
      if (!dragState) return;
      var item = e.target && e.target.closest ? e.target.closest('.aut-rule, .aut-priority-item') : null;
      if (!item || item === dragState.el) return;
      var list = item.closest('[data-aut-drag-list]');
      if (!list || list.dataset.autDragList !== dragState.list) return;
      e.preventDefault();
      qsa('.drop-before, .drop-after').forEach(function (x) { x.classList.remove('drop-before', 'drop-after'); });
      var rect = item.getBoundingClientRect();
      item.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
    });
    document.addEventListener('drop', function (e) {
      if (!dragState) return;
      var item = e.target && e.target.closest ? e.target.closest('.aut-rule, .aut-priority-item') : null;
      if (!item) return;
      var list = item.closest('[data-aut-drag-list]');
      if (!list || list.dataset.autDragList !== dragState.list) return;
      e.preventDefault();
      var before = item.classList.contains('drop-before');
      var targetId = item.dataset.autRule || item.dataset.autPlatform;
      if (dragState.list === 'rules') reorderRules(dragState.id, targetId, before);
      else reorderPriority(dragState.id, targetId, before);
      cleanupDrag();
    });
    document.addEventListener('dragend', cleanupDrag);
  }
  function cleanupDrag() {
    if (dragState && dragState.el) dragState.el.classList.remove('is-dragging');
    qsa('.drop-before, .drop-after, .is-dragging').forEach(function (x) { x.classList.remove('drop-before', 'drop-after', 'is-dragging'); });
    dragState = null;
  }
  function reorderRules(srcId, targetId, before) {
    if (!srcId || !targetId || srcId === targetId) return;
    var arr = AUT.rules.slice();
    var from = arr.findIndex(function (r) { return r.id === srcId; });
    var item = arr.splice(from, 1)[0];
    var to = arr.findIndex(function (r) { return r.id === targetId; });
    if (!before) to++;
    arr.splice(to, 0, item);
    AUT.rules = arr;
    renderRulesList(); saveAutomationRemote(); refreshDiffUI(true);
    scheduleAutoVersion('Изменён приоритет правил (drag-and-drop)');
  }
  function reorderPriority(srcId, targetId, before) {
    if (!srcId || !targetId || srcId === targetId) return;
    var arr = AUT.priority.slice();
    var from = arr.indexOf(srcId);
    if (from < 0) return;
    arr.splice(from, 1);
    var to = arr.indexOf(targetId);
    if (to < 0) return;
    if (!before) to++;
    arr.splice(to, 0, srcId);
    AUT.priority = arr;
    renderPriorityList(); saveAutomationRemote(); refreshDiffUI(true);
    scheduleAutoVersion('Изменён приоритет площадок (drag-and-drop)');
  }

  /* ────────────────────────────── event handlers ────────────────────────────── */
  function handleClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest('[data-aut]');
    if (!el) return;
    var action = el.dataset.aut;

    if (action === 'close-overlay') { closeOverlay(); return; }
    if (action === 'diff-toggle') { toggleDiffPop(); return; }
    if (action === 'diff-close') { toggleDiffPop(false); return; }
    if (action === 'dry-run') { e.preventDefault(); toggleDiffPop(false); openDryRun(); return; }
    if (action === 'dry-rerun') { openDryRun(true); return; }
    if (action === 'dry-tab') {
      if (AUT.ui) AUT.ui.dryTab = el.dataset.drTab;
      renderDryRun();
      return;
    }
    if (action === 'open-history') { openHistoryDrawer(); return; }
    if (action === 'version-snapshot') {
      captureVersion('Ручной снимок настроек', { force: true });
      openHistoryDrawer(true);
      toast('<b>Снимок создан</b> — текущие настройки и автоматизация сохранены');
      return;
    }
    if (action === 'version-rollback') {
      var vid = el.dataset.id;
      if (vid) rollbackToVersion(vid);
      return;
    }
    if (action === 'open-health') { openHealthModal(); return; }
    if (action === 'health-rerun') { startHealthCheck(); return; }
    if (action === 'open-logs') { openLogsDrawer(); return; }
    if (action === 'copy-logs') {
      var text = (AUT.logs || []).map(function (l) { return '[' + (l.at || '') + '] ' + (l.level || 'info').toUpperCase() + ' ' + (l.source || '') + ': ' + redactText(l.text || ''); }).join('\n');
      copyText(redactText(text));
      toast('<b>Логи скопированы</b> — секреты вырезаны');
      return;
    }
    if (action === 'health-retry') { handleHealthRetry(el.dataset.platform, el); return; }
    if (action === 'health-unpause') { handleHealthUnpause(el.dataset.platform); return; }
    if (action === 'draft-reset') { resetDraft(el.dataset.draftTab || currentTab()); return; }
    if (action === 'panel-retry') {
      if (hub() && hub().rerender) hub().rerender(false);
      return;
    }
    if (action === 'add-rule') { addRule(); return; }
    if (action === 'rule-toggle') {
      var r = findRule(el.dataset.ruleId);
      if (!r) return;
      r.enabled = !r.enabled;
      renderRulesList(); saveAutomationRemote(); refreshDiffUI(true);
      scheduleAutoVersion((r.enabled ? 'Включено' : 'Выключено') + ' правило');
      return;
    }
    if (action === 'rule-delete') {
      var rid = el.dataset.ruleId;
      AUT.rules = AUT.rules.filter(function (x) { return x.id !== rid; });
      renderRulesList(); saveAutomationRemote(); refreshDiffUI(true);
      scheduleAutoVersion('Удалено правило «Если → То»');
      return;
    }
    if (action === 'rule-up') { moveRule(el.dataset.ruleId, -1); return; }
    if (action === 'rule-down') { moveRule(el.dataset.ruleId, 1); return; }
    if (action === 'priority-up') { movePriority(el.dataset.platform, -1); return; }
    if (action === 'priority-down') { movePriority(el.dataset.platform, 1); return; }
    if (action === 'reset-global') { resetToGlobal(el.dataset.path, el.dataset.global); return; }
    if (action === 'platform-logout') {
      e.preventDefault();
      var logoutTab = el.dataset.logoutTab || '';
      if (hub() && hub().logoutPlatform) hub().logoutPlatform(logoutTab);
      return;
    }
    if (action === 'open-advanced') { openAdvancedDrawer(); return; }
    if (action === 'open-binding-add') { openBindingAdd(); return; }
    if (action === 'binding-add-save') { saveNewBinding(); return; }
    if (action === 'binding-delete') {
      var bid = el.dataset.bindingId;
      AUT.bindings = (AUT.bindings || []).filter(function (b) { return b.id !== bid; });
      saveAutomationRemote(); renderBindingsList(); refreshDiffUI(true);
      scheduleAutoVersion('Удалена связка резюме/шаблона');
      toast('Связка удалена');
      return;
    }
    if (action === 'relax') {
      applyRelax(el.dataset.kind, { value: el.dataset.value, id: el.dataset.ruleId, platform: el.dataset.platform });
      return;
    }
    if (action === 'vac-trace') {
      var vac = el.closest('.aut-vac');
      var tpanel = vac ? qs('.aut-trace-panel', vac) : null;
      if (tpanel) {
        var willOpen = tpanel.hidden;
        tpanel.hidden = !willOpen;
        el.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        el.classList.toggle('is-open', willOpen);
      }
      return;
    }
    if (action === 'quota-toggle') {
      var qsKey = el.dataset.status;
      if (!AUT.quotas || !AUT.quotas[qsKey]) return;
      AUT.quotas[qsKey].enabled = !AUT.quotas[qsKey].enabled;
      saveAutomationRemote(); updateQuotaUI(); refreshDiffUI(true);
      scheduleAutoVersion((AUT.quotas[qsKey].enabled ? 'Включена' : 'Выключена') + ' квота статуса');
      return;
    }
    if (action === 'batching-toggle') {
      AUT.batching = Object.assign(defaultBatching(), AUT.batching || {});
      AUT.batching.enabled = !(AUT.batching.enabled !== false);
      el.setAttribute('aria-checked', AUT.batching.enabled ? 'true' : 'false');
      var hint = el.closest('.aut-toggle-line');
      if (hint) { var small = qs('small', hint); if (small) small.textContent = 'Изменения фильтров ' + (AUT.batching.enabled ? 'собираются в один пакет' : 'сохраняются по одному') + ' · debounce ' + AUT.batching.debounceMs + ' мс'; }
      saveAutomationRemote(); updateBatchChip(); paintValidation(); scheduleAutoVersion('Переключён батчинг фильтров');
      return;
    }
  }
  function handleInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.matches && t.matches('[data-aut-input]')) {
      var key = t.dataset.autInput;
      if (key === 'batch_debounce' || key === 'batch_max_wait') updateBatchingField(key, t.value);
      else updateAutomationConfigField(key, t.value);
      return;
    }
    if (t.matches && t.matches('[data-aut-window]')) {
      updateWindowField(t.dataset.autWindow, t.value);
      return;
    }
    if (t.matches && t.matches('[data-aut-quota]')) {
      updateQuotaField(t, t.value);
      return;
    }
    if (t.matches && t.matches('[data-aut-soft]')) {
      updateSoftWeight(t.dataset.autSoft, t.value);
      return;
    }
    if (t.matches && t.matches('[data-aut-template-text]')) {
      updateTemplateField(t.dataset.autTemplateText, 'text', t.value);
      return;
    }
    if (t.matches && t.matches('[data-aut-template-name]')) {
      updateTemplateField(t.dataset.autTemplateName, 'name', t.value);
      return;
    }
    if (t.matches && t.matches('[data-aut="rule-score"]')) {
      var r = findRule(t.dataset.ruleId);
      if (!r) return;
      var v = Number(t.value);
      if (!isFinite(v)) return;
      r.condition.value = Math.max(0, Math.min(10, v));
      saveAutomationRemote();
      refreshDiffUI();
      scheduleAutoVersion('Изменён порог правила оценки ИИ');
      return;
    }
    var inSet = t.closest && t.closest('#set');
    if (!inSet) return;
    var isControl = t.matches && t.matches('[data-sh-input],[data-sh-select],[data-sh-range],[data-sh-source-limit],[data-sh-chip-add]');
    if (!isControl) return;
    var panel = qs('#shPanel');
    var tab = panel && panel.dataset ? (panel.dataset.tab || 'general') : 'general';
    var keyPath = t.dataset.shInput || t.dataset.shSelect || t.dataset.shRange || (t.dataset.shSourceLimit ? ('sources.' + t.dataset.shSourceLimit + '.daily_application_limit') : '');
    if (keyPath && t.type !== 'file') {
      AUT.drafts[tab] = AUT.drafts[tab] || { values: {}, dirty: false, at: 0 };
      if (keyPath === 'telegram.channels' || tab === 'search') keyPath = keyPath;
      if (tab !== 'general' || keyPath) {
        AUT.drafts[tab].values[keyPath] = t.value;
        AUT.drafts[tab].dirty = true;
        AUT.drafts[tab].at = Date.now();
        saveState();
      }
    }
    markDirty(t);
    refreshDiffUI();
  }
  function handleChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.matches && t.matches('[data-aut="rule-cond"]')) {
      var r = findRule(t.dataset.ruleId);
      if (!r) return;
      var type = t.value;
      r.condition = type === 'company_in_blacklist' ? { type: type } : type === 'salary' ? { type: type, operator: '>', value: 'median' } : { type: type, operator: '>', value: 8 };
      renderRulesList(); saveAutomationRemote(); refreshDiffUI(true);
      scheduleAutoVersion('Изменено условие правила');
      return;
    }
    if (t.matches && t.matches('[data-aut="rule-action"]')) {
      var r2 = findRule(t.dataset.ruleId);
      if (!r2) return;
      r2.action = t.value;
      saveAutomationRemote(); refreshDiffUI(true);
      scheduleAutoVersion('Изменено действие правила');
      return;
    }
    if (t.matches && t.matches('[data-aut-input]')) {
      // commit on blur/change too (already handled on input)
      return;
    }
    if (t.matches && t.matches('[data-aut-window]')) { updateWindowField(t.dataset.autWindow, t.value); return; }
    if (t.matches && t.matches('[data-aut="tz-select"]')) {
      AUT.windows = AUT.windows || defaultWindows();
      AUT.windows.timezone = t.value;
      saveAutomationRemote(); updateWindowsUI(); paintValidation(); refreshDiffUI();
      scheduleAutoVersion('Изменён часовой пояс окон');
      return;
    }
    if (t.matches && t.matches('[data-aut-quota]')) { updateQuotaField(t, t.value); return; }
    if (t.matches && t.matches('[data-aut-binding]')) {
      var bId = t.dataset.bindingId;
      var binding = (AUT.bindings || []).find(function (b) { return b.id === bId; });
      if (!binding) return;
      if (t.dataset.autBinding === 'resume') binding.resumeId = t.value;
      else if (t.dataset.autBinding === 'template') binding.templateId = t.value;
      saveAutomationRemote(); refreshDiffUI(true);
      scheduleAutoVersion('Изменена связка: резюме/шаблон письма');
      return;
    }
    var inSet = t.closest && t.closest('#set');
    if (!inSet) return;
    if (t.matches && t.matches('[data-sh-select],[data-sh-input],[data-sh-toggle],[data-sh-range]')) {
      markDirty(t);
      refreshDiffUI();
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) {
        decorateOverrides(panel, panel.dataset.tab);
      }
    }
  }
  function markDirty(target) {
    var cont = target.closest && (target.closest('.aut-rel-field') || target.closest('.sh-mini-field') || target.closest('.sh-field') || target.closest('.sh-row'));
    if (!cont) return;
    cont.classList.add('aut-dirty');
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT') cont.classList.add('aut-dirty-input');
    clearTimeout(cont._autDirtyTimer);
    cont._autDirtyTimer = setTimeout(function () {
      var head = qs('#shHeaderState');
      var txt = head ? (head.textContent || '') : '';
      if (/сохранены/.test(txt) && !cont.classList.contains('aut-invalid')) {
        cont.classList.remove('aut-dirty', 'aut-dirty-input');
      } else if (!/сохранены/.test(txt)) {
        cont._autDirtyTimer = setTimeout(function () { markDirty(target); }, 900);
      }
    }, 1300);
  }
  function handlePanelClickDirty(e) {
    var t = e.target;
    if (!t || !t.closest || !t.closest('#set')) return;
    if (t.closest('[data-sh-toggle],[data-sh-choose],[data-sh-multi],[data-sh-search-format],[data-sh-chip-remove]')) {
      markDirty(t);
      refreshDiffUI();
      setTimeout(function () { refreshDiffUI(true); }, 0);
      scheduleAutoVersion();
    }
  }
  function handlePanelKeydownDirty(e) {
    if (!e.target || !e.target.closest || !e.target.closest('#shPanel')) return;
    if (e.key === 'Enter' || e.key === ',' || e.key === 'Backspace') {
      setTimeout(function () { refreshDiffUI(true); scheduleAutoVersion(); }, 0);
    }
  }
  function onDocKeydown(e) {
    if (e.key === 'Escape') {
      var bar = qs('#autDiffBar');
      if (bar && bar.classList.contains('pop-open')) { toggleDiffPop(false); }
    }
  }

  /* ────────────────────────────── tab indicators ────────────────────────────── */
  function updateTabIndicators() {
    qsa('.sh-tab[data-sh-tab]').forEach(function (tabEl) {
      var key = tabEl.dataset.shTab;
      tabEl.classList.remove('aut-tab-paused', 'aut-tab-error');
      if (key === 'general') {
        if (healthOf('llm').state !== 'ok') tabEl.classList.add(healthOf('llm').state === 'error' ? 'aut-tab-error' : 'aut-tab-paused');
        return;
      }
      var platform = TAB_TO_PLATFORM[key];
      if (!platform) return;
      var connected = platformConnectedInSnap(platform);
      tabEl.classList.toggle('aut-tab-connected', connected);
      var st = healthOf(platform).state || 'ok';
      if (st === 'paused') tabEl.classList.add('aut-tab-paused');
      else if (st === 'error') tabEl.classList.add('aut-tab-error');
    });
  }

  /* ────────────────────────────── boot ────────────────────────────── */
  var booted = false;
  var bootTimer = 0;
  function decorateCurrentPanel() {
    var panel = qs('#shPanel');
    if (panel && panel.dataset && panel.dataset.tab) onPanelRendered(panel, panel.dataset.tab);
  }
  function hydrateVersionsLive() {
    if (!live() || !hub() || !hub().api) return;
    hub().api('/api/settings/versions', 'GET').then(function (res) {
      var list = res && Array.isArray(res.versions) ? res.versions : [];
      if (!list.length) return;
      var mapped = list.filter(function (v) { return v && v.snapshot; }).map(function (v) {
        var auto = v.automation || {};
        return {
          id: v.id, remoteId: v.id, at: v.created_at || v.at || new Date().toISOString(),
          description: v.description || 'Снимок настроек', snapshot: v.snapshot, automation: auto,
          sig: payloadSignature(v.snapshot, auto)
        };
      });
      if (mapped.length) { AUT.versions = mapped.slice(0, 10); saveState(); }
    }).catch(function () { /* local seeds remain */ });
  }
  function boot() {
    if (booted) return;
    var b = hub();
    if (!b || !b.getSnapshot || !b.getSnapshot() || !qs('#shRoot')) {
      clearTimeout(bootTimer);
      bootTimer = setTimeout(boot, 140);
      return;
    }
    booted = true;
    AUT.ui = AUT.ui || {};
    AUT.priority = normalizePriority(AUT.priority);
    if (!Array.isArray(AUT.rules) || !AUT.rules.length) AUT.rules = defaultRules();
    var activeId = activeProfileId();
    AUT.activeProfileId = activeId || '__default__';
    ensureProfileState(AUT.activeProfileId);
    seedVersions();
    ensureHeaderTools();
    ensureDiffBar();
    registerPaletteActions();
    refreshDiffUI(true);
    startQueuePulse();
    updateTabIndicators();
    decorateCurrentPanel();
    observeDom();
    bindDragAndDrop();
    document.addEventListener('click', handleClick, false);
    window.addEventListener('click', handlePanelClickDirty, true);
    document.addEventListener('keydown', handlePanelKeydownDirty, true);
    document.addEventListener('input', handleInput, true);
    document.addEventListener('change', handleChange, true);
    document.addEventListener('keydown', onDocKeydown);
    document.addEventListener('input', function (e) {
      if (e.target && e.target.closest && e.target.closest('#shPanel')) scheduleAutoVersion();
    }, true);
    document.addEventListener('change', function (e) {
      if (e.target && e.target.closest && e.target.closest('#shPanel')) scheduleAutoVersion();
    }, true);
    hydrateVersionsLive();
    hydrateAutomationLive();
    // settings-hub can re-mount after live sync; keep decorations fresh
    setInterval(function () {
      if (!qs('#shRoot')) { booted = false; clearTimeout(bootTimer); bootTimer = setTimeout(boot, 200); return; }
      var headEl = qs('#shHeaderState');
      reapplyHeaderValidation();
      observeHeaderValidation();
      if (headEl && /Все изменения сохранены/.test(headEl.textContent || '')) {
        var changedDrafts = false;
        Object.keys(AUT.drafts || {}).forEach(function (k) {
          if (AUT.drafts[k] && AUT.drafts[k].dirty) {
            AUT.drafts[k].dirty = false;
            AUT.drafts[k].values = {};
            changedDrafts = true;
          }
        });
        if (changedDrafts) saveState();
      }
      if (!qs('.aut-diffbar')) ensureDiffBar();
      ensureHeaderTools();
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) {
        var tab = panel.dataset.tab;
        var missing = (tab === 'general' && !qs('#aut-rules-card', panel) && !!qs('.sh-bento', panel) && !qs('.aut-local-error', panel)) ||
          (TAB_TO_PLATFORM[tab] && !qs('[data-aut-health-host]', panel) && !!qs('.sh-bento', panel));
        if (missing) onPanelRendered(panel, tab);
      }
      updateTabIndicators();
    }, 900);
  }

  /* expose hooks used by settings-hub */
  window.CJSettingsAutomation = {
    guardSave: guardSave,
    onPanelRendered: onPanelRendered,
    errorBoundaryHtml: errorBoundaryHtml,
    sanitizeJson: sanitizeJson,
    runAction: runAction,
    onProfileEvent: onProfileEvent,
    onPlatformAuthChange: function (tab, connected) {
      updateTabIndicators();
      var panel = qs('#shPanel');
      if (panel && panel.dataset && panel.dataset.tab) refreshHealthHost(panel, panel.dataset.tab);
    },
    profiles: function () { return hub() && hub().getProfiles ? hub().getProfiles() : null; },
    validatePathForSave: guardSave,
    version: '1.0'
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
