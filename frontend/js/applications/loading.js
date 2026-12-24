/* Загрузка откликов. */

import { AH } from './common.js';
import { renderStats, updateHomePromo } from './home-promo.js';

async function fetchHub() {
  const r = await fetch('/api/applications/hub?feed=' + AH.feed, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

export async function loadData(silent) {
  if (AH.loading) return false;
  AH.loading = true;
  const before = AH.data && AH.data.generated_at;
  try {
    AH.data = await fetchHub();
    AH.live = true;
    AH.error = '';
  } catch (e) {
    AH.live = false;
    AH.error = e.message || 'нет связи';
  }
  AH.loading = false;
  updateHomePromo();
  const stats = document.getElementById('stats');
  if (stats && !stats.hidden && !silent) renderStats();
  return !!AH.data && AH.data.generated_at !== before;
}
