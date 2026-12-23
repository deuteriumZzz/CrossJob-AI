'use strict';
/* «Компании»: агенты делают всё сами — Почтальон пишет и отправляет письма HR, Планшет заполняет анкеты.
   Здесь только видно, что они делают: сводка — /api/companies/overview, анкеты — /api/forms, письма — /api/companies/letters. */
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
const CO = { ov: null, forms: [], err: '', mail: null, more: false };
const coKase = mood => (window.CJAppsHub && CJAppsHub.buddy) ? CJAppsHub.buddy('form', mood, 'Планшет — агент анкет') : '';
const coChatKey = id => (/^\d+$/.test(String(id)) ? 'headhunter:' : 'telegram:') + id;
const coNum = n => Number(n || 0).toLocaleString('ru-RU');

// ── R: сцена «Агенты за работой» — только настоящее состояние (/api/companies/letters, /api/companies/overview) ──
const coBuddy = (kind, mood, label) => (window.CJAppsHub && CJAppsHub.buddy) ? CJAppsHub.buddy(kind, mood, label) : '';
const CO_ENV = '<svg viewBox="0 0 20 14" aria-hidden="true"><rect x=".8" y=".8" width="18.4" height="12.4" rx="2.4" fill="#F4F1EA"/><path d="m1.6 1.8 8.4 6.4 8.4-6.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const CO_SHEET = '<i class="co-sheet" aria-hidden="true"><i></i><i></i><i></i><b>✓</b></i>';
const LETTER_ST = { sent: ['Ушло', 'g'], replied: ['Ответили', 'b'], bounced: ['Вернулось', 'r'], failed: ['Не ушло', 'r'], draft: ['В очереди', 'y'] };
const MAIL_HOSTS = /^(gmail|googlemail|yandex|ya|mail|bk|inbox|list|outlook|hotmail|live|yahoo|icloud|proton|protonmail)\./;
const letterDomain = email => { const d = String(email).split('@')[1] || ''; return MAIL_HOSTS.test(d) ? '' : d; };
const coMins = s => s < 60 ? 'меньше минуты' : `~${Math.round(s / 60)} мин`;

// [настроение, что делает, подробность, работает ли прямо сейчас]
function mailState(m) {
  if (!m) return ['sleep', 'Нет связи', 'Почтальон ждёт приложение', false];
  if (!m.mail_ok) return ['sleep', 'Почта не подключена', 'Подключите Gmail — и он начнёт писать HR', false];
  if (m.working === 'prepare') return ['think', 'Пишет письма по резюме', m.done ? `готово в этом заходе: ${m.done}` : 'читает вакансию и резюме', true];
  if (m.working) return ['work', 'Отправляет письма', m.next_in ? `следующее через ${coMins(m.next_in)}` : 'письмо уходит прямо сейчас', true];
  if (!m.started && !m.sending) return ['sleep', 'Рассылка не начата', 'Начните — дальше агент всё делает сам', false];
  if (!m.today.can_send) return ['sleep', 'Отдыхает', m.today.reason || 'продолжит, когда снова можно', false];
  if (m.waiting) return ['idle', `Ждут отправки: ${m.waiting}`, m.auto_send ? 'уйдут сами в течение дня' : 'ждут вас в «Общении»', false];
  return ['sleep', 'Новых компаний нет', 'проверяет базу раз в 5 минут', false];
}
function formState(o) {
  const f = o.flow.forms, wait = (f.need || 0) + (f.check || 0), queue = f.fill || 0;
  if (o.running) return ['work', 'Заполняет анкеты', queue ? `в очереди: ${queue}` : 'последняя в очереди', true];
  if (wait) return ['idle', `Ждут вас: ${wait}`, 'проверьте ответы и отправьте', false];
  if (queue) return ['idle', `В очереди анкет: ${queue}`, 'нажмите «Запустить агента»', false];
  return ['sleep', 'Анкет нет', 'появятся, когда найдётся форма на сайте', false];
}
function coLane(kind, name, st, dests, act, meter) {
  const [mood, line, sub, on] = st, dw = dests.length ? 30 + (dests.length - 1) * 22 : 0;
  return `<div class="co-lane l-${kind}${on ? ' is-on' : ''}" style="--dw:${dw}px">
    <div class="co-actor">${coBuddy(kind, mood, name)}</div>
    <div class="co-lane-txt"><span class="co-who">${name}</span><b>${esc(line)}</b><small>${esc(sub)}</small></div>
    <div class="co-track" aria-hidden="true"><i class="co-rail"></i>${on ? act : ''}<span class="co-dests">${dests.map((d, i) => `<span style="--i:${i}">${d}</span>`).join('')}</span></div>
    ${meter}</div>`;
}
function coStage(o, m) {
  const ms = mailState(m), fs = formState(o), t = m ? m.today : { sent: 0, limit: 0 };
  const sentTo = m ? m.items.filter(r => r.status !== 'draft').slice(0, 5) : [];
  const queued = CO.forms.filter(f => f.col !== 'gone' && f.col !== 'fail').slice(0, 5);
  const mailAct = m && m.working === 'prepare' ? CO_SHEET : [0, 1, 2].map(k => `<i class="co-env" style="--k:${k}">${CO_ENV}</i>`).join('');
  const on = [ms[3] && 'Почтальон', fs[3] && 'Планшет'].filter(Boolean);
  const gone = o.flow.forms.gone || 0, L = o.flow.letters;
  const btn = !m || !m.mail_ok ? `<button type="button" class="btn" data-act="mail">${ic('mail', 15)} Подключить почту</button>`
    : !m.started && !m.sending ? `<button type="button" class="btn" data-act="co-start">${ic('send', 15)} Начать рассылку</button>` : '';
  const sig = [ms[1], ms[2], fs[1], fs[2], t.sent, sentTo.map(r => r.email).join(), queued.length].join('|');
  return `<section class="co-stage" data-sig="${esc(sig)}">
    <div class="co-stage-h"><div class="grow"><span class="co-cap">АГЕНТЫ ЗА РАБОТОЙ</span><b>${on.length ? 'Работают: ' + on.join(' и ') : 'Агенты отдыхают'}</b>
      <button type="button" class="co-mode" data-act="form-mode">${ic('cog', 14)}<span>Анкеты: ${esc(formModeLabel())}</span></button></div>
      <div class="co-stage-act">${btn}<button type="button" class="btn red" data-act="form-run" ${o.running ? 'disabled' : ''}>${ic('play', 15)} ${o.running ? 'Работает…' : 'Запустить агента'}</button></div></div>
    <div class="co-lanes">
      ${coLane('mail', 'Почтальон', ms, sentTo.map(r => coLogo(r.company, letterDomain(r.email), 30)), mailAct,
        `<div class="co-meter"><b class="mono">${t.sent}<small>/${t.limit}</small></b><span>писем сегодня</span><i style="--p:${t.limit ? Math.min(100, t.sent / t.limit * 100) : 0}%"></i></div>`)}
      ${coLane('form', 'Планшет', fs, queued.map(f => coLogo(f.company || domainOf(f.link), domainOf(f.link), 30)), CO_SHEET,
        `<div class="co-meter"><b class="mono">${coNum(gone)}</b><span>анкет ушло</span></div>`)}
    </div>
    <div class="co-stats"><span>компаний с сайтов <b class="mono">${coNum(o.flow.companies)}</b></span><span>вакансий на сайтах <b class="mono">${coNum(o.flow.vacancies)}</b></span><span>писем ушло <b class="mono">${coNum(L.sent)}</b></span><span>ответили <b class="mono">${coNum(L.replied)}</b></span></div>
  </section>`;
}
function coReady(o) {
  const missing = o.ready.filter(r => !r.ok);
  if (!missing.length) return ''; // всё готово — карточка не нужна
  return `<section class="co-ready warn"><div class="co-sec-h"><b>Что нужно агентам</b><small>Не хватает: ${missing.length}</small></div>
    <div class="co-ready-row">${missing.map((r, i) => `<button type="button" class="co-rdy no" data-co-fix="${r.key}" style="--i:${i}">
      <i>!</i><span><b>${esc(r.label)}</b><small>${esc(r.note)}</small></span></button>`).join('')}</div></section>`;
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
function coLettersHtml() {
  const m = CO.mail;
  if (!m) return hint('Нет связи с приложением.');
  if (!m.items.length) return `<div class="co-empty">${coBuddy('mail', 'sleep', 'Почтальон')}<b>Писем пока нет</b><p>Здесь появится каждое письмо HR: кому ушло, что ответили. Текст можно раскрыть.</p></div>`;
  const rows = CO.more ? m.items : m.items.slice(0, 8);
  return `<div class="co-letters">${rows.map((r, i) => {
    const [label, tone] = LETTER_ST[r.status] || ['', ''];
    return `<details class="co-letter s-${r.status}" style="--d:${Math.min(i, 10) * 40}ms"><summary>${coLogo(r.company, letterDomain(r.email), 34)}
      <span class="grow"><b>${esc(r.company)}</b><small>${esc(r.subject || r.email)}</small></span>
      <span class="co-form-side"><span class="co-st ${tone}">${label}</span><span class="mono t3">${esc(fmtWhen(r.at))}</span></span></summary>
      <div class="co-letter-body"><small class="t2">${esc(r.email)}${r.reason ? ' · ' + esc(r.reason) : ''}</small><p>${esc(r.text) || 'Текст письма не сохранился.'}</p>
      ${r.key ? `<button type="button" class="lnk danger" data-co-mute="${esc(r.key)}">Больше не писать этой компании</button>` : ''}</div></details>`;
  }).join('')}</div>${!CO.more && m.items.length > 8 ? `<button type="button" class="lnk c co-more" data-co-more>Показать ещё ${m.items.length - 8}</button>` : ''}`;
}
async function coLoad() {
  const [o, f, m] = await Promise.all([
    fetch('/api/companies/overview').then(r => r.ok ? r.json() : Promise.reject(new Error('Сервер не ответил'))),
    formsApi().catch(e => ({ err: e.message })),
    fetch('/api/companies/letters').then(r => r.ok ? r.json() : null).catch(() => null)]);
  CO.ov = o; CO.mail = m;
  if (f.err) { CO.err = f.err; return; }
  CO.err = '';
  Object.assign(ST, { ...f.settings, form_conf: String(f.settings.form_conf) });
  CO.forms = f.items.map(x => ({ ...x, col: x.state === 'queued' ? 'fill' : x.state }));
}
const coSec = (title, sub, body, id) => `<section class="co-sec"><div class="co-sec-h"><b>${title}</b><small>${sub}</small></div><div id="${id}">${body}</div></section>`;
function coPaint(first) {
  const b = $('#coBody'); if (!b) return;
  if (!CO.ov) { b.innerHTML = hint('Нет связи с приложением — запустите CrossJob и откройте раздел снова.'); return; }
  b.innerHTML = `<div class="co${first ? ' co-in' : ''}">${coStage(CO.ov, CO.mail)}${coReady(CO.ov)}
    ${coSec('Письма HR', 'кому ушло и кто ответил · нажмите, чтобы прочитать', coLettersHtml(), 'coLetters')}
    ${coSec('Анкеты', 'сначала те, что ждут вас', coFormsHtml(), 'coForms')}</div>`;
  if (first) setTimeout(() => { const c = $('#coBody .co'); if (c) c.classList.remove('co-in'); }, 1200); // вход — один раз
}
// обновить на месте: сцена — только если что-то правда поменялось (иначе анимация начиналась бы заново)
function coRefresh() {
  const stage = $('.co-stage'); if (!stage || !CO.ov) return;
  const next = coStage(CO.ov, CO.mail), sig = (next.match(/data-sig="([^"]*)"/) || [])[1];
  if (sig !== stage.dataset.sig) stage.outerHTML = next;
  const sigOf = list => (list || []).map(r => r.email + r.status).join();
  const box = $('#coLetters');
  if (box && box.dataset.sig !== sigOf(CO.mail && CO.mail.items)) { box.innerHTML = coLettersHtml(); box.dataset.sig = sigOf(CO.mail && CO.mail.items); }
  const forms = $('#coForms'); if (forms) forms.innerHTML = coFormsHtml();
}
let coPoll = 0;
async function openCompanies() {
  page('Компании', `<div id="coBody">${spinner('Смотрю, что делают агенты…')}</div>`, { cls: 'copage' });
  try { await coLoad(); } catch { CO.ov = null; }
  CO.more = false;
  coPaint(true);
  clearInterval(coPoll);
  // агент работает — раз в 4 с, тихо — раз в ~30 с; закрыли раздел — опрос стоп
  let tick = 0;
  coPoll = setInterval(async () => {
    if (!$('#coBody')) return clearInterval(coPoll);
    const busy = CO.ov && (CO.ov.running || (CO.mail && CO.mail.working));
    if (!busy && ++tick % 8) return;
    try { await coLoad(); } catch { return; }
    coRefresh();
  }, 4000);
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-co-fix],[data-co-more],[data-co-mute]');
  if (!t || !$('#coBody')) return;
  if (t.hasAttribute('data-co-more')) { CO.more = true; $('#coLetters').innerHTML = coLettersHtml(); return; }
  if (t.dataset.coMute) {
    if (!confirm('Больше не писать этой компании? Агент пропустит её во всех рассылках.')) return;
    t.disabled = true;
    try { await tgApi('contacts/bulk', { keys: [t.dataset.coMute], action: 'skip' }); toast('Почтальон больше не напишет этой компании'); t.remove(); } catch (err) { t.disabled = false; toast(err.message); }
    return;
  }
  const fix = t.dataset.coFix;
  if (fix === 'mail') { openMailFlow(); return; }
  close(); // резюме и «Анкета о себе» — в Настройках hh, из них агент и отвечает; поиск на сайтах — там же
  try { if (fix === 'profile') CJSettingsHub.openProfile(); else { show('set'); CJSettingsHub.openTab('hh'); } } catch { show('set'); }
});
// одна рассылка «всем»: агент пишет письма по резюме, дальше сам дописывает новые компании и отправляет в пределах лимита
ACT['co-start'] = async b => {
  if (!confirm('Начать рассылку? Агент напишет письма HR по вашему резюме и будет отправлять их сам — не больше дневного лимита.')) return;
  b.disabled = true;
  try {
    const c = await tgApi('campaigns', {});
    await tgApi('campaigns/' + encodeURIComponent(c.id) + '/prepare', {});
    toast('Почтальон сел писать письма');
    await coLoad(); coPaint(false);
  } catch (err) { b.disabled = false; toast(err.message); }
};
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
ACT.direct = () => openCompanies();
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
