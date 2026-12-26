/* «Аналитика»: живая сцена «Путь откликов» (an-flow.js) и карточки под ней. */

import { $$, AH, PERIODS, REDUCE, brand, esc, icon, num, plural, sourceLabel } from './common.js';
import { shellLoading, shellOffline } from './shell.js';
import { buddy, kase } from './buddy.js';
import { flowHtml, mountFlow } from './an-flow.js';

export const AN = { period: localStorage.getItem('cj.ah.period') || 'week', data: null, error: '', seq: 0 };
const PER_WORD = { week: 'за неделю', month: 'за месяц', all: 'за всё время' };
const SCREEN_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05'];
function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }

// число «докручивается» до значения: data-count, а текст — уже итог (без JS и при reduced motion)
function countHtml(n, cls) { return '<b class="' + (cls || '') + ' mono" data-count="' + (Number(n) || 0) + '">' + num(n) + '</b>'; }

function anCard(cls, title, sub, body, i) {
  return '<section class="an-card ' + cls + '" style="--d:' + (i * 70) + 'ms"><header><h4>' + title + '</h4>' + (sub ? '<p>' + sub + '</p>' : '') + '</header>' + body + '</section>';
}

function anTime(d, i) {
  const max = Math.max(1, ...d.timeline.map(t => t.sent)), best = d.timeline.findIndex(t => t.sent === max);
  const unit = d.period === 'all' ? 'неделя с ' : '', end = d.timeline.length - 1, step = Math.ceil(d.timeline.length / 8);
  const cols = d.timeline.map((t, j) => {
    const tip = unit + t.label + ': ' + plural(t.sent, 'отклик', 'отклика', 'откликов') + (t.sent ? ', ответили на ' + t.replied : '');
    return '<button type="button" class="an-col' + (t.sent ? '' : ' none') + (j === end ? ' an-today' : '') + '" style="--h:' + (t.sent / max * 88).toFixed(1) + '%;--r:' + (t.sent ? t.replied / t.sent * 100 : 0).toFixed(1) + '%;--j:' + j + '" data-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '">' +
      (j === best ? '<b class="an-peak mono">' + num(t.sent) + '</b>' : '') + '<i class="an-colbar"><i class="an-colrep"></i></i><small>' + (j === end || (j % step === 0 && end - j >= step) ? esc(t.label) : '') + '</small></button>';
  }).join('');
  const legend = '<div class="an-legend"><span><i style="background:#338ced"></i>Отклики</span><span><i style="background:#e76624"></i>из них ответили</span></div>';
  const sub = best < 0 ? '' : (d.period === 'all' ? 'Лучшая неделя с ' : 'Лучший день ') + esc(d.timeline[best].label) + ': ' + plural(max, 'отклик', 'отклика', 'откликов');
  return anCard('an-time', 'Ход поиска', sub, legend + '<div class="an-cols" role="group" aria-label="Отклики по ' + (d.period === 'all' ? 'неделям' : 'дням') + '">' + cols + '</div>', i);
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

// сито: сто точек — сто процентов прочитанных вакансий; светлые прошли отбор и стали откликами
function anScreened(d, i) {
  const total = d.screened.reduce((s, r) => s + r.count, 0), sent = d.kpi.sent, seen = total + sent;
  if (!total) return anCard('an-screen', 'Отбор вакансий', '', '<p class="an-empty-line">' + esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' агент ничего не отсеивал.</p>', i);
  const parts = d.screened.map((r, j) => ({ n: r.count, label: r.reason, c: SCREEN_COLORS[j % 4] }));
  if (sent) parts.push({ n: sent, label: 'Прошли отбор: отклики', c: 'var(--an-ink)', ok: true });
  const dots = shares(parts.map(p => p.n)).flatMap((n, j) => Array(n).fill(parts[j]));
  const list = parts.map(p => '<li><i style="background:' + p.c + '"></i><span>' + esc(p.label) + '</span><b class="mono">' + num(p.n) + '</b><small>' + pct(p.n, seen) + '%</small></li>').join('');
  return anCard('an-screen', 'Отбор вакансий', 'Одна точка — 1% из ' + plural(seen, 'прочитанной вакансии', 'прочитанных вакансий', 'прочитанных вакансий'),
    '<div class="an-sieve" aria-hidden="true">' + dots.map((p, j) => '<i' + (p.ok ? ' class="ok"' : '') + ' style="--c:' + p.c + ';--j:' + j + ';--y:' + (j * 37 % 23) + '"></i>').join('') + '</div><ul class="an-reasons">' + list + '</ul>' +
    '<button type="button" class="ah-link" data-act="skips">Посмотреть отсеянное</button>', i);
}

// доли, которые в сумме дают ровно 100: остаток от округления достаётся тем, у кого дробная часть больше
export function shares(list) {
  const sum = list.reduce((s, x) => s + x, 0), raw = list.map(x => x / sum * 100), out = raw.map(Math.floor);
  const order = raw.map((x, j) => [x - out[j], j]).sort((a, b) => b[0] - a[0]);
  for (let left = 100 - out.reduce((s, x) => s + x, 0), k = 0; left > 0; left--, k++) out[order[k][1]]++;
  return out;
}

// Кейс выкидывает карточки из чемодана: что сделал сам
function anAgent(d, i) {
  const a = d.agent;
  const did = [[a.bot_replies, 'ответил чат-ботам', 'reply'], [a.drafts, 'написал черновиков', 'edit'], [a.forms_sent, 'отправил анкет', 'send'], [a.learned, 'ответов помнит', 'check']].filter(x => x[0]);
  const tiles = did.map(([n, label, ic], j) => '<div class="an-atile" style="--j:' + j + ';--row:' + (j >> 1) + ';--col:' + j % 2 + '">' + icon(ic, 16) + countHtml(n) + '<span>' + label + '</span></div>').join('');
  return anCard('an-agent', 'Кейс сделал сам', esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)),
    '<div class="an-agent-row" style="--n:' + did.length + '">' + kase(did.length ? 'done' : 'sleep', 'Кейс') +
    (did.length ? '<div class="an-atiles">' + tiles + '</div>' : '<p class="an-empty-line">Пока дел не было. Кейс включается вместе с откликами или кнопкой в «Общении».</p>') + '</div>', i);
}

function anRegistry(d, i) {
  const r = d.registry;
  if (!r) return '';
  const c = r.companies || {}, ch = r.channels || {};
  if (!c.total && !ch.total) {
    return anCard('an-registry', 'Источники', 'Сайты компаний и Telegram-каналы без подписки',
      '<div class="an-agent-row">' + buddy('search', 'idle', 'Сыщик') + '<p class="an-empty-line">Пока пусто. Сыщик добавит сюда находки, когда пойдёт искать.</p></div>', i);
  }
  const tile = (n, label, ic) => '<div class="an-atile">' + icon(ic, 16) + countHtml(n) + '<span>' + label + '</span></div>';
  const col = (title, items, text, empty) => '<div><span class="an-cap">' + esc(title) + '</span>' +
    (items.length
      ? '<ul class="an-reasons">' + items.map((x, j) => '<li><i style="background:' + SCREEN_COLORS[j % 4] + '"></i><span>' + esc(text(x)) + '</span></li>').join('') + '</ul>'
      : '<p class="an-empty-line">' + esc(empty) + '</p>') + '</div>';
  const companies = (r.active_companies || []).slice(0, 8);
  const channels = (r.active_channels || []).slice(0, 8);
  const body = '<div class="an-agent-row"><div class="an-atiles">' +
    tile(c.active || 0, 'активных сайтов', 'layers') +
    tile(ch.active || 0, 'активных каналов', 'send') +
    tile(c.no_ats || 0, 'сайтов без ATS', 'search') +
    tile((ch.paused || 0) + (ch.dead || 0), 'каналов на паузе', 'cut') +
    '</div></div>' +
    '<div class="an-two">' +
    col('Сайты компаний', companies,
      x => (x.name || x.slug || 'сайт') + (x.ats && x.slug ? ' · ' + x.ats : x.parser === 'jsonld' ? ' · JSON-LD' : '') + (x.jobs_seen ? ' · ' + plural(x.jobs_seen, 'вакансия', 'вакансии', 'вакансий') : ''),
      'Пока нет активных компаний — появятся после разведки.') +
    col('Telegram-каналы', channels,
      x => '@' + x.username + (x.matches ? ' · ' + plural(x.matches, 'пост', 'поста', 'постов') + ' по словам' : ''),
      'Пока нет активных каналов — появятся после разведки.') +
    '</div>';
  return anCard('an-registry', 'Источники', 'Разведка: сайты компаний и Telegram-каналы без подписки', body, i);
}

function restHtml(d) {
  let i = 1;
  if (!d.kpi.sent && !d.kpi.screened && d.period !== 'all') {
    return '<div class="ah-empty"><b>' + esc(PER_WORD[d.period][0].toUpperCase() + PER_WORD[d.period].slice(1)) + ' откликов не было</b>' +
      '<p><button type="button" class="ah-link" data-ah-period="all">Показать за всё время</button></p></div>' + anAgent(d, i++) + anRegistry(d, i++);
  }
  const offers = (d.funnel.find(f => f.key === 'offer') || {}).n;
  return (offers ? '<button type="button" class="ah-link" data-act="offers">Сравнить офферы: ' + offers + '</button>' : '') + anTime(d, i++) + anScores(d, i++) +
    '<div class="an-two">' + anScreened(d, i++) + anAgent(d, i++) + '</div>' + anRegistry(d, i++);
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
    '<div class="sh-body ah ah-an" id="ahLayer">' + (AN.data ? '' : shellLoading()) + '</div>';
}

function sideOn(on) {
  // пока открыта Аналитика, в меню отмечена только она
  document.querySelectorAll('#tabs .tab').forEach(b => b.classList.toggle('on', on ? b.dataset.act === 'analytics' : b.hasAttribute('aria-current')));
  moveLens(true);
}

export function openLayer() {
  if (document.getElementById('ahLayer')) return;
  try { window.open(layerHtml(), { kind: 'side', cls: 'ah-side', label: 'Аналитика', onClose: () => { sideOn(false); AH.openEntry = null; } }); } catch (e) { return; }
  sideOn(true);
  refreshLayer();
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
  const d = AN.data;
  if (!d) { box.innerHTML = AN.error ? shellOffline() : shellLoading(); return; }
  let rest = box.querySelector('.an-rest');
  if (!rest) {
    box.innerHTML = '<div class="an">' + flowHtml() + '<div class="an-rest"></div></div>';
    rest = box.querySelector('.an-rest');
    box._flow = mountFlow(box.querySelector('.an-flow'));
  }
  box._flow.update(d); // сцена живёт дальше, а карточки под ней меняются
  const html = restHtml(d);
  if (rest._html === html) return;
  rest._html = html;
  rest.innerHTML = html;
  animateAn(rest);
}

export function setPeriod(p) {
  AN.period = p; localStorage.setItem('cj.ah.period', p);
  refreshLayer(); loadAnalytics();
}
