'use strict';
/* «Компании»: агент на сайтах компаний — что готово, что он сделал, анкеты, письма HR и база компаний.
   Сводка — /api/companies/overview, анкеты — /api/forms, письма и база — direct.js (те же контейнеры). */
Object.assign(ST, { form_mode: 'me', form_conf: '80', form_unknown: true }); // настоящие — с сервера

const FORM_MODES = [['me', 'Только после меня', 'Заполню и подожду: вы смотрите ответы, правите и отправляете сами.'],
  ['sure', 'Сам, если уверен', 'Уверенные анкеты уходят сразу, остальные — вам на проверку.', 'СОВЕТУЕМ'],
  ['agent', 'Всегда сам', 'Отправлю всё, что смог заполнить. Вам — только то, что без вас не пройти.']];
const formModeLabel = () => ST.form_mode === 'me' ? 'Только после меня' : ST.form_mode === 'agent' ? 'Всегда сам' : `Сам, если уверен от ${ST.form_conf}%`;
const fmtWhen = iso => { if (!iso) return ''; const d = new Date(iso); return Date.now() - d < 864e5 ? d.toTimeString().slice(0, 5) : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }); };
const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const formsApi = async (path = '', body) => {
  const r = await fetch('/api/forms' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || 'Сервер не ответил');
  return d;
};

// состояние анкеты → подпись, тон и порядок в списке (сначала то, что ждёт вас)
const CO_STATES = {
  need: ['Нужны вы', 'r', 0], check: ['Проверьте', 'y', 1], fill: ['Агент заполняет', 'b', 2],
  gone: ['Ушла', 'g', 3], fail: ['Не смог', '', 4],
};
const CO = { tab: 'forms', ov: null, forms: [], err: '' };
const coKase = mood => (window.CJAppsHub && CJAppsHub.buddy) ? CJAppsHub.buddy('form', mood, 'Планшет — агент анкет') : '';
const coChatKey = id => (/^\d+$/.test(String(id)) ? 'headhunter:' : 'telegram:') + id;
const coNum = n => Number(n || 0).toLocaleString('ru-RU');

function coHero(o) {
  const f = o.flow.forms, waiting = (f.need || 0) + (f.check || 0);
  const line = o.running ? 'Заполняет анкеты прямо сейчас' : waiting ? `Ждёт вас: ${waiting} ${waiting === 1 ? 'анкета' : waiting < 5 ? 'анкеты' : 'анкет'}` : 'Анкет, которые ждут вас, нет';
  return `<section class="co-hero"><div class="grow"><span class="co-cap">АГЕНТ НА САЙТАХ КОМПАНИЙ</span><b>${esc(line)}</b>
    <button type="button" class="co-mode" data-act="form-mode">${ic('cog', 14)}<span>Отправка: ${esc(formModeLabel())}</span></button>
    <div class="ag-chips" data-ag-chips="form,mail"></div></div>
    <button type="button" class="btn red" data-act="form-run" ${o.running ? 'disabled' : ''}>${ic('play', 15)} ${o.running ? 'Работает…' : 'Запустить агента'}</button></section>`;
}
function coReady(o) {
  const missing = o.ready.filter(r => !r.ok).length;
  return `<section class="co-ready${missing ? ' warn' : ''}"><div class="co-sec-h"><b>${missing ? 'Что нужно агенту' : 'Всё готово'}</b><small>${missing ? `Не хватает: ${missing}` : 'агент может работать сам'}</small></div>
    <div class="co-ready-row">${o.ready.map((r, i) => `<button type="button" class="co-rdy ${r.ok ? 'ok' : 'no'}" data-co-fix="${r.key}" style="--i:${i}">
      <i>${r.ok ? ic('check', 14) : '!'}</i><span><b>${esc(r.label)}</b><small>${esc(r.note)}</small></span></button>`).join('')}</div></section>`;
}
function coFlow(o) {
  const f = o.flow, forms = Object.values(f.forms).reduce((a, b) => a + b, 0);
  const node = (n, label, sub, ic2, i) => `<div class="co-node" style="--i:${i}"><span class="co-node-ic">${ic(ic2, 18)}</span><b class="mono" data-count="${n}">${coNum(n)}</b><span>${label}</span><small>${sub}</small></div>`;
  const pipe = i => `<i class="co-pipe" style="--i:${i}" aria-hidden="true"><i></i><i></i><i></i></i>`;
  return `<section class="co-flow" aria-label="Что сделал агент">
    ${node(f.companies, 'Компании', 'в списке и базе', 'home', 0)}${pipe(0)}
    ${node(f.vacancies, 'Вакансии', 'нашёл на сайтах', 'search', 1)}${pipe(1)}
    ${node(forms, 'Анкеты', (f.forms.gone || 0) + ' ушли · ' + ((f.forms.need || 0) + (f.forms.check || 0)) + ' ждут вас', 'doc', 2)}${pipe(2)}
    ${node(f.letters.sent, 'Письма HR', f.letters.replied + ' ответили · можно ещё ' + f.can_write, 'send', 3)}</section>`;
}
function coFormsHtml() {
  if (CO.err) return hint(esc(CO.err));
  if (!CO.forms.length) return `<div class="co-empty">${coKase('idle')}<b>Анкет пока нет</b><p>Они появятся, когда агент найдёт вакансию с формой на сайте компании или работодатель пришлёт форму в чат.</p></div>`;
  const rows = CO.forms.slice().sort((a, b) => (CO_STATES[a.col] || CO_STATES.fail)[2] - (CO_STATES[b.col] || CO_STATES.fail)[2] || String(b.at).localeCompare(String(a.at)));
  return `<div class="co-forms">${rows.map((f, i) => {
    const idle = f.state === 'queued' && !(CO.ov && CO.ov.running); // в очереди, агент не запущен
    const [label, tone] = idle ? ['В очереди', ''] : CO_STATES[f.col] || CO_STATES.fail;
    const act = f.col === 'check' || f.col === 'need' ? `<button type="button" class="pill" data-act="form-open" data-l="${esc(f.link)}">${f.col === 'check' ? 'Открыть и отправить' : 'Открыть анкету'}</button>` : '';
    const chat = f.source === 'chat' && f.chat_id ? `<button type="button" class="pill ghost" data-ah-chat="${esc(coChatKey(f.chat_id))}">${ic('chat', 13)} В чат</button>` : '';
    return `<div class="co-form s-${f.col}" style="--d:${Math.min(i, 10) * 40}ms">${coLogo(f.company || domainOf(f.link), domainOf(f.link))}
      <div class="grow"><b>${esc(f.company || domainOf(f.link) || 'Анкета')}</b><small>${esc(f.title || domainOf(f.link))}</small>${f.note ? `<em>${esc(f.note)}</em>` : ''}</div>
      <div class="co-form-side"><span class="co-st ${tone}">${f.col === 'fill' && !idle ? '<i class="co-dot"></i>' : ''}${label}</span><span class="mono t3">${esc(fmtWhen(f.at))}</span><div class="co-form-act">${chat}${act}</div></div></div>`;
  }).join('')}</div>`;
}
function coTabHtml() {
  if (CO.tab === 'letters') return `<div class="stack">${dPart('mass', 'Рассылка HR', true)}${coMailRow()}</div>`;
  if (CO.tab === 'base') return `<div class="stack">${dPart('sources', 'Где агент ищет', true)}${dPart('contacts', 'База компаний и контактов', true)}${dPart('import', 'Загрузить свой список')}</div>`;
  return `<div id="coForms">${coFormsHtml()}</div>`;
}
function coFillTab() {
  if (CO.tab === 'letters') dCampaigns();
  if (CO.tab === 'base') { dSources(); dContacts(); dImport(); }
}
function coMailRow() {
  const m = CO.ov && CO.ov.ready.find(x => x.key === 'mail');
  return `<button type="button" class="co-mail ${m && m.ok ? 'ok' : ''}" data-act="mail">${mailIc.gm}<span><b>${m && m.ok ? 'Почта подключена' : 'Подключить почту Gmail'}</b><small>${esc(m ? m.note : '')}</small></span>${ic('chev', 16)}</button>`;
}
function coTabs() {
  const tabs = [['forms', 'Анкеты'], ['letters', 'Письма HR'], ['base', 'Компании']];
  return `<div class="co-tabs ah-period" role="tablist" style="--n:3;--i:${tabs.findIndex(t => t[0] === CO.tab)}"><i class="ah-period-thumb"></i>${tabs.map(t => `<button type="button" role="tab" class="${CO.tab === t[0] ? 'on' : ''}" aria-selected="${CO.tab === t[0]}" data-co-tab="${t[0]}">${t[1]}</button>`).join('')}</div>`;
}
async function coLoad() {
  const [o, f] = await Promise.all([fetch('/api/companies/overview').then(r => r.ok ? r.json() : Promise.reject(new Error('Сервер не ответил'))), formsApi().catch(e => ({ err: e.message }))]);
  CO.ov = o;
  if (f.err) { CO.err = f.err; return; }
  CO.err = '';
  Object.assign(ST, { ...f.settings, form_conf: String(f.settings.form_conf) });
  CO.forms = f.items.map(x => ({ ...x, col: x.state === 'queued' ? 'fill' : x.state }));
}
function coPaint(first) {
  const b = $('#coBody'); if (!b) return;
  if (!CO.ov) { b.innerHTML = hint('Нет связи с приложением — запустите CrossJob и откройте раздел снова.'); return; }
  b.innerHTML = `<div class="co${first ? ' co-in' : ''}">${coHero(CO.ov)}${window.CJAppsHub?.tree ? `<section class="co-tree"><div class="co-sec-h"><b>Где сейчас агенты</b><small>огонёк — работает прямо сейчас</small></div>${CJAppsHub.tree()}</section>` : ''}${coReady(CO.ov)}${coFlow(CO.ov)}${coTabs()}<div class="co-pane" id="coPane">${coTabHtml()}</div></div>`;
  coFillTab();
  window.CJAppsHub?.watchTree?.();
  if (first && !matchMedia('(prefers-reduced-motion: reduce)').matches) $$('.co-flow [data-count]', b).forEach(el => {
    const to = +el.dataset.count; if (to < 2) return;
    const t0 = performance.now(), step = now => { const p = Math.min(1, (now - t0) / 1000); el.textContent = coNum(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); };
    el.textContent = '0'; requestAnimationFrame(step);
  });
}
let coPoll = 0;
async function openCompanies(tab) {
  if (tab) CO.tab = tab;
  page('Компании', `<div id="coBody">${spinner('Собираю, что сделал агент…')}</div>`, { cls: 'copage' });
  try { await coLoad(); } catch { CO.ov = null; }
  coPaint(true);
  clearInterval(coPoll);
  // пока агент работает, раздел обновляется сам; закрыли — опрос стоп
  coPoll = setInterval(async () => {
    if (!$('#coBody')) return clearInterval(coPoll);
    if (!CO.ov || !CO.ov.running) return;
    try { await coLoad(); } catch { return; }
    const box = $('#coForms'); if (box) box.innerHTML = coFormsHtml();
    const hero = $('.co-hero'); if (hero) hero.outerHTML = coHero(CO.ov);
  }, 4000);
}
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-co-tab],[data-co-fix]');
  if (!t || !$('#coBody')) return;
  if (t.dataset.coTab) { CO.tab = t.dataset.coTab; coPaint(false); return; }
  const fix = t.dataset.coFix;
  if (fix === 'mail') { openMailFlow(); return; }
  if (fix === 'search') { CO.tab = 'base'; coPaint(false); return; }
  close(); // резюме и «Анкета о себе» — в Настройках hh, из них агент и отвечает
  try { if (fix === 'profile') CJSettingsHub.openProfile(); else { show('set'); CJSettingsHub.openTab('hh'); } } catch { show('set'); }
});
ACT['form-run'] = async () => {
  try { await formsApi('/run', {}); toast('Агент начал заполнять анкеты'); await coLoad(); coPaint(false); } catch (e) { toast(e.message); }
};
ACT['form-open'] = async b => {
  const link = b.dataset.l;
  if (!link) return;
  b.disabled = true;
  try {
    await formsApi('/open', { link });
    toast('Анкета открыта в окне Chrome и заполнена, что получилось');
    // после отправки руками — спросить, ушла ли анкета
    b.outerHTML = `<div class="fk-ask"><span class="sm t2">Ушла?</span><button type="button" class="pill" data-act="form-mark" data-l="${esc(link)}" data-v="gone">Ушла</button><button type="button" class="pill" data-act="form-mark" data-l="${esc(link)}" data-v="need">Нет</button></div>`;
  } catch (e) { b.disabled = false; toast(e.message); }
};
ACT['form-mark'] = async b => {
  try { await formsApi('/mark', { link: b.dataset.l, state: b.dataset.v }); await coLoad(); coPaint(false); } catch (e) { toast(e.message); }
};
ACT.forms = () => openCompanies();
ACT.companies = openCompanies;
ACT.direct = () => openCompanies('base');
ACT['form-mode'] = () => {
  sheet('Когда отправлять анкеты', `<p class="hint">Агент заполняет анкеты работодателей по вашему резюме. Решите, когда он жмёт «Отправить» сам.</p>
    ${radio('form_mode', FORM_MODES)}
    <div class="fm-conf" ${ST.form_mode === 'sure' ? '' : 'hidden'}><span class="cap">УВЕРЕННОСТЬ ИИ ОТ</span>${seg('form_conf', [['80', '80%'], ['90', '90%'], ['95', '95%']])}<p class="hint">Порог действует и на анкеты, что уже ждут: подходящие можно отправить одной кнопкой во вкладке «Проверить».</p></div>
    ${cap('ДОПОЛНИТЕЛЬНО')}<div class="card">${tgRow('form_unknown', 'Незнакомые сайты — тоже сам', 'Новый сайт агент разбирает сам. Выключено — первую анкету на нём он показывает вам.')}</div>`, { sub: 'Сам / по уверенности / всегда' });
};
// Режим хранится в конфиге (direct.form_*): после щелчка ST уже обновлён — отправляем.
document.addEventListener('click', e => {
  if (!e.target.closest('[data-k="form_mode"],[data-k="form_conf"],[data-k="form_unknown"]')) return;
  setTimeout(async () => {
    const m = $('.co-mode span'); if (m) m.textContent = 'Отправка: ' + formModeLabel();
    const c = $('.fm-conf'); if (c) c.hidden = ST.form_mode !== 'sure';
    if (!CO.ov) return; // без сервера сохранять некуда
    try { await formsApi('/settings', { form_mode: ST.form_mode, form_conf: +ST.form_conf, form_unknown: !!ST.form_unknown }); saved(); } catch (err) { toast(err.message); }
  }, 0);
});

/* ── P3: подключение почты Gmail — адрес → пароль приложения → проверка входа ──
   Проверка настоящая (/api/mail/check): вход в отправку (SMTP) и в ящик (IMAP), без писем;
   сохраняем, только если оба входа удались. Конверт летит, пока сервер отвечает. */
const MAIL = { step: 0, address: '', pass: '', connected: false, result: null, busy: false };
const MAIL_STEPS = ['Адрес', 'Пароль приложения', 'Проверка'];
const mailIc = {
  pc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M2 19.5h20"/></svg>',
  env: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m4 7.5 8 6 8-6"/></svg>',
  gm: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.2v10.3c0 .8.7 1.5 1.5 1.5H7v-7.6l5 3.7 5-3.7V19h2.5c.8 0 1.5-.7 1.5-1.5V7.2c0-1.6-1.9-2.6-3.2-1.6L12 9.3 6.2 5.6C4.9 4.6 3 5.6 3 7.2Z" fill="#EA4335"/><path d="M17 19v-7.6l4-3V17.5c0 .8-.7 1.5-1.5 1.5H17Z" fill="#34A853"/><path d="M3 8.4l4 3V19H4.5C3.7 19 3 18.3 3 17.5V8.4Z" fill="#4285F4"/></svg>',
};
function mailStepper() {
  return `<ol class="ml-steps" style="--i:${MAIL.step}">${MAIL_STEPS.map((t, i) => `<li class="${i < MAIL.step ? 'done' : i === MAIL.step ? 'on' : ''}"><i>${i < MAIL.step ? ic('check', 12) : i + 1}</i><span>${t}</span></li>`).join('')}<b class="ml-steps-bar" aria-hidden="true"></b></ol>`;
}
function mailBody() {
  if (MAIL.step === 0) return `<div class="ml-pane">
    <div class="ml-hero">${mailIc.gm}<p>С этого адреса агент пишет HR и читает их ответы. Пароль хранится только на этом компьютере.</p></div>
    <label class="ml-field"><span>Адрес Gmail</span><input type="email" id="mlAddr" autocomplete="off" inputmode="email" placeholder="you@gmail.com" value="${esc(MAIL.address)}" autofocus></label>
    <button type="button" class="btn red w" data-ml="next">Дальше</button></div>`;
  if (MAIL.step === 1) {
    const n = MAIL.pass.replace(/\s/g, '').length;
    return `<div class="ml-pane">
    <ol class="ml-guide">
      <li style="--i:0"><b>Откройте страницу паролей приложений Google</b><a class="btn sm" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">Открыть ↗</a><small>Если пишет «настройка недоступна» — сначала включите <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noopener noreferrer">двухэтапную аутентификацию</a>.</small></li>
      <li style="--i:1"><b>Назовите приложение «CrossJob» и нажмите «Создать»</b></li>
      <li style="--i:2"><b>Скопируйте 16 букв из жёлтого окна</b><span class="ml-sample" aria-hidden="true"><i>abcd</i><i>efgh</i><i>ijkl</i><i>mnop</i></span><small>Пример вида — у вас будут свои буквы.</small></li>
    </ol>
    <label class="ml-field"><span>Пароль приложения <em class="mono ${n === 16 ? 'ok' : ''}">${n}/16</em></span><input type="password" id="mlPass" autocomplete="off" spellcheck="false" placeholder="xxxx xxxx xxxx xxxx" value="${esc(MAIL.pass)}" autofocus></label>
    ${MAIL.result && !MAIL.result.ok ? `<p class="ml-err">${esc((MAIL.result.steps.find(s => !s.ok) || {}).error || 'Не получилось войти')}</p>` : ''}
    <div class="ml-row"><button type="button" class="btn" data-ml="restart">Назад</button><button type="button" class="btn red grow" data-ml="check" ${n === 16 ? '' : 'disabled'}>Проверить вход</button></div></div>`;
  }
  const r = MAIL.result, st = k => !r ? 'wait' : (r.steps.find(s => s.key === k) || {}).ok ? 'ok' : 'bad';
  const head = !r ? 'Проверяю вход в Gmail…' : r.ok ? 'Почта подключена' : 'Не получилось войти';
  return `<div class="ml-pane"><div class="ml-scene ${!r ? 'fly' : r.ok ? 'win' : 'fail'}" aria-hidden="true">
      <span class="ml-node">${mailIc.pc}<small>CrossJob</small></span>
      <span class="ml-track"><i class="ml-env">${mailIc.env}</i><i class="ml-env back">${mailIc.env}</i></span>
      <span class="ml-node gm">${mailIc.gm}<small>Gmail</small></span>
    </div>
    <h3 class="ml-head" role="status">${head}</h3>${r && r.ok ? `<p class="ml-addr mono">${esc(r.address)}</p>` : ''}
    <ul class="ml-checks">
      <li class="${st('smtp')}"><i></i><span><b>Отправка писем</b><small>${st('smtp') === 'bad' ? esc(r.steps[0].error) : 'вход на сервер отправки (SMTP)'}</small></span></li>
      <li class="${st('imap')}"><i></i><span><b>Ответы HR</b><small>${st('imap') === 'bad' ? esc(r.steps[1].error) : 'вход в ящик, чтобы видеть ответы (IMAP)'}</small></span></li>
    </ul>
    ${!r ? '' : r.ok ? `<div class="ml-row"><button type="button" class="btn" data-ml="restart">Сменить почту</button><button type="button" class="btn" data-ml="test">Письмо себе</button><button type="button" class="btn red grow" data-close>Готово</button></div>`
      : `<div class="ml-row"><button type="button" class="btn" data-ml="restart">Сменить адрес</button><button type="button" class="btn red grow" data-ml="back">Исправить пароль</button></div>`}</div>`;
}
function mailPaint() {
  const b = $('#mlBody'); if (!b) return;
  b.innerHTML = mailStepper() + mailBody();
  setTimeout(() => $('#mlBody [autofocus]')?.focus({ preventScroll: true }), 60);
}
async function mailCheck(withNew) {
  MAIL.step = 2; MAIL.result = null; mailPaint();
  const t0 = Date.now();
  let r;
  try {
    const res = await fetch('/api/mail/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(withNew ? { address: MAIL.address, app_password: MAIL.pass } : {}) });
    r = await res.json();
    if (!res.ok) r = { ok: false, steps: [{ key: 'smtp', ok: false, error: r.detail || 'Сервер не ответил' }, { key: 'imap', ok: false, error: '' }] };
  } catch { r = { ok: false, steps: [{ key: 'smtp', ok: false, error: 'Нет связи с приложением' }, { key: 'imap', ok: false, error: '' }] }; }
  // конверт успевает долететь туда и обратно, даже если сервер ответил мгновенно
  await new Promise(done => setTimeout(done, Math.max(0, 1600 - (Date.now() - t0))));
  MAIL.result = r;
  if (r.ok) { MAIL.connected = true; MAIL.pass = ''; if ($('#coBody')) { try { await coLoad(); coPaint(false); } catch { /* сводка обновится при следующем открытии */ } } }
  mailPaint();
}
async function openMailFlow() {
  let s = {};
  try { s = await fetch('/api/settings/outreach').then(r => r.json()); } catch { /* шаги покажем с пустым адресом */ }
  Object.assign(MAIL, { address: s.email_address || '', pass: '', connected: !!s.email_connected, result: null, step: 0 });
  sheet('Почта Gmail', '<div id="mlBody" class="ml"></div>', { sub: 'для писем HR и их ответов' });
  // уже подключена — сразу проверяем вход по сохранённому: так видно, что почта жива
  if (MAIL.connected) mailCheck(false); else mailPaint();
}
document.addEventListener('input', e => {
  if (e.target.id === 'mlAddr') MAIL.address = e.target.value.trim();
  if (e.target.id === 'mlPass') {
    MAIL.pass = e.target.value;
    const n = MAIL.pass.replace(/\s/g, '').length, em = $('.ml-field em'), go = $('[data-ml="check"]');
    if (em) { em.textContent = n + '/16'; em.classList.toggle('ok', n === 16); }
    if (go) go.disabled = n !== 16;
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !$('#mlBody')) return;
  const btn = $('#mlBody [data-ml="next"], #mlBody [data-ml="check"]:not([disabled])'); if (btn) { e.preventDefault(); btn.click(); }
});
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-ml]'); if (!b) return;
  const k = b.dataset.ml;
  if (k === 'next') { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(MAIL.address)) return shake($('#mlAddr')); MAIL.step = 1; MAIL.result = null; mailPaint(); }
  if (k === 'back') { MAIL.step = 1; mailPaint(); }
  if (k === 'restart') { MAIL.step = 0; MAIL.result = null; mailPaint(); }
  if (k === 'check') mailCheck(true);
  if (k === 'test') confirm('Отправить проверочное письмо на ваш адрес?') && fetch('/api/settings/outreach/test-email', { method: 'POST' })
    .then(r => r.ok ? toast('Письмо отправлено — загляните во входящие') : r.json().then(d => toast(d.detail || 'Не отправилось'))).catch(() => toast('Нет связи с приложением'));
});
ACT.mail = openMailFlow;
