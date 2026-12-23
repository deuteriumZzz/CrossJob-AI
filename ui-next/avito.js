'use strict';
/* Avito Работа: карточка-заглушка на AvitoCheckStage (векторная «Проверка резюме»).
   Как и у других площадок — без кнопок: клик по карточке запускает проверку
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const AVITO_INTERVAL = 1800;

function avitoCard() {
  return `<div class="avito-card" id="avitoCard" data-av-state="idle">
    <div class="av-stage" id="avitoArt" role="button" tabindex="0" aria-label="Avito Работа: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="av-root" id="avitoRoot"></div>
    </div>
    <div class="av-head">
      <div class="av-title"><h2>Avito Работа</h2><p>Проверка резюме<span class="av-subtail"> · Отклики и резюме</span></p></div>
      <div class="av-stats"><b id="avitoSent">—</b><small id="avitoState">загрузка…</small></div>
    </div>
    <div class="av-cut" aria-hidden="true">✕ отсеяно: <b id="avitoCut">0</b></div>
  </div>`;
}

const AvitoScene = (() => {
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
    if (root) root.dataset.avState = state;
    const mode = state === 'run' ? 'sending' : state === 'pause' ? 'paused' : 'idle';
    window.AvitoCheckStage?.update({ mode });
  }

  function toggle() {
    if (!S) return;
    if (S.state === 'idle') setState('run');
    else if (S.state === 'run') setState('pause');
    else setState('run');
  }

  function init() {
    root = document.getElementById('avitoCard');
    if (!root) return;
    const g = id => document.getElementById(id);
    els = {
      sent: g('avitoSent'),
      state: g('avitoState'),
      cut: g('avitoCut'),
      mount: g('avitoRoot'),
    };
    S = { state: 'idle' };
    root.dataset.avState = 'idle';

    if (els.mount && window.AvitoCheckStage) {
      window.AvitoCheckStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: AVITO_INTERVAL,
      });
    } else if (els.mount) {
      els.mount.innerHTML = '<div class="av-fallback">Сцена не загрузилась</div>';
    }

    root.addEventListener('click', () => toggle());
    root.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#avitoArt')) {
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

function initAvitoCard() { AvitoScene.init(); }
