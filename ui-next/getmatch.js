'use strict';
/* GetMatch: карточка-заглушка на GetMatchStage (векторный «Карьерный маршрут»).
   Как и у других площадок — без кнопок: клик по карточке запускает маршрут
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const GETMATCH_SENT0 = 0;
const GETMATCH_LIMIT = 20;
const GETMATCH_INTERVAL = 1800;

function getmatchCard() {
  return `<div class="gm-card" id="getmatchCard" data-gm-state="idle">
    <div class="gm-stage" id="getmatchArt" role="button" tabindex="0" aria-label="GetMatch: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="gm-root" id="getmatchRoot"></div>
    </div>
    <div class="gm-head">
      <div class="gm-title"><h2>GetMatch</h2><p>Карьерный маршрут<span class="gm-subtail"> · Поиск и отклики</span></p></div>
      <div class="gm-stats"><b id="getmatchSent">${GETMATCH_SENT0} из ${GETMATCH_LIMIT} откликов</b><small id="getmatchState">не активен</small></div>
    </div>
    <div class="gm-cut" aria-hidden="true">✕ отсеяно: <b id="getmatchCut">0</b></div>
  </div>`;
}

const GetMatchScene = (() => {
  let root = null;
  let els = {};
  let S = null;

  const bump = (el, cls) => {
    if (!el || typeof restart !== 'function') return;
    restart(el, cls);
  };

  function setApproved(n) {
    if (!S) return;
    S.approved = n;
    const sent = Math.min(S.limit, GETMATCH_SENT0 + n);
    const label = `${sent} из ${S.limit} откликов`;
    if (els.sent && els.sent.textContent !== label) {
      els.sent.textContent = label;
      bump(els.sent, 'bump');
    }
  }

  function setRejected(n) {
    if (!S) return;
    S.cut = n;
    const label = String(n);
    if (els.cut && els.cut.textContent !== label) {
      els.cut.textContent = label;
      bump(els.cut, 'bump');
    }
  }

  function setState(state) {
    if (!S) return;
    S.state = state;
    if (root) root.dataset.gmState = state;
    const text = state === 'idle' ? 'не активен'
      : state === 'pause' ? 'на паузе'
        : 'в пути…';
    if (els.state) els.state.textContent = text;
    const mode = state === 'run' ? 'sending' : state === 'pause' ? 'paused' : 'idle';
    window.GetMatchStage?.update({ mode });
  }

  function toggle() {
    if (!S) return;
    if (S.state === 'idle') setState('run');
    else if (S.state === 'run') setState('pause');
    else setState('run');
  }

  function init() {
    root = document.getElementById('getmatchCard');
    if (!root) return;
    const g = id => document.getElementById(id);
    els = {
      sent: g('getmatchSent'),
      state: g('getmatchState'),
      cut: g('getmatchCut'),
      mount: g('getmatchRoot'),
    };
    S = { state: 'idle', approved: 0, cut: 0, limit: GETMATCH_LIMIT };
    root.dataset.gmState = 'idle';
    els.sent.textContent = `${GETMATCH_SENT0} из ${GETMATCH_LIMIT} откликов`;
    els.state.textContent = 'не активен';
    els.cut.textContent = '0';

    if (els.mount && window.GetMatchStage) {
      window.GetMatchStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: GETMATCH_INTERVAL,
        onApprovedCountChange: setApproved,
        onRejectedCountChange: setRejected,
      });
    } else if (els.mount) {
      els.mount.innerHTML = '<div class="gm-fallback">Сцена не загрузилась</div>';
    }

    root.addEventListener('click', () => toggle());
    root.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#getmatchArt')) {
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

function initGetMatchCard() { GetMatchScene.init(); }
