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
const CO = { ov: null, forms: [], err: '', mail: null, sent: 150, sel: new Set(), open: new Set(), show: {}, lf: 'all', days: null, dayLim: 7, dmore: {} };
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
/* Сцена «Агенты за работой»: Почтальон и Планшет живут на одной ветке, как агенты в «Общении». Над каждым — пузырь
   «что делает сейчас», под ним — что сделал последним. Огонёк горит и конверты летят, только пока агент правда работает. */
const coOn = st => st[3];
function coDid(kind, m) {
  if (kind === 'mail') {
    const r = m && m.items.filter(x => x.status !== 'draft' && x.at).sort((a, b) => b.at.localeCompare(a.at))[0];
    return r ? [{ replied: 'Ответили', bounced: 'Вернулось', failed: 'Не ушло' }[r.status] || 'Отправил', r.company, r.at] : null;
  }
  const f = CO.forms.filter(x => x.at).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  return f ? [{ gone: 'Отправил анкету', need: 'Позвал вас', check: 'Заполнил', fail: 'Не смог', fill: 'Поставил в очередь' }[f.col] || 'Анкета', f.company || domainOf(f.link), f.at] : null;
}
function coAgent(kind, name, st, did, meter) {
  const [mood, line, sub, on] = st;
  const fly = on ? (kind === 'mail' ? [0, 1, 2].map(k => `<i class="co-env" style="--k:${k}">${CO_ENV}</i>`).join('') : CO_SHEET) : '';
  return `<div class="co-ag a-${kind}${on ? ' is-on' : ''}">
    <div class="co-say"><span class="co-who">${name}</span><b>${esc(line)}</b><small>${esc(sub)}</small>${on ? '<i class="co-typing" aria-hidden="true"><i></i><i></i><i></i></i>' : ''}</div>
    <div class="co-seat"><div class="co-actor">${coBuddy(kind, mood, name)}</div><div class="co-fly" aria-hidden="true">${fly}</div><span class="co-node" aria-hidden="true"><i></i></span></div>
    <div class="co-did">${did ? `<span>${esc(did[0])}</span> <b>${esc(did[1] || '')}</b> <time class="mono">${esc(fmtWhen(did[2]))}</time>` : '<span>пока ничего не делал</span>'}${meter}</div>
  </div>`;
}
function coStage(o, m) {
  const ms = mailState(m), fs = formState(o), t = m ? m.today : { sent: 0, limit: 0 };
  const on = [coOn(ms) && 'Почтальон', coOn(fs) && 'Планшет'].filter(Boolean);
  const btn = !m || !m.mail_ok ? `<button type="button" class="btn" data-act="mail">${ic('mail', 15)} Подключить почту</button>`
    : !m.started && !m.sending ? `<button type="button" class="btn" data-act="co-start">${ic('send', 15)} Начать рассылку</button>` : '';
  const dm = coDid('mail', m), df = coDid('form');
  const sig = [ms[1], ms[2], fs[1], fs[2], t.sent, dm && dm.join(), df && df.join(), o.running].join('|');
  return `<section class="co-stage" data-sig="${esc(sig)}">
    <div class="co-stage-h"><div class="grow"><span class="co-cap">АГЕНТЫ ЗА РАБОТОЙ</span><b>${on.length ? 'Работают: ' + on.join(' и ') : 'Агенты отдыхают'}</b>
      <button type="button" class="co-mode" data-act="form-mode">${ic('cog', 14)}<span>Анкеты: ${esc(formModeLabel())}</span></button></div>
      <div class="co-stage-act">${btn}<button type="button" class="btn red" data-act="form-run" ${o.running ? 'disabled' : ''}>${ic('play', 15)} ${o.running ? 'Работает…' : 'Запустить агента'}</button></div></div>
    <div class="co-home"><i class="co-branch" aria-hidden="true"></i>
      ${coAgent('mail', 'Почтальон', ms, dm, `<span class="co-m mono" title="писем сегодня">${t.sent}/${t.limit}</span>`)}
      ${coAgent('form', 'Планшет', fs, df, `<span class="co-m mono" title="анкет ушло">${coNum(o.flow.forms.gone || 0)} ушло</span>`)}
    </div>
  </section>`;
}
/* «Нужны вы»: значки с числами — только то, что правда ждёт человека. Пусто — спокойная строка. */
function coNeed(o, m) {
  const f = o.flow.forms, cnt = s => (m && m.counts && m.counts[s]) || 0;
  const tiles = o.ready.filter(r => !r.ok && r.key !== 'search').map(r => [r.key === 'mail' ? 'mail' : r.key === 'resume' ? 'doc' : 'paper', r.label, r.note, `data-co-fix="${r.key}"`, '!', 'r']);
  if (f.need) tiles.push(['paper', 'Анкеты ждут вас', 'форма просит то, что знаете только вы', 'data-co-go="st-forms"', f.need, 'r']);
  if (f.check) tiles.push(['paper', 'Проверьте анкеты', 'заполнены — посмотрите и отправьте', 'data-co-go="st-forms"', f.check, 'y']);
  if (m && m.waiting && !m.auto_send) tiles.push(['mail', 'Письма ждут вас', 'прочитайте и отправьте', 'data-co-go="st-draft"', m.waiting, 'y']);
  if (o.flow.letters.replied) tiles.push(['chat', 'Ответили HR', 'прочитайте и ответьте', 'data-co-go="st-log" data-co-lf="replied"', o.flow.letters.replied, 'b']);
  if (cnt('bounced')) tiles.push(['mail', 'Письма вернулись', 'адреса не существуют', 'data-co-go="st-log" data-co-lf="bad"', cnt('bounced'), '']);
  if (!tiles.length) return `<section class="co-need is-ok"><i class="co-ok" aria-hidden="true">✓</i><span><b>Вам ничего делать не нужно</b><small>агенты справляются сами — если что-то понадобится, оно появится здесь</small></span></section>`;
  return `<section class="co-need"><div class="co-sec-h"><b>Нужны вы</b><small>${plural(tiles.length, 'дело', 'дела', 'дел')}</small></div><div class="co-need-row">${tiles.map((x, i) =>
    `<button type="button" class="co-nt t-${x[5]}" ${x[3]} style="--i:${i}"><span class="co-nt-i">${ic(x[0], 18)}<b class="mono">${x[4]}</b></span><span class="co-nt-t"><b>${esc(x[1])}</b><small>${esc(x[2])}</small></span></button>`).join('')}</div></section>`;
}
/* «Почта»: вход и проверка ответов. Без проверки «ответили» навсегда ноль — поэтому она здесь, на виду. */
function coMailCard(o) {
  const r = o.ready.find(x => x.key === 'mail'), rp = o.replies || {};
  if (!r || !r.ok) return `<section class="co-mail is-off"><span class="co-mail-i">${ic('mail', 20)}</span><span class="grow"><b>Почта не подключена</b><small>Агент пишет HR с вашего Gmail и сам видит ответы. Нужен пароль приложения — покажем, где взять.</small></span>
    <button type="button" class="btn red" data-act="mail">Подключить</button></section>`;
  const st = rp.running ? '<span class="co-st b"><i class="co-dot"></i>Проверяю ящик…</span>'
    : rp.error ? `<span class="co-st r">${esc(rp.error.title || 'Проверка не удалась')}</span>`
    : rp.last_run ? `<span class="co-st g">ответы проверены ${esc(fmtWhen(rp.last_run))}</span>` : '<span class="co-st y">ответы ещё не проверялись</span>';
  return `<section class="co-mail"><span class="co-mail-i">${ic('mail', 20)}</span><span class="grow"><b>${esc(r.note)}</b><small>отправка и входящие · только чтение ящика</small></span>${st}
    <span class="co-mail-act"><button type="button" class="co-sw" role="switch" aria-checked="${!!rp.enabled}" data-co-hourly><i></i>раз в час</button>
    <button type="button" class="pill" data-co-check ${rp.running ? 'disabled' : ''}>${ic('refresh', 13)} Проверить сейчас</button><button type="button" class="lnk" data-act="mail">Сменить</button></span></section>`;
}
/* Письма и анкеты. Сверху — только то, что ждёт решения (кому написать, что готово к отправке, анкеты на сайтах);
   ниже — журнал «Что ушло» по дням: день свёрнут в одну строку, строка раскрывается на месте — видно, что именно
   ушло: текст письма или ответы, которые агент вписал в анкету. Анкеты из чатов hh ведёт «Общение» — их здесь нет. */
const coDayName = iso => iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : 'без даты';
const CO_STAGES = { write: ['Кому написать', 'search', 'агент нашёл HR — письма ещё нет'], draft: ['Готово к отправке', 'send', ''] };
function coLetterRows(stage) {
  const m = CO.mail;
  if (stage === 'write') return (m.to_write || []).map(t => ({ id: 'w:' + t.key, key: t.key, email: t.email, company: t.company, sub: t.email, tag: ['новая', 'b'] }));
  return m.items.filter(r => r.status === 'draft').map(r => ({ ...r, id: 'd:' + r.code, sub: r.subject || r.email, tag: ['черновик', 'y'] }));
}
// строка: галочка (если можно выбрать), шапка-кнопка, раскрытое содержимое — строится, только когда строка открыта
function coRow(r, body, pick) {
  const open = CO.open.has(r.id);
  return `<div class="co-row${open ? ' is-open' : ''}${CO.sel.has(r.id) ? ' is-sel' : ''}${pick ? '' : ' no-pick'}">
    ${pick ? `<input type="checkbox" class="co-pick" data-co-sel="${esc(r.id)}" ${CO.sel.has(r.id) ? 'checked' : ''} aria-label="Выбрать ${esc(r.company)}">` : ''}
    <button type="button" class="co-row-h" data-co-open="${esc(r.id)}" aria-expanded="${open}">${coLogo(r.company, r.domain != null ? r.domain : letterDomain(r.email || ''), 32)}
      <span class="grow"><b>${esc(r.company)}</b><small>${esc(r.sub)}</small></span>${r.time ? `<time class="mono">${esc(r.time)}</time>` : ''}${r.tag ? `<span class="co-st ${r.tag[1]}">${esc(r.tag[0])}</span>` : ''}<i class="co-chev" aria-hidden="true">›</i></button>
    ${open ? `<div class="co-row-b">${body()}</div>` : ''}</div>`;
}
function coStageHtml(stage) {
  const rows = coLetterRows(stage), m = CO.mail;
  if (!rows.length) return '';
  const [title, icon, sub0] = CO_STAGES[stage];
  const sub = stage === 'draft' ? (m.auto_send ? 'уйдут сами в пределах дневного лимита — или отправьте сейчас' : 'ждут вас: прочитайте и отправьте') : sub0;
  const shown = rows.slice(0, CO.show[stage] || 8), sel = rows.filter(r => CO.sel.has(r.id)).length, all = shown.every(r => CO.sel.has(r.id));
  const body = r => stage === 'write' ? '<p class="t2">Почтальон напишет письмо по вакансии и вашему резюме и сначала покажет его здесь, в «Готово к отправке».</p>'
    : `<b class="co-subj">${esc(r.subject || '')}</b><textarea class="field co-edit" rows="7" data-co-code="${esc(r.code)}" aria-label="Текст письма ${esc(r.company)}">${esc(r.text)}</textarea><small class="t3">кому: ${esc(r.email)} · правка сохраняется сама</small>`;
  return `<section class="co-stg" id="st-${stage}"><div class="co-stg-h">${ic(icon, 16)}<b>${title}</b><span class="mono">${coNum(stage === 'write' ? m.counts.to_write : rows.length)}</span><small>${esc(sub)}</small></div>
    ${shown.map(r => coRow(r, () => body(r), true)).join('')}
    ${rows.length > shown.length ? `<button type="button" class="lnk c co-more" data-co-more="${stage}">Показать ещё ${coNum(Math.min(20, rows.length - shown.length))}</button>` : ''}
    <div class="co-stg-f"><label class="co-all"><input type="checkbox" data-co-all="${stage}" ${all ? 'checked' : ''}> ${sel ? 'Выбрано: ' + sel : 'Выбрать видимые'}</label><span class="grow"></span>
      ${(stage === 'write' ? [['skip', 'Пропустить', ''], ['write', 'Написать выбранным', 'red']] : [['unsend', 'Не отправлять', ''], ['send', 'Отправить выбранные', 'red']])
        .map(([a, label, cls]) => `<button type="button" class="btn sm ${cls}" data-co-do="${stage}:${a}" ${sel ? '' : 'disabled'}>${label}${sel ? ' · ' + sel : ''}</button>`).join('')}</div></section>`;
}
// что агент вписал в анкету — вопрос и ответ
function coAnswers(f) {
  const a = Object.entries(f.answers || {});
  return a.length ? `<dl class="co-ans">${a.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(Array.isArray(v) ? v.join(', ') : String(v))}</dd>`).join('')}</dl>`
    : '<p class="t3">Ответов пока нет — агент ещё не заполнял эту анкету.</p>';
}
const coFormRow = f => ({ ...f, id: 'f:' + f.link, company: f.company || domainOf(f.link) || 'Анкета', domain: domainOf(f.link), sub: 'Анкета · ' + (f.title || domainOf(f.link)) });
const coFormName = k => k === 'fill' && !(CO.ov && CO.ov.running) ? 'В очереди' : CO_STATES[k][0]; // агент не запущен — анкеты просто ждут
function coFormsStage() {
  if (CO.err) return `<section class="co-stg" id="st-forms">${hint(esc(CO.err))}</section>`;
  const list = CO.forms.filter(f => f.col !== 'gone').sort((a, b) => CO_STATES[a.col][2] - CO_STATES[b.col][2] || String(b.at).localeCompare(String(a.at)));
  if (!list.length) return '';
  const body = f => `${f.note ? `<small class="t2">${esc(f.note)}</small>` : ''}${coAnswers(f)}<div class="co-form-act">
    ${['check', 'need', 'fail'].includes(f.col) ? `<button type="button" class="pill" data-act="form-open" data-l="${esc(f.link)}">${f.col === 'check' ? 'Открыть и отправить' : 'Открыть анкету'}</button>` : ''}
    <a class="lnk" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">Страница анкеты ↗</a></div>`;
  return `<section class="co-stg" id="st-forms"><div class="co-stg-h">${ic('paper', 16)}<b>Анкеты на сайтах</b><span class="mono">${list.length}</span><small>сначала те, что ждут вас; ушедшие — в журнале ниже</small></div>
    ${list.map(f => coRow({ ...coFormRow(f), time: fmtWhen(f.at), tag: [coFormName(f.col), CO_STATES[f.col][1]] }, () => body(f), false)).join('')}</section>`;
}
// журнал: письма (ушли, ответили, вернулись) и ушедшие анкеты — по дням, новые сверху
function coLogRows() {
  const L = CO.mail.items.filter(r => r.status !== 'draft').map(r => ({ ...r, kind: 'mail', id: 's:' + r.email, sub: 'Письмо · ' + (r.subject || r.email), f: r.status === 'sent' ? 'sent' : r.status === 'replied' ? 'replied' : 'bad',
    tag: r.status === 'sent' ? (r.follow_up ? ['напоминание готово', 'y'] : null) : LETTER_ST[r.status] }));
  const F = CO.forms.filter(f => f.col === 'gone').map(f => ({ ...coFormRow(f), kind: 'form', f: 'form', tag: ['анкета ушла', 'g'] }));
  return [...L, ...F].sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
function coLogBody(r) {
  if (r.kind === 'form') return `${coAnswers(r)}<div class="co-form-act"><a class="lnk" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Страница анкеты ↗</a></div>`;
  const bad = r.status === 'bounced' || r.status === 'failed';
  return `<small class="t2">кому: ${esc(r.email)}${r.reason ? ' · ' + esc(r.reason) : ''}</small>${r.subject ? `<b class="co-subj">${esc(r.subject)}</b>` : ''}<p>${esc(r.text) || 'Текст письма не сохранился.'}</p>
    <div class="co-form-act">${r.status === 'replied' ? `<a class="pill" href="https://mail.google.com/mail/u/0/#search/from%3A${encodeURIComponent(r.email)}" target="_blank" rel="noopener noreferrer">Открыть ответ в Gmail ↗</a>` : ''}
    ${r.follow_up ? `<button type="button" class="pill" data-co-remind="${esc(r.follow_up)}">Отправить напоминание</button>` : ''}
    ${bad && r.key ? `<button type="button" class="lnk danger" data-co-mute="${esc(r.key)}">Больше не писать этой компании</button>` : ''}</div>`;
}
const CO_LF = [['all', 'Все'], ['replied', 'Ответили'], ['bad', 'Вернулись и не ушли'], ['form', 'Анкеты']];
function coLogHtml() {
  const all = coLogRows(), rows = CO.lf === 'all' ? all : all.filter(r => r.f === CO.lf), m = CO.mail;
  const days = [];
  for (const r of rows) { const d = coDayName(r.at), last = days[days.length - 1]; if (last && last.d === d) last.rows.push(r); else days.push({ d, rows: [r] }); }
  if (!CO.days) CO.days = new Set(days.length ? [days[0].d] : []); // открыт только последний день
  const shown = days.slice(0, CO.dayLim), loaded = m.items.filter(r => r.status === 'sent').length;
  const more = days.length > shown.length || (CO.lf !== 'form' && loaded < m.counts.sent);
  const c = m.counts, gone = CO.forms.filter(f => f.col === 'gone').length; // числа — с сервера, а не только подгруженные строки
  const total = { all: c.sent + c.replied + c.bounced + c.failed + gone, replied: c.replied, bad: c.bounced + c.failed, form: gone };
  const chips = CO_LF.map(([k, label]) => [k, label, total[k]]).filter(c => c[0] === 'all' || c[2] || c[0] === CO.lf);
  const day = ({ d, rows: list }) => {
    const open = CO.days.has(d), n = k => list.filter(r => r.f === k).length, mails = list.filter(r => r.kind === 'mail').length;
    const lim = CO.dmore[d] || 20;
    const sum = [mails && plural(mails, 'письмо', 'письма', 'писем'), n('form') && plural(n('form'), 'анкета', 'анкеты', 'анкет')].filter(Boolean).join(' · ');
    const tags = (n('replied') ? `<span class="co-st b">ответили ${n('replied')}</span>` : '') + (n('bad') ? `<span class="co-st r">вернулось ${n('bad')}</span>` : '');
    return `<div class="co-day${open ? ' is-open' : ''}"><button type="button" class="co-day-h" data-co-day="${esc(d)}" aria-expanded="${open}"><b>${esc(d)}</b><span class="grow">${sum}</span>${tags}<i class="co-chev" aria-hidden="true">›</i></button>
      ${open ? list.slice(0, lim).map(r => coRow({ ...r, time: r.at ? new Date(r.at).toTimeString().slice(0, 5) : '' }, () => coLogBody(r), false)).join('')
        + (list.length > lim ? `<button type="button" class="lnk c co-more" data-co-dmore="${esc(d)}">Ещё ${coNum(Math.min(40, list.length - lim))} за этот день</button>` : '') : ''}</div>`;
  };
  return `<section class="co-stg" id="st-log"><div class="co-stg-h">${ic('clock', 16)}<b>Что ушло</b><span class="mono">${coNum(total.all)}</span><small>письма HR и анкеты на сайтах — по дням; нажмите на день, потом на строку</small></div>
    <div class="co-lf" role="group" aria-label="Что показать">${chips.map(([k, label, c]) => `<button type="button" class="co-lf-b${CO.lf === k ? ' on' : ''}" data-co-lf="${k}" aria-pressed="${CO.lf === k}">${label} <span class="mono">${coNum(c)}</span></button>`).join('')}</div>
    ${shown.length ? shown.map(day).join('') : '<p class="co-stg-e">Пока ничего не ушло.</p>'}
    ${more ? '<button type="button" class="lnk c co-more" data-co-more="log">Показать дни раньше</button>' : ''}</section>`;
}
function coLettersHtml() {
  const m = CO.mail;
  if (!m) return hint('Нет связи с приложением.');
  const gone = CO.forms.filter(f => f.col === 'gone').length;
  const n = { write: m.counts.to_write, draft: m.counts.draft, forms: CO.forms.length - gone, log: m.counts.sent + m.counts.replied + m.counts.bounced + m.counts.failed + gone };
  const pipe = [['write', 'Кому написать'], ['draft', 'Готово к отправке'], ['forms', 'Анкеты ждут'], ['log', 'Что ушло']];
  return `<div class="co-pipe">${pipe.map(([k, title]) => `<button type="button" class="co-pipe-s${n[k] ? '' : ' is-zero'}" data-co-go="st-${k}" ${n[k] ? '' : 'disabled'}><b class="mono">${coNum(n[k])}</b><span>${title}</span></button>`).join('<i class="co-pipe-a" aria-hidden="true">›</i>')}</div>
    ${coStageHtml('write')}${coStageHtml('draft')}${coFormsStage()}${coLogHtml()}`;
}
const CO_PART = { write: () => coStageHtml('write'), draft: () => coStageHtml('draft'), forms: coFormsStage, log: coLogHtml };
// одна часть — на месте: прокрутка не прыгает, раскрытые строки и галочки остаются
function coRepart(k) {
  const el = $('#st-' + k), html = CO.mail && CO_PART[k] ? CO_PART[k]() : '';
  if (!el || !html) return coRepaint();
  el.outerHTML = html;
  const box = $('#coLetters'); if (box) box.dataset.sig = coLettersHtml();
}
const coRepaint = () => { const box = $('#coLetters'); if (box) { box.innerHTML = coLettersHtml(); box.dataset.sig = box.innerHTML; } };
async function coLoad() {
  const [o, f, m] = await Promise.all([
    fetch('/api/companies/overview').then(r => r.ok ? r.json() : Promise.reject(new Error('Сервер не ответил'))),
    formsApi().catch(e => ({ err: e.message })),
    fetch('/api/companies/letters?sent=' + CO.sent).then(r => r.ok ? r.json() : null).catch(() => null)]);
  CO.ov = o; CO.mail = m;
  if (f.err) { CO.err = f.err; return; }
  CO.err = '';
  Object.assign(ST, { ...f.settings, form_conf: String(f.settings.form_conf) });
  CO.forms = f.items.filter(x => x.source !== 'chat').map(x => ({ ...x, col: x.state === 'queued' ? 'fill' : CO_STATES[x.state] ? x.state : 'fail' }));
}
const coSec = (title, sub, body, id) => `<section class="co-sec"><div class="co-sec-h"><b>${title}</b><small>${sub}</small></div><div id="${id}" class="co-board">${body}</div></section>`;
function coPaint(first) {
  const b = $('#coBody'); if (!b) return;
  if (!CO.ov) { b.innerHTML = hint('Нет связи с приложением — запустите CrossJob и откройте раздел снова.'); return; }
  b.innerHTML = `<div class="co${first ? ' co-in' : ''}">${coStage(CO.ov, CO.mail)}<div id="coNeed">${coNeed(CO.ov, CO.mail)}</div><div id="coMail">${coMailCard(CO.ov)}</div>
    ${coSec('Письма и анкеты', 'сверху — что ждёт решения, ниже — что ушло', coLettersHtml(), 'coLetters')}</div>`;
  if (first) setTimeout(() => { const c = $('#coBody .co'); if (c) c.classList.remove('co-in'); }, 1200); // вход — один раз
}
// обновить на месте: каждый блок — только если в нём правда что-то поменялось; пока вы правите письмо — не трогаем
function coRefresh() {
  const stage = $('.co-stage'); if (!stage || !CO.ov) return coPaint(false);
  const next = coStage(CO.ov, CO.mail), sig = (next.match(/data-sig="([^"]*)"/) || [])[1];
  if (sig !== stage.dataset.sig) stage.outerHTML = next;
  const put = (id, html) => { const box = $('#' + id); if (box && box.dataset.sig !== html && !box.contains(document.activeElement)) { box.innerHTML = html; box.dataset.sig = html; } };
  put('coNeed', coNeed(CO.ov, CO.mail)); put('coMail', coMailCard(CO.ov)); put('coLetters', coLettersHtml());
}
/* «Компании» — своя вкладка, как «Общение»: не шторка поверх, поэтому переключение вкладок ничего не ломает.
   Вернулись на вкладку — сразу видно прошлое, а свежее подтягивается тихо. */
let coPoll = 0;
async function openCompanies() {
  const s = $('#co'); if (!s) return;
  if (!$('#coBody')) s.innerHTML = `<div class="wrap co-wrap"><header class="co-top"><h1>Компании</h1></header><div id="coBody">${spinner('Смотрю, что делают агенты…')}</div></div>`;
  const first = !CO.ov;
  CO.sel = new Set();
  if (!first) coPaint(false);
  try { await coLoad(); } catch { /* нет связи — покажем, что есть */ }
  if (cur !== 'co') return; // ушли, пока грузилось
  first ? coPaint(true) : coRefresh();
  clearInterval(coPoll);
  // агент работает — раз в 4 с, тихо — раз в ~30 с; ушли с вкладки — опрос стоп
  let tick = 0;
  coPoll = setInterval(async () => {
    if (cur !== 'co') return clearInterval(coPoll);
    const busy = CO.ov && (CO.ov.running || (CO.ov.replies && CO.ov.replies.running) || (CO.mail && CO.mail.working));
    if (!busy && ++tick % 8) return;
    try { await coLoad(); } catch { return; }
    if (cur === 'co') coRefresh();
  }, 4000);
}
// действие над выбранными в этапе: по одному, с отчётом; упёрлись в лимит или ошибку — стоп
async function coBulk(stage, act, btn) {
  const rows = coLetterRows(stage).filter(r => CO.sel.has(r.id));
  if (!rows.length) return;
  const n = plural(rows.length, 'компании', 'компаниям', 'компаниям');
  const ask = { write: `Почтальон напишет письма ${n} по вашему резюме. Сначала они появятся в «Готово к отправке» — сами не уйдут.`, skip: `Пропустить ${n}? Агент не будет им писать.`,
    send: `Отправить ${plural(rows.length, 'письмо', 'письма', 'писем')} с вашей почты? Это настоящая отправка HR.`, unsend: `Убрать ${plural(rows.length, 'черновик', 'черновика', 'черновиков')}? Эти компании выпадут из рассылки.` }[act];
  if (!confirm(ask)) return;
  btn.disabled = true;
  let ok = 0;
  try {
    if (act === 'write') { const c = await tgApi('campaigns', { keys: rows.map(r => r.key) }); await tgApi('campaigns/' + encodeURIComponent(c.id) + '/prepare', {}); ok = rows.length; toast('Почтальон сел писать письма — они появятся в «Готово к отправке»'); }
    else if (act === 'skip') { await tgApi('contacts/bulk', { keys: rows.map(r => r.key), action: 'skip' }); ok = rows.length; toast(`Агент больше не напишет: ${ok}`); }
    else {
      for (const r of rows) {
        const ta = $(`#coLetters [data-co-code="${CSS.escape(r.code || '')}"]`);
        if (act === 'send') await tgApi('hr-drafts/' + encodeURIComponent(r.code) + '/send', { text: ta ? ta.value : '' });
        else await tgApi('hr-drafts/' + encodeURIComponent(r.code) + '/skip', {});
        ok++;
      }
      toast((act === 'send' ? 'Ушло писем: ' : 'Убрано черновиков: ') + ok);
    }
  } catch (err) { toast((ok ? `Готово ${ok} из ${rows.length}. ` : '') + err.message); }
  rows.forEach(r => CO.sel.delete(r.id));
  try { await coLoad(); } catch { /* покажем, что есть */ }
  coRefresh(); coRepaint();
}
document.addEventListener('change', e => {
  const t = e.target; if (!t.closest || !t.closest('#coLetters')) return;
  const stg = t.closest('.co-stg'), stage = stg && stg.id.slice(3);
  if (t.dataset.coSel) t.checked ? CO.sel.add(t.dataset.coSel) : CO.sel.delete(t.dataset.coSel);
  else if (t.dataset.coAll) coLetterRows(t.dataset.coAll).slice(0, CO.show[t.dataset.coAll] || 8).forEach(r => t.checked ? CO.sel.add(r.id) : CO.sel.delete(r.id));
  else return;
  coRepart(stage);
});
// правка черновика — сохраняется, когда вы уходите из поля
document.addEventListener('focusout', async e => {
  const t = e.target; if (!t.dataset || !t.dataset.coCode) return;
  const r = CO.mail && CO.mail.items.find(x => x.code === t.dataset.coCode);
  if (!r || r.text === t.value || !t.value.trim()) return;
  try { await fetch('/api/hr-drafts/' + encodeURIComponent(t.dataset.coCode), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t.value }) }).then(x => x.ok || Promise.reject(new Error('Не сохранилось'))); r.text = t.value; saved(); }
  catch (err) { toast(err.message); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-co-fix],[data-co-mute],[data-co-open],[data-co-go],[data-co-lf],[data-co-day],[data-co-do],[data-co-more],[data-co-dmore],[data-co-remind],[data-co-check],[data-co-hourly]');
  if (!t || !$('#coBody') || !t.closest('#co')) return;
  const part = () => (t.closest('.co-stg') || { id: 'st-log' }).id.slice(3);
  if (t.dataset.coOpen) { const id = t.dataset.coOpen; CO.open.has(id) ? CO.open.delete(id) : CO.open.add(id); coRepart(part()); return; }
  if (t.dataset.coDay) { const d = t.dataset.coDay; CO.days.has(d) ? CO.days.delete(d) : CO.days.add(d); coRepart('log'); return; }
  if (t.dataset.coLf) { CO.lf = t.dataset.coLf; CO.days = null; coRepart('log'); }
  if (t.dataset.coGo) { const el = $('#' + t.dataset.coGo); if (el) el.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'start' }); return; }
  if (t.dataset.coLf) return;
  if (t.dataset.coDo) { const [stage, act] = t.dataset.coDo.split(':'); coBulk(stage, act, t); return; }
  if (t.dataset.coDmore) { const d = t.dataset.coDmore; CO.dmore[d] = (CO.dmore[d] || 20) + 40; coRepart('log'); return; }
  if (t.dataset.coMore) {
    const st = t.dataset.coMore; t.disabled = true;
    if (st !== 'log') { CO.show[st] = (CO.show[st] || 8) + 20; coRepart(st); return; }
    CO.dayLim += 7;
    if (CO.mail.items.filter(r => r.status === 'sent').length < CO.mail.counts.sent) { CO.sent += 150; try { await coLoad(); } catch { /* покажем, что есть */ } }
    coRepart('log'); return;
  }
  if (t.dataset.coRemind) {
    if (!confirm('Отправить напоминание в той же ветке письма? Это настоящая отправка HR.')) return;
    t.disabled = true;
    try { await tgApi('hr-drafts/' + encodeURIComponent(t.dataset.coRemind) + '/send', {}); toast('Напоминание ушло'); await coLoad(); coRefresh(); } catch (err) { t.disabled = false; toast(err.message); }
    return;
  }
  if (t.hasAttribute('data-co-check')) {
    t.disabled = true;
    try { const r = await tgApi('mail/replies/check', {}); toast(r.started ? 'Почтальон проверяет ящик — кто ответил, что вернулось' : 'Ящик уже проверяется'); CO.ov.replies = r; $('#coMail').innerHTML = coMailCard(CO.ov); } catch (err) { t.disabled = false; toast(err.message); }
    return;
  }
  if (t.hasAttribute('data-co-hourly')) {
    const v = t.getAttribute('aria-checked') !== 'true';
    t.setAttribute('aria-checked', v);
    try { await tgApi('settings', { source: 'check_email_replies', schedule_enabled: v, interval_hours: 1 }); CO.ov.replies.enabled = v; toast(v ? 'Почтальон будет проверять ответы раз в час' : 'Проверка раз в час выключена'); }
    catch (err) { t.setAttribute('aria-checked', !v); toast(err.message); }
    return;
  }
  if (t.dataset.coMute) {
    if (!confirm('Больше не писать этой компании? Агент пропустит её во всех рассылках.')) return;
    t.disabled = true;
    try { await tgApi('contacts/bulk', { keys: [t.dataset.coMute], action: 'skip' }); toast('Почтальон больше не напишет этой компании'); t.remove(); } catch (err) { t.disabled = false; toast(err.message); }
    return;
  }
  const fix = t.dataset.coFix;
  if (fix === 'mail') { openMailFlow(); return; }
  // резюме и «Анкета о себе» — в Настройках hh, из них агент и отвечает; поиск на сайтах — там же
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
ONSHOW.co = openCompanies;
ACT.forms = ACT.companies = ACT.direct = () => show('co');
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
