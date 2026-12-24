'use strict';
/* Мастер первого запуска (H1): ключ нейросети → что ищу → площадки → готово.
   Открывается сам, пока чего-то из этого нет, и из «Общие → Приложение».
   Площадку подключаем в её же вкладке Настроек: мастер сворачивается
   в плашку и разворачивается обратно с обновлёнными статусами. */
(function () {
  const DONE_KEY = 'cj-first-run';
  const PROVIDERS = [
    ['gemini', 'Gemini', 'assets/brands/gemini.svg', 'бесплатный тариф'],
    ['groq', 'Groq', 'assets/brands/groq.svg', 'бесплатный тариф'],
    ['openai', 'ChatGPT', 'assets/brands/openai-white.svg', 'платный'],
    ['claude', 'Anthropic', 'assets/brands/claude.svg', 'платный']
  ];
  const PLATFORMS = [
    ['hh', 'hh.ru', 'headhunter'], ['habr', 'Хабр Карьера', 'habr_career'], ['linkedin', 'LinkedIn', 'linkedin'],
    ['avito', 'Авито', 'avito'], ['geekjob', 'GeekJob', 'geekjob'], ['getmatch', 'GetMatch', 'getmatch'], ['telegram', 'Telegram', 'telegram']
  ];
  const STEPS = ['Нейросеть', 'Что ищу', 'Площадки', 'Готово'];
  const S = { step: 0, snap: null, provider: 'gemini', positions: [], busy: false, root: null, pill: null, poll: 0 };

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Сервер не ответил');
    return j;
  }
  const keys = s => (s.llm || {}).api_key_previews || {};
  const hasKey = s => Object.keys(keys(s)).length > 0;
  const connected = (s, tab, id) => tab === 'hh' ? !!(s.hh || {}).connected
    : tab === 'telegram' ? !!(((s.telegram || {}).status || {}).connected) : !!(s.auth || {})[id];
  const connectedCount = s => PLATFORMS.filter(([tab, , id]) => connected(s, tab, id)).length;

  async function load() {
    S.snap = await api('/api/settings/hub');
    S.positions = ((S.snap.search || {}).positions || []).slice();
    if (PROVIDERS.some(p => p[0] === (S.snap.llm || {}).provider)) S.provider = S.snap.llm.provider;
  }

  /* ── шаги ── */
  function nav(label, primary) {
    return '<div class="cjw-nav">' + (S.step ? '<button type="button" class="cjw-btn ghost" data-fr="back">Назад</button>' : '<span></span>') +
      '<button type="button" class="cjw-btn ' + (primary ? 'primary' : 'ghost') + '" data-fr="next">' + label + '</button></div>';
  }
  function stepKey() {
    const prev = keys(S.snap), have = Object.keys(prev);
    const name = id => (PROVIDERS.find(p => p[0] === id) || [id, ((S.snap.llm.networks || []).find(n => n.id === id) || { name: id }).name])[1];
    return '<h2>Подключите нейросеть</h2>' +
      '<p class="cjw-t2">Она оценивает вакансии, пишет письма и отвечает ботам работодателей. Ключ хранится только на этом компьютере.</p>' +
      (have.length ? '<p class="cjw-ok">✓ Ключ уже есть: ' + have.map(p => esc(name(p)) + ' <span class="mono">' + esc(prev[p]) + '</span>').join(', ') + '</p>' : '') +
      '<div class="cjw-prov" role="radiogroup" aria-label="Нейросеть">' + PROVIDERS.map(([id, nm, logo, hint]) =>
        '<button type="button" role="radio" aria-checked="' + (S.provider === id) + '" class="cjw-card' + (S.provider === id ? ' on' : '') + '" data-fr="prov" data-id="' + id + '">' +
        '<img src="' + logo + '" alt="" width="22" height="22"><b>' + nm + '</b><small>' + hint + '</small></button>').join('') + '</div>' +
      '<form class="cjw-row" data-fr-form="key"><input class="cjw-input mono" name="key" type="password" autocomplete="off" placeholder="' +
      (prev[S.provider] ? 'Новый ключ (сейчас ' + esc(prev[S.provider]) + ')' : 'Вставьте API-ключ ' + esc(name(S.provider))) + '" aria-label="API-ключ">' +
      '<button class="cjw-btn">Проверить</button></form><p class="cjw-msg" id="frMsg" role="status"></p>' +
      '<p class="cjw-t3">OpenRouter, TokenRouter и другие роутеры с выбором модели подключаются в Настройках, карточка «Нейросеть».</p>' +
      nav(have.length ? 'Дальше' : 'Пропустить', have.length);
  }
  function stepSearch() {
    return '<h2>Что ищете?</h2>' +
      '<p class="cjw-t2">Должности для поиска на всех площадках. У каждой площадки потом можно задать свои.</p>' +
      '<div class="cjw-chips">' + (S.positions.length ? S.positions.map((p, i) =>
        '<span class="cjw-chip">' + esc(p) + '<button type="button" data-fr="pos-del" data-i="' + i + '" aria-label="Убрать ' + esc(p) + '">×</button></span>').join('')
        : '<span class="cjw-t3">Пока пусто</span>') + '</div>' +
      '<form class="cjw-row" data-fr-form="pos"><input class="cjw-input" name="pos" autocomplete="off" placeholder="Например, Python-разработчик" aria-label="Должность"><button class="cjw-btn">Добавить</button></form>' +
      '<button type="button" class="cjw-link" data-fr="suggest">✦ Предложить по резюме</button><p class="cjw-msg" id="frMsg" role="status"></p>' +
      nav('Дальше', S.positions.length);
  }
  function stepPlatforms() {
    const s = S.snap;
    return '<h2>Подключите площадки</h2>' +
      '<p class="cjw-t2">Хватит одной. Вход — на самой площадке, пароль мы не храним. Остальные можно подключить потом в Настройках.</p>' +
      '<div class="cjw-plats">' + PLATFORMS.map(([tab, name, id]) => {
        const on = connected(s, tab, id);
        return '<div class="cjw-plat' + (on ? ' on' : '') + '">' + (window.CJBrandIcon ? window.CJBrandIcon(tab, 24) || '' : '') +
          '<b>' + name + '</b>' + (on ? '<span class="cjw-okmini">✓ подключено</span>'
            : '<button type="button" class="cjw-btn sm" data-fr="connect" data-plat="' + tab + '">Подключить</button>') + '</div>';
      }).join('') + '</div>' +
      nav('Дальше', connectedCount(s));
  }
  function stepDone() {
    const s = S.snap, n = connectedCount(s);
    const line = (ok, text) => '<li class="' + (ok ? 'ok' : '') + '"><span aria-hidden="true">' + (ok ? '✓' : '–') + '</span>' + text + '</li>';
    const pos = S.positions;
    return '<h2>Всё готово</h2><ul class="cjw-sum">' +
      line(hasKey(s), hasKey(s) ? 'Нейросеть подключена' : 'Нейросети нет — не будет писем и оценки вакансий') +
      line(pos.length, pos.length ? 'Ищем: ' + esc(pos.slice(0, 4).join(', ')) + (pos.length > 4 ? ' и ещё ' + (pos.length - 4) : '') : 'Должности не заданы') +
      line(n, n ? 'Подключено площадок: ' + n : 'Ни одна площадка не подключена') +
      '</ul><p class="cjw-t2">Запуск и пауза — нажатием на сцену на Главной. Всё остальное — в Настройках.</p>' +
      '<div class="cjw-nav"><button type="button" class="cjw-btn ghost" data-fr="back">Назад</button><button type="button" class="cjw-btn primary" data-fr="finish">На Главную</button></div>';
  }
  const VIEWS = [stepKey, stepSearch, stepPlatforms, stepDone];

  function render(dir) {
    if (!S.root) return;
    S.root.querySelector('.cjw-steps').innerHTML = STEPS.map((t, i) =>
      '<li class="' + (i < S.step ? 'done' : i === S.step ? 'cur' : '') + '"' + (i === S.step ? ' aria-current="step"' : '') + '><i></i><span>' + t + '</span></li>').join('');
    S.root.querySelector('.cjw-body').innerHTML = '<div class="cjw-step' + (dir > 0 ? ' inR' : dir < 0 ? ' inL' : '') + '">' + VIEWS[S.step]() + '</div>';
    clearInterval(S.poll);
    if (S.step === 2) S.poll = setInterval(refreshPlatforms, 4000);
  }
  async function refreshPlatforms() {
    if (!S.root || S.root.hidden || S.step !== 2) return;
    const was = connectedCount(S.snap);
    try { await load(); } catch (e) { return; }
    if (connectedCount(S.snap) !== was) render(0);
  }
  const msg = (t, bad) => { const m = document.getElementById('frMsg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
  function go(d) { S.step = Math.max(0, Math.min(STEPS.length - 1, S.step + d)); render(d); }
  function savePositions() {
    return api('/api/settings/search', { positions: S.positions })
      .then(() => window.CJSettingsHub?.resync?.())
      .catch(err => msg(err.message, true));
  }

  /* ── события ── */
  async function onClick(e) {
    const b = e.target.closest('[data-fr]');
    if (!b || S.busy) return;
    const act = b.dataset.fr;
    if (act === 'close') return close();
    if (act === 'back') return go(-1);
    if (act === 'next') return go(1);
    if (act === 'prov') { S.provider = b.dataset.id; return render(0); }
    if (act === 'pos-del') { S.positions.splice(+b.dataset.i, 1); render(0); return savePositions(); }
    if (act === 'suggest') {
      S.busy = true; b.textContent = 'Читаю резюме…';
      try {
        S.positions = (await api('/api/settings/generate-positions', {})).positions || S.positions;
        window.CJSettingsHub?.resync?.(); render(0);
      } catch (err) {
        b.textContent = '✦ Предложить по резюме';
        msg(/resume|резюме|file/i.test(err.message) ? 'Резюме пока нет — добавьте должности сами' : err.message, true);
      } finally { S.busy = false; }
      return;
    }
    if (act === 'connect') {
      // вход идёт в вкладке площадки, мастер ждёт свёрнутым
      minimize();
      if (typeof window.show === 'function') window.show('set');
      setTimeout(() => window.CJSettingsHub?.switchTab?.(b.dataset.plat), 60);
      return;
    }
    if (act === 'finish') {
      localStorage.setItem(DONE_KEY, 'done');
      close();
      if (typeof window.show === 'function') window.show('home');
    }
  }
  async function onSubmit(e) {
    const f = e.target.closest('[data-fr-form]');
    if (!f) return;
    e.preventDefault();
    if (f.dataset.frForm === 'pos') {
      const v = f.pos.value.trim();
      if (!v || S.positions.includes(v)) return;
      S.positions.push(v); render(0); savePositions();
      S.root.querySelector('[name=pos]')?.focus();
      return;
    }
    const key = f.key.value.trim();
    if (!key) { msg('Вставьте ключ', true); return; }
    S.busy = true; msg('Проверяю реальным запросом…');
    try {
      await api('/api/settings/llm-key/validate', { provider: S.provider, api_key: key });
      await api('/api/settings/llm', { provider: S.provider });
      await load(); window.CJSettingsHub?.resync?.();
      S.busy = false; go(1);
    } catch (err) { S.busy = false; msg(err.message || 'Ключ не подошёл', true); }
  }
  function onKey(e) { if (e.key === 'Escape' && S.root && !S.root.hidden) minimize(); }

  /* ── окно и плашка ── */
  function mount() {
    if (S.root) return;
    S.root = document.createElement('div');
    S.root.className = 'cjw-wrap';
    S.root.innerHTML = '<div class="cjw" role="dialog" aria-modal="true" aria-labelledby="frTitle">' +
      '<div class="cjw-top"><b id="frTitle">Первая настройка</b><button type="button" class="cjw-x" data-fr="close" aria-label="Закрыть">×</button></div>' +
      '<ol class="cjw-steps"></ol><div class="cjw-body"></div></div>';
    S.root.addEventListener('click', onClick);
    S.root.addEventListener('submit', onSubmit);
    document.addEventListener('keydown', onKey);
    document.body.append(S.root);
  }
  function minimize() {
    S.root.hidden = true;
    clearInterval(S.poll);
    if (!S.pill) {
      S.pill = document.createElement('button');
      S.pill.type = 'button';
      S.pill.className = 'cjw-pill';
      S.pill.addEventListener('click', restore);
      document.body.append(S.pill);
    }
    S.pill.textContent = 'Первая настройка · шаг ' + (S.step + 1) + ' из ' + STEPS.length + ' — продолжить';
    S.pill.hidden = false;
  }
  async function restore() {
    S.pill.hidden = true;
    try { await load(); } catch (e) { /* покажем что было */ }
    S.root.hidden = false;
    render(0);
  }
  function close() {
    clearInterval(S.poll);
    document.removeEventListener('keydown', onKey);
    S.root?.remove(); S.root = null;
    S.pill?.remove(); S.pill = null;
  }
  async function open(step) {
    try { await load(); } catch (e) { return; }
    if (S.root) close();
    mount();
    S.step = step ?? (!hasKey(S.snap) ? 0 : !S.positions.length ? 1 : !connectedCount(S.snap) ? 2 : 3);
    render(1);
  }

  async function autoStart() {
    if (localStorage.getItem(DONE_KEY) === 'done') return;
    try {
      if ((await api('/api/setup/status')).needs_setup) await api('/api/setup/init', {});
      await load();
    } catch (e) { return; }
    if (hasKey(S.snap) && S.positions.length && connectedCount(S.snap)) { localStorage.setItem(DONE_KEY, 'done'); return; }
    open();
  }

  window.CJFirstRun = { open: () => open(0) };
  setTimeout(autoStart, 800);
})();
