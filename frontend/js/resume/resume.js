'use strict';
/* Модуль «Резюме»: прожарка, вопросы и пересборка. Сами листы — в deck.js. */

const RS_STAGES = ['читаю резюме', 'считаю факты и цифры', 'ищу слабые места', 'сверяю с ожиданиями рекрутера', 'выношу приговор'];
const RS = {
  data: null, err: '', loading: false, kind: 'primary', stage: 0, timer: 0,
  agentTimer: 0, agentStage: 0, unfoldTimer: 0, reviewTimer: 0, viewAnim: null, editorTimer: 0, editor: null,
  states: { primary: {}, linkedin: {} },
};
const RS_AGENT_STAGES = ['читаю аналитику откликов', 'нахожу пробелы в резюме', 'дописываю правдоподобные факты', 'сверяю с опытом и цифрами', 'заполняю поля резюме'];
function rsRecruiterSvg(gid) {
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A99BFF"/><stop offset="1" stop-color="#6C5CE0"/></linearGradient></defs><path class="rs-ag-zap" d="M51 8.5l1.4 3.3 3.4 1.3-3.4 1.4L51 17.8l-1.4-3.3-3.4-1.4 3.4-1.3z" fill="#FFC233"/><path d="M30 14V9.6" stroke="#A99BFF" stroke-width="2.4" stroke-linecap="round"/><circle cx="30" cy="7.8" r="2.6" fill="#FFC233"/><rect x="9" y="14" width="42" height="35" rx="12" fill="url(#${gid})"/><path d="M23.5 14.5l6.5 5.2 6.5-5.2" fill="none" stroke="#EEF0FF" stroke-width="1.8" stroke-linejoin="round"/><path d="M30 20.5l2.2-1.5 2.2 1.5-1.3 8.2-1-1-1 1z" fill="#FFC861"/><ellipse cx="23.5" cy="28.5" rx="4.3" ry="4.8" fill="#fff"/><ellipse cx="38.5" cy="28.5" rx="4.3" ry="4.8" fill="#fff"/><circle cx="24.2" cy="29.3" r="2" fill="#1B1712"/><circle cx="39.2" cy="29.3" r="2" fill="#1B1712"/><circle cx="23.5" cy="28.5" r="6.1" fill="none" stroke="#2D3490" stroke-width="1.7"/><circle cx="38.5" cy="28.5" r="6.1" fill="none" stroke="#2D3490" stroke-width="1.7"/><path d="M29.6 27.8q1.9-1.2 3.8 0" stroke="#2D3490" stroke-width="1.4" fill="none"/><path d="M26 38.2q4 2.7 8 0" stroke="#1B1712" stroke-width="1.7" fill="none" stroke-linecap="round"/><circle cx="14.5" cy="34.5" r="2" fill="#FF4F6D" opacity=".5"/><circle cx="46.5" cy="34.5" r="2" fill="#FF4F6D" opacity=".5"/><g><path d="M47 41.5l4.5-3.2" stroke="#A99BFF" stroke-width="2.6" stroke-linecap="round"/><circle cx="53" cy="43" r="6.6" fill="rgba(190,220,255,.22)" stroke="#E6EDF5" stroke-width="2"/><path d="M58 48l4.2 4.2" stroke="#E6EDF5" stroke-width="2.8" stroke-linecap="round"/></g></svg>`;
}
let rsMascotSeq = 0;
function rsMascot(mood) {
  const hub = window.CJAppsHub;
  if (hub && typeof hub.buddy === 'function') return hub.buddy('recruit', mood || 'idle', 'Рекрутёр');
  if (hub && typeof hub.kase === 'function') return hub.kase(mood || 'idle', 'Рекрутёр');
  return rsRecruiterSvg('rsM' + (++rsMascotSeq));
}
const RS_FLAME = `<svg class="rs-flame-svg" viewBox="0 0 64 82" aria-hidden="true"><defs><linearGradient id="rsFl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF2E3D"/><stop offset=".55" stop-color="#FF7A1A"/><stop offset="1" stop-color="#FFC233"/></linearGradient><linearGradient id="rsFlIn" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF9D3C"/><stop offset="1" stop-color="#FFF0A8"/></linearGradient></defs><path class="rs-fl-o" fill="url(#rsFl)" d="M32 3c2 11 17 17 17 36a17 17 0 0 1-34 0c0-10 4.5-15 7-20 1 5 3.4 7.5 7.2 7.5C27 18 30 9 32 3Z"/><path class="rs-fl-i" fill="url(#rsFlIn)" d="M32 33c1.2 6 8.5 10 8.5 18a8.5 8.5 0 0 1-17 0c0-5 2.4-8 4-10.4.6 2.4 1.8 3.8 3.8 3.8-1.2-5-.2-8.5.7-11.4Z"/></svg>`;

function rsState() { return RS.states[RS.kind] || (RS.states[RS.kind] = {}); }
function rsAgent(S) {
  return S.agent || (S.agent = { busy: false, error: '', result: null, editing: false, rebuildBusy: false, msg: '', rebuildError: '', undoKind: '' });
}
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

function rsChatQMeta(S) {
  const qs = S.questions || [], ans = S.answers || {}, sk = S.skipped || {};
  let answered = 0, done = 0;
  qs.forEach((_, i) => {
    const has = !!String(ans[String(i)] || '').trim();
    if (has) answered++;
    if (has || sk[String(i)]) done++;
  });
  return { total: qs.length, answered, done, allDone: qs.length > 0 && done === qs.length };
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
  return `<div class="rs-dossier-top">
      <button type="button" class="rs-back" data-rs-act="close-review">${ic('back', 15)} К резюме</button>
      <span class="rs-dossier-title">Разбор резюме</span>
    </div>
    <div class="rs-dossier">
    <div class="rs-dossier-tab" aria-hidden="true"><span>РАЗБОР-ДОСЬЕ</span><small>${m.words || 0} слов · ${m.sections_found || 0}/${(m.sections || []).length} разделов</small></div>
    <div class="rs-result">
      <div class="rs-result-top">
        ${rsScoreHtml(a.score)}
        <div class="rs-verdict"><span class="rs-kicker">РЕКРУТЁР ПРОЖАРИЛ</span><h3>${esc(a.verdict)}</h3><p>${esc(a.summary)}</p></div>
      </div>
      ${metrics}
      <div class="rs-sections">${sections}</div>
      <div class="rs-result-grid">${strengths}<div class="rs-right-col">${wins}${keys}</div></div>
      ${issues}
      ${S.error ? `<p class="rs-err">${esc(S.error)}</p>` : ''}
    </div>
    </div>`;
}

function rsInvField(label, field, value, rows) {
  return `<label class="rs-inv-f"><span>${label}</span><textarea rows="${rows || 2}" data-rs-inv-field="${field}">${esc(value || '')}</textarea></label>`;
}

function rsInvFormHtml(doc, text) {
  if (!doc) return `<label class="rs-inv-f"><span>Текст резюме</span><textarea rows="14" data-rs-inv-text>${esc(text || '')}</textarea></label>`;
  const exp = (doc.experience || []).map((j, i) => `<div class="rs-inv-item">
      <div class="rs-inv-row"><label class="rs-inv-f"><span>Компания</span><input data-rs-inv-exp="${i}" data-inv-key="company" value="${esc(j.company || '')}"></label>
      <label class="rs-inv-f"><span>Должность</span><input data-rs-inv-exp="${i}" data-inv-key="role" value="${esc(j.role || '')}"></label></div>
      <div class="rs-inv-row"><label class="rs-inv-f"><span>Период</span><input data-rs-inv-exp="${i}" data-inv-key="period" value="${esc(j.period || '')}"></label>
      <label class="rs-inv-f"><span>Город</span><input data-rs-inv-exp="${i}" data-inv-key="location" value="${esc(j.location || '')}"></label></div>
      <label class="rs-inv-f"><span>Пункты — по одному в строке</span><textarea rows="3" data-rs-inv-exp="${i}" data-inv-key="bullets">${esc((j.bullets || []).join('\n'))}</textarea></label>
    </div>`).join('');
  const edu = (doc.education || []).map((e, i) => `<div class="rs-inv-item">
      <div class="rs-inv-row"><label class="rs-inv-f"><span>Учебное заведение</span><input data-rs-inv-edu="${i}" data-inv-key="institution" value="${esc(e.institution || '')}"></label>
      <label class="rs-inv-f"><span>Специальность</span><input data-rs-inv-edu="${i}" data-inv-key="degree" value="${esc(e.degree || '')}"></label></div>
      <label class="rs-inv-f"><span>Годы</span><input data-rs-inv-edu="${i}" data-inv-key="period" value="${esc(e.period || '')}"></label>
    </div>`).join('');
  const prj = (doc.projects || []).map((p, i) => `<div class="rs-inv-item">
      <label class="rs-inv-f"><span>Проект</span><input data-rs-inv-prj="${i}" data-inv-key="name" value="${esc(p.name || '')}"></label>
      <label class="rs-inv-f"><span>Описание</span><textarea rows="2" data-rs-inv-prj="${i}" data-inv-key="description">${esc(p.description || '')}</textarea></label>
    </div>`).join('');
  return `<div class="rs-inv-form">
    <div class="rs-inv-row"><label class="rs-inv-f"><span>Имя</span><input data-rs-inv-field="name" value="${esc(doc.name || '')}"></label>
    <label class="rs-inv-f"><span>Должность</span><input data-rs-inv-field="role" value="${esc(doc.role || '')}"></label></div>
    ${rsInvField('Контакты — по одному в строке', 'contacts', (doc.contacts || []).join('\n'), 3)}
    ${rsInvField('О себе', 'summary', doc.summary, 3)}
    ${rsInvField('Навыки — через запятую или с новой строки', 'skills', (doc.skills || []).join(', '), 2)}
    ${exp ? `<div class="rs-inv-f"><span>Опыт работы</span>${exp}</div>` : ''}
    ${edu ? `<div class="rs-inv-f"><span>Образование</span>${edu}</div>` : ''}
    ${prj ? `<div class="rs-inv-f"><span>Проекты</span>${prj}</div>` : ''}
    ${rsInvField('Языки — по одному в строке', 'languages', (doc.languages || []).join('\n'), 2)}
    ${rsInvField('Дополнительно — по одному в строке', 'extra', (doc.extra || []).join('\n'), 2)}
  </div>`;
}

function rsAgentResultHtml(ag) {
  const res = ag.result, doc = res.doc, busy = ag.rebuildBusy;
  const items = res.invented || [];
  const inv = items.length
    ? `<div class="rs-invented-wrap"><div class="rs-sec-h"><b>Что придумал агент</b><small>${plural(items.length, 'факт', 'факта', 'фактов')} — проверьте перед заменой</small></div>
      <ul class="rs-invented">${items.map((x, i) => `<li style="--i:${i}">${ic('spark', 12)}<span>${esc(x)}</span></li>`).join('')}</ul></div>`
    : `<p class="rs-agent-note">Явно новых фактов не нашлось — агент только усилил формулировки.</p>`;
  const gaps = (res.gaps || []).length
    ? `<div class="rs-gaps"><span class="rs-kicker">ЧЕГО НЕ ХВАТАЛО В ИСТОРИИ</span><div>${res.gaps.map(g => `<span>${esc(g)}</span>`).join('')}</div></div>` : '';
  const edit = ag.editing
    ? rsInvFormHtml(doc, res.text)
    : `<div class="rs-rewrite-paper">${rsDocHtml(doc, res.text)}</div>`;
  return `<div class="rs-agent-res">
    ${inv}${gaps}
    <div class="rs-sec-h"><b>Готовое резюме</b><small>${doc ? 'поля можно поправить перед сборкой PDF' : 'текст можно поправить перед сборкой PDF'}</small>${doc ? `<button type="button" class="rs-link rs-inv-edit" data-rs-act="inv-edit">${ag.editing ? 'Готово' : 'Редактировать поля'}</button>` : ''}</div>
    ${edit}
    <div class="rs-actions rs-rewrite-acts">
      <button type="button" class="rs-btn ghost" data-rs-act="inv-rebuild" data-mode="download" ${busy ? 'disabled' : ''}>${ic('file', 14)} Скачать PDF</button>
      <button type="button" class="rs-btn outline" data-rs-act="inv-rebuild" data-mode="save" ${busy ? 'disabled' : ''}>Положить рядом в веер</button>
      ${RSD_SLOT[RS.kind] ? `<button type="button" class="rs-btn fire" data-rs-act="inv-rebuild" data-mode="replace" ${busy ? 'disabled' : ''}>${busy ? 'Собираю PDF…' : 'Заменить этот лист'}</button>` : ''}
    </div>
    ${ag.msg ? `<p class="rs-okmsg">${esc(ag.msg)} ${ag.undoKind ? `<button type="button" class="rs-link" data-rs-act="undo" data-kind="${ag.undoKind}">Отменить замену</button>` : ''}</p>` : ''}
    ${ag.rebuildError ? `<p class="rs-err">${esc(ag.rebuildError)}</p>` : ''}
  </div>`;
}

function rsAgentHtml(S) {
  const ag = rsAgent(S), busy = ag.busy;
  if (!busy && !ag.error && !ag.result) return '';
  const stage = RS_AGENT_STAGES[Math.min(RS.agentStage, RS_AGENT_STAGES.length - 1)];
  const run = busy ? `<div class="rs-agent-run" role="status"><span class="rs-agent-run-bot">${ic('spark', 14)}</span><span class="rs-agent-run-t">${esc(stage)}<i></i><i></i><i></i></span></div>` : '';
  return `<div class="rs-agent rs-agent-out${busy ? ' is-busy' : ''}" aria-live="polite">
    ${run}
    ${ag.error ? `<p class="rs-err">${esc(ag.error)}</p>` : ''}
    ${ag.result ? rsAgentResultHtml(ag) : ''}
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
  const fire = $('#rsFire'), root = $('#rsRoot'); if (!fire) return;
  const S = rsState(), on = !!S.roast && !S.roasting && !RSD.split && !!S.review;
  if (!on && root) root.classList.remove('is-review');
  const opening = on && fire.hidden && !!root && root.classList.contains('is-review');
  if (!opening) fire.classList.remove('is-unfold');
  fire.hidden = !on;
  fire.innerHTML = on ? rsRoastResultHtml(S) : '';
  if (opening) {
    fire.classList.add('is-unfold');
    clearTimeout(RS.unfoldTimer);
    RS.unfoldTimer = setTimeout(() => fire.classList.remove('is-unfold'), 1400);
  }
  rsChatUpdate();
}

// разбор открывается отдельной страницей: веер уходит, досье плавно раскрывается
function rsReview(kind) {
  const key = kind || RS.kind;
  const S = RS.states[key] || (RS.states[key] = {});
  if (!S.roast || S.roasting) return;
  const root = $('#rsRoot'); if (!root) return;
  if (root.classList.contains('is-review')) { rsSyncFire(); return; }
  if (RSD.split) RSD.split = null;
  RS.kind = key; S.review = true;
  RSD.open = key;
  rsDeckSync();
  clearTimeout(RS.reviewTimer);
  RS.viewAnim?.cancel(); RS.viewAnim = null;
  const finish = () => {
    RS.viewAnim?.cancel(); RS.viewAnim = null;
    root.classList.add('is-review');
    rsSyncFire();
    window.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' });
  };
  const view = $('#rsDeckView');
  if (view && !REDUCE) {
    RS.viewAnim = view.animate([
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(-14px) scale(.985)' }
    ], { duration: 260, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
    RS.reviewTimer = setTimeout(finish, 210);
  } else finish();
}

function rsBackToDeck() {
  const root = $('#rsRoot'); if (!root || !root.classList.contains('is-review')) return;
  rsEditorClose(true);
  clearTimeout(RS.reviewTimer);
  RS.viewAnim?.cancel(); RS.viewAnim = null;
  const S = RS.states[RS.kind]; if (S) S.review = false;
  root.classList.remove('is-review');
  rsSyncFire();
  rsDeckSync();
  const view = $('#rsDeckView');
  if (view && !REDUCE) view.animate([
    { opacity: 0, transform: 'translateY(16px) scale(.985)' },
    { opacity: 1, transform: 'none' }
  ], { duration: 360, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  window.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' });
}

function rsPaint() {
  const root = $('#rsRoot'); if (!root) return;
  if (RS.err || !RS.data) {
    root.innerHTML = RS.err ? `<div class="rs-errbox"><b>Резюме не загрузились</b><p>${esc(RS.err)}</p><button type="button" class="rs-btn outline" data-rs-act="reload">Повторить</button></div>`
      : `<div class="rs-loading">${spinner('Достаю резюме…')}</div>`;
    return;
  }
  if (!$('#rsDeck')) {
    root.innerHTML = `<div class="rs-deck-view" id="rsDeckView"><header class="rs-top"><h1>Резюме</h1><button type="button" class="rs-btn outline" id="rsAdd" data-rs-act="pick">${ic('plus', 15)} Добавить PDF</button></header>
      <input type="file" id="rsInput" accept="application/pdf,.pdf" hidden>
      <div class="rs-deck" id="rsDeck" role="group" aria-label="Ваши резюме"></div><div class="rs-bar" id="rsBar"></div><div id="rsHh"></div></div>
      <section class="rs-fire" id="rsFire" aria-label="Разбор резюме" hidden></section>`;
  }
  const S0 = rsState();
  root.classList.toggle('is-review', !!(S0.review && S0.roast && !S0.roasting && !RSD.split));
  rsDeckSync(); rsScan(); rsSyncFire();
  $('#rsHh').innerHTML = rsHhHtml();
  rsChatUpdate();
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
  rsEditorClose(true);
  S.roasting = true; S.roast = null; S.review = false; S.questions = null; S.answers = {}; S.skipped = {}; S.vacancy = ''; S.rewrite = null; S.rewriteError = ''; S.qError = ''; S.undoKind = ''; S.error = ''; S.rebuildMsg = ''; S.rebuildError = ''; S.agent = null;
  if (S.chat) { S.chat.open = false; S.chat.run++; S.chat.busy = false; S.chat.autoBusy = false; S.chat.asking = null; }
  S.chat = null;
  clearInterval(RS.agentTimer); RS.agentTimer = 0; clearTimeout(RS.unfoldTimer); clearTimeout(RS.reviewTimer); RS.viewAnim?.cancel(); RS.viewAnim = null;
  $('#rsRoot')?.classList.remove('is-review');
  rsOpen(kind); rsDeckSync();
  rsStartStages();
  $('#rsDeck').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' });
  const started = Date.now();
  try {
    const res = await rsApi('resume/roast', 'POST', { kind });
    const wait = REDUCE ? 0 : Math.max(0, 3200 - (Date.now() - started));
    if (wait) await new Promise(r => setTimeout(r, wait));
    S.roast = res; S.review = false;
  } catch (e) { S.error = e.message || 'ИИ не ответил'; }
  S.roasting = false; clearInterval(RS.timer); RS.timer = 0;
  if (cur === 'resume') rsPaint();
}

function rsFetchQuestions(S) {
  if (S.questions && S.questions.length) return Promise.resolve(true);
  if (S.qPromise) return S.qPromise;
  const kind = RS.kind;
  S.qBusy = true; S.qError = '';
  S.qPromise = rsApi('resume/questions', 'POST', { kind })
    .then(res => { S.questions = res.questions || []; S.answers = S.answers || {}; return !!(S.questions.length); })
    .catch(e => { S.qError = e.message || 'ИИ не ответил'; return false; })
    .finally(() => {
      S.qBusy = false; S.qPromise = null;
      if (cur === 'resume') { rsSyncFire(); rsChatUpdate(); }
    });
  rsSyncFire();
  return S.qPromise;
}

async function rsQuestions() {
  await rsFetchQuestions(rsState());
  rsSyncFire();
}

async function rsRewrite() {
  const S = rsState();
  if (S.rewriteBusy) return false;
  const answers = (S.questions || []).map((q, i) => ({ question: q, answer: String((S.answers || {})[String(i)] || '').trim() })).filter(x => x.answer);
  if (!answers.length) { S.rewriteError = 'Ответьте хотя бы на один вопрос — хотя бы одну цифру или факт.'; rsSyncFire(); return false; }
  S.rewriteBusy = true; S.rewriteError = ''; rsSyncFire();
  try {
    S.rewrite = await rsApi('resume/rewrite', 'POST', { kind: RS.kind, answers, vacancy: S.vacancy || '' });
  } catch (e) { S.rewriteError = e.message || 'ИИ не ответил'; }
  S.rewriteBusy = false; rsSyncFire();
  return !!S.rewrite;
}

function rsAgentStartStages(ag, onStage) {
  clearInterval(RS.agentTimer); RS.agentStage = 0;
  if (onStage) onStage(RS_AGENT_STAGES[0]);
  RS.agentTimer = setInterval(() => {
    if (!ag || !ag.busy) { clearInterval(RS.agentTimer); RS.agentTimer = 0; return; }
    RS.agentStage = Math.min(RS_AGENT_STAGES.length - 1, RS.agentStage + 1);
    const el = $('#rsFire .rs-agent-run-t');
    if (el && el.firstChild) el.firstChild.textContent = RS_AGENT_STAGES[RS.agentStage];
    if (onStage) onStage(RS_AGENT_STAGES[RS.agentStage]);
  }, 3200);
}

async function rsInvent(opts) {
  const S = rsState(), ag = rsAgent(S);
  if (ag.busy) return null;
  ag.busy = true; ag.error = ''; ag.editing = false; ag.msg = ''; ag.rebuildError = '';
  rsAgentStartStages(ag, opts && opts.onStage); rsSyncFire();
  const started = Date.now();
  try {
    const analysis = S.roast?.analysis || {};
    const keywords = (analysis.keywords || []).join(', ');
    const issues = (analysis.issues || []).map(x => [x.title, x.fix].filter(Boolean).join(' — ')).filter(Boolean);
    const quick_wins = analysis.quick_wins || [];
    const res = await rsApi('resume/invent', 'POST', { kind: RS.kind, mode: 'auto', vacancy: S.vacancy || '', keywords, issues, quick_wins, verdict: analysis.verdict || '' });
    const wait = REDUCE ? 0 : Math.max(0, 1600 - (Date.now() - started)); // дадим шагам агента проиграться
    if (wait) await new Promise(r => setTimeout(r, wait));
    ag.result = res;
  } catch (e) { ag.error = e.message || 'ИИ не ответил'; }
  ag.busy = false; clearInterval(RS.agentTimer); RS.agentTimer = 0;
  if (cur === 'resume') rsSyncFire();
  return ag.result;
}

async function rsInvRebuild(mode) {
  const S = rsState(), ag = rsAgent(S);
  if (ag.rebuildBusy || !ag.result) return;
  ag.rebuildBusy = true; ag.msg = ''; ag.rebuildError = ''; rsSyncFire();
  try {
    const res = await rsApi('resume/rebuild', 'POST', { kind: RS.kind, doc: ag.result.doc, text: ag.result.text, mode });
    if (mode === 'download') {
      rsDownload(res.pdf_base64, res.filename);
      ag.msg = 'PDF готов — скачивание началось';
    } else if (mode === 'save') {
      ag.msg = `Сохранено как новый файл: ${res.filename}`;
      toast('Новый лист лёг в веер');
      await rsLoad(true);
    } else {
      ag.msg = 'Резюме заменено — старый файл можно вернуть кнопкой «Отменить замену»';
      ag.undoKind = RS.kind;
      toast('Резюме заменено');
      await rsLoad(true);
    }
  } catch (e) { ag.rebuildError = e.message || 'Не удалось собрать PDF'; }
  ag.rebuildBusy = false;
  if (cur === 'resume') rsPaint();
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
    Object.keys(RS.states).forEach(k => {
      const S = RS.states[k];
      S.undoKind = ''; S.rebuildMsg = ''; S.rebuildError = '';
      if (S.agent) { S.agent.undoKind = ''; S.agent.msg = ''; S.agent.rebuildError = ''; }
    });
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

// ── агент-рекрутёр: плавающий значок и боковой чат с вопросами ──────────
let rsChatSeq = 0;
const RS_CHAT_ACKS = ['Записал — это точно усилит резюме.', 'Отлично, добавлю этот факт в лист.', 'Понял, хороший факт для резюме.', 'Принял — это тоже учту.', 'Супер, пойдёт в дело.'];
const RS_CHAT_SKIP = /^(не\s*знаю|не\s*помню|не\s*уверен[а]?|хз|пропуст(ить|и)|skip|пас|не\s*важно|без\s*разницы)[\s.!?,]*$/i;

function rsChat(S) {
  return S.chat || (S.chat = { open: false, started: false, msgs: [], busy: false, asking: null, run: 0, autoBusy: false, finished: false });
}
function rsChatNextIndex(S) {
  const qs = S.questions || [], ans = S.answers || {}, sk = S.skipped || {};
  for (let i = 0; i < qs.length; i++) {
    if (String(ans[String(i)] || '').trim() || sk[String(i)]) continue;
    return i;
  }
  return qs.length;
}
function rsChatTime() {
  return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function rsChatEnsure() {
  if ($('#rsChatHost')) return;
  const screen = $('#resume'); if (!screen) return;
  const node = el(`<div id="rsChatHost" class="rs-chat-host">
    <div class="rs-agent-fab" id="rsAgentFab">
      <span class="rs-fab-tip" id="rsFabTip">Пара вопросов</span>
      <button type="button" class="rs-fab-btn" data-rs-act="chat-toggle" aria-label="Открыть чат с рекрутёром" title="Чат с рекрутёром"><span class="rs-fab-mascot" id="rsFabMascot" aria-hidden="true">${rsMascot('idle')}</span><i class="rs-fab-badge" id="rsFabBadge" hidden></i></button>
    </div>
    <aside class="rs-chat-panel" id="rsChatPanel" aria-label="Чат с рекрутёром" aria-hidden="true">
      <header class="rs-chat-head">
        <span class="rs-chat-mark" aria-hidden="true"><b>HR</b><i></i></span>
        <div class="rs-chat-title"><b>Рекрутёр</b><small id="rsChatSub">разбор резюме</small></div>
        <button type="button" class="rs-chat-auto" id="rsChatAutoBtn" data-rs-act="chat-auto" title="Придумать недостающие факты по аналитике откликов и отказов">${ic('spark', 14)}<span>Автоматически</span></button>
        <button type="button" class="rs-chat-x" data-rs-act="chat-close" aria-label="Закрыть чат" title="Закрыть">${ic('x', 18)}</button>
      </header>
      <div class="rs-chat-body" id="rsChatBody" role="log" aria-live="polite" aria-relevant="additions"></div>
      <form class="rs-chat-foot" id="rsChatForm" autocomplete="off">
        <textarea id="rsChatInput" class="rs-chat-input" rows="1" maxlength="1200" placeholder="Ваш ответ…" aria-label="Ответ рекрутёру"></textarea>
        <button type="submit" class="rs-chat-send" id="rsChatSend" aria-label="Отправить ответ">${ic('send', 17)}</button>
      </form>
    </aside>
  </div>`);
  screen.append(node);
  const input = $('#rsChatInput'), form = $('#rsChatForm');
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); rsChatSubmit(); }
  });
  form.addEventListener('submit', e => { e.preventDefault(); rsChatSubmit(); });
}

function rsChatMsgHtml(m, full) {
  if (m.role === 'user') {
    return `<div class="rs-cmsg me" data-mid="${m.id}"><div class="rs-cb">${esc(m.text)}</div><small class="rs-ctime">Вы · ${esc(m.t || '')}</small></div>`;
  }
  const noAva = m.showAv === false;
  const av = noAva ? '' : `<span class="rs-cava" aria-hidden="true">${rsMascot(m.card ? 'done' : 'idle')}</span>`;
  if (m.card) {
    return `<div class="rs-cmsg agent is-card${noAva ? ' no-ava' : ''}" data-mid="${m.id}">${av}<div class="rs-cbody">${m.kicker ? `<span class="rs-cstep">${esc(m.kicker)}</span>` : ''}<div class="rs-cb">${m.html || ''}</div></div><small class="rs-ctime">Рекрутёр · ${esc(m.t || '')}</small></div>`;
  }
  return `<div class="rs-cmsg agent${m.qIndex != null ? ' is-q' : ''}${noAva ? ' no-ava' : ''}" data-mid="${m.id}">${av}<div class="rs-cbody">${m.qIndex != null ? `<span class="rs-cstep">Вопрос ${m.qNum} из ${m.total}</span>` : ''}<div class="rs-cb">${full ? esc(m.text || '') : ''}</div></div><small class="rs-ctime">Рекрутёр · ${esc(m.t || '')}</small></div>`;
}

function rsChatBodyEl() { return $('#rsChatBody'); }
function rsChatScroll(smooth) {
  const body = rsChatBodyEl(); if (!body) return;
  if (smooth && !REDUCE) body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' });
  else body.scrollTop = body.scrollHeight;
}
function rsChatPush(S, msg) {
  const C = rsChat(S), prev = C.msgs[C.msgs.length - 1];
  msg.id = msg.id || ++rsChatSeq;
  msg.t = msg.t || rsChatTime();
  if (msg.role !== 'user') msg.showAv = !prev || prev.role !== 'agent';
  C.msgs.push(msg);
  return msg;
}
function rsChatRender(S) {
  const C = rsChat(S), body = rsChatBodyEl(); if (!body) return;
  let prev = null;
  C.msgs.forEach(m => { if (m.role !== 'user') m.showAv = !prev || prev.role !== 'agent'; prev = m; });
  body.innerHTML = C.msgs.map(m => rsChatMsgHtml(m, true)).join('');
  body.scrollTop = body.scrollHeight;
}
function rsChatMountCard(S, msg) {
  const body = rsChatBodyEl(); if (!body) return null;
  body.insertAdjacentHTML('beforeend', rsChatMsgHtml(msg, true));
  rsChatScroll(true);
  return body.lastElementChild;
}
function rsChatPushUser(S, text) {
  const C = rsChat(S), msg = rsChatPush(S, { role: 'user', text });
  if (C.open) {
    const body = rsChatBodyEl();
    if (body) { body.insertAdjacentHTML('beforeend', rsChatMsgHtml(msg, true)); rsChatScroll(true); }
  }
  return msg;
}
function rsChatStatus(S, text) {
  const body = rsChatBodyEl(); if (!body) return null;
  const node = el(`<div class="rs-cmsg agent is-status no-ava"><div class="rs-cbody"><div class="rs-cb rs-cstatus"><span class="rs-cstatus-t">${esc(text)}</span><span class="rs-ctyping" aria-label="Рекрутёр печатает"><i></i><i></i><i></i></span></div></div></div>`);
  body.append(node); rsChatScroll(false);
  return node;
}

async function rsChatSay(S, text, opts = {}) {
  const C = rsChat(S); if (!C.open) return false;
  const token = C.run;
  const msg = rsChatPush(S, { role: 'agent', text, qIndex: opts.qIndex, qNum: opts.qNum, total: opts.total });
  const body = rsChatBodyEl(); if (!body) return false;
  body.insertAdjacentHTML('beforeend', rsChatMsgHtml(msg, false));
  const node = body.lastElementChild, cb = node && node.querySelector('.rs-cb');
  if (!cb) return false;
  cb.innerHTML = '<span class="rs-ctyping" aria-label="Рекрутёр печатает"><i></i><i></i><i></i></span>';
  body.scrollTop = body.scrollHeight;
  if (REDUCE) { cb.textContent = text || ''; body.scrollTop = body.scrollHeight; return true; }
  await new Promise(r => setTimeout(r, opts.delay ?? 260));
  if (C.run !== token || !C.open) return false;
  const chars = Array.from(text || ''), step = Math.max(1, Math.ceil(chars.length / 110));
  await new Promise(resolve => {
    let i = 0; cb.textContent = '';
    const timer = setInterval(() => {
      if (C.run !== token || !C.open || !cb.isConnected) { clearInterval(timer); resolve(); return; }
      i = Math.min(chars.length, i + step);
      cb.textContent = chars.slice(0, i).join('');
      body.scrollTop = body.scrollHeight;
      if (i >= chars.length) { clearInterval(timer); resolve(); }
    }, 18);
  });
  return C.run === token && C.open;
}

async function rsChatAsk(S, i, lead) {
  const C = rsChat(S); if (!C.open || !S.questions || !S.questions[i]) return;
  const token = C.run;
  C.busy = true; C.asking = null; rsChatUpdate();
  if (lead) {
    const ok = await rsChatSay(S, lead, { delay: 150 });
    if (!ok || C.run !== token) return;
  }
  const ok = await rsChatSay(S, S.questions[i], { qIndex: i, qNum: i + 1, total: S.questions.length, delay: 220 });
  if (!ok || C.run !== token) return;
  C.asking = i; C.busy = false; rsChatUpdate();
  if (C.open) $('#rsChatInput')?.focus({ preventScroll: true });
}

function rsChatFinishHtml(S) {
  const meta = rsChatQMeta(S);
  if (S.rewrite) {
    const rw = S.rewrite;
    const warn = (rw.check || []).length ? `<p class="rs-cwarn">Проверь цифры: ${rw.check.map(esc).join(', ')} — их не было в исходном резюме и ответах.</p>` : '';
    return `<div class="rs-ccard is-done"><span class="rs-cdone-h">${ic('check', 13)} Готово</span><b>Резюме пересобрано по фактам</b><p>Только то, что было в твоём резюме и ответах.</p>${warn}<div class="rs-cacts"><button type="button" class="rs-btn fire" data-rs-act="editor-open" data-editor="rewrite">${ic('resume', 14)} Открыть в досье</button><button type="button" class="rs-btn outline" data-rs-act="rebuild" data-mode="download">${ic('download', 14)} Скачать PDF</button></div></div>`;
  }
  if (meta.answered > 0) {
    return `<div class="rs-ccard"><b>Ответы у меня</b><p>Нажми — пересоберу резюме только по твоим фактам, без выдумок.</p><div class="rs-cacts"><button type="button" class="rs-btn fire" data-rs-act="rewrite">${ic('spark', 14)} Пересобрать резюме</button></div></div>`;
  }
  return `<div class="rs-ccard"><b>Можно и автоматически</b><p>Ответов нет — нажми «Автоматически» вверху: дополню резюме по аналитике откликов и отказов.</p></div>`;
}

async function rsChatFinish(S, announce) {
  const C = rsChat(S); if (!C.open) return;
  const token = C.run;
  const existing = C.msgs.find(m => m.kind === 'finish');
  if (existing) {
    const html = rsChatFinishHtml(S);
    if (existing.html !== html) { existing.html = html; rsChatRender(S); }
    C.busy = false; rsChatUpdate(); return;
  }
  if (announce && !C.finishIntro) {
    C.finishIntro = true;
    C.busy = true; rsChatUpdate();
    const meta = rsChatQMeta(S);
    const line = S.rewrite
      ? 'Ответы собраны — резюме уже пересобрано. Можно открыть его в досье или скачать PDF.'
      : meta.answered > 0
        ? 'Готово, все ответы собраны. Могу пересобрать резюме только по твоим фактам — без выдумок.'
        : 'Вопросы пройдены. Ответов нет — нажми «Автоматически» вверху, и я дополню резюме по аналитике откликов и отказов.';
    const ok = await rsChatSay(S, line, { delay: 170 });
    if (!ok || C.run !== token) return;
  }
  if (C.run !== token || !C.open) return;
  const msg = rsChatPush(S, { role: 'agent', kind: 'finish', card: true, html: rsChatFinishHtml(S) });
  rsChatMountCard(S, msg);
  C.finished = true; C.busy = false; C.asking = null; rsChatUpdate();
}

async function rsChatStart(S) {
  const C = rsChat(S); if (!C.open) return;
  const token = C.run;
  C.busy = true; C.asking = null; rsChatUpdate();
  if (!C.started) {
    C.started = true;
    const ok = await rsChatSay(S, 'Привет! Я рекрутёр. У меня к тебе пара вопросов — ответы усилят резюме фактами, цифрами и стеком.', { delay: 180 });
    if (!ok || C.run !== token) return;
  }
  if (!S.roast || S.roasting) {
    if (!C.msgs.some(m => m.kind === 'guide')) {
      const html = `<div class="rs-ccard"><b>Сначала прожарь резюме</b><p>После разбора я задам вопросы, которые усилят лист, и покажу, чего не хватает.</p><div class="rs-cacts"><button type="button" class="rs-btn fire" data-rs-act="chat-roast">${ic('spark', 14)} Прожарить</button></div></div>`;
      const msg = rsChatPush(S, { role: 'agent', kind: 'guide', card: true, html });
      if (C.open) rsChatMountCard(S, msg);
    }
    C.busy = false; rsChatUpdate(); return;
  }
  if (!C.roastIntro) {
    C.roastIntro = true;
    const ok = await rsChatSay(S, 'Можно отвечать прямо здесь, в чате. Или нажми «Автоматически» вверху — сам дополню недостающее по аналитике откликов и отказов.', { delay: 160 });
    if (!ok || C.run !== token) return;
  }
  if (!S.questions || !S.questions.length) {
    const status = rsChatStatus(S, 'готовлю вопросы под твоё резюме…');
    const ok = await rsFetchQuestions(S);
    status?.remove();
    if (C.run !== token || !C.open) return;
    if (!ok) {
      C.busy = false; rsChatUpdate();
      const msg = rsChatPush(S, { role: 'agent', kind: 'error', card: true, html: `<div class="rs-ccard is-err"><b>Вопросы не загрузились</b><p>${esc(S.qError || 'ИИ не ответил')}</p><div class="rs-cacts"><button type="button" class="rs-btn outline" data-rs-act="chat-retry">${ic('refresh', 14)} Попробовать снова</button></div></div>` });
      if (C.open) rsChatMountCard(S, msg);
      return;
    }
  }
  if (C.run !== token || !C.open) return;
  const idx = rsChatNextIndex(S), total = S.questions.length;
  if (idx >= total) {
    C.busy = false; rsChatUpdate();
    await rsChatFinish(S, !C.msgs.some(m => m.kind === 'finish'));
    return;
  }
  if (C.msgs.some(m => m.qIndex === idx)) {
    C.busy = false; C.asking = idx; rsChatUpdate();
    if (C.open) $('#rsChatInput')?.focus({ preventScroll: true });
    return;
  }
  C.busy = false;
  await rsChatAsk(S, idx);
}

function rsChatSubmit() {
  const S = rsState(), C = S.chat;
  if (!C || !C.open || C.busy || C.autoBusy || C.asking == null) return;
  const input = $('#rsChatInput'); if (!input) return;
  const text = input.value.trim(); if (!text) return;
  const i = C.asking, token = C.run;
  input.value = ''; input.style.height = 'auto';
  const skip = RS_CHAT_SKIP.test(text);
  if (skip) { S.skipped = S.skipped || {}; S.skipped[String(i)] = true; }
  else { S.answers = S.answers || {}; S.answers[String(i)] = text; }
  rsChatPushUser(S, text);
  C.asking = null; C.busy = true; rsChatUpdate();
  rsSyncFire();
  const after = async () => {
    const next = rsChatNextIndex(S), total = (S.questions || []).length;
    const ack = skip ? 'Ничего, пропустим.' : RS_CHAT_ACKS[i % RS_CHAT_ACKS.length];
    if (next >= total) {
      const ok = await rsChatSay(S, ack, { delay: 130 });
      if (!ok || C.run !== token) return;
      C.busy = false; rsChatUpdate();
      await rsChatFinish(S, true);
    } else {
      C.busy = false; rsChatUpdate();
      await rsChatAsk(S, next, skip ? 'Ничего, пропустим — при желании нажми «Автоматически», я дополню сам.' : ack);
    }
  };
  after();
}

async function rsChatRewrite() {
  const S = rsState(), C = S.chat;
  if (S.rewriteBusy) return;
  const meta = rsChatQMeta(S);
  if (!meta.answered) {
    if (!C || !C.open) rsChatOpen();
    const CC = S.chat;
    if (CC && CC.open && CC.started && !CC.busy && !CC.autoBusy) {
      const token = CC.run;
      CC.busy = true; rsChatUpdate();
      const ok = await rsChatSay(S, 'Сначала ответь хотя бы на один вопрос — потом пересоберу резюме по твоим фактам.', { delay: 160 });
      if (ok && CC.run === token) { CC.busy = false; rsChatUpdate(); }
    } else if (!CC || !CC.open) toast('Сначала ответьте на вопросы в чате');
    return;
  }
  if (!C || !C.open || !C.started) { await rsRewrite(); return; }
  const token = C.run;
  C.busy = true; C.asking = null; rsChatUpdate();
  const status = rsChatStatus(S, 'переписываю резюме по твоим ответам…');
  const ok = await rsRewrite();
  status?.remove();
  if (C.run !== token || !C.open) return;
  C.msgs = C.msgs.filter(m => m.kind !== 'finish');
  if (ok && S.rewrite) rsChatPush(S, { role: 'agent', kind: 'finish', card: true, html: rsChatFinishHtml(S) });
  else rsChatPush(S, { role: 'agent', text: S.rewriteError || 'Не получилось пересобрать резюме.' });
  rsChatRender(S);
  C.busy = false; rsChatUpdate(); rsChatScroll(true);
}

function rsChatAutoCardHtml(res) {
  const items = res.invented || [], gaps = res.gaps || [];
  const gapsHtml = gaps.length ? `<span class="rs-ckick">ЧЕГО НЕ ХВАТАЛО В ИСТОРИИ</span><div class="rs-cgaps">${gaps.map(g => `<span>${esc(g)}</span>`).join('')}</div>` : '';
  const inv = items.length
    ? `<div class="rs-csub"><span class="rs-ckick">ЧТО ПРИДУМАЛ АГЕНТ</span><ul class="rs-cinv">${items.map(x => `<li>${ic('spark', 11)}<span>${esc(x)}</span></li>`).join('')}</ul></div>`
    : `<p>Явно новых фактов не нашлось — агент усилил формулировки.</p>`;
  return `<div class="rs-ccard is-done"><span class="rs-cdone-h">${ic('spark', 13)} Автоматически</span><b>Резюме дополнено по аналитике</b>${gapsHtml}${inv}<p>Проверь придуманное перед заменой листа — поля можно поправить в досье.</p><div class="rs-cacts"><button type="button" class="rs-btn fire" data-rs-act="editor-open" data-editor="agent">${ic('resume', 14)} Открыть в досье</button><button type="button" class="rs-btn outline" data-rs-act="inv-rebuild" data-mode="download">${ic('download', 14)} Скачать PDF</button></div></div>`;
}

async function rsChatAuto() {
  const S = rsState(), C = S.chat, ag = rsAgent(S);
  if (!C || !C.open || C.autoBusy || ag.busy) return;
  if (!S.roast || S.roasting) { toast(S.roasting ? 'Резюме ещё прожаривается' : 'Сначала прожарьте резюме'); return; }
  let redraw = false;
  if (C.busy) { C.run++; C.busy = false; C.asking = null; redraw = true; }
  if (C.msgs.some(m => m.kind === 'auto')) { C.msgs = C.msgs.filter(m => m.kind !== 'auto'); redraw = true; }
  $$('#rsChatBody .rs-cmsg.is-status').forEach(n => n.remove());
  if (redraw) rsChatRender(S);
  C.autoBusy = true; C.asking = null; rsChatUpdate();
  const status = rsChatStatus(S, RS_AGENT_STAGES[0]);
  const res = await rsInvent({ onStage: step => { const t = status?.querySelector('.rs-cstatus-t'); if (t) t.textContent = step; } });
  status?.remove();
  C.autoBusy = false;
  if (res) {
    const msg = rsChatPush(S, { role: 'agent', kind: 'auto', card: true, html: rsChatAutoCardHtml(res) });
    if (C.open) rsChatMountCard(S, msg);
  } else {
    const msg = rsChatPush(S, { role: 'agent', text: ag.error || 'Не получилось придумать факты.' });
    if (C.open) rsChatRender(S);
  }
  rsChatUpdate();
  if (C.open) rsChatStart(S);
}

function rsChatRetry() {
  const S = rsState(), C = rsChat(S); if (!C.open) return;
  C.msgs = C.msgs.filter(m => m.kind !== 'error');
  rsChatRender(S);
  rsChatStart(S);
}

function rsChatOpen() {
  const S = rsState(), C = rsChat(S);
  if (!$('#rsRoot')?.classList.contains('is-review')) return;
  if (C.open) { rsChatUpdate(); return; }
  Object.keys(RS.states).forEach(k => {
    const st = RS.states[k];
    if (st && st !== S && st.chat) { st.chat.open = false; st.chat.run++; st.chat.busy = false; st.chat.asking = null; }
  });
  C.open = true; C.run++;
  rsChatUpdate();
  rsChatRender(S);
  rsChatStart(S);
  setTimeout(() => { if (C.open) $('#rsChatInput')?.focus({ preventScroll: true }); }, 380);
}

function rsChatClose() {
  const S = rsState(), C = S.chat; if (!C || !C.open) return;
  C.open = false; C.run++; C.busy = false; C.asking = null;
  rsChatUpdate();
  const fab = $('#rsAgentFab .rs-fab-btn'); if (fab) fab.focus({ preventScroll: true });
}

function rsChatReview() {
  const S = rsState();
  rsEditorOpen(S.rewrite ? 'rewrite' : 'agent');
}

function rsChatUpdate() {
  rsChatEnsure();
  const host = $('#rsChatHost'); if (!host) return;
  const S = rsState(), C = S.chat, open = !!(C && C.open);
  const root = $('#rsRoot');
  const inReview = !!(root && root.classList.contains('is-review')) && !!S.review && !!S.roast && !S.roasting && !RSD.split;
  const has = !!(RS.data && rsKeys().length) && inReview;
  if (!has && open) { C.open = false; C.run++; C.busy = false; C.asking = null; }
  if (!has && RS.editor) rsEditorClose(true);
  host.hidden = !has;
  host.classList.toggle('is-chat-open', open && has);
  const panel = $('#rsChatPanel');
  if (panel) {
    panel.classList.toggle('is-open', open && has);
    panel.setAttribute('aria-hidden', open && has ? 'false' : 'true');
  }
  const ag = rsAgent(S), meta = rsChatQMeta(S);
  const fabKase = $('#rsFabMascot .kase'); if (fabKase) fabKase.dataset.mood = S.rewrite ? 'done' : 'idle';
  const sub = $('#rsChatSub');
  if (sub) {
    let txt = 'разбор резюме';
    if (!S.roast) txt = 'сначала прожарь резюме';
    else if (S.roasting) txt = 'ждёт разбор';
    else if (S.qBusy || (C && C.busy && !(S.questions || []).length)) txt = 'готовит вопросы…';
    else if (!meta.total) txt = 'разбор резюме';
    else if (meta.allDone) txt = S.rewrite ? 'резюме пересобрано' : 'ответы собраны';
    else txt = `вопрос ${Math.min(rsChatNextIndex(S) + 1, meta.total)} из ${meta.total}`;
    sub.textContent = txt;
  }
  const auto = $('#rsChatAutoBtn');
  if (auto) {
    const busy = !!ag.busy || !!(C && C.autoBusy);
    auto.disabled = !S.roast || !!S.roasting || busy;
    auto.classList.toggle('is-busy', busy);
    auto.innerHTML = `${busy ? '<i class="rs-cdot"></i>' : ic('spark', 14)}<span>${busy ? 'Придумываю…' : 'Автоматически'}</span>`;
  }
  const tip = $('#rsFabTip');
  if (tip) {
    let tipText = '';
    if (has && S.roast && !S.roasting) {
      if (!meta.allDone) tipText = meta.done ? 'Продолжить вопросы' : 'Пара вопросов';
      else if (!S.rewrite) tipText = meta.answered ? 'Можно пересобрать' : '';
      else tipText = 'Открыть результат';
    }
    tip.textContent = tipText; tip.hidden = !tipText || (open && has);
  }
  const badge = $('#rsFabBadge');
  if (badge) {
    const n = meta.total ? meta.total - meta.done : 1;
    badge.hidden = !(has && S.roast && !S.roasting && n > 0 && !open);
    badge.textContent = meta.total ? (n > 9 ? '9+' : String(n)) : '?';
  }
  const fab = $('#rsAgentFab .rs-fab-btn');
  if (fab) fab.setAttribute('aria-label', open ? 'Закрыть чат с рекрутёром' : 'Открыть чат с рекрутёром');
  const input = $('#rsChatInput'), send = $('#rsChatSend');
  if (input) {
    const ready = open && has && !!C && !C.busy && !C.autoBusy && !!S.roast && !S.roasting && C.asking != null;
    input.disabled = !ready; if (send) send.disabled = !ready;
    input.placeholder = !S.roast ? 'Сначала прожарь резюме' : meta.allDone ? 'Все вопросы отвечены' : ready ? 'Ваш ответ…' : 'Рекрутёр печатает…';
  }
  window.crewLift?.();
}

// ── полноэкранное досье результата с редактированием ───────────────────
function rsEditorEnsure() {
  if ($('#rsEditorOv')) return;
  const phone = $('.phone'); if (!phone) return;
  phone.append(el('<div class="rs-editor-ov" id="rsEditorOv" role="dialog" aria-modal="true" aria-label="Резюме в досье" hidden></div>'));
}
function rsEditorTarget() {
  const ed = RS.editor, S = rsState(); if (!ed) return null;
  return ed.type === 'agent' ? (rsAgent(S).result || null) : (S.rewrite || null);
}
function rsEditorOpen(type) {
  const S = rsState(), edType = type === 'agent' ? 'agent' : 'rewrite';
  const target = edType === 'agent' ? rsAgent(S).result : S.rewrite;
  if (!target) { toast('Результат ещё не готов'); return; }
  clearTimeout(RS.editorTimer);
  RS.editor = { type: edType, from: document.activeElement, editing: false, invOpen: false };
  rsEditorEnsure();
  const ov = $('#rsEditorOv'); if (!ov) return;
  ov.hidden = false; ov.classList.remove('out');
  ov.innerHTML = rsEditorHtml();
  const sc = ov.querySelector('.rs-editor-scroll'); if (sc) sc.scrollTop = 0;
  const closeBtn = ov.querySelector('[data-rs-act="editor-close"]');
  setTimeout(() => {
    if (!RS.editor || !ov.isConnected || ov.hidden) return;
    const first = ov.querySelector('.rs-inv-form input, .rs-inv-form textarea') || closeBtn;
    first?.focus({ preventScroll: true });
  }, REDUCE ? 0 : 160);
}
function rsEditorClose(instant) {
  const ov = $('#rsEditorOv'), from = RS.editor && RS.editor.from;
  RS.editor = null;
  if (!ov) return;
  clearTimeout(RS.editorTimer);
  const finish = () => { ov.hidden = true; ov.innerHTML = ''; ov.classList.remove('out'); };
  if (instant || REDUCE) { finish(); return; }
  ov.classList.add('out');
  RS.editorTimer = setTimeout(finish, 230);
  if (from && from.isConnected) from.focus({ preventScroll: true });
}
function rsEditorPaint() {
  const ov = $('#rsEditorOv'); if (!ov || !RS.editor || ov.hidden) return;
  const scroll = ov.querySelector('.rs-editor-scroll')?.scrollTop || 0;
  ov.innerHTML = rsEditorHtml();
  const sc = ov.querySelector('.rs-editor-scroll'); if (sc) sc.scrollTop = scroll;
}
function rsEditorAgentInfo(res) {
  const items = res.invented || [], gaps = res.gaps || [];
  const gapsHtml = gaps.length ? `<div class="rs-gaps"><span class="rs-kicker">ЧЕГО НЕ ХВАТАЛО В ИСТОРИИ</span><div>${gaps.map(g => `<span>${esc(g)}</span>`).join('')}</div></div>` : '';
  const inv = items.length
    ? `<ul class="rs-invented">${items.map((x, i) => `<li style="--i:${i}">${ic('spark', 12)}<span>${esc(x)}</span></li>`).join('')}</ul><p class="rs-agent-note">Проверьте придуманное перед заменой листа.</p>`
    : `<p class="rs-agent-note">Явно новых фактов не нашлось — агент только усилил формулировки.</p>`;
  return gapsHtml + inv;
}
function rsEditorHtml() {
  const S = rsState(), ed = RS.editor, ag = rsAgent(S);
  if (!ed) return '';
  const isAgent = ed.type === 'agent';
  const res = isAgent ? ag.result : S.rewrite;
  if (!res) return '';
  const busy = isAgent ? ag.rebuildBusy : S.rebuildBusy;
  const msg = isAgent ? ag.msg : S.rebuildMsg;
  const errMsg = isAgent ? ag.rebuildError : S.rebuildError;
  const undoKind = isAgent ? ag.undoKind : S.undoKind;
  const doc = res.doc, text = res.text || '';
  const warn = ((!isAgent && res.check) || []).length
    ? `<div class="rs-warn"><b>Проверьте цифры:</b> ${res.check.map(esc).join(', ')} — этих чисел не было в исходном резюме и ответах. Если они настоящие, оставьте; если нет — уберите перед заменой.</div>` : '';
  const info = isAgent ? rsEditorAgentInfo(res, !!ed.invOpen) : '';
  const canReplace = !!RSD_SLOT[RS.kind];
  const body = ed.editing
    ? `<div class="rs-editor-form">${rsInvFormHtml(doc, text)}</div>`
    : `<div class="rs-editor-doc">${rsDocHtml(doc, text)}</div>`;
  return `<div class="rs-editor-top">
      <button type="button" class="rs-back" data-rs-act="editor-close">${ic('back', 15)} К чату</button>
      <span class="rs-dossier-title">Досье · редактирование</span>
    </div>
    <div class="rs-editor-scroll">
      <div class="rs-editor-paper">
        <div class="rs-editor-head">
          <span class="rs-editor-mascot" aria-hidden="true">${rsMascot(busy ? 'work' : 'done')}</span>
          <div class="rs-editor-title"><span class="rs-kicker">${isAgent ? 'ДОПОЛНЕНО ПО АНАЛИТИКЕ' : 'ПЕРЕСОБРАНО ПО ФАКТАМ'}</span><b>Резюме в досье</b><small>${ed.editing ? 'Поля можно менять перед сборкой PDF — правки сохранятся в этом результате.' : 'Готовый вариант — проверьте перед сборкой PDF.'}</small></div>
          <button type="button" class="rs-btn outline rs-editor-toggle" data-rs-act="editor-edit" ${busy ? 'disabled' : ''}>${ed.editing ? ic('check', 15) + ' Готово' : ic('resume', 15) + ' Редактировать'}</button>
        </div>
        ${warn}${info}
        ${body}
        ${msg ? `<p class="rs-okmsg">${esc(msg)} ${undoKind ? `<button type="button" class="rs-link" data-rs-act="editor-undo" data-kind="${esc(undoKind)}">Отменить замену</button>` : ''}</p>` : ''}
        ${errMsg ? `<p class="rs-err">${esc(errMsg)}</p>` : ''}
      </div>
    </div>
    <footer class="rs-editor-foot">
      <div class="rs-editor-foot-in">
        <button type="button" class="rs-btn outline lg" data-rs-act="editor-build" data-mode="download" ${busy ? 'disabled' : ''}>${ic('download', 16)} Скачать PDF</button>
        <button type="button" class="rs-btn outline lg" data-rs-act="editor-build" data-mode="save" ${busy ? 'disabled' : ''}>Положить рядом в веер</button>
        ${canReplace ? `<button type="button" class="rs-btn fire lg" data-rs-act="editor-build" data-mode="replace" ${busy ? 'disabled' : ''}>${busy ? 'Собираю PDF…' : 'Заменить этот лист'}</button>` : ''}
      </div>
    </footer>`;
}
function rsEditorAgentInfo(res, open) {
  const items = res.invented || [], gaps = res.gaps || [];
  const gapsHtml = gaps.length ? `<div class="rs-gaps"><span class="rs-kicker">ЧЕГО НЕ ХВАТАЛО В ИСТОРИИ</span><div>${gaps.map(g => `<span>${esc(g)}</span>`).join('')}</div></div>` : '';
  const inv = items.length
    ? `<div class="rs-invented-wrap"><div class="rs-sec-h"><b>Что придумал агент</b><small>${plural(items.length, 'факт', 'факта', 'фактов')} — проверьте перед заменой</small></div><ul class="rs-invented">${items.map((x, i) => `<li style="--i:${i}">${ic('spark', 12)}<span>${esc(x)}</span></li>`).join('')}</ul></div>`
    : `<p class="rs-agent-note">Явно новых фактов не нашлось — агент только усилил формулировки.</p>`;
  const count = items.length ? plural(items.length, 'факт', 'факта', 'фактов') : 'без новых фактов';
  return `<div class="rs-editor-inv${open ? ' is-open' : ''}">
    <button type="button" class="rs-editor-inv-sum" data-rs-act="editor-inv" aria-expanded="${open ? 'true' : 'false'}">
      <span class="rs-cdone-h">${ic('spark', 13)} Что придумал агент</span>
      <small>${count}</small>
      <i class="rs-editor-inv-chev" aria-hidden="true">${ic('chev', 15)}</i>
    </button>
    <div class="rs-editor-inv-body" ${open ? '' : 'hidden'}>${gapsHtml}${inv}</div>
  </div>`;
}
async function rsEditorBuild(mode) {
  const ed = RS.editor; if (!ed) return;
  const S = rsState(), ag = rsAgent(S);
  if (ed.type === 'agent' ? ag.rebuildBusy : S.rebuildBusy) return;
  const p = ed.type === 'agent' ? rsInvRebuild(mode) : rsRebuild(mode);
  rsEditorPaint();
  await p;
  if (RS.editor) rsEditorPaint();
}
async function rsEditorUndo() {
  const ed = RS.editor; if (!ed) return;
  const S = rsState();
  await rsUndo(RS.kind);
  if (ed.type === 'agent') { const ag = rsAgent(S); ag.msg = ''; ag.rebuildError = ''; ag.undoKind = ''; }
  else { S.rebuildMsg = ''; S.rebuildError = ''; S.undoKind = ''; }
  if (RS.editor) rsEditorPaint(); else if (cur === 'resume') rsSyncFire();
}

// ── события ────────────────────────────────────────────────────────────
function rsApplyInvEdit(res, t) {
  if (!res) return;
  if (t.matches('[data-rs-inv-text]')) { res.text = t.value; return; }
  const doc = res.doc;
  if (!doc) return;
  const field = t.dataset.rsInvField;
  if (field) {
    if (field === 'contacts' || field === 'languages' || field === 'extra') doc[field] = t.value.split('\n').map(x => x.trim()).filter(Boolean);
    else if (field === 'skills') doc.skills = t.value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean);
    else doc[field] = t.value;
    return;
  }
  const key = t.dataset.invKey;
  if (!key) return;
  if (t.dataset.rsInvExp != null) {
    const j = (doc.experience || [])[+t.dataset.rsInvExp];
    if (j) j[key] = key === 'bullets' ? t.value.split('\n').map(x => x.trim()).filter(Boolean) : t.value;
  } else if (t.dataset.rsInvEdu != null) {
    const item = (doc.education || [])[+t.dataset.rsInvEdu];
    if (item) item[key] = t.value;
  } else if (t.dataset.rsInvPrj != null) {
    const item = (doc.projects || [])[+t.dataset.rsInvPrj];
    if (item) item[key] = t.value;
  }
}

document.addEventListener('input', e => {
  const t = e.target;
  if (!t.matches || !t.closest) return;
  if (t.closest('#rsEditorOv')) { rsApplyInvEdit(rsEditorTarget(), t); return; }
  if (!t.closest('#resume')) return;
  if (t.matches('[data-rs-answer]')) rsState().answers[t.dataset.rsAnswer] = t.value;
  else if (t.matches('[data-rs-vacancy]')) rsState().vacancy = t.value;
  else if (t.closest('.rs-agent-res')) rsApplyInvEdit(rsAgent(rsState()).result, t);
});

document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#resume [data-rs-act], #rsEditorOv [data-rs-act], #resume [data-rs-hh], #resume [data-rs-bump]');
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
  else if (act === 'verdict') rsReview(key);
  else if (act === 'roast') { RS.kind = key; rsRoast(); }
  else if (act === 'questions') rsQuestions();
  else if (act === 'rewrite') rsChatRewrite();
  else if (act === 'rebuild') rsRebuild(t.dataset.mode);
  else if (act === 'invent') rsInvent();
  else if (act === 'open-chat') rsChatOpen();
  else if (act === 'chat-toggle') { const C = RS.states[RS.kind]?.chat; if (C?.open) rsChatClose(); else rsChatOpen(); }
  else if (act === 'chat-close') rsChatClose();
  else if (act === 'chat-auto') rsChatAuto();
  else if (act === 'chat-retry') rsChatRetry();
  else if (act === 'chat-roast') { rsChatClose(); rsRoast(); }
  else if (act === 'chat-review') rsChatReview();
  else if (act === 'editor-open') rsEditorOpen(t.dataset.editor);
  else if (act === 'editor-close') rsEditorClose();
  else if (act === 'editor-edit') { if (RS.editor) { RS.editor.editing = !RS.editor.editing; rsEditorPaint(); } }
  else if (act === 'editor-inv') { if (RS.editor) { RS.editor.invOpen = !RS.editor.invOpen; rsEditorPaint(); } }
  else if (act === 'editor-build') rsEditorBuild(t.dataset.mode);
  else if (act === 'editor-undo') rsEditorUndo();
  else if (act === 'close-review') rsBackToDeck();
  else if (act === 'inv-edit') { const ag = rsAgent(rsState()); ag.editing = !ag.editing; rsSyncFire(); }
  else if (act === 'inv-rebuild') rsInvRebuild(t.dataset.mode);
  else if (act === 'undo') rsUndo(t.dataset.kind);
  else if (act === 'reload') rsLoad(true);
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (typeof stack !== 'undefined' && stack.length) return;
  if (RS.editor) { e.preventDefault(); rsEditorClose(); return; }
  const S = RS.states[RS.kind];
  if (!S?.chat?.open) return;
  e.preventDefault(); rsChatClose();
});

ONSHOW.resume = openResume;
