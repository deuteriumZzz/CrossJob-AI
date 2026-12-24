/* Фильтры площадок из справочника. */

import { shIcon, shUI } from './icons.js';
import { HUB } from './state.js';
import { h } from './helpers.js';
import { chipBox, fieldLabel, hintLine } from './controls.js';

export const CATALOG_META = {
  habr_career: { catalog: 'habr', field: 'specialization_ids', title: 'Специализации', hint: 'Поиск пойдёт по каждому выбранному направлению.', fallback: 174 },
  geekjob: { catalog: 'geekjob', field: 'search_tags', title: 'Специализации и технологии', hint: 'Поиск пойдёт по каждому выбранному тегу.', fallback: 436 },
  getmatch: { catalog: 'getmatch', field: 'specializations', title: 'Специализации', hint: 'Поиск пойдёт по каждой выбранной специализации.', fallback: 49 }
};

// Что из Общих сайт фильтрует сам, что частично, чего на сайте нет.
// Источник — FILTER_SUPPORT в backend/jobs/filters.py (через снимок).
const GENERAL_FILTERS = [['formats', 'Формат'], ['levels', 'Уровень'], ['employment', 'Занятость'], ['period', 'Свежесть'], ['salary', 'С зарплатой']];

const SUPPORT_TIP = { remote: 'только «Удалённо»', single: 'один вариант за раз' };

export function generalFiltersNote(source) {
  const sup = ((HUB.snap && HUB.snap.filter_support) || {})[source] || {};
  const chips = GENERAL_FILTERS.map(([key, label]) => {
    const v = sup[key];
    const tone = v === true ? 'on' : v ? 'part' : 'off';
    const tip = v === true ? 'сайт фильтрует сам' : v ? 'частично: ' + (SUPPORT_TIP[v] || v) : 'на этом сайте такого фильтра нет';
    return '<span class="sh-gf ' + tone + '" title="' + h(tip) + '">' + (tone === 'on' ? shUI('check', 11) : '') + h(label) + '</span>';
  }).join('');
  return '<div class="sh-gf-note">' + hintLine('filter', 'Эти условия берутся из <button type="button" class="sh-link" data-sh-action="goto-general-filters">«Общих»</button>. Отмечены те, что сайт фильтрует сам.') +
    '<div class="sh-gf-chips">' + chips + '</div></div>';
}

export function platformCatalogIds(source, p) {
  const meta = CATALOG_META[source];
  if (!meta) return [];
  if (meta.field === 'search_tags') return String(p.search_tags || '').split(',').map(x => x.trim()).filter(Boolean);
  return Array.isArray(p[meta.field]) ? p[meta.field].map(String) : [];
}

export function platformCatalogBody(source) {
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
    (tags ? '<div class="sh-spec-tags">' + tags + '</div>' : '<div class="sh-empty-line">' + shIcon('tag', 18) + '<span>Ищем по всем специализациям.</span></div>') +
    '<button type="button" class="sh-btn outline w mt10" data-sh-drawer="catalog:' + h(source) + '">' + shUI('layers', 14) + ' Выбрать из каталога</button></div>' +
    hintLine('tag', meta.hint + ' В каталоге ' + (cat.length || meta.fallback) + ' направлений.');
}

export function platformKeywordsField(source, p) {
  return '<div class="sh-field">' + fieldLabel('Ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="platform.' + h(source) + '.search_positions">' + (p.search_positions || []).length + '</span>') +
    chipBox('platform.' + source + '.search_positions', p.search_positions || [], 'info', 'Например, Python, Backend…') + '</div>';
}
