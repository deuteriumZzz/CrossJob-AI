'use strict';
/* Хабр Карьера: карточка-сцена на HabrLaserStage («Лазерная мастерская»).
   Вся карточка — одна кнопка, как у hh. Состояние и цифры берутся с сервера
   (/api/status, /api/platform-auth); сцена ничего не придумывает: лист под
   лазером появляется, только когда на сервере вырос счёт откликов или отсева.
   Нажатие делает настоящее действие площадки — см. tap(). */

const HABR_ID = 'habr_career';

function habrCard() {
  return `<div class="habr-card habr-card--press" id="habrCard" data-hb-state="load">
    <div class="hb-stage" id="hbArt" role="button" tabindex="0" aria-label="Хабр Карьера: загрузка">
      <div class="hb-press-root" id="habrPressRoot"></div>
    </div>
  </div>`;
}

const HabrScene = (() => {
  let root = null, art = null, timer = 0, busy = false;
  let S = null; // последнее, что знаем о площадке

  async function call(path, method, body) {
    const r = await fetch(path, { method: method || 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Сервер не ответил');
    return data;
  }
  const hm = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toTimeString().slice(0, 5); };

  // Состояние площадки из ответа сервера: одно слово для сцены и текст для экрана пульта.
  function derive(st, auth, runNow) {
    const row = (st.sources || []).find(s => s.name === HABR_ID) || {};
    const connected = !!((auth.platforms || []).find(p => p.id === HABR_ID) || {}).connected;
    const sent = Number(row.applied_today) || 0, limit = Number(row.daily_limit) || 0;
    const sum = row.last_summary || {};
    const manual = !!(runNow.running && runNow.current_source === HABR_ID);
    const running = manual || !!(st.now && st.now.source === HABR_ID);
    let state, say, hint = 'нажмите — пуск';
    if (!connected) { state = 'login'; say = 'НУЖЕН ВХОД'; hint = 'нажмите — войти'; }
    else if (row.paused) { state = 'blocked'; say = 'ПРОВЕРКА'; hint = 'нажмите — снять'; }
    else if (running) { state = 'run'; say = 'ПОИСК…'; hint = 'нажмите — пауза'; }
    else if (limit && sent >= limit) { state = 'limit'; say = 'ЛИМИТ'; hint = 'до 00:00'; }
    else if (row.status === 'error') { state = 'error'; say = 'СБОЙ'; hint = 'нажмите — ещё раз'; }
    else if (row.schedule_enabled) {
      state = 'sleep';
      say = st.continuous_cycle_enabled ? 'ЖДУ ХОДА' : row.next_run ? 'СПЛЮ ДО ' + hm(row.next_run) : 'ЖДУ';
      hint = 'нажмите — сейчас';
    } else { state = 'off'; say = 'ВЫКЛЮЧЕН'; }
    return { state, say, hint, sent, limit, manual, enabled: !!row.schedule_enabled, cut: Number(sum.low_fit) || 0, sumAt: sum.at || '' };
  }

  const SAY = {
    login: 'не подключена, нажмите, чтобы войти', blocked: 'просит проверку на сайте, нажмите, чтобы снять паузу',
    run: 'ищет и откликается, нажмите для паузы', limit: 'дневной лимит исчерпан до полуночи',
    error: 'последний заход со сбоем, нажмите, чтобы повторить', sleep: 'ждёт своего хода, нажмите, чтобы запустить сейчас',
    off: 'выключена, нажмите, чтобы запустить'
  };

  function paint(next) {
    const prev = S;
    S = next;
    root.dataset.hbState = next.state;
    art.setAttribute('aria-label', 'Хабр Карьера: ' + SAY[next.state] + '. Сегодня ' + next.sent + (next.limit ? ' из ' + next.limit : '') + ', отсеяно в последний заход ' + next.cut);
    const stage = window.HabrLaserStage;
    if (!stage) return;
    stage.update({ mode: next.state === 'run' ? 'sending' : next.state === 'off' || next.state === 'login' ? 'idle' : 'paused' });
    stage.info({ sent: next.sent, limit: next.limit, cut: next.cut, say: next.say, hint: next.hint, warn: ['login', 'blocked', 'limit', 'error'].includes(next.state) });
    // Лист под лазером — только по настоящему росту счёта (первая загрузка прошлое не играет).
    if (prev) {
      const ok = Math.max(0, next.sent - prev.sent);
      const cut = next.sumAt && next.sumAt !== prev.sumAt ? next.cut : 0;
      if (ok || cut) stage.verdicts(ok, cut);
    }
  }

  async function load() {
    clearTimeout(timer);
    try {
      const [st, auth, runNow] = await Promise.all([call('/api/status'), call('/api/platform-auth'), call('/api/run-now/status')]);
      paint(derive(st, auth, runNow));
    } catch (e) { /* сервер недоступен — оставляем, что было */ }
    timer = setTimeout(load, document.hidden || !root.offsetWidth ? 30000 : S && S.state === 'run' ? 5000 : 12000);
  }

  // Нажатие на карточку — настоящее действие площадки.
  async function tap() {
    if (!S || busy) return;
    if (S.state === 'login') { window.openPlatformAuthLogin?.(HABR_ID); return; }
    if (S.state === 'limit') { window.toast?.('Лимит Хабра на сегодня исчерпан. Продолжу после 00:00'); return; }
    busy = true; root.classList.add('is-busy');
    try {
      if (S.state === 'blocked') {
        await call('/api/sources/' + HABR_ID + '/resume', 'POST', {});
        window.toast?.('Пауза снята — Хабр пойдёт на ближайшем ходе');
      } else if (S.state === 'run') {
        if (S.manual) await call('/api/run-now/stop', 'POST', {});
        else await call('/api/settings', 'POST', { source: HABR_ID, schedule_enabled: false });
        window.toast?.('Хабр на паузе — текущая вакансия доиграет');
      } else {
        if (!S.enabled) await call('/api/settings', 'POST', { source: HABR_ID, schedule_enabled: true });
        await call('/api/run-now', 'POST', { sources: [HABR_ID] });
        window.toast?.('Хабр запущен');
      }
    } catch (e) { window.toast?.(e.message); }
    busy = false; root.classList.remove('is-busy');
    load();
  }

  function init() {
    root = document.getElementById('habrCard');
    art = document.getElementById('hbArt');
    const mount = document.getElementById('habrPressRoot');
    if (!root || !mount) return;
    if (window.HabrLaserStage) window.HabrLaserStage.mount(mount, { mode: 'idle' });
    else mount.innerHTML = '<div class="hb-press-fallback">Сцена не загрузилась</div>';
    art.addEventListener('click', tap);
    art.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); }
    });
    window.addEventListener('crossjob:platform-auth', load);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    load();
  }

  return { init, tap, reload: load, _state: () => (S ? { ...S } : null) };
})();

function initHabrCard() { HabrScene.init(); }
