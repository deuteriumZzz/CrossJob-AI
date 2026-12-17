'use strict';
/* Анкеты: доска из пяти колонок и шторка «Когда отправлять анкеты». Данные и режим — /api/forms. */
Object.assign(ST, { form_mode: 'me', form_conf: '80', form_unknown: true, form_notify: true }); // настоящие — с сервера

const FORM_COLS = [
  ['fill', 'Агент заполняет'], ['check', 'Проверьте'], ['need', 'Нужны вы'], ['gone', 'Ушли'], ['fail', 'Не смог'],
];
// [колонка, компания, домен, вакансия, время, статус-строка, кнопка]
const FORM_DEMO = [
  ['need', 'Газпром Нефть', 'gazprom-neft.ru', 'Senior Go-разработчик backend', '18:05', ['r', 'Сайт просит войти — пройдите сами'], 'Открыть анкету'],
  ['need', 'Глушков', 'glushkov.ru', 'Backend-разработчик (Python/FastAPI)', '17 ноя', ['r', 'Сайт не подтвердил отправку'], 'Открыть анкету'],
  ['need', 'VK', 'vk.company', 'Frontend-разработчик', '15 ноя', ['r', 'Сайт просит капчу — пройдите сами'], 'Открыть анкету'],
  ['need', 'Авито', 'avito.ru', 'Руководитель юнита LLM', '18 ноя', ['r', 'Проверьте, ушла ли анкета'], 'Ушла или нет?'],
  ['gone', 'СБЕР', 'sber.ru', 'Fullstack Software engineer (Python)', '12:26', ['g', 'Агент отправил сам']],
  ['gone', 'СБЕР', 'sber.ru', 'Fullstack Java/Kotlin разработчик', '12:25', ['g', 'Агент отправил сам']],
  ['gone', 'Karta.io', 'karta.io', 'Backend Engineer (Python / Django)', '12:12', ['g', 'Вы проверили и отправили']],
  ['gone', 'Авито', 'avito.ru', 'Старший бэкенд-разработчик', '18:39', ['g', 'Агент отправил сам']],
  ['fail', 'Ozon', 'ozon.ru', 'Ведущий разработчик, Платформа AI-автоматизации', '10 ноя', ['', 'сами']],
  ['fail', 'Ozon', 'ozon.ru', 'Frontend-разработчик, Электронный документооборот', '10 ноя', ['', 'сами']],
  ['fail', 'Ozon', 'ozon.ru', 'Продуктовый аналитик, Группа аналитики', '10 ноя', ['', 'сами']],
];


const FORM_MODES = [['me', 'Только после меня', 'Заполню и подожду: вы смотрите ответы, правите и отправляете сами.'],
  ['sure', 'Сам, если уверен', 'Уверенные анкеты уходят сразу, остальные — вам на проверку.', 'СОВЕТУЕМ'],
  ['agent', 'Всегда сам', 'Отправлю всё, что смог заполнить. Вам — только то, что без вас не пройти.']];
const formModeLabel = () => ST.form_mode === 'me' ? 'Только после меня' : ST.form_mode === 'agent' ? 'Всегда сам' : `Сам, если уверен от ${ST.form_conf}%`;

function formCard(f) {
  const [, c, dom, t, time, st, btn, id] = f; // id — ссылка на анкету
  return `<div class="fk"><div class="fk-h">${coLogo(c, dom)}<div class="grow"><b>${esc(c)}</b><small>${esc(t)}</small></div><span class="mono t3">${time}</span></div>${st[0] ? `<div class="fk-s ${st[0]}">${esc(st[1])}</div>` : `<span class="fk-pill">${esc(st[1])}</span>`}${btn ? `<button type="button" class="btn w sm" data-act="form-open" data-l="${esc(id || '')}">${btn}</button>` : ''}</div>`;
}
// Живые анкеты: /api/forms — очередь агента (src/direct/forms_agent.py) и состояние каждой анкеты.
let FORM_LIVE = null, FORM_RUN = false;
const fmtWhen = iso => { if (!iso) return ''; const d = new Date(iso); return Date.now() - d < 864e5 ? d.toTimeString().slice(0, 5) : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }); };
const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const FORM_BTN = { check: 'Открыть и отправить', need: 'Открыть анкету' };
const formsApi = async (path = '', body) => {
  const r = await fetch('/api/forms' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || 'Сервер не ответил');
  return d;
};
function takeForms(d) {
  Object.assign(ST, { ...d.settings, form_conf: String(d.settings.form_conf) });
  FORM_RUN = d.running;
  FORM_LIVE = d.items.map(f => {
    const col = f.state === 'queued' ? 'fill' : f.state;
    const tone = col === 'need' ? 'r' : col === 'gone' ? 'g' : '';
    return [col, f.company || '—', domainOf(f.link), f.title || '', fmtWhen(f.at), [tone, f.note || ''], FORM_BTN[col], f.link];
  });
}
async function loadForms() {
  try { takeForms(await formsApi()); } catch { FORM_LIVE = null; }
}
const formRows = () => FORM_LIVE || FORM_DEMO;
function formsBoard() {
  const cnt = k => formRows().filter(f => f[0] === k).length;
  const run = FORM_LIVE ? `<button type="button" class="btn sm red" data-act="form-run" ${FORM_RUN ? 'disabled' : ''}>${ic('play', 15)} ${FORM_RUN ? 'Агент работает…' : 'Запустить агента'}</button>` : '';
  return `<div class="fb-top"><span class="fb-chip"><b class="r">${cnt('need') + cnt('check')}</b> ждут вас</span><span class="fb-chip"><b class="g">${cnt('gone')}</b> ушли</span>${FORM_LIVE ? '' : '<span class="fb-chip"><b>36</b><i>/50</i> за сутки</span>'}${run}<button type="button" class="fb-mode" data-act="form-mode">${ic('spark', 15)}<span>${formModeLabel()}</span>${ic('right', 14)}</button></div>
  <div class="fb-cols">${FORM_COLS.map(([k, n]) => { const rows = formRows().filter(f => f[0] === k); return `<section class="fb-col"><h3>${n} <i class="mono">${rows.length}</i></h3>${rows.map(formCard).join('') || `<p class="fb-empty">${k === 'fill' ? 'Сейчас ничего' : 'Новых нет'}</p>`}</section>`; }).join('')}</div>
  ${FORM_LIVE && !FORM_LIVE.length ? hint('Анкеты появятся, когда «Сайты компаний» найдут вакансии с формой на Greenhouse или Lever.') : ''}`;
}
function paintForms() {
  const b = $('#fbody'); if (!b) return;
  b.innerHTML = (FORM_LIVE ? '' : `<div class="soon">${ic('lock', 14)} Нет связи с сервером — показан пример (данные демо)</div>`) + formsBoard();
}
let formPoll = 0;
async function openFormsBoard() {
  page('Анкеты', `<div id="fbody">${spinner('Загружаю анкеты…')}</div>`, { cls: 'fbpage' });
  await loadForms(); paintForms();
  clearInterval(formPoll);
  // пока агент работает, доска обновляется сама; закрыли доску — опрос стоп
  formPoll = setInterval(async () => {
    if (!$('#fbody')) return clearInterval(formPoll);
    if (FORM_RUN) { await loadForms(); paintForms(); }
  }, 4000);
}
ACT['form-run'] = async () => {
  try { takeForms(await formsApi('/run', {})); paintForms(); toast('Агент начал заполнять анкеты'); } catch (e) { toast(e.message); }
};
ACT['form-open'] = async b => {
  const link = b.dataset.l;
  if (!link) return toast('Откроется сайт работодателя');
  b.disabled = true;
  try {
    await formsApi('/open', { link });
    toast('Анкета открыта в окне Chrome и заполнена, что получилось');
    // после отправки руками — спросить, ушла ли анкета
    b.outerHTML = `<div class="fk-ask"><span class="sm t2">Отправили? Ушла?</span><button type="button" class="pill" data-act="form-mark" data-l="${esc(link)}" data-v="gone">Ушла</button><button type="button" class="pill" data-act="form-mark" data-l="${esc(link)}" data-v="">Нет</button></div>`;
  } catch (e) { b.disabled = false; toast(e.message); }
};
ACT['form-mark'] = async b => {
  try { takeForms(await formsApi('/mark', { link: b.dataset.l, state: b.dataset.v })); paintForms(); } catch (e) { toast(e.message); }
};
ACT.forms = openFormsBoard;
ACT['form-mode'] = () => {
  sheet('Когда отправлять анкеты', `<p class="hint">Агент заполняет анкеты работодателей по вашему резюме. Решите, когда он жмёт «Отправить» сам.</p>
    ${radio('form_mode', FORM_MODES)}
    <div class="fm-conf" ${ST.form_mode === 'sure' ? '' : 'hidden'}><span class="cap">УВЕРЕННОСТЬ ИИ ОТ</span>${seg('form_conf', [['80', '80%'], ['90', '90%'], ['95', '95%']])}<p class="hint">Порог действует и на анкеты, что уже ждут: подходящие можно отправить одной кнопкой во вкладке «Проверить».</p></div>
    ${cap('ДОПОЛНИТЕЛЬНО')}<div class="card">${tgRow('form_unknown', 'Незнакомые сайты — тоже сам', 'Новый сайт агент разбирает сам. Выключено — первую анкету на нём он показывает вам.')}${tgRow('form_notify', 'Сообщать', 'когда анкета ушла или ждёт вас')}</div>`, { sub: 'Сам / по уверенности / всегда' });
};
// Режим хранится в конфиге (direct.form_*): после щелчка ST уже обновлён — отправляем.
document.addEventListener('click', e => {
  if (!e.target.closest('[data-k="form_mode"],[data-k="form_conf"],[data-k="form_unknown"],[data-k="form_notify"]')) return;
  setTimeout(async () => {
    const m = $('.fb-mode span'); if (m) m.textContent = formModeLabel();
    const c = $('.fm-conf'); if (c) c.hidden = ST.form_mode !== 'sure';
    if (!FORM_LIVE) return; // демо — без сервера
    try { await formsApi('/settings', { form_mode: ST.form_mode, form_conf: +ST.form_conf, form_unknown: !!ST.form_unknown, form_notify: !!ST.form_notify }); saved(); } catch (err) { toast(err.message); }
  }, 0);
});
