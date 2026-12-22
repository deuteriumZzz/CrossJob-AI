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

/* ---------- настройки: иконки строк и меню категорий ---------- */
const SET_ICONS = [['Каналы', 'send', ''], ['Отсев', 'filter', ''], ['Газета', 'paper', ''], ['Письма и контакты', 'mail', ''], ['Войти', 'signIn', ''], ['Напрямую', 'mail', 'blue'], ['Подключить', 'link', 'red'], ['Нейросеть', 'spark', 'red'], ['Режим отбора', 'sliders', 'red'],
  ['ИИ-фильтр', 'filter', 'red'], ['Все функции', 'gear', 'blue'], ['Telegram', 'send', 'blue'], ['Минимальная', 'card', 'amber'], ['Зарплата', 'help', 'amber'], ['Город', 'globe', 'blue'],
  ['Переезд', 'bag', 'violet'], ['Формат', 'home', 'green'], ['Занятость', 'clock', 'violet'], ['Стоп-слова', 'x', 'red'], ['Только аккредитованные', 'check', 'green'],
  ['Отклики по расписанию', 'clock', 'red'], ['Поднимать', 'refresh', 'blue'], ['Отвечать ботам', 'chat', 'blue'], ['Убрать отказы', 'x', ''], ['Офферы', 'bag', 'blue'],
  ['hh.ru', 'link', 'red'], ['+ удалёнка', 'globe', ''], ['Умный отклик', 'clock', ''], ['Сопроводительные', 'mail', 'red'], ['Тема', 'moon', 'violet'], ['Копии', 'file', 'green'], ['Письмо на почту', 'mail', 'amber'], ['Анкета', 'doc', 'green'], ['Пробное', 'paper', 'blue'], ['Обучение', 'play', 'blue'], ['Как это', 'help', ''], ['Откликов в день', 'task', 'red'], ['Темп', 'play', ''], ['Команды', 'gear', ''],
  ['Анкета', 'doc', 'red'], ['Пробное письмо', 'paper', 'blue'],
  ['Компании', 'lock', ''], ['Обучение', 'play', ''], ['Как это', 'help', '']];
const CAP_ICONS = [['аккаунт', 'link'], ['запросы', 'search'], ['фильтры', 'filter'], ['отбор', 'spark'], ['словами', 'reply'], ['общение', 'chat'], ['приложение', 'gear'], ['фоне', 'clock'], ['каналы', 'send']];
function settingsIcons() {
  $$('#set .cap').forEach(c => {
    const found = CAP_ICONS.find(([k]) => c.textContent.toLowerCase().includes(k));
    if (found && !$('svg', c)) c.insertAdjacentHTML('afterbegin', settingsGlyph(found[1], 13) + ' ');
  });
  $$('#set .row:not(.col), #set .fh').forEach(row => {
    const t = $(':scope > .t', row); if (!t) return;
    const text = t.textContent.trim();
    const provider = text.startsWith('Нейросеть') && AG.ai.configured && Object.hasOwn(AI_BRANDS, AG.ai.provider) ? AG.ai.provider : '';
    if (provider) { if (!$(':scope > .ric', row)) row.insertAdjacentHTML('afterbegin', aiBrandMark(provider, true)); return; }
    const brand = text.startsWith('hh.ru') ? 'hh' : text.startsWith('Telegram') ? 'tg' : '';
    if (brand) { if (!$(':scope > .ric', row)) row.insertAdjacentHTML('afterbegin', brandMark(brand)); return; }
    const found = SET_ICONS.find(([k]) => text.startsWith(k));
    const glyph = found?.[1] || (row.dataset.act?.startsWith('resume:') ? 'doc' : '');
    if (glyph && !$(':scope > .ric', row)) row.insertAdjacentHTML('afterbegin', settingsTile(glyph));
  });
}

function settingsNav() {
  const screen = $('#set'), wrap = $('.wrap', screen);
  if (!wrap || !$('.plats', wrap)) return;
  const parts = $$(':scope > section[data-plat]', wrap).filter(part => !part.hidden && $('.cap', part));
  let nav = $('.set-nav', wrap);
  if (!nav) {
    $('.settings-title', wrap).insertAdjacentHTML('afterend', '<nav class="set-nav" aria-label="Разделы настроек"></nav>');
    nav = $('.set-nav', wrap);
  }
  nav.hidden = !parts.length;
  screen.onscroll = null;
  if (nav.hidden) return;
  const rows = [...wrap.children].filter(child => child !== nav && !child.hidden).length - 1;
  wrap.style.setProperty('--settings-rows', String(rows));
  nav.replaceChildren();
  const entries = [];
  const add = (target, title, nested, first = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = nested ? 'settings-nav-child' : 'settings-nav-parent';
    button.textContent = title;
    if (!target.id) {
      let id = entries.length;
      while (document.getElementById('settings-nav-target-' + id)) id++;
      target.id = 'settings-nav-target-' + id;
    }
    button.setAttribute('aria-controls', target.id);
    button.onclick = () => {
      if (target.tagName === 'DETAILS') target.open = true;
      if (first) screen.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' });
      else target.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'start' });
    };
    nav.append(button);
    entries.push({ target, button });
  };
  parts.forEach((part, i) => {
    const sections = $$('.settings-section', part);
    if (sections.length) {
      sections.forEach(section => add(section, $('.cap', section).textContent.trim(), false));
      return;
    }
    add(part, $('.cap', part).textContent.trim(), false, i === 0);
    const groups = new Map();
    $$('.settings-group, .settings-legacy-group', part).forEach(group => {
      if (!groups.has(group.dataset.category)) groups.set(group.dataset.category, group);
    });
    for (const [key, [title]] of Object.entries(SETTINGS_CATEGORIES)) {
      if (groups.has(key)) add(groups.get(key), title, true);
    }
  });
  const sync = () => {
    const top = screen.getBoundingClientRect().top + 64;
    let active = 0, nearest = -Infinity;
    entries.forEach(({ target }, i) => {
      const position = target.getBoundingClientRect().top;
      if (position <= top && position > nearest) { nearest = position; active = i; }
    });
    entries.forEach(({ button }, i) => {
      if (i === active) button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    });
  };
  screen.onscroll = sync;
  sync();
}

/* ---------- Telegram-каналы: настоящие каналы и посты парсера ---------- */
async function tgApi(path, body) {
  const r = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Сервер не ответил');
  return j;
}
const TG = { channels: [], posts: [], total: 0 };

async function tgPane() {
  const box = $('[data-pane-src="tg"]'); if (!box) return;
  const draw = (count, note) => {
    box.innerHTML = `<div class="card tgcard">
      <div class="tgtop"><i class="tgava">${ic('send', 28)}</i><span><b>${count}</b><small>вакансий за сутки</small></span></div>
      <p class="t2 sm">${note}</p>
      <button type="button" class="btn w tgblue" data-act="tg-posts">Смотреть вакансии</button>
      <button type="button" class="lnk c" data-act="tg-channels">Каналы · ${TG.channels.length}</button>
      <button type="button" class="lnk c" data-act="tg-settings">Отсев и парсер</button></div>`;
  };
  draw('…', 'Загружаю…');
  try {
    const [settings, page, status] = await Promise.all([tgApi('settings/telegram'), tgApi('telegram/posts?scope=all&limit=200'), tgApi('telegram/status')]);
    Object.assign(TG, { channels: settings.channels, posts: page.posts, resumes: page.resume_options || [] });
    draw(dayCount(), `Вакансии под ваш профиль из ${TG.channels.length} Telegram-каналов.${status.connected ? '' : ' Аккаунт Telegram не подключён, новые посты не приходят.'}`);
  } catch (e) { draw('—', esc(e.message)); }
}
const dayCount = () => TG.posts.filter(p => Date.now() - new Date(p.found_at) < 864e5).length;

/* экран свайпа: влево — мимо, вправо — ответить HR, звезда — сохранить */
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
function tgDeck() {
  Object.assign(TG, { q: '', onlySaved: false });
  open(`<div class="tgd">
    <header><button type="button" class="sq" data-close aria-label="Назад">${ic('back', 20)}</button>
      <div class="grow"><h2>Вакансии из Telegram</h2><div class="sub">новых за сутки ${dayCount()} · из ${TG.channels.length} каналов</div></div>
      <input class="field" type="search" id="tgq" placeholder="Поиск" aria-label="Поиск по постам">
      <button type="button" class="sq" data-act="tg-fav" aria-label="Сохранённые" aria-pressed="false">${ic('star', 18)}</button></header>
    <div id="deck" tabindex="0" aria-label="Стрелка влево — мимо, вправо — написать"></div>
    <footer><button type="button" class="rnd" data-act="tg-undo" aria-label="Вернуть">${ic('refresh', 18)}</button>
      <button type="button" class="rnd no" data-act="tg-skip" aria-label="Мимо">${ic('x', 22)}</button>
      <button type="button" class="btn tgblue" data-act="tg-main" id="tgmain"></button>
      <button type="button" class="rnd star" data-act="tg-save" aria-label="Сохранить">${ic('star', 22)}</button></footer></div>`, { kind: 'tg', label: 'Вакансии из Telegram' });
  $('#tgq').oninput = e => { TG.q = e.target.value.trim(); deckList(); };
  deckList();
}
renderDeck = () => {
  const d = $('#deck'); if (!d) return;
  const rest = TG.deck.slice(TG.at, TG.at + 2).reverse(), p = deckPost(), main = $('#tgmain');
  main.disabled = !p;
  main.innerHTML = `${ic('send', 18)} Написать`;
  if (!rest.length) { d.innerHTML = `<div class="post endp in">${ic('check', 30)}<b>${TG.onlySaved ? 'Сохранённых нет' : 'На сегодня всё'}</b><p class="t2">Новые посты появятся, когда каналы опубликуют вакансии.</p></div>`; return; }
  d.innerHTML = '';
  rest.forEach(x => {
    const channel = x.channel || x.source || 'Telegram';
    const link = String(x.link || '').startsWith('https://') ? `<a class="pill" href="${esc(x.link)}" target="_blank" rel="noopener">в браузере ↗</a>` : '';
    const date = new Date(x.found_at).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    d.append(el(`<article class="post paper"><span class="stamp l">МИМО</span><span class="stamp r">НАПИСАТЬ</span>
      <div class="mast"><span>№ ${TG.deck.indexOf(x) + 1} из ${TG.deck.length}</span><b>${esc(channel)}</b><span>${ago(x.found_at)}</span></div>
      <div class="dateline">${date} · газета вакансий</div>
      <div class="text"><div class="cols"><h3>${esc(x.title || x.company || 'Вакансия')}</h3><div class="body">${esc(x.text || '')}</div></div></div>${link}</article>`));
  });
  turnByHand(d.lastElementChild);
  dupMark();
  d.onkeydown = e => { if (e.key === 'ArrowLeft') swipe(-1); if (e.key === 'ArrowRight') swipe(1); };
  d.focus({ preventScroll: true });
};
/* перелистывание: страница поворачивается вокруг корешка слева */
const isSpread = () => ($('#deck')?.clientWidth || 0) >= 640;
// разворот: правый лист переворачивается через корешок, на обороте — левая полоса следующего поста
function turnLeaf(cur, next) {
  const face = (page, side) => {
    const f = el(`<div class="face ${side}"></div>`), copy = page.cloneNode(true);
    copy.classList.remove('turning'); f.append(copy); return f;
  };
  const leaf = el('<div class="leaf"></div>');
  leaf.append(face(cur, 'front'), face(next, 'back'));
  cur.classList.add('turning'); // от старого разворота остаётся левая полоса
  $('#deck').append(leaf);
  leaf.offsetWidth; // без этого браузер не проиграет переход
  leaf.classList.add('go');
}
const nextPost = dir => {
  const c = $('#deck')?.lastElementChild;
  const under = c?.previousElementSibling;
  if (c && under && isSpread() && !REDUCE) {
    c.dataset.gone = 1;
    c.style.setProperty(dir > 0 ? '--r' : '--l', 1);
    turnLeaf(c, under);
    return setTimeout(() => { TG.at++; renderDeck(); }, 900);
  }
  if (c) {
    c.dataset.gone = 1;
    c.style.setProperty(dir > 0 ? '--r' : '--l', 1);
    c.style.transition = 'transform .6s cubic-bezier(.45,0,.7,.4), filter .6s, opacity .15s .45s';
    c.style.transform = 'rotateY(-112deg)'; c.style.filter = 'brightness(.6)'; c.style.opacity = 0;
  }
  setTimeout(() => { TG.at++; renderDeck(); }, REDUCE ? 0 : 600);
};
// тянем страницу пальцем: чем дальше, тем сильнее она перевёрнута; в любую сторону
function turnByHand(c) {
  let x0 = null, y0, dx = 0;
  const flat = () => { c.style.transform = c.style.filter = c.style.transition = ''; c.style.setProperty('--l', 0); c.style.setProperty('--r', 0); };
  c.onpointerdown = e => { if (e.target.closest('a,button')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; };
  c.onpointermove = e => {
    if (x0 === null) return; dx = e.clientX - x0;
    if (!c.classList.contains('drag')) { if (Math.abs(dx) < 10 || Math.abs(e.clientY - y0) > Math.abs(dx)) return; c.classList.add('drag'); c.setPointerCapture(e.pointerId); }
    const k = Math.min(1, Math.abs(dx) / 320);
    // на развороте лист переворачивается после того, как отпустили
    if (!isSpread()) { c.style.transform = `rotateY(${-k * 70}deg)`; c.style.filter = `brightness(${1 - k * .3})`; }
    c.style.setProperty('--l', Math.max(0, -dx / 120)); c.style.setProperty('--r', Math.max(0, dx / 120));
  };
  c.onpointerup = c.onpointercancel = e => {
    x0 = null; const was = c.classList.contains('drag'); c.classList.remove('drag');
    if (!was || e.type !== 'pointerup' || Math.abs(dx) <= 90) return flat();
    if (dx > 0) flat(); // ответ открывается поверх, лист остаётся
    swipe(Math.sign(dx));
  };
}
const setStatus = (p, status) => tgApi(`telegram/posts/${encodeURIComponent(p.id)}/status`, { status }).then(() => { p.status = status; }).catch(e => toast(e.message));
swipe = dir => {
  const c = $('#deck')?.lastElementChild, p = deckPost();
  if (!c || !p || c.dataset.gone || c.classList.contains('leaf')) return;
  if (dir > 0) return tgReply(p); // лист перевернётся после отправки
  TG.undo.push([p, dir]);
  setStatus(p, 'hidden');
  nextPost(dir);
};
ACT['tg-skip'] = () => swipe(-1);
ACT['tg-save'] = () => {
  const c = $('#deck')?.lastElementChild, p = deckPost();
  if (!c || !p || c.dataset.gone || c.classList.contains('leaf')) return;
  setSaved(p.id, !TG.onlySaved);
  TG.undo.push([p, 1]);
  toast(TG.onlySaved ? 'Убрано из сохранённых' : 'Сохранено');
  nextPost(1);
};
ACT['tg-undo'] = async () => {
  const last = TG.undo.pop(); if (!last) return toast('Возвращать нечего');
  const [p, dir] = last;
  if (dir > 0) setSaved(p.id, TG.onlySaved); else await setStatus(p, 'new');
  TG.at--; renderDeck();
};
ACT['tg-fav'] = b => { TG.onlySaved = !TG.onlySaved; b.setAttribute('aria-pressed', TG.onlySaved); deckList(); };
ACT['tg-main'] = () => { const p = deckPost(); if (p) tgReply(p); };

async function tgReply(p) {
  const known = () => (p.recipient_options || []).filter(c => ['telegram', 'email'].includes(c.kind));
  const label = c => c.kind === 'email' ? c.value : '@' + String(c.value).replace(/^@/, '');
  const link = String(p.link || '').startsWith('https://') ? `<a class="lnk c" href="${esc(p.link)}" target="_blank" rel="noopener">Открыть пост</a>` : '';
  const to = known().length
    ? `<label class="hint">Кому<select class="field" name="contact">${known().map(c => `<option value="${esc(c.value)}">${esc(label(c))}</option>`).join('')}</select></label>`
    : `<label class="hint">Кому: в посте контакта нет, впишите его<input class="field" name="contact" placeholder="@username или email" autocomplete="off"></label>`;
  sheet('Написать', `<form class="stack" data-form="tg-send">${to}
    <textarea class="field" name="text" rows="9" aria-label="Сообщение" placeholder="Напишите сообщение или нажмите «Составить с ИИ»"></textarea>
    <label class="hint">Резюме<select class="field" name="resume"><option value="">Без файла</option>${TG.resumes.map(r => `<option value="${esc(r.name)}">${esc(r.label || r.name)}</option>`).join('')}</select></label>
    <button type="button" class="btn w" data-act="tg-rewrite">Составить с ИИ</button>
    <button class="btn red w">Отправить</button>${link}</form>`, { sub: p.title || p.company || p.channel || '' });
  const form = $('[data-form="tg-send"]'), path = `telegram/posts/${encodeURIComponent(p.id)}`;
  const preferred = TG.resumes.find(r => r.russian === p.russian) || TG.resumes[0];
  if (preferred) form.elements.resume.value = preferred.name;
  let code = '';
  // вписанный вручную контакт сначала добавляется к посту, иначе сервер его не примет
  const recipient = async () => {
    const value = form.elements.contact.value.trim();
    if (!value) throw new Error('Укажите, кому написать');
    const found = known().find(c => String(c.value).replace(/^@/, '').toLowerCase() === value.replace(/^@/, '').toLowerCase());
    if (found) return found;
    const added = { kind: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? 'email' : 'telegram', value };
    await tgApi(path + '/contacts', added);
    (p.recipient_options ||= []).push(added);
    return added;
  };
  const draft = async (rewrite, keep = false) => {
    const d = await tgApi(path + '/draft', { contact: (await recipient()).value, rewrite });
    code = d.code;
    if (!keep) form.elements.text.value = d.text || '';
  };
  form.elements.contact.onchange = () => { code = ''; };
  ACT['tg-rewrite'] = async () => {
    toast('Составляю письмо…');
    try { await draft(!!form.elements.text.value); } catch (e) { toast(e.message); }
  };
  FORMS['tg-send'] = async f => {
    const text = f.elements.text.value.trim(), resume = f.elements.resume.value;
    if (!f.elements.contact.value.trim()) return shake(f.elements.contact);
    if (!text) return shake(f.elements.text);
    const button = $('button.red', f);
    try {
      const c = await recipient();
      if (!confirm(`Отправить ${label(c)} ${c.kind === 'email' ? 'с вашей почты' : 'с вашего аккаунта Telegram'}?`)) return;
      button.disabled = true;
      if (c.kind === 'email') {
        if (!code) await draft(false, true);
        await tgApi(`hr-drafts/${encodeURIComponent(code)}/send`, { text, resume });
      } else await tgApi(path + '/send', { contact: c.value, text, resume });
      p.status = 'sent'; close(); toast('Отправлено'); nextPost(1);
    } catch (e) { button.disabled = false; toast(e.message); }
  };
  if (known().length) draft(false).catch(e => toast(e.message));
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
ACT['tg-posts'] = tgDeck;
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

const swRow = (k, title, sub) => `<div class="row"><span class="t">${title}<small>${sub}</small></span>${tg(k, title)}</div>`;
const PLATFORM_FILTER_FORMS = {
  geekjob: ['GeekJob', [
    ['search_tags', 'Специализации и технологии', 'catalog_csv'],
    ['relocate', 'С переездом', 'bool'],
    ['exclude_agencies', 'Без агентств', 'bool'],
    ['min_salary', 'Минимальная зарплата', 'number'],
    ['sort', 'Сортировка', 'select', [[0, 'По соответствию'], [1, 'По дате'], [2, 'По зарплате']]],
  ]],
  getmatch: ['GetMatch', [
    ['specializations', 'Специализации', 'catalog_list'],
    ['search_locations', 'Регион и формат', 'choices', [['remote', 'Удалённо'], ['moscow', 'Москва'], ['saints_p', 'Санкт-Петербург'], ['regions_ru', 'Регионы России'], ['relocate', 'Релокация']]],
    ['seniority', 'Уровень вакансии', 'choices', [['junior', 'Junior'], ['middle', 'Middle'], ['senior', 'Senior'], ['lead', 'Lead']]],
    ['salary', 'Минимальная зарплата', 'select', [[0, 'Любая'], [150000, '150 000'], [200000, '200 000'], [250000, '250 000'], [350000, '350 000']]],
  ]],
  linkedin: ['LinkedIn', [
    ['locations', 'Страны или города через запятую', 'list'],
    ['work_types', 'Формат работы', 'choices', [['1', 'На месте'], ['2', 'Удалённо'], ['3', 'Гибрид']]],
    ['experience_codes', 'Уровень опыта', 'choices', [['1', 'Стажировка'], ['2', 'Начальный'], ['3', 'Ассоциированный'], ['4', 'Средний и старший'], ['5', 'Директор'], ['6', 'Исполнительный']]],
    ['job_types', 'Тип занятости', 'choices', [['F', 'Полная'], ['P', 'Частичная'], ['C', 'Контракт'], ['T', 'Временная'], ['I', 'Стажировка'], ['V', 'Волонтёрство'], ['O', 'Другая']]],
    ['company_ids', 'ID компаний через запятую', 'list'],
    ['industry_ids', 'ID отраслей через запятую', 'list'],
    ['function_ids', 'ID профессиональных функций через запятую', 'list'],
    ['sort_by', 'Сортировка', 'select', [['', 'По соответствию'], ['DD', 'Сначала новые']]],
  ]],
  habr_career: ['Хабр Карьера', [
    ['specialization_ids', 'Специализации', 'catalog'],
    ['skill_ids', 'ID навыков через запятую', 'list', 'Например, 1 — Redis'],
    ['location_ids', 'ID городов через запятую', 'list', '678 — Москва, 679 — Санкт-Петербург'],
    ['company_ids', 'ID компаний через запятую', 'list'],
    ['salary_min', 'Зарплата от', 'number'],
    ['salary_currency', 'Валюта', 'select', [['RUR', '₽'], ['EUR', '€'], ['USD', '$'], ['UAH', '₴'], ['KZT', '₸']]],
  ]],
  avito: ['Авито', [
    ['qualification', 'Опыт', 'select', [['', 'Любой'], ['no_experience', 'Без опыта'], ['under_1_year', 'До года'], ['over_1_year', 'От года'], ['over_3_years', 'От 3 лет'], ['over_5_years', 'От 5 лет'], ['over_10_years', 'От 10 лет']]],
    ['employment_type', 'Занятость', 'select', [['', 'Любая'], ['full_time', 'Полная'], ['part_time', 'Частичная'], ['temporary', 'Временная']]],
    ['schedule', 'График', 'select', [['', 'Любой'], ['fixed', 'Фиксированный'], ['flexible', 'Гибкий'], ['shift', 'Сменный'], ['rotation', 'Вахта']]],
    ['tags', 'Особенности', 'choices', [['daily_pay', 'Ежедневные выплаты'], ['until_17', 'До 17:00'], ['no_heavy_lifting', 'Без тяжёлых нагрузок'], ['start_tomorrow', 'Начать завтра']]],
    ['salary_min', 'Зарплата от', 'number'],
    ['salary_max', 'Зарплата до', 'number'],
  ]],
  headhunter: ['HH', []],
};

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

function hhNativeValues() {
  return Object.fromEntries(HH_NATIVE_FILTERS.map(([key]) => [key, key === 'employment_values' ? (ST[key] ?? (['full', 'part'].includes(ST.emp) ? [ST.emp] : [])) :
    key === 'search_fields' ? (ST[key] ?? (ST.title_only ? ['name'] : [])) : ST[key]]));
}

function saveHHNativeFilters(form) {
  for (const [key, , kind] of HH_NATIVE_FILTERS) {
    const name = 'hh_native_' + key;
    const input = form.elements.namedItem(name);
    if (kind === 'choices') ST[key] = Array.from(form.querySelectorAll(`input[name="${name}"]:checked`), x => x.value);
    else if (kind === 'bool') ST[key] = key === 'premium' ? (input.checked ? true : null) : input.checked;
    else if (kind === 'list') ST[key] = input.value.split(',').map(s => s.trim()).filter(Boolean);
    else if (kind === 'coordinate') ST[key] = input.value.trim() === '' ? null : Number(input.value);
    else ST[key] = input.value.trim();
  }
}

function hhPlatformFilterFields() {
  const formats = [['remote', 'Удалённо'], ['hybrid', 'Гибрид'], ['office', 'Офис'], ['travel', 'Разъездной']];
  const fmt = `<fieldset><legend>Формат работы</legend>${formats.map(([v, t]) => `<label><input type="checkbox" name="hh_fmt" value="${v}" ${(ST.fmt || []).includes(v) ? 'checked' : ''}> ${t}</label> `).join('')}</fieldset>`;
  const fields = [
    ['hh_city', 'Города через запятую', 'list'],
    ['hh_city_any', 'Все города', 'bool'],
    ['hh_reloc', 'Города для переезда через запятую', 'list'],
    ['hh_industry', 'Отрасли через точку с запятой', 'text'],
    ['hh_metro', 'Метро через запятую', 'text'],
    ['hh_stop', 'Исключить слова через запятую', 'list'],
    ['hh_experience', 'Опыт', 'select', [['', 'Любой'], ['noExperience', 'Без опыта'], ['between1And3', '1–3 года'], ['between3And6', '3–6 лет'], ['moreThan6', 'Более 6 лет']]],
    ['hh_period', 'Опубликовано за', 'select', [['0', 'Любой срок'], ['1', '1 день'], ['3', '3 дня'], ['7', '7 дней'], ['30', '30 дней']]],
    ['hh_min_salary', 'Зарплата от', 'number'],
    ['hh_only_salary', 'Только с зарплатой', 'bool'],
    ['hh_skip_tests', 'Пропускать вакансии с тестом', 'bool'],
    ['hh_order_by', 'Сортировка', 'select', [['', 'По соответствию'], ['publication_time', 'По дате'], ['salary_desc', 'Зарплата по убыванию'], ['salary_asc', 'Зарплата по возрастанию'], ['distance', 'По расстоянию']]],
  ];
  const values = { hh_city: ST.city, hh_city_any: ST.city_any, hh_reloc: ST.reloc, hh_industry: ST.industry, hh_metro: ST.metro, hh_stop: ST.stop, hh_emp: ST.emp || 'all', hh_experience: ST.experience || '', hh_period: ST.period || '0', hh_min_salary: ST.min_salary || '', hh_only_salary: !ST.show_no_salary, hh_title_only: !!ST.title_only, hh_skip_tests: !!ST.skip_tests, hh_order_by: ST.order_by || '' };
  const labels = [['not_from_agency', 'Без агентств'], ['low_performance', 'Мало откликов'], ['accept_labor_contract', 'Трудовой договор'], ['with_address', 'С адресом'], ['internship', 'Стажировка'], ['accredited_it', 'Аккредитованная IT-компания'], ['night_shifts', 'Ночные смены'], ['with_salary', 'С указанной зарплатой'], ['accept_handicapped', 'Для людей с инвалидностью'], ['accept_kids', 'Для детей'], ['accept_teens', 'Для подростков']];
  const marks = `<fieldset><legend>Метки</legend>${labels.map(([v, t]) => `<label><input type="checkbox" name="hh_labels" value="${v}" ${(ST.labels || []).includes(v) ? 'checked' : ''}> ${t}</label> `).join('')}</fieldset>`;
  const native = hhNativeValues();
  return fmt + fields.map(([k, ...field]) => platformFilterField([k, ...field], values[k])).join('') + marks + HH_NATIVE_FILTERS.map(([key, ...field]) => platformFilterField(['hh_native_' + key, ...field], native[key])).join('');
}

function platformFilterField([key, label, kind, extra], value) {
  const name = esc(key);
  if (kind === 'bool') return `<label class="row"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}> ${label}</label>`;
  if (kind === 'choices') return `<fieldset><legend>${label}</legend>${extra.map(([v, t]) => `<label><input type="checkbox" name="${name}" value="${v}" ${(value || []).includes(v) ? 'checked' : ''}> ${t}</label> `).join('')}</fieldset>`;
  if (kind === 'select') return `<label class="stack">${label}<select class="field" name="${name}">${extra.map(([v, t]) => `<option value="${esc(String(v))}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  if (['catalog', 'catalog_csv', 'catalog_list'].includes(kind)) {
    const selected = Array.isArray(value) ? value : String(value || '').split(',').map(x => x.trim()).filter(Boolean);
    const options = [...(extra || [])];
    selected.filter(id => !options.some(x => x.id === id)).forEach(id => options.push({ id, title: id, group: '' }));
    return `<label class="stack">${label}<select class="field" name="${name}" multiple size="8">${options.map(x => `<option value="${esc(x.id)}" ${selected.includes(x.id) ? 'selected' : ''}>${esc(x.group ? x.group + ' · ' + x.title : x.title)}</option>`).join('')}</select></label>`;
  }
  const text = Array.isArray(value) ? value.join(', ') : value ?? '';
  const limit = key.endsWith('_lat') ? 90 : 180;
  const bounds = kind === 'coordinate' ? `min="-${limit}" max="${limit}" step="any"` : kind === 'number' ? 'min="0" max="10000000"' : '';
  return `<label class="stack">${label}<input class="field" name="${name}" type="${['number', 'coordinate'].includes(kind) ? 'number' : 'text'}" ${bounds} value="${esc(String(text))}" placeholder="${esc(extra || '')}"></label>`;
}

ACT['platform-filters'] = async (target = null, selectedSite = '') => {
  try {
    const [platforms, support, catalog, catalogs] = await Promise.all([
      tgApi('settings/platform-search'), tgApi('filters/support'),
      fetch('/habr-filter-catalog.json').then(r => r.ok ? r.json() : []),
      fetch('/platform-filter-catalogs.json').then(r => r.ok ? r.json() : {}),
    ]);
    const labels = { remote: 'Удалённо', hybrid: 'Гибрид', onsite: 'Офис', full: 'Полная', part: 'Частичная', project: 'Проект', internship: 'Стажировка', intern: 'Стажёр', junior: 'Младший', middle: 'Средний', senior: 'Старший', lead: 'Ведущий' };
    const groups = {};
    const body = Object.entries(PLATFORM_FILTER_FORMS).filter(([site]) => !selectedSite || site === selectedSite).map(([site, [title, native]]) => {
      const p = platforms[site] || {}, s = support.support?.[site] || {};
      const fields = [...(site === 'headhunter' ? [] : [['search_positions', 'Ключевые слова', 'list']]), ['careful', 'Осторожный режим', 'bool'], ...native];
      const checks = (key, options, selected) => `<fieldset><legend>${key === 'filter_levels' ? 'Уровень' : 'Занятость'}</legend>${options.map(v => `<label><input type="checkbox" name="${key}" value="${v}" ${(selected || []).includes(v) ? 'checked' : ''}> ${labels[v]}</label>`).join(' ')}</fieldset>`;
      let common = '';
      if (site !== 'headhunter') {
        if (['linkedin', 'getmatch'].includes(site)) { /* Форматы и уровни задаются в терминах сайта. */ }
        else if (s.formats === true) common += `<fieldset><legend>Формат работы</legend>${['remote', 'hybrid', 'onsite'].map(k => platformFilterField(['filter_' + k, labels[k], 'bool'], p['filter_' + k])).join('')}</fieldset>`;
        else if (s.formats) common += platformFilterField(['format_choice', 'Формат работы', 'select', [['any', 'Любой'], ['remote', 'Удалённо'], ...(s.formats === 'single' ? [['onsite', 'Офис'], ...(site === 'avito' ? [['hybrid', 'Гибрид']] : [])] : [])]], p.filter_remote && !p.filter_hybrid && !p.filter_onsite ? 'remote' : p.filter_onsite && !p.filter_remote && !p.filter_hybrid ? 'onsite' : p.filter_hybrid && !p.filter_remote && !p.filter_onsite ? 'hybrid' : 'any');
        if (s.levels && !['avito', 'linkedin', 'getmatch'].includes(site)) common += checks('filter_levels', ['intern', 'junior', 'middle', 'senior', 'lead'], p.filter_levels);
        if (s.employment && !['avito', 'linkedin'].includes(site)) common += checks('filter_employment_types', s.employment === 'single' ? ['full', 'part'] : ['full', 'part', 'project', 'internship'], p.filter_employment_types);
        if (s.salary) common += platformFilterField(['filter_only_with_salary', 'Только с зарплатой', 'bool'], p.filter_only_with_salary);
        if (s.period) common += platformFilterField(['filter_posted_within_days', 'Опубликовано за', 'select', [[0, 'Любой срок'], [1, '1 день'], [3, '3 дня'], [7, '7 дней'], [30, '30 дней']]], p.filter_posted_within_days);
      }
      groups[site] = fields;
      const form = `<form class="stack platform-filter-form" data-site="${site}">${!selectedSite && site !== 'headhunter' ? `<div data-platform-auth="${site}"></div>` : ''}${site === 'headhunter' ? hhPlatformFilterFields() : ''}${fields.map(([k, l, kind, extra]) => (selectedSite && k === 'careful' ? '<h3 class="platform-form-title">Фильтры</h3>' : '') + platformFilterField([k, l, kind, kind === 'catalog' ? catalog : kind.startsWith('catalog_') ? catalogs[site] : extra], p[k])).join('')}${common}<button class="btn" type="submit">Сохранить</button></form>`;
      return selectedSite ? `<div class="platform-settings-form">${form}</div>` : `<details><summary>${title}</summary>${form}</details>`;
    }).join('');
    const modal = selectedSite ? target : sheet('Фильтры площадок', '<p class="hint">Настройки каждой площадки сохраняются отдельно.</p>' + body);
    if (selectedSite) modal.innerHTML = body;
    $$('[data-platform-auth]', modal).forEach(host => window.renderPlatformAuth?.(host));
    $$('.platform-filter-form', modal).forEach(f => {
      organizeSettingsForm(f);
      f.onsubmit = async e => {
        e.preventDefault();
        const site = f.dataset.site;
        const values = Object.fromEntries(Object.entries(platforms[site] || {}).filter(([k]) => k.startsWith('filter_')));
        for (const [key, , kind] of groups[site]) {
          const input = f.elements.namedItem(key);
          const selected = kind.startsWith('catalog') ? Array.from(input.selectedOptions, x => x.value) : [];
          values[key] = kind === 'choices' ? Array.from(f.querySelectorAll(`input[name="${key}"]:checked`), x => x.value) : kind === 'bool' ? input.checked : kind === 'catalog_csv' ? selected.join(',') : kind.startsWith('catalog') ? selected : kind === 'number' || ['sort', 'salary'].includes(key) ? +input.value : kind === 'list' ? input.value.split(',').map(s => s.trim()).filter(Boolean) : input.value.trim();
        }
        for (const key of ['filter_remote', 'filter_hybrid', 'filter_onsite', 'filter_only_with_salary']) {
          const input = f.elements.namedItem(key);
          if (input) values[key] = input.checked;
        }
        if (f.elements.namedItem('format_choice')) {
          const v = f.elements.namedItem('format_choice').value;
          for (const format of ['remote', 'hybrid', 'onsite']) values['filter_' + format] = v === format;
        }
        for (const key of ['filter_levels', 'filter_employment_types']) {
          const inputs = f.querySelectorAll(`input[name="${key}"]`);
          if (inputs.length) values[key] = Array.from(inputs).filter(x => x.checked).map(x => x.value);
        }
        if (site === 'avito') {
          values.filter_employment_types = values.employment_type === 'full_time' ? ['full'] : values.employment_type === 'part_time' ? ['part'] : [];
        }
        if (f.elements.namedItem('filter_posted_within_days')) values.filter_posted_within_days = +f.elements.namedItem('filter_posted_within_days').value;
        try {
          await tgApi('settings/platform-search/' + site, { values });
          if (site === 'headhunter') {
            hhCarefulStored = values.careful; ST.tempo = values.careful ? 'careful' : 'normal';
            const input = k => f.elements.namedItem('hh_' + k);
            ST.fmt = Array.from(f.querySelectorAll('input[name="hh_fmt"]:checked'), x => x.value);
            saveHHNativeFilters(f);
            ST.emp = ST.employment_values.length === 1 && ['full', 'part'].includes(ST.employment_values[0]) ? ST.employment_values[0] : 'all';
            ST.experience = input('experience').value; ST.period = input('period').value;
            const list = k => input(k).value.split(',').map(s => s.trim()).filter(Boolean);
            ST.city = list('city'); ST.city_any = input('city_any').checked; ST.reloc = list('reloc');
            ST.industry = input('industry').value.trim(); ST.metro = input('metro').value.trim(); ST.stop = list('stop');
            ST.labels = Array.from(f.querySelectorAll('input[name="hh_labels"]:checked'), x => x.value);
            ST.min_salary = input('min_salary').value; ST.show_no_salary = !input('only_salary').checked;
            ST.title_only = ST.search_fields.length === 1 && ST.search_fields[0] === 'name'; ST.skip_tests = input('skip_tests').checked;
            ST.order_by = input('order_by').value; agentStore();
            if (!await schSync()) return;
          }
          markSettingsSaved(f);
          toast('Настройки площадки сохранены');
        } catch (err) { toast(err.message); }
      };
    });
    if (selectedSite && target?.isConnected && !target.closest('[data-plat]')?.hidden) settingsNav();
  } catch (err) {
    if (selectedSite && target) {
      target.replaceChildren(); delete target.dataset.loaded;
      const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn';
      retry.textContent = 'Повторить загрузку'; retry.onclick = () => { target.dataset.loaded = '1'; ACT['platform-filters'](target, selectedSite); };
      const message = document.createElement('p'); message.className = 'hint'; message.textContent = err.message;
      target.append(message, retry);
    } else toast(err.message);
  }
};

function settingsExtras(filters) {
  const nativeFields = hhNativeValues();
  const nativeForm = '<form class="stack" id="hh-native-settings">' +
    HH_NATIVE_FILTERS.map(([key, ...field]) => platformFilterField(['hh_native_' + key, ...field], nativeFields[key])).join('') +
    '<button class="btn" type="submit">Сохранить параметры HH</button></form>';
  $('.card', filters)?.insertAdjacentHTML('beforeend', '<div class="settings-native-heading"><strong>Параметры поиска HH</strong><small>Дополнительные условия поиска</small></div>' + nativeForm);
  $('.card', filters)?.insertAdjacentHTML('beforeend', `<div class="stack xf"><p class="t2 sm">Опыт</p>${chips('experience', [['', 'Любой'], ['noExperience', 'Без опыта'], ['between1And3', '1–3 года'], ['between3And6', '3–6 лет'], ['moreThan6', 'Больше 6']])}
    <p class="t2 sm">Опубликованы</p>${chips('period', [['0', 'За всё время'], ['1', 'За сутки'], ['3', 'За 3 дня'], ['7', 'За неделю']])}
    <p class="t2 sm">Сортировка</p>${chips('order_by', [['', 'По соответствию'], ['publication_time', 'Сначала новые'], ['salary_desc', 'Сначала с большей зарплатой']])}
    <p class="t2 sm">Метки hh</p>${chips('labels', [['not_from_agency', 'Без кадровых агентств'], ['low_performance', 'Меньше 10 откликов'], ['accept_labor_contract', 'Трудовой договор'], ['with_address', 'С адресом'], ['internship', 'Стажировка'], ['accredited_it', 'Аккредитованная IT-компания'], ['night_shifts', 'Ночные смены'], ['with_salary', 'С указанной зарплатой'], ['accept_handicapped', 'Для людей с инвалидностью'], ['accept_kids', 'Для детей'], ['accept_teens', 'Для подростков']], true)}
    </div>${tgRow('title_only', 'Искать только в названии', 'запрос не ищется в описании — меньше случайных вакансий')}${tgRow('skip_tests', 'Пропускать вакансии с тестом', 'иначе тест работодателя решает ИИ')}<div class="stack xf">
    <input class="field" data-xf="industry" value="${esc(ST.industry || '')}" maxlength="500" placeholder="Отрасли через «;», названия как на hh" aria-label="Отрасли">
    <input class="field" data-xf="metro" value="${esc(ST.metro || '')}" maxlength="500" placeholder="Станции метро через запятую" aria-label="Станции метро">
    </div>`);
  const nativeFormEl = $('#hh-native-settings');
  organizeSettingsForm(nativeFormEl);
  if (nativeFormEl) nativeFormEl.onsubmit = async e => {
    e.preventDefault();
    saveHHNativeFilters(nativeFormEl);
    ST.emp = ST.employment_values.length === 1 && ['full', 'part'].includes(ST.employment_values[0]) ? ST.employment_values[0] : 'all';
    ST.title_only = ST.search_fields.length === 1 && ST.search_fields[0] === 'name';
    agentStore();
    if (await schSync()) { markSettingsSaved(nativeFormEl); agentCount(); toast('Параметры HH сохранены'); }
  };
  $('[data-k="emp"]', filters)?.addEventListener('click', () => { ST.employment_values = []; }, true);
  $('[data-k="title_only"]', filters)?.addEventListener('click', () => { ST.search_fields = []; }, true);
  $$('#set [data-xf]').forEach(i => { i.onchange = () => { ST[i.dataset.xf] = i.type === 'checkbox' ? i.checked : i.value.trim(); agentStore(); }; });
  $('#set .wrap').insertAdjacentHTML('beforeend', `<section><div class="cap">Работа в фоне</div><div class="card">
    ${swRow('sch_apply', 'Отклики по расписанию', 'в выбранные дни и часы, остальное время тишина')}
    ${calHtml()}
    <div class="row col"><span class="t">Откликов в день</span>${chips('sch_per_day', [['10', '10'], ['30', '30'], ['70', '70'], ['150', '150']])}</div>
    ${swRow('sch_bump', 'Поднимать резюме', 'каждые 4 часа, как кнопка «Обновить дату»')}
    ${swRow('sch_reply', 'Отвечать ботам работодателей', 'сразу, пока приложение открыто; живым людям сам не пишет')}
    <div class="row col" ${ST.sch_reply ? '' : 'hidden'} id="chatTexts"><span class="t">Тексты в чатах<small>модуль сам выходит из чата с отказом и напоминает о себе через 2 дня молчания — и живым рекрутёрам тоже</small></span>
      <input class="field" data-k="chat_farewell" maxlength="300" value="${esc(ST.chat_farewell || '')}" placeholder="Прощание при отказе (по умолчанию «До свидания.»)" aria-label="Прощание при отказе">
      <textarea class="field" data-k="chat_bump" rows="2" maxlength="1000" placeholder="Пожелания к напоминанию о себе, например: коротко, на «вы», без извинений" aria-label="Пожелания к напоминанию">${esc(ST.chat_bump || '')}</textarea></div>
    <div class="row col"><span class="t">Темп запросов к hh<small>пауза 3 или 5 секунд</small></span>${chips('tempo', [['normal', 'Обычный'], ['careful', 'Осторожный']])}</div>
    ${navRow('clear-discards', 'Убрать отказы', '', 'отменяет отклики, где отказали; по желанию — старые и чаты')}</div>
    ${hint('Работает, пока компьютер включён и приложение открыто.')}</section>`);
  calBind();
  $$('#set [data-k="sch_per_day"] button').forEach(b => b.addEventListener('click', () => setTimeout(() => { const s = $('#calsum'); if (s) s.textContent = calSummary(); }, 0)));
}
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
  if (found && !$('.dup', post)) $('.dateline', post)?.insertAdjacentHTML('afterend', `<div class="dup">вы уже откликались в «${esc(found)}» на hh</div>`);
  if (post && /вступительн\S* взнос|оплат\S* обучени|внести депозит|whats ?app|инвестиц\S* не требу|доход без опыта/i.test(text) && !$('.warn', post))
    $('.dateline', post)?.insertAdjacentHTML('afterend', '<div class="dup warn">⚠ похоже на развод: проверьте перед ответом</div>');
}

/* ---------- анкета о себе и пробное письмо ---------- */
let PROF = { fields: {}, values: {} };
const profFilled = () => `${Object.values(PROF.values).filter(Boolean).length} из ${Object.keys(PROF.fields).length || 12}`;
// Анкета прямо в настройках, как у Сизифа: списки там, где ответ из короткого набора, пометка «из резюме», автосохранение.
const PROF_PICK = {
  relocate: ['Нет', 'Да', 'Возможен'],
  trips: ['Нет', 'Иногда', 'Да'],
  english: ['Не владею', 'A1 — Начальный', 'A2 — Элементарный', 'B1 — Средний', 'B2 — Средне-продвинутый', 'C1 — Продвинутый', 'C2 — В совершенстве'],
  citizenship: ['Россия', 'Беларусь', 'Казахстан', 'Узбекистан', 'Киргизия', 'Армения', 'Другое'],
};
const PROF_PH = { salary: 'напр. 200000', start: 'напр. сразу / через 2 недели', city: 'напр. Москва', years: 'напр. 4', education: 'напр. высшее техническое' };
const PROF_LONG = ['reason', 'strengths', 'about'];
const profSrc = () => JSON.parse(localStorage.getItem('cj-prof-src') || '[]');
function profField(k, label) {
  const v = PROF.values[k] || '', tag = profSrc().includes(k) ? '<em>из резюме</em>' : '';
  const ctl = PROF_PICK[k]
    ? `<select class="field" data-pk="${k}"><option value="">не указано</option>${[...new Set([...PROF_PICK[k], ...(v ? [v] : [])])].map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
    : PROF_LONG.includes(k)
      ? `<textarea class="field" rows="2" maxlength="500" data-pk="${k}">${esc(v)}</textarea>`
      : `<input class="field" maxlength="500" data-pk="${k}" placeholder="${PROF_PH[k] || ''}" value="${esc(v)}"${k === 'salary' || k === 'years' ? ' inputmode="numeric"' : ''}>`;
  return `<label class="pf"><span>${esc(label.replace(', ₽', ' (₽)'))}${tag}</span>${ctl}</label>`;
}
const profFold = () => fold('profile', 'Анкета о себе', `<span class="${Object.values(PROF.values).filter(Boolean).length < 6 ? 'red' : ''}">${profFilled()}</span>`,
  hint('Ответы уходят ИИ, когда работодатель задаёт вопросы в тесте или в чате, и учитываются в письмах. Поля с пометкой «из резюме» взяты из вашего резюме на hh — поменяйте, если отвечать нужно иначе. Пустые поля не используются.')
  + `<button type="button" class="btn w" data-act="autofill">${ic('spark', 16)} Заполнить из резюме</button>`
  + `<div class="stack pf-list">${Object.entries(PROF.fields).map(([k, l]) => profField(k, l)).join('')}</div>`);
let profT;
const profSave = () => {
  clearTimeout(profT);
  profT = setTimeout(async () => {
    const values = Object.fromEntries($$('[data-pk]').map(e => [e.dataset.pk, e.value.trim()]));
    try {
      PROF = { ...PROF, ...(await hhApi('profile', values)) };
      const v = $('[data-v="profile"]'); if (v) v.innerHTML = `<span>${profFilled()}</span>`;
      saved();
    } catch (e) { toast(e.message); }
  }, 600);
};
['input', 'change'].forEach(t => document.addEventListener(t, e => {
  const k = e.target.dataset?.pk; if (!k) return;
  // поправили руками — это уже не «из резюме»
  localStorage.setItem('cj-prof-src', JSON.stringify(profSrc().filter(x => x !== k)));
  e.target.closest('.pf')?.querySelector('em')?.remove();
  profSave();
}));
ACT.profile = () => { show('set'); setTimeout(() => openFold('profile'), 80); };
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
async function tgChats() {
  const box = $('#tgchats'); if (!box) return;
  try {
    const list = await tgApi('telegram/conversations');
    box.innerHTML = list.length ? `<div class="card">${list.map((c, i) => `<button type="button" class="row tap" data-act="tgc:${i}"><i class="av">${esc(c.contact.slice(0, 2).toUpperCase())}</i><span class="t">@${esc(c.contact)}<small>${esc(String(c.last_message?.text ?? c.last_message ?? '').slice(0, 90))}</small></span>${c.unread ? '<span class="tag g">новое</span>' : ''}</button>`).join('')}</div>` : hint('Переписок пока нет. Ответьте на вакансию в «Каналах», и она появится здесь.');
    list.forEach((c, i) => { ACT['tgc:' + i] = () => tgChat(c.contact); });
  } catch (e) { box.innerHTML = hint(esc(e.message)); }
}
async function tgChat(contact) {
  const path = `telegram/conversations/${encodeURIComponent(contact)}`;
  sheet('@' + contact, `<div id="tgmsg">${spinner('Открываю переписку…')}</div>`);
  try {
    const conv = await tgApi(path);
    const box = $('#tgmsg'); if (!box) return;
    const bubble = m => `<div class="card pad"><small class="t2">${m.direction === 'out' ? 'Вы' : '@' + esc(contact)} · ${when(m.at)}</small><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.text)}</p></div>`;
    box.innerHTML = `<div class="stack">${conv.messages.map(bubble).join('')}
      <form class="stack" data-form="tg-msg"><textarea class="field" name="text" rows="4" placeholder="Сообщение" aria-label="Сообщение"></textarea><button class="btn red w">Отправить</button></form></div>`;
    FORMS['tg-msg'] = async f => {
      const text = f.elements.text.value.trim();
      if (!text) return shake(f.elements.text);
      if (!confirm(`Отправить @${contact} с вашего аккаунта Telegram?`)) return;
      const button = $('button.red', f); button.disabled = true;
      try { await tgApi(path + '/send', { text }); close(); toast('Отправлено'); tgChats(); }
      catch (e) { button.disabled = false; toast(e.message); }
    };
  } catch (e) { const box = $('#tgmsg'); if (box) box.innerHTML = hint(esc(e.message)); }
}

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
  if (chatTask(c) || STAGE[c.id]?.when > new Date().toISOString().slice(0, 10)) return 'need';
  if (c.mine || !c.last) return 'silent';
  return c.unread || ['INVITATION', 'INTERVIEW'].includes(c.state) ? 'need' : 'wrote';
};
const chatLine = (c, task) => `<button type="button" class="row tap" data-act="chat:${c.id}">${coLogo(c.company || c.title, '', 38, c.logo)}<span class="t">${esc(c.title)}<small>${esc(c.company)}${CHAT_STATE[c.state] ? ' · ' + CHAT_STATE[c.state] : ''}${c.time ? ' · ' + when(c.time) : ''}</small>${task ? `<small class="todo">${esc(task.note)}</small>` : ''}</span>${c.salary && !task ? `<span class="pay mono">${esc(c.salary)}</span>` : ''}${c.unread ? `<span class="tag g">${c.unread}</span>` : ''}</button>`;
const chatRow = c => {
  const task = chatTask(c), plan = STAGE[c.id];
  if (!task && plan) {
    const note = [STAGE_NAMES[plan.stage], plan.when && when(plan.when)].filter(Boolean).join(' · ');
    return chatLine(c, { note });
  }
  return task ? `<div class="task">${chatLine(c, task)}<a class="pill" href="${esc(task.url)}" target="_blank" rel="noopener noreferrer">${task.label} ↗</a></div>` : chatLine(c);
};
const chatList = items => items.length ? `<div class="card">${items.map(chatRow).join('')}</div>` : hint('Пусто.');

function chatRows() {
  sideNeed();
  const l = $('#chats'); if (!l) return;
  const open = new Set($$('.fold.open', l).map(f => f.dataset.fold));
  if (!l.dataset.ready && CHAT.items.length) { open.add('k-need'); l.dataset.ready = '1'; }
  const of = f => CHAT.items.filter(f);
  const group = (k, title) => {
    const items = of(c => chatKind(c) === k);
    return fold('k-' + k, title, items.length, items.length ? items.map(chatRow).join('') : hint('Пусто.'));
  };
  const filters = [['all', 'Все', () => true], ['inv', 'Собес', c => ['INVITATION', 'INTERVIEW'].includes(c.state)],
    ['say', 'Пишут', c => ['need', 'wrote'].includes(chatKind(c))], ['dis', 'Отказы', c => c.state === 'DISCARD']];
  const more = CHAT.next ? `<button type="button" class="btn w ghost" data-act="chat-more">Показать ещё · загружено ${CHAT.items.length}</button>` : '';
  const sections = `<div class="card">${group('need', 'Нужно действие')}${group('wrote', 'Не отвечено')}${group('silent', 'Молчат')}${group('discard', 'Отказы')}</div>`;
  const all = seg('respf', filters.map(([v, t, f]) => [v, `${t} ${of(f).length}`]), { ui: 1 })
    + filters.map(([v, , f]) => `<div data-pane="respf:${v}" ${(ST.respf || 'all') === v ? '' : 'hidden'}>${chatList(of(f))}</div>`).join('');
  l.innerHTML = `<div data-pane="resp:sec" class="stack" ${ST.resp === 'all' ? 'hidden' : ''}>${sections}</div>
    <div data-pane="resp:all" class="stack" ${ST.resp === 'all' ? '' : 'hidden'}>${all}</div>${more}`;
  for (const key of ['need', 'wrote', 'silent', 'discard']) {
    const header = $(`.fold[data-fold="k-${key}"] > .fh`, l);
    header?.insertAdjacentHTML('afterbegin', `<span class="response-section-mark">${responseGlyph(key)}</span>`);
  }
  // «Напомнить» видна в свёрнутой строке «Молчат», рядом со счётчиком
  if (dueChats().length) $('.fold[data-fold="k-silent"] > .fh', l)?.insertAdjacentHTML('afterend', `<button type="button" class="nudge" data-act="remind">${ic('bell', 14)} Напомнить</button>`);
  open.forEach(k => { const f = $(`.fold[data-fold="${k}"]`, l); if (f) toggleFold(f); });
  CHAT.items.forEach(c => {
    ACT['chat:' + c.id] = () => chatOpen(c);
  });
}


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
    toast(`Отправлено: ${sent}`); chatRows();
  };
}
ACT.remind = () => remindSheet(dueChats().slice(0, 10));

// до 5 страниц по 20 чатов сразу, чтобы разделы и счётчики были полными
async function loadChats(more = false) {
  const l = $('#chats'); if (!l || CHAT.busy) return;
  CHAT.busy = true;
  if (!CHAT.items.length) l.innerHTML = spinner('Загружаю отклики с hh…');
  try {
    let cursor = more ? CHAT.next : '', items = more ? CHAT.items : [];
    for (let i = 0; i < 5; i++) {
      const page = await chatApi('list', { cursor });
      items = items.concat(page.items);
      cursor = page.next;
      Object.assign(CHAT, { items, next: cursor });
      chatRows();
      if (!cursor) break;
    }
  } catch (e) { if (CHAT.items.length) toast(e.message); else l.innerHTML = hint(esc(e.message)); }
  CHAT.busy = false;
}

const STAGE_NAMES = { test_task: 'тестовое', interview: 'собеседование', offer: 'оффер', rejected: 'отказ' };
let STAGE = {};
function interviewBlock(c) {
  const plan = STAGE[c.id] || {};
  const opts = Object.entries({ '': 'как на hh', ...STAGE_NAMES }).map(([v, t]) => `<option value="${v}" ${v === (plan.stage || '') ? 'selected' : ''}>${t}</option>`).join('');
  return `<details class="adv" ${plan.stage || plan.when ? 'open' : ''}><summary>Собеседование</summary><div class="stack">
    <select class="field" id="stage" aria-label="Стадия отклика">${opts}</select>
    <input class="field" id="stageAt" type="datetime-local" value="${esc(plan.when || '')}" aria-label="Дата и время">
    <button type="button" class="btn w" data-act="stage-ics">${ic('clock', 16)} В календарь</button>
    <button type="button" class="btn w" data-act="iv-prep">${ic('doc', 16)} Подготовиться</button>
    <button type="button" class="btn w" data-act="iv-quiz">${ic('chat', 16)} Тренажёр вопросов</button>
    <div id="iv" class="stack"></div></div></details>`;
}
function interviewActions(c) {
  const resume = ST.ob_resume || OB.resumes[0]?.id;
  const call = (action, text = '') => chatApi(action, { resume_id: resume, vacancy: c.vacancy, text });
  const card = text => `<div class="card pad"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(text)}</p></div>`;
  const save = async () => {
    try {
      STAGE = await hhApi('stages', { chat_id: c.id, stage: $('#stage').value, when: $('#stageAt').value });
      chatRows(); toast('Сохранено');
    } catch (e) { toast(e.message); }
  };
  $('#stage').onchange = save;
  $('#stageAt').onchange = save;
  ACT['stage-ics'] = () => {
    const start = $('#stageAt').value;
    if (!start) return shake($('#stageAt'));
    location.href = '/api/hh/ics?' + new URLSearchParams({ start, title: `Собеседование — ${c.company} — ${c.title}`, chat_id: c.id });
  };
  ACT['iv-prep'] = async () => {
    const box = $('#iv'); box.innerHTML = spinner('Готовлю справку…');
    try { box.innerHTML = card(await call('prep')); } catch (e) { box.innerHTML = hint(esc(e.message)); }
  };
  ACT['iv-quiz'] = async () => {
    const box = $('#iv'); box.innerHTML = spinner('Составляю вопросы…');
    try {
      const list = await call('quiz');
      box.innerHTML = list.map((q, i) => `<div class="card pad stack"><b>${esc(q)}</b><textarea class="field" rows="3" maxlength="3000" aria-label="Ваш ответ" data-q="${i}" placeholder="Ваш ответ"></textarea><button type="button" class="btn w" data-act="iv-check:${i}">Разобрать ответ</button><div></div></div>`).join('');
      list.forEach((q, i) => {
        ACT['iv-check:' + i] = async () => {
          const field = $(`[data-q="${i}"]`, box), out = field.parentElement.lastElementChild;
          if (!field.value.trim()) return shake(field);
          out.innerHTML = spinner('Разбираю…');
          try { out.innerHTML = card(await call('check', `Вопрос: ${q}\nОтвет кандидата: ${field.value.trim()}`)); }
          catch (e) { out.innerHTML = hint(esc(e.message)); }
        };
      });
    } catch (e) { box.innerHTML = hint(esc(e.message)); }
  };
}

// Переписка как в мессенджере: пузыри, черновик агента с кнопками, строка ввода снизу.
const chatBubble = (m, c) => `<div class="bw ${m.mine ? 'me' : ''}"><div class="b ${m.mine ? 'me' : ''}">${esc(m.text)}</div><div class="b-time">${m.mine ? '' : esc(m.who || c.company) + ' · '}${when(m.time)}${m.mine ? ` ${ic('check', 12)}` : ''}</div></div>`;
async function chatOpen(c) {
  const tag = CHAT_STATE[c.state] ? `<span class="tag ${/INVIT|INTERVIEW|HIRED/.test(c.state) ? 'g' : ''}">${esc(CHAT_STATE[c.state])}</span>` : '';
  const link = c.vacancy ? `<a class="lnk sub" href="https://hh.ru/vacancy/${esc(c.vacancy)}" target="_blank" rel="noopener">${esc(c.company)} ${ic('out', 12)}</a>` : `<span class="sub">${esc(c.company)}</span>`;
  const s = open(`<div class="sh-head app-h">${coLogo(c.company || c.title, '', 42, c.logo)}<div class="grow"><h3 class="ell">${esc(c.title)}</h3>${link}</div>${tag}<button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div>
    <div class="sh-body chat" id="cmsg">${spinner('Открываю переписку…')}</div>
    <form class="sh-foot chatbar" data-form="chat" hidden><input class="field" name="text" maxlength="4000" placeholder="Сообщение работодателю" aria-label="Сообщение работодателю" autocomplete="off"><button class="send" aria-label="Отправить">${ic('send', 18)}</button></form>`, { cls: 'tall', label: c.title });
  const box = $('#cmsg', s), bar = $('.chatbar', s);
  const scroll = () => box.scrollTo({ top: box.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' });
  const send = async (text, button) => {
    if (button) button.disabled = true;
    try {
      await chatApi('send', { chat_id: c.id, text });
      c.last = text; c.mine = true; chatRows();
      $('#draft', box)?.remove();
      box.insertBefore(el(chatBubble({ mine: true, text, time: new Date().toISOString() }, c)), $('.chat-tail', box));
      scroll(); toast('Отправлено');
    } catch (e) { toast(e.message); } finally { if (button) button.disabled = false; }
  };
  try {
    const d = await chatApi('open', { chat_id: c.id });
    c.unread = 0; chatRows();
    box.innerHTML = d.messages.map(m => chatBubble(m, c)).join('')
      + (d.options.length ? `<div class="chips c-opts">${d.options.map((o, i) => `<button type="button" class="chip" data-act="chat-opt:${i}">${esc(o)}</button>`).join('')}</div>` : '')
      + `<div class="chat-tail">${d.writable ? '' : hint('В этот чат писать нельзя.')}${interviewBlock(c)}<button type="button" class="lnk danger c" data-act="chat-leave">Выйти из чата</button></div>`;
    interviewActions(c);
    d.options.forEach((o, i) => { ACT['chat-opt:' + i] = b => send(o, b); });
    bar.hidden = !d.writable;
    scroll();
    // работодатель написал последним — агент сразу готовит ответ
    const last = d.messages[d.messages.length - 1];
    if (d.writable && last && !last.mine) draftCard();
  } catch (e) { box.innerHTML = hint(esc(e.message)); }

  const drafts = [];
  async function draftCard(more = false) {
    let card = $('#draft', box);
    if (!card) {
      card = el(`<div class="draft" id="draft"><div class="dh"><span class="cap red">${ic('spark', 12)} Ответ агента</span><span class="sm t3">черновик, ещё не отправлен</span></div><p class="dt" id="dtext"></p><div class="vars" id="vars" hidden></div>
        <div class="da"><button type="button" class="btn red" data-act="cd-send">Отправить</button><button type="button" class="btn" data-act="cd-redo">${ic('refresh', 16)} Переписать</button><button type="button" class="btn" data-act="cd-vars">Варианты</button><button type="button" class="btn ghost" data-act="cd-cancel">Отменить</button></div></div>`);
      box.insertBefore(card, $('.chat-tail', box));
    }
    const text = $('#dtext', card);
    text.innerHTML = spinner('Агент пишет ответ…');
    scroll();
    try {
      const out = await chatApi('draft', { chat_id: c.id });
      if (!out) { card.remove(); toast('Агент не предложил ответа'); return; }
      drafts.push(out); text.textContent = out;
      $('[data-act="cd-vars"]', card).textContent = `Варианты ${drafts.length}`;
      if (more) showVars();
    } catch (e) { card.remove(); toast(e.message); }
  }
  function showVars() {
    const v = $('#vars', box); if (!v) return;
    v.hidden = false;
    v.innerHTML = drafts.map((t, i) => `<button type="button" class="var ${t === $('#dtext', box).textContent ? 'on' : ''}" data-act="cd-pick:${i}">${esc(t)}</button>`).join('');
    drafts.forEach((t, i) => { ACT['cd-pick:' + i] = () => { $('#dtext', box).textContent = t; showVars(); }; });
  }
  ACT['cd-send'] = b => send($('#dtext', box).textContent.trim(), b);
  ACT['cd-redo'] = () => draftCard();
  ACT['cd-vars'] = () => (drafts.length < 3 ? draftCard(true) : showVars());
  ACT['cd-cancel'] = () => $('#draft', box)?.remove();
  ACT['chat-leave'] = async () => {
    if (!confirm('Выйти из чата на hh? Вернуться в него будет нельзя.')) return;
    try {
      await chatApi('leave', { chat_id: c.id });
      CHAT.items = CHAT.items.filter(x => x !== c); close(); chatRows();
    } catch (e) { toast(e.message); }
  };
  FORMS.chat = async f => {
    const text = f.elements.text.value.trim();
    if (!text) return shake(f.elements.text);
    await send(text, $('.send', f)); f.reset();
  };
}
ACT['chat-more'] = () => loadChats(true);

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
  tab.setAttribute('aria-label', n ? `Отклики, ждут ответа: ${n}` : 'Отклики');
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
  $('[data-tab="stats"]', tabs).insertAdjacentHTML('afterend', `<button type="button" class="tab side-only" data-act="forms" aria-label="Анкеты">${ic('doc', 22)}<span>Анкеты</span></button>`);
  const [i, t] = themeLabel();
  tabs.insertAdjacentHTML('beforeend', `<div id="sideLow" class="side-only"><div id="sideCards"></div>
    <button type="button" id="sideTheme" class="side-theme" data-act="theme-flip">${i}<span>${t}</span></button></div>`);
  sidePlace();
  WIDE.addEventListener('change', sidePlace);
  ACT.need = () => show('stats'); // «Действия» — настоящие чаты hh, а не демо-задачи
  updDots = sideNeed; // демо-счётчик задач прототипа больше не перебивает настоящий
  if (!CHAT.items?.length) loadChats(); // цифра на «Откликах» сразу, без захода в раздел
}

liveReady.then(async () => {
  if (!LIVE) return;
  $('#left').textContent = '…'; // до ответа сервера не показываем демо-число
  loadToday();
  setInterval(() => { if (!document.hidden && !AG.on) loadToday(); }, 60000); // отклики по расписанию и сброс в полночь

  tgPane();
  renderStats = () => {
    $('#stats').innerHTML = `<div class="wrap stats"><h1>Отклики</h1>
      ${seg('where', [['hh', `${BRAND.hh} hh.ru`], ['tg', `${BRAND.tg} Telegram`]], { ui: 1 })}
      <div data-pane="where:tg" ${ST.where === 'tg' ? '' : 'hidden'}><div id="tgchats" class="stack"></div></div>
      <div data-pane="where:hh" class="stack" ${ST.where === 'tg' ? 'hidden' : ''}><div id="hhstats"></div>
      <input class="field" type="search" id="chatq" placeholder="Вакансия или компания" aria-label="Поиск по откликам">
      ${seg('resp', [['sec', 'Разделы'], ['all', 'Все']], { ui: 1 })}<div id="chats" class="stack"></div>
      <button type="button" class="btn w ghost" data-act="chat-reload">Обновить</button></div></div>`;
    $('#chatq').oninput = e => {
      const q = e.target.value.trim().toLowerCase();
      $$('#chats [data-act^="chat:"]').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q); });
    };
    chatRows();
  };
  renderStats();
  ACT['chat-reload'] = () => { loadChats(); stats(); };
  const baseShow = show;
  show = v => { baseShow(v); if (v === 'stats') { loadChats(); stats(); tgChats(); } };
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
      PROF = await hhApi('profile');
      localStorage.setItem('cj-prof-src', JSON.stringify([...new Set([...profSrc(), ...r.from_resume])]));
      const addQ = D.queries.length ? 0 : r.queries.length;
      if (addQ) r.queries.forEach(q => D.queries.push({ q }));
      renderQ?.(); renderQChips(); renderSet(); agentStore(); if (addQ) agentCount();
      if (force) setTimeout(() => openFold('profile'), 80);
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
  STAGE = await hhApi('stages').catch(() => ({}));
  PROF = await hhApi('profile').catch(() => PROF);
  const baseSet = renderSet;
  renderSet = (...a) => {
    baseSet(...a);
    // одно меню: остаётся только то, что действительно работает
    const [account, , filters, , talk, profile] = $$('#set .wrap > section');
    if (!account || !filters || !talk || !profile) return;
    $('.card', account).innerHTML = `<div class="row"><span class="dot ${OB.resumes.length ? 'on' : ''}"></span><span class="t">${OB.resumes.length ? 'hh.ru подключён' : 'hh.ru не подключён'}</span></div>`
      + OB.resumes.map(r => navRow('resume:' + r.id, esc(r.title), r.id === ST.ob_resume ? 'выбрано' : '')).join('')
      + (OB.resumes.length > 1 ? navRow('resume-all', 'Все резюме по очереди', ST.ob_resume ? '' : 'выбрано') : '')
      + navRow('relogin', OB.resumes.length ? 'Войти заново' : 'Подключить hh');
    ACT['resume-all'] = () => { ST.ob_resume = ''; agentStore(); renderSet(); };
    OB.resumes.forEach(r => { ACT['resume:' + r.id] = () => { ST.ob_resume = r.id; agentStore(); renderSet(); }; });
    $('.seg[data-k="fpane"]', filters)?.parentElement.remove();
    $$('[data-pane^="fpane:"]', filters).forEach(e => { e.hidden = false; });
    $('.card', profile).innerHTML = profFold();
    setTimeout(settingsNav); // после того как разделы ниже собраны
    setTimeout(settingsIcons);
    $('.card', talk).innerHTML = tgRow('email_employer', 'Письмо на почту работодателя', 'вместе с откликом, без вашей проверки')
      + navRow('preview', 'Пробное письмо', '', 'посмотреть без отправки')
      + navRow('letters', 'Сопроводительные письма', SUM.letter(), ST.letter_always !== false ? 'к каждому отклику' : 'только когда вакансия требует');
    $('.cap', talk).textContent = 'Общение с работодателем';
    $$('#set .help, #set [data-act="delete"], #set .dk-only').forEach(e => e.remove());
    settingsExtras(filters);
    organizeHHLegacyFilters(filters);
    const look = $$('#set .wrap > section').find(x => /Оформление/.test($('.cap', x)?.textContent || ''));
    if (look) { $('.cap', look).textContent = 'Приложение'; $('.card', look).insertAdjacentHTML('beforeend', navRow('safety', 'Копии и запуск', '', 'резервные копии, автозапуск')); }
    $('#set .wrap').insertAdjacentHTML('beforeend', `<section class="sec"><div class="sech"><span class="cap">Другие каналы</span></div><div class="card">${navRow('direct', 'Напрямую компаниям', '', 'контакты HR, письма и рассылка')}${navRow('tg-settings', 'Telegram', '', 'парсер, ключевые слова, стоп-слова, лимит')}</div></section><details class="adv"><summary>Для продвинутых</summary>${navRow('tools', 'Команды hh-applicant-tool', '', 'вводить ничего не нужно: всё нужное уже есть выше')}</details><p class="hint">Отклики и отбор работают на <a href="https://github.com/s3rgeym/hh-applicant-tool" target="_blank" rel="noopener">hh-applicant-tool</a> (автор s3rgeym). Только некоммерческое использование.</p>`);
    $$('[data-fold="rating"], [data-k="unrated"], [data-k="smart"]').forEach(e => { (e.closest('.row') || e).hidden = true; });
    // вместо выдуманного телефона — настоящее резюме
  };
  renderSet();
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
