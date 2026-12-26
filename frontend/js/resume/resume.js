'use strict';
/* Модуль «Резюме»: прожарка, вопросы и пересборка. Сами листы — в deck.js. */

const RS_STAGES = ['читаю резюме', 'считаю факты и цифры', 'ищу слабые места', 'сверяю с ожиданиями рекрутера', 'выношу приговор'];
const RS = {
  data: null, err: '', loading: false, kind: 'primary', stage: 0, timer: 0,
  states: { primary: {}, linkedin: {} },
};
const RS_FLAME = `<svg class="rs-flame-svg" viewBox="0 0 64 82" aria-hidden="true"><defs><linearGradient id="rsFl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF2E3D"/><stop offset=".55" stop-color="#FF7A1A"/><stop offset="1" stop-color="#FFC233"/></linearGradient><linearGradient id="rsFlIn" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF9D3C"/><stop offset="1" stop-color="#FFF0A8"/></linearGradient></defs><path class="rs-fl-o" fill="url(#rsFl)" d="M32 3c2 11 17 17 17 36a17 17 0 0 1-34 0c0-10 4.5-15 7-20 1 5 3.4 7.5 7.2 7.5C27 18 30 9 32 3Z"/><path class="rs-fl-i" fill="url(#rsFlIn)" d="M32 33c1.2 6 8.5 10 8.5 18a8.5 8.5 0 0 1-17 0c0-5 2.4-8 4-10.4.6 2.4 1.8 3.8 3.8 3.8-1.2-5-.2-8.5.7-11.4Z"/></svg>`;

function rsState() { return RS.states[RS.kind] || (RS.states[RS.kind] = {}); }
function rsWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

async function rsApi(path, method = 'GET', body) {
  const opts = { method };
  if (body !== undefined) { opts.headers = { 'Content-Type': 'application/json' }; opts.body = JSON.stringify(body); }
  const r = await fetch('/api/' + path, opts);
  const j = await r.json().catch(() => null);
  if (!r.ok || j === null) throw new Error(typeof j?.detail === 'string' ? j.detail : 'Сервер не ответил');
  return j;
}

function rsSlotOf(kind) { return (RS.data && RS.data.slots && RS.data.slots[kind]) || {}; }
function rsHas(kind) { const s = rsSlotOf(kind); return !!(s && s.exists); }
/* Резюме из кабинета hh приложение берёт с сайта само — здесь только выбор. */
function rsHhHtml() {
  const hh = RS.data?.hh;
  if (!hh?.connected || !hh.resumes.length) return '';
  const mini = (id, title, sub, icon) => `<button type="button" class="rs-mini${hh.selected === id ? ' on' : ''}" role="radio" aria-checked="${hh.selected === id}" data-rs-hh="${esc(id)}"><span>${icon}</span><b>${esc(title)}</b><small>${esc(sub)}</small></button>`;
  return `<section class="rs-hh"><div class="rs-hh-h">${CJBrandIcon('hh', 26)}<div><b>Прилетает с hh.ru само</b><small>резюме из вашего кабинета, для откликов на hh</small></div></div>
    <div class="rs-minis" role="radiogroup" aria-label="Каким резюме откликаться на hh">${hh.resumes.map(r => mini(r.id, r.title, r.status || 'на hh.ru', ic('resume', 15))).join('')}${hh.resumes.length > 1 ? mini('', 'Все по очереди', 'чередую при откликах', ic('layers', 15)) : ''}</div>
    <button type="button" class="rs-switch" role="switch" aria-checked="${!!hh.bump}" data-rs-bump><i></i><span><b>Поднимать в поиске</b><small>каждые 4 часа, пока приложение открыто</small></span></button></section>`;
}

function rsScoreHtml(score) {
  return `<div class="rs-score" style="--p:${Math.max(0, Math.min(100, score * 10))}%"><div><b>${score}</b><span>/10</span></div></div>`;
}

function rsIssueHtml(issue, i) {
  return `<article class="rs-issue" style="--i:${i}">
    <div class="rs-issue-h"><span class="rs-issue-num mono">${String(i + 1).padStart(2, '0')}</span><b>${esc(issue.title)}</b></div>
    ${issue.quote ? `<blockquote>«${esc(issue.quote)}»</blockquote>` : ''}
    ${issue.why ? `<p class="rs-why">${esc(issue.why)}</p>` : ''}
    ${issue.fix ? `<p class="rs-fix"><span>как исправить</span>${esc(issue.fix)}</p>` : ''}
  </article>`;
}

function rsDocHtml(doc, text) {
  if (!doc) return `<pre class="rs-doc-text">${esc(text || '')}</pre>`;
  const bits = [];
  if (doc.name || doc.role) bits.push(`<div class="rs-doc-head"><b>${esc(doc.name || '')}</b>${doc.role ? `<span>${esc(doc.role)}</span>` : ''}</div>`);
  if (doc.contacts && doc.contacts.length) bits.push(`<div class="rs-doc-contacts">${doc.contacts.map(c => `<span>${esc(c)}</span>`).join('')}</div>`);
  if (doc.summary) bits.push(`<div class="rs-doc-block"><h4>О себе</h4><p>${esc(doc.summary).replace(/\n/g, '<br>')}</p></div>`);
  if (doc.skills && doc.skills.length) bits.push(`<div class="rs-doc-block"><h4>Навыки</h4><div class="rs-doc-tags">${doc.skills.map(s => `<span>${esc(s)}</span>`).join('')}</div></div>`);
  if (doc.experience && doc.experience.length) bits.push(`<div class="rs-doc-block"><h4>Опыт работы</h4>${doc.experience.map(j => `<div class="rs-doc-job"><div class="rs-doc-job-h"><b>${esc(j.company || '')}</b><i>${esc(j.role || '')}</i><span class="mono">${esc(j.period || '')}</span></div>${j.location ? `<small>${esc(j.location)}</small>` : ''}${(j.bullets || []).length ? `<ul>${j.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>`);
  if (doc.education && doc.education.length) bits.push(`<div class="rs-doc-block"><h4>Образование</h4>${doc.education.map(e => `<p><b>${esc(e.institution || '')}</b> ${esc(e.degree || '')} <span class="mono">${esc(e.period || '')}</span></p>`).join('')}</div>`);
  if (doc.projects && doc.projects.length) bits.push(`<div class="rs-doc-block"><h4>Проекты</h4>${doc.projects.map(p => `<p><b>${esc(p.name || '')}</b> ${esc(p.description || '')}</p>`).join('')}</div>`);
  if (doc.languages && doc.languages.length) bits.push(`<div class="rs-doc-block"><h4>Языки</h4><p>${doc.languages.map(esc).join(' · ')}</p></div>`);
  if (doc.extra && doc.extra.length) bits.push(`<div class="rs-doc-block"><h4>Дополнительно</h4><ul>${doc.extra.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
  return bits.length ? `<div class="rs-doc">${bits.join('')}</div>` : `<pre class="rs-doc-text">${esc(text || '')}</pre>`;
}

function rsRoastResultHtml(S) {
  const r = S.roast, a = r.analysis, m = r.metrics;
  const sections = (m.sections || []).map(s => `<span class="rs-sec-chip${s.found ? ' on' : ''}">${s.found ? '✓' : '—'} ${esc(s.label)}</span>`).join('');
  const strengths = (a.strengths || []).length
    ? `<div class="rs-good"><div class="rs-sec-h"><b>Сильные стороны</b></div><ul>${a.strengths.map(x => `<li>${ic('check', 13)}<span>${esc(x)}</span></li>`).join('')}</ul></div>` : '';
  const issues = (a.issues || []).length
    ? `<div class="rs-issues-wrap"><div class="rs-sec-h"><b>Что прожарилось</b><small>${plural(a.issues.length, 'слабое место', 'слабых места', 'слабых мест')}</small></div>${a.issues.map(rsIssueHtml).join('')}</div>` : '';
  const wins = (a.quick_wins || []).length
    ? `<div class="rs-wins"><div class="rs-sec-h"><b>Сделать в первую очередь</b></div><ol>${a.quick_wins.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>` : '';
  const keys = (a.keywords || []).length
    ? `<div class="rs-keys"><span class="rs-kicker">НЕ ХВАТАЕТ СЛОВ</span><div>${a.keywords.map(k => `<span>${esc(k)}</span>`).join('')}</div></div>` : '';
  const metrics = `<div class="rs-metrics">
    <div class="rs-metric"><b class="mono">${m.words || 0}</b><span>слов</span></div>
    <div class="rs-metric"><b class="mono">${m.skills_count || 0}</b><span>навыков</span></div>
    <div class="rs-metric"><b class="mono">${m.numbers || 0}</b><span>цифр</span></div>
    <div class="rs-metric"><b class="mono">${m.sections_found || 0}/${(m.sections || []).length}</b><span>разделов</span></div>
  </div>`;
  const qForm = S.questions ? `<div class="rs-qa">
      <div class="rs-sec-h"><b>Вопросы, которые усилят резюме</b><small>ответьте фактами — ИИ перепишет, ничего не выдумывая</small></div>
      ${S.questions.map((q, i) => `<label class="rs-q"><span>${esc(q)}</span><textarea data-rs-answer="${i}" rows="2" maxlength="700" placeholder="Коротко, по делу…">${esc((S.answers || {})[String(i)] || '')}</textarea></label>`).join('')}
      <input class="rs-input" data-rs-vacancy placeholder="Ссылка или текст вакансии — необязательно" value="${esc(S.vacancy || '')}" autocomplete="off">
      <div class="rs-actions"><button type="button" class="rs-btn fire lg" data-rs-act="rewrite" ${S.rewriteBusy ? 'disabled' : ''}>${S.rewriteBusy ? 'Пересобираю…' : ic('spark', 16) + ' Пересобрать резюме'}</button></div>
      ${S.rewriteError ? `<p class="rs-err">${esc(S.rewriteError)}</p>` : ''}
      ${S.qError ? `<p class="rs-err">${esc(S.qError)}</p>` : ''}
    </div>` : (S.qBusy ? `<div class="rs-qbusy">${spinner('Придумываю вопросы…')}</div>` : (S.qError ? `<p class="rs-err">${esc(S.qError)}</p>` : ''));
  const rewrite = S.rewrite ? rsRewriteHtml(S) : '';
  return `<div class="rs-result">
    <div class="rs-result-top">
      ${rsScoreHtml(a.score)}
      <div class="rs-verdict"><span class="rs-kicker">ПРИГОВОР</span><h3>${esc(a.verdict)}</h3><p>${esc(a.summary)}</p></div>
    </div>
    ${metrics}
    <div class="rs-sections">${sections}</div>
    <div class="rs-result-grid">${strengths}<div class="rs-right-col">${wins}${keys}</div></div>
    ${issues}
    ${S.error ? `<p class="rs-err">${esc(S.error)}</p>` : ''}
    <div class="rs-next"><button type="button" class="rs-btn fire lg" data-rs-act="questions" ${S.qBusy ? 'disabled' : ''}>${ic('spark', 16)} ${S.questions || S.rewrite ? 'Обновить вопросы' : 'Ответить на вопросы и пересобрать'}</button></div>
    ${qForm}
    ${rewrite}
  </div>`;
}

function rsRewriteHtml(S) {
  const rw = S.rewrite;
  const warn = (rw.check || []).length
    ? `<div class="rs-warn"><b>Проверьте цифры:</b> ${rw.check.map(esc).join(', ')} — этих чисел не было в исходном резюме и ответах. Если они настоящие, оставьте; если нет — уберите перед заменой.</div>` : '';
  const busy = S.rebuildBusy;
  return `<div class="rs-rewrite">
    <div class="rs-sec-h"><b>Пересобранное резюме</b><small>только факты из вашего резюме и ответов</small></div>
    ${warn}
    <div class="rs-rewrite-paper">${rsDocHtml(rw.doc, rw.text)}</div>
    <div class="rs-actions rs-rewrite-acts">
      <button type="button" class="rs-btn ghost" data-rs-act="rebuild" data-mode="download" ${busy ? 'disabled' : ''}>${ic('file', 14)} Скачать PDF</button>
      <button type="button" class="rs-btn outline" data-rs-act="rebuild" data-mode="save" ${busy ? 'disabled' : ''}>Положить рядом в веер</button>
      ${RSD_SLOT[RS.kind] ? `<button type="button" class="rs-btn fire" data-rs-act="rebuild" data-mode="replace" ${busy ? 'disabled' : ''}>${busy ? 'Собираю PDF…' : 'Заменить этот лист'}</button>` : ''}
    </div>
    ${S.rebuildMsg ? `<p class="rs-okmsg">${esc(S.rebuildMsg)} ${S.undoKind ? `<button type="button" class="rs-link" data-rs-act="undo" data-kind="${S.undoKind}">Отменить замену</button>` : ''}</p>` : ''}
    ${S.rebuildError ? `<p class="rs-err">${esc(S.rebuildError)}</p>` : ''}
  </div>`;
}

// ── экран ──────────────────────────────────────────────────────────────
function rsSyncFire() {
  const fire = $('#rsFire'); if (!fire) return;
  const S = rsState(), on = !!S.roast && !S.roasting && !RSD.split;
  fire.hidden = !on;
  fire.innerHTML = on ? rsRoastResultHtml(S) : '';
}

function rsPaint() {
  const root = $('#rsRoot'); if (!root) return;
  if (RS.err || !RS.data) {
    root.innerHTML = RS.err ? `<div class="rs-errbox"><b>Резюме не загрузились</b><p>${esc(RS.err)}</p><button type="button" class="rs-btn outline" data-rs-act="reload">Повторить</button></div>`
      : `<div class="rs-loading">${spinner('Достаю резюме…')}</div>`;
    return;
  }
  if (!$('#rsDeck')) {
    root.innerHTML = `<header class="rs-top"><h1>Резюме</h1><button type="button" class="rs-btn outline" id="rsAdd" data-rs-act="pick">${ic('plus', 15)} Добавить PDF</button></header>
      <input type="file" id="rsInput" accept="application/pdf,.pdf" hidden>
      <div class="rs-deck" id="rsDeck" role="group" aria-label="Ваши резюме"></div><div class="rs-bar" id="rsBar"></div>
      <section class="rs-fire" id="rsFire" aria-label="Разбор резюме" hidden></section><div id="rsHh"></div>`;
  }
  rsDeckSync(); rsScan(); rsSyncFire();
  $('#rsHh').innerHTML = rsHhHtml();
}

async function rsLoad(force) {
  if (RS.loading && !force) return;
  RS.loading = true;
  try {
    RS.data = await rsApi('resume/studio'); RS.err = '';
    if (!rsKeys().includes(RS.kind)) RS.kind = rsKeys()[0] || 'primary';
  } catch (e) { RS.err = e.message || 'Сервер не ответил'; }
  RS.loading = false;
  if (cur === 'resume') rsPaint();
  if (RS.err) return;
  try { // листы появляются сразу, а текст — когда PDF прочитан
    const { cards, max } = await rsApi('resume/cards');
    RSD.cards = cards; RSD.max = max;
  } catch (e) { rsKeys().forEach(k => { RSD.cards[k] ||= { error: e.message }; }); }
  if (cur === 'resume') rsDeckSync();
}

async function openResume() {
  const s = $('#resume'); if (!s) return;
  if (!$('#rsRoot')) s.innerHTML = '<div class="wrap rs-wrap"><div id="rsRoot"></div></div>';
  rsPaint();
  await rsLoad(true);
}

// ── прожарка ───────────────────────────────────────────────────────────
function rsStartStages() {
  clearInterval(RS.timer); RS.stage = 0; rsScan();
  RS.timer = setInterval(() => {
    const S = rsState();
    if (!S || !S.roasting) { clearInterval(RS.timer); RS.timer = 0; return; }
    RS.stage = Math.min(RS_STAGES.length - 1, RS.stage + 1);
    rsScan();
  }, 5000); // живой разбор идёт около 25 секунд
}

async function rsRoast() {
  if (!rsKeys().includes(RS.kind) || RSD.split?.busy) return;
  const kind = RS.kind, S = rsState();
  if (S.roasting) return;
  S.roasting = true; S.roast = null; S.questions = null; S.answers = {}; S.vacancy = ''; S.rewrite = null; S.rewriteError = ''; S.qError = ''; S.undoKind = ''; S.error = ''; S.rebuildMsg = ''; S.rebuildError = '';
  rsOpen(kind); rsDeckSync();
  rsStartStages();
  $('#rsDeck').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' });
  const started = Date.now();
  try {
    const res = await rsApi('resume/roast', 'POST', { kind });
    const wait = REDUCE ? 0 : Math.max(0, 3200 - (Date.now() - started));
    if (wait) await new Promise(r => setTimeout(r, wait));
    S.roast = res;
  } catch (e) { S.error = e.message || 'ИИ не ответил'; }
  S.roasting = false; clearInterval(RS.timer); RS.timer = 0;
  if (cur === 'resume') rsPaint();
}

async function rsQuestions() {
  const S = rsState();
  if (S.qBusy) return;
  S.qBusy = true; S.qError = ''; S.rewriteError = ''; rsSyncFire();
  try {
    const res = await rsApi('resume/questions', 'POST', { kind: RS.kind });
    S.questions = res.questions || [];
    S.answers = S.answers || {};
  } catch (e) { S.qError = e.message || 'ИИ не ответил'; }
  S.qBusy = false; rsSyncFire();
}

async function rsRewrite() {
  const S = rsState();
  if (S.rewriteBusy) return;
  const answers = (S.questions || []).map((q, i) => ({ question: q, answer: String((S.answers || {})[String(i)] || '').trim() })).filter(x => x.answer);
  if (!answers.length) { S.rewriteError = 'Ответьте хотя бы на один вопрос — хотя бы одну цифру или факт.'; rsSyncFire(); return; }
  S.rewriteBusy = true; S.rewriteError = ''; rsSyncFire();
  try {
    S.rewrite = await rsApi('resume/rewrite', 'POST', { kind: RS.kind, answers, vacancy: S.vacancy || '' });
  } catch (e) { S.rewriteError = e.message || 'ИИ не ответил'; }
  S.rewriteBusy = false; rsSyncFire();
}

function rsDownload(b64, filename) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename || 'resume.pdf';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function rsRebuild(mode) {
  const S = rsState();
  if (S.rebuildBusy || !S.rewrite) return;
  S.rebuildBusy = true; S.rebuildMsg = ''; S.rebuildError = ''; rsSyncFire();
  try {
    const res = await rsApi('resume/rebuild', 'POST', { kind: RS.kind, doc: S.rewrite.doc, text: S.rewrite.text, mode });
    if (mode === 'download') {
      rsDownload(res.pdf_base64, res.filename);
      S.rebuildMsg = 'PDF готов — скачивание началось';
    } else if (mode === 'save') {
      S.rebuildMsg = `Сохранено как новый файл: ${res.filename}`;
      toast('Новый лист лёг в веер');
      await rsLoad(true);
    } else {
      S.rebuildMsg = 'Резюме заменено — старый файл можно вернуть кнопкой «Отменить замену»';
      S.undoKind = RS.kind;
      toast('Резюме заменено');
      await rsLoad(true);
    }
  } catch (e) { S.rebuildError = e.message || 'Не удалось собрать PDF'; }
  S.rebuildBusy = false;
  if (cur === 'resume') rsPaint();
}

async function rsUndo(kind) {
  try {
    await rsApi('resume/undo?kind=' + encodeURIComponent(kind), 'POST', {});
    Object.keys(RS.states).forEach(k => { RS.states[k].undoKind = ''; });
    await rsLoad(true);
    toast('Вернули прежний файл');
  } catch (e) { toast(e.message || 'Отменять нечего'); }
}

async function rsUploadXhr(url, file, zone) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.upload.onprogress = ev => { if (ev.lengthComputable && zone) zone.style.setProperty('--prog', (ev.loaded / ev.total).toFixed(3)); };
    x.onload = () => {
      let d = null; try { d = JSON.parse(x.responseText); } catch (e) { /* not json */ }
      if (x.status < 300) resolve(d); else reject(new Error((d && d.detail) || 'Не загрузилось'));
    };
    x.onerror = () => reject(new Error('Нет связи с приложением'));
    const fd = new FormData(); fd.append('file', file); x.send(fd);
  });
}

async function rsSetHhResume(id) {
  try {
    await rsApi('settings/hh', 'POST', { params: { resume_id: id } });
    if (typeof ST !== 'undefined') {
      ST.ob_resume = id;
      if (typeof agentStore === 'function') agentStore();
      if (typeof agentCount === 'function') agentCount();
    }
    await rsLoad(true);
    toast(id ? 'Резюме для hh.ru выбрано' : 'Будут чередоваться все резюме hh');
  } catch (e) { toast(e.message); }
}

async function rsToggleBump() {
  if (!RS.data || !RS.data.hh) return;
  const next = !RS.data.hh.bump;
  try {
    await rsApi('settings/hh', 'POST', { bump: next });
    await rsLoad(true);
    toast(next ? 'Резюме на hh будет подниматься каждые 4 часа' : 'Автоподъём резюме выключен');
  } catch (e) { toast(e.message); }
}

// ── события ────────────────────────────────────────────────────────────
document.addEventListener('input', e => {
  const t = e.target;
  if (!t.matches || !t.closest || !t.closest('#resume')) return;
  if (t.matches('[data-rs-answer]')) rsState().answers[t.dataset.rsAnswer] = t.value;
  else if (t.matches('[data-rs-vacancy]')) rsState().vacancy = t.value;
});

document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#resume [data-rs-act], #resume [data-rs-hh], #resume [data-rs-bump]');
  if (!t) return;
  if (t.hasAttribute('data-rs-bump')) { rsToggleBump(); return; }
  if (t.hasAttribute('data-rs-hh')) { rsSetHhResume(t.dataset.rsHh || ''); return; }
  const act = t.dataset.rsAct;
  const key = $('#rsBar')?.dataset.key || RS.kind;
  if (act === 'pick') rsPick();
  else if (act === 'replace') rsPick(key);
  else if (act === 'split') rsSplit(key);
  else if (act === 'main') rsMakeMain(key);
  else if (act === 'save') rsSaveFile(key);
  else if (act === 'delete') rsDelete(key);
  else if (act === 'verdict') $('#rsFire').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' });
  else if (act === 'roast') { RS.kind = key; rsRoast(); }
  else if (act === 'questions') rsQuestions();
  else if (act === 'rewrite') rsRewrite();
  else if (act === 'rebuild') rsRebuild(t.dataset.mode);
  else if (act === 'undo') rsUndo(t.dataset.kind);
  else if (act === 'reload') rsLoad(true);
});

ONSHOW.resume = openResume;
