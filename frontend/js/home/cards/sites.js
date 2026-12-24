'use strict';
/* Карточка «Сайты компаний» на Главной: настоящие цифры агента из /api/companies/overview.
   Нажатие запускает и останавливает обоих агентов компаний — Почтальона (письма) и Планшет (анкеты).
   Песочные часы: песок течёт, пока хотя бы один из них запущен;
   конверт падает в сундук, когда на сервере выросло число отправленных писем; цифры — на постаменте. */

function sitesCard() {
  return `<div class="sites-card" id="sitesCard" data-si-state="idle">
    <div class="si-stage" id="sitesArt" role="button" tabindex="0" aria-label="Сайты компаний">
      <div class="si-root" id="sitesRoot"></div>
    </div>
  </div>`;
}

const SitesScene = (() => {
  let root = null, timer = 0, prev = null, prevReplied = null, on = null, busy = false;
  const g = id => document.getElementById(id);
  function paint(o) {
    if (!root) return;
    const L = (o.flow && o.flow.letters) || {}, sent = L.sent || 0, replied = L.replied || 0;
    const who = [o.agents.mail && 'Почтальон', (o.agents.form || o.running) && 'Планшет'].filter(Boolean);
    on = who.length > 0;
    const state = on ? 'run' : 'idle';
    root.dataset.siState = state;
    g('sitesArt').setAttribute('aria-label', `Сайты компаний: ${on ? 'запущены: ' + who.join(' и ') : 'агенты не запущены'}. Писем ушло ${sent}, ответили ${replied}. Нажмите, чтобы ${on ? 'остановить' : 'запустить рассылку и анкеты'}`);
    const st = window.SitesHourglassStage;
    if (!st) return;
    st.update({ mode: state === 'run' ? 'sending' : 'idle' });
    st.info({ sent, replied });
    if (prev !== null && sent > prev) st.verdicts(sent - prev); // первая загрузка прошлое не проигрывает
    if (prevReplied !== null && replied > prevReplied) st.replies?.(replied - prevReplied); // пришёл ответ компании
    prev = sent; prevReplied = replied;
  }
  async function tap() {
    if (on === null || busy) return; // состояние ещё не пришло
    busy = true;
    try { const said = await siteAgents(!on); if (said) toast(said); } catch (e) { toast(e.message); }
    busy = false;
    refresh();
  }
  async function refresh() {
    clearTimeout(timer);
    try { const r = await fetch('/api/companies/overview'); if (r.ok) { const o = await r.json(); paint(o); } } catch { /* без сервера карточка остаётся как есть */ }
    timer = setTimeout(refresh, document.hidden || !root.offsetWidth ? 30000 : on ? 5000 : 15000);
  }
  function init() {
    root = g('sitesCard');
    if (!root) return;
    const mount = g('sitesRoot');
    if (mount && window.SitesHourglassStage) window.SitesHourglassStage.mount(mount, { mode: 'idle' });
    else if (mount) mount.innerHTML = '<div class="si-fallback">Сцена не загрузилась</div>';
    const art = g('sitesArt');
    art.addEventListener('click', tap);
    art.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    refresh();
  }
  return { init, refresh };
})();

function initSitesCard() { SitesScene.init(); }
