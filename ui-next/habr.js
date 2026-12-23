'use strict';
/* Хабр Карьера: карточка-сцена на HabrLaserStage (векторный SVG «Лазерная мастерская»).
   Как и у HH — без кнопок: клик по карточке запускает сцену (sending),
   повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Шапка/счётчики остаются родными для интерфейса, а сама сцена и её
   внутренние документы/искры — из ui-next/habr-laser.js. */

const HABR_PRESS_INTERVAL = 1800;

function habrCard() {
  return `<div class="habr-card habr-card--press" id="habrCard" data-hb-state="idle">
    <div class="hb-stage" id="hbArt" role="button" tabindex="0" aria-label="Хабр Карьера: агент. Нажмите, чтобы запустить или поставить на паузу">
      <div class="hb-press-root" id="habrPressRoot"></div>
    </div>
    <div class="hb-head">
      <div class="hb-title"><h2>Хабр Карьера</h2><p>Лазерный ИИ-фильтр духоты<span class="hb-subtail"> · Анализ стека</span></p></div>
      <div class="hb-stats"><b id="hbSent">—</b><small id="hbState">загрузка…</small></div>
    </div>
    <div class="hb-cut" aria-hidden="true">✕ отсеяно: <b id="hbCut">0</b></div>
  </div>`;
}

const HabrScene = (() => {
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
    if (root) root.dataset.hbState = state;
    const mode = state === 'run' ? 'sending' : state === 'pause' ? 'paused' : 'idle';
    window.HabrLaserStage?.update({ mode });
  }

  function toggle() {
    if (!S) return;
    if (S.state === 'idle') setState('run');
    else if (S.state === 'run') setState('pause');
    else setState('run');
  }

  function init() {
    root = document.getElementById('habrCard');
    if (!root) return;
    const g = id => document.getElementById(id);
    els = {
      sent: g('hbSent'),
      state: g('hbState'),
      cut: g('hbCut'),
      mount: g('habrPressRoot'),
    };
    S = { state: 'idle' };
    root.dataset.hbState = 'idle';

    if (els.mount && window.HabrLaserStage) {
      window.HabrLaserStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: HABR_PRESS_INTERVAL,
      });
    } else if (els.mount) {
      els.mount.innerHTML = '<div class="hb-press-fallback">Сцена не загрузилась</div>';
    }

    root.addEventListener('click', () => toggle());
    root.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#hbArt')) {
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

function initHabrCard() { HabrScene.init(); }
