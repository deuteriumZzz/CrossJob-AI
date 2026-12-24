/* Отрисовка и обновление экрана настроек. */

import {
  GENERAL_SECTIONS, GENERAL_SECTION_KEY, REDUCE, TABS, TAB_ACCENT, TAB_KEY,
} from './constants.js';
import { shIcon, shUI } from './icons.js';
import { HUB } from './state.js';
import { brandIcon, h, q, qa } from './helpers.js';
import { setSaveState } from './saving.js';
import { mountPlatformAuth } from './platform-gate.js';
import { cycleVisualHtml } from './general/cycle.js';
import { distributionRowsHtml } from './general/limits.js';
import { renderGeneral } from './general/index.js';
import { sugHydrate } from './suggestions.js';
import { resumeLoad, resumeReadLinkedin, resumeState } from './resumes.js';
import { RENDERERS } from './tabs/index.js';
import { loadHhCounts } from './query-counts.js';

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

export function skeletonHtml() {
  return '<div class="wrap sh-wrap" id="shRoot">' +
    '<header class="sh-hero">' +
    '<div><h1>Настройки</h1></div>' +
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
    '<div class="sh-palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> выбрать · <kbd>Enter</kbd> открыть</span></div>' +
    '</div></div>' +
    '</div>';
}

export function renderContent(animate) {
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

export function rerenderKeepScroll(animate) {
  const scr = document.getElementById('set');
  const top = scr ? scr.scrollTop : 0;
  renderContent(animate);
  if (scr) scr.scrollTop = top;
  updateTabsDOM();
  requestAnimationFrame(updateLens);
}

export function updateTabsDOM() {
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

export function updateHeaderData() {
  if (!HUB.root) return;
  updateTabsDOM();
  if (HUB.ui.tab === 'general' && q('#shDistRows', HUB.root)) {
    q('#shDistRows', HUB.root).innerHTML = distributionRowsHtml();
    const visual = q('.sh-cycle-visual', HUB.root);
    if (visual) renderCycleVisualIn(visual);
  }
  setSaveState();
}

export function renderCycleVisualIn(host) {
  const html = cycleVisualHtml();
  if (!host || host.dataset.html === html) return; // то же самое — анимацию не сбиваем
  host.dataset.html = html;
  host.innerHTML = html;
}

export function refreshDistributionRows() {
  if (!HUB.root) return;
  const box = q('#shDistRows', HUB.root);
  if (box) box.innerHTML = distributionRowsHtml();
  refreshCycle();
}

export function refreshCycle() {
  renderCycleVisualIn(q('.sh-cycle-visual', HUB.root));
}

export function updateLens() {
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
  lens.style.borderColor = 'color-mix(in srgb, ' + accent + ' 32%, var(--sh-line-2))';
  lens.style.background = 'linear-gradient(180deg, color-mix(in srgb, ' + accent + ' 10%, var(--sh-hover)), var(--sh-hover))';
}

export function switchTab(key, opts) {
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

export function setGeneralSection(key, opts) {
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
