/* Карточка отклика: этап, отзыв, подготовка к интервью. */

import {
  AH, brand, esc, fmtDate, fmtSalary, icon, outcomeOf, scoreText, sourceLabel,
} from './common.js';
import { loadData } from './loading.js';
import { chatForEntry } from './chat-list.js';
import { renderStats } from './home-promo.js';
import { toast, toastAct } from './toast.js';

export function findEntry(source, externalId) {
  if (!AH.data) return null;
  const lists = [AH.data.applications || [], AH.data.skipped_recent || []];
  for (const list of lists) {
    const found = list.find(e => e.source === source && String(e.external_id) === String(externalId));
    if (found) return found;
  }
  return null;
}

// C7: этап — сегмент с бегунком; ошибиться не страшно — «Отменить» в уведомлении
const STAGES = [['', 'Ждём'], ['replied', 'Ответили'], ['test_task', 'Тест'], ['interview', 'Собес'], ['offer', 'Оффер'], ['rejected', 'Отказ']];

function outcomeFromStage(entry) {
  if (entry.stage === 'rejected') return ['rejected', 'ОТКАЗ'];
  if (entry.stage === 'offer') return ['offer', 'ОФФЕР'];
  if (entry.stage === 'interview') return ['invitation', 'ПРИГЛАШЕНИЕ'];
  if (entry.stage === 'test_task') return ['test', 'ТЕСТ'];
  if (entry.stage === 'replied') return ['replied', 'ОТВЕТ'];
  const state = String(entry.last_known_state || '').toLowerCase();
  if (state && state.includes('отказ')) return ['rejected', 'ОТКАЗ'];
  if (state && (state.includes('приглаш') || state.includes('собесед') || state.includes('интервью'))) return ['invitation', 'ПРИГЛАШЕНИЕ'];
  if (entry.status === 'skipped_low_fit' || String(entry.status || '').startsWith('skipped')) return ['skipped', 'ОТСЕЯНО'];
  if (entry.status === 'dry_run') return ['sent', 'ПРОБНЫЙ'];
  return ['sent', 'ОТКЛИК'];
}

function sameEntry(a, b) { return a.source === b.source && String(a.external_id) === String(b.external_id); }

function eachCopy(entry, fn) {
  if (!AH.data) return;
  [AH.data.applications || [], AH.data.skipped_recent || []].forEach(list => list.forEach(e => { if (sameEntry(e, entry)) fn(e); }));
}

// этап, собеседование и оценка — одни и те же в шторке отклика, в чате и в режиме подготовки
export function interviewSection(entry) {
  return '<div class="ah-d-section ah-iv"><span class="ah-cap">СОБЕСЕДОВАНИЕ</span>' +
    '<div class="ah-iv-row"><input type="datetime-local" id="ahIvAt" aria-label="Дата и время собеседования">' +
    '<button type="button" class="ah-btn outline" data-ah-action="ics">' + icon('clock', 14) + '<span>В календарь</span></button></div>' +
    (entry.interview_prep
      ? '<details class="ah-d-letter" open><summary>' + icon('spark', 14) + ' Подготовка к собеседованию</summary><p>' + esc(entry.interview_prep) + '</p></details>'
      : '<button type="button" class="ah-btn outline w" data-ah-action="prep">' + icon('spark', 14) + '<span>Подготовиться с ИИ</span></button>') +
    '<button type="button" class="ah-btn outline w" data-ah-action="quiz">' + icon('chat', 14) + '<span>Тренажёр вопросов</span></button><div id="ahQuiz" class="ah-quiz"></div>' +
    '</div>';
}

export function appBlock(entry, compact) {
  const isSkipped = String(entry.status || '').startsWith('skipped');
  const si = Math.max(0, STAGES.findIndex(s => s[0] === (entry.stage || '')));
  const stage = isSkipped ? '' : '<div class="ah-d-section"><span class="ah-cap">ЭТАП</span>' +
    '<div class="ah-seg" role="radiogroup" aria-label="Этап отклика" style="--n:' + STAGES.length + ';--i:' + si + '"><i class="ah-seg-thumb"></i>' +
    STAGES.map((s, i) => '<button type="button" role="radio" aria-checked="' + (i === si) + '" class="' + (i === si ? 'on' : '') + '" data-ah-stage="' + s[0] + '">' + esc(s[1]) + '</button>').join('') + '</div></div>';
  // H2: «Стоило / Лишний» — ИИ учитывает отметку в следующих оценках (job_fit)
  const v = (entry.feedback || {}).verdict || '';
  const fb = '<div class="ah-d-section"><span class="ah-cap">' + (isSkipped ? 'ИИ ОТСЕЯЛ ВЕРНО?' : 'ОТКЛИК СТОИЛ ТОГО?') + '</span><div class="ah-fb">' +
    (isSkipped
      ? '<button type="button" class="' + (v === 'should_apply' ? 'on bad' : '') + '" data-ah-fb="should_apply">Зря отсеял</button>'
      : '<button type="button" class="' + (v === 'should_apply' ? 'on good' : '') + '" data-ah-fb="should_apply">Стоило</button>' +
        '<button type="button" class="' + (v === 'should_skip' ? 'on bad' : '') + '" data-ah-fb="should_skip">Лишний</button>') +
    '</div><div class="ah-d-stage-hint">ИИ учтёт отметку, когда будет оценивать следующие вакансии.</div></div>';
  // в чате подготовка к собеседованию — отдельный ИИ-диалог, а не полотно текста
  const interview = entry.stage === 'interview' && !compact ? interviewSection(entry) : '';
  return stage + interview + fb;
}

function detailBody(entry) {
  const o = outcomeOf(entry);
  const sal = fmtSalary(entry.salary);
  const isSkipped = String(entry.status || '').startsWith('skipped');
  const chat = chatForEntry(entry);
  const statusOnSite = entry.last_known_state ? '<div class="ah-d-note"><span>Статус на площадке</span><b>' + esc(entry.last_known_state) + '</b></div>' : '';
  const gaps = (entry.gaps || []).length ? '<div class="ah-d-section"><span class="ah-cap">' + (isSkipped ? 'ПОЧЕМУ ОТСЕЯНО' : 'ЗАМЕТКИ ИИ') + '</span><ul class="ah-gaps">' + entry.gaps.slice(0, 6).map(g => '<li>' + esc(g) + '</li>').join('') + '</ul></div>' : '';
  const letter = entry.cover_letter ? '<details class="ah-d-letter"><summary>' + icon('paper', 14) + ' Сопроводительное письмо</summary><p>' + esc(entry.cover_letter) + '</p></details>' : '';
  const skippedAction = isSkipped && !entry.apply_anyway
    ? '<button type="button" class="ah-btn outline w" data-ah-action="apply-anyway">' + icon('send', 15) + ' Откликнуться всё равно</button>' : '';
  return '<div class="ah-d-hero ah-d-hero-' + o.cls + '"><span class="ah-stamp ah-stamp-' + o.cls + '">' + esc(o.label) + '</span>' +
    '<div class="ah-d-hero-meta"><span class="ah-d-plat">' + brand(entry.source, 16) + esc(sourceLabel(entry.source)) + '</span><span>' + esc(fmtDate(entry.applied_at, true)) + '</span>' +
    (sal ? '<span class="mono">' + esc(sal) + '</span>' : '') + (entry.score != null ? '<span>совпадение ' + scoreText(entry.score) + '</span>' : '') + '</div></div>' +
    (entry.link ? '<a class="ah-btn primary w" href="' + esc(entry.link) + '" target="_blank" rel="noopener noreferrer">' + icon('up', 15) + ' Открыть вакансию</a>' : '') +
    (chat ? '<button type="button" class="ah-btn outline w" data-ah-chat="' + esc(chat.platform + ':' + chat.id) + '">' + icon('chat', 15) + '<span>Открыть чат' + (chat.unread ? ' · новое' : '') + '</span></button>' : '') +
    appBlock(entry) + statusOnSite + gaps + letter + skippedAction;
}

export function openDetail(entry) {
  if (!entry) return;
  AH.openEntry = entry;
  const logo = typeof coLogo === 'function' ? coLogo(entry.company || entry.title, '', 42) : '';
  const html = '<div class="sh-head app-h ah-d-head">' +
    '<span class="ah-d-logo">' + logo + '</span>' +
    '<div class="grow"><h3 class="ell">' + esc(entry.title || 'Вакансия') + '</h3><span class="sub">' + esc(entry.company || 'Компания не указана') + '</span></div>' +
    '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
    '<div class="sh-body ah-d-body" id="ahDetail">' + detailBody(entry) + '</div>';
  try { window.open(html, { cls: 'tall ah-drawer', label: entry.title || 'Отклик', onClose: () => { AH.openEntry = null; } }); } catch (e) { /* ignore */ }
}

function refreshDetail() {
  const box = document.getElementById('ahDetail');
  if (box && AH.openEntry) box.innerHTML = box.dataset.compact ? appBlock(AH.openEntry, true) : detailBody(AH.openEntry);
}

export async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
  return j;
}

export async function setStage(stage, undo) {
  const entry = AH.openEntry;
  if (!entry) return;
  const prev = entry.stage || '';
  if (prev === stage) return;
  const seg = document.querySelector('#ahDetail .ah-seg');
  if (seg) seg.style.setProperty('--i', Math.max(0, STAGES.findIndex(s => s[0] === stage)));
  try {
    await post('/api/applications/stage', { source: entry.source, external_id: entry.external_id, stage: stage });
    const [outcome, label] = outcomeFromStage(Object.assign({}, entry, { stage: stage || null }));
    eachCopy(entry, e => { e.stage = stage || null; e.outcome = outcome; e.outcome_label = label; });
    Object.assign(entry, { stage: stage || null, outcome: outcome, outcome_label: label });
    refreshDetail();
    const name = (STAGES.find(s => s[0] === stage) || ['', ''])[1];
    if (undo) toast('Вернули этап: ' + name);
    else toastAct('Этап: ' + name + ' · Отменить', () => { AH.openEntry = entry; setStage(prev, true); });
    loadData(true);
  } catch (e) {
    refreshDetail();
    toast('Не удалось сохранить этап: ' + (e.message || 'ошибка'));
  }
}

export async function setFeedback(verdict) {
  const entry = AH.openEntry;
  if (!entry) return;
  const next = (entry.feedback || {}).verdict === verdict ? '' : verdict;
  try {
    await post('/api/applications/feedback', { source: entry.source, external_id: entry.external_id, verdict: next, reason: '' });
    const fb = next ? { verdict: next } : null;
    eachCopy(entry, e => { e.feedback = fb; });
    entry.feedback = fb;
    refreshDetail();
    toast(next ? 'ИИ учтёт это в следующих оценках' : 'Отметку сняли');
  } catch (e) {
    toast('Не удалось отметить: ' + (e.message || 'ошибка'));
  }
}

export function downloadIcs() {
  const entry = AH.openEntry;
  const at = (document.getElementById('ahIvAt') || {}).value;
  if (!entry || !at) { toast('Укажите дату и время собеседования'); return; }
  const a = document.createElement('a');
  a.href = '/api/applications/ics?' + new URLSearchParams({ source: entry.source, external_id: entry.external_id, start: at });
  a.target = '_blank'; // в окне приложения файл открылся бы вместо интерфейса — отдаём браузеру
  document.body.append(a); a.click(); a.remove();
}

// тренажёр: вопросы по вакансии (сохраняются в журнале), ИИ разбирает ответ
export async function quiz(btn) {
  const entry = AH.openEntry, box = document.getElementById('ahQuiz');
  if (!entry || !box) return;
  btn.disabled = true;
  box.innerHTML = '<span class="ah-live"><i></i>Составляю вопросы…</span>';
  try {
    const j = await post('/api/interview/questions', { source: entry.source, external_id: entry.external_id });
    AH.quiz = j.questions || [];
    btn.hidden = true;
    box.innerHTML = AH.quiz.map((q, i) => '<div class="ah-q"><b>' + esc(q) + '</b><textarea rows="3" maxlength="3000" data-ah-q="' + i + '" placeholder="Ваш ответ" aria-label="Ваш ответ"></textarea>' +
      '<button type="button" class="ah-btn outline" data-ah-action="quiz-check" data-i="' + i + '">Разобрать ответ</button><p class="ah-q-out" hidden></p></div>').join('');
  } catch (e) { btn.disabled = false; box.textContent = e.message; }
}

export async function quizCheck(btn) {
  const entry = AH.openEntry, i = +btn.dataset.i;
  const field = document.querySelector('[data-ah-q="' + i + '"]'), out = btn.nextElementSibling;
  if (!entry || !field || !field.value.trim()) { if (field) field.focus(); return; }
  btn.disabled = true; out.hidden = false; out.textContent = 'Разбираю…';
  try {
    const j = await post('/api/interview/feedback', { source: entry.source, external_id: entry.external_id, question: AH.quiz[i], answer: field.value.trim() });
    out.textContent = j.feedback;
  } catch (e) { out.textContent = e.message; }
  btn.disabled = false;
}

export async function prep(btn) {
  const entry = AH.openEntry;
  if (!entry) return;
  btn.disabled = true;
  btn.querySelector('span').textContent = 'Готовлю справку… (~20 с)';
  try {
    const j = await post('/api/applications/prep', { source: entry.source, external_id: entry.external_id });
    eachCopy(entry, e => { e.interview_prep = j.prep; });
    entry.interview_prep = j.prep;
    refreshDetail();
  } catch (e) {
    btn.disabled = false;
    btn.querySelector('span').textContent = 'Подготовиться с ИИ';
    toast(e.message || 'ИИ не ответил');
  }
}

export async function applyAnyway() {
  const entry = AH.openEntry;
  if (!entry) return;
  try {
    const r = await fetch('/api/applications/apply-anyway', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: entry.source, external_id: entry.external_id, on: true })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail || 'Сервер не ответил');
    entry.apply_anyway = true;
    (AH.data.skipped_recent || []).forEach(e => { if (e.source === entry.source && String(e.external_id) === String(entry.external_id)) e.apply_anyway = true; });
    toast('Агент откликнется в следующем круге');
    if (typeof close === 'function') close();
    renderStats();
  } catch (e) {
    toast('Не удалось отметить: ' + (e.message || 'ошибка'));
  }
}
