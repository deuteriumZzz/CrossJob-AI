'use strict';
/* Настоящий агент: включается, когда страницу отдаёт наш сервер (/next):
   клик по сцене запускает настоящие отклики (не пробный поиск).
   Без сервера прототип живёт на заглушках из data.js. */
const AG = { run: 0, on: false, image: '', events: [] };
let hhCarefulStored = true;
const AG_KEEP = ['experience', 'period', 'tempo', 'letter_always', 'letter_mode', 'letter_style', 'letter_tone', 'letter_contacts', 'letter_prompt', 'letter_own', 'letter_notes', 'letter_links', 'industry', 'metro', 'email_employer', 'min_salary', 'show_no_salary', 'fmt', 'emp', 'stop', 'city', 'city_any', 'reloc', 'excl', 'accr', 'mode', 'rules', 'rule_text', 'min_fit', 'title_only', 'skip_tests', 'labels', 'order_by', 'clr_block', 'clr_chat', 'clr_old', 'schedule', 'work_schedule_by_days', 'employment_values', 'search_fields', 'currency', 'professional_role_ids', 'employer_ids', 'excluded_employer_ids', 'date_from', 'date_to', 'no_magic', 'premium', 'top_lat', 'bottom_lat', 'left_lng', 'right_lng', 'sort_point_lat', 'sort_point_lng'];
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
  no_magic: !!ST.no_magic, premium: ST.premium ?? null,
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
    D.queries.forEach(q => { q.n = n[q.q]; }); renderQ(); renderQChips();
  }, 900);
}

/* Сколько откликов уже ушло сегодня и что осталось до дневного лимита.
   Лимит — из расписания («Откликов в день»), счёт — из журнала откликов. */
const TODAY = { limit: 30, base: 0 };
function renderToday(extra = 0) {
  const used = TODAY.base + extra;
  const left = $('#left'); if (left) left.textContent = Math.max(0, TODAY.limit - used);
  $('#meter')?.style.setProperty('--v', TODAY.limit ? Math.min(1, used / TODAY.limit) : 0);
  const note = $('#leftNote');
  if (note) note.textContent = `Дневной лимит — ${plural(TODAY.limit, 'отклик', 'отклика', 'откликов')} в сутки, обнуляется в 00:00 по Москве.`;
  // До и после поиска сцена показывает день целиком; во время запуска — счёт этого запуска.
  if (!AG.on) {
    const b = $('#sent'); if (b) b.textContent = TODAY.base;
    const unit = b?.nextElementSibling;
    if (unit) unit.textContent = `из ${TODAY.limit} сегодня`;
  }
}
async function loadToday() {
  const t = await hhApi('today').catch(() => null);
  if (t) { TODAY.limit = t.limit; TODAY.base = t.sent; }
  renderToday();
}

/* Оценка ИИ: процент того, насколько вакансия подходит резюме. */
const FIT_CLS = n => n >= 80 ? 'hi' : n >= 50 ? 'mid' : 'low';
const fitBadge = ev => ev.fit == null ? '' : `<b class="fit ${FIT_CLS(ev.fit)}" title="Насколько вакансия подходит резюме">${ev.fit}%</b>`;

/* Что отобрано и что пропущено в последнем поиске. */
function agentPassed() {
  const ok = AG.events.filter(e => !e.reason);
  return ok.length ? `<div class="card skg"><div class="skh"><b class="grow">Прошли отбор</b><span class="mono t2">${ok.length}</span></div>${ok.map(e => `<div class="ski"><span class="t">${esc(e.t)}<small>${esc(e.c)}${e.sent ? ' · отклик отправлен' : ''}</small>${e.letter ? `<details><summary class="t2 sm">Письмо</summary><p class="t2 sm">${esc(e.letter)}</p></details>` : ''}</span>${fitBadge(e)}</div>`).join('')}</div>` : '';
}
function agentSkips() {
  const b = $('#skB'); if (!b) return;
  const found = AG.events.length, groups = {};
  AG.events.filter(e => e.reason).forEach(e => (groups[e.reason] ||= []).push(e));
  const cut = Object.values(groups).reduce((n, g) => n + g.length, 0);
  b.innerHTML = found ? `<div class="card pad sksum in"><div class="hero-row"><b class="hero">${cut}</b><span class="t2 sm">отсеяно из ${found}<br>разобранных вакансий</span></div></div>` +
    agentPassed() + Object.entries(groups).map(([why, items]) => `<div class="card skg"><div class="skh"><b class="grow">${esc(why)}</b><span class="tag ${why === 'ИИ-фильтр' ? 'r' : ''}">${why === 'ИИ-фильтр' ? 'ИИ' : 'правило'}</span><span class="mono t2">${items.length}</span></div>${items.map(e => `<div class="ski"><span class="t">${esc(e.t)}<small>${esc(e.c)}${e.why ? ' · ' + esc(e.why) : ''}</small></span>${fitBadge(e)}</div>`).join('')}</div>`).join('')
    : hint('Запустите поиск: здесь появится всё, что агент пропустил.');
}

function agentStop(message) {
  AG.run++; AG.on = false;
  hhApi('cancel', {}).catch(() => {});
  Scene.note(false); Scene.set('pause');
  if (message) toast(message);
}

async function agentStart() {
  if (!OB.resumes.length) return onboarding(0);
  const limit = Math.max(0, TODAY.limit - TODAY.base);
  if (!limit) {
    Scene.set('limit');
    return toast('Дневной лимит откликов исчерпан — продолжу завтра');
  }
  const run = ++AG.run; AG.on = true; AG.image = '';
  AG.events = [];
  Scene.clear(); Scene.counts(0, 0); Scene.set('run');
  $('#feed').replaceChildren();
  const unit = $('#sent')?.nextElementSibling;
  if (unit) unit.textContent = 'откликов отправлено';
  toast(`Отправляю отклики с письмами, не больше ${limit}`);
  try {
    let st = await hhApi('search', { ...agentParams(), send: true, limit }), seen = 0;
    for (;;) {
      if (run !== AG.run) return;
      st.events.filter(e => e.notice).forEach(e => toast(e.notice));
      const cards = st.events.filter(e => !e.notice);
      AG.events.push(...cards);
      if (cards.length) Scene.burst(cards);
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
    AG.on = false; Scene.set('pause');
    stats();
    loadToday();
    if (AG.events.length >= 20 && Scene.cut / AG.events.length >= .8) toast(`Отсеяно ${Scene.cut} из ${AG.events.length}: поправьте поисковые запросы — нажмите`, () => show('set'));
    else toast(AG.events.length ? `Поиск закончен: отправлено ${AG.events.filter(e => e.sent).length}, отсеяно ${Scene.cut}` : 'По этим условиям вакансий не нашлось');
  } catch (e) {
    if (run === AG.run) agentStop(e.message);
  }
}

/* ---------- статистика в «Откликах»: цифры из откликов на hh ---------- */
async function stats() {
  if ($('#hhstats')) await loadMinis();
}
ACT.relogin = () => onboarding(0);

/* ---------- копии и автозапуск ---------- */
ACT.safety = async () => {
  sheet('Копии и запуск', `<div class="stack" id="safe">${spinner('Загружаю…')}</div>`, { sub: 'всё хранится на этом компьютере' });
  try {
    const [auto, copies] = await Promise.all([tgApi('settings/autostart'), tgApi('backups')]);
    copies.backups = copies.backups.filter(b => /^\d{4}-\d\d-\d\d(-\d{6})?$/.test(b.date));
    const box = $('#safe'); if (!box) return;
    box.innerHTML = `${auto.supported ? `<label class="opt"><span class="t">Запускать при входе в систему</span><input type="checkbox" id="auto" ${auto.enabled ? 'checked' : ''}></label>` : ''}
      <button type="button" class="btn w" data-act="copy-now">Сделать копию сейчас</button>
      ${copies.backups.length ? `<div class="card">${copies.backups.map((b, i) => `<div class="row"><span class="t">${esc(b.date.slice(0, 10))}<small>${b.manual ? 'ручная' : 'дневная'} · файлов: ${b.files}</small></span><button type="button" class="pill" data-act="copy-back:${i}">Вернуть</button></div>`).join('')}</div>` : hint('Копий пока нет.')}`;
    if ($('#auto')) $('#auto').onchange = e => tgApi('settings/autostart', { enabled: e.target.checked }).then(() => toast('Сохранено'), x => toast(x.message));
    ACT['copy-now'] = () => tgApi('backups/now', {}).then(ACT.safety, x => toast(x.message));
    copies.backups.forEach((b, i) => {
      ACT['copy-back:' + i] = () => confirm(`Вернуть данные из копии ${b.date}? Нынешние будут заменены.`)
        && tgApi('backups/restore', { date: b.date }).then(r => toast(`Восстановлено файлов: ${r.restored.length}`), x => toast(x.message));
    });
  } catch (e) { const box = $('#safe'); if (box) box.innerHTML = hint(esc(e.message)); }
};

/* ---------- аналитика ---------- */
const rub = v => v ? `${Number(v).toLocaleString('ru-RU')} ₽` : '—';
const bar = (label, value, max, note) => `<div class="bar"><span class="t">${esc(label)}</span><span class="mono t2">${note}</span><i style="width:${max ? Math.max(2, Math.round(value / max * 100)) : 0}%"></i></div>`;
const rates = (title, rows) => rows.length ? `<div class="cap">${title}</div><div class="card pad stack">${rows.map(r => bar(r.name, r.invited / r.sent, 1, `${r.invited} из ${r.sent}`)).join('')}</div>` : '';
ACT.report = async () => {
  sheet('Аналитика', `<div class="stack" id="an">${spinner('Считаю по вашим откликам…')}</div>`, { sub: 'по последним 500 откликам на hh' });
  try {
    const r = await chatApi('report'), box = $('#an'); if (!box) return;
    const f = r.funnel;
    box.innerHTML = `<div class="cap">Воронка</div><div class="card pad stack">${[['Отправлено', f.sent], ['Просмотрено', f.viewed], ['Приглашения', f.invited], ['Отказы', f.refused]].map(([t, v]) => bar(t, v, f.sent, f.sent ? `${v} · ${Math.round(v / f.sent * 100)}%` : v)).join('')}</div>
      <div class="cap">Зарплата в ваших вакансиях</div><div class="card pad nums"><span><b>${rub(r.salary)}</b><small>куда откликались</small></span><span><b>${rub(r.salary_invited)}</b><small>куда пригласили</small></span></div>
      ${rates('Какие резюме дают приглашения', r.resumes)}${rates('Какие слова в названии дают приглашения', r.words)}
      ${r.refusers.length ? `<div class="cap">Отказывали несколько раз и ни разу не позвали</div><div class="card">${r.refusers.map((c, i) => `<div class="row"><span class="t">${esc(c.name)}<small>отказов: ${c.count}</small></span><button type="button" class="pill" data-act="ban:${i}">${ST.excl.includes(c.name) ? 'в исключениях' : 'не откликаться'}</button></div>`).join('')}</div>` : ''}
      <div class="cap">Рынок</div><input class="field" id="mq" value="${esc(D.queries[0]?.q || '')}" placeholder="Должность" aria-label="Должность для разбора рынка"><button type="button" class="btn red w" data-act="market">Зарплаты и чего не хватает</button><div class="stack" id="mk"></div>`;
    r.refusers.forEach((c, i) => {
      ACT['ban:' + i] = () => {
        if (!ST.excl.includes(c.name)) { ST.excl.push(c.name); agentStore(); }
        $(`[data-act="ban:${i}"]`, box).textContent = 'в исключениях';
      };
    });
    ACT.market = async () => {
      const out = $('#mk'); out.innerHTML = spinner('Смотрю вакансии на hh…');
      try {
        const m = await chatApi('market', { resume_id: ST.ob_resume || OB.resumes[0]?.id, text: $('#mq').value.trim() });
        out.innerHTML = `<div class="card pad nums"><span><b>${Number(m.found).toLocaleString('ru-RU')}</b><small>вакансий</small></span><span><b>${rub(m.salary)}</b><small>медиана «от» по ${m.sample}</small></span></div>
          ${m.gaps ? `<div class="cap">Чего нет в резюме</div><div class="card pad"><p style="white-space:pre-wrap">${esc(m.gaps)}</p></div>` : hint(esc(m.error || 'ИИ не дал ответа'))}`;
      } catch (e) { out.innerHTML = hint(esc(e.message)); }
    };
  } catch (e) { const box = $('#an'); if (box) box.innerHTML = hint(esc(e.message)); }
};

/* ---------- Telegram-каналы: настоящие каналы и посты парсера ---------- */
async function tgApi(path, body) {
  const r = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Сервер не ответил');
  return j;
}
const TG = { channels: [], posts: [], total: 0 };

/* ── Q2: приёмник Telegram — свой ретро-терминал в цвет Telegram. Карточка на Главной → «вход» (экран включается) → стопка вакансий.
   Влево — мимо, вправо — написать (агент пишет первое сообщение, вы — в чате), вниз — на потом. Всё на экране — данные парсера. ── */
const TGS = { seen: 0, wrote: 0, skipped: 0 }; // счётчик за этот вход
const tgDirect = () => localStorage.getItem('cj-tg-direct') === '1';
const tgContactOf = p => (p.recipient_options || []).find(c => c.kind === 'telegram') || (p.recipient_options || []).find(c => c.kind === 'email') || null;
// «уровень сигнала» — честно из того, что знает парсер: свежесть и найден ли контакт
function tgSignal(p) {
  const h = p.found_at ? (Date.now() - new Date(p.found_at)) / 36e5 : Infinity, c = tgContactOf(p);
  const n = (h < 24 ? 2 : h < 72 ? 1 : 0) + (c ? 1 : 0) + (c && c.kind === 'telegram' ? 1 : 0);
  const why = (h < 24 ? 'свежая' : h < 72 ? 'за 3 дня' : 'старше 3 дней') + ' · ' + (c ? (c.kind === 'telegram' ? 'контакт в Telegram' : 'есть почта') : 'контакта нет');
  return `<span class="tsig" role="img" aria-label="Сигнал ${n} из 4: ${why}">${[1, 2, 3, 4].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<small>${why}</small></span>`;
}
function tgTerm(s) {
  const off = !s.loading && !s.error && !s.connected;
  const lines = s.loading ? ['> настраиваю приёмник…'] : s.error ? ['> нет связи с приложением', '> ' + s.error]
    : off ? ['> нет сигнала', '> аккаунт Telegram не подключён', `> каналов в списке: ${s.channels}`]
    : [`> каналов на приёме: ${s.channels}`, `> новых за сутки: ${s.day}`, `> ждут решения: ${s.wait}`, `> с контактом: ${s.contact}`, `> написано сегодня: ${s.sent} из ${s.limit}`];
  return `<div class="tterm${off ? ' is-off' : ''}">
    <div class="tterm-scr"><div class="tterm-h"><span>CJ · ПРИЁМНИК TELEGRAM</span><span class="tterm-led">${off ? 'НЕТ СИГНАЛА' : s.loading ? 'ПОИСК' : 'СИГНАЛ'}</span></div>
      <pre class="tterm-out" data-full="${esc(lines.join('\n'))}"></pre><i class="tg-tear" aria-hidden="true"></i>${off ? '<i class="tterm-noise" aria-hidden="true"></i>' : ''}
      <nav class="tterm-menu" aria-label="Приёмник Telegram">${off ? '<button type="button" class="tterm-go" data-act="tg-connect">[ ПОДКЛЮЧИТЬСЯ ▸ ]</button>'
        : `<button type="button" class="tterm-go" data-act="tg-posts" ${s.loading || s.error ? 'disabled' : ''}>[ ВОЙТИ ▸ ]</button>`}
        <button type="button" data-act="tg-channels">[ КАНАЛЫ · ${TG.channels.length} ]</button><button type="button" data-act="tg-settings">[ ОТСЕВ И ПАРСЕР ]</button></nav></div></div>`;
}
// строки печатаются, как на терминале
function typeTerm(pre) {
  const full = pre.dataset.full || '';
  if (REDUCE) { pre.textContent = full; return; }
  let n = 0;
  (function next() { if (!pre.isConnected) return; n = Math.min(full.length, n + 3); pre.textContent = full.slice(0, n); if (n < full.length) setTimeout(next, 18); })();
}
async function tgPane() {
  const box = $('[data-pane-src="tg"]'); if (!box) return;
  const draw = s => { box.innerHTML = tgTerm(s); typeTerm($('.tterm-out', box)); };
  draw({ loading: true });
  try {
    const [settings, page, status] = await Promise.all([tgApi('settings/telegram'), tgApi('telegram/posts?scope=all&limit=200'), tgApi('telegram/status')]);
    Object.assign(TG, { channels: settings.channels, posts: page.posts, resumes: page.resume_options || [], files: page.resumes || [] });
    const fresh = TG.posts.filter(p => p.status === 'new');
    draw({ connected: !!status.connected, channels: TG.channels.length, day: dayCount(), wait: fresh.length, contact: fresh.filter(tgContactOf).length, sent: page.sent_today || 0, limit: page.daily_limit || 0 });
  } catch (e) { draw({ error: e.message }); }
}
const dayCount = () => TG.posts.filter(p => p.found_at && Date.now() - new Date(p.found_at) < 864e5).length;
ACT['tg-connect'] = () => { show('set'); try { CJSettingsHub.openTab('telegram'); } catch { /* вкладка откроется по умолчанию */ } };

/* стопка: влево — мимо, вправо — написать, вниз или звезда — на потом */
const savedIds = () => new Set(JSON.parse(localStorage.getItem('cj-tg-saved') || '[]'));
const setSaved = (id, on) => { const s = savedIds(); if (on) s.add(id); else s.delete(id); localStorage.setItem('cj-tg-saved', JSON.stringify([...s])); };
const deckPost = () => TG.deck[TG.at];
const ago = t => {
  const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000));
  return m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : when(t);
};
function deckList() {
  const saved = savedIds(), q = (TG.q || '').toLowerCase();
  TG.deck = TG.posts.filter(p => p.status === 'new' && saved.has(p.id) === !!TG.onlySaved
    && `${p.title} ${p.text} ${p.channel}`.toLowerCase().includes(q));
  TG.at = 0; TG.undo = [];
  renderDeck();
}
// вход: полоса света раскрывается из карточки во весь экран, потом — стопка
function tgEnter(from) {
  if (REDUCE || !from) return tgDeck();
  const r = from.getBoundingClientRect();
  const o = el(`<div class="tcrt" style="--x:${r.left}px;--y:${r.top}px;--w:${r.width}px;--h:${r.height}px" aria-hidden="true"><i></i></div>`);
  document.body.append(o);
  setTimeout(() => { tgDeck(); o.classList.add('out'); setTimeout(() => o.remove(), 450); }, 600);
}
function tgDeck() {
  Object.assign(TG, { q: '', onlySaved: false }); Object.assign(TGS, { seen: 0, wrote: 0, skipped: 0 });
  open(`<div class="tgd term">
    <header><button type="button" class="sq" data-close aria-label="Назад">${ic('back', 20)}</button>
      <div class="grow"><h2>&gt; ПРИЁМНИК · TELEGRAM</h2><div class="sub" id="tgsub"></div></div>
      <input class="field" type="search" id="tgq" placeholder="поиск" aria-label="Поиск по постам">
      <button type="button" class="sq" data-act="tg-fav" aria-label="Отложенные" aria-pressed="false">${ic('star', 18)}</button></header>
    <div id="deck" tabindex="0" aria-label="Стрелка влево — мимо, вправо — написать, вниз — на потом"></div>
    <footer><button type="button" class="rnd" data-act="tg-undo" aria-label="Вернуть">${ic('refresh', 18)}</button>
      <button type="button" class="rnd no" data-act="tg-skip" aria-label="Мимо">${ic('x', 22)}</button>
      <button type="button" class="btn tterm-go" data-act="tg-main" id="tgmain"></button>
      <button type="button" class="rnd star" data-act="tg-save" aria-label="На потом">${ic('star', 22)}</button></footer>
    <div class="tgd-foot"><label class="tgd-direct"><input type="checkbox" id="tgdirect" ${tgDirect() ? 'checked' : ''}> Отправлять сразу — агент пишет и отправляет сам</label><span id="tgsess"></span></div></div>`, { kind: 'tg', label: 'Вакансии из Telegram' });
  $('#tgq').oninput = e => { TG.q = e.target.value.trim(); deckList(); };
  $('#tgdirect').onchange = e => {
    if (e.target.checked && !confirm('Смахнули вправо — агент сам напишет и сразу отправит первое сообщение с вашего аккаунта Telegram. Включить?')) { e.target.checked = false; return; }
    localStorage.setItem('cj-tg-direct', e.target.checked ? '1' : '0'); renderDeck();
  };
  deckList();
}
function tgSess() {
  const s = $('#tgsess'); if (s) s.textContent = `просмотрено ${TGS.seen} · написано ${TGS.wrote} · пропущено ${TGS.skipped}`;
  const sub = $('#tgsub'); if (sub) sub.textContent = `в стопке ${Math.max(0, TG.deck.length - TG.at)} · новых за сутки ${dayCount()} · каналов ${TG.channels.length}`;
}
renderDeck = () => {
  const d = $('#deck'); if (!d) return;
  const rest = TG.deck.slice(TG.at, TG.at + 3).reverse(), p = deckPost(), main = $('#tgmain');
  const pc = p && tgContactOf(p);
  main.disabled = !p;
  main.innerHTML = `${ic('send', 18)} ${pc && pc.kind === 'telegram' && tgDirect() ? 'Отправить' : 'Написать'}`;
  tgSess();
  if (!rest.length) { d.innerHTML = `<div class="post term endp"><b>&gt; стопка пуста_</b><p>${TG.onlySaved ? 'Отложенных нет.' : 'Новые вакансии придут, когда каналы их опубликуют.'}</p></div>`; return; }
  d.innerHTML = '';
  rest.forEach((x, k) => {
    const ct = tgContactOf(x), channel = String(x.channel || x.source || 'telegram').replace(/^@/, '');
    const link = String(x.link || '').startsWith('https://') ? `<a class="pill" href="${esc(x.link)}" target="_blank" rel="noopener">пост ↗</a>` : '';
    const to = ct ? '→ ' + esc(ct.kind === 'email' ? ct.value : '@' + String(ct.value).replace(/^@/, '')) : '→ контакта нет — впишете сами';
    d.append(el(`<article class="post term" style="--k:${rest.length - 1 - k}"><i class="tg-tear" aria-hidden="true"></i><span class="stamp l">МИМО</span><span class="stamp r">НАПИСАТЬ</span><span class="stamp d">НА ПОТОМ</span>
      <div class="tpost-h"><span>№ ${TG.deck.indexOf(x) + 1}/${TG.deck.length}</span><b>@${esc(channel)}</b><span>${x.found_at ? ago(x.found_at) : ''}</span></div>
      ${tgSignal(x)}
      <div class="text"><h3>${esc(x.title || x.company || 'Вакансия')}</h3><div class="body">${esc(x.text || '')}</div></div>
      <div class="tpost-f"><span>${to}</span>${link}</div></article>`));
  });
  flingByHand(d.lastElementChild);
  dupMark();
  d.onkeydown = e => {
    if (e.key === 'ArrowLeft') swipe(-1);
    if (e.key === 'ArrowRight') swipe(1);
    if (e.key === 'ArrowDown') { e.preventDefault(); ACT['tg-save'](); }
  };
  d.focus({ preventScroll: true });
};
// карточка улетает: влево, вправо или вниз
const nextPost = dir => {
  const c = $('#deck')?.lastElementChild;
  TGS.seen++;
  if (c && !REDUCE) {
    c.dataset.gone = 1;
    c.style.transition = 'transform .38s cubic-bezier(.5,0,.75,.3), opacity .38s';
    c.style.transform = dir === 2 ? 'translateY(110%) scale(.92)' : `translate(${dir > 0 ? 130 : -130}%, 40px) rotate(${dir > 0 ? 16 : -16}deg)`;
    c.style.opacity = 0;
  }
  setTimeout(() => { TG.at++; renderDeck(); }, REDUCE ? 0 : 380);
};
// тянем карточку: штампы проявляются по мере сдвига; вверх — прокрутка текста
function flingByHand(c) {
  let x0 = null, y0 = 0, dx = 0, dy = 0;
  const vars = (l, r, d) => { c.style.setProperty('--l', l); c.style.setProperty('--r', r); c.style.setProperty('--d', d); };
  const reset = () => { c.style.transform = ''; vars(0, 0, 0); };
  c.onpointerdown = e => { if (e.target.closest('a,button')) return; x0 = e.clientX; y0 = e.clientY; dx = dy = 0; };
  c.onpointermove = e => {
    if (x0 === null) return; dx = e.clientX - x0; dy = e.clientY - y0;
    if (!c.classList.contains('drag')) {
      if (Math.hypot(dx, dy) < 10 || (dy < 0 && -dy > Math.abs(dx))) return;
      c.classList.add('drag'); c.setPointerCapture(e.pointerId);
    }
    c.style.transform = `translate(${dx}px, ${Math.max(0, dy)}px) rotate(${dx / 18}deg)`;
    vars(Math.max(0, -dx / 110), Math.max(0, dx / 110), Math.max(0, (dy - Math.abs(dx)) / 110));
  };
  c.onpointerup = c.onpointercancel = e => {
    x0 = null; const was = c.classList.contains('drag'); c.classList.remove('drag');
    if (!was || e.type !== 'pointerup') return reset();
    if (dy > 110 && dy > Math.abs(dx)) return ACT['tg-save']();
    if (Math.abs(dx) <= 100) return reset();
    if (dx > 0) reset(); // «написать»: карточка ждёт, пока агент составит сообщение
    swipe(Math.sign(dx));
  };
}
const setStatus = (p, status) => tgApi(`telegram/posts/${encodeURIComponent(p.id)}/status`, { status }).then(() => { p.status = status; }).catch(e => toast(e.message));
const deckBusy = () => { const c = $('#deck')?.lastElementChild; return !c || !deckPost() || c.dataset.gone || c.classList.contains('writing'); };
swipe = dir => {
  if (deckBusy()) return;
  const p = deckPost();
  if (dir > 0) return tgWrite(p);
  TG.undo.push([p, dir]); TGS.skipped++;
  setStatus(p, 'hidden');
  nextPost(dir);
};
ACT['tg-skip'] = () => swipe(-1);
ACT['tg-save'] = () => {
  if (deckBusy()) return;
  const p = deckPost();
  setSaved(p.id, !TG.onlySaved);
  TG.undo.push([p, 2]);
  toast(TG.onlySaved ? 'Убрано из отложенных' : 'Отложено на потом');
  nextPost(2);
};
ACT['tg-undo'] = async () => {
  const last = TG.undo.pop(); if (!last) return toast('Возвращать нечего');
  const [p, dir] = last;
  if (dir === 2) setSaved(p.id, TG.onlySaved); else { await setStatus(p, 'new'); TGS.skipped--; }
  TGS.seen--; TG.at--; renderDeck();
};
ACT['tg-fav'] = b => { TG.onlySaved = !TG.onlySaved; b.setAttribute('aria-pressed', TG.onlySaved); deckList(); };
ACT['tg-main'] = () => swipe(1);

// «Написать»: агент составляет первое сообщение → чат в «Общении» с этим человеком, текст уже в поле.
// С «Отправлять сразу» — агент отправляет сам, вы попадаете в начатую переписку. Нет Telegram-контакта — окно с почтой / ручным контактом.
async function tgWrite(p) {
  const c = (p.recipient_options || []).find(x => x.kind === 'telegram');
  if (!c || !window.CJAppsHub?.openChatWith) return tgReply(p);
  const nick = String(c.value).replace(/^@/, ''), path = `telegram/posts/${encodeURIComponent(p.id)}`;
  const top = $('#deck')?.lastElementChild, btn = $('#tgmain');
  top?.classList.add('writing'); if (btn) { btn.disabled = true; btn.innerHTML = `${ic('spark', 16)} Агент пишет…`; }
  try {
    const pick = pickResume(p), resume = pick ? pick.r.name : '';
    const d = await tgApi(path + '/draft', { contact: c.value, rewrite: false, resume });
    const chat = { platform: 'telegram', id: nick, title: '@' + nick, company: p.channel ? '@' + String(p.channel).replace(/^@/, '') : 'Telegram', link: 'https://t.me/' + nick };
    if (tgDirect()) {
      await tgApi(path + '/send', { contact: c.value, text: d.text, resume });
      p.status = 'sent'; toast('Агент отправил первое сообщение @' + nick);
      CJAppsHub.openChatWith(chat);
    } else CJAppsHub.openChatWith(chat, { text: d.text, template: d.source === 'template', viaPost: { id: p.id, contact: c.value, resume, file: pick && resumeChip(pick.r, 'выбрал агент · ' + pick.why).replace(/<button[^>]*>сменить<\/button>/, ''), done: false, onSent: () => { p.status = 'sent'; } } });
  } catch (e) {
    toast(e.message); top?.classList.remove('writing'); renderDeck();
  }
}

// резюме выбирает агент: по языку поста, и честно показывает, что совпало с текстом вакансии
function pickResume(p) {
  const r = TG.resumes.find(x => x.russian === p.russian) || TG.resumes[0];
  if (!r) return null;
  const text = `${p.title || ''} ${p.text || ''}`.toLowerCase();
  const hits = String(r.label || r.name).split('—').pop().replace(/\(.*?\)|·.*$/g, '').split(/[\s,/]+/).filter(w => w.length > 1 && new RegExp(`(^|[^a-zа-яё])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-zа-яё]|$)`).test(text));
  const why = p.russian === true ? 'пост на русском — беру русское резюме' : p.russian === false ? 'пост не на русском — беру английское резюме' : 'язык поста не понял — беру первое резюме';
  return { r, why, hits };
}
const fileSize = name => { const f = (TG.files || []).find(x => x.value === name || x.name === name); return f ? Math.max(1, Math.round(f.size / 1024)) + ' КБ' : 'PDF'; };
const resumeChip = (r, how) => r ? `<div class="tw-file" role="group" aria-label="Прикреплено резюме">
    <span class="tw-clip" aria-hidden="true">${ic('doc', 18)}</span>
    <span class="tw-fn"><b>${esc(r.label || r.name)}</b><small>${esc(fileSize(r.name))} · ${esc(how)}</small></span>
    <button type="button" class="lnk c" data-tw="pick">сменить</button></div>`
  : `<div class="tw-file is-none"><span class="tw-fn"><b>Без резюме</b><small>письмо уйдёт без файла</small></span><button type="button" class="lnk c" data-tw="pick">прикрепить</button></div>`;

// «Написать» без Telegram-контакта: окно как чат в «Общении» — агент читает пост, прикрепляет резюме, находит контакт и пишет
function tgReply(p) {
  const known = () => (p.recipient_options || []).filter(c => ['telegram', 'email'].includes(c.kind));
  const label = c => c.kind === 'email' ? c.value : '@' + String(c.value).replace(/^@/, '');
  const channel = String(p.channel || 'telegram').replace(/^@/, ''), path = `telegram/posts/${encodeURIComponent(p.id)}`;
  const kase = (m, l) => window.CJAppsHub?.kase ? CJAppsHub.kase(m, l) : '';
  const long = (p.text || '').length > 520;
  const sh = open(`<div class="sh-head app-h ah-d-head"><span class="ah-d-logo"><span class="tw-ava">${esc(channel[0].toUpperCase())}</span></span>
      <div class="grow"><h3 class="ell">${esc(p.title || 'Вакансия')}</h3>${String(p.link || '').startsWith('https://') ? `<a class="sub ah-chat-link" href="${esc(p.link)}" target="_blank" rel="noopener">@${esc(channel)} ${ic('out', 11)}</a>` : `<span class="sub">@${esc(channel)}</span>`}</div>
      <span class="ah-st ah-st-new">Новая</span><button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div>
    <div class="sh-body chat ah-chat-body tw-body">
      <div class="bw tw-post"><div class="b${long ? ' is-cut' : ''}">${esc(p.text || '')}</div><div class="b-time">@${esc(channel)} · ${p.found_at ? esc(ago(p.found_at)) : 'пост'}${long ? ' · <button type="button" class="lnk" data-tw="more">показать всё</button>' : ''}</div></div>
      <ol class="tw-log" aria-live="polite"></ol></div>
    <div class="tw-att"></div>
    <div class="ah-ai-bar" hidden></div>
    <form class="sh-foot chatbar ah-compose tw-bar"><div class="ah-field"><textarea class="field" name="text" rows="1" maxlength="4000" placeholder="Письмо работодателю" aria-label="Письмо работодателю"></textarea></div>
      <span class="ah-send-wrap"><button type="button" class="ah-bot" data-tw="ai" title="Кейс напишет письмо" aria-label="Кейс напишет письмо">${kase('think')}</button>
      <button class="send" aria-label="Отправить">${ic('send', 18)}</button></span></form>`, { cls: 'tall ah-drawer tw', label: 'Написать по вакансии' });
  const $s = q => sh.querySelector(q), log = $s('.tw-log'), att = $s('.tw-att'), bar = $s('.tw-bar'), field = bar.elements.text, aiBar = $s('.ah-ai-bar'), body = $s('.tw-body');
  const mood = m => { const k = bar.querySelector('.kase'); if (k) k.dataset.mood = m; };
  const wait = ms => new Promise(r => setTimeout(r, REDUCE ? 0 : ms));
  const grow = () => { field.style.height = 'auto'; field.style.height = Math.min(field.scrollHeight, 220) + 'px'; };
  const step = (html, cls = '') => { const li = el(`<li class="tw-step ${cls}">${html}</li>`); log.append(li); body.scrollTo({ top: body.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' }); return li; };
  const finish = (li, html) => { li.classList.add('done'); if (html) li.innerHTML = html; };
  let resume = null, contact = null, code = '', typing = 0, drafts = [], tpl = false;

  function attach(r, how) {
    resume = r;
    att.innerHTML = resumeChip(r, how);
    const f = att.firstElementChild; if (!REDUCE) { f.classList.add('in'); }
  }
  function picker() {
    const list = [...TG.resumes, null];
    att.innerHTML = `<div class="tw-pick" role="listbox" aria-label="Резюме">${list.map((r, i) => `<button type="button" role="option" data-tw-r="${i}" aria-selected="${r ? r.name === resume?.name : !resume}">${ic(r ? 'doc' : 'x', 15)}<span>${esc(r ? r.label || r.name : 'Без резюме')}</span></button>`).join('')}</div>`;
    att.onclick = e => {
      const b = e.target.closest('[data-tw-r]'); if (!b) return;
      const r = list[+b.dataset.twR]; att.onclick = null;
      attach(r, 'выбрали вы');
      step(r ? `Вы прикрепили <b>${esc(r.label || r.name)}</b>` : 'Вы убрали резюме — письмо уйдёт без файла', 'you done');
      if (!r || !contact || bar.classList.contains('ai-busy')) return;
      if (field.dataset.ai === '1' || !field.value.trim()) draft(true, 'Переписываю письмо под это резюме…');
      else step('Письмо вы правили сами — <button type="button" class="lnk" data-tw="ai">переписать под это резюме</button>', 'you done');
    };
  }
  // кому: известный контакт — берём, нет — агент спрашивает прямо в ленте
  async function recipient() {
    if (contact) return contact;
    const value = ($s('[name="tw-to"]')?.value || '').trim();
    if (!value) throw new Error('Укажите, кому написать');
    const found = known().find(c => String(c.value).replace(/^@/, '').toLowerCase() === value.replace(/^@/, '').toLowerCase());
    if (found) return (contact = found);
    const added = { kind: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? 'email' : 'telegram', value };
    await tgApi(path + '/contacts', added);
    (p.recipient_options ||= []).push(added);
    return (contact = added);
  }
  function typeIn(text) {
    const t = ++typing, words = text.split(/(\s+)/); let n = 0;
    field.dataset.ai = '1';
    if (REDUCE) { field.value = text; grow(); return paint(); }
    (function next() {
      if (t !== typing) return;
      n = Math.min(words.length, n + 2); field.value = words.slice(0, n).join(''); grow();
      if (n < words.length) setTimeout(next, Math.max(14, 900 / words.length));
      else { mood('done'); setTimeout(() => mood('idle'), 1400); paint(); }
    })();
  }
  function paint() {
    aiBar.hidden = !(field.dataset.ai === '1' && field.value.trim());
    aiBar.classList.toggle('is-tpl', tpl);
    aiBar.innerHTML = tpl
      ? `<span class="ah-ai-tag">${ic('doc', 12)}Шаблон из настроек — ИИ не ответил</span><button type="button" class="ah-ai-more" data-tw="ai">${ic('refresh', 12)}Попробовать ещё раз</button>`
      : `<span class="ah-ai-tag">${ic('spark', 12)}Письмо агента — поправьте или отправьте</span><button type="button" class="ah-ai-more" data-tw="ai">${ic('refresh', 12)}Другой</button>`;
  }
  async function draft(rewrite, what) {
    if (bar.classList.contains('ai-busy')) return;
    const keep = field.value;
    bar.classList.add('ai-busy'); aiBar.hidden = true; mood('think');
    const li = step(what || 'Пишу письмо под эту вакансию…', 'busy');
    field.value = ''; field.placeholder = 'Агент пишет письмо…'; grow();
    try {
      const c = await recipient();
      const d = await tgApi(path + '/draft', { contact: c.value, rewrite, resume: resume ? resume.name : '' });
      const was = tpl; code = d.code; drafts.push(d.text); tpl = d.source === 'template';
      if (tpl) { li.classList.add('warn'); finish(li, 'ИИ не ответил — подставил ваш шаблон из настроек. Можно попробовать ещё раз'); }
      else finish(li, what ? `Переписал письмо под <b>${esc(resume ? resume.label || resume.name : 'резюме')}</b>` : was ? 'ИИ ответил — написал письмо по вакансии и вашему резюме' : rewrite ? 'Написал другой вариант' : 'Написал письмо по вакансии и вашему резюме — проверьте и отправьте');
      bar.classList.remove('ai-busy'); typeIn(d.text || '');
    } catch (e) { li.remove(); field.value = keep; grow(); bar.classList.remove('ai-busy'); mood('oops'); setTimeout(() => mood('idle'), 1600); toast(e.message); }
    finally { field.placeholder = 'Письмо работодателю'; }
  }

  // сценарий агента: каждое решение — строка в ленте
  (async () => {
    mood('think');
    const read = step('Читаю вакансию…', 'busy'); await wait(650);
    const pick = pickResume(p);
    finish(read, pick && pick.hits.length ? `Прочитал. В вакансии есть то, что в названии вашего резюме: <b>${pick.hits.map(esc).join(', ')}</b>` : 'Прочитал вакансию');
    await wait(350);
    if (pick) { const s = step('Выбираю резюме…', 'busy'); await wait(550); finish(s, `Резюме: ${esc(pick.why)}`); attach(pick.r, 'выбрал агент'); }
    else step('Резюме для Telegram не загружены — письмо уйдёт без файла', 'done warn');
    await wait(450);
    const cs = known();
    if (cs.length) {
      contact = cs[0];
      step(`Нашёл контакт в посте: <b>${esc(label(contact))}</b>${cs.length > 1 ? ` <span class="tw-alt">${cs.slice(1).map((c, i) => `<button type="button" class="chip" data-tw-c="${i + 1}">${esc(label(c))}</button>`).join('')}</span>` : ''}`, 'done');
      return draft(false);
    }
    mood('idle');
    const ask = step(`В посте нет контакта. Кому написать?<span class="tw-ask"><input class="field" name="tw-to" placeholder="@username или email" autocomplete="off" aria-label="Кому написать"><button type="button" class="btn" data-tw="to">Готово</button></span>`, 'ask');
    setTimeout(() => ask.querySelector('input').focus(), 300);
    ask.querySelector('input').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); sh.querySelector('[data-tw="to"]').click(); } };
  })();

  sh.addEventListener('click', async e => {
    const a = e.target.closest('[data-tw]')?.dataset.tw, alt = e.target.closest('[data-tw-c]');
    if (alt) { contact = known()[+alt.dataset.twC]; code = ''; step(`Пишу на <b>${esc(label(contact))}</b>`, 'you done'); return draft(false); }
    if (a === 'more') { $s('.tw-post .b').classList.remove('is-cut'); e.target.remove(); }
    if (a === 'pick') picker();
    if (a === 'ai') draft(!!field.value.trim());
    if (a === 'to') {
      const box = e.target.closest('.tw-step');
      try { const c = await recipient(); finish(box, `Кому: <b>${esc(label(c))}</b>`); box.classList.remove('ask'); draft(false); }
      catch (err) { shake(box.querySelector('input')); toast(err.message); }
    }
  });
  field.oninput = () => { typing++; grow(); if (!field.value.trim()) { field.dataset.ai = ''; aiBar.hidden = true; } };
  field.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); bar.requestSubmit(); } };
  bar.onsubmit = async ev => {
    ev.preventDefault();
    const text = field.value.trim();
    if (!text) return shake(field);
    try {
      const c = await recipient();
      if (!confirm(`Отправить ${label(c)} ${c.kind === 'email' ? 'с вашей почты' : 'с вашего аккаунта Telegram'}${resume ? ' вместе с резюме' : ''}?`)) return;
      typing++; field.value = ''; aiBar.hidden = true; grow();
      bar.classList.remove('ai-send'); void bar.offsetWidth; bar.classList.add('ai-send');
      const b = el(`<div class="bw me fly sending"><div class="b me">${esc(text)}</div><div class="b-time">${resume ? ic('doc', 11) + ' резюме · ' : ''}<span class="ah-sent">Отправляю…</span></div></div>`);
      log.after(b); body.scrollTo({ top: body.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' });
      const file = resume ? resume.name : '';
      if (c.kind === 'email') { if (!code) code = (await tgApi(path + '/draft', { contact: c.value, rewrite: false })).code; await tgApi(`hr-drafts/${encodeURIComponent(code)}/send`, { text, resume: file }); }
      else await tgApi(path + '/send', { contact: c.value, text, resume: file });
      b.classList.remove('sending'); b.querySelector('.ah-sent').innerHTML = ic('check', 12) + ' Отправлено';
      mood('done'); p.status = 'sent'; TGS.wrote++;
      await wait(900); close(); toast('Отправлено'); nextPost(1);
    } catch (err) {
      sh.querySelector('.bw.sending')?.classList.replace('sending', 'failed');
      const s = sh.querySelector('.bw.failed .ah-sent'); if (s) s.textContent = 'Не ушло';
      if (!field.value) { field.value = text; grow(); }
      mood('oops'); toast(err.message);
    }
  };
}

function tgChannels() {
  const hue = c => [...c].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  const count = c => TG.posts.filter(p => (p.channel || '').toLowerCase().replace(/^@/, '') === c.toLowerCase()).length;
  const row = (c, i) => `<div class="row chr" style="--h:${hue(c)};--i:${i}"><span class="chav">${esc(c[0].toUpperCase())}</span>
    <span class="t">@${esc(c)}<small>${count(c) ? `в ленте: ${count(c)}` : "пока без вакансий"}</small></span>
    <a class="ib" href="https://t.me/${encodeURIComponent(c)}" target="_blank" rel="noopener" aria-label="Открыть @${esc(c)}">${ic('out', 15)}</a>
    <button type="button" class="ib" data-act="tg-del:${i}" aria-label="Убрать @${esc(c)}">${ic('x', 15)}</button></div>`;
  sheet('Каналы', `<form class="chadd" data-form="tg-add"><span class="chat">@</span>
      <input class="field" name="channel" placeholder="канал, ссылка t.me или несколько через пробел" aria-label="Каналы" autocomplete="off">
      <button class="btn red" aria-label="Добавить">${ic('plus', 18)}</button></form>
    ${TG.channels.length > 8 ? `<input class="field" id="chq" placeholder="Найти среди ${TG.channels.length} каналов" aria-label="Поиск канала">` : ''}
    <div class="card chl">${TG.channels.map(row).join('') || `<p class="t2 sm chempty">Каналов пока нет. Вставьте ссылку вида t.me/название.</p>`}</div>`,
    { sub: `${TG.channels.length} ${TG.channels.length === 1 ? 'канал' : 'каналов'}: из них агент берёт вакансии` });
  const save = async (channels, msg) => {
    try { TG.channels = (await tgApi('settings/telegram', { channels })).channels; tgPane(); tgChannels(); if (msg) msg(); }
    catch (e) { toast(e.message); }
  };
  TG.channels.forEach((c, i) => {
    ACT['tg-del:' + i] = b => {
      b.closest('.chr').classList.add('out');
      const before = TG.channels;
      setTimeout(() => save(before.filter(x => x !== c), () => toast(`@${c} убран · нажмите, чтобы вернуть`, () => save(before))), REDUCE ? 0 : 260);
    };
  });
  const q = $('#chq');
  if (q) q.oninput = () => $$('.chr').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q.value.trim().toLowerCase().replace(/^@/, '')); });
  FORMS['tg-add'] = f => {
    const add = f.elements.channel.value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
    if (!add.length) return shake(f.elements.channel);
    const bare = x => x.replace(/^(https?:\/\/)?(t\.me\/|@)/i, '').toLowerCase();
    const fresh = add.filter(x => !TG.channels.some(c => c.toLowerCase() === bare(x)));
    if (!fresh.length) return toast('Эти каналы уже есть');
    return save([...TG.channels, ...fresh], () => { toast(fresh.length > 1 ? `Добавлено каналов: ${fresh.length}` : 'Канал добавлен'); const last = $('.chl .chr:last-child'); if (last) restart(last, 'pop'); });
  };
}
ACT['tg-posts'] = b => tgEnter(b && b.closest ? b.closest('.tterm') : null);
ACT['tg-channels'] = tgChannels;

/* ---------- нейросеть, письма и прожарка резюме ---------- */
const AI_ORDER = ['claude', 'openai', 'gemini', 'deepseek', 'groq'];
// Подписи и модели на случай, если /api/hh/ai ещё не ответил: приходят
// с бэкенда (ai_config.PROVIDERS), здесь — те же значения для отрисовки.
const AI_SPECS = {
  claude: ['Anthropic (Claude)', 'claude-haiku-5-5', 'ключ Anthropic'],
  openai: ['ChatGPT', 'gpt-6-luna', 'ключ OpenAI'],
  gemini: ['Gemini', 'gemini-3.1-flash-lite', 'ключ Google AI Studio'],
  deepseek: ['DeepSeek', 'deepseek-chat', 'ключ DeepSeek'],
  groq: ['Groq', 'openai/gpt-oss-120b', 'быстрый, бесплатный тариф'],
};
const aiProviders = () => (AG.ai.providers?.length ? AG.ai.providers
  : AI_ORDER.map(k => ({ key: k, label: AI_SPECS[k][0], model: AI_SPECS[k][1], note: AI_SPECS[k][2], has_key: false, enabled: false, primary: false })));
const aiLabel = key => (aiProviders().find(p => p.key === key)?.label || key || 'настроена');
// Сеть по виду ключа — тот же порядок, что у бэкенда (ai_config._key_candidates);
// sk- бывает и у OpenAI, и у DeepSeek — там сеть определит проверка запросом.
function aiGuess(key) {
  if (!key) return '';
  if (key.startsWith('sk-ant-')) return 'claude';
  if (key.startsWith('gsk_')) return 'groq';
  if (/^(AIza|AQ\.)/.test(key)) return 'gemini';
  if (/^sk-(proj|svcacct)-/.test(key)) return 'openai';
  if (key.startsWith('sk-')) return 'sk';
  return '';
}
const pick = (name, value, current, title, sub, mark = '') => `<label class="opt">${mark}<span class="t">${title}${sub ? `<small>${sub}</small>` : ''}</span><input type="radio" name="${name}" value="${value}" ${value === current ? 'checked' : ''}></label>`;
function aiPanelMarkup() {
  const chain = AG.ai.chain || [];
  const rows = aiProviders().map(p => {
    const idx = chain.indexOf(p.key);
    const base = idx === 0 ? 'основная' : idx > 0 ? 'запасная' : 'выключена';
    const status = !p.has_key ? 'ключ не добавлен'
      : p.last_error ? base + ' · ' + p.last_error
        : idx === 0 ? 'основная — пробуем первой'
          : idx > 0 ? 'запасная · нажмите, чтобы сделать основной' : 'выключена';
    return '<div class="opt ai-prov' + (idx >= 0 ? ' on' : '') + (p.has_key ? '' : ' off') + '" data-ai-key="' + esc(p.key) + '">' +
      aiBrandMark(p.key) + '<span class="t">' + esc(p.label) + '<small>' + esc(p.model) + ' · ' + esc(status) + '</small></span>' +
      (idx > 0 ? '<button type="button" class="ai-make-primary" aria-label="Сделать основной: ' + esc(p.label) + '">Основная</button>' : '') +
      '<button type="button" class="tg" role="switch" aria-checked="' + (idx >= 0) + '" data-ai-chain="' + esc(p.key) + '" aria-label="' + esc(p.label) + ' в цепочке"' +
      (p.has_key ? '' : ' disabled') + '><i></i></button></div>';
  }).join('');
  return '<div class="stack ai-panel"><form class="stack" data-form="ai">' +
    '<input class="field" name="key" type="password" placeholder="Вставьте ключ любой сети" autocomplete="off" aria-label="Ключ нейросети">' +
    '<p class="hint" id="aiDetect">Сеть и модель определим по ключу.</p>' +
    '<button class="btn red w" type="submit">Проверить и добавить</button></form>' +
    '<p class="t2 sm">Цепочка сетей</p><div class="stack" id="aiChain">' + rows + '</div>' +
    hint('Основная сеть пробуется первой. Нажмите на запасную сеть, чтобы сделать её основной.') + '</div>';
}

function bindAiPanel(box, inline = false) {
  const form = $('[data-form="ai"]', box), detect = $('#aiDetect', box);
  form.elements.key.oninput = () => {
    const key = form.elements.key.value.trim(), guess = aiGuess(key);
    const provider = aiProviders().find(p => p.key === guess);
    detect.textContent = !key ? 'Сеть и модель определим по ключу.'
      : provider ? 'Похоже на ' + provider.label + ' · ' + provider.model + '.'
        : guess === 'sk' ? 'Проверим ключ OpenAI и DeepSeek.' : 'Проверим ключ доступных сетей.';
  };
  const apply = async (path, body, message) => {
    try {
      AG.ai = await hhApi(path, body);
      if (inline) renderInlineAiPanel(box);
      else { close(); renderSet(); aiSheet(); }
      toast(typeof message === 'function' ? message(AG.ai) : message);
    } catch (error) { toast(error.message); }
  };
  if (inline) form.onsubmit = async event => {
    event.preventDefault(); event.stopPropagation();
    const key = form.elements.key.value.trim();
    if (!key) return shake(form.elements.key);
    const button = $('button', form); button.disabled = true; button.textContent = 'Проверяю ключ…';
    try {
      AG.ai = await hhApi('ai', { api_key: key });
      renderInlineAiPanel(box);
      toast('Ключ принят · ' + aiLabel(AG.ai.detected));
    } catch (error) {
      button.disabled = false; button.textContent = 'Проверить и добавить'; toast(error.message);
    }
  };
  $('#aiChain', box).onclick = event => {
    const sw = event.target.closest('[data-ai-chain]');
    if (sw) {
      if (sw.disabled) return;
      const key = sw.dataset.aiChain, enabled = sw.getAttribute('aria-checked') !== 'true';
      return apply('ai/chain', { provider: key, enabled }, () => aiLabel(key) + (enabled ? ' в цепочке' : ' выключена'));
    }
    const row = event.target.closest('.ai-prov'); if (!row) return;
    const provider = aiProviders().find(p => p.key === row.dataset.aiKey); if (!provider) return;
    if (!provider.has_key) return toast('Сначала вставьте ключ этой сети');
    if (!provider.enabled) return apply('ai/chain', { provider: provider.key, enabled: true }, provider.label + ' в цепочке');
    if (provider.primary) return toast(provider.label + ' уже основная');
    return apply('ai/primary', { provider: provider.key }, provider.label + ' теперь основная');
  };
}

function renderInlineAiPanel(host) {
  host.innerHTML = aiPanelMarkup();
  bindAiPanel(host, true);
}

function aiSheet() {
  const box = sheet('Нейросеть', aiPanelMarkup());
  bindAiPanel(box);
}
ACT.letters = () => {
  const mode = ST.letter_mode || 'ai', tone = ST.letter_tone || 'natural';
  const styles = AG.ai.letter_styles || {};
  const style = ST.letter_style || AG.ai.letter_style_default || 'neutral';
  // Правила стилей держит бэкенд (/api/hh/ai): интерфейс только рисует
  // подписи и показывает свёрнутые заводские правила как есть.
  const styleTitle = k => styles[k]?.label || LSTYLE[k];
  const factoryRules = k => [AG.ai.letter_prompt || '', styles[k]?.rules || ''].filter(Boolean).join('\n\n');
  const stylePicks = (Object.keys(styles).length ? Object.keys(styles) : Object.keys(LSTYLE))
    .map(k => pick('style', k, style, styleTitle(k), styles[k]?.hint || '')).join('');
  sheet('Сопроводительные письма', `<form class="stack" data-form="letters">
    <label class="opt"><span class="t">Письмо к каждому отклику<small>иначе только там, где вакансия требует</small></span><input type="checkbox" name="always" ${ST.letter_always !== false ? 'checked' : ''}></label>
    <p class="t2 sm">Кто пишет</p>${pick('mode', 'ai', mode, 'ИИ под вакансию', 'своё письмо на каждый отклик')}${pick('mode', 'own', mode, 'Свой текст', 'одно письмо для всех')}
    <div class="stack" data-for="ai"><p class="t2 sm">Стиль письма</p>${stylePicks}${hint('Стиль — о чём письмо и как оно цепляет, тон — как звучит. Этот же стиль уходит в отклики на других площадках.')}<p class="t2 sm">Тон</p>${pick('tone', 'business', tone, 'Деловой')}${pick('tone', 'natural', tone, 'Деловой и естественный')}${pick('tone', 'lively', tone, 'Живой')}
      <p class="t2 sm">Ваш стиль</p><textarea class="field" name="prompt" rows="4" maxlength="4000" placeholder="Например: пиши сдержанно, без восклицаний, с лёгкой иронией" aria-label="Ваш стиль">${esc(ST.letter_prompt || '')}</textarea>${hint('Калибровка: как говорите вы. Добавится поверх стиля и тона — факты, объём и правила останутся.')}
      <p class="t2 sm">Инструкции для ИИ</p><textarea class="field" name="notes" rows="3" maxlength="2000" placeholder="Например: упоминай опыт с Kubernetes, не пиши про зарплату" aria-label="Инструкции для ИИ">${esc(ST.letter_notes || '')}</textarea>
      <details><summary>Заводские правила</summary><p class="t2 sm" id="letterRules" style="white-space:pre-wrap"></p></details>
      <button type="button" class="lnk c" data-act="letter-reset">Очистить стиль</button></div>
    <div class="stack" data-for="own"><textarea class="field" name="own" rows="7" maxlength="5000" placeholder="Здравствуйте! …" aria-label="Текст письма">${esc(ST.letter_own || '')}</textarea></div>
    <p class="t2 sm">Ссылки к отклику: портфолио, видео, проекты</p><textarea class="field" name="links" rows="3" maxlength="3000" placeholder="Портфолио | https://…&#10;ML-проект | https://… | ml, нейросет" aria-label="Ссылки к отклику">${esc(ST.letter_links || '')}</textarea>${hint('Строка: название | ссылка | слова. Без слов ссылка идёт в каждое письмо, со словами — только если они есть в вакансии. Файлы hh в чат через приложение не принимает.')}
    <p class="t2 sm">Контакты в конце письма</p><textarea class="field" name="contacts" rows="2" maxlength="300" placeholder="Телеграм: @nickname" aria-label="Контакты">${esc(ST.letter_contacts || '')}</textarea>
    <button class="btn red w">Сохранить</button></form>`);
  const form = $('[data-form="letters"]');
  const sync = () => {
    $$('[data-for]', form).forEach(e => { e.hidden = e.dataset.for !== form.elements.mode.value; });
    const rules = $('#letterRules');
    if (rules) rules.textContent = factoryRules(form.elements.style.value);
  };
  form.onchange = sync; sync();
  ACT['letter-reset'] = () => { form.elements.prompt.value = ''; form.elements.prompt.focus(); };
  FORMS.letters = f => {
    const e = f.elements, own = e.own.value.trim(), prompt = e.prompt.value.trim();
    if (e.mode.value === 'own' && !own) return shake(e.own);
    Object.assign(ST, { letter_always: e.always.checked, letter_mode: e.mode.value, letter_style: e.style.value, letter_tone: e.tone.value, letter_own: own,
      letter_contacts: e.contacts.value.trim(), letter_notes: e.notes.value.trim(), letter_links: e.links.value.trim(), letter_prompt: prompt });
    close(); saved(); renderSet();
  };
};
ACT.preview = letterPreview;
ACT.roast = async () => {
  if (!OB.resumes.length) return onboarding(0);
  if (!AG.ai.configured) return aiSheet();
  const resume = ST.ob_resume || OB.resumes[0].id;
  sheet('Прожарка резюме', `<div id="roast">${spinner('Читаю резюме…')}</div>`);
  try {
    const text = await chatApi('roast', { resume_id: resume });
    const box = $('#roast'); if (box) box.innerHTML = `<div class="card pad"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(text)}</p></div><button type="button" class="btn red w" data-act="ri">Ответить на вопросы и переписать</button>${hint('Резюме на hh не меняется.')}`;
    ACT.ri = () => { close(); resumeInterview(resume); };
  } catch (e) { const box = $('#roast'); if (box) box.innerHTML = hint(esc(e.message)); }
};

/* ---------- расписание, темп, фильтры, очистка отказов, переписывание резюме ---------- */
const SCH_KEYS = ['sch_apply', 'sch_bump', 'sch_reply'];
let schSent = '';
const calDays = () => ST.sch_days ?? [0, 1, 2, 3, 4, 5, 6];
const calHours = () => ST.sch_hours?.length ? ST.sch_hours : [9, 11, 13, 15, 17, 19, 21];
const schPayload = () => ({ apply: !!ST.sch_apply, bump: !!ST.sch_bump, reply: !!ST.sch_reply,
  per_day: +ST.sch_per_day || 30, days: calDays(), hours: calHours(), params: agentParams(),
  chat_farewell: ST.chat_farewell || '', chat_bump: ST.chat_bump || '' });
async function schLoad() {
  const s = await hhApi('schedule').catch(() => ({}));
  Object.assign(ST, { sch_apply: !!s.apply, sch_bump: !!s.bump, sch_reply: !!s.reply, sch_per_day: String(s.per_day || 30), sch_days: s.days ?? [0, 1, 2, 3, 4, 5, 6], sch_hours: s.hours || [9, 11, 13, 15, 17, 19, 21], chat_farewell: s.chat_farewell || '', chat_bump: s.chat_bump || '' });
  // Письмо: в localStorage лежит выбор этого браузера, на сервере — последний
  // сохранённый. Ключа, которого в браузере нет (новый браузер или старая
  // версия), берём с сервера — иначе первое же сохранение затирало бы тон,
  // пометки и стиль письма заводскими значениями. Стиль один на всё
  // приложение: сервер уже подставляет действующий из limits, когда в
  // schedule.json его ещё нет.
  const local = JSON.parse(localStorage.getItem('cj-hh') || '{}');
  const params = s.params || {};
  const directKeys = [...LETTER_KEYS, 'fmt', 'emp', 'stop', 'city', 'city_any', 'reloc', 'excl', 'accr', 'mode', 'rules', 'rule_text', 'min_fit', 'experience', 'period', 'industry', 'metro', 'email_employer', 'title_only', 'skip_tests', 'labels', 'order_by', ...HH_NATIVE_FILTERS.map(([key]) => key)];
  directKeys.forEach(k => {
    if (local[k] === undefined && params[k] !== undefined) ST[k] = k === 'period' ? String(params[k]) : params[k];
  });
  if (local.min_salary === undefined && params.salary !== undefined) ST.min_salary = params.salary == null ? '' : String(params.salary);
  if (local.show_no_salary === undefined && params.only_with_salary !== undefined) ST.show_no_salary = !params.only_with_salary;
  if (local.tempo === undefined && params.careful !== undefined) ST.tempo = params.careful ? 'careful' : 'normal';
  schSent = JSON.stringify(schPayload());
}
async function schSync() {
  const next = schPayload(), text = JSON.stringify(next);
  if (text === schSent) return true;
  const before = schSent; schSent = text;
  try { await hhApi('schedule', next); if (next.per_day !== TODAY.limit) loadToday(); return true; }
  catch (e) { schSent = before; toast(e.message); SCH_KEYS.forEach(k => { ST[k] = JSON.parse(before)[k.slice(4)]; }); renderSet(); return false; }
}
// переключатели и чипы обрабатывает app.js; здесь только сохраняем то, что изменилось
document.addEventListener('click', e => { if (e.target.closest('#set, [data-k]')) setTimeout(() => { schSync(); const t = $('#chatTexts'); if (t) t.hidden = !ST.sch_reply; }, 50); });


const HH_NATIVE_FILTERS = [
  ['schedule', 'График', 'select', [['', 'Любой'], ['fullDay', 'Полный день'], ['shift', 'Сменный'], ['flexible', 'Гибкий'], ['remote', 'Удалённый'], ['flyInFlyOut', 'Вахта']]],
  ['work_schedule_by_days', 'Рабочие дни', 'choices', [
    ['FIVE_ON_TWO_OFF', '5/2'], ['TWO_ON_TWO_OFF', '2/2'], ['SIX_ON_ONE_OFF', '6/1'],
    ['THREE_ON_THREE_OFF', '3/3'], ['FOUR_ON_FOUR_OFF', '4/4'], ['FOUR_ON_THREE_OFF', '4/3'],
    ['FOUR_ON_TWO_OFF', '4/2'], ['THREE_ON_TWO_OFF', '3/2'], ['TWO_ON_ONE_OFF', '2/1'],
    ['ONE_ON_THREE_OFF', '1/3'], ['ONE_ON_TWO_OFF', '1/2'], ['WEEKEND', 'Выходные'],
    ['FLEXIBLE', 'Гибкий'], ['OTHER', 'Другой']]],
  ['employment_values', 'Тип занятости', 'choices', [['full', 'Полная'], ['part', 'Частичная'], ['project', 'Проект'], ['probation', 'Стажировка'], ['volunteer', 'Волонтёрство']]],
  ['search_fields', 'Где искать запрос', 'choices', [['name', 'Название'], ['company_name', 'Компания'], ['description', 'Описание']]],
  ['currency', 'Валюта зарплаты', 'select', [['', 'По умолчанию'], ['RUR', '₽'], ['USD', '$'], ['EUR', '€']]],
  ['professional_role_ids', 'ID профессиональных ролей через запятую', 'list'],
  ['employer_ids', 'ID компаний через запятую', 'list'],
  ['excluded_employer_ids', 'Исключить ID компаний через запятую', 'list'],
  ['date_from', 'Дата с (ГГГГ-ММ-ДД)', 'text'],
  ['date_to', 'Дата по (ГГГГ-ММ-ДД)', 'text'],
  ['top_lat', 'Границы карты: северная широта', 'coordinate'],
  ['bottom_lat', 'Границы карты: южная широта', 'coordinate'],
  ['left_lng', 'Границы карты: западная долгота', 'coordinate'],
  ['right_lng', 'Границы карты: восточная долгота', 'coordinate'],
  ['sort_point_lat', 'Точка сортировки: широта', 'coordinate'],
  ['sort_point_lng', 'Точка сортировки: долгота', 'coordinate'],
  ['no_magic', 'Без автоматического расширения поиска', 'bool'],
  ['premium', 'Только премиум', 'bool'],
];






ACT['clear-discards'] = () => {
  if (!OB.resumes.length) return onboarding(0);
  sheet('Убрать отказы', `<p class="hint">Команда модуля clear-negotiations: отменяет на hh отклики, по которым пришёл отказ. Вернуть их нельзя.</p>
    <div class="card">${tgRow('clr_block', 'Блокировать отказавших', 'больше не откликаться в эти компании')}${tgRow('clr_chat', 'Удалять и чаты', 'вместе с откликом')}</div>
    ${cap('ЕЩЁ И СТАРЫЕ ОТКЛИКИ')}${chips('clr_old', [['', 'Не трогать'], ['14', 'Старше 14 дней'], ['30', 'Старше 30 дней'], ['60', 'Старше 60 дней']])}
    <p class="hint">Старые убираются любые, даже без отказа.</p>
    <button type="button" class="btn red w" data-act="clear-run">Убрать</button>`, { sub: 'отказы, старые отклики и чаты' });
};
ACT['clear-run'] = async () => {
  const old = +ST.clr_old || 0;
  if (!confirm(`Убрать на hh отклики с отказом${old ? ` и все старше ${old} дней` : ''}${ST.clr_block ? ', заблокировав отказавших' : ''}? Вернуть нельзя.`)) return;
  const args = { blacklist_discard: !!ST.clr_block, delete_chat: !!ST.clr_chat, ...(old ? { older_than: old } : {}) };
  try {
    closeAll();
    await hhApi('run', { name: 'clear-negotiations', args, confirm: true });
    toast('Убираю отказы…');
    let st;
    do { await wait(1500); st = await hhApi('status'); } while (st.stage === 'wait');
    toast(st.stage === 'done' ? 'Готово' : st.error || 'hh просит капчу: нажмите на сцену и введите её');
  } catch (e) { toast(e.message); }
};
// на этих экранах окна капчи нет: сцена (запуск агента) его показывает
const hhFail = text => /капч|captcha/i.test(text) ? toast('hh просит капчу — нажмите здесь', () => { show('home'); agentStart(); }) : null;

async function resumeInterview(resume) {
  sheet('Улучшить резюме', `<div id="ri">${spinner('Придумываю вопросы…')}</div>`);
  try {
    const list = await chatApi('questions', { resume_id: resume });
    const box = $('#ri'); if (!box) return;
    box.innerHTML = `<form class="stack" data-form="ri">${list.map((q, i) => `<label class="stack"><span class="sm">${esc(q)}</span><textarea class="field" name="a${i}" rows="2" maxlength="600"></textarea></label>`).join('')}<input class="field" name="vacancy" placeholder="Под вакансию: ссылка hh.ru, необязательно" autocomplete="off" aria-label="Вакансия"><button class="btn red w">Переписать резюме</button></form>`;
    FORMS.ri = async f => {
      const text = list.map((q, i) => [q, f.elements['a' + i].value.trim()]).filter(x => x[1]).map(x => x.join('\n')).join('\n\n').slice(0, 4000);
      if (!text) return shake(f.elements.a0);
      const vacancy = f.elements.vacancy.value.match(/vacancy\/(\d{5,})/)?.[1] || '';
      box.innerHTML = spinner('Переписываю и сверяю факты…');
      try {
        const { text: out, check } = await chatApi('rewrite', { resume_id: resume, text, vacancy });
        const warn = check.length ? `<div class="card pad warnbox">⚠ Этих чисел нет ни в резюме, ни в ответах: <b>${esc(check.join(', '))}</b>. Проверьте их перед публикацией.</div>` : '';
        box.innerHTML = `${warn}<div class="card pad" id="printable"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(out)}</p></div><button type="button" class="btn w" data-act="ri-copy">Скопировать</button><button type="button" class="btn w ghost" data-act="ri-pdf">Сохранить в PDF</button>${hint('Вставьте на hh сами: резюме там не меняется.')}`;
        ACT['ri-pdf'] = () => {
          const copy = el(`<pre id="print">${esc(out)}</pre>`);
          document.body.append(copy); window.print(); copy.remove();
        };
        ACT['ri-copy'] = () => navigator.clipboard.writeText(out).then(() => toast('Скопировано'));
      } catch (e) { box.innerHTML = hint(esc(e.message)); }
    };
  } catch (e) { const box = $('#ri'); if (box) box.innerHTML = hint(esc(e.message)); }
}

/* ---------- офферы ---------- */
async function offersApi(path = '', opts) {
  const r = await fetch('/api/offers' + path, opts);
  const j = await r.json();
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Не получилось');
  return j;
}
ACT.offers = async () => {
  sheet('Офферы', `<div class="stack"><div id="offers">${spinner('Загружаю…')}</div>
    <form class="stack" data-form="offer"><input class="field" name="company" placeholder="Компания" maxlength="120" aria-label="Компания">
    <input class="field mono" name="amount" inputmode="numeric" placeholder="Сумма в месяц, ₽" aria-label="Сумма">
    <input class="field" name="notes" placeholder="Заметка: бонусы, график, сроки" maxlength="300" aria-label="Заметка">
    <label class="opt"><span class="t">Удалённо</span><input type="checkbox" name="remote" checked></label><button class="btn red w">Добавить оффер</button></form></div>`);
  const render = async () => {
    const box = $('#offers'); if (!box) return;
    try {
      const list = await offersApi();
      box.innerHTML = list.length ? `<div class="card">${list.map((o, i) => `<div class="row"><span class="t">${esc(o.company)}<small>${Number(o.amount).toLocaleString('ru-RU')} ${esc(o.currency || '₽')} · ${o.remote ? 'удалённо' : 'офис'}${o.notes ? ' · ' + esc(o.notes) : ''}</small></span><button type="button" class="lnk c" data-act="offer-del:${i}">убрать</button></div>`).join('')}</div>` : hint('Добавьте предложения, чтобы сравнить их рядом.');
      list.forEach((o, i) => { ACT['offer-del:' + i] = async () => { if (confirm(`Убрать оффер ${o.company}?`)) { await offersApi('/' + encodeURIComponent(o.id), { method: 'DELETE' }); render(); } }; });
    } catch (e) { box.innerHTML = hint(esc(e.message)); }
  };
  FORMS.offer = async f => {
    const e = f.elements, company = e.company.value.trim(), amount = parseInt(e.amount.value.replace(/\D/g, ''), 10);
    if (!company) return shake(e.company);
    if (!amount) return shake(e.amount);
    try {
      await offersApi('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, amount, notes: e.notes.value.trim(), remote: e.remote.checked }) });
      f.reset(); render();
    } catch (err) { toast(err.message); }
  };
  render();
};

/* ---------- отсеяно, задачи из писем, дубли ---------- */
async function skippedSheet() {
  sheet('Отсеяно', `${seg('skday', [['1', 'За сутки'], ['7', 'За неделю']], { ui: 1 })}<div id="skh"></div>`, { sub: 'что и почему агент пропустил' });
  const load = async () => {
    const box = $('#skh'); if (!box) return;
    box.innerHTML = spinner('Загружаю…');
    try {
      const rows = await hhApi('skipped?days=' + (ST.skday || '1')), groups = {};
      rows.forEach(r => (groups[r.reason] ||= []).push(r));
      box.innerHTML = rows.length ? Object.entries(groups).map(([why, items]) => `<div class="card skg"><div class="skh"><b class="grow">${esc(why)}</b><span class="tag ${why === 'ИИ-фильтр' ? 'r' : ''}">${why === 'ИИ-фильтр' ? 'ИИ' : 'правило'}</span><span class="mono t2">${items.length}</span></div>${items.map(r => `<div class="ski"><span class="t">${esc(r.t)}<small>${esc(r.c)}${r.why ? ' · ' + esc(r.why) : ''}</small></span>${fitBadge(r)}${String(r.url).startsWith('https://hh.ru/') ? `<a class="pill" href="${esc(r.url)}" target="_blank" rel="noopener">открыть</a>` : ''}</div>`).join('')}</div>`).join('') : hint('За это время никого не отсеяли.');
    } catch (e) { box.innerHTML = hint(esc(e.message)); }
  };
  $$('[data-k="skday"] button').forEach(b => b.addEventListener('click', () => setTimeout(load, 60)));
  load();
}
// что требует вашего действия — по последнему сообщению работодателя
function chatTask(c) {
  if (c.mine || !c.last || c.state === 'DISCARD') return null;
  const link = c.last.match(/https:\/\/(?!hh\.ru)[^\s)<>"]+[^\s)<>".,;]/)?.[0];
  if (link && URL.canParse(link)) return { label: 'Анкета', note: 'заполнить на ' + new URL(link).host, url: link };
  const nick = c.last.match(/(?:t\.me\/|(?<![\w.])@)([A-Za-z]\w{4,})/)?.[1];
  if (nick) return { label: 'Написать', note: 'написать в Telegram @' + nick, url: 'https://t.me/' + nick };
  return null;
}
let APPLIED = [];
function dupMark() {
  const post = $('#deck')?.lastElementChild, text = post?.textContent.toLowerCase() || '';
  const found = APPLIED.find(n => n.length > 3 && text.includes(n.toLowerCase()));
  if (found && !$('.dup', post)) $('.tsig', post)?.insertAdjacentHTML('afterend', `<div class="dup">вы уже откликались в «${esc(found)}» на hh</div>`);
  if (post && /вступительн\S* взнос|оплат\S* обучени|внести депозит|whats ?app|инвестиц\S* не требу|доход без опыта/i.test(text) && !$('.warn', post))
    $('.tsig', post)?.insertAdjacentHTML('afterend', '<div class="dup warn">⚠ похоже на развод: проверьте перед ответом</div>');
}

/* ---------- анкета о себе и пробное письмо ---------- */
// Анкета о себе живёт в Настройках → hh → «Анкета о себе» (settings-hub.js, L17).
const profSrc = () => JSON.parse(localStorage.getItem('cj-prof-src') || '[]');
ACT.profile = () => window.CJSettingsHub?.openProfile?.();
// письмо на настоящую вакансию, но никуда не отправляется
function letterPreview() {
  if (!OB.resumes.length) return onboarding(0);
  sheet('Пробное письмо', `<form class="stack" data-form="preview">${hint('Вставьте ссылку на вакансию. Письмо никуда не отправится.')}
    <input class="field" name="link" placeholder="https://hh.ru/vacancy/…" autocomplete="off" aria-label="Ссылка на вакансию">
    <button class="btn red w">Показать письмо</button><div id="pl"></div></form>`);
  FORMS.preview = async f => {
    const id = f.elements.link.value.match(/(?:vacancy\/|^\s*)(\d{5,})/)?.[1];
    if (!id) return shake(f.elements.link);
    const box = $('#pl'); box.innerHTML = spinner('Пишу письмо…');
    try {
      const text = await chatApi('preview', { resume_id: ST.ob_resume || OB.resumes[0].id, text: id, params: agentParams() });
      box.innerHTML = `<div class="card pad"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(text)}</p></div>`;
    } catch (e) { box.innerHTML = hint(esc(e.message)); }
  };
}

/* ---------- Telegram: переписки (сюда попадает всё, что отправлено с карточек) ---------- */
/* настройки парсера: те же ключи, стоп-слова и отсев, что уже есть на сервере */
async function tgSettings() {
  sheet('Telegram: отсев и парсер', `<div id="tgset">${spinner('Загружаю…')}</div>`);
  try {
    const [watch, s] = await Promise.all([tgApi('settings/telegram-watch'), tgApi('settings/telegram')]);
    const box = $('#tgset'); if (!box) return;
    const area = (name, label, list, ph = '') => `<label class="hint">${label}<textarea class="field" name="${name}" rows="3" placeholder="${esc(ph)}">${esc(list.join(', '))}</textarea></label>`;
    const num = (name, label, value) => `<label class="hint">${label}<input class="field" type="number" min="1" name="${name}" value="${value}"></label>`;
    const check = (name, label, on) => `<label class="row"><span class="t">${label}</span><input type="checkbox" name="${name}" ${on ? 'checked' : ''}></label>`;
    box.innerHTML = `<form class="stack" data-form="tg-set">
      <p class="t2 sm">${watch.running ? 'Парсер работает.' : 'Парсер сейчас не запущен, новые посты не приходят.'}</p>
      ${check('enabled', 'Собирать новые посты', watch.enabled)}
      ${area('keywords', 'Ключевые слова (через запятую)', watch.keywords, watch.default_keywords.join(', '))}
      ${area('stop_words', 'Стоп-слова', watch.stop_words)}
      ${check('llm_vacancy_filter', 'Отсеивать ИИ по целевой должности', s.llm_vacancy_filter)}
      ${num('max_post_age_days', 'Брать посты не старше, дней', s.max_post_age_days)}
      ${num('daily_message_limit', 'Сообщений в сутки, не больше', s.daily_message_limit)}
      <button class="btn red w">Сохранить</button></form>`;
    FORMS['tg-set'] = async f => {
      const words = name => f.elements[name].value.split(/[,\n]/).map(w => w.trim()).filter(Boolean);
      const enabled = f.elements.enabled.checked;
      try {
        await tgApi('settings/telegram', { llm_vacancy_filter: f.elements.llm_vacancy_filter.checked, max_post_age_days: +f.elements.max_post_age_days.value, daily_message_limit: +f.elements.daily_message_limit.value });
        await tgApi('settings/telegram-watch', { keywords: words('keywords'), stop_words: words('stop_words'), ...(enabled === watch.enabled ? {} : { enabled }) });
        close(); toast('Сохранено');
      } catch (e) { toast(e.message); }
    };
  } catch (e) { const box = $('#tgset'); if (box) box.innerHTML = hint(esc(e.message)); }
}
ACT['tg-settings'] = tgSettings;

/* ---------- отклики hh: разделы как в Сизифе ---------- */
const CHAT = { items: [], next: '', busy: false };
const CHAT_STATE = { RESPONSE: 'отклик', INVITATION: 'приглашение', INTERVIEW: 'собеседование', DISCARD: 'отказ', HIRED: 'принят' };
const chatApi = (action, extra = {}) => hhApi('chat', { action, ...extra }).catch(e => { hhFail(e.message); throw e; });
const when = t => t ? new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const chatKind = c => {
  if (c.state === 'DISCARD') return 'discard';
  if (chatTask(c)) return 'need';
  if (c.mine || !c.last) return 'silent';
  return c.unread || ['INVITATION', 'INTERVIEW'].includes(c.state) ? 'need' : 'wrote';
};

/* напоминания молчащим: тот же bump-ответ модуля, что и в его reply-chats (через 2 дня тишины) */
const dueChats = () => CHAT.items.filter(c => c.mine && c.state !== 'DISCARD' && Date.now() - new Date(c.time) > 2 * 864e5);
function remindSheet(batch) {
  sheet('Напомнить работодателям', `<p class="t2">Проверьте текст перед отправкой.</p>
    <div class="stack" id="remind">${batch.map((c, i) => `<div class="card pad stack"><b>${esc(c.company || c.title)}</b><small class="t2">${esc(c.title)}</small><textarea class="field" rows="3" data-i="${i}" aria-label="Напоминание" placeholder="Черновика пока нет"></textarea></div>`).join('')}</div>
    <button type="button" class="btn w" data-act="remind-draft">Составить черновики</button>
    <button type="button" class="btn red w" data-act="remind-send">Отправить</button>`);
  const fields = () => $$('#remind textarea');
  ACT['remind-draft'] = async () => {
    for (const [i, c] of batch.entries()) {
      const field = fields()[i];
      if (!field) return;
      if (field.value) continue;
      field.placeholder = 'Составляю…';
      try { field.value = await chatApi('draft', { chat_id: c.id }); field.placeholder = 'Модуль не предложил текст'; }
      catch (e) { field.placeholder = e.message; }
    }
  };
  ACT['remind-send'] = async () => {
    const ready = fields().map((f, i) => [batch[i], f.value.trim(), f]).filter(([, t]) => t);
    if (!ready.length) return toast('Сначала составьте или напишите текст');
    if (!confirm(`Отправить напоминания: ${ready.length}?`)) return;
    let sent = 0;
    for (const [c, text, field] of ready) {
      try { await chatApi('send', { chat_id: c.id, text }); sent++; c.last = text; c.time = new Date().toISOString(); field.disabled = true; field.value = ''; }
      catch (e) { toast(e.message); break; }
    }
    toast(`Отправлено: ${sent}`); sideNeed();
  };
}
ACT.remind = () => remindSheet(dueChats().slice(0, 10));

/* ---------- компьютер: левое меню ----------
   Разделы с цифрой на «Откликах» (сколько чатов hh ждут вас), «Сегодня», воронка и тема.
   На телефоне карточки остаются на главной, меню — нижней панелью. */
const WIDE = matchMedia('(min-width:1024px)');
function sideNeed() {
  const tab = $('#tabs [data-tab="stats"]'); if (!tab) return;
  const n = (CHAT.items || []).filter(c => chatKind(c) === 'need').length;
  let b = $('.tbadge', tab);
  if (!b) { b = el('<b class="tbadge mono"></b>'); $('svg', tab).after(b); }
  b.textContent = n > 99 ? '99+' : n; b.hidden = !n;
  $$('[data-need]').forEach(x => { x.textContent = n; x.hidden = !n; }); // колокольчик «Действия» — то же число
  tab.setAttribute('aria-label', n ? `Общение, ждут ответа: ${n}` : 'Общение');
}
const themeLabel = () => document.documentElement.dataset.theme === 'dark' ? [ic('moon', 18), 'Тёмная тема'] : [ic('spark', 18), 'Светлая тема'];
ACT['theme-flip'] = () => {
  ST.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  const [i, t] = themeLabel(), b = $('#sideTheme'); if (b) b.innerHTML = `${i}<span>${t}</span>`;
};
// «Сегодня» и воронка: на компьютере — внизу меню, на телефоне — на главной
function sidePlace() {
  const low = $('#sideCards'), colB = $('#home .colB'); if (!low || !colB) return;
  $$('.card.plan', WIDE.matches ? colB : low).forEach(c => (WIDE.matches ? low : colB).append(c));
}
function sideBuild() {
  const tabs = $('#tabs'); if (!tabs || $('#sideLow', tabs)) return;
  // «Аналитика» — слой, который выезжает из левого меню поверх раздела (applications-hub.js)
  $('[data-tab="stats"]', tabs).insertAdjacentHTML('afterend', `<button type="button" class="tab side-only" data-act="analytics" aria-label="Аналитика">${ic('stats', 22)}<span>Аналитика</span></button><button type="button" class="tab side-only" data-act="forms" aria-label="Компании"><svg class="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20.5h16M6 20.5V6.5l7-3v17M13 9.5h5v11"/><path d="M9 9h1M9 12.5h1M9 16h1"/></svg><span>Компании</span></button>`);
  const [i, t] = themeLabel();
  tabs.insertAdjacentHTML('beforeend', `<div id="sideLow" class="side-only"><div id="sideCards"></div>
    <button type="button" id="sideTheme" class="side-theme" data-act="theme-flip">${i}<span>${t}</span></button></div>`);
  sidePlace();
  WIDE.addEventListener('change', sidePlace);
  window.CJAppsHub?.watchTree?.(); // агенты у разделов меню — сразу, не дожидаясь списка чатов
  ACT.need = () => { show('stats'); window.CJAppsHub?.openNeed?.(); }; // «Действия» — «Нужно действие» из всей переписки
  updDots = sideNeed; // демо-счётчик задач прототипа больше не перебивает настоящий
}

liveReady.then(async () => {
  if (!LIVE) return;
  $('#left').textContent = '…'; // до ответа сервера не показываем демо-число
  loadToday();
  setInterval(() => { if (!document.hidden && !AG.on) loadToday(); }, 60000); // отклики по расписанию и сброс в полночь

  tgPane();
  $('#tabs [data-tab="stats"] .tdot').hidden = true;
  const stored = JSON.parse(localStorage.getItem('cj-hh') || '{}');
  AG_KEEP.forEach(k => { if (stored[k] !== undefined) ST[k] = stored[k]; });
  D.queries.splice(0, D.queries.length, ...(stored.queries || []).map(q => ({ q })));
  D.suggest.length = 0;

  const st = await hhApi('status').catch(() => null);
  OB.resumes = st?.resumes || [];
  ST.ob_resume = stored.resume === '' || OB.resumes.some(r => r.id === stored.resume) ? stored.resume : OB.resumes[0]?.id;
  // Первое подключение: ИИ читает резюме и заполняет анкету и поисковые запросы (только пустое).
  const autofill = async (force = false) => {
    const rid = ST.ob_resume || OB.resumes[0]?.id; if (!rid) return;
    if (!force && localStorage.getItem('cj-autofill') === rid) return;
    try {
      const r = await chatApi('autofill', { resume_id: rid });
      localStorage.setItem('cj-autofill', rid);
      localStorage.setItem('cj-prof-src', JSON.stringify([...new Set([...profSrc(), ...r.from_resume])]));
      const addQ = D.queries.length ? 0 : r.queries.length;
      if (addQ) r.queries.forEach(q => D.queries.push({ q }));
      renderQ?.(); renderQChips(); renderSet(); agentStore(); if (addQ) agentCount();
      if (force) ACT.profile();
      window.CJSettingsHub?.resync?.();
      const got = [r.from_resume.length && plural(r.from_resume.length, 'поле анкеты', 'поля анкеты', 'полей анкеты'), addQ && plural(addQ, 'поисковый запрос', 'поисковых запроса', 'поисковых запросов')].filter(Boolean);
      if (got.length || force) toast(got.length ? 'Из резюме: ' + got.join(' и ') : 'Всё уже заполнено — пустых полей нет');
    } catch (e) { if (force) toast(e.message); }
  };
  ACT['autofill'] = () => autofill(true);
  if (OB.resumes.length) setTimeout(autofill, 400);
  if (OB.resumes.length && D.queries.length) agentCount(); // числа у запросов сразу, без открытия шторки
  if (st && ['wait', 'captcha'].includes(st.stage)) hhApi('cancel', {}).catch(() => {}); // остаток прошлой вкладки

  // Выдуманные цифры на главной прячем, подписи счётчика — честные.
  $$('#qn, [data-act="demo"]').forEach(e => { e.hidden = true; }); // демо подмешивало бы выдуманные события
  // Карточки «Сегодня» и «Воронка» вернулись, но считают только настоящие события поиска.
  const homeFunnel = () => {
    const f = $('.plan .fun'); if (!f) return;
    const all = AG.events.length, ok = AG.events.filter(e => !e.reason).length, sent = AG.events.filter(e => e.sent).length;
    const rows = [['Найдено', all], ['Прошли отбор', ok], ['Отклики', sent]];
    f.innerHTML = rows.map(([l, v]) => `<div class="fr" role="row"><span class="fl" role="cell">${l}</span><span class="ft" role="cell"><i style="--w:${all ? v / all : 0};--d:0ms"></i></span><b class="mono" role="cell">${v}</b></div>`).join('');
    const why = {}; AG.events.filter(e => e.reason).forEach(e => { why[e.reason] = (why[e.reason] || 0) + 1; });
    const chips = $('.plan .fun ~ .chips'); if (chips) chips.innerHTML = Object.entries(why).map(([l, v]) => `<span class="chip static">${esc(l)} <b class="mono">−${v}</b></span>`).join('') || '<span class="t3 sm">Запустите поиск, и здесь появится причина отсева.</span>';
  };
  $('.plan .fun')?.closest('.card')?.querySelector('.cap')?.replaceChildren('ВОРОНКА · ПОСЛЕДНИЙ ПОИСК');
  homeFunnel();
  onLiveCount = (sent) => { homeFunnel(); renderToday(sent); };
  $('.cnt .cut').firstChild.textContent = '✕ отсеяно: ';
  renderSet(); renderQChips();

  const baseSaved = saved;
  saved = () => {
    baseSaved(); agentStore(); agentCount(); schSync();
    const careful = ST.tempo !== 'normal';
    if (careful !== hhCarefulStored) {
      tgApi('settings/platform-search/headhunter', { values: { careful } })
        .then(() => { hhCarefulStored = careful; }).catch(e => toast(e.message));
    }
  };

  // Чего hh не отдаёт или что появится вместе с настоящими откликами.
  AG.ai = await hhApi('ai').catch(() => AG.ai);
  ST.experience ||= ''; ST.period ||= '0';
  const protection = await tgApi('settings/platform-search').catch(() => null);
  hhCarefulStored = protection?.headhunter?.careful !== false;
  ST.tempo = hhCarefulStored ? 'careful' : 'normal';
  await schLoad();
  APPLIED = await hhApi('applied-companies').catch(() => []);
  // что агент читает сейчас; неподходящее зачёркивается, рядом причина
  $('#scene').insertAdjacentHTML('beforeend', '<div id="feed" aria-live="polite"></div>');
  Scene.on('look', ev => {
    const feed = $('#feed');
    if (feed.lastElementChild?.ev === ev) return;
    const row = el(`<div class="fv"><b>${esc(ev.t)}</b><small>${ev.fit != null ? ev.fit + '% · ' : ''}${ev.warn ? '⚠ подозрительно · ' : ''}${esc(ev.c)}</small></div>`);
    row.ev = ev; feed.append(row);
    while (feed.children.length > 1) feed.firstElementChild.remove();
  });
  Scene.on('count', (sent, cut, ev) => {
    const row = ev && $$('#feed .fv').find(r => r.ev === ev);
    if (!row) return;
    row.classList.add(ev.reason ? 'no' : 'ok');
    if (ev.reason) $('small', row).textContent = (ev.fit != null ? ev.fit + '% · ' : '') + ev.reason;
  });
  $('#home .agsec').insertBefore(el(dockHtml()), $('#home .sw'));
  [['hh', 'hh'], ['tg', 'tg']].forEach(([src, k]) => { const svg = $(`.swb[data-src="${src}"] .swi svg`); if (svg) svg.outerHTML = BRAND[k]; });
  sideBuild();
  ACT.ai = () => hhApi('ai').then(s => { AG.ai = s; aiSheet(); }, () => aiSheet());
  FORMS.ai = async f => {
    const key = f.elements.key.value.trim();
    if (!key) return shake(f.elements.key);
    const btn = f.querySelector('button.btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Проверяю ключ…'; }
    try {
      AG.ai = await hhApi('ai', { api_key: key });
      const p = aiProviders().find(x => x.key === AG.ai.detected);
      close(); renderSet(); aiSheet();
      toast(`Ключ принят: ${p ? p.label : 'сеть'} — в цепочке`);
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'Проверить и добавить'; }
      toast(e.message);
    }
  };
  openSkips = skippedSheet;
  sceneTap = () => {
    if (Scene.state === 'wait') openCaptcha();
    else if (AG.on) agentStop();
    else agentStart();
  };
  openQueries = () => {
    sheet('Поисковые запросы', `<form class="inl query-form" data-form="qadd"><input class="field" name="q" placeholder="Например, Python-разработчик" autocomplete="off" aria-label="Новый запрос"><button class="btn red">${ic('plus', 16)} Добавить запрос</button></form>
      ${hint('Каждый запрос — отдельный поиск на hh. Без запросов агент берёт вакансии, рекомендованные hh для резюме.')}<div class="card" id="ql"></div>`);
    renderQ(); agentCount();
  };
  renderQ = () => {
    const l = $('#ql');
    if (l) l.innerHTML = D.queries.map((q, i) => `<div class="row qrow"><span class="t">${esc(q.q)}</span><span class="mono t2 ${q.n === null ? 'counting' : ''}">${q.n === null ? 'считаем…' : q.n === undefined ? '' : num(q.n)}</span><button type="button" class="sq sm" data-act="q-del" data-i="${i}" aria-label="Удалить запрос ${esc(q.q)}">${ic('x', 14)}</button></div>`).join('');
    renderQChips();
  };
  addQuery = q => { q = q.trim(); if (q) { D.queries.push({ q }); renderQ(); agentStore(); agentCount(); } };
  if (OB.resumes.length) hhApi('areas').then(a => { D.areas.splice(0, D.areas.length, ...a); }).catch(() => {});
  OBV.w1 = () => `<span class="cap red">ШАГ 1 ИЗ 5</span><h2>Что ищем</h2><p class="t2">Запросы для поиска на hh. Можно не добавлять: тогда агент возьмёт вакансии, рекомендованные для резюме.</p><div class="chips" id="obq">${D.queries.map(q => `<span class="chip static">${esc(q.q)}</span>`).join('')}</div><form class="inl" data-form="ob-qadd"><input class="field" name="q" placeholder="Свой запрос" autocomplete="off" aria-label="Свой запрос"><button class="btn" aria-label="Добавить">${ic('plus', 18)}</button></form>${next()}`;
  FORMS['ob-qadd'] = f => { const q = f.q.value.trim(); if (!q) return; addQuery(q); $('#obq').append(el(`<span class="chip static">${esc(q)}</span>`)); f.reset(); };
  FORMS.captcha = f => {
    const value = f.c.value.trim();
    if (!value) { shake(f.c); return; }
    close(); Scene.note(false); Scene.set('run');
    hhApi('answer', { value }).catch(e => agentStop(e.message));
  };
  ACT['ob-finish'] = async () => { closeAll(); agentStore(); renderSet(); show('home'); await wait(300); agentStart(); };

  Scene.set('pause');
  window.dispatchEvent(new Event('cj:live-ready'));
});
