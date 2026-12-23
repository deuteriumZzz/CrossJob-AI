'use strict';
/* GeekJob: карточка-заглушка на GeekJobStage (векторная «Рабочие места GeekJob»).
   Как и у других площадок — без кнопок: клик по карточке запускает подбор
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const GEEKJOB_INTERVAL = 1800;

function geekjobCard() {
  return `<div class="gj-card" id="geekjobCard" data-gj-state="idle">
    <div class="gj-stage" id="geekjobArt" role="button" tabindex="0" aria-label="GeekJob: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="gj-root" id="geekjobRoot"></div>
    </div>
    <div class="gj-head">
      <div class="gj-title"><h2>GeekJob</h2><p>Рабочие места GeekJob<span class="gj-subtail"> · Поиск и отклики</span></p></div>
      <div class="gj-stats"><b id="geekjobSent">—</b><small id="geekjobState">загрузка…</small></div>
    </div>
    <div class="gj-cut" aria-hidden="true">✕ отсеяно: <b id="geekjobCut">0</b></div>
  </div>`;
}

const GeekJobScene = (() => {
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
    if (root) root.dataset.gjState = state;
    const mode = state === 'run' ? 'sending' : state === 'pause' ? 'paused' : 'idle';
    window.GeekJobStage?.update({ mode });
  }

  function toggle() {
    if (!S) return;
    if (S.state === 'idle') setState('run');
    else if (S.state === 'run') setState('pause');
    else setState('run');
  }

  function init() {
    root = document.getElementById('geekjobCard');
    if (!root) return;
    const g = id => document.getElementById(id);
    els = {
      sent: g('geekjobSent'),
      state: g('geekjobState'),
      cut: g('geekjobCut'),
      mount: g('geekjobRoot'),
    };
    S = { state: 'idle' };
    root.dataset.gjState = 'idle';

    if (els.mount && window.GeekJobStage) {
      window.GeekJobStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: GEEKJOB_INTERVAL,
      });
    } else if (els.mount) {
      els.mount.innerHTML = '<div class="gj-fallback">Сцена не загрузилась</div>';
    }

    root.addEventListener('click', () => toggle());
    root.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#geekjobArt')) {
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

function initGeekJobCard() { GeekJobScene.init(); }
