'use strict';
/* Общая карточка площадки на Главной (Хабр, LinkedIn, GeekJob, GetMatch, Avito).
   Вся карточка — одна кнопка, как у hh. Состояние и цифры — с сервера
   (/api/status, /api/platform-auth, /api/run-now/status); сцена ничего не
   придумывает: лист/вакансия проигрывается, только когда на сервере вырос счёт
   откликов или отсева. Неактивная площадка — неподвижная сцена.
   Сцена (stage) умеет: mount(el, {mode}), update({mode}), info(d), verdicts(ok, cut). */

// Текст табло в SVG: слова по строкам не длиннее max символов, шаг строк dy.
function svgWrap(el, text, max, dy) {
  const out = [];
  String(text || '').split(' ').forEach(w => {
    const k = out.length - 1;
    if (k >= 0 && (out[k] + ' ' + w).length <= max) out[k] += ' ' + w; else out.push(w);
  });
  el.textContent = '';
  out.forEach((t, i) => {
    const ts = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    ts.setAttribute('x', el.getAttribute('x')); ts.setAttribute('dy', i ? dy : 0); ts.textContent = t; el.appendChild(ts);
  });
}

// Пять карточек и круг 24/7 спрашивают одно и то же — ответ сервера общий на 3 с.
let snapAt = 0, snapReq = null;
function platformSnapshot(fresh) {
  if (fresh || !snapReq || Date.now() - snapAt > 3000) {
    snapAt = Date.now();
    snapReq = Promise.all(['/api/status', '/api/platform-auth', '/api/run-now/status'].map(u => fetch(u).then(r => r.ok ? r.json() : Promise.reject(new Error('Сервер не ответил')))));
    snapReq.catch(() => { snapReq = null; });
  }
  return snapReq;
}

function platformCard(p) {
  let root = null, art = null, timer = 0, busy = false, S = null;
  const stage = () => window[p.stage];

  async function call(path, method, body) {
    const r = await fetch(path, { method: method || 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Сервер не ответил');
    return data;
  }
  const hm = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toTimeString().slice(0, 5); };

  function derive(st, auth, runNow) {
    const row = (st.sources || []).find(s => s.name === p.id) || {};
    const connected = !!((auth.platforms || []).find(x => x.id === p.id) || {}).connected;
    const sent = Number(row.applied_today) || 0, limit = Number(row.daily_limit) || 0;
    const sum = row.last_summary || {};
    const manual = !!(runNow.running && runNow.current_source === p.id);
    const running = manual || !!(st.now && st.now.source === p.id);
    let state, say, hint = 'нажмите — пуск';
    if (!connected) { state = 'login'; say = ''; hint = ''; } // не подключена — карточка серая и спит, без подписей
    else if (row.paused) { state = 'blocked'; say = 'ПРОВЕРКА'; hint = 'нажмите — снять'; }
    else if (running) { state = 'run'; say = 'ПОИСК…'; hint = 'нажмите — пауза'; }
    else if (limit && sent >= limit) { state = 'limit'; say = 'ЛИМИТ'; hint = 'до 00:00'; }
    else if (row.status === 'error' && new Date((row.last_error || {}).until) > new Date()) { state = 'sleep'; say = 'ПАУЗА ДО ' + hm(row.last_error.until); hint = 'просит подождать'; }
    else if (row.status === 'error' && (row.last_error || {}).kind !== 'wait') { state = 'error'; say = 'СБОЙ'; hint = 'нажмите — ещё раз'; }
    else if (row.schedule_enabled) {
      state = 'sleep';
      say = st.continuous_cycle_enabled ? 'ЖДУ ХОДА' : row.next_run ? 'СПЛЮ ДО ' + hm(row.next_run) : 'ЖДУ';
      hint = 'нажмите — сейчас';
    } else { state = 'off'; say = 'ВЫКЛЮЧЕН'; }
    return { state, say, hint, sent, limit, manual, enabled: !!row.schedule_enabled, sends: !!row.auto_apply, cut: Number(sum.low_fit) || 0, sumAt: sum.at || '' };
  }

  const SAY = {
    login: 'не подключена, нажмите, чтобы открыть её настройки', blocked: 'просит проверку на сайте, нажмите, чтобы снять паузу',
    run: 'ищет и откликается, нажмите для паузы', limit: 'дневной лимит исчерпан до полуночи',
    error: 'последний заход со сбоем, нажмите, чтобы повторить', sleep: 'ждёт своего хода, нажмите, чтобы запустить сейчас',
    off: 'выключена, нажмите, чтобы запустить'
  };

  function paint(next) {
    const prev = S;
    S = next;
    root.dataset.pcState = next.state;
    art.setAttribute('aria-label', p.name + ': ' + SAY[next.state] + '. Сегодня ' + next.sent + (next.limit ? ' из ' + next.limit : '') + ', отсеяно в последний заход ' + next.cut);
    if (next.state === 'run') Doing.watch(p.card, p.id); else Doing.hide(p.card);
    const sg = stage();
    if (!sg) return;
    // работает — движение; выключена — свет погашен; ждёт или просит вас — свет горит, всё стоит
    sg.update({ mode: next.state === 'run' ? 'sending' : next.state === 'off' || next.state === 'login' ? 'idle' : 'paused' });
    sg.state?.(next.state, !!prev); // сцена сама играет старт, паузу, ожидание, лимит и сбой
    sg.info?.({ sent: next.sent, limit: next.limit, cut: next.cut, say: next.say, hint: next.hint, warn: ['login', 'blocked', 'limit', 'error'].includes(next.state) });
    if (prev) { // первая загрузка прошлое не проигрывает
      const ok = Math.max(0, next.sent - prev.sent);
      const cut = next.sumAt && next.sumAt !== prev.sumAt ? next.cut : 0;
      if (ok || cut) sg.verdicts?.(ok, cut);
    }
  }

  async function load(fresh) {
    clearTimeout(timer);
    try {
      const [st, auth, runNow] = await platformSnapshot(fresh === true);
      paint(derive(st, auth, runNow));
    } catch (e) { /* сервер недоступен — оставляем, что было */ }
    timer = setTimeout(load, document.hidden || !root.offsetWidth ? 30000 : S && S.state === 'run' ? 5000 : 12000);
  }

  async function tap() {
    if (!S || busy) return;
    if (S.state === 'login') { // запустить нечего — ведём в настройки площадки, там вход
      if (typeof window.show === 'function') window.show('set');
      window.CJSettingsHub?.openTab(p.tab);
      return;
    }
    if (S.state === 'limit') { window.toast?.('Лимит ' + p.name + ' на сегодня исчерпан. Продолжу после 00:00'); return; }
    busy = true; root.classList.add('is-busy');
    try {
      if (S.state === 'blocked') {
        await call('/api/sources/' + p.id + '/resume', 'POST', {});
        window.toast?.('Пауза снята. ' + p.name + ' пойдёт на ближайшем ходе');
      } else if (S.state === 'run') {
        if (S.manual) await call('/api/run-now/stop', 'POST', {});
        else await call('/api/settings', 'POST', { source: p.id, schedule_enabled: false });
        window.toast?.(p.name + ' остановится после текущей вакансии');
      } else {
        if (!S.enabled) await call('/api/settings', 'POST', { source: p.id, schedule_enabled: true });
        if (AG.on) agentStop(); // вручную работает одна площадка: hh уступает место
        const { stopped = [] } = await call('/api/run-now', 'POST', { sources: [p.id] });
        if (stopped.length) window.toast?.(stopped.map(CJBrandLabel).join(', ') + ' останавливается, запускаю ' + p.name);
        else window.toast?.(S.sends ? p.name + ' запущен' : p.name + ' ищет без отправки. Отклики включаются в настройках площадки');
      }
    } catch (e) { window.toast?.(e.message); }
    busy = false; root.classList.remove('is-busy');
    load(true);
  }

  function init() {
    root = document.getElementById(p.card);
    art = document.getElementById(p.art);
    const mount = document.getElementById(p.mount);
    if (!root || !art || !mount) return;
    if (stage()) stage().mount(mount, { mode: 'idle' });
    else mount.innerHTML = '<div class="pc-fallback">Сцена не загрузилась</div>';
    art.addEventListener('click', tap);
    art.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } });
    window.addEventListener('crossjob:platform-auth', () => load(true));
    window.addEventListener('cj:src', () => { if (root.offsetWidth) load(); }); // скрытая карточка обновлялась редко
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    load();
  }

  return { init, tap, reload: load, _state: () => (S ? { ...S } : null) };
}
