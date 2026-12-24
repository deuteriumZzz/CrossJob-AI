/* Карточка аналитики на Главной. */

import { AH, num } from './common.js';
import { loadData } from './loading.js';
import { shellHtml } from './shell.js';
import { CH } from './chat-data.js';
import { AG } from './agent-branches.js';
import { loadAgent } from './agent-feed.js';
import { initChats, renderChats } from './chat-list.js';

export function renderStats() {
  const box = document.getElementById('stats');
  if (!box) return;
  if (!box.querySelector('.ah-inbox')) { box.innerHTML = shellHtml(); CH.open = ''; AG.key = ''; loadAgent(); }
  else renderChats();
  initChats();
  if (!AH.data && !AH.loading) loadData(true);
}

export function updateHomePromo() {
  if (!AH.data) return;
  const week = (((AH.data.totals || {}).week || {}).all || {}).sent || 0;
  const b = document.querySelector('.promo[data-act="analytics"] b');
  if (b) b.textContent = week ? '+' + num(week) : '0';
}
