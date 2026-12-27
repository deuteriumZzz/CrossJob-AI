'use strict';
/* «Отклики 24/7» — ядро в нижнем левом углу меню (на телефоне — над переключателем
   площадок на Главной). Кольцо — площадки, которые сейчас в круге, метка стоит на той,
   чей ход по данным сервера (/api/status → now, cycle_sources). Запускает только площадки:
   поиск и отклики. Агентов чатов, анкет и писем запускают их кнопками. */
(function () {
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WIDE = matchMedia('(min-width:1024px)');
  const ORDER = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
  const label = id => (window.CJBrandLabel ? CJBrandLabel(id) : id);
  const icon = id => (window.CJBrandIcon ? CJBrandIcon(id, 14) : '');
  // площадка → вкладка на Главной
  const TAB = { headhunter: 'hh', habr_career: 'habr', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };
  const AWAY_MS = 120000; // столько без мыши и клавиатуры — значит, вы отошли
  const C = { el: null, st: null, busy: false, timer: 0, mode: '' };

  async function call(path, method, body) {
    const r = await fetch(path, { method: method || 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'Сервер не ответил');
    return r.json();
  }

  function html() {
    const nodes = ORDER.map((id, i) => {
      const a = (i / ORDER.length) * 360 - 90;
      return '<span class="cyc-node" data-id="' + id + '" style="--a:' + a + 'deg">' + icon(id) + '</span>';
    }).join('');
    return '<button type="button" id="cyc" class="cyc is-off" aria-pressed="false">' +
      '<span class="cyc-orb" aria-hidden="true"><i class="cyc-ring"></i><i class="cyc-trail"></i>' + nodes +
      '<i class="cyc-mark"></i><span class="cyc-core"><b>24/7</b></span></span>' +
      '<span class="cyc-t"><b>Отклики 24/7</b><small>загружаю…</small></span><span class="cyc-chain" aria-hidden="true"></span></button>';
  }

  function place() {
    if (!C.el) return;
    const side = document.getElementById('sideLow'), sw = document.querySelector('#home .sw');
    if (WIDE.matches && side) side.prepend(C.el);
    else if (sw) sw.before(C.el);
  }

  // цепочка по номерам: кто за кем ходит, кто сейчас и кто следом
  function chain(ring, now, next) {
    const box = C.el.querySelector('.cyc-chain'), key = ring.join();
    if (box.dataset.ring !== key) {
      box.dataset.ring = key;
      box.innerHTML = ring.map((id, i) => '<span class="cyc-step" data-id="' + id + '"><i>' + icon(id) + '</i><b>' + (i + 1) + '</b></span>').join('');
    }
    box.querySelectorAll('.cyc-step').forEach(n => {
      n.classList.toggle('is-now', n.dataset.id === now);
      n.classList.toggle('is-next', n.dataset.id === next);
    });
  }

  // Вы отошли — Главная сама показывает площадку, чей сейчас ход. Любое движение
  // мыши или клавиша возвращают управление вам: вкладка больше не меняется.
  let seenAt = Date.now(), mouse = '';
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => addEventListener(ev, () => { seenAt = Date.now(); }, { capture: true, passive: true }));
  addEventListener('pointermove', e => { // браузер шлёт его и сам, когда под стоящей мышью меняется страница
    const at = e.screenX + ',' + e.screenY;
    if (at !== mouse) { mouse = at; seenAt = Date.now(); }
  }, { capture: true, passive: true });
  function follow(st) {
    const now = st.daemon_running && st.now && st.now.cycle && st.now.source;
    if (!now) { if (typeof agentWatchStop === 'function') agentWatchStop(); return; }
    if (now === 'headhunter') agentWatch();
    const home = document.getElementById('home');
    if (TAB[now] && Date.now() - seenAt >= AWAY_MS && !home.hidden && !stack.length) switchSrc(TAB[now]);
  }

  function inMin(iso) {
    const m = Math.round((new Date(iso) - Date.now()) / 60000);
    return m <= 0 ? 'вот-вот' : m < 60 ? 'через ' + m + ' мин' : 'в ' + new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function paint() {
    const st = C.st, el = C.el;
    if (!st || !el) return;
    const going = !!st.daemon_running;
    const ring = st.cycle_sources || [];
    const now = st.now && st.now.source;
    const mode = going ? 'on' : 'off';
    const night = new Date().getHours() < 7;
    if (C.mode && C.mode !== mode && !REDUCE) motion(C.mode, mode);
    C.mode = mode;
    el.classList.toggle('is-off', mode === 'off');
    el.classList.toggle('is-on', mode === 'on');
    el.classList.toggle('is-night', mode === 'on' && night);
    el.setAttribute('aria-pressed', going ? 'true' : 'false');
    el.querySelectorAll('.cyc-node').forEach(n => {
      n.classList.toggle('in', ring.includes(n.dataset.id));
      n.classList.toggle('is-now', mode === 'on' && n.dataset.id === now);
    });
    // метка: на площадке, которая ходит, иначе — на той, чей ход следующий
    const next = st.cycle_next, turn = ring.includes(now) ? now : null;
    chain(ring, turn, next && next.source);
    const target = mode === 'on' ? turn || (next && next.source) : null;
    if (target) el.style.setProperty('--mark', (ORDER.indexOf(target) / ORDER.length) * 360 + 'deg');
    el.classList.toggle('has-mark', !!target);
    let sub;
    if (mode === 'off') sub = 'остановлено · запустить';
    else if (!ring.length) sub = 'нет площадок в круге';
    else if (turn) sub = 'сейчас ' + label(turn) + (next ? ', дальше ' + label(next.source) : '');
    else if (next) sub = 'дальше ' + label(next.source) + ' ' + (next.at ? inMin(next.at) : 'вот-вот');
    else sub = night ? 'ночной круг' : 'ходы по кругу';
    el.querySelector('small').textContent = sub;
    el.title = mode === 'on' ? 'Площадки ищут вакансии и откликаются. Нажмите, чтобы остановить.'
      : 'Нажмите, чтобы площадки начали искать вакансии и откликаться.';
    el.setAttribute('aria-label', 'Отклики 24/7: ' + sub + '. По порядку: ' + (ring.map(label).join(', ') || 'никого'));
  }

  // переходы между режимами: зажигание и остановка
  function motion(from, to) {
    const ring = C.el.querySelector('.cyc-ring'), core = C.el.querySelector('.cyc-core');
    if (to === 'on') {
      core.animate([{ transform: 'scale(1)' }, { transform: 'scale(.7)', offset: .25 }, { transform: 'scale(1.14)', offset: .7 }, { transform: 'scale(1)' }], { duration: 900, easing: 'cubic-bezier(.3,.7,.4,1)' });
      ring.animate([{ transform: 'rotate(0)', opacity: .3 }, { transform: 'rotate(540deg)', opacity: 1 }], { duration: 1300, easing: 'cubic-bezier(.5,0,.2,1)' });
      C.el.querySelectorAll('.cyc-node.in').forEach((n, k) => n.animate(
        [{ opacity: .3, scale: '.7' }, { opacity: 1, scale: '1.3', offset: .6 }, { opacity: 1, scale: '1' }],
        { duration: 520, delay: 250 + k * 110, easing: 'ease-out', fill: 'backwards' }));
    } else if (from === 'on') {
      ring.animate([{ transform: 'rotate(0)', opacity: 1 }, { transform: 'rotate(-120deg)', opacity: .3 }], { duration: 900, easing: 'cubic-bezier(.1,.6,.3,1)' });
      core.animate([{ transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 700, easing: 'ease-out' });
    }
  }

  async function load(fresh) {
    clearTimeout(C.timer);
    try { [C.st] = await platformSnapshot(fresh === true); paint(); follow(C.st); window.dispatchEvent(new CustomEvent('cj:status', { detail: C.st })); } catch (e) { /* сервер недоступен — оставляем, что было */ }
    C.timer = setTimeout(load, document.hidden ? 30000 : C.mode === 'on' ? 6000 : 15000);
  }

  async function toggle() {
    if (C.busy || !C.st) return;
    C.busy = true; C.el.classList.add('is-busy');
    const st = C.st, on = !!st.continuous_cycle_enabled;
    try {
      if (st.daemon_running) {
        await call('/api/daemon/stop', 'POST', {});
        window.toast?.('Площадки остановлены, новых откликов не будет');
      } else {
        if (!on) await call('/api/settings/limits', 'POST', { continuous_cycle_enabled: true });
        await call('/api/daemon/start', 'POST', {});
        window.toast?.('Площадки запущены, отклики идут');
      }
      window.dispatchEvent(new Event('cj:cycle-changed'));
    } catch (e) {
      window.toast?.(e.message);
    } finally {
      C.busy = false; C.el.classList.remove('is-busy');
      load(true); // мимо кэша: иначе после «стоп» ещё секунды висит «сейчас …»
    }
  }

  function mount() {
    if (C.el) return;
    document.body.insertAdjacentHTML('beforeend', html());
    C.el = document.getElementById('cyc');
    C.el.addEventListener('click', toggle);
    place();
    WIDE.addEventListener('change', place);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    window.addEventListener('cj:cycle-changed', () => { if (!C.busy) load(); });
    load();
  }
  window.addEventListener('cj:live-ready', mount);
})();
