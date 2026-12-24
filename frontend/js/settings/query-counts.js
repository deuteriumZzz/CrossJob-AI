/* Сколько вакансий hh находит по каждому запросу. */

import { HUB } from './state.js';
import { q, qa, restartClass, shNum } from './helpers.js';
import { api } from './api.js';
import { hhParams } from './tabs/headhunter.js';

export async function loadHhCounts(force) {
  if (HUB.hhCountsBusy) return;
  const params = hhParams();
  const queries = params.queries || [];
  if (!queries.length) { HUB.hhCounts = {}; updateQueryCountsDom(); return; }
  if (!HUB.snap.hh.connected) { HUB.hhCounts = {}; updateQueryCountsDom(); return; }
  HUB.hhCountsBusy = true;
  if (force) HUB.hhCounts = null;
  HUB.hhCounts = null;
  updateQueryCountsDom();
  try {
    const res = await api('/api/hh/counts', 'POST', params);
    HUB.hhCounts = res && typeof res === 'object' ? res : {};
  } catch (e) {
    HUB.hhCounts = {};
  }
  HUB.hhCountsBusy = false;
  updateQueryCountsDom();
}

function updateQueryCountsDom() {
  if (!HUB.root) return;
  const counts = HUB.hhCounts;
  qa('[data-sh-query-index]', HUB.root).forEach(chip => {
    const idx = Number(chip.dataset.shQueryIndex);
    const text = chip.dataset.shQueryText || (hhParams().queries || [])[idx];
    const cntEl = q('[data-sh-query-count]', chip);
    if (!cntEl) return;
    if (counts === null) { cntEl.textContent = '[…]'; cntEl.classList.add('loading'); return; }
    cntEl.classList.remove('loading');
    const val = counts && Object.prototype.hasOwnProperty.call(counts, text) ? counts[text] : null;
    cntEl.textContent = val != null ? '[' + shNum(val) + ']' : '[—]';
    if (val != null) restartClass(cntEl, 'bump');
  });
  const totalEl = q('#shQueriesTotal', HUB.root);
  if (totalEl) {
    if (counts) totalEl.textContent = shNum(Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0));
    else totalEl.textContent = '—';
  }
}
