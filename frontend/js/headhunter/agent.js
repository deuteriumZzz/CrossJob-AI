'use strict';
/* Поиск и отклики hh: запуск, остановка, счётчики, оценка ИИ. */

/* Настоящий агент: включается, когда страницу отдаёт наш сервер (/next):
   клик по сцене запускает настоящие отклики (не пробный поиск). */
const AG = { run: 0, on: false, ready: false, image: '', events: [], ai: {} };
let hhWatching = false; // сцена показывает ход hh из круга 24/7 (не ручной запуск)
let hhCarefulStored = true;
const AG_KEEP = ['experience', 'period', 'tempo', 'letter_always', 'letter_mode', 'letter_style', 'letter_tone', 'letter_contacts', 'letter_prompt', 'letter_own', 'letter_notes', 'letter_links', 'industry', 'metro', 'email_employer', 'min_salary', 'show_no_salary', 'fmt', 'emp', 'stop', 'city', 'city_any', 'reloc', 'excl', 'accr', 'mode', 'rules', 'rule_text', 'min_fit', 'title_only', 'skip_tests', 'labels', 'order_by', 'clr_block', 'clr_chat', 'clr_old', 'schedule', 'work_schedule_by_days', 'employment_values', 'search_fields', 'currency', 'professional_role_ids', 'employer_ids', 'excluded_employer_ids', 'date_from', 'date_to', 'no_magic', 'top_lat', 'bottom_lat', 'left_lng', 'right_lng', 'sort_point_lat', 'sort_point_lng'];
// Настройки письма, которые правятся в листе «Сопроводительные письма».
const LETTER_KEYS = ['letter_always', 'letter_mode', 'letter_style', 'letter_tone', 'letter_contacts', 'letter_prompt', 'letter_own', 'letter_notes', 'letter_links'];

function agentStore() {
  localStorage.setItem('cj-hh', JSON.stringify({
    queries: D.queries.map(q => q.q), resume: ST.ob_resume,
    ...Object.fromEntries(AG_KEEP.map(k => [k, ST[k]])),
  }));
}

const agentParams = () => ({
  resume_id: ST.ob_resume || '', queries: D.queries.map(q => q.q), salary: +ST.min_salary || null,
  only_with_salary: !ST.show_no_salary, fmt: ST.fmt, emp: ST.emp, stop: ST.stop,
  city: ST.city, city_any: ST.city_any, reloc: ST.reloc, excl: ST.excl, accr: ST.accr,
  mode: ST.mode, rules: ST.rules, rule_text: ST.rule_text, min_fit: +ST.min_fit || 0,
  careful: ST.tempo === 'careful', experience: ST.experience || '', period: +ST.period || 0,
  schedule: ST.schedule || '', work_schedule_by_days: ST.work_schedule_by_days || [], employment_values: ST.employment_values || [], search_fields: ST.search_fields || [],
  currency: ST.currency || '', professional_role_ids: ST.professional_role_ids || [], employer_ids: ST.employer_ids || [],
  excluded_employer_ids: ST.excluded_employer_ids || [], date_from: ST.date_from || '', date_to: ST.date_to || '',
  no_magic: !!ST.no_magic,
  top_lat: ST.top_lat ?? null, bottom_lat: ST.bottom_lat ?? null, left_lng: ST.left_lng ?? null, right_lng: ST.right_lng ?? null,
  sort_point_lat: ST.sort_point_lat ?? null, sort_point_lng: ST.sort_point_lng ?? null,
  letter_always: ST.letter_always !== false, letter_mode: ST.letter_mode || 'ai', letter_style: ST.letter_style || 'neutral', letter_tone: ST.letter_tone || 'natural',
  letter_contacts: ST.letter_contacts || '', letter_prompt: ST.letter_prompt || '', letter_own: ST.letter_own || '', letter_notes: ST.letter_notes || '', letter_links: ST.letter_links || '',
  industry: ST.industry || '', metro: ST.metro || '', email_employer: !!ST.email_employer,
  title_only: !!ST.title_only, skip_tests: !!ST.skip_tests, labels: ST.labels || [], order_by: ST.order_by || '',
});

/* Счётчики у запросов: сколько hh находит с текущими фильтрами. */
let countT;
function agentCount() {
  clearTimeout(countT);
  countT = setTimeout(async () => {
    if (!OB.resumes.length || !D.queries.length || AG.on) return;
    D.queries.forEach(q => { q.n = null; }); renderQ();
    const n = await hhApi('counts', agentParams()).catch(e => { toast(e.message); return {}; });
    D.queries.forEach(q => { q.n = n[q.q]; }); renderQ();
  }, 900);
}

/* Сколько откликов уже ушло сегодня и что осталось до дневного лимита.
   Лимит — из расписания («Откликов в день»), счёт — из журнала откликов. */
const TODAY = { limit: 30, base: 0, cut: 0 };
function renderToday() {
  // Табло показывает день целиком: до и после запуска — итог из журнала
  // (минус то, что сцена уже насчитала в последнем запуске); во время запуска
  // база стоит, а сцена прибавляет отклики этого запуска.
  if (!AG.on) Scene.day(TODAY.limit, TODAY.base - Scene.sent, TODAY.cut - Scene.cut);
}
async function loadToday() {
  const [t, skipped] = await Promise.all([hhApi('today').catch(() => null), hhApi('skipped?days=1').catch(() => null)]);
  if (t) { TODAY.limit = t.limit; TODAY.base = t.sent; }
  if (Array.isArray(skipped)) TODAY.cut = skipped.length;
  renderToday();
}

/* Оценка ИИ: процент того, насколько вакансия подходит резюме. */
const FIT_CLS = n => n >= 80 ? 'hi' : n >= 50 ? 'mid' : 'low';
const fitBadge = ev => ev.fit == null ? '' : `<b class="fit ${FIT_CLS(ev.fit)}" title="Насколько вакансия подходит резюме">${ev.fit}%</b>`;

function agentStop(message) {
  AG.run++; AG.on = false; hhWatching = false;
  hhApi('cancel', {}).catch(() => {});
  Scene.note(false); Scene.set('pause');
  if (message) toast(message);
}

async function agentStart() {
  hhWatching = false;
  if (!OB.resumes.length) return onboarding(0);
  const limit = Math.max(0, TODAY.limit - TODAY.base);
  if (!limit) {
    Scene.set('limit');
    return toast('Дневной лимит откликов исчерпан. Продолжу завтра');
  }
  fetch('/api/run-now/stop', { method: 'POST' }).catch(() => {}); // вручную работает одна площадка
  toast(`Отправляю отклики с письмами, не больше ${limit}`);
  agentShow(() => hhApi('search', { ...agentParams(), send: true, limit }));
}

// ход hh в круге 24/7: сцена показывает его так же, как запуск кнопкой
function agentWatch() {
  if (AG.ready && !AG.on) { hhWatching = true; agentShow(() => hhApi('status'), true); }
}
// 24/7 остановили — сейчас же гасим сцену, не дожидаясь следующего опроса hh
function agentWatchStop() {
  if (!hhWatching) return;
  hhWatching = false;
  if (AG.on) { AG.run++; AG.on = false; Scene.note(false); Scene.set('pause'); }
}

async function agentShow(first, quiet = false) {
  const run = ++AG.run; AG.on = true; AG.image = '';
  AG.events = [];
  Scene.clear(); Scene.counts(0, 0); Scene.day(TODAY.limit, TODAY.base, TODAY.cut); Scene.set('run');
  try {
    let st = await first(), seen = 0;
    for (;;) {
      if (run !== AG.run) return;
      st.events.filter(e => e.notice).forEach(e => toast(e.notice));
      const acts = st.events.filter(e => e.act), cards = st.events.filter(e => !e.notice && !e.act);
      AG.events.push(...cards);
      if (cards.length) Scene.burst(cards);
      if (acts.length) { const a = acts.at(-1); Scene.act({ stage: a.act, role: a.role, company: a.company }); }
      seen += st.events.length;
      if (st.stage === 'captcha' && st.image !== AG.image) {
        AG.image = st.image; Scene.set('wait'); Scene.note(true);
        toast('hh просит капчу — нажмите на записку', openCaptcha);
      }
      if (st.stage === 'error' || st.stage === 'idle') throw new Error(st.error || 'Поиск прерван');
      if (st.stage === 'done') break;
      await wait(1000);
      st = await hhApi('status?since=' + seen);
    }
    while (run === AG.run && Scene.queue) await wait(500);
    await wait(2500); // дочитать последнюю
    if (run !== AG.run) return;
    AG.on = false; hhWatching = false; Scene.set('pause');
    loadToday();
    if (quiet) return;
    if (AG.events.length >= 20 && Scene.cut / AG.events.length >= .8) toast(`Отсеяно ${Scene.cut} из ${AG.events.length}: поправьте поисковые запросы — нажмите`, () => show('set'));
    else toast(AG.events.length ? `Поиск закончен: отправлено ${AG.events.filter(e => e.sent).length}, отсеяно ${Scene.cut}` : 'По этим условиям вакансий не нашлось');
  } catch (e) {
    if (run !== AG.run) return;
    if (!quiet) return agentStop(e.message);
    AG.on = false; hhWatching = false; Scene.note(false); Scene.set('pause'); loadToday(); // ход круга ведёт сервер, отменять его нельзя
  }
}
