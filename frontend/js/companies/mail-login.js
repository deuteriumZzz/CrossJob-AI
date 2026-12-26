'use strict';
/* Подключение почты Gmail: адрес, пароль приложения, проверка. */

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
    <div class="ml-hero">${mailIc.gm}<p>С этого адреса агент пишет HR и читает ответы. Пароль остаётся на этом компьютере.</p></div>
    <label class="ml-field"><span>Адрес Gmail</span><input type="email" id="mlAddr" autocomplete="off" inputmode="email" placeholder="you@gmail.com" value="${esc(MAIL.address)}" autofocus></label>
    <button type="button" class="btn red w" data-ml="next">Дальше</button></div>`;
  if (MAIL.step === 1) {
    const n = MAIL.pass.replace(/\s/g, '').length;
    return `<div class="ml-pane">
    <ol class="ml-guide">
      <li style="--i:0"><b>Откройте страницу паролей приложений Google</b><a class="btn sm" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">Открыть ↗</a><small>Если Google пишет «настройка недоступна», сначала включите <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noopener noreferrer">двухэтапную аутентификацию</a>.</small></li>
      <li style="--i:1"><b>Назовите приложение «CrossJob» и нажмите «Создать»</b></li>
      <li style="--i:2"><b>Скопируйте 16 букв из жёлтого окна</b><span class="ml-sample" aria-hidden="true"><i>abcd</i><i>efgh</i><i>ijkl</i><i>mnop</i></span><small>Так они выглядят, у вас будут свои.</small></li>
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
  const box = b.closest('.co-join'); if (box) box.dataset.step = MAIL.result && MAIL.result.ok ? 'done' : MAIL.step;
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
  if (r.ok) { MAIL.connected = true; MAIL.pass = ''; }
  mailPaint();
  if (!r.ok || !$('#coBody')) return;
  // подключали прямо в «Компаниях» — дать увидеть, что вышло, и открыть маршрут писем
  const inline = !!$('.co-join #mlBody');
  if (inline) await new Promise(done => setTimeout(done, 1500));
  try { await coLoad(); coPaint(inline); } catch { /* сводка обновится при следующем открытии */ }
  if (inline) { MAIL.step = 0; MAIL.result = null; toast('Почта подключена. Можно запускать агента'); }
}
async function openMailFlow() {
  const here = $('.co-join #mlBody');
  if (here && cur === 'co') { here.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'center' }); $('#mlBody input')?.focus({ preventScroll: true }); return; }
  if (here) here.remove(); // шаги уходят в шторку; «Компании» при открытии нарисуют их заново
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
