/* Platform connections: HTTP site forms for GeekJob/GetMatch/Habr, Chrome for Avito/LinkedIn and Google/Yandex (chat forms). */
(() => {
  const platforms = ['geekjob', 'getmatch', 'habr_career', 'linkedin', 'avito'];
  const accounts = ['google', 'yandex']; // вход для анкет из чатов
  const labels = { google: 'Google', yandex: 'Яндекс', geekjob: 'GeekJob', getmatch: 'GetMatch', habr_career: 'Хабр Карьеру', linkedin: 'LinkedIn', avito: 'Авито' };
  // Шаги входа на каждой площадке.
  const steps = {
    geekjob: ['Почта', 'Код из письма', 'Вход'],
    getmatch: ['Почта или Telegram', 'Код', 'Вход'],
    habr_career: ['Почта и пароль', 'Проверка Хабра', 'Вход'],
    linkedin: ['Открываю Chrome', 'Вы входите', 'Сохраняю вход'],
    avito: ['Открываю Chrome', 'Вы входите', 'Сохраняю вход'],
    google: ['Открываю Chrome', 'Вы входите', 'Запоминаю вход'],
    yandex: ['Открываю Chrome', 'Вы входите', 'Запоминаю вход'],
  };
  const api = async (path = '', body = {}, method = 'POST') => {
    const r = await fetch('/api/platform-auth' + path, method === 'GET' ? undefined : {
      method, headers: { 'Content-Type': 'application/json', 'X-CrossJob-Auth': '1' }, body: JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Ошибка подключения');
    return data;
  };
  const element = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const button = (text, fn, cls = 'lnk') => {
    const b = element('button', text, cls);
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const notify = () => {
    try {
      if (window.CJSettingsHub && typeof window.CJSettingsHub.resync === 'function') window.CJSettingsHub.resync();
      window.dispatchEvent(new CustomEvent('crossjob:platform-auth'));
    } catch (e) { /* ignore */ }
  };
  const generations = new WeakMap();
  window.renderPlatformAuth = async host => {
    if (!host) return;
    const version = (generations.get(host) || 0) + 1;
    generations.set(host, version);
    host.replaceChildren(element('p', 'Загрузка подключений…', 'hint'));
    try {
      const { platforms: sites, accounts: forForms } = await api('', {}, 'GET');
      const rows = [...(sites || []), ...(forForms || [])];
      if (version !== generations.get(host) || !host.isConnected) return;
      const byId = new Map(rows.map(row => [row.id, row]));
      host.replaceChildren();
      const wanted = host.dataset.platformAuth ? host.dataset.platformAuth.split(' ') : platforms;
      for (const id of [...platforms, ...accounts].filter(id => wanted.includes(id))) {
        const row = element('div', '', 'row');
        const info = element('div', '', 'grow');
        const connected = Boolean(byId.get(id)?.connected);
        info.append(element('span', labels[id].replace('Карьеру', 'Карьера'), 't'), element('div', connected ? 'Сессия сохранена' : 'Не подключено', 'hint'));
        const dot = element('span', '', 'dot' + (connected ? ' on' : ''));
        const actions = element('div', '', 'sh-inline-actions');
        actions.append(button('Войти', () => openLogin(id, () => {
          window.renderPlatformAuth(host);
          if (connected) notify();
        })));
        if (connected) actions.append(button('Выйти', async () => {
          try {
            await api('/' + id + '/logout');
            window.renderPlatformAuth(host);
            notify();
          } catch (e) { info.append(element('div', e.message, 'hint')); }
        }));
        row.append(dot, info, actions);
        host.append(row);
      }
      host.append(button('Обновить статус', () => window.renderPlatformAuth(host)));
    } catch (e) {
      if (version === generations.get(host)) host.replaceChildren(element('p', e.message, 'hint'), button('Повторить', () => window.renderPlatformAuth(host)));
    }
  };

  /* Сцена входа: слева CrossJob, справа площадка, между ними связь со своим
     характером. Класс kN загорается на шаге N (см. platform-login.css). */
  const range = n => Array.from({ length: n }, (_, i) => i);
  const SCENES = {
    linkedin: () => {
      const edges = [[0, 'M0 40L38 14'], [0, 'M0 40L38 66'], [1, 'M38 14L76 40'], [1, 'M38 66L76 40'], [2, 'M76 40L114 14'], [2, 'M76 40L114 66'], [3, 'M114 14L152 40'], [3, 'M114 66L152 40']];
      const nodes = [[0, 38, 14], [0, 38, 66], [1, 76, 40], [2, 114, 14], [2, 114, 66]];
      return edges.map(([k, d]) => `<path class="base" d="${d}"/><path class="edge k${k}" pathLength="1" d="${d}"/>`).join('') +
        nodes.map(([k, x, y]) => `<circle class="node k${k}" cx="${x}" cy="${y}" r="6"/>`).join('');
    },
    avito: () => ['#97CF26', '#00AAFF', '#FF6163', '#965EEB'].map((c, i) =>
      `<g class="ball" style="--i:${i}"><circle class="k${i}" cx="${22 + i * 36}" cy="40" r="11" style="--c:${c}"/></g>`).join(''),
    geekjob: () => range(12).map(i => `<rect class="px k${Math.floor(i / 3)}" x="${5 + i * 12}" y="44" width="9" height="14" style="--i:${i % 3}"/>`).join('') +
      '<g class="hero"><path d="M8 22h12v12H8z"/><path class="eye" d="M15 26h3v3h-3z"/></g>',
    getmatch: () => '<g class="ring a"><circle cx="44" cy="40" r="24"/></g><g class="ring b"><circle cx="108" cy="40" r="24"/></g>',
    habr_career: () => '<text x="2" y="55">{</text><text x="136" y="55">}</text>' +
      [[1, 28, 18, 58], [0, 28, 36, 84], [2, 42, 54, 66]].sort((a, b) => a[2] - b[2]).map(([, x, y, w], i) => `<rect class="base" x="${x}" y="${y}" width="${w}" height="8" rx="4"/><rect class="line k${i}" x="${x}" y="${y}" width="${w}" height="8" rx="4"/>`).join('') +
      '<rect class="caret" x="22" y="16" width="3" height="12" rx="1"/>',
    telegram: () => '<path class="way" d="M0 52C40 4 96 4 152 40"/><g class="plane"><path d="M-13 1L13-10L7 12L0 6L-4 11L-5 4Z"/></g>',
    hh: () => range(4).map(i => `<g class="cell k${i}" style="--i:${i}"><rect x="${9 + i * 35}" y="22" width="28" height="36" rx="8"/><circle cx="${23 + i * 35}" cy="40" r="5"/></g>`).join(''),
  };
  // анкета: строки заполняются по шагам
  SCENES.google = SCENES.yandex = () => '<path class="way" d="M0 40h36M116 40h36"/><rect class="doc" x="40" y="5" width="72" height="70" rx="11"/>' +
    range(3).map(i => `<circle class="dot k${i}" cx="55" cy="${22 + i * 18}" r="5"/><rect class="base" x="67" y="${19 + i * 18}" width="${[34, 26, 31][i]}" height="6" rx="3"/><rect class="line k${i}" x="67" y="${19 + i * 18}" width="${[34, 26, 31][i]}" height="6" rx="3"/>`).join('');
  const LOGOS = { google: 'google.svg', yandex: 'yandex.svg', geekjob: 'geekjob.svg', getmatch: 'getmatch.svg', habr_career: 'habr.svg', linkedin: 'linkedin.svg', avito: 'avito.svg', telegram: 'telegram.svg', hh: 'hh.png' };
  window.loginStage = (id, phase = 0) =>
    `<div class="pl-stage" data-p="${id}" data-n="${phase}" style="--n:${phase}" aria-hidden="true">` +
    '<span class="pl-tile pl-app"><b>C</b>J</span>' +
    `<svg viewBox="0 0 152 80">${SCENES[id]()}</svg>` +
    `<span class="pl-tile pl-brand"><img src="assets/brands/${LOGOS[id]}" alt=""><i><svg viewBox="0 0 24 24"><path pathLength="1" d="M6 12.5l4 4 8-9"/></svg></i></span></div>`;

  window.openPlatformAuthLogin = openLogin;
  function openLogin(id, refresh) {
    const dialog = element('dialog', '', 'pl');
    dialog.dataset.p = id;
    dialog.setAttribute('aria-labelledby', 'plTitle');
    dialog.innerHTML = window.loginStage(id);
    const stage = dialog.firstElementChild;
    const title = element('h2', 'Вход в ' + labels[id]);
    title.id = 'plTitle';
    const track = element('ol', '', 'pl-steps');
    track.append(...steps[id].map(text => element('li', text)));
    const message = element('p', '', 'pl-msg');
    message.setAttribute('role', 'status');
    const form = element('form', '', 'pl-form');
    form.noValidate = true;
    form.hidden = true;
    const actions = element('div', '', 'pl-actions');
    const cross = button('×', () => dismiss(), 'pl-x');
    cross.setAttribute('aria-label', 'Закрыть');
    const body = element('div', '', 'pl-body');
    body.append(title, track, message, form, actions);
    dialog.append(body, cross);

    const browserOnly = id === 'linkedin' || id === 'avito' || accounts.includes(id);
    let state = null, closed = false, busy = false, finished = false;
    let timer = 0, signature = '', inputs = [], submit = null;

    function phase(n) {
      stage.dataset.n = n;
      stage.style.setProperty('--n', n);
      [...track.children].forEach((li, i) => {
        li.className = i < n ? 'pl-done' : (i === n ? 'pl-now' : '');
        if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      });
    }
    function say(text, bad = false) {
      message.textContent = text;
      message.classList.toggle('bad', bad);
      if (bad) stage.animate([{ transform: 'none' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], { duration: 260 });
    }
    function dismiss() {
      if (closed) return;
      dialog.classList.add('out');
      setTimeout(() => dialog.close(), 170);
    }
    function schedule() {
      clearTimeout(timer);
      if (!closed && !finished && state && state.active) timer = setTimeout(poll, 1500);
    }
    async function poll() {
      try {
        const next = await api('/' + id + '/status', {}, 'GET');
        if (!busy) render(next);
      } catch (e) { /* сервер занят окном входа — спросим ещё раз */ }
      schedule();
    }
    function buildForm(fields) {
      const sig = JSON.stringify(fields);
      if (sig === signature) return;
      signature = sig;
      inputs = fields.map(f => {
        const input = element('input', '', 'field');
        input.name = f.name;
        input.type = f.type || 'text';
        if (f.placeholder) input.placeholder = f.placeholder;
        if (f.autocomplete) input.autocomplete = f.autocomplete;
        if (f.inputmode) input.inputMode = f.inputmode;
        if (f.maxlength) input.maxLength = f.maxlength;
        input.autocapitalize = 'off';
        input.spellcheck = false;
        return input;
      });
      submit = element('button', '', 'btn pl-go');
      submit.type = 'submit';
      form.replaceChildren(...inputs.map((input, i) => {
        const label = element('label', '');
        label.append(element('span', fields[i].label || fields[i].name), input);
        return label;
      }), submit);
      if (inputs[0]) inputs[0].focus({ preventScroll: true });
    }
    function render(next) {
      if (closed || finished) return;
      const wasOpen = Boolean(state && state.active);
      state = next;
      if (state.connected) return succeed();
      const inBrowser = state.mode === 'browser';
      const fields = state.fields || [];
      const lost = !state.active;
      phase(lost ? 0 : state.step === 'ready' ? 2 : ['email', 'username', 'credentials'].includes(state.step) ? 0 : 1);
      if (lost) track.firstElementChild.className = '';
      say(lost ? (wasOpen && inBrowser ? 'Окно Chrome закрыли до входа.' : 'Вход прерван.') : state.message);
      form.hidden = lost || !fields.length;
      if (!form.hidden) buildForm(fields);
      const list = [];
      if (lost) list.push(button(browserOnly ? 'Открыть снова' : 'Начать заново', () => send('/start'), 'btn pl-go'));
      else if (inBrowser) list.push(button('Проверить вход', () => send('/finish'), 'btn'));
      else {
        if (state.browser_fallback) list.push(button('Войти через Chrome', () => send('/browser'), 'btn pl-go'));
        if (state.step === 'code') list.push(button('Отправить код ещё раз', () => send('/submit', { fields: { action: 'resend' } })));
        if (phaseOf() > 0) list.push(button('Ввести другие данные', () => send('/start')));
      }
      actions.replaceChildren(...list);
      setBusy(busy);
    }
    const phaseOf = () => Number(stage.dataset.n);
    function setBusy(value) {
      busy = value;
      dialog.toggleAttribute('data-busy', busy);
      form.querySelectorAll('button').forEach(b => { b.disabled = busy; });
      actions.querySelectorAll('button').forEach(b => { b.disabled = busy; });
      if (submit) submit.textContent = busy ? 'Проверяю…' : (phaseOf() === 0 && id !== 'habr_career' ? 'Получить код' : 'Войти');
    }
    function succeed() {
      finished = true;
      clearTimeout(timer);
      phase(3);
      title.textContent = 'Готово';
      say('Вход в ' + labels[id] + ' сохранён.');
      form.hidden = true;
      actions.replaceChildren();
      setTimeout(dismiss, 1900);
    }
    async function send(path, payload = {}) {
      if (busy || closed) return;
      clearTimeout(timer);
      if (path === '/browser' || (path === '/start' && browserOnly)) {
        phase(0);
        say('Открываю окно Chrome…');
        actions.replaceChildren();
        form.hidden = true;
      } else if (path === '/submit' && phaseOf() === 1 && !payload.fields.action) phase(2);
      setBusy(true);
      try {
        const next = await api('/' + id + path, payload);
        busy = false;
        render(next);
      } catch (e) {
        if (closed) return;
        busy = false;
        if (state && state.active && path !== '/browser') render(state);
        else actions.replaceChildren(button('Повторить', () => send(path, payload), 'btn pl-go'));
        say(e.message || 'Не получилось подключиться', true);
      }
      setBusy(false);
      schedule();
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      const empty = inputs.find(input => !input.value.trim());
      if (empty) { say('Заполните поле «' + empty.previousSibling.textContent + '».', true); empty.focus(); return; }
      send('/submit', { fields: Object.fromEntries(inputs.map(input => [input.name, input.value])) });
    });
    // Сцена слегка поворачивается за курсором.
    dialog.addEventListener('pointermove', e => {
      const box = dialog.getBoundingClientRect();
      stage.style.setProperty('--px', ((e.clientX - box.left) / box.width - .5).toFixed(3));
      stage.style.setProperty('--py', ((e.clientY - box.top) / box.height - .5).toFixed(3));
    });
    dialog.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
    dialog.addEventListener('close', () => {
      closed = true;
      clearTimeout(timer);
      dialog.remove();
      // Отмена нужна и пока окно ещё открывается: сервер закроет его следом.
      if (!finished) api('/' + id + '/cancel').catch(() => {});
      refresh(finished);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    phase(0);
    send('/start');
  }
})();
