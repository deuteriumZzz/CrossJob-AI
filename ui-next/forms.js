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
const CO = { ov: null, forms: [], err: '', mail: null, sent: 60, sel: new Set(), open: new Set(), show: {} };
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
  if (f.need) tiles.push(['paper', 'Анкеты ждут вас', 'форма просит то, что знаете только вы', 'data-co-go="st-f-need"', f.need, 'r']);
  if (f.check) tiles.push(['paper', 'Проверьте анкеты', 'заполнены — посмотрите и отправьте', 'data-co-go="st-f-check"', f.check, 'y']);
  if (m && m.waiting && !m.auto_send) tiles.push(['mail', 'Письма ждут вас', 'прочитайте и отправьте', 'data-co-go="st-draft"', m.waiting, 'y']);
  if (o.flow.letters.replied) tiles.push(['chat', 'Ответили HR', 'прочитайте и ответьте', 'data-co-go="st-done"', o.flow.letters.replied, 'b']);
  if (cnt('bounced')) tiles.push(['mail', 'Письма вернулись', 'адреса не существуют', 'data-co-go="st-done"', cnt('bounced'), '']);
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
/* Отправленное — доска значков по дням: логотип и метка статуса. Нажали — письмо раскрывается тут же, без шторки. */
/* Письма и анкеты — по этапам: вверху этапы с числами, ниже на каждый этап список. Строка раскрывается на месте
   (письмо целиком, черновик можно править), галочки — чтобы сделать одно действие сразу для нескольких. */
const coDays = iso => iso ? Math.max(0, Math.floor((Date.now() - new Date(iso)) / 864e5)) : 0;
const LETTER_STAGES = [
  ['write', 'Кому написать', 'search', 'агент нашёл HR — письма ещё нет'],
  ['draft', 'Готово к отправке', 'send', ''],
  ['sent', 'Ушло — ждём ответа', 'clock', 'сначала те, кому готово напоминание, потом кто молчит дольше'],
  ['done', 'Ответили и вернулись', 'chat', 'ответы — в почте, на возвраты нужен другой адрес'],
];
function coLetterRows(stage) {
  const m = CO.mail;
  if (stage === 'write') return (m.to_write || []).map(t => ({ id: 'w:' + t.key, key: t.key, email: t.email, company: t.company, tag: ['новая', 'b'], sub: t.email }));
  return m.items.filter(r => stage === 'done' ? ['replied', 'bounced', 'failed'].includes(r.status) : r.status === stage).map(r => {
    const d = coDays(r.at);
    const tag = stage === 'draft' ? ['черновик', 'y'] : stage === 'sent' ? (r.follow_up ? ['напоминание готово', 'y'] : [d >= 7 ? `молчат ${d} дн.` : d ? `${d} дн.` : 'сегодня', d >= 7 ? 'r' : '']) : LETTER_ST[r.status];
    return { ...r, id: (stage === 'draft' ? 'd:' + r.code : 's:' + r.email), tag, sub: (r.subject || r.email) + (r.at ? ' · ' + fmtWhen(r.at) : '') };
  });
}
function coRowHtml(stage, r, pick) {
  const open = CO.open.has(r.id);
  const body = stage === 'write' ? `<p class="t2">Почтальон напишет письмо по вакансии и вашему резюме — сначала покажет его здесь, в «Готово к отправке».</p>`
    : stage === 'draft' ? `<textarea class="field co-edit" rows="7" data-co-code="${esc(r.code)}" aria-label="Текст письма ${esc(r.company)}">${esc(r.text)}</textarea><small class="t3">правка сохраняется сама</small>`
    : `${r.reason ? `<small class="t2">${esc(r.reason)}</small>` : ''}<p>${esc(r.text) || 'Текст письма не сохранился.'}</p>
      <div class="co-form-act">${r.status === 'replied' ? `<a class="pill" href="https://mail.google.com/mail/u/0/#search/from%3A${encodeURIComponent(r.email)}" target="_blank" rel="noopener noreferrer">Открыть ответ в Gmail ↗</a>` : ''}
      ${r.key ? `<button type="button" class="lnk danger" data-co-mute="${esc(r.key)}">Больше не писать этой компании</button>` : ''}</div>`;
  return `<div class="co-row${open ? ' is-open' : ''}${CO.sel.has(r.id) ? ' is-sel' : ''}">
    ${pick ? `<input type="checkbox" class="co-pick" data-co-sel="${esc(r.id)}" ${CO.sel.has(r.id) ? 'checked' : ''} aria-label="Выбрать ${esc(r.company)}">` : '<span></span>'}
    <button type="button" class="co-row-h" data-co-open="${esc(r.id)}" aria-expanded="${open}">${coLogo(r.company, letterDomain(r.email || ''), 32)}
      <span class="grow"><b>${esc(r.company)}</b><small>${esc(r.sub)}</small></span>${r.tag && r.tag[0] ? `<span class="co-st ${r.tag[1]}">${esc(r.tag[0])}</span>` : ''}<i class="co-chev" aria-hidden="true">›</i></button>
    ${open ? `<div class="co-row-b">${body}</div>` : ''}</div>`;
}
const STAGE_ACTS = {
  write: [['skip', 'Пропустить', ''], ['write', 'Написать выбранным', 'red']],
  draft: [['unsend', 'Не отправлять', ''], ['send', 'Отправить выбранные', 'red']],
  sent: [['remind', 'Напомнить выбранным', 'red']],
  done: [['mute', 'Больше не писать выбранным', '']],
};
function coStageHtml(stage, rows) {
  const [, title, icon, sub0] = LETTER_STAGES.find(s => s[0] === stage), m = CO.mail;
  const sub = stage === 'draft' ? (m.auto_send ? 'уйдут сами в пределах дневного лимита — или отправьте сейчас' : 'ждут вас: прочитайте и отправьте') : sub0;
  const total = stage === 'sent' ? m.counts.sent : stage === 'write' ? m.counts.to_write : rows.length;
  const sel = rows.filter(r => CO.sel.has(r.id)).length, all = rows.length && rows.slice(0, CO.show[stage] || 8).every(r => CO.sel.has(r.id));
  const shown = rows.slice(0, CO.show[stage] || 8), more = total - shown.length;
  const empty = { write: 'Новых компаний нет — Почтальон проверяет базу раз в 5 минут.', draft: 'Черновиков нет.', sent: 'Пока ничего не ушло.', done: 'Пока пусто — ответы и возвраты появятся после проверки ящика.' }[stage];
  return `<section class="co-stg" id="st-${stage}"><div class="co-stg-h">${ic(icon, 16)}<b>${title}</b><span class="mono">${coNum(total)}</span><small>${esc(sub)}</small></div>
    ${rows.length ? shown.map(r => coRowHtml(stage, r, true)).join('') : `<p class="co-stg-e">${empty}</p>`}
    ${more > 0 ? `<button type="button" class="lnk c co-more" data-co-more="${stage}">Показать ещё ${coNum(Math.min(20, more))} · всего ${coNum(total)}</button>` : ''}
    ${rows.length ? `<div class="co-stg-f"><label class="co-all"><input type="checkbox" data-co-all="${stage}" ${all ? 'checked' : ''}> ${sel ? 'Выбрано: ' + sel : 'Выбрать видимые'}</label><span class="grow"></span>
      ${STAGE_ACTS[stage].map(([a, label, cls]) => `<button type="button" class="btn sm ${cls}" data-co-do="${stage}:${a}" ${sel ? '' : 'disabled'}>${label}${sel ? ' · ' + sel : ''}</button>`).join('')}</div>` : ''}</section>`;
}
function coLettersHtml() {
  const m = CO.mail;
  if (!m) return hint('Нет связи с приложением.');
  const rows = Object.fromEntries(LETTER_STAGES.map(s => [s[0], coLetterRows(s[0])]));
  const n = { write: m.counts.to_write, draft: m.counts.draft, sent: m.counts.sent, done: m.counts.replied + m.counts.bounced + m.counts.failed };
  return `<div class="co-pipe">${LETTER_STAGES.map(([k, title]) => `<button type="button" class="co-pipe-s${n[k] ? '' : ' is-zero'}" data-co-go="st-${k}"><b class="mono">${coNum(n[k])}</b><span>${title}</span></button>`).join('<i class="co-pipe-a" aria-hidden="true">›</i>')}</div>
    ${LETTER_STAGES.map(([k]) => coStageHtml(k, rows[k])).join('')}`;
}
function coFormsHtml() {
  if (CO.err) return hint(esc(CO.err));
  if (!CO.forms.length) return `<div class="co-empty">${coKase('idle')}<b>Анкет пока нет</b><p>Они появятся, когда агент найдёт вакансию с формой на сайте компании или работодатель пришлёт форму в чат.</p></div>`;
  const name = k => k === 'fill' && !(CO.ov && CO.ov.running) ? 'В очереди' : CO_STATES[k][0]; // агент не запущен — анкеты просто ждут
  const subs = { need: 'форма просит то, что знаете только вы', check: 'заполнено — посмотрите и отправьте', fill: 'агент заполнит, когда вы его запустите', gone: 'отправлены', fail: 'агент не справился — можно заполнить самим' };
  return Object.keys(CO_STATES).map(k => {
    const list = CO.forms.filter(f => (CO_STATES[f.col] ? f.col : 'fail') === k).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (!list.length) return '';
    return `<section class="co-stg" id="st-f-${k}"><div class="co-stg-h">${ic('paper', 16)}<b>${esc(name(k))}</b><span class="mono">${list.length}</span><small>${esc(subs[k])}</small></div>${list.map(f => {
      const id = 'f:' + f.link, open = CO.open.has(id), tone = (CO_STATES[f.col] || CO_STATES.fail)[1];
      const act = f.col === 'check' || f.col === 'need' ? `<button type="button" class="pill" data-act="form-open" data-l="${esc(f.link)}">${f.col === 'check' ? 'Открыть и отправить' : 'Открыть анкету'}</button>` : '';
      const chat = f.source === 'chat' && f.chat_id ? `<button type="button" class="pill ghost" data-ah-chat="${esc(coChatKey(f.chat_id))}">${ic('chat', 13)} В чат</button>` : '';
      return `<div class="co-row${open ? ' is-open' : ''}"><span></span><button type="button" class="co-row-h" data-co-open="${esc(id)}" aria-expanded="${open}">${coLogo(f.company || domainOf(f.link), domainOf(f.link), 32)}
        <span class="grow"><b>${esc(f.company || domainOf(f.link) || 'Анкета')}</b><small>${esc(f.title || domainOf(f.link))}${f.at ? ' · ' + esc(fmtWhen(f.at)) : ''}</small></span><span class="co-st ${tone}">${esc(name(f.col))}</span><i class="co-chev" aria-hidden="true">›</i></button>
        ${open ? `<div class="co-row-b">${f.note ? `<p>${esc(f.note)}</p>` : ''}<div class="co-form-act">${chat}${act}${f.link ? `<a class="lnk" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">Страница вакансии ↗</a>` : ''}</div></div>` : ''}</div>`;
    }).join('')}</section>`;
  }).join('');
}
async function coLoad() {
  const [o, f, m] = await Promise.all([
    fetch('/api/companies/overview').then(r => r.ok ? r.json() : Promise.reject(new Error('Сервер не ответил'))),
    formsApi().catch(e => ({ err: e.message })),
    fetch('/api/companies/letters?sent=' + CO.sent).then(r => r.ok ? r.json() : null).catch(() => null)]);
  CO.ov = o; CO.mail = m;
  if (f.err) { CO.err = f.err; return; }
  CO.err = '';
  Object.assign(ST, { ...f.settings, form_conf: String(f.settings.form_conf) });
  CO.forms = f.items.map(x => ({ ...x, col: x.state === 'queued' ? 'fill' : x.state }));
}
const coSec = (title, sub, body, id) => `<section class="co-sec"><div class="co-sec-h"><b>${title}</b><small>${sub}</small></div><div id="${id}" class="co-board">${body}</div></section>`;
function coPaint(first) {
  const b = $('#coBody'); if (!b) return;
  if (!CO.ov) { b.innerHTML = hint('Нет связи с приложением — запустите CrossJob и откройте раздел снова.'); return; }
  b.innerHTML = `<div class="co${first ? ' co-in' : ''}">${coStage(CO.ov, CO.mail)}<div id="coNeed">${coNeed(CO.ov, CO.mail)}</div><div id="coMail">${coMailCard(CO.ov)}</div>
    ${coSec('Письма HR', 'кому что отправлять — по этапам; нажмите на строку, чтобы раскрыть письмо', coLettersHtml(), 'coLetters')}
    ${coSec('Анкеты', 'сначала те, что ждут вас', coFormsHtml(), 'coForms')}</div>`;
  if (first) setTimeout(() => { const c = $('#coBody .co'); if (c) c.classList.remove('co-in'); }, 1200); // вход — один раз
}
// один этап — на месте: прокрутка не прыгает, раскрытые строки и галочки остаются
const coRestage = stage => { const el = $('#st-' + stage); if (el && CO.mail) { el.outerHTML = coStageHtml(stage, coLetterRows(stage)); const box = $('#coLetters'); if (box) box.dataset.sig = coLettersHtml(); } };
const coRepaint = id => { const box = $('#' + id); if (box) { box.innerHTML = id === 'coLetters' ? coLettersHtml() : coFormsHtml(); box.dataset.sig = box.innerHTML; } };
// обновить на месте: каждый блок — только если в нём правда что-то поменялось; пока вы правите письмо — не трогаем
function coRefresh() {
  const stage = $('.co-stage'); if (!stage || !CO.ov) return;
  const next = coStage(CO.ov, CO.mail), sig = (next.match(/data-sig="([^"]*)"/) || [])[1];
  if (sig !== stage.dataset.sig) stage.outerHTML = next;
  const put = (id, html) => { const box = $('#' + id); if (box && box.dataset.sig !== html && !box.contains(document.activeElement)) { box.innerHTML = html; box.dataset.sig = html; } };
  put('coNeed', coNeed(CO.ov, CO.mail)); put('coMail', coMailCard(CO.ov)); put('coLetters', coLettersHtml()); put('coForms', coFormsHtml());
}
let coPoll = 0;
async function openCompanies() {
  page('Компании', `<div id="coBody">${spinner('Смотрю, что делают агенты…')}</div>`, { cls: 'copage' });
  Object.assign(CO, { sent: 60, sel: new Set(), open: new Set(), show: {} });
  try { await coLoad(); } catch { CO.ov = null; }
  coPaint(true);
  clearInterval(coPoll);
  // агент работает — раз в 4 с, тихо — раз в ~30 с; закрыли раздел — опрос стоп
  let tick = 0;
  coPoll = setInterval(async () => {
    if (!$('#coBody')) return clearInterval(coPoll);
    const busy = CO.ov && (CO.ov.running || (CO.ov.replies && CO.ov.replies.running) || (CO.mail && CO.mail.working));
    if (!busy && ++tick % 8) return;
    try { await coLoad(); } catch { return; }
    coRefresh();
  }, 4000);
}
// действие над выбранными в этапе: по одному, с отчётом; упёрлись в лимит или ошибку — стоп
async function coBulk(stage, act, btn) {
  const rows = coLetterRows(stage).filter(r => CO.sel.has(r.id));
  if (!rows.length) return;
  const n = plural(rows.length, 'компании', 'компаниям', 'компаниям');
  const ask = { write: `Почтальон напишет письма ${n} по вашему резюме. Сначала они появятся в «Готово к отправке» — сами не уйдут.`, skip: `Пропустить ${n}? Агент не будет им писать.`,
    send: `Отправить ${plural(rows.length, 'письмо', 'письма', 'писем')} с вашей почты? Это настоящая отправка HR.`, unsend: `Убрать ${plural(rows.length, 'черновик', 'черновика', 'черновиков')}? Эти компании выпадут из рассылки.`,
    remind: '', mute: `Больше не писать ${n}?` }[act];
  if (act === 'remind') {
    const ready = rows.filter(r => r.follow_up);
    if (!ready.length) return toast('Напоминания пишутся после проверки ящика — нажмите «Проверить сейчас» в карточке «Почта»');
    if (!confirm(`Отправить ${plural(ready.length, 'напоминание', 'напоминания', 'напоминаний')} в той же ветке письма?${ready.length < rows.length ? ` Ещё ${rows.length - ready.length} — без готового напоминания, их пропущу.` : ''}`)) return;
    rows.splice(0, rows.length, ...ready);
  } else if (!confirm(ask)) return;
  btn.disabled = true;
  let ok = 0;
  try {
    if (act === 'write') { const c = await tgApi('campaigns', { keys: rows.map(r => r.key) }); await tgApi('campaigns/' + encodeURIComponent(c.id) + '/prepare', {}); ok = rows.length; toast('Почтальон сел писать письма — они появятся в «Готово к отправке»'); }
    else if (act === 'skip' || act === 'mute') { await tgApi('contacts/bulk', { keys: rows.map(r => r.key).filter(Boolean), action: 'skip' }); ok = rows.length; toast(`Агент больше не напишет: ${ok}`); }
    else for (const r of rows) {
      const ta = $(`#coLetters [data-co-code="${CSS.escape(r.code || '')}"]`);
      if (act === 'send') await tgApi('hr-drafts/' + encodeURIComponent(r.code) + '/send', { text: ta ? ta.value : '' });
      else if (act === 'unsend') await tgApi('hr-drafts/' + encodeURIComponent(r.code) + '/skip', {});
      else await tgApi('hr-drafts/' + encodeURIComponent(r.follow_up) + '/send', {});
      ok++;
    }
    if (act === 'send' || act === 'unsend' || act === 'remind') toast({ send: 'Ушло писем: ', unsend: 'Убрано черновиков: ', remind: 'Ушло напоминаний: ' }[act] + ok);
  } catch (err) { toast((ok ? `Готово ${ok} из ${rows.length}. ` : '') + err.message); }
  rows.forEach(r => CO.sel.delete(r.id));
  try { await coLoad(); } catch { /* покажем, что есть */ }
  coRefresh(); coRepaint('coLetters');
}
document.addEventListener('change', e => {
  const t = e.target; if (!t.closest || !t.closest('#coLetters')) return;
  const stg = t.closest('.co-stg'), stage = stg && stg.id.slice(3);
  if (t.dataset.coSel) t.checked ? CO.sel.add(t.dataset.coSel) : CO.sel.delete(t.dataset.coSel);
  else if (t.dataset.coAll) coLetterRows(t.dataset.coAll).slice(0, CO.show[t.dataset.coAll] || 8).forEach(r => t.checked ? CO.sel.add(r.id) : CO.sel.delete(r.id));
  else return;
  coRestage(stage);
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
  const t = e.target.closest && e.target.closest('[data-co-fix],[data-co-mute],[data-co-open],[data-co-go],[data-co-do],[data-co-more],[data-co-check],[data-co-hourly]');
  if (!t || !$('#coBody')) return;
  if (t.dataset.coOpen) { const id = t.dataset.coOpen; CO.open.has(id) ? CO.open.delete(id) : CO.open.add(id); if (id[0] === 'f') coRepaint('coForms'); else coRestage(t.closest('.co-stg').id.slice(3)); return; }
  if (t.dataset.coGo) { const el = $('#' + t.dataset.coGo) || $('#coForms'); if (el) el.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'start' }); return; }
  if (t.dataset.coDo) { const [stage, act] = t.dataset.coDo.split(':'); coBulk(stage, act, t); return; }
  if (t.dataset.coMore) {
    const st = t.dataset.coMore; CO.show[st] = (CO.show[st] || 8) + 20; t.disabled = true;
    if (st === 'sent' && CO.show.sent > CO.sent) { CO.sent += 60; try { await coLoad(); } catch { /* покажем, что есть */ } }
    coRestage(st); return;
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
