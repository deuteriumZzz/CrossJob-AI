/* Platform connections: HTTP site forms for GeekJob/GetMatch/Habr, Chrome for Avito/LinkedIn. */
(() => {
  const platforms = ['geekjob', 'getmatch', 'habr_career', 'linkedin', 'avito'];
  const labels = { geekjob: 'GeekJob', getmatch: 'GetMatch', habr_career: 'Habr Career', linkedin: 'LinkedIn', avito: 'Avito' };
  const hints = {
    geekjob: 'Введите email — GeekJob пришлёт одноразовый код для входа. Пароль не нужен.',
    getmatch: 'Введите почту или Telegram, указанные в GetMatch, и код из сообщения. Окно браузера не нужно.',
    habr_career: 'Введите email и пароль от Хабр Аккаунта. Пароль отправляется только на account.habr.com и не сохраняется. Если Хабр попросит проверку «Я не робот», откроется окно Chrome только для неё.',
    linkedin: 'Откроется окно Chrome. Войдите в LinkedIn (email, пароль и 2FA, если включена) прямо в окне браузера.',
    avito: 'Откроется окно Chrome. Войдите по телефону или почте и пройдите проверку Авито в окне браузера.',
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
      const { platforms: rows } = await api('', {}, 'GET');
      if (version !== generations.get(host) || !host.isConnected) return;
      const byId = new Map((rows || []).map(row => [row.id, row]));
      host.replaceChildren();
      const wanted = host.dataset.platformAuth ? [host.dataset.platformAuth] : platforms;
      for (const id of platforms.filter(id => wanted.includes(id))) {
        const row = element('div', '', 'row');
        const info = element('div', '', 'grow');
        const connected = Boolean(byId.get(id)?.connected);
        info.append(element('span', labels[id], 't'), element('div', connected ? 'Сессия сохранена' : 'Не подключено', 'hint'));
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

  window.openPlatformAuthLogin = openLogin;
  function openLogin(id, refresh) {
    const dialog = element('dialog', '', 'platform-auth-dialog');
    const title = element('h2', 'Подключение ' + labels[id]);
    const hint = element('p', hints[id] || '', 'hint');
    const message = element('p', 'Загрузка…', 'hint');
    message.setAttribute('role', 'status');
    const fieldArea = element('div', '');
    const actions = element('div', '');
    const browserControls = element('div', '');
    const form = element('form', '', 'stack');
    form.noValidate = true;
    form.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-top:4px';
    fieldArea.append(form);
    browserControls.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:4px';
    browserControls.hidden = true;
    actions.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:4px';
    dialog.append(title, hint, message, fieldArea, browserControls, actions);
    dialog.style.cssText = 'width:min(480px,94vw);max-height:92vh;overflow:auto;border-radius:16px;padding:20px';

    let state = null, sessionActive = false, closed = false, busy = false, finished = false;
    let timer = 0, fieldSignature = '', submitBtn = null, formInputs = [];
    const save = button('Проверить и сохранить', () => perform('/finish'), 'btn primary');
    const reopen = button('Открыть окно входа заново', () => perform('/browser'), 'btn');
    save.type = 'button';
    reopen.type = 'button';

    function stopPolling() { if (timer) { clearTimeout(timer); timer = 0; } }
    function schedulePoll() {
      stopPolling();
      if (closed || finished) return;
      timer = setTimeout(poll, 2500);
    }
    function setBusy(value) {
      busy = value;
      if (submitBtn) submitBtn.disabled = busy;
      if (save) save.disabled = busy || !(state && state.step === 'ready');
      actions.querySelectorAll('button').forEach(b => { b.disabled = busy; });
      if (value && submitBtn) submitBtn.textContent = 'Проверяю…';
    }
    function fieldSignatureOf(s) {
      return (s?.step || '') + '|' + (s?.fields || []).map(f => [f.name, f.type, f.label, f.placeholder, f.maxlength, f.inputmode].join(':')).join('|');
    }
    function buildForm(s) {
      form.replaceChildren();
      formInputs = [];
      for (const f of (s.fields || [])) {
        const label = element('label', '', 'stack');
        label.style.cssText = 'display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--t2)';
        const caption = element('span', f.label || f.name);
        const input = element('input', '', 'field');
        input.name = f.name;
        input.type = f.type || 'text';
        if (f.placeholder) input.placeholder = f.placeholder;
        if (f.autocomplete) input.autocomplete = f.autocomplete;
        if (f.inputmode) input.inputMode = f.inputmode;
        if (f.maxlength) input.maxLength = f.maxlength;
        input.required = true;
        input.autocapitalize = 'off';
        input.spellcheck = false;
        formInputs.push(input);
        label.append(caption, input);
        form.append(label);
      }
      submitBtn = element('button', 'Продолжить', 'btn red w');
      submitBtn.type = 'submit';
      form.append(submitBtn);
      fieldSignature = fieldSignatureOf(s);
    }
    function updateSubmitLabel(s) {
      if (!submitBtn) return;
      submitBtn.textContent = busy ? 'Проверяю…' : 'Войти';
      submitBtn.disabled = busy;
    }
    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
    function renderActions(s) {
      clear(actions);
      if (s.browser_fallback) {
        actions.append(button('Войти через окно Chrome', () => perform('/browser'), 'btn'));
      }
      if (s.step === 'code') {
        actions.append(button('Отправить код ещё раз', () => submitFields({ action: 'resend' })));
      }
      if ((s.step === 'code' || s.step === 'password') && s.mode !== 'browser') {
        actions.append(button('Указать другой email / логин', () => perform('/start')));
      }
      if (s.step === 'captcha' || s.step === 'browser_required') {
        actions.append(button(s.browser_fallback ? 'Ввести другие данные' : 'Начать заново', () => perform('/start')));
      }
      if (s.step === 'idle') actions.append(button('Начать заново', () => perform('/start')));
      actions.append(button('Закрыть', () => dialog.close(), 'lnk'));
    }
    function renderState(next) {
      if (closed || !next) return;
      state = next;
      sessionActive = Boolean(state.active);
      save.disabled = busy || state.step !== 'ready';
      if (state.connected) {
        finished = true;
        sessionActive = false;
        stopPolling();
        dialog.close();
        return;
      }
      message.textContent = state.message || hints[id] || '';
      message.className = state.step === 'ready' ? 'hint cs-ok' : (state.step === 'done' ? 'hint cs-ok' : 'hint');
      const hasFields = Array.isArray(state.fields) && state.fields.length > 0;
      fieldArea.hidden = !hasFields;
      form.hidden = !hasFields;
      if (hasFields) {
        const sig = fieldSignatureOf(state);
        if (sig !== fieldSignature) buildForm(state);
        updateSubmitLabel(state);
      }
      const browserFlow = state.mode === 'browser' && state.step !== 'done';
      browserControls.hidden = !browserFlow;
      if (browserFlow) {
        browserControls.replaceChildren(save, reopen);
        save.disabled = busy || state.step !== 'ready';
        reopen.hidden = state.active && state.step !== 'idle';
      }
      renderActions(state);
      if (sessionActive) schedulePoll(); else stopPolling();
    }
    function collectFields() {
      const out = {};
      for (const input of formInputs) out[input.name] = input.value;
      return out;
    }
    async function post(path, body = {}) {
      if (busy || closed) return;
      const hadFields = Array.isArray(state?.fields) && state.fields.length > 0;
      setBusy(true);
      try {
        const next = await api('/' + id + path, body);
        if (closed) return;
        renderState(next);
      } catch (e) {
        if (closed) return;
        message.textContent = e.message || 'Ошибка подключения';
        message.className = 'hint cs-err';
        if (!state) actions.replaceChildren(button('Повторить', () => perform('/start'), 'btn'), button('Закрыть', () => dialog.close(), 'lnk'));
        if (hadFields && submitBtn) { submitBtn.disabled = false; updateSubmitLabel(state || { step: '' }); }
      } finally {
        setBusy(false);
        if (submitBtn) updateSubmitLabel(state || { step: '' });
        if (!closed && state && state.active) schedulePoll();
      }
    }
    function perform(path, body = {}) { return post(path, body); }
    function submitFields(fields) { return post('/submit', { fields }); }
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy || closed) return;
      for (const input of formInputs) {
        if (!input.value.trim()) {
          message.textContent = 'Заполните все поля формы.';
          message.className = 'hint cs-err';
          input.focus();
          return;
        }
      }
      await submitFields(collectFields());
    });
    async function poll() {
      if (closed || finished) return;
      try {
        const next = await api('/' + id + '/status', {}, 'GET');
        if (!closed) renderState(next);
      } catch (e) { /* transient poll errors are ignored */ }
      if (!closed && !finished && state && state.active) schedulePoll();
    }
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      closed = true;
      stopPolling();
      dialog.remove();
      if (sessionActive && !finished) api('/' + id + '/cancel').catch(() => {});
      refresh();
    }, { once: true });
    dialog.showModal();
    post('/start');
  }
})();
