/* Шторки и окна настроек. */

import { HH_ORDER, HH_SCHEDULE, PLATFORM_LABEL, REDUCE } from '../constants.js';
import { shIcon, shUI } from '../icons.js';
import { HUB } from '../state.js';
import { clone, curSym, h, q, shNum, toastHub } from '../helpers.js';
import { api } from '../api.js';
import { execSave, refreshStatusSoon, saveHHNow, savePlatformNow } from '../saving.js';
import { fieldLabel, icTile, selectField } from '../controls.js';
import { hhParams } from '../tabs/headhunter.js';
import { CATALOG_META, platformCatalogIds } from '../platform-catalog.js';
import { draftChipBox, draftPills, draftRange, draftToggle } from './controls.js';
import { profileData, profileDrawerBody, profileFilled, profileFromResume } from './profile.js';
import { renderContent } from '../render.js';

const DRAWERS = {
  'hh-profile': {
    icon: 'user', color: '#A78BFA', title: 'Анкета о себе', sub: 'То, чего нет в резюме',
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
    icon: 'wallet', color: '#22C55E', title: 'Зарплата', sub: 'Для всех запросов hh.ru',
    render() {
      const d = HUB.ui.drawerDraft || {};
      return draftRange('salary', 'Минимальная зарплата', 0, 600000, 10000, '', v => v > 0 ? shNum(v) + ' ' + curSym(d.currency || 'RUR') : 'Любая') +
        '<div class="sh-field"><div class="sh-field-label"><span>Валюта</span></div>' + draftPills('currency', [['RUR', '₽ Рубль'], ['USD', '$ Доллар'], ['EUR', '€ Евро']], 'currency', false, d.currency || 'RUR') + '</div>' +
        '';
    },
    apply() { return ['salary', 'currency']; }
  },
  'hh-geo': {
    icon: 'geo', color: '#06B6D4', title: 'География', sub: 'Формат работы задаётся в «Общих»',
    render() {
      const d = HUB.ui.drawerDraft || {};
      const areas = (typeof D !== 'undefined' && Array.isArray(D.areas)) ? D.areas : [];
      return '<div class="sh-field">' + fieldLabel('Города поиска', '<span class="sh-field-hint">пусто — во всех городах</span>') +
        draftChipBox('city', d.city || [], 'info', 'Начните вводить город…', { list: 'shAreasList' }) +
        '<datalist id="shAreasList">' + areas.map(a => '<option value="' + h(a) + '"></option>').join('') + '</datalist></div>' +
        draftToggle('city_any', 'Удалёнка из любых городов', 'Список городов на удалёнку не действует') +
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

export function openDrawer(type) {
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

export function refreshDrawerBody() {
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

export async function applyDrawer() {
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
  }).join('') : '<span class="sh-query-empty">Все специализации.</span>';
  const list = Object.keys(groups).map(g =>
    '<div class="sh-cat-group" data-sh-cat-group><div class="sh-cat-cap">' + h(g) + '</div><div class="sh-cat-items">' +
    groups[g].map(it => '<button type="button" class="sh-cat-item' + (selected.map(String).includes(String(it.id)) ? ' on' : '') + '" data-sh-draft-cat="' + h(it.id) + '" aria-pressed="' + selected.map(String).includes(String(it.id)) + '">' +
      '<span>' + h(it.title) + '</span>' + shUI('check', 12) + '</button>').join('') +
    '</div></div>').join('');
  return '<div class="sh-field"><input class="sh-input" type="search" id="shCatSearch" placeholder="Поиск специализации…" aria-label="Поиск специализации"></div>' +
    '<div class="sh-field"><div class="sh-field-label"><span>Выбрано</span><span class="sh-field-hint" id="shCatCount">' + selected.length + '</span></div><div class="sh-spec-tags" id="shCatSelected">' + chips + '</div></div>' +
    '<div class="sh-cat-list" id="shCatList">' + (list || '<div class="sh-empty-line">' + shIcon('tag', 18) + '<span>Каталог не загрузился. Обновите страницу.</span></div>') + '</div>';
}

export function openCatalogDrawer(source) {
  source = CATALOG_META[source] ? source : 'habr_career';
  const meta = CATALOG_META[source];
  const p = (HUB.snap.platform || {})[source] || {};
  HUB.ui.drawer = 'catalog';
  HUB.ui.catalogSource = source;
  HUB.ui.drawerDraft = { selected: platformCatalogIds(source, p).slice() };
  const html = '<div class="sh-drawer sh-drawer-wide" role="dialog" aria-modal="true" aria-label="' + h(meta.title) + ' · ' + h(PLATFORM_LABEL[source] || source) + '">' +
    '<div class="sh-drawer-head">' + icTile('tag', source === 'getmatch' ? '#8B5CF6' : source === 'geekjob' ? '#65B762' : '#F59E0B') +
    '<div class="sh-card-titles"><h2>' + h(meta.title) + ' · ' + h(PLATFORM_LABEL[source] || source) + '</h2><p>Поиск пойдёт по каждому направлению</p></div>' +
    '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
    '<div class="sh-drawer-body" id="shDrawerBody">' + catalogDrawerBody() + '</div>' +
    '<div class="sh-drawer-foot"><button type="button" class="sh-btn ghost" data-sh-action="catalog-clear">Очистить</button>' +
    '<button type="button" class="sh-btn primary" data-sh-action="apply-catalog">Применить</button></div></div>';
  openOverlay(html, false);
}

export async function applyCatalogDrawer() {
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

export async function removeCatalogItem(source, id) {
  const meta = CATALOG_META[source];
  if (!meta) return;
  const p = HUB.snap.platform[source] = HUB.snap.platform[source] || {};
  const ids = platformCatalogIds(source, p).filter(x => String(x) !== String(id));
  if (meta.field === 'search_tags') p[meta.field] = ids.join(',');
  else p[meta.field] = ids;
  renderContent(false);
  await execSave('platform.' + source, () => savePlatformNow(source)).catch(() => {});
}

export function openOverlay(html, center) {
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

export function closeOverlay() {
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

export function openModal(html) {
  openOverlay(html, true);
}

/* modals */
export function openConfirmModal(title, text, action, data) {
  const html = '<div class="sh-modal sh-modal-sm" role="dialog" aria-modal="true" aria-label="' + h(title) + '">' +
    '<div class="sh-modal-head">' + icTile('trash', '#FF3B30') +
    '<div class="sh-card-titles"><h2>' + h(title) + '</h2></div>' +
    '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
    '<div class="sh-modal-body"><p class="sh-modal-text">' + text + '</p>' +
    '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
    '<button type="button" class="sh-btn danger" data-sh-action="' + h(action) + '"' + Object.entries(data || {}).map(([k, v]) => ' data-' + k + '="' + h(v) + '"').join('') + '>Подтвердить</button></div></div></div>';
  openModal(html);
}
