/* Кирпичики форм: карточки, переключатели, поля. */

import { shIcon, shUI } from './icons.js';
import { h, pct } from './helpers.js';

export function icTile(icon, color) {
  return '<span class="sh-ic" style="--ic:' + color + '">' + shIcon(icon, 20) + '</span>';
}

export function shCard(o) {
  const cls = 'sh-card' + (o.cls ? ' ' + o.cls : '');
  const style = '--cat:' + (o.color || '#6366F1') + ';--i:' + (o.index || 0);
  return '<section class="' + cls + '" style="' + style + '"' +
    (o.anchor ? ' data-sh-anchor="' + h(o.anchor) + '" id="' + h(o.anchor) + '"' : '') +
    ' data-search="' + h(o.search || (o.title + ' ' + (o.sub || ''))) + '">' +
    '<div class="sh-card-head">' + icTile(o.icon, o.color) +
    '<div class="sh-card-titles"><div class="sh-card-title">' + h(o.title) +
    (o.badge ? '<span class="sh-card-badge"' + (o.badgeId ? ' id="' + h(o.badgeId) + '"' : '') + '>' + h(o.badge) + '</span>' : '') +
    '</div>' + (o.sub ? '<div class="sh-card-sub">' + h(o.sub) + '</div>' : '') + '</div></div>' +
    '<div class="sh-card-body">' + (o.body || '') + '</div>' +
    '</section>';
}

export function shFilterCard(o) {
  return '<button type="button" class="sh-card sh-filter-card" style="--cat:' + o.color + ';--i:' + (o.index || 0) + '"' +
    ' data-sh-drawer="' + h(o.drawer) + '" data-sh-anchor="' + h(o.anchor) + '"' +
    ' data-search="' + h(o.title + ' ' + o.sub + ' ' + o.value) + '">' +
    '<span class="sh-card-head">' + icTile(o.icon, o.color) +
    '<span class="sh-card-titles"><span class="sh-card-title">' + h(o.title) + '</span><span class="sh-card-sub">' + h(o.sub) + '</span></span>' +
    '<span class="sh-filter-chev">' + shUI('chev', 16) + '</span></span>' +
    '<span class="sh-filter-value">' + h(o.value) + '</span>' +
    (o.hint ? '<span class="sh-filter-hint">' + h(o.hint) + '</span>' : '') +
    '</button>';
}

export function toggleRow(path, title, sub, value, extraClass) {
  return '<div class="sh-row ' + (extraClass || '') + '">' +
    '<div class="sh-row-text"><div class="sh-row-title">' + h(title) + '</div>' +
    (sub ? '<div class="sh-row-sub">' + h(sub) + '</div>' : '') + '</div>' +
    '<button type="button" class="sh-switch" role="switch" aria-checked="' + (value ? 'true' : 'false') + '" aria-label="' + h(title) + '" data-sh-toggle="' + h(path) + '"><i></i></button>' +
    '</div>';
}

export function pills(path, options, selected, multi, cls) {
  const sel = Array.isArray(selected) ? selected : [selected];
  return '<div class="sh-pills ' + (cls || '') + '" data-sh-group="' + h(path) + '">' + options.map(function (opt) {
    const v = Array.isArray(opt) ? opt[0] : opt;
    const l = Array.isArray(opt) ? opt[1] : opt;
    const on = sel.map(String).includes(String(v));
    return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" ' +
      (multi ? 'data-sh-multi' : 'data-sh-choose') + '="' + h(path) + '" data-sh-value="' + h(v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + h(l) + '</button>';
  }).join('') + '</div>';
}

export function chipTag(path, value, tone) {
  return '<span class="sh-tag ' + (tone || '') + '" data-sh-chip-item="' + h(value) + '">' + h(value) +
    '<button type="button" data-sh-chip-remove="' + h(path) + '" data-sh-value="' + h(value) + '" aria-label="Убрать ' + h(value) + '">' + shUI('close', 11) + '</button></span>';
}

export function chipBox(path, items, tone, placeholder, opts) {
  opts = opts || {};
  const list = Array.isArray(items) ? items : [];
  return '<div class="sh-chip-box" data-sh-chip-box="' + h(path) + '">' +
    list.map(v => chipTag(path, v, tone)).join('') +
    '<input type="text" data-sh-chip-add="' + h(path) + '" placeholder="' + h(placeholder || 'Добавить…') + '" autocomplete="off" aria-label="' + h(placeholder || 'Добавить') + '"' +
    (opts.list ? ' list="' + h(opts.list) + '"' : '') + '>' +
    '</div>';
}

export function fieldLabel(text, right) {
  return '<div class="sh-field-label"><span>' + h(text) + '</span>' + (right || '') + '</div>';
}

export function rangeField(o) {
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

export function inputField(path, value, opts) {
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

export function selectField(path, options, value, label, opts) {
  opts = opts || {};
  const cur = value == null ? '' : String(value);
  const has = options.some(o => String(o[0]) === cur);
  const list = !has ? [[cur, cur || '—']].concat(options) : options;
  return '<label class="sh-mini-field ' + (opts.wrapClass || '') + '">' + (label ? '<span>' + h(label) + '</span>' : '') +
    '<select class="sh-select" data-sh-select="' + h(path) + '"' + (opts.attrs || '') + ' aria-label="' + h(label || path) + '">' +
    list.map(o => '<option value="' + h(o[0]) + '"' + (String(o[0]) === cur ? ' selected' : '') + '>' + h(o[1]) + '</option>').join('') +
    '</select></label>';
}

export function textareaField(path, value, rows, placeholder, label, opts) {
  opts = opts || {};
  return '<div class="sh-field ' + (opts.wrapClass || '') + '">' +
    (label ? fieldLabel(label, opts.right || '') : '') +
    '<textarea class="sh-textarea" rows="' + (rows || 4) + '" data-sh-input="' + h(path) + '" placeholder="' + h(placeholder || '') + '" aria-label="' + h(label || path) + '">' + h(value || '') + '</textarea></div>';
}

export function hintLine(icon, text) {
  return '<div class="sh-hint-line">' + shIcon(icon || 'bolt', 14) + '<span>' + text + '</span></div>';
}

export function statusDot(kind) {
  return '<span class="sh-status-dot ' + kind + '"></span>';
}

