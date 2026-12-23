'use strict';
/* Карточка «Сайты компаний» на Главной: настоящие цифры агента из /api/companies/overview.
   Клик ведёт в раздел «Компании» (forms.js). Песочные часы — только движение: сыплются, пока агент
   правда работает, и без выдуманных «отсеяно» (approvedChance: 1); счётчики сцены не показываем. */

function sitesCard() {
  return `<div class="sites-card" id="sitesCard" data-si-state="idle">
    <div class="si-stage" id="sitesArt" role="button" tabindex="0" aria-label="Сайты компаний — открыть раздел «Компании»">
      <div class="si-root" id="sitesRoot"></div>
    </div>
    <div class="si-head">
      <div class="si-title"><h2>Сайты компаний</h2><p>Агент находит вакансии и заполняет анкеты<span class="si-subtail"> · открыть «Компании»</span></p></div>
      <div class="si-stats"><b id="sitesSent">—</b><small id="sitesState">загружаю…</small></div>
    </div>
    <div class="si-cut" id="sitesWait" aria-hidden="true" hidden>ждут вас: <b id="sitesCut">0</b></div>
  </div>`;
}

const SitesScene = (() => {
  let root = null, timer = 0;
  const g = id => document.getElementById(id);
  function paint(o) {
    if (!root) return;
    const f = o.flow.forms, gone = f.gone || 0, wait = (f.need || 0) + (f.check || 0), all = Object.values(f).reduce((a, b) => a + b, 0);
    const missing = o.ready.filter(r => !r.ok).length;
    const state = o.running ? 'run' : 'idle';
    g('sitesSent').textContent = all ? `${gone} из ${all} анкет ушли` : `${o.flow.vacancies} вакансий с сайтов`;
    g('sitesState').textContent = missing ? `не настроено: ${missing}` : o.running ? 'заполняю анкеты…' : wait ? 'ждёт вас' : 'на месте';
    g('sitesCut').textContent = String(wait);
    g('sitesWait').hidden = !wait;
    if (root.dataset.siState !== state) {
      root.dataset.siState = state;
      window.SitesHourglassStage?.update({ mode: state === 'run' ? 'sending' : 'idle' });
    }
  }
  async function refresh() {
    try { const r = await fetch('/api/companies/overview'); if (r.ok) paint(await r.json()); } catch { /* без сервера карточка остаётся как есть */ }
  }
  function init() {
    root = g('sitesCard');
    if (!root) return;
    const mount = g('sitesRoot');
    if (mount && window.SitesHourglassStage) window.SitesHourglassStage.mount(mount, { mode: 'idle', intervalMs: 1800, approvedChance: 1 });
    else if (mount) mount.innerHTML = '<div class="si-fallback">Сцена не загрузилась</div>';
    const go = () => (typeof ACT !== 'undefined' && ACT.forms ? ACT.forms() : null);
    root.addEventListener('click', go);
    root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('#sitesArt')) { e.preventDefault(); go(); } });
    refresh();
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden && g('sitesCard')) refresh(); }, 30000);
  }
  return { init, refresh };
})();

function initSitesCard() { SitesScene.init(); }
