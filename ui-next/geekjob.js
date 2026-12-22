'use strict';
/* GeekJob: карточка-заглушка на GeekJobStage (векторная «Рабочие места GeekJob»).
   Как и у других площадок — без кнопок: клик по карточке запускает подбор
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const GEEKJOB_SENT0 = 0;
const GEEKJOB_LIMIT = 20;
const GEEKJOB_INTERVAL = 1800;

function geekjobCard() {
  return `<div class="gj-card" id="geekjobCard" data-gj-state="idle">
    <div class="gj-stage" id="geekjobArt" role="button" tabindex="0" aria-label="GeekJob: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="gj-root" id="geekjobRoot"></div>
    </div>
    <div class="gj-head">
      <div class="gj-title"><h2>GeekJob</h2><p>Рабочие места GeekJob<span class="gj-subtail"> · Поиск и отклики</span></p></div>
      <div class="gj-stats"><b id="geekjobSent">${GEEKJOB_SENT0} из ${GEEKJOB_LIMIT} откликов</b><small id="geekjobState">не активен</small></div>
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

  function setApproved(n) {
    if (!S) return;
    S.approved = n;
    const sent = Math.min(S.limit, GEEKJOB_SENT0 + n);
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
    if (root) root.dataset.gjState = state;
    const text = state === 'idle' ? 'не активен'
      : state === 'pause' ? 'на паузе'
        : 'подбираю…';
    if (els.state) els.state.textContent = text;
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
    S = { state: 'idle', approved: 0, cut: 0, limit: GEEKJOB_LIMIT };
    root.dataset.gjState = 'idle';
    els.sent.textContent = `${GEEKJOB_SENT0} из ${GEEKJOB_LIMIT} откликов`;
    els.state.textContent = 'не активен';
    els.cut.textContent = '0';

    if (els.mount && window.GeekJobStage) {
      window.GeekJobStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: GEEKJOB_INTERVAL,
        onApprovedCountChange: setApproved,
        onRejectedCountChange: setRejected,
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
