/* «Аналитика»: только цифры. */

import { $$, AH, PERIODS, REDUCE, brand, esc, icon, num, plural, sourceLabel } from './common.js';
import { shellLoading, shellOffline } from './shell.js';
import { kase } from './buddy.js';

export const AN = { period: localStorage.getItem('cj.ah.period') || 'week', data: null, error: '', seq: 0 };
const PER_WORD = { week: 'за неделю', month: 'за месяц', all: 'за всё время' };
const PREV_WORD = { week: 'на прошлой неделе', month: 'в прошлом месяце' };
const SCREEN_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05'];
function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }

// число «докручивается» до значения: data-count, а текст — уже итог (без JS и при reduced motion)
function countHtml(n, cls) { return '<b class="' + (cls || '') + ' mono" data-count="' + (Number(n) || 0) + '">' + num(n) + '</b>'; }

function ringHtml(p, color) {
  const r = 15, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, p));
  return '<svg class="an-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="' + r + '" class="an-ring-bg"/>' +
    '<circle cx="18" cy="18" r="' + r + '" class="an-ring-v" stroke="' + color + '" stroke-dasharray="' + c.toFixed(1) + '" style="--off:' + (c * (1 - v / 100)).toFixed(1) + ';--full:' + c.toFixed(1) + '"/></svg>';
}

function anCard(cls, title, sub, body, i) {
  return '<section class="an-card ' + cls + '" style="--d:' + (i * 70) + 'ms"><header><h4>' + title + '</h4>' + (sub ? '<p>' + sub + '</p>' : '') + '</header>' + body + '</section>';
}

function anHero(d) {
  const k = d.kpi, prev = k.prev_sent, diff = prev == null ? null : k.sent - prev;
  const delta = diff == null ? '' : '<span class="an-delta ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '">' +
    (diff === 0 ? 'столько же, сколько' : (diff > 0 ? '↑ ' : '↓ ') + num(Math.abs(diff)) + (diff > 0 ? ' больше, чем' : ' меньше, чем')) + ' ' + PREV_WORD[d.period] + '</span>';
  const seen = k.sent + k.screened;
  const tile = (label, n, p, sub, color) => '<div class="an-kpi">' + ringHtml(p, color) + '<span><small>' + label + '</small>' + countHtml(n) + '<em>' + sub + '</em></span></div>';
  return '<section class="an-hero" style="--d:0ms"><div class="an-hero-main"><span class="an-cap">ОТКЛИКИ ' + esc(PER_WORD[d.period].toUpperCase()) + '</span>' +
    countHtml(k.sent, 'an-big') + delta + '</div><div class="an-kpis">' +
    tile('Ответили', k.replied, pct(k.replied, k.sent), pct(k.replied, k.sent) + '% откликов', '#e76624') +
    tile('Позвали дальше', k.invited, pct(k.invited, k.sent), pct(k.invited, k.sent) + '% откликов', '#00a888') +
    tile('Отсеял агент', k.screened, pct(k.screened, seen), seen ? 'из ' + num(seen) + ' вакансий' : 'вакансий не было', '#338ced') +
    '</div></section>';
}

function anFunnel(d, i) {
  const top = d.funnel[0].n || 1;
  const rows = d.funnel.map((f, j) => {
    const prev = j ? d.funnel[j - 1].n : 0;
    const conv = j ? '<span class="an-conv">' + (prev ? pct(f.n, prev) + '%' : '—') + '</span>' : '<span class="an-conv"></span>';
    return '<div class="an-frow" style="--w:' + Math.max(f.n ? 2 : 0, f.n / top * 100).toFixed(1) + '%;--j:' + j + '"><span class="an-flabel">' + esc(f.label) + '</span>' +
      '<span class="an-ftrack"><i class="an-fbar"></i></span>' + countHtml(f.n, 'an-fn') + conv + '</div>';
  }).join('');
  return anCard('an-funnel', 'Воронка', 'Справа: какая доля прошла с прошлого шага', rows + ((d.funnel.find(f => f.key === 'offer') || {}).n ? '<button type="button" class="ah-link" data-act="offers">Сравнить офферы</button>' : ''), i);
}

function anTime(d, i) {
  const max = Math.max(1, ...d.timeline.map(t => t.sent));
  const unit = d.period === 'all' ? 'неделя с ' : '';
  const cols = d.timeline.map((t, j) => {
    const tip = unit + t.label + ': ' + plural(t.sent, 'отклик', 'отклика', 'откликов') + (t.sent ? ', ответили на ' + t.replied : '');
    return '<button type="button" class="an-col" style="--h:' + (t.sent / max * 100).toFixed(1) + '%;--r:' + (t.sent ? t.replied / t.sent * 100 : 0).toFixed(1) + '%;--j:' + j + '" data-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '">' +
      '<i class="an-colbar"><i class="an-colrep"></i></i><small>' + (j % Math.ceil(d.timeline.length / 8) === 0 || j === d.timeline.length - 1 ? esc(t.label) : '') + '</small></button>';
  }).join('');
  const legend = '<div class="an-legend"><span><i style="background:#338ced"></i>Отклики</span><span><i style="background:#e76624"></i>из них ответили</span></div>';
  return anCard('an-time', 'Ход поиска', d.period === 'all' ? 'Отклики по неделям' : 'Отклики по дням', legend + '<div class="an-cols" role="group" aria-label="Отклики по ' + (d.period === 'all' ? 'неделям' : 'дням') + '">' + cols + '<span class="an-tip" hidden></span></div>', i);
}

function anPlatforms(d, i) {
  if (!d.platforms.length) return '';
  const max = Math.max(1, ...d.platforms.map(p => p.sent));
  const rows = d.platforms.slice(0, 8).map((p, j) => '<div class="an-prow" style="--w:' + (p.sent / max * 100).toFixed(1) + '%;--j:' + j + '">' +
    '<span class="an-plabel">' + brand(p.id, 16) + '<span>' + esc(sourceLabel(p.id) || p.label) + '</span></span><span class="an-ptrack"><i></i></span>' +
    countHtml(p.sent, 'an-pn') + '<span class="an-prate' + (p.replied ? '' : ' none') + '">' + (p.replied ? pct(p.replied, p.sent) + '% ответов' : 'ответов нет') + '</span></div>').join('');
  return anCard('an-plat', 'Площадки', '', rows, i);
}

function anScores(d, i) {
  const bands = d.scores.filter(b => b.sent);
  if (bands.reduce((s, b) => s + b.sent, 0) < 10) return '';
  const rates = d.scores.map(b => b.sent ? b.replied / b.sent * 100 : 0), max = Math.max(1, ...rates);
  // вывод — только если разница заметная, а не шум в пару процентов
  const solid = d.scores.map((b, j) => b.sent >= 20 ? rates[j] : null).filter(v => v != null);
  const best = d.scores[rates.indexOf(Math.max(...rates))];
  const note = solid.length > 1 && Math.max(...solid) - Math.min(...solid) < 4
    ? 'Доля ответов почти не зависит от оценки'
    : 'Чаще всего отвечают на отклики с оценкой ' + best.band;
  const cols = d.scores.map((b, j) => '<div class="an-scol" style="--h:' + (rates[j] / max * 100).toFixed(1) + '%;--j:' + j + '"><b class="mono">' + (b.sent ? Math.round(rates[j]) + '%' : '—') + '</b>' +
    '<i class="an-sbar"></i><span>' + esc(b.band) + '</span><small>' + plural(b.sent, 'отклик', 'отклика', 'откликов') + '</small></div>').join('');
  return anCard('an-score', 'Оценка ИИ и ответы', 'Доля ответов по баллу совпадения', '<div class="an-scols">' + cols + '</div>' +
    '<p class="an-note">' + icon('spark', 13) + esc(note) + '</p>', i);
}

function anScreened(d, i) {
  const total = d.screened.reduce((s, r) => s + r.count, 0);
  if (!total) return anCard('an-screen', 'Агент отсеял', '', '<p class="an-empty-line">' + esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' агент ничего не отсеивал.</p>', i);
  const segs = d.screened.map((r, j) => '<i style="--w:' + (r.count / total * 100).toFixed(2) + '%;--c:' + SCREEN_COLORS[j % 4] + ';--j:' + j + '" title="' + esc(r.reason + ': ' + num(r.count)) + '"></i>').join('');
  const list = d.screened.map((r, j) => '<li><i style="background:' + SCREEN_COLORS[j % 4] + '"></i><span>' + esc(r.reason) + '</span><b class="mono">' + num(r.count) + '</b><small>' + pct(r.count, total) + '%</small></li>').join('');
  return anCard('an-screen', 'Агент отсеял', '', countHtml(total, 'an-mid') + '<div class="an-seg">' + segs + '</div><ul class="an-reasons">' + list + '</ul>' +
    '<button type="button" class="ah-link" data-act="skips">Посмотреть отсеянное</button>', i);
}

function anAgent(d, i) {
  const a = d.agent;
  const tile = (n, label, ic) => '<div class="an-atile">' + icon(ic, 16) + countHtml(n) + '<span>' + label + '</span></div>';
  return anCard('an-agent', 'Кейс сделал сам', esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)),
    '<div class="an-agent-row">' + kase(a.bot_replies + a.drafts + a.forms_sent ? 'done' : 'idle', 'Кейс') + '<div class="an-atiles">' +
    tile(a.bot_replies, 'ответил чат-ботам', 'reply') + tile(a.drafts, 'написал черновиков', 'edit') +
    tile(a.forms_sent, 'отправил анкет', 'send') + tile(a.learned, 'ответов помнит', 'check') + '</div></div>', i);
}

function anHtml() {
  const d = AN.data;
  if (!d) return AN.error ? shellOffline() : shellLoading();
  if (!d.kpi.sent && !d.kpi.screened && d.period !== 'all') {
    return '<div class="an">' + anHero(d) + '<div class="ah-empty"><span class="ah-empty-art">' + icon('chart', 30) + '</span><b>' + esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' откликов не было</b>' +
      '<p><button type="button" class="ah-link" data-ah-period="all">Показать за всё время</button></p></div>' + anAgent(d, 1) + '</div>';
  }
  let i = 1;
  return '<div class="an">' + anHero(d) + anFunnel(d, i++) + anTime(d, i++) +
    '<div class="an-two">' + anPlatforms(d, i++) + anScores(d, i++) + '</div>' +
    '<div class="an-two">' + anScreened(d, i++) + anAgent(d, i++) + '</div></div>';
}

export async function loadAnalytics() {
  const seq = ++AN.seq;
  try {
    const r = await fetch('/api/analytics?period=' + encodeURIComponent(AN.period), { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (seq !== AN.seq) return;
    AN.data = d; AN.error = '';
  } catch (e) {
    if (seq !== AN.seq) return;
    AN.error = e.message || 'нет связи';
  }
  refreshLayer();
}

// motion: карточки всплывают по очереди, полосы растут, числа докручиваются
function animateAn(box) {
  if (REDUCE) return;
  box.classList.remove('an-in'); void box.offsetWidth; box.classList.add('an-in');
  $$('[data-count]', box).forEach(el => {
    const to = Number(el.dataset.count) || 0;
    if (to < 2) return;
    const t0 = performance.now(), dur = 900 + Math.min(500, to);
    const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = num(Math.round(to * e)); if (p < 1) requestAnimationFrame(step); };
    el.textContent = '0'; requestAnimationFrame(step);
  });
}

function updatedText() {
  const at = AN.data && AN.data.generated_at ? new Date(AN.data.generated_at) : null;
  return at && !isNaN(at) ? 'обновлено ' + String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0') : '';
}

function layerHtml() {
  const periods = PERIODS.map(p => '<button type="button" class="' + (AN.period === p[0] ? 'on' : '') + '" data-ah-period="' + p[0] + '" aria-pressed="' + (AN.period === p[0]) + '">' + p[1] + '</button>').join('');
  return '<div class="sh-head ah-layer-head"><div class="grow"><h3>Аналитика</h3><div class="sub"><span class="ah-live"><i></i><span id="ahUpdated">' + esc(updatedText()) + '</span></span></div></div>' +
    '<div class="ah-period" role="group" aria-label="Период" style="--i:' + Math.max(0, PERIODS.findIndex(p => p[0] === AN.period)) + '"><i class="ah-period-thumb"></i>' + periods + '</div>' +
    '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
    '<div class="sh-body ah ah-an" id="ahLayer">' + anHtml() + '</div>';
}

function sideOn(on) {
  // пока открыта Аналитика, в меню отмечена только она
  document.querySelectorAll('#tabs .tab').forEach(b => b.classList.toggle('on', on ? b.dataset.act === 'analytics' : b.hasAttribute('aria-current')));
}

export function openLayer() {
  if (document.getElementById('ahLayer')) return;
  try { window.open(layerHtml(), { kind: 'side', cls: 'ah-side', label: 'Аналитика', onClose: () => { sideOn(false); AH.openEntry = null; } }); } catch (e) { return; }
  sideOn(true);
  const box = document.getElementById('ahLayer');
  if (box && AN.data) animateAn(box);
  loadAnalytics();
}

export function refreshLayer() {
  const box = document.getElementById('ahLayer');
  if (!box) return;
  const sheet = box.closest('.sheet') || box.parentNode;
  const per = sheet.querySelector('.ah-period');
  if (per) {
    per.style.setProperty('--i', Math.max(0, PERIODS.findIndex(p => p[0] === AN.period)));
    $$('button', per).forEach(b => { const on = b.dataset.ahPeriod === AN.period; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  const up = document.getElementById('ahUpdated');
  if (up) up.textContent = updatedText();
  const html = anHtml();
  if (box._html === html) return;
  box._html = html;
  box.innerHTML = html;
  animateAn(box);
}

export function setPeriod(p) {
  AN.period = p; localStorage.setItem('cj.ah.period', p);
  refreshLayer(); loadAnalytics();
}

// подсказка над столбиком — вместо системного title, сразу и у курсора
export function anTip(e) {
  const col = e.target.closest && e.target.closest('.an-col');
  const box = col && col.closest('.an-cols');
  const tip = (box || document).querySelector('.an-tip');
  document.querySelectorAll('.an-tip').forEach(t => { if (t !== tip) t.hidden = true; });
  if (!col || !tip) return;
  tip.textContent = col.dataset.tip; tip.hidden = false;
  const b = box.getBoundingClientRect(), c = col.getBoundingClientRect();
  tip.style.left = Math.max(0, Math.min(b.width - tip.offsetWidth, c.left - b.left + c.width / 2 - tip.offsetWidth / 2)) + 'px';
}
