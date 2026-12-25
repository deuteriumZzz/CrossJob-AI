/* Запуск экрана «Общение»: переписка и аналитика. */

import { POLL_MS } from './common.js';
import { loadData } from './loading.js';
import { anTip, loadAnalytics, openLayer } from './analytics.js';
import { loadChats, refreshChats } from './chat-data.js';
import { AG, paintTrees } from './agent-branches.js';
import { loadAgent } from './agent-feed.js';
import { openNeed } from './chat-list.js';
import { buddy, kase } from './buddy.js';
import { openChat } from './chat-pane.js';
import { renderStats } from './home-promo.js';
import { onDocClick, onDocInput } from './events.js';
import './kase-settings.js';
import { linkedinAgentHtml } from './linkedin-agent.js';
import { announce } from './crew.js';

function watchTree() {
  if (AG.key) { paintTrees(); clearTimeout(AG.timer); }
  loadAgent();
}

document.addEventListener('click', onDocClick);
document.addEventListener('input', onDocInput);
document.addEventListener('pointerover', anTip);
document.addEventListener('focusin', anTip);
ACT.analytics = openLayer;
ONSHOW.stats = renderStats;
window.addEventListener('cj:live-ready', () => { loadData(false); loadChats(); });
// живая переписка: тик частый, а в сеть ходит реже — см. refreshChats. Второй вызов — из окна приложения:
// macOS усыпляет таймеры страницы, когда окно не в фокусе (backend/desktop/window.py)
setInterval(refreshChats, 5000);
window.__refreshActiveTab = refreshChats;
// аналитика обновляется сама, пока слой открыт
setInterval(() => { if (document.getElementById('ahLayer') && !document.hidden) loadAnalytics(); }, POLL_MS);
renderStats();

window.CJAppsHub = {
  openNeed, kase, buddy, announce, watchTree, linkedinAgentHtml,
  openChatWith: chat => { show('stats'); setTimeout(() => openChat(chat), 80); },
};
