/* Поля внутри шторок. */

import { shUI } from '../icons.js';
import { HUB } from '../state.js';
import { h, pct } from '../helpers.js';
import { fieldLabel } from '../controls.js';

export function draftChipBox(field, items, tone, placeholder, opts) {
  opts = opts || {};
  return '<div class="sh-chip-box" data-sh-draft-chip-box="' + h(field) + '">' +
    (items || []).map(v => '<span class="sh-tag ' + (tone || '') + '">' + h(v) + '<button type="button" data-sh-draft-chip-remove="' + h(field) + '" data-sh-value="' + h(v) + '" aria-label="Убрать ' + h(v) + '">' + shUI('close', 11) + '</button></span>').join('') +
    '<input type="text" data-sh-draft-chip-add="' + h(field) + '" placeholder="' + h(placeholder || 'Добавить…') + '" autocomplete="off" aria-label="' + h(placeholder || 'Добавить') + '"' + (opts.list ? ' list="' + h(opts.list) + '"' : '') + '>' +
    '</div>';
}

export function draftRange(field, label, min, max, step, suffix, displayFn) {
  const d = HUB.ui.drawerDraft || {};
  const val = Number(d[field] || 0);
  const disp = displayFn ? displayFn(val) : val + (suffix || '');
  return '<div class="sh-field">' + fieldLabel(label, '<output class="sh-range-val mono" data-sh-draft-out="' + h(field) + '">' + h(disp) + '</output>') +
    '<input type="range" class="sh-range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-sh-draft-range="' + h(field) + '" style="--p:' + pct(val, min, max).toFixed(1) + '%" aria-label="' + h(label) + '">' +
    '<div class="sh-range-scale"><span>' + h(min) + '</span><span>' + h(max) + '</span></div></div>';
}

export function draftPills(field, options, draftKey, multi, current) {
  const sel = multi ? (current || []) : [current];
  return '<div class="sh-pills" data-sh-draft-group="' + h(draftKey) + '">' + options.map(function (o) {
    const v = Array.isArray(o) ? o[0] : o;
    const l = Array.isArray(o) ? o[1] : o;
    const on = sel.map(String).includes(String(v));
    return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" ' + (multi ? 'data-sh-draft-multi' : 'data-sh-draft-single') + '="' + h(draftKey) + '" data-sh-value="' + h(v) + '" aria-pressed="' + on + '">' + h(l) + '</button>';
  }).join('') + '</div>';
}

export function draftToggle(field, title, sub) {
  const d = HUB.ui.drawerDraft || {};
  return '<div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">' + h(title) + '</div>' + (sub ? '<div class="sh-row-sub">' + h(sub) + '</div>' : '') + '</div>' +
    '<button type="button" class="sh-switch" role="switch" aria-checked="' + (d[field] ? 'true' : 'false') + '" aria-label="' + h(title) + '" data-sh-draft-toggle="' + h(field) + '"><i></i></button></div>';
}
