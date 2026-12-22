'use strict';
/* LinkedIn: карточка-заглушка на LinkedInTowerStage (векторная «Ночная башня»).
   Как и у других площадок — без кнопок: клик по карточке запускает подъём
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы — демонстрационные. */

const LINKEDIN_SENT0 = 0;
const LINKEDIN_LIMIT = 20;
const LINKEDIN_INTERVAL = 1800;

function linkedinCard() {
  return `<div class="linkedin-card" id="linkedinCard" data-li-state="idle">
    <div class="li-stage" id="liArt" role="button" tabindex="0" aria-label="LinkedIn: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="li-tower-root" id="liTowerRoot"></div>
    </div>
    <div class="li-head">
      <div class="li-title"><h2>LinkedIn</h2><p>Ночная башня<span class="li-subtail"> · подъём к офферу</span></p></div>
      <div class="li-stats"><b id="liSent">${LINKEDIN_SENT0} из ${LINKEDIN_LIMIT} откликов</b><small id="liState">не активен</small></div>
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

  function setApproved(n) {
    if (!S) return;
    S.approved = n;
    const sent = Math.min(S.limit, LINKEDIN_SENT0 + n);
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
    if (root) root.dataset.liState = state;
    const text = state === 'idle' ? 'не активен'
      : state === 'pause' ? 'на паузе'
        : 'поднимаюсь…';
    if (els.state) els.state.textContent = text;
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
    S = { state: 'idle', approved: 0, cut: 0, limit: LINKEDIN_LIMIT };
    root.dataset.liState = 'idle';
    els.sent.textContent = `${LINKEDIN_SENT0} из ${LINKEDIN_LIMIT} откликов`;
    els.state.textContent = 'не активен';
    els.cut.textContent = '0';

    if (els.mount && window.LinkedInTowerStage) {
      window.LinkedInTowerStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: LINKEDIN_INTERVAL,
        onApprovedCountChange: setApproved,
        onRejectedCountChange: setRejected,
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
