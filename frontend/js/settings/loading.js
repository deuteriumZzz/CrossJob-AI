/* Загрузка сводки настроек и справочников. */

import { HUB } from './state.js';
import { h, toastHub } from './helpers.js';
import { api } from './api.js';
import { flushSaves } from './saving.js';
import { renderContent, updateHeaderData } from './render.js';

let catalogPromise = null;

function ensureCatalogs() {
  if (catalogPromise) return catalogPromise;
  catalogPromise = Promise.all([
    fetch('data/habr-filters.json').then(r => (r.ok ? r.json() : [])).catch(() => []),
    fetch('data/platform-filters.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}))
  ]).then(([habr, plat]) => {
    HUB.catalogs = {
      habr: Array.isArray(habr) ? habr : [],
      geekjob: Array.isArray(plat.geekjob) ? plat.geekjob : [],
      getmatch: Array.isArray(plat.getmatch) ? plat.getmatch : []
    };
    if (!HUB.catalogs.habr.length) catalogPromise = null; // не загрузилось — попробуем при следующем обновлении
    return HUB.catalogs;
  });
  return catalogPromise;
}

export async function loadHubData(silent) {
  if (HUB.ui.refreshing) return;
  HUB.ui.refreshing = true;
  try {
    const [snap, status] = await Promise.all([
      api('/api/settings/hub'),
      api('/api/status').catch(() => null)
    ]);
    HUB.snap = snap;
    HUB.status = status;
    HUB.ui.loadError = '';
    HUB.ui.lastError = '';
    HUB.hhCounts = null;
    ensureCatalogs();
    updateHeaderData();
  } catch (e) {
    // Без сервера показывать нечего: настройки живут только в нём.
    HUB.ui.loadError = e.message || 'Сервер не отвечает';
    if (!HUB.snap && HUB.root) renderContent(false);
    else if (!silent) toastHub('<b>Не обновилось</b> — ' + h(HUB.ui.loadError));
  } finally {
    HUB.ui.refreshing = false;
  }
}

export async function refreshAll(showToast) {
  if (HUB.ui.refreshing) return;
  await flushSaves();
  await loadHubData(true);
  renderContent(false);
  if (showToast) toastHub('<b>Данные обновлены</b>');
}
