'use strict';
/* Сайты компаний: карточка-заглушка на SitesHourglassStage («Золотые песочные часы»).
   Как и у других площадок — без кнопок: клик по карточке запускает заполнение
   (sending), повторный клик ставит на паузу (paused), ещё клик — продолжает.
   Настоящей интеграции пока нет: счётчики и статусы демонстрационные. */

const SITES_SENT0 = 0;
const SITES_LIMIT = 20;
const SITES_INTERVAL = 1800;

function sitesCard() {
  return `<div class="sites-card" id="sitesCard" data-si-state="idle">
    <div class="si-stage" id="sitesArt" role="button" tabindex="0" aria-label="Сайты компаний: заглушка. Нажмите, чтобы запустить или поставить на паузу">
      <div class="si-root" id="sitesRoot"></div>
    </div>
    <div class="si-head">
      <div class="si-title"><h2>Сайты компаний</h2><p>Золотые песочные часы<span class="si-subtail"> · Анкеты и отклики</span></p></div>
      <div class="si-stats"><b id="sitesSent">${SITES_SENT0} из ${SITES_LIMIT} анкет</b><small id="sitesState">не активен</small></div>
    </div>
    <div class="si-cut" aria-hidden="true">✕ отсеяно: <b id="sitesCut">0</b></div>
  </div>`;
}

const SitesScene = (() => {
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
    const sent = Math.min(S.limit, SITES_SENT0 + n);
    const label = `${sent} из ${S.limit} анкет`;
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
    if (root) root.dataset.siState = state;
    const text = state === 'idle' ? 'не активен'
      : state === 'pause' ? 'на паузе'
        : 'заполняю…';
    if (els.state) els.state.textContent = text;
    const mode = state === 'run' ? 'sending' : state === 'pause' ? 'paused' : 'idle';
    window.SitesHourglassStage?.update({ mode });
  }

  function toggle() {
    if (!S) return;
    if (S.state === 'idle') setState('run');
    else if (S.state === 'run') setState('pause');
    else setState('run');
  }

  function init() {
    root = document.getElementById('sitesCard');
    if (!root) return;
    const g = id => document.getElementById(id);
    els = {
      sent: g('sitesSent'),
      state: g('sitesState'),
      cut: g('sitesCut'),
      mount: g('sitesRoot'),
    };
    S = { state: 'idle', approved: 0, cut: 0, limit: SITES_LIMIT };
    root.dataset.siState = 'idle';
    els.sent.textContent = `${SITES_SENT0} из ${SITES_LIMIT} анкет`;
    els.state.textContent = 'не активен';
    els.cut.textContent = '0';

    if (els.mount && window.SitesHourglassStage) {
      window.SitesHourglassStage.mount(els.mount, {
        mode: 'idle',
        intervalMs: SITES_INTERVAL,
        onApprovedCountChange: setApproved,
        onRejectedCountChange: setRejected,
      });
    } else if (els.mount) {
      els.mount.innerHTML = '<div class="si-fallback">Сцена не загрузилась</div>';
    }

    root.addEventListener('click', () => toggle());
    root.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#sitesArt')) {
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

function initSitesCard() { SitesScene.init(); }
