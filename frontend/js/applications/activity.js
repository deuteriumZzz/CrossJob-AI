/* Шаги агента и заполнение анкет. */

import { esc, icon, plural } from './common.js';
import { CH, actKey, actOf, actState, chatStatus, formLogin, loadForms } from './chat-data.js';
import { loadAgent } from './agent-feed.js';
import { renderChats } from './chat-list.js';
import { kase } from './buddy.js';
import { whoSends } from './kase-settings.js';
import { post } from './detail.js';
import { toast } from './toast.js';

/* Конец анкеты. sent — листок с галочками складывается в самолётик и улетает, на его месте печать;
   filled — галочки проставлены, печать ложится на листок. Кадры — в css/applications.css (.ah-done). */
function doneHtml(kind, title, note) {
  const rows = [0, 1, 2, 3].map(i => '<g class="r" style="--i:' + i + '"><path class="tick" pathLength="1" d="M47 ' + (27 + i * 14) + 'l3 3 5-6"/><rect class="ln" x="60" y="' + (25 + i * 14) + '" width="' + [24, 18, 22, 14][i] + '" height="4" rx="2"/></g>').join('');
  const sparks = [0, 1, 2, 3, 4, 5, 6, 7].map(i => '<g transform="rotate(' + i * 45 + ' 176 46)"><circle class="spark" cx="176" cy="20" r="2.2"/></g>').join('');
  return '<div class="ah-done k-' + kind + '" role="status">' + kase('done') +
    '<svg viewBox="0 0 216 96" aria-hidden="true"><path class="trail" d="M70 52C100 14 142 16 170 42"/><g class="sheet"><rect class="page" x="38" y="12" width="54" height="72" rx="7"/>' + rows + '</g>' +
    '<g class="plane"><path d="M52 52L88 36L76 66L68 57L62 63L63 54Z"/></g>' + (kind === 'sent' ? sparks : '') +
    '<g class="seal"><circle cx="176" cy="46" r="19"/><path pathLength="1" d="M167 47l6 6 12-13"/></g></svg>' +
    '<span><b>' + esc(title) + '</b><small>' + esc(note) + '</small></span></div>';
}

function actHtml(c, task, was) {
  const f = CH.forms[task.url] || {}, st = actState(task), a = actOf(task.url);
  const host = new URL(task.url).host, url = esc(task.url), key = esc(c.platform + ':' + c.id);
  if (st === 'fill') {
    if (!a.t0) a.t0 = Date.now();
    const note = f.note && f.note !== 'Агент заполняет' && f.note !== 'В очереди' ? f.note : 'Читаю вопросы';
    if (a.steps[a.steps.length - 1] !== note) a.steps.push(note);
  }
  const ans = Object.entries(f.answers || {});
  const fresh = (i, seen) => i >= seen ? ' class="new" style="--d:' + (i - seen) * 70 + 'ms"' : '';
  const steps = a.steps.map((t, i) => '<li' + fresh(i, a.seenS) + (st === 'fill' && i === a.steps.length - 1 ? ' data-now' : '') + '><i>' + icon('check', 11) + '</i>' + esc(t) + '</li>').join('');
  const fields = f.fields || [];
  const edit = st === 'check' || st === 'need';
  const left = fields.filter(x => x.required && !x.value).length;
  // капчу и непонятные случаи человек решает на самом сайте, остальное — прямо здесь
  const inCard = fields.length && (left || st === 'check');
  const stuck = fields.some(x => x.note && !x.value); // ответ не встал в поле: можно исправить здесь, а можно открыть сайт
  const answers = fields.length ? formCopyHtml(fields, a, edit) : ans.map(([q, v], i) => '<div' + fresh(i, a.seenA) + '><dt>' + esc(q) + '</dt><dd>' + esc(v) + '</dd></div>').join('');
  a.seenS = a.steps.length; a.seenA = fields.length ? fields.filter(x => x.value).length : ans.length;
  const p = Math.round(f.confidence || 0);
  const ring = p ? '<span class="ah-ring" style="--p:' + p + '"><svg viewBox="0 0 36 36"><circle r="15.5" cx="18" cy="18"/><circle class="fg" r="15.5" cx="18" cy="18" pathLength="100"/></svg><b class="mono">' + p + '</b></span>' : '';
  const time = a.t0 ? '<span class="mono ah-act-time" data-ah-t0="' + a.t0 + '">' + clock(Date.now() - a.t0) + '</span>' : '';
  const login = formLogin(task), who = login === 'yandex' ? 'Яндекс' : 'Google';
  const scam = st === 'fail' && /мошенник/.test(f.note || '');
  const T = {
    new: ['Анкета на ' + host, 'Кейс заполнит по резюме, ' + whoSends()],
    fill: ['Заполняю анкету', ''],
    check: ['Анкета заполнена', plural(ans.length, 'ответ', 'ответа', 'ответов') + ' · проверьте и отправьте'],
    need: login ? ['Форма просит войти в ' + who, 'один раз — дальше Кейс заполняет сам'] : ['Нужна ваша помощь', f.note || ''],
    gone: [f.by === 'agent' ? 'Кейс отправил анкету' : 'Анкета отправлена', ans.length ? plural(ans.length, 'ответ', 'ответа', 'ответов') : ''],
    fail: [scam ? 'Кейс отсеял анкету' : 'Анкета не ушла', f.note || ''],
  }[st] || ['Анкета на ' + host, ''];
  const unread = st === 'need' && /не загрузились/.test(f.note || ''); // ответов ещё нет — открывать и отправлять нечего
  const count = plural(fields.length ? fields.filter(x => x.value).length : ans.length, 'ответ', 'ответа', 'ответов');
  const done = !was || was === st ? '' : st === 'gone' ? doneHtml('sent', 'Заполнено и отправлено', 'Чат теперь в «Ждём ответа»')
    : st === 'check' ? doneHtml('filled', 'Анкета заполнена', count + ', проверьте и отправьте') : '';
  const ic = st !== 'gone' ? kase({ new: 'idle', fill: 'pen', check: 'done', need: 'oops', fail: 'oops' }[st] || 'idle') : '<span class="ah-fx-ok"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7.5 12.5 3 3 6-6.5"/></svg><i></i><i></i><i></i><i></i><i></i><i></i></span>';
  if (st === 'new') {
    return '<div class="ah-act-head"><span class="ah-act-ic">' + ic + '</span><span class="ah-act-t"><b>' + esc(T[0]) + '</b><small>' + esc(T[1]) + '</small></span>' +
      '<a class="ah-act-link" href="' + url + '" target="_blank" rel="noopener noreferrer" title="Открыть анкету" aria-label="Открыть анкету">' + icon('up', 13) + '</a></div>' +
      '<button type="button" class="ah-act-go" data-ah-form-run="' + key + '"' + (CH.formsRunning ? ' disabled title="Кейс занят другой анкетой"' : '') + '>' + icon('spark', 14) + '<span>Заполнить с Кейсом</span><i aria-hidden="true"></i></button>';
  }
  const acts = login
    ? '<div class="ah-act-do"><button type="button" class="ah-btn primary ah-go" data-ah-form-run="' + key + '" data-ah-form-login="' + login + '">Войти и заполнить ' + icon('arrow', 13) + '</button><button type="button" class="ah-btn ghost" data-ah-form-mark="gone" data-link="' + url + '">' + icon('check', 13) + ' Отправил</button></div>'
    : unread
    ? '<div class="ah-act-do"><button type="button" class="ah-btn primary ah-go" data-ah-form-run="' + key + '"' + (CH.formsRunning ? ' disabled' : '') + '>' + icon('refresh', 13) + ' Заполнить ещё раз</button></div>'
    : edit
    ? '<div class="ah-act-do">' + (inCard
      ? '<button type="button" class="ah-btn primary ah-go" data-ah-form-send="' + url + '"' + (left || CH.formsRunning ? ' disabled' : '') + '>' + (left ? 'Осталось ответить: ' + left : icon('send', 13) + ' Отправить') + '</button>'
      : '<button type="button" class="ah-btn primary ah-go" data-ah-form-open="' + url + '">Открыть и отправить ' + icon('arrow', 13) + '</button>') + (inCard && stuck ? '<button type="button" class="ah-btn ghost" data-ah-form-open="' + url + '">Открыть сайт</button>' : '') + '<button type="button" class="ah-btn ghost" data-ah-form-mark="gone" data-link="' + url + '">' + icon('check', 13) + ' Отправил</button>' +
      (edit ? '<button type="button" class="ah-btn ghost sq" data-ah-form-run="' + key + '" title="Заполнить ещё раз" aria-label="Заполнить ещё раз">' + icon('refresh', 13) + '</button>' : '') + '</div>'
    : st === 'fail' && !scam ? '<div class="ah-act-do"><button type="button" class="ah-btn outline" data-ah-form-run="' + key + '">' + icon('refresh', 13) + ' Ещё раз</button></div>' : '';
  return done + '<button type="button" class="ah-act-head" data-ah-act-toggle aria-expanded="' + a.open + '"><span class="ah-act-ic">' + ic + '</span>' +
    '<span class="ah-act-t"><b' + (st === 'fill' ? ' class="ah-shimmer"' : '') + '>' + esc(T[0]) + '</b><small>' + (st === 'fill' ? esc(a.steps[a.steps.length - 1] || '') : esc(T[1])) + '</small></span>' +
    (st === 'fill' ? time : ring) + '<span class="ah-act-chev">' + icon('chev', 14) + '</span></button>' +
    '<div class="ah-act-body"><div>' + (steps ? '<ol class="ah-act-steps">' + steps + '</ol>' : '') + (answers ? '<dl class="ah-act-ans' + (fields.length ? ' is-form' : '') + '">' + answers + '</dl>' : '') +
    acts + '<a class="ah-act-src" href="' + url + '" target="_blank" rel="noopener noreferrer">' + esc(host) + ' ' + icon('up', 11) + '</a>' + (f.resume ? '<span class="ah-act-cv">' + icon('paper', 11) + ' по резюме ' + esc(f.resume) + '</span>' : '') + '</div></div>';
}

// живая копия анкеты: вопрос → ответ печатается, рядом откуда он взят; пустые — «ваш ответ»
const SRC = { resume: 'из резюме', profile: 'из анкеты о себе', learned: 'вы отвечали раньше', inferred: 'вывел сам', draft: 'из черновика, проверьте', you: 'вы', consent: 'согласие на обработку данных' };

function formCopyHtml(fields, a, edit) {
  let n = 0;
  return fields.map((x, i) => {
    const filled = !!x.value, isNew = filled && n++ >= a.seenA;
    const low = filled && x.src !== 'you' && x.conf < 70;
    const tag = filled ? '<span class="ah-fq-src' + (x.src === 'you' ? ' you' : x.src === 'learned' ? ' learned' : low ? ' low' : '') + '">' + esc(SRC[x.src] || 'по резюме') + (x.src !== 'you' && x.conf ? ' · ' + x.conf + '%' : '') + '</span>'
      : x.kind === 'unread' && !x.note ? '<span class="ah-fq-src need">незнакомое поле — напишите ответ, Кейс впишет</span>'
      : x.note ? '<span class="ah-fq-src need">' + esc(x.note) + '</span>'
      : x.required ? '<span class="ah-fq-src need">нужен ваш ответ</span>' : '<span class="ah-fq-src">необязательный</span>';
    const val = filled ? '<span class="ah-fq-v' + (isNew ? ' typing' : '') + '"' + (isNew ? ' style="--n:' + Math.min(60, x.value.length) + ';--d:' + (n - 1 - a.seenA) * 260 + 'ms"' : '') + '>' + esc(x.value) + '</span>' : '<span class="ah-fq-v blank">—</span>';
    const pen = edit ? '<button type="button" class="ah-fq-edit" data-ah-fq="' + i + '" aria-label="Изменить ответ">' + icon('edit', 12) + '</button>' : '';
    // нет ответа, но есть варианты — Кейс спрашивает кнопками
    const opts = x.kind === 'check' ? ['да', 'нет'] : x.options || [];
    const ask = edit && !filled && ['one', 'select', 'combo', 'check'].includes(x.kind) && opts.length && opts.length <= 6
      ? '<div class="ah-fq-ask">' + kase('idle') + opts.map(o => '<button type="button" class="chip" data-ah-fqa="' + i + '" data-v="' + esc(o) + '">' + esc(o) + '</button>').join('') + '</div>' : '';
    return '<div class="ah-fq' + (filled ? '' : ' is-empty') + ((x.required || x.note || x.kind === 'unread') && !filled ? ' is-need' : '') + '"><dt>' + esc(x.label) + (x.required ? '<i aria-label="обязательный">*</i>' : '') + '</dt><dd>' + (ask ? tag + pen : val + tag + pen) + '</dd>' + ask + '</div>';
  }).join('') + (edit ? '<p class="ah-fq-learn">' + icon('spark', 11) + 'Кейс запомнит ответы для следующих анкет' + (CH.learned ? ' · уже знает ' + plural(CH.learned, 'ответ', 'ответа', 'ответов') : '') + '</p>' : '');
}

export async function saveAnswer(i, value) {
  const task = CH.cur && CH.cur.task, f = task && CH.forms[task.url], x = f && (f.fields || [])[i];
  if (!x) return;
  try {
    const rec = await post('/api/forms/answer', { link: task.url, label: x.label, value: value });
    CH.forms[task.url] = rec; CH.learned = rec.learned || CH.learned;
    if (value.trim() && x.value !== value.trim()) toast(rec.remembered ? 'Ответ сохранён для следующих анкет' : 'Ответ сохранён только для этой анкеты');
    loadAgent();
  } catch (e) { toast(e.message); }
  paintAct(true);
}

export function editAnswer(btn) {
  const task = CH.cur && CH.cur.task, f = task && CH.forms[task.url], x = f && (f.fields || [])[+btn.dataset.ahFq];
  if (!x) return;
  const dd = btn.closest('dd'), opts = x.kind === 'check' ? ['да', 'нет'] : x.options || [];
  const ctl = ['one', 'select', 'combo', 'check'].includes(x.kind) && opts.length
    ? '<select class="field">' + ['<option value="">—</option>'].concat(opts.map(o => '<option' + (o === x.value ? ' selected' : '') + '>' + esc(o) + '</option>')).join('') + '</select>'
    : x.kind === 'many' && opts.length
    ? '<span class="ah-fq-many">' + opts.map(o => '<label><input type="checkbox" value="' + esc(o) + '"' + ((x.value || '').split(' | ').includes(o) ? ' checked' : '') + '> ' + esc(o) + '</label>').join('') + '</span>'
    : '<input class="field" value="' + esc(x.value || '') + '" placeholder="' + esc({ date: 'дд.мм.гггг', time: 'чч:мм', 'datetime-local': 'дд.мм.гггг чч:мм', month: 'мм.гггг' }[x.type] || '') + '">';
  dd.innerHTML = '<form class="ah-fq-form">' + ctl + '<button class="ah-btn primary sq" aria-label="Сохранить">' + icon('check', 13) + '</button></form>';
  const form = dd.firstChild, box = form.firstChild, input = box.querySelector('input') || box;
  const read = () => box === input ? input.value : [...box.querySelectorAll(':checked')].map(o => o.value).join(' | ');
  input.focus();
  const save = () => { if (!form.dataset.busy) { form.dataset.busy = 1; saveAnswer(+btn.dataset.ahFq, read()); } };
  form.onsubmit = e => { e.preventDefault(); save(); };
  box.onkeydown = e => { if (e.key === 'Escape') paintAct(true); };
  if (input.tagName === 'SELECT') input.onchange = save;
}

function clock(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

export function paintAct(force) {
  const box = document.getElementById('ahFormBox');
  if (!box || !CH.cur) return;
  const k = actKey(CH.cur.task), a = actOf(CH.cur.task.url), st = actState(CH.cur.task);
  if (!force && box.dataset.k === k) return; // без смены шага не перерисовываем — анимации не сбиваются
  const was = box.dataset.st;
  box.dataset.k = k; box.dataset.st = st;
  if ((was !== st && st !== 'new' && was) || (!was && (formLogin(CH.cur.task) || (st === 'need' && !a.seen)))) a.open = st !== 'gone'; // начал работу или закончил — раскрываем ход
  a.seen = true; // пустые поля видно сразу; свернул сам — больше не раскрываем
  box.className = 'ah-act s-' + st + (a.open && was ? ' open' : '');
  box.innerHTML = actHtml(CH.cur.c, CH.cur.task, was);
  const pill = document.getElementById('ahChatSt'), cs = chatStatus(CH.cur.c);
  if (pill && pill.textContent !== cs.label) { pill.className = 'ah-st ah-st-' + cs.cls; pill.textContent = cs.label; }
  const banner = document.querySelector('.ah-chat-banner');
  if (banner && cs.note && (st === 'gone' || cs.cls === 'rejected')) { banner.className = 'ah-chat-banner ah-st-' + cs.cls; banner.querySelector('span').textContent = cs.note; }
  box.querySelector('.ah-done')?.scrollIntoView({ block: 'nearest' });
  if (a.open && !box.classList.contains('open')) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('open')));
}

setInterval(() => document.querySelectorAll('[data-ah-t0]').forEach(n => { n.textContent = clock(Date.now() - +n.dataset.ahT0); }), 1000);

export async function sendForm(url) {
  const a = actOf(url); a.steps = []; a.seenS = 0; a.t0 = Date.now();
  try { await post('/api/forms/send', { link: url }); } catch (e) { toast(e.message); }
  loadForms(); loadAgent();
}

export async function runForm(c, task, login) {
  // сначала вход: окно Chrome закроется само, и агент сразу продолжит
  if (login) { window.openPlatformAuthLogin(login, ok => { if (ok) runForm(c, task); }); return; }
  const a = actOf(task.url); a.steps = []; a.seenS = a.seenA = 0; a.t0 = Date.now();
  CH.formRun = task.url; renderChats();
  try {
    await post('/api/forms/run', { link: task.url, company: c.platform === 'telegram' ? c.title : (c.company || c.title), title: c.title, chat_id: String(c.id), platform: c.platform });
    toast('Кейс заполняет анкету, ' + whoSends());
  } catch (e) { toast(e.message); }
  CH.formRun = '';
  loadForms(); loadAgent();
}
