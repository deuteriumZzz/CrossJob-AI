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
const coKase = mood => (window.CJAppsHub && CJAppsHub.kase) ? CJAppsHub.kase(mood, 'Кейс') : '';
const coChatKey = id => (/^\d+$/.test(String(id)) ? 'headhunter:' : 'telegram:') + id;
const coNum = n => Number(n || 0).toLocaleString('ru-RU');

function coHero(o) {
  const f = o.flow.forms, waiting = (f.need || 0) + (f.check || 0);
  const mood = o.running ? 'pen' : waiting ? 'oops' : 'idle';
  const line = o.running ? 'Заполняет анкеты прямо сейчас' : waiting ? `Ждёт вас: ${waiting} ${waiting === 1 ? 'анкета' : waiting < 5 ? 'анкеты' : 'анкет'}` : 'На месте — ищет вакансии на сайтах компаний по расписанию';
  return `<section class="co-hero"><span class="co-kase">${coKase(mood)}</span><div class="grow"><span class="co-cap">АГЕНТ НА САЙТАХ КОМПАНИЙ</span><b>${esc(line)}</b>
    <button type="button" class="co-mode" data-act="form-mode">${ic('cog', 14)}<span>Отправка: ${esc(formModeLabel())}</span></button></div>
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
  if (CO.tab === 'letters') return `<div class="stack">${dPart('letters', 'Письма на проверку', true)}${dPart('mass', 'Рассылка HR', true)}${dPart('mail', 'Почта Gmail')}</div>`;
  if (CO.tab === 'base') return `<div class="stack">${dPart('sources', 'Где агент ищет', true)}${dPart('contacts', 'База компаний и контактов', true)}${dPart('import', 'Загрузить свой список')}</div>`;
  return `<div id="coForms">${coFormsHtml()}</div>`;
}
function coFillTab() {
  if (CO.tab === 'letters') { dLetters(); dCampaigns(); dMail(); }
  if (CO.tab === 'base') { dSources(); dContacts(); dImport(); }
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
  b.innerHTML = `<div class="co${first ? ' co-in' : ''}">${coHero(CO.ov)}${coReady(CO.ov)}${coFlow(CO.ov)}${coTabs()}<div class="co-pane" id="coPane">${coTabHtml()}</div></div>`;
  coFillTab();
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
  // почта — шаги подключения появятся в P3; пока — поля почты во вкладке «Письма HR»
  if (fix === 'mail') { CO.tab = 'letters'; coPaint(false); const m = $('[data-part="mail"]'); if (m) { m.open = true; m.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return; }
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
