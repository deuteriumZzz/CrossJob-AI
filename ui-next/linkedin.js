'use strict';
/* LinkedIn: карточка-заглушка на LinkedInTowerStage (векторная «Ночная башня»).
   Как и у других площадок — без кнопок: клик по карточке запускает подъём
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const LINKEDIN_INTERVAL = 1800;

function linkedinCard() {
  return `<div class="linkedin-card" id="linkedinCard" data-li-state="idle">
    <div class="li-stage" id="liArt" role="button" tabindex="0" aria-label="LinkedIn: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="li-tower-root" id="liTowerRoot"></div>
    </div>
    <div class="li-head">
      <div class="li-title"><h2>LinkedIn</h2><p>Ночная башня<span class="li-subtail"> · подъём к офферу</span></p></div>
      <div class="li-stats"><b id="liSent">—</b><small id="liState">загрузка…</small></div>
    </div>
    <div class="li-cut" aria-hidden="true">✕ отсеяно: <b id="liCut">0</b></div>
  </div>`;
}

const LinkedInScene = (() => {
  let root = null;
  let els = {};
  let S = null;

  const bump = (el, cls) => {
    if (!el || typeof restart !== 'function') return;
    restart(el, cls);
  };

  function setState(state) {
    if (!S) return;
    S.state = state;
    if (root) root.dataset.liState = state;
    const mode = state === 'run' ? 'sending' : state === 'pause' ? 'paused' : 'idle';
    window.LinkedInTowerStage?.update({ mode });
  }

  function toggle() {
    if (!S) return;
    if (S.state === 'idle') setState('run');
    else if (S.state === 'run') setState('pause');
    else setState('run');
  }

  function init() {
    root = document.getElementById('linkedinCard');
    if (!root) return;
    const g = id => document.getElementById(id);
    els = {
      sent: g('liSent'),
      state: g('liState'),
      cut: g('liCut'),
      mount: g('liTowerRoot'),
    };
    S = { state: 'idle' };
    root.dataset.liState = 'idle';

    if (els.mount && window.LinkedInTowerStage) {
      window.LinkedInTowerStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: LINKEDIN_INTERVAL,
      });
    } else if (els.mount) {
      els.mount.innerHTML = '<div class="li-fallback">Сцена не загрузилась</div>';
    }

    root.addEventListener('click', () => toggle());
    root.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#liArt')) {
        e.preventDefault();
        toggle();
      }
    });
  }

  return {
    init,
    toggle,
    start: () => S && S.state !== 'run' && setState('run'),
    pause: () => S && S.state === 'run' && setState('pause'),
    _state: () => (S ? { ...S } : null),
  };
})();

function initLinkedInCard() { LinkedInScene.init(); }
