'use strict';
/* «Отклики 24/7» — ядро в нижнем левом углу меню (на телефоне — над переключателем
   площадок на Главной). Кольцо — площадки, которые сейчас в круге, метка стоит на той,
   чей ход по данным сервера (/api/status → now, cycle_sources). Нажатие включает или
   выключает круг; если планировщик не запущен, то же нажатие его запускает.
   Ядро ничего не изображает зря: включено, но планировщик стоит — «не идёт». */
(function () {
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WIDE = matchMedia('(min-width:1024px)');
  const ORDER = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
  const label = id => (window.CJBrandLabel ? CJBrandLabel(id) : id);
  const icon = id => (window.CJBrandIcon ? CJBrandIcon(id, 14) : '');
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
      '<span class="cyc-t"><b>Отклики 24/7</b><small>загружаю…</small></span></button>';
  }

  function place() {
    if (!C.el) return;
    const side = document.getElementById('sideLow'), sw = document.querySelector('#home .sw');
    if (WIDE.matches && side) side.prepend(C.el);
    else if (sw) sw.before(C.el);
  }

  function nextTurn(st, ring) {
    const rows = (st.sources || []).filter(s => ring.includes(s.name) && s.next_run);
    rows.sort((a, b) => String(a.next_run).localeCompare(String(b.next_run)));
    return rows[0] || null;
  }
  function inMin(iso) {
    const m = Math.round((new Date(iso) - Date.now()) / 60000);
    return m <= 0 ? 'вот-вот' : m < 60 ? 'через ' + m + ' мин' : 'в ' + new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function paint() {
    const st = C.st, el = C.el;
    if (!st || !el) return;
    const on = !!st.continuous_cycle_enabled;
    const going = !!st.daemon_running && !st.daemon_paused;
    const ring = st.cycle_sources || [];
    const now = st.now && st.now.source;
    const mode = !on ? 'off' : going ? 'on' : 'stalled';
    const night = new Date().getHours() < 7;
    if (C.mode && C.mode !== mode && !REDUCE) motion(C.mode, mode);
    C.mode = mode;
    el.classList.toggle('is-off', mode === 'off');
    el.classList.toggle('is-on', mode === 'on');
    el.classList.toggle('is-stalled', mode === 'stalled');
    el.classList.toggle('is-night', mode === 'on' && night);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.querySelectorAll('.cyc-node').forEach(n => {
      n.classList.toggle('in', ring.includes(n.dataset.id));
      n.classList.toggle('now', mode === 'on' && n.dataset.id === now);
    });
    // метка: на площадке, которая ходит, иначе — на той, чей ход следующий
    const next = nextTurn(st, ring);
    const target = mode === 'on' ? (ORDER.includes(now) ? now : next && next.name) : null;
    if (target) el.style.setProperty('--mark', (ORDER.indexOf(target) / ORDER.length) * 360 + 'deg');
    el.classList.toggle('has-mark', !!target);
    let sub;
    if (mode === 'off') sub = ring.length ? 'выключено · включить' : 'нет площадок в расписании';
    else if (mode === 'stalled') sub = 'не идёт · запустить';
    else if (now) sub = 'ходит ' + label(now);
    else if (next) sub = 'следом ' + label(next.name) + ' ' + inMin(next.next_run);
    else sub = night ? 'ночной круг' : 'ходы по кругу';
    el.querySelector('small').textContent = sub;
    el.title = mode === 'stalled' ? 'Режим 24/7 включён, но планировщик остановлен — отклики не идут. Нажмите, чтобы запустить.'
      : mode === 'on' ? 'Площадки откликаются по очереди круглые сутки. Нажмите, чтобы выключить круг (текущий ход доиграет).'
        : 'Нажмите, чтобы площадки откликались по очереди круглые сутки.';
    el.setAttribute('aria-label', 'Отклики 24/7: ' + sub + '. В круге: ' + (ring.map(label).join(', ') || 'никого'));
  }

  // переходы между режимами: зажигание и остановка
  function motion(from, to) {
    const ring = C.el.querySelector('.cyc-ring'), core = C.el.querySelector('.cyc-core');
    if (to === 'on') {
      core.animate([{ transform: 'scale(1)' }, { transform: 'scale(.7)', offset: .25 }, { transform: 'scale(1.14)', offset: .7 }, { transform: 'scale(1)' }], { duration: 900, easing: 'cubic-bezier(.3,.7,.4,1)' });
      ring.animate([{ transform: 'rotate(0)', opacity: .3 }, { transform: 'rotate(540deg)', opacity: 1 }], { duration: 1300, easing: 'cubic-bezier(.5,0,.2,1)' });
      C.el.querySelectorAll('.cyc-node.in').forEach((n, k) => n.animate(
        [{ filter: 'grayscale(1) brightness(.6)', scale: '.7' }, { filter: 'grayscale(0) brightness(1.6)', scale: '1.3', offset: .6 }, { filter: 'none', scale: '1' }],
        { duration: 520, delay: 250 + k * 110, easing: 'ease-out', fill: 'backwards' }));
    } else if (from === 'on') {
      ring.animate([{ transform: 'rotate(0)', opacity: 1 }, { transform: 'rotate(-120deg)', opacity: .3 }], { duration: 900, easing: 'cubic-bezier(.1,.6,.3,1)' });
      core.animate([{ transform: 'scale(1.1)', filter: 'brightness(1.4)' }, { transform: 'scale(1)', filter: 'none' }], { duration: 700, easing: 'ease-out' });
    }
  }

  async function load() {
    clearTimeout(C.timer);
    try { C.st = await call('/api/status'); paint(); } catch (e) { /* сервер недоступен — оставляем, что было */ }
    C.timer = setTimeout(load, document.hidden ? 30000 : C.mode === 'on' ? 6000 : 15000);
  }

  async function toggle() {
    if (C.busy || !C.st) return;
    C.busy = true; C.el.classList.add('is-busy');
    const st = C.st, on = !!st.continuous_cycle_enabled;
    try {
      if (on && st.daemon_running && !st.daemon_paused) {
        await call('/api/settings/limits', 'POST', { continuous_cycle_enabled: false });
        window.toast?.('Круг 24/7 выключен — текущий ход доиграет, дальше обычное расписание');
      } else {
        if (!on) await call('/api/settings/limits', 'POST', { continuous_cycle_enabled: true });
        if (!st.daemon_running) await call('/api/daemon/start', 'POST', {});
        else if (st.daemon_paused) await call('/api/daemon/resume', 'POST', {});
        window.toast?.(on ? 'Планировщик запущен — круг 24/7 пошёл' : 'Круг 24/7 включён — площадки откликаются по очереди');
      }
      window.dispatchEvent(new Event('cj:cycle-changed'));
    } catch (e) {
      window.toast?.(e.message);
    } finally {
      C.busy = false; C.el.classList.remove('is-busy');
      load();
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
  window.CJCycle = { refresh: load };
})();
