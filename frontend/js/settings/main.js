/* Запуск экрана настроек. */

import { HUB } from './state.js';
import { q } from './helpers.js';
import { setSaveState } from './saving.js';
import { loadHubData } from './loading.js';
import { onDragOver, onDrop, resumeLoad, resumeSlots } from './resumes.js';
import { closeOverlay, openDrawer } from './drawers/index.js';
import { refreshCycle, renderContent, setGeneralSection, skeletonHtml, switchTab, updateLens, updateTabsDOM } from './render.js';
import { closePalette } from './palette.js';
import { handleChange, handleClick, handleInput, handleKeydown, handleSubmit } from './events.js';

function refreshFrame() {
  requestAnimationFrame(() => { updateLens(); setSaveState(); updateTabsDOM(); });
}

// раздел открыли или закрыли: вкладки переключает core/navigation.js через hidden
function onVisibility(set) {
  document.body.classList.toggle('sh-active', !set.hidden);
  if (!set.hidden) refreshFrame();
  else { closePalette(); closeOverlay(); }
}

function redraw() {
  renderContent(false);
  refreshFrame();
}

const set = document.getElementById('set');
set.innerHTML = skeletonHtml();
HUB.root = q('#shRoot', set);
redraw();

document.addEventListener('click', handleClick, true);
document.addEventListener('input', handleInput);
document.addEventListener('change', handleChange);
document.addEventListener('submit', handleSubmit);
document.addEventListener('keydown', handleKeydown);
document.addEventListener('dragover', onDragOver);
document.addEventListener('drop', onDrop);
// тайл карты не загрузился — показываем запасной путь (метро или адрес)
document.addEventListener('error', e => { e.target.closest?.('[data-sh-map]')?.classList.add('failed'); }, true);
window.addEventListener('resize', () => requestAnimationFrame(updateLens));
// кнопка «Отклики 24/7» в меню опрашивает сервер — орбита в настройках идёт за ней
window.addEventListener('cj:status', e => { HUB.status = e.detail; if (!set.hidden) refreshCycle(); });
document.fonts.ready.then(updateLens);
new MutationObserver(() => onVisibility(set)).observe(set, { attributes: true, attributeFilter: ['hidden'] });

loadHubData(false).then(redraw);

window.CJSettingsHub = {
  resync: () => loadHubData(true).then(redraw),
  openTab: switchTab,
  resumeCards: () => { resumeLoad(); return resumeSlots(); },
  openSection: setGeneralSection,
  setProfile: p => { if (HUB.snap.hh) Object.assign(HUB.snap.hh.profile, p); },
  openProfile: () => { show('set'); switchTab('hh'); setTimeout(() => openDrawer('hh-profile'), 80); },
};
