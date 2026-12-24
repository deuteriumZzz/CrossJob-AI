/* Изменение значений из переключателей и полей. */

import { HUB } from './state.js';
import { getPath, h, q, qa, restartClass, setPath, toastHub } from './helpers.js';
import { api } from './api.js';
import {
  execSave, flushSaves, queuePathSave, saveLLMNow,
} from './saving.js';
import { activeCycleSources } from './general/cycle.js';
import { lettersBody } from './general/letters.js';
import { hhMessagesBody } from './tabs/headhunter.js';
import {
  refreshDistributionRows, renderContent, renderCycleVisualIn, rerenderKeepScroll,
} from './render.js';

export function coerceValue(path, raw, old) {
  if (Array.isArray(old)) return raw;
  if (typeof old === 'number') return raw === '' ? null : Number(raw);
  if (path === 'hh.schedule.per_day' || path === 'limits.daily_application_limit' || path === 'limits.linkedin_daily_application_limit' || path === 'limits.job_max_applications' || path === 'limits.application_retention_days' || path === 'limits.continuous_cycle_gap_minutes' || path === 'limits.total_daily_application_limit' || path.endsWith('max_post_age_days') || path.endsWith('channel_backfill_days') || path.endsWith('daily_message_limit') || path.endsWith('message_delay_min_seconds') || path.endsWith('message_delay_max_seconds') || path.endsWith('salary_min') || path.endsWith('salary_max') || path.endsWith('min_salary') || path.endsWith('.salary') || path.endsWith('.sort') || path.endsWith('filter_posted_within_days')) {
    return raw === '' || raw == null ? (path === 'limits.total_daily_application_limit' ? null : 0) : Number(raw);
  }
  if (path === 'telegram.active_hours_start' || path === 'telegram.active_hours_end') return raw === '' ? null : Number(raw);
  return raw;
}

export function updateDerivedUI(path) {
  if (path === 'platform.habr_career.tags') { /* pills updated in place */ }
}

function setToggleElement(btn, on) {
  btn.setAttribute('aria-checked', on ? 'true' : 'false');
}

export async function handleTogglePath(path, btn) {
  const old = getPath(HUB.snap, path);
  const next = !old;
  setPath(HUB.snap, path, next);
  setToggleElement(btn, next);
  if (path === 'llm.fallback_enabled') {
    execSave('llm', saveLLMNow).then(() => renderContent(false)).catch(() => {});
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
  const chip = q('[data-sh-anchor="card-distribution"] .sh-card-badge', HUB.root);
  if (chip) chip.textContent = activeCycleSources().length + ' из 6 в круге';
}

export function handleChoosePath(path, rawValue, btn) {
  if (path === 'app-theme') return;
  const old = getPath(HUB.snap, path);
  let value = coerceValue(path, rawValue, old);
  if (path.startsWith('limits.cover_letter_')) value = String(rawValue);
  if (path === 'hh.schedule.reply') value = rawValue === 'bots';
  if (path === 'platform.habr_career.qualification' || path === 'platform.habr_career.employment_type' || path === 'platform.linkedin.sort_by' || path === 'platform.avito.qualification' || path === 'platform.avito.employment_type' || path === 'platform.avito.schedule' || path === 'platform.avito.feature') {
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

export function handleMultiPath(path, rawValue, btn) {
  const old = getPath(HUB.snap, path);
  const arr = Array.isArray(old) ? old.slice() : [];
  const numeric = path === 'hh.schedule.days' || path === 'hh.schedule.hours';
  const value = numeric ? Number(rawValue) : rawValue;
  const idx = arr.map(String).indexOf(String(rawValue));
  if (numeric && idx >= 0 && arr.length === 1) {
    toastHub('Оставьте хотя бы один ' + (path.endsWith('days') ? 'день' : 'час') + '. Чтобы остановить отклики, выключите площадку');
    return;
  }
  if (idx >= 0) arr.splice(idx, 1); else arr.push(value);
  if (numeric) arr.sort((a, b) => Number(a) - Number(b));
  setPath(HUB.snap, path, arr);
  const on = arr.map(String).includes(String(rawValue));
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (on) restartClass(btn, 'sh-pop');
  queuePathSave(path, 0);
}

export function handleSearchFormats(path, rawValue, btn) {
  const s = HUB.snap.search;
  const key = rawValue;
  const next = !s[key];
  s[key] = next;
  btn.classList.toggle('on', next);
  btn.setAttribute('aria-pressed', next ? 'true' : 'false');
  if (next) restartClass(btn, 'sh-pop');
  queuePathSave('search.' + key, 0);
}
