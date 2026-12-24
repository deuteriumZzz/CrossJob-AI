/* Общие настройки: запросы и строгость отбора. */

import { shIcon } from '../icons.js';
import { HUB } from '../state.js';
import { h, pct, q, qa, restartClass } from '../helpers.js';
import { api } from '../api.js';
import { queuePathSave, saveHHNow, scheduleSave } from '../saving.js';
import { chipBox, fieldLabel, hintLine, rangeField, textareaField } from '../controls.js';
import { hhParams } from '../tabs/headhunter.js';

export function queriesBody() {
  const s = HUB.snap.search;
  return '<div class="sh-field">' + fieldLabel('Должности и ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="search.positions">' + (s.positions || []).length + '</span>') +
    chipBox('search.positions', s.positions || [], 'info', 'Например, Python-разработчик…') + '</div>' +
    '<div class="sh-field">' + fieldLabel('Стоп-слова в названии', '<span class="sh-count-badge" data-sh-chip-count="search.title_blacklist">' + (s.title_blacklist || []).length + '</span>') +
    chipBox('search.title_blacklist', s.title_blacklist || [], 'danger', 'Например, стажировка, 1С…') + '</div>' +
    '<div class="sh-field">' + fieldLabel('Компании-исключения', '<span class="sh-count-badge" data-sh-chip-count="search.company_blacklist">' + (s.company_blacklist || []).length + '</span>') +
    chipBox('search.company_blacklist', s.company_blacklist || [], 'amber', 'Название компании…') + '</div>';
}

// B6/B7: один ползунок «Насколько строго отбирать» вместо двух порогов.
const STRICT_PRESETS = [[3, 'Мягко', 'отсекать только явные несовпадения'], [6, 'Баланс', 'пропускать не про мою профессию · рекомендуем'], [8, 'Строго', 'только уверенные совпадения']];

function strictHint(v) {
  const sc = HUB.scoreSample;
  if (!sc) return 'Считаем по журналу откликов…';
  if (!sc.length) return 'Подсказка появится после первых откликов.';
  const pass = sc.filter(x => x >= v).length;
  return 'Из последних ' + sc.length + ' оценённых вакансий прошли бы <b class="mono">' + pass + '</b>';
}

export function strictnessBody() {
  const v = Number(HUB.snap.limits.job_min_score) || 0;
  if (!HUB.scoreSample) loadScoreSample();
  return rangeField({ label: 'Насколько строго отбирать', path: 'limits.strictness', outPath: 'limits.strictness', min: 0, max: 10, step: 0.5, value: v, display: v.toFixed(1) + ' / 10', scale: ['всё подряд', 'только уверенные'] }) +
    '<div class="sh-hint-line" id="shStrictHint">' + shIcon('spark', 14) + '<span>' + strictHint(v) + '</span></div>' +
    '<div class="sh-pills">' + STRICT_PRESETS.map(p => '<button type="button" class="sh-pill' + (Math.abs(v - p[0]) < 0.01 ? ' on' : '') + '" data-sh-action="strict-preset" data-v="' + p[0] + '" title="' + h(p[2]) + '">' + h(p[1]) + '</button>').join('') + '</div>' +
    hintLine('info', 'ИИ ставит каждой вакансии балл от 0 до 10. Ниже порога агент не откликается.') +
    textareaField('limits.selection_rules', HUB.snap.limits.selection_rules || '', 3, 'По одному правилу в строке', 'На что не откликаться', {}) +
    '<div class="sh-pills" aria-label="Примеры правил">' + RULE_EXAMPLES.map(r => '<button type="button" class="sh-pill" data-sh-action="rule-add" data-rule="' + h(r) + '">+ ' + h(r) + '</button>').join('') + '</div>';
}

const RULE_EXAMPLES = ['без кадровых агентств и аутстаффа', 'только продуктовые компании', 'не банки, госкомпании и казино', 'без ночных смен и переработок', 'не руководящие позиции', 'английский не выше B1', 'только оформление по ТК'];

export function addRule(rule) {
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

export function setStrictness(v, final) {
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
  queuePathSave('limits.job_suitability_score', 400);
  queuePathSave('limits.job_min_score', final ? 0 : 400);
  // У hh свой режим отбора; порог он берёт отсюда же.
  if (HUB.snap.hh && HUB.snap.hh.connected) {
    const patch = { mode: v >= 5 ? 'balance' : 'normal' };
    Object.assign(hhParams(), patch);
    scheduleSave('hh-strict', () => saveHHNow({ params: patch }), final ? 0 : 600);
  }
}
