/* Автосохранение: очередь изменений и отправка на сервер. */

import { EMPLOYMENT, LEVELS, PLATFORM_EDITABLE } from './constants.js';
import { HUB } from './state.js';
import { clone, getPath, h, q, setPath, toastHub } from './helpers.js';
import { api } from './api.js';
import {
  refreshDistributionRows, renderContent, renderCycleVisualIn, updateHeaderData,
} from './render.js';

export function setSaveState() {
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

// Правки, которые ещё не ушли: ответ сервера на прошлое сохранение приносит
// старые значения, и без этого списка он откатил бы их в форме.
const edits = new Map();
// Сохранения идут по одному: порядок запросов — порядок ваших нажатий.
let tail = Promise.resolve();

export function execSave(key, fn) {
  HUB.ui.saving++;
  setSaveState();
  const p = tail.then(async () => {
    try {
      const res = await fn();
      edits.forEach((value, path) => setPath(HUB.snap, path, value));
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
  });
  tail = p.catch(() => {});
  HUB.pending.add(p);
  p.catch(() => {}).finally(() => HUB.pending.delete(p));
  return p;
}

export function scheduleSave(key, fn, delay) {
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

export async function flushSaves() {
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

export function scheduleResync() {
  clearTimeout(HUB.ui.refreshTimer);
  HUB.ui.refreshTimer = setTimeout(async () => {
    try {
      const [snap, status] = await Promise.all([api('/api/settings/hub'), api('/api/status').catch(() => HUB.status)]);
      HUB.snap = snap;
      if (status) HUB.status = status;
      if (!HUB.ui.drawer && !HUB.ui.modal && !HUB.ui.paletteOpen) {
        renderContent(false);
        updateHeaderData();
      }
    } catch (e) { /* остаёмся на текущем состоянии */ }
  }, 700);
}

export async function saveLLMNow() {
  const llm = HUB.snap.llm;
  const res = await api('/api/settings/llm', 'POST', {
    provider: llm.provider, fallback_enabled: !!llm.fallback_enabled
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

export async function savePlatformNow(source, values) {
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

export async function saveHHNow(patch) {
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

export function saveKeyForPath(path) {
  if (path.startsWith('llm.')) return 'llm';
  if (path.startsWith('limits.')) return 'limits';
  if (path.startsWith('search.')) return 'search';
  if (path.startsWith('platform.')) return 'platform.' + path.split('.')[1];
  if (path.startsWith('sources.')) return 'source.' + path.split('.')[1];
  return path; // hh, watch, telegram, outreach шлют одно поле — у каждого своя очередь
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
      return saveTelegramNow({ [field]: days }).then(() => saveWatchNow({ channel_backfill_days: days }));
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

export function queuePathSave(path, delay) {
  const key = saveKeyForPath(path);
  edits.set(path, clone(getPath(HUB.snap, path)));
  scheduleSave(key, () => {
    [...edits.keys()].filter(p => saveKeyForPath(p) === key).forEach(p => edits.delete(p));
    return runSaveForKey(path);
  }, delay == null ? 380 : delay);
}

export function refreshStatusSoon() {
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
