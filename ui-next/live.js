'use strict';
/* Настоящий агент: включается, когда страницу отдаёт наш сервер (/next).
   Без подтверждения в окне отправки поиск всегда пробный.
   Без сервера прототип живёт на заглушках из data.js. */
const AG = { run: 0, on: false, image: '', events: [] };
const AG_KEEP = ['min_salary', 'show_no_salary', 'fmt', 'emp', 'stop', 'city', 'city_any', 'reloc', 'excl', 'accr', 'mode', 'rules', 'rule_text'];

function agentStore() {
  localStorage.setItem('cj-hh', JSON.stringify({
    queries: D.queries.map(q => q.q), resume: ST.ob_resume,
    ...Object.fromEntries(AG_KEEP.map(k => [k, ST[k]])),
  }));
}

const agentParams = () => ({
  resume_id: ST.ob_resume || '', queries: D.queries.map(q => q.q), salary: +ST.min_salary || null,
  only_with_salary: !ST.show_no_salary, fmt: ST.fmt, emp: ST.emp, stop: ST.stop,
  city: ST.city, city_any: ST.city_any, reloc: ST.reloc, excl: ST.excl, accr: ST.accr,
  mode: ST.mode, rules: ST.rules, rule_text: ST.rule_text,
});

/* Счётчики у запросов: сколько hh находит с текущими фильтрами. */
let countT;
function agentCount() {
  clearTimeout(countT);
  countT = setTimeout(async () => {
    if (!OB.resumes.length || !D.queries.length || AG.on) return;
    D.queries.forEach(q => { q.n = null; }); renderQ();
    const n = await hhApi('counts', agentParams()).catch(e => { toast(e.message); return {}; });
    D.queries.forEach(q => { q.n = n[q.q]; }); renderQ();
  }, 900);
}

/* Что отобрано и что пропущено в последнем поиске. */
function agentPassed() {
  const ok = AG.events.filter(e => !e.reason);
  return ok.length ? `<div class="card skg"><div class="skh"><b class="grow">Прошли отбор</b><span class="mono t2">${ok.length}</span></div>${ok.map(e => `<div class="ski"><span class="t">${esc(e.t)}<small>${esc(e.c)}${e.sent ? ' · отклик отправлен' : ''}</small>${e.letter ? `<details><summary class="t2 sm">Письмо</summary><p class="t2 sm">${esc(e.letter)}</p></details>` : ''}</span></div>`).join('')}</div>` : '';
}
function agentSkips() {
  const b = $('#skB'); if (!b) return;
  const found = AG.events.length, groups = {};
  AG.events.filter(e => e.reason).forEach(e => (groups[e.reason] ||= []).push(e));
  const cut = Object.values(groups).reduce((n, g) => n + g.length, 0);
  b.innerHTML = found ? `<div class="card pad sksum in"><div class="hero-row"><b class="hero">${cut}</b><span class="t2 sm">отсеяно из ${found}<br>разобранных вакансий</span></div></div>` +
    agentPassed() + Object.entries(groups).map(([why, items]) => `<div class="card skg"><div class="skh"><b class="grow">${esc(why)}</b><span class="tag ${why === 'ИИ-фильтр' ? 'r' : ''}">${why === 'ИИ-фильтр' ? 'ИИ' : 'правило'}</span><span class="mono t2">${items.length}</span></div>${items.map(e => `<div class="ski"><span class="t">${esc(e.t)}<small>${esc(e.c)}${e.why ? ' · ' + esc(e.why) : ''}</small></span></div>`).join('')}</div>`).join('')
    : hint('Запустите поиск: здесь появится всё, что агент пропустил.');
}

function agentStop(message) {
  AG.run++; AG.on = false;
  hhApi('cancel', {}).catch(() => {});
  Scene.note(false); Scene.set('pause');
  if (message) toast(message);
}

async function agentStart(send = false, limit = 10) {
  if (!OB.resumes.length) return onboarding(0);
  const run = ++AG.run; AG.on = true; AG.image = '';
  AG.events = [];
  Scene.clear(); Scene.counts(0, 0); Scene.set('run');
  $('#sent').nextElementSibling.textContent = send ? 'откликов отправлено' : 'прошло отбор · пробный режим';
  toast(send ? `Отправляю отклики, не больше ${limit}` : 'Пробный режим: ищу и отбираю, отклики не отправляются');
  try {
    let st = await hhApi('search', { ...agentParams(), send, limit }), seen = 0;
    for (;;) {
      if (run !== AG.run) return;
      st.events.filter(e => e.notice).forEach(e => toast(e.notice));
      const cards = st.events.filter(e => !e.notice);
      AG.events.push(...cards);
      if (cards.length) Scene.burst(cards);
      seen += st.events.length;
      if (st.stage === 'captcha' && st.image !== AG.image) {
        AG.image = st.image; Scene.set('wait'); Scene.note(true);
        toast('hh просит капчу — нажмите на записку', openCaptcha);
      }
      if (st.stage === 'error' || st.stage === 'idle') throw new Error(st.error || 'Поиск прерван');
      if (st.stage === 'done') break;
      await wait(1000);
      st = await hhApi('status?since=' + seen);
    }
    while (run === AG.run && Scene.queue) await wait(500);
    await wait(2500); // дочитать последнюю
    if (run !== AG.run) return;
    AG.on = false; Scene.set('pause');
    toast(AG.events.length ? `Поиск закончен: ${send ? 'отправлено' : 'прошли отбор'} ${AG.events.filter(e => send ? e.sent : !e.reason).length}, отсеяно ${Scene.cut}` : 'По этим условиям вакансий не нашлось');
  } catch (e) {
    if (run === AG.run) agentStop(e.message);
  }
}

/* ---------- чаты hh: вместо выдуманных откликов ---------- */
const CHAT = { items: [], next: '' };
const CHAT_STATE = { RESPONSE: 'отклик', INVITATION: 'приглашение', INTERVIEW: 'собеседование', DISCARD: 'отказ', HIRED: 'принят' };
const chatApi = (action, extra = {}) => hhApi('chat', { action, ...extra });
const when = t => t ? new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

function chatRows() {
  const l = $('#chats'); if (!l) return;
  l.innerHTML = (CHAT.items.length ? `<div class="card">${CHAT.items.map(c => `<button type="button" class="row tap" data-act="chat:${c.id}"><span class="t">${esc(c.title)}<small>${esc(c.company)}${CHAT_STATE[c.state] ? ' · ' + CHAT_STATE[c.state] : ''} · ${when(c.time)}</small><small>${c.mine ? 'Вы: ' : ''}${esc(c.last.slice(0, 90))}</small></span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</button>`).join('')}</div>` : hint('Чатов пока нет.'))
    + (CHAT.next ? '<button type="button" class="btn w ghost" data-act="chat-more">Показать ещё</button>' : '');
  CHAT.items.forEach(c => { ACT['chat:' + c.id] = () => chatOpen(c); });
}

async function loadChats(more = false) {
  const l = $('#chats'); if (!l) return;
  if (!more && !CHAT.items.length) l.innerHTML = spinner('Загружаю чаты с hh…');
  try {
    const page = await chatApi('list', { cursor: more ? CHAT.next : '' });
    CHAT.items = more ? CHAT.items.concat(page.items) : page.items;
    CHAT.next = page.next;
    chatRows();
  } catch (e) { l.innerHTML = hint(esc(e.message)); }
}

async function chatOpen(c) {
  sheet(c.title, `<div id="cmsg">${spinner('Открываю переписку…')}</div>`, { sub: c.company });
  try {
    const d = await chatApi('open', { chat_id: c.id });
    const box = $('#cmsg'); if (!box) return;
    c.unread = 0; chatRows();
    box.innerHTML = `<div class="stack">${d.messages.map(m => `<div class="card pad"><small class="t2">${m.mine ? 'Вы' : esc(m.who || c.company)} · ${when(m.time)}</small><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.text)}</p></div>`).join('')}
      ${d.writable ? `<form class="stack" data-form="chat"><input type="hidden" name="id" value="${c.id}">
        ${d.options.length ? `<p class="hint">Варианты от работодателя: ${d.options.map(esc).join(' · ')}</p>` : ''}
        <textarea class="field" name="text" rows="4" maxlength="4000" placeholder="Сообщение работодателю" aria-label="Сообщение работодателю"></textarea>
        <button type="button" class="btn w" data-act="chat-draft">Предложить ответ (ИИ)</button>
        <button class="btn red w">Отправить</button></form>` : hint('В этот чат писать нельзя.')}
      <button type="button" class="lnk danger c" data-act="chat-leave">Выйти из чата</button></div>`;
    ACT['chat-draft'] = async () => {
      toast('Составляю ответ…');
      try {
        const text = await chatApi('draft', { chat_id: c.id });
        const field = $('#cmsg textarea');
        if (field) field.value = text;
        if (!text) toast('Модуль не предложил ответа');
      } catch (e) { toast(e.message); }
    };
    ACT['chat-leave'] = async () => {
      if (!confirm('Выйти из чата на hh? Вернуться в него будет нельзя.')) return;
      try {
        await chatApi('leave', { chat_id: c.id });
        CHAT.items = CHAT.items.filter(x => x !== c); close(); chatRows();
      } catch (e) { toast(e.message); }
    };
    FORMS.chat = async f => {
      const text = f.elements.text.value.trim();
      if (!text) return shake(f.elements.text);
      const button = $('button.red', f); button.disabled = true;
      try {
        await chatApi('send', { chat_id: c.id, text });
        c.last = text; c.mine = true; close(); chatRows(); toast('Отправлено');
      } catch (e) { button.disabled = false; toast(e.message); }
    };
  } catch (e) { const box = $('#cmsg'); if (box) box.innerHTML = hint(esc(e.message)); }
}
ACT['chat-more'] = () => loadChats(true);

liveReady.then(async () => {
  if (!LIVE) return;

  // Выдуманные карточки, уведомления и отклики убираем.
  $$('.promos .promo:not([data-act="stories"])').forEach(e => { e.hidden = true; });
  $$('.hnav .rb:not([data-tab="set"])').forEach(e => { e.hidden = true; });
  renderStats = () => {
    $('#stats').innerHTML = '<div class="wrap"><h1>Чаты</h1><button type="button" class="btn w" data-act="chat-reload">Обновить</button><div id="chats" class="stack"></div></div>';
    chatRows();
  };
  renderStats();
  ACT['chat-reload'] = () => loadChats();
  const baseShow = show;
  show = v => { baseShow(v); if (v === 'stats') loadChats(); };
  const tab = $('#tabs [data-tab="stats"]');
  tab.setAttribute('aria-label', 'Чаты'); $('span', tab).textContent = 'Чаты'; $('.tdot', tab).hidden = true;
  const stored = JSON.parse(localStorage.getItem('cj-hh') || '{}');
  AG_KEEP.forEach(k => { if (stored[k] !== undefined) ST[k] = stored[k]; });
  D.queries.splice(0, D.queries.length, ...(stored.queries || []).map(q => ({ q })));
  D.suggest.length = 0;

  const st = await hhApi('status').catch(() => null);
  OB.resumes = st?.resumes || [];
  ST.ob_resume = OB.resumes.some(r => r.id === stored.resume) ? stored.resume : OB.resumes[0]?.id;
  if (st && ['wait', 'captcha'].includes(st.stage)) hhApi('cancel', {}).catch(() => {}); // остаток прошлой вкладки

  // Выдуманные цифры на главной прячем, подписи счётчика — честные.
  $$('#qn, .colB > .card, [data-act="demo"]').forEach(e => { e.hidden = true; }); // демо подмешивало бы выдуманные события
  $('#sent').nextElementSibling.textContent = 'прошло отбор · пробный режим';
  $('.cnt .cut').firstChild.textContent = '✕ отсеяно: ';
  renderSet(); renderQChips();

  const baseSaved = saved;
  saved = () => { baseSaved(); agentStore(); agentCount(); };

  // Чего hh не отдаёт или что появится вместе с настоящими откликами.
  AG.ai = await hhApi('ai').catch(() => AG.ai);
  const baseSet = renderSet;
  renderSet = (...a) => {
    baseSet(...a);
    $$('[data-fold="rating"], [data-k="unrated"], [data-k="smart"]').forEach(e => { (e.closest('.row') || e).hidden = true; });
    // вместо выдуманного телефона — настоящее резюме
    const model = $('#set [data-fold="model"]');
    if (model) model.outerHTML = navRow('ai', 'Нейросеть писем', AG.ai.configured ? esc(AG.ai.model) : 'нужен ключ', 'Gemini: отбор вакансий и письма');
    $('#set .help')?.insertAdjacentHTML('afterend', '<p class="hint">Отклики и отбор работают на <a href="https://github.com/s3rgeym/hh-applicant-tool" target="_blank" rel="noopener">hh-applicant-tool</a> (автор s3rgeym). Только некоммерческое использование.</p>');
    $('#set .help')?.insertAdjacentHTML('beforebegin', `<div class="card">${navRow('tools', 'Все функции hh', '', 'чаты, резюме, очистка откликов, API, журнал')}</div>`);
    const acct = $$('#set small').find(e => e.textContent.includes('проверено'));
    if (acct) acct.textContent = OB.resumes.find(r => r.id === ST.ob_resume)?.title || '';
  };
  renderSet();
  $('.hnav').insertAdjacentHTML('afterend', '<button type="button" class="btn red w" data-act="send">Отправить отклики</button><button type="button" class="btn w" data-act="skips">Отобранное и отсеянное</button>');
  ACT.send = () => {
    if (!OB.resumes.length) return onboarding(0);
    if (AG.on) return toast('Сначала остановите поиск: нажмите на сцену');
    sheet('Настоящие отклики', `<form class="stack" data-form="send">${hint(`Работодатели получат отклик с вашим резюме и письмом, отменить его нельзя. Отклонённые ИИ и по стоп-словам вакансии hh занесёт в ваш чёрный список. ${AG.ai.configured ? 'Отбор, письма и тесты делает ИИ.' : 'ИИ не настроен: письма будут шаблонными.'}`)}
      <label class="t2 sm" for="sendN">Не больше откликов за этот запуск</label><input class="field" id="sendN" name="n" type="number" min="1" max="200" value="5" inputmode="numeric">
      <button class="btn red w">Отправить отклики</button></form>`);
  };
  FORMS.send = f => {
    const n = Math.floor(+f.n.value);
    if (!(n >= 1 && n <= 200)) return shake(f.n);
    close(); agentStart(true, n);
  };
  ACT.ai = () => sheet('Нейросеть писем', `<form class="stack" data-form="ai">${hint('Ключ берётся в Google AI Studio и хранится только на этом компьютере.')}
    <input class="field" name="key" type="password" placeholder="${AG.ai.configured ? 'Ключ сохранён. Новый, если нужно заменить' : 'Ключ Gemini'}" autocomplete="off" aria-label="Ключ Gemini">
    <input class="field" name="model" value="${esc(AG.ai.model)}" autocomplete="off" aria-label="Модель">
    <button class="btn red w">Проверить и сохранить</button></form>`);
  FORMS.ai = async f => {
    toast('Проверяю ключ…');
    try {
      AG.ai = await hhApi('ai', { api_key: f.elements.key.value, model: f.elements.model.value });
      close(); renderSet(); toast('ИИ подключён');
    } catch (e) { toast(e.message); }
  };
  openSkips = () => { sheet('Отсеяно', '<div id="skB"></div>', { sub: 'что и почему агент пропустил' }); agentSkips(); };
  sceneTap = () => {
    if (Scene.state === 'wait') openCaptcha();
    else if (AG.on) agentStop();
    else agentStart();
  };
  openQueries = () => {
    sheet('Поисковые запросы', `<form class="inl" data-form="qadd"><input class="field" name="q" placeholder="Например, Python-разработчик" autocomplete="off" aria-label="Новый запрос"><button class="btn red" aria-label="Добавить запрос">${ic('plus', 18)}</button></form>
      ${hint('Каждый запрос — отдельный поиск на hh. Без запросов агент берёт вакансии, рекомендованные hh для резюме.')}<div class="card" id="ql"></div>`);
    renderQ(); agentCount();
  };
  renderQ = () => {
    const l = $('#ql');
    if (l) l.innerHTML = D.queries.map((q, i) => `<div class="row qrow"><span class="t">${esc(q.q)}</span><span class="mono t2 ${q.n === null ? 'counting' : ''}">${q.n === null ? 'считаем…' : q.n === undefined ? '' : num(q.n)}</span><button type="button" class="sq sm" data-act="q-del" data-i="${i}" aria-label="Удалить запрос ${esc(q.q)}">${ic('x', 14)}</button></div>`).join('');
    renderQChips();
  };
  addQuery = q => { q = q.trim(); if (q) { D.queries.push({ q }); renderQ(); agentStore(); agentCount(); } };
  if (OB.resumes.length) hhApi('areas').then(a => { D.areas.splice(0, D.areas.length, ...a); }).catch(() => {});
  OBV.w1 = () => `<span class="cap red">ШАГ 1 ИЗ 5</span><h2>Что ищем</h2><p class="t2">Запросы для поиска на hh. Можно не добавлять: тогда агент возьмёт вакансии, рекомендованные для резюме.</p><div class="chips" id="obq">${D.queries.map(q => `<span class="chip static">${esc(q.q)}</span>`).join('')}</div><form class="inl" data-form="ob-qadd"><input class="field" name="q" placeholder="Свой запрос" autocomplete="off" aria-label="Свой запрос"><button class="btn" aria-label="Добавить">${ic('plus', 18)}</button></form>${next()}`;
  FORMS['ob-qadd'] = f => { const q = f.q.value.trim(); if (!q) return; addQuery(q); $('#obq').append(el(`<span class="chip static">${esc(q)}</span>`)); f.reset(); };
  FORMS.captcha = f => {
    const value = f.c.value.trim();
    if (!value) { shake(f.c); return; }
    close(); Scene.note(false); Scene.set('run');
    hhApi('answer', { value }).catch(e => agentStop(e.message));
  };
  ACT['ob-finish'] = async () => { closeAll(); agentStore(); renderSet(); show('home'); await wait(300); agentStart(); };

  Scene.set('pause');
});
