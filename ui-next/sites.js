'use strict';
/* Карточка «Сайты компаний» на Главной: настоящие цифры агента из /api/companies/overview.
   Нажатие ведёт в раздел «Компании». Песочные часы: песок течёт, пока агент правда работает;
   конверт падает в сундук, когда на сервере выросло число отправленных писем; цифры — на постаменте. */

function sitesCard() {
  return `<div class="sites-card" id="sitesCard" data-si-state="idle">
    <div class="si-stage" id="sitesArt" role="button" tabindex="0" aria-label="Сайты компаний — открыть раздел «Компании»">
      <div class="si-root" id="sitesRoot"></div>
    </div>
  </div>`;
}

const SitesScene = (() => {
  let root = null, timer = 0, prev = null, prevReplied = null;
  const g = id => document.getElementById(id);
  function paint(o) {
    if (!root) return;
    const L = (o.flow && o.flow.letters) || {}, sent = L.sent || 0, replied = L.replied || 0;
    const missing = (o.ready || []).filter(r => !r.ok).length;
    const state = o.running ? 'run' : 'idle';
    root.dataset.siState = state;
    g('sitesArt').setAttribute('aria-label', `Сайты компаний: ${o.running ? 'агент пишет компаниям' : missing ? 'не настроено: ' + missing : 'агент на месте'}. Писем ушло ${sent}, ответили ${replied}. Нажмите, чтобы открыть «Компании»`);
    const st = window.SitesHourglassStage;
    if (!st) return;
    st.update({ mode: state === 'run' ? 'sending' : 'idle' });
    st.info({ sent, replied });
    if (prev !== null && sent > prev) st.verdicts(sent - prev); // первая загрузка прошлое не проигрывает
    if (prevReplied !== null && replied > prevReplied) st.replies?.(replied - prevReplied); // пришёл ответ компании
    prev = sent; prevReplied = replied;
  }
  async function refresh() {
    clearTimeout(timer);
    let running = false;
    try { const r = await fetch('/api/companies/overview'); if (r.ok) { const o = await r.json(); running = !!o.running; paint(o); } } catch { /* без сервера карточка остаётся как есть */ }
    timer = setTimeout(refresh, document.hidden || !root.offsetWidth ? 30000 : running ? 5000 : 15000);
  }
  function init() {
    root = g('sitesCard');
    if (!root) return;
    const mount = g('sitesRoot');
    if (mount && window.SitesHourglassStage) window.SitesHourglassStage.mount(mount, { mode: 'idle' });
    else if (mount) mount.innerHTML = '<div class="si-fallback">Сцена не загрузилась</div>';
    const go = () => (typeof ACT !== 'undefined' && ACT.forms ? ACT.forms() : null);
    const art = g('sitesArt');
    art.addEventListener('click', go);
    art.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    refresh();
  }
  return { init, refresh };
})();

function initSitesCard() { SitesScene.init(); }
