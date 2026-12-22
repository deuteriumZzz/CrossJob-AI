'use strict';
/* Avito Работа: карточка-заглушка на AvitoCheckStage (векторная «Проверка резюме»).
   Как и у других площадок — без кнопок: клик по карточке запускает проверку
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const AVITO_SENT0 = 0;
const AVITO_LIMIT = 20;
const AVITO_INTERVAL = 1800;

function avitoCard() {
  return `<div class="avito-card" id="avitoCard" data-av-state="idle">
    <div class="av-stage" id="avitoArt" role="button" tabindex="0" aria-label="Avito Работа: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="av-root" id="avitoRoot"></div>
    </div>
    <div class="av-head">
      <div class="av-title"><h2>Avito Работа</h2><p>Проверка резюме<span class="av-subtail"> · Отклики и резюме</span></p></div>
      <div class="av-stats"><b id="avitoSent">${AVITO_SENT0} из ${AVITO_LIMIT} резюме</b><small id="avitoState">не активен</small></div>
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

  function setApproved(n) {
    if (!S) return;
    S.approved = n;
    const sent = Math.min(S.limit, AVITO_SENT0 + n);
    const label = `${sent} из ${S.limit} резюме`;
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
    if (root) root.dataset.avState = state;
    const text = state === 'idle' ? 'не активен'
      : state === 'pause' ? 'на паузе'
        : 'проверяю…';
    if (els.state) els.state.textContent = text;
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
    S = { state: 'idle', approved: 0, cut: 0, limit: AVITO_LIMIT };
    root.dataset.avState = 'idle';
    els.sent.textContent = `${AVITO_SENT0} из ${AVITO_LIMIT} резюме`;
    els.state.textContent = 'не активен';
    els.cut.textContent = '0';

    if (els.mount && window.AvitoCheckStage) {
      window.AvitoCheckStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: AVITO_INTERVAL,
        onApprovedCountChange: setApproved,
        onRejectedCountChange: setRejected,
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
