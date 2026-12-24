/* Поиск по настройкам. */

import { REDUCE } from './constants.js';
import { shIcon } from './icons.js';
import { HUB } from './state.js';
import { h, q, qa, restartClass } from './helpers.js';
import { openCatalogDrawer, openDrawer } from './drawers/index.js';
import { SEARCH_INDEX, paletteGroupLabel } from './search-index.js';
import { setGeneralSection, switchTab } from './render.js';

export function openPalette() {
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

export function closePalette() {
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

export function renderPaletteResults() {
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

export function updatePaletteSelection() {
  if (!HUB.root) return;
  qa('.sh-palette-item', HUB.root).forEach((el, i) => {
    el.classList.toggle('on', i === HUB.ui.paletteSel);
    if (i === HUB.ui.paletteSel) el.scrollIntoView({ block: 'nearest' });
  });
}

export function openSearchResult(idx) {
  const it = SEARCH_INDEX[idx];
  if (!it) return;
  closePalette();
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
