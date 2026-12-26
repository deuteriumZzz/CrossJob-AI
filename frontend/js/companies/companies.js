'use strict';
/* «Компании»: письма HR и анкеты на сайтах. */

/* «Компании»: агенты делают всё сами — Почтальон пишет и отправляет письма HR, Планшет заполняет анкеты.
   Здесь только видно, что они делают: сводка — /api/companies/overview, анкеты — /api/forms, письма — /api/companies/letters. */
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
const CO = { ov: null, forms: [], err: '', mail: null, sent: 150, sel: new Set(), open: new Set(), show: {}, lf: 'all', days: null, dayLim: 7, dmore: {}, tab: (() => { try { return localStorage.getItem('cj.co.tab') === 'form' ? 'form' : 'mail'; } catch (e) { return 'mail'; } })() };
const coNum = n => Number(n || 0).toLocaleString('ru-RU');

// ── R: сцена «Агенты за работой» — только настоящее состояние (/api/companies/letters, /api/companies/overview) ──
const coBuddy = (kind, mood, label) => (window.CJAppsHub && CJAppsHub.buddy) ? CJAppsHub.buddy(kind, mood, label) : '';
const CO_ENV = '<svg viewBox="0 0 20 14" aria-hidden="true"><rect x=".8" y=".8" width="18.4" height="12.4" rx="2.4" fill="#F4F1EA"/><path d="m1.6 1.8 8.4 6.4 8.4-6.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const LETTER_ST = { sent: ['Ушло', 'g'], replied: ['Ответили', 'b'], bounced: ['Вернулось', 'r'], failed: ['Не ушло', 'r'], draft: ['В очереди', 'y'] };
const MAIL_HOSTS = /^(gmail|googlemail|yandex|ya|mail|bk|inbox|list|outlook|hotmail|live|yahoo|icloud|proton|protonmail)\./;
const letterDomain = email => { const d = String(email).split('@')[1] || ''; return MAIL_HOSTS.test(d) ? '' : d; };
// в базе вместо названия бывает адрес: показываем сайт компании, а у личной почты — имя ящика
const coName = r => /@/.test(r.company || '') ? (letterDomain(r.company) || r.company.split('@')[0]) : r.company;
const coMins = s => s < 60 ? 'меньше минуты' : `~${Math.round(s / 60)} мин`;

// [настроение, что делает, подробность, работает ли прямо сейчас]
function mailState(m) {
  if (!m) return ['sleep', 'Нет связи', 'Почтальон ждёт приложение', false];
  if (!m.mail_ok) return ['sleep', 'Почта не подключена', 'Без неё письма HR не уходят', false];
  if (m.working === 'prepare') return ['think', 'Пишет письма по резюме', m.done ? `готово в этом заходе: ${m.done}` : 'читает вакансию и резюме', true];
  if (m.working) return ['work', 'Отправляет письма', m.next_in ? `следующее через ${coMins(m.next_in)}` : 'письмо уходит прямо сейчас', true];
  if (!m.started && !m.sending) return ['sleep', 'Рассылка не начата', 'Нажмите «Запустить агента»', false];
  if (!m.agent_on) return ['sleep', m.waiting ? `Ждут запуска: ${m.waiting}` : 'Не запущен', 'Нажмите «Запустить агента»', false];
  if (!m.today.can_send) return ['sleep', 'Отдыхает', m.today.reason || 'продолжит, когда снова можно', false];
  if (m.waiting) return ['idle', `Ждут отправки: ${m.waiting}`, m.auto_send ? 'уйдут сами в течение дня' : 'ждут вас ниже', false];
  return ['sleep', 'Новых компаний нет', 'проверяет базу раз в 5 минут', false];
}
function formState(o) {
  const f = o.flow.forms, wait = (f.need || 0) + (f.check || 0), queue = f.fill || 0;
  if (o.running) return ['work', 'Заполняет анкеты', queue ? `в очереди: ${queue}` : 'последняя в очереди', true];
  if (wait) return ['idle', `Ждут вас: ${wait}`, 'проверьте ответы и отправьте', false];
  const on = o.agents.form;
  if (queue) return ['idle', `В очереди анкет: ${queue}`, on ? 'возьмётся в течение 5 минут' : 'нажмите «Запустить агента»', false];
  return ['sleep', on ? 'Ждёт новых анкет' : 'Не запущен', 'анкеты появятся, когда найдётся форма на сайте', false];
}
const coOn = st => st[3];
const coFresh = m => !!m && !m.started && !m.sending && !m.agent_on; // рассылку ещё ни разу не начинали
const coAgentState = tab => tab === 'form' ? formState(CO.ov) : mailState(CO.mail);
const coJoin = () => CO.tab === 'mail' && !!CO.mail && !CO.mail.mail_ok; // почты нет — вместо сцены подключение

/* Сцена «Маршрут»: слева агент, от него дороги к последним компаниям. Письма летят по дорогам: при входе — к тем,
   кому правда ушли, во время работы — одно за другим. Ответили — синий конверт возвращается к агенту.
   Точки — в процентах сцены: [широкая, узкая]. */
const CO_FROM = [[15, 60], [50, 33]];
const CO_AT = [[[39, 68], [48, 26], [59, 66], [69, 24], [80, 64], [91, 28]], [[17, 57], [50, 61], [83, 57], [17, 81], [50, 85], [83, 81]]];
const coBend = (from, to) => [(from[0] + to[0]) / 2, Math.min(from[1], to[1]) - (Math.abs(to[0] - from[0]) > 8 ? 16 : 0)];
function coWays(n, slim) {
  const f = CO_FROM[slim];
  return `<svg class="co-ways${slim ? ' is-slim' : ''}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${CO_AT[slim].slice(0, n).map((t, i) =>
    `<path style="--i:${i}" d="M${f} Q${coBend(f, t)} ${t}"/>`).join('')}</svg>`;
}
// кого показать: последние, и среди них — кто ответил
function coStops() {
  const by = (a, b) => String(b.at || '').localeCompare(String(a.at || ''));
  const all = ((CO.mail && CO.mail.items) || []).filter(r => r.status !== 'draft' && r.at).sort(by);
  const won = all.filter(r => r.status === 'replied').slice(0, 2), rest = all.filter(r => !won.includes(r)).slice(0, 6 - won.length);
  return [...rest, ...won].sort(by).map(r => ({ id: 's:' + r.email, name: coName(r), domain: r.domain != null ? r.domain : letterDomain(r.email || ''), at: r.at, st: LETTER_ST[r.status][0], tone: r.status === 'sent' ? '' : LETTER_ST[r.status][1] }));
}
// этапы под сценой: [куда вести, число, название, подробность, значок, фильтр журнала]
function coSteps(tab) {
  const m = CO.mail, f = CO.ov.flow.forms;
  if (tab === 'form') return [['forms', f.fill || 0, 'В очереди', 'агент заполнит сам', 'paper'], ['forms', (f.need || 0) + (f.check || 0), 'Ждут вас', 'проверьте и отправьте', 'check'], ['formlog', f.gone || 0, 'Ушли', 'с вашими ответами', 'send']];
  if (!m) return [];
  const c = m.counts;
  return [['write', c.to_write, 'Кому написать', 'письма ещё нет', 'search'], ['draft', c.draft, 'Готово', m.auto_send ? 'уйдут сами' : 'прочитайте и отправьте', 'mail'],
    ['log', c.sent + c.replied + c.bounced, 'Ушло', `сегодня ${m.today.sent} из ${m.today.limit}`, 'send', 'all'], ['log', c.replied, 'Ответили', 'посмотрите ответы', 'chat', 'replied']];
}
const coStar = (tab, st, name) => `<div class="co-star"><div class="co-say"><b>${esc(st[1])}</b><small>${esc(st[2])}</small>${coOn(st) ? '<i class="co-typing" aria-hidden="true"><i></i><i></i><i></i></i>' : ''}</div>
        <div class="co-actor">${coBuddy(tab, st[0], name)}</div></div>`;
function coMapHtml(st, name) {
  const stops = coStops(), ghosts = stops.length ? 0 : 4;
  const at = i => `--x:${CO_AT[0][i][0]}%;--y:${CO_AT[0][i][1]}%;--nx:${CO_AT[1][i][0]}%;--ny:${CO_AT[1][i][1]}%;--i:${i}`;
  return `<div class="co-map">${coWays(stops.length || ghosts, 0)}${coWays(stops.length || ghosts, 1)}
      ${coStar('mail', st, name)}
      ${stops.map((x, i) => `<button type="button" class="co-stop t-${x.tone}" style="${at(i)}" data-co-show="${esc(x.id)}" aria-label="${esc(`${x.name}: ${x.st}, ${fmtWhen(x.at)}. Показать`)}"><span class="co-stop-l">${coLogo(x.name, x.domain, 44)}</span><b>${esc(x.name)}</b><small>${x.tone ? esc(x.st) : esc(fmtWhen(x.at))}</small></button>`).join('')}
      ${[...Array(ghosts)].map((_, i) => `<span class="co-stop is-ghost" style="${at(i)}" aria-hidden="true"><span class="co-stop-l"></span></span>`).join('')}
    </div>`;
}

/* Сцена Планшета: открыт сайт компании, карандаш вписывает ответы в поля. Поля, ответы и шаг — из самой анкеты
   (агент пишет их по ходу), поэтому во время работы окно живое. Анкет ещё нет — показан пример, и он так и подписан. */
const CO_DEMO = { link: '', company: 'Сайт компании', col: 'gone', demo: true, fields: [
  { label: 'Как вас зовут', value: 'Ваше имя' }, { label: 'Почта для связи', value: 'you@mail.com' },
  { label: 'Резюме', value: 'Резюме.pdf', kind: 'file' }, { label: 'Почему хотите к нам', value: 'Ответ из вашего резюме и вакансии' }] };
const CO_SEND = { gone: 'Отправлено', check: 'Проверьте и отправьте', need: 'Нужны вы', fail: 'Не получилось', fill: 'Отправить' };
const coFormBy = (a, b) => String(b.at || '').localeCompare(String(a.at || ''));
const coLive = () => CO.ov && CO.ov.running ? CO.forms.filter(f => f.col === 'fill' && f.at).sort(coFormBy)[0] : null; // какую заполняет сейчас
const coTray = () => { const live = coLive(); return CO.forms.slice().sort((a, b) => (b === live) - (a === live) || coFormBy(a, b)).slice(0, 5); };
const coShown = () => coLive() || CO.forms.find(f => f.link === CO.form) || coTray()[0] || CO_DEMO;
const coFields = f => f.fields && f.fields.length ? f.fields : Object.entries(f.answers || {}).map(([label, v]) => ({ label, value: Array.isArray(v) ? v.join(', ') : String(v) }));
// в окно входит четыре поля: заполненные, а если агент на чём-то застрял — и это поле
function coFieldsIn(f) {
  const all = coFields(f), miss = f.col === 'need' ? all.filter(x => !x.value && x.required !== false).slice(0, 1) : [];
  const rest = all.filter(x => !miss.includes(x) && (x.value || f.col === 'fill')).slice(0, 4 - miss.length);
  return all.filter(x => miss.includes(x) || rest.includes(x));
}
function coSiteHtml(f) {
  const all = coFields(f), rows = coFieldsIn(f), live = f === coLive(), done = all.filter(x => x.value).length;
  const row = x => {
    const kind = x.kind === 'file' ? 'file' : (x.options && x.options.length) ? 'pick' : 'text';
    return `<div class="co-f k-${kind}${x.value ? ' is-ok' : f.col === 'need' ? ' is-miss' : ''}"><small>${esc(x.label)}</small><span class="co-f-v">${kind === 'file' && x.value ? ic('doc', 14) : ''}<em>${esc(x.value || (f.col === 'need' ? 'здесь нужен ваш ответ' : ''))}</em></span></div>`;
  };
  const blank = '<div class="co-f is-wait"><small></small><span class="co-f-v"><em></em></span></div>';
  return `<div class="co-site s-${f.col}${live ? ' is-live' : ''}" data-done="${done}" data-link="${esc(f.link)}">
    <div class="co-site-b"><span aria-hidden="true"><i></i><i></i><i></i></span><b>${f.demo ? '' : coLogo(f.company, domainOf(f.link), 16)}${esc(f.demo ? f.company : domainOf(f.link) || f.company)}</b>${f.demo ? '<u>пример</u>' : ''}</div>
    <div class="co-site-f">${rows.map(row).join('') || blank.repeat(4)}</div>
    <div class="co-site-e">${f.demo ? '<small>Так Планшет заполняет анкеты</small>' : live ? `<small>${esc(f.note || 'Открываю форму')}</small>`
      : all.length ? `<button type="button" class="lnk" data-co-show="${esc('f:' + f.link)}">Все ответы: ${done} из ${all.length}</button>` : `<small>${esc(f.note || '')}</small>`}
      <span class="co-send">${f.col === 'gone' ? ic('check', 14) : ''}<span>${CO_SEND[f.col]}</span></span></div>
  </div>`;
}
const CO_PENCIL = '<svg viewBox="0 0 30 30" aria-hidden="true"><path d="M3 27l2.2-7.6 5.4 5.4z" fill="#F3D9B1"/><path d="M3 27l1-3.4 2.4 2.4z" fill="#1B1712"/><path d="M5.2 19.4 20.4 4.2l5.4 5.4-15.2 15.2z" fill="#FFC861"/><path d="M7.9 22.1 23.1 6.9" stroke="#D79A2B" stroke-width="1.3"/><path d="m20.4 4.2 1.5-1.5a2.6 2.6 0 0 1 3.7 0l1.7 1.7a2.6 2.6 0 0 1 0 3.7l-1.5 1.5z" fill="#F2807A"/></svg>';
function coDeskHtml(st, name) {
  const shown = coShown(), tray = coTray();
  return `<div class="co-desk${tray.length ? '' : ' is-demo'}">${coStar('form', st, name)}${coSiteHtml(shown)}
      ${tray.length ? `<div class="co-tray" role="group" aria-label="Сайты с анкетами">${tray.map((f, i) => { const r = coFormRow(f); return `<button type="button" class="co-tr t-${CO_STATES[f.col][1]}${f === shown ? ' is-on' : ''}" style="--i:${i}" data-co-form="${esc(f.link)}" aria-pressed="${f === shown}">${coLogo(r.company, r.domain, 30)}<span><b>${esc(r.company)}</b><small>${esc(f === coLive() ? 'Заполняет' : coFormName(f.col))}</small></span></button>`; }).join('')}</div>` : ''}
      <i class="co-pen" aria-hidden="true">${CO_PENCIL}</i></div>`;
}
function coScene(tab) {
  const st = coAgentState(tab), on = coOn(st), name = tab === 'form' ? 'Планшет' : 'Почтальон', steps = coSteps(tab);
  return `<section class="co-scene a-${tab}${on ? ' is-on' : ''}" aria-label="${name}: что отправлено">
    ${tab === 'form' ? coDeskHtml(st, name) : coMapHtml(st, name)}
    <div class="co-line" style="--n:${steps.length}">${steps.map(([go, n, title, sub, icon, lf], i) => `<button type="button" class="co-step${n ? '' : ' is-zero'}" style="--i:${i}" data-co-go="st-${go}"${lf ? ` data-co-lf="${lf}"` : ''} ${n ? '' : 'disabled'}><i class="co-step-i" aria-hidden="true">${ic(icon, 15)}</i><span><b class="mono">${coNum(n)}</b>${title}<small>${esc(sub)}</small></span></button>`).join('')}</div>
  </section>`;
}
/* Карандаш снимается с уха Планшета, вписывает ответы по одному, жмёт «Отправить» и возвращается.
   from — с какого поля писать (во время работы дописываем только новое). Разметка уже в конечном виде:
   оборвали на середине — ничего не потеряно. */
let coPenRun = 0;
async function coWrite(from = 0) {
  const desk = $('.co-desk'), site = desk && desk.querySelector('.co-site'), pen = desk && desk.querySelector('.co-pen'), who = desk && desk.querySelector('.co-actor .kase');
  if (REDUCE || !site || !who) return;
  const run = ++coPenRun, rows = [...site.querySelectorAll('.co-f.is-ok')].slice(from), sent = site.matches('.s-gone'), mood = who.dataset.mood;
  if (!rows.length) return;
  const texts = rows.map(r => r.querySelector('em').textContent);
  const rel = (el, x, y) => { const a = el.getBoundingClientRect(), d = desk.getBoundingClientRect(); return [a.left - d.left + a.width * x, a.top - d.top + a.height * y]; };
  let at = rel(who, .86, .55);
  const put = (x, y, r = 0) => { at = [x, y]; pen.style.transform = `translate(${x}px, ${y - 28}px) rotate(${r}deg)`; };
  const ok = () => run === coPenRun && desk.isConnected;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const go = async (to, ms = 340) => {
    const [x, y] = at, up = Math.min(y, to[1]) - 24;
    const a = pen.animate([{ transform: `translate(${x}px, ${y - 28}px)` }, { transform: `translate(${(x + to[0]) / 2}px, ${up - 28}px) rotate(-14deg)`, offset: .5 }, { transform: `translate(${to[0]}px, ${to[1] - 28}px)` }], { duration: ms, easing: 'cubic-bezier(.4, 0, .3, 1)' });
    put(...to); await a.finished.catch(() => {});
  };
  site.classList.add('is-writing'); who.dataset.mood = 'work'; desk.classList.add('is-pen');
  rows.forEach(r => { r.classList.remove('is-ok'); r.querySelector('em').textContent = ''; });
  put(...at);
  try {
    for (const [i, r] of rows.entries()) {
      const v = r.querySelector('.co-f-v'), em = r.querySelector('em'), text = texts[i];
      r.classList.add('is-now');
      await go(rel(v, 0, .72).map((n, k) => k ? n : n + 12), i ? 280 : 620);
      if (!ok()) return;
      if (r.matches('.k-file, .k-pick')) { em.textContent = text; r.classList.add('is-drop'); await wait(380); }
      else {
        const ms = Math.min(900, Math.max(320, text.length * 34)), t0 = performance.now(), base = rel(v, 0, .72), max = v.clientWidth - 14;
        for (let k = 0; k < 1;) { // пишем по буквам, карандаш идёт за текстом
          await wait(28); if (!ok()) return;
          k = Math.min(1, (performance.now() - t0) / ms);
          em.textContent = text.slice(0, Math.ceil(text.length * k));
          put(base[0] + Math.min(max, 12 + em.offsetWidth), base[1] + Math.sin(k * 40) * 2.2, Math.sin(k * 40) * 5);
        }
      }
      r.classList.remove('is-now'); r.classList.add('is-ok');
    }
    const miss = site.querySelector('.is-miss');
    if (miss) { await go(rel(miss.querySelector('.co-f-v'), 0, .72).map((n, k) => k ? n : n + 12)); if (!ok()) return; miss.classList.add('is-ask'); await wait(500); }
    else if (sent) {
      await go(rel(site.querySelector('.co-send'), .5, .7), 420); if (!ok()) return;
      site.classList.add('is-press'); await wait(190);
    }
    if (!ok()) return;
    site.classList.remove('is-writing', 'is-press');
    if (sent) { site.classList.add('is-sent'); who.dataset.mood = 'done'; }
    await go(rel(who, .86, .55), 520);
    if (sent) await wait(700);
  } finally { // свежая разметка или новый запуск сами приведут всё в порядок
    if (run === coPenRun) {
      rows.forEach((r, i) => { r.classList.remove('is-now'); r.classList.add('is-ok'); r.querySelector('em').textContent = texts[i]; });
      site.classList.remove('is-writing', 'is-press'); desk.classList.remove('is-pen'); who.dataset.mood = mood;
    }
  }
}
// конверт по дороге i; back — ответ летит назад к агенту
function coFly(map, i, delay, back) {
  const stop = map.querySelectorAll('.co-stop:not(.is-ghost)')[i];
  if (REDUCE || !stop) return;
  const slim = +getComputedStyle(map).getPropertyValue('--slim') || 0;
  const a = CO_FROM[slim], c = CO_AT[slim][i], b = coBend(a, c), W = map.clientWidth / 100, H = map.clientHeight / 100;
  const el = document.createElement('i');
  el.className = 'co-fly' + (back ? ' is-back' : ''); el.setAttribute('aria-hidden', 'true');
  el.innerHTML = CO_ENV;
  const frames = [...Array(15)].map((_, k) => {
    const t = back ? 1 - k / 14 : k / 14, q = d => (1 - t) ** 2 * a[d] + 2 * t * (1 - t) * b[d] + t * t * c[d];
    return { transform: `translate(${q(0) * W}px, ${q(1) * H}px) translate(-50%, -50%) rotate(${(back ? 1 : -1) * 12 * Math.cos(t * Math.PI)}deg) scale(${.55 + Math.sin(t * Math.PI) * .6})`, opacity: k === 0 || k === 14 ? 0 : 1 };
  });
  map.append(el);
  el.animate(frames, { duration: 950, delay, easing: 'cubic-bezier(.45, .05, .35, 1)', fill: 'both' }).onfinish = () => {
    el.remove();
    const to = back ? map.querySelector('.co-actor') : stop.querySelector('.co-stop-l');
    if (to) to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 340, easing: 'ease-out' });
    if (!back && stop.classList.contains('t-b')) coFly(map, i, 260, true);
  };
}
// вошли или переключили агента: письма разлетаются к тем, кому ушли
function coReplay() {
  if (CO.tab === 'form') { coWrite(); return; }
  const map = $('.co-map'); if (!map || REDUCE) return;
  map.classList.add('is-new');
  setTimeout(() => map.classList.remove('is-new'), 2600);
  map.querySelectorAll('.co-stop:not(.is-ghost)').forEach((_, i) => coFly(map, i, 350 + i * 170));
}
let coBeatN = 0;
setInterval(() => { // агент работает — письма уходят одно за другим
  const map = cur === 'co' && !document.hidden && $('.co-scene.is-on .co-map'), n = map ? map.querySelectorAll('.co-stop:not(.is-ghost)').length : 0;
  if (n) coFly(map, coBeatN++ % n, 0);
}, 1700);
// агент перепрыгивает из своей плашки в шапке на сцену
function coHop() {
  const from = $(`#coTabs [data-co-tab="${CO.tab}"] .kase`), to = $('.co-actor .kase, .co-join-a .kase');
  if (REDUCE || !from || !to) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), dx = a.left + a.width / 2 - b.left - b.width / 2, dy = a.top + a.height / 2 - b.top - b.height / 2, k = a.width / b.width;
  to.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: `translate(${dx * .4}px, ${dy * .75}px) scale(${(1 + k) / 2}) rotate(${dx > 0 ? -12 : 12}deg)`, offset: .45 },
    { transform: 'translate(0, 3px) scale(1.08, .9)', offset: .86 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3, .7, .4, 1)' });
}
// шапка: оба агента рядом, как Кейс в «Общении»; кнопка запуска одна и всегда справа
function coTabs() {
  return ['mail', 'form'].map(k => {
    const [mood, line, , on] = coAgentState(k), sel = CO.tab === k;
    return `<button type="button" class="ah-now co-chip a-${k}${sel ? ' is-sel' : ''}${on ? ' is-live' : ''}" role="tab" aria-selected="${sel}" data-co-tab="${k}">${coBuddy(k, mood)}<span><b>${k === 'form' ? 'Планшет' : 'Почтальон'}</b><small>${esc(line)}</small></span></button>`;
  }).join('');
}
function coRun() {
  const k = CO.tab, on = k === 'form' ? CO.ov.agents.form : !!(CO.mail && CO.mail.agent_on);
  if (k === 'mail' && !CO.mail) return '';
  if (coJoin()) return `<button type="button" class="ah-btn primary" data-act="mail">${ic('mail', 14)}<span>Подключить почту</span></button>`;
  const act = k === 'mail' && coFresh(CO.mail) ? 'data-act="co-start"' : `data-act="agent-run" data-agent="${k}" data-on="${on ? '' : 1}"`;
  return `<button type="button" class="ah-btn ${on ? 'outline' : 'primary'}" ${act}>${ic(on ? 'stop' : 'play', 14)}<span>${on ? 'Остановить агента' : 'Запустить агента'}</span></button>`;
}
/* Почты ещё нет: слева Почтальон с сумкой и закрытый ящик Gmail, справа готовые шаги подключения (mail-login.js). */
function coJoinHtml() {
  const n = CO.mail.counts.to_write;
  return `<section class="co-join" data-step="${MAIL.step}">
    <div class="co-join-l"><div class="co-join-s" aria-hidden="true"><span class="co-join-a">${coBuddy('mail', 'idle')}</span>
        <span class="co-join-w">${[0, 1, 2].map(i => `<i style="--i:${i}">${CO_ENV}</i>`).join('')}</span><span class="co-join-g">${mailIc.gm}<i class="co-join-k">${ic('lock', 13)}</i></span></div>
      <h2>Войдите в Gmail, и письма пойдут</h2>
      <p>${n ? `${plural(n, 'компания ждёт', 'компании ждут', 'компаний ждут')} письма. ` : ''}Почтальон пишет HR с вашего адреса и следит, кто ответил.</p></div>
    <div id="mlBody" class="ml co-join-r">${mailStepper() + mailBody()}</div></section>`;
}
/* «Нужны вы»: значки с числами — только то, что правда ждёт человека. Пусто — спокойная строка. */
function coNeed(o, m, tab) {
  const formTab = tab === 'form';
  const f = o.flow.forms;
  const tiles = [];
  if (formTab) {
    tiles.push(...o.ready.filter(r => !r.ok && r.key !== 'search' && r.key !== 'mail').map(r => [r.key === 'resume' ? 'doc' : 'paper', r.label, r.note, `data-co-fix="${r.key}"`, '!', 'r']));
    if (f.need) tiles.push(['paper', 'Анкеты ждут вас', 'форма просит то, что знаете только вы', 'data-co-go="st-forms"', f.need, 'r']);
    if (f.check) tiles.push(['paper', 'Проверьте анкеты', 'заполнены — посмотрите и отправьте', 'data-co-go="st-forms"', f.check, 'y']);
  } else {
    if (m && m.waiting && !m.auto_send) tiles.push(['mail', 'Письма ждут вас', 'прочитайте и отправьте', 'data-co-go="st-draft"', m.waiting, 'y']);
  }
  if (!tiles.length) return '';
  return `<section class="co-need"><div class="co-sec-h"><b>Нужны вы</b><small>${plural(tiles.length, 'дело', 'дела', 'дел')}</small></div><div class="co-need-row">${tiles.map((x, i) =>
    `<button type="button" class="co-nt t-${x[5]}" ${x[3]} style="--i:${i}"><span class="co-nt-i">${ic(x[0], 18)}<b class="mono">${x[4]}</b></span><span class="co-nt-t"><b>${esc(x[1])}</b><small>${esc(x[2])}</small></span></button>`).join('')}</div></section>`;
}
/* «Почта»: вход и проверка ответов. Без проверки «ответили» навсегда ноль — поэтому она здесь, на виду. */
function coMailCard(o) {
  const r = o.ready.find(x => x.key === 'mail'), rp = o.replies || {};
  if (!r || !r.ok) return '';
  const st = rp.running ? '<span class="co-st b"><i class="co-dot"></i>Проверяю ящик…</span>'
    : rp.error ? `<span class="co-st r">${esc(rp.error.title || 'Проверка не удалась')}</span>`
    : rp.last_run ? `<span class="co-st g">ответы проверены ${esc(fmtWhen(rp.last_run))}</span>` : '<span class="co-st y">ответы ещё не проверялись</span>';
  return `<section class="co-mail"><span class="co-mail-i">${ic('mail', 20)}</span><span class="grow"><b>${esc(r.note)}</b><small>отправка и входящие · только чтение ящика</small></span>${st}
    <span class="co-mail-act"><button type="button" class="co-sw" role="switch" aria-checked="${!!rp.enabled}" data-co-hourly><i></i>раз в час</button>
    <button type="button" class="pill" data-co-check ${rp.running ? 'disabled' : ''}>${ic('refresh', 13)} Проверить сейчас</button><button type="button" class="lnk" data-act="mail">Сменить</button></span></section>`;
}
/* Письма и анкеты. Сверху — только то, что ждёт решения (кому написать, что готово к отправке, анкеты на сайтах);
   ниже — журнал «Что ушло» по дням: день свёрнут в одну строку, строка раскрывается на месте — видно, что именно
   ушло: текст письма или ответы, которые агент вписал в анкету. Анкеты из чатов hh ведёт «Общение» — их здесь нет. */
const coDayName = iso => iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : 'без даты';
const CO_STAGES = { write: ['Кому написать', 'search', 'письма ещё нет'], draft: ['Готово к отправке', 'send', ''] };
function coLetterRows(stage) {
  const m = CO.mail;
  if (stage === 'write') return (m.to_write || []).map(t => ({ id: 'w:' + t.key, key: t.key, email: t.email, company: t.company, sub: t.email, tag: ['новая', 'b'] }));
  return m.items.filter(r => r.status === 'draft').map(r => ({ ...r, id: 'd:' + r.code, sub: r.subject || r.email, tag: ['черновик', 'y'] }));
}
// строка: галочка (если можно выбрать), шапка-кнопка, раскрытое содержимое — строится, только когда строка открыта
function coRow(r, body, pick) {
  const open = CO.open.has(r.id);
  return `<div class="co-row${open ? ' is-open' : ''}${CO.sel.has(r.id) ? ' is-sel' : ''}${pick ? '' : ' no-pick'}">
    ${pick ? `<input type="checkbox" class="co-pick" data-co-sel="${esc(r.id)}" ${CO.sel.has(r.id) ? 'checked' : ''} aria-label="Выбрать ${esc(r.company)}">` : ''}
    <button type="button" class="co-row-h" data-co-open="${esc(r.id)}" aria-expanded="${open}">${coLogo(r.company, r.domain != null ? r.domain : letterDomain(r.email || ''), 32)}
      <span class="grow"><b>${esc(r.company)}</b><small>${esc(r.sub)}</small></span>${r.time ? `<time class="mono">${esc(r.time)}</time>` : ''}${r.tag ? `<span class="co-st ${r.tag[1]}">${esc(r.tag[0])}</span>` : ''}<i class="co-chev" aria-hidden="true">›</i></button>
    ${open ? `<div class="co-row-b">${body()}</div>` : ''}</div>`;
}
function coStageHtml(stage) {
  const rows = coLetterRows(stage), m = CO.mail;
  if (!rows.length) return '';
  const [title, icon, sub0] = CO_STAGES[stage];
  const sub = stage === 'draft' ? (m.auto_send ? 'уйдут сами в пределах дневного лимита' : 'ждут вас: прочитайте и отправьте') : sub0;
  const shown = rows.slice(0, CO.show[stage] || 8), sel = rows.filter(r => CO.sel.has(r.id)).length, all = shown.every(r => CO.sel.has(r.id));
  const body = r => stage === 'write' ? '<p class="t2">Письмо появится в «Готово к отправке», где его можно поправить.</p>'
    : `<b class="co-subj">${esc(r.subject || '')}</b><textarea class="field co-edit" rows="7" data-co-code="${esc(r.code)}" aria-label="Текст письма ${esc(r.company)}">${esc(r.text)}</textarea><small class="t3">кому: ${esc(r.email)} · правка сохраняется сама</small>`;
  return `<section class="co-stg" id="st-${stage}"><div class="co-stg-h">${ic(icon, 16)}<b>${title}</b><span class="mono">${coNum(stage === 'write' ? m.counts.to_write : rows.length)}</span><small>${esc(sub)}</small></div>
    ${shown.map(r => coRow(r, () => body(r), true)).join('')}
    ${rows.length > shown.length ? `<button type="button" class="lnk c co-more" data-co-more="${stage}">Показать ещё ${coNum(Math.min(20, rows.length - shown.length))}</button>` : ''}
    <div class="co-stg-f"><label class="co-all"><input type="checkbox" data-co-all="${stage}" ${all ? 'checked' : ''}> ${sel ? 'Выбрано: ' + sel : 'Выбрать видимые'}</label><span class="grow"></span>
      ${(stage === 'write' ? [['skip', 'Пропустить', ''], ['write', 'Написать выбранным', 'red']] : [['unsend', 'Не отправлять', ''], ['send', 'Отправить выбранные', 'red']])
        .map(([a, label, cls]) => `<button type="button" class="btn sm ${cls}" data-co-do="${stage}:${a}" ${sel ? '' : 'disabled'}>${label}${sel ? ' · ' + sel : ''}</button>`).join('')}</div></section>`;
}
// что агент вписал в анкету — вопрос и ответ
function coAnswers(f) {
  const a = Object.entries(f.answers || {});
  return a.length ? `<dl class="co-ans">${a.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(Array.isArray(v) ? v.join(', ') : String(v))}</dd>`).join('')}</dl>`
    : '<p class="t3">Агент ещё не заполнял эту анкету.</p>';
}
const coFormRow = f => ({ ...f, id: 'f:' + f.link, company: f.company || domainOf(f.link) || 'Анкета', domain: domainOf(f.link), sub: 'Анкета · ' + (f.title || domainOf(f.link)) });
const coFormName = k => k === 'fill' && !(CO.ov && CO.ov.running) ? 'В очереди' : CO_STATES[k][0]; // агент не запущен — анкеты просто ждут
function coFormsStage() {
  if (CO.err) return `<section class="co-stg" id="st-forms">${hint(esc(CO.err))}</section>`;
  const list = CO.forms.filter(f => f.col !== 'gone').sort((a, b) => CO_STATES[a.col][2] - CO_STATES[b.col][2] || String(b.at).localeCompare(String(a.at)));
  if (!list.length) return '';
  const body = f => `${f.note ? `<small class="t2">${esc(f.note)}</small>` : ''}${coAnswers(f)}<div class="co-form-act">
    ${['check', 'need', 'fail'].includes(f.col) ? `<button type="button" class="pill" data-act="form-open" data-l="${esc(f.link)}">${f.col === 'check' ? 'Открыть и отправить' : 'Открыть анкету'}</button>` : ''}
    <a class="lnk" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">Страница анкеты ↗</a></div>`;
  return `<section class="co-stg" id="st-forms"><div class="co-stg-h">${ic('paper', 16)}<b>Анкеты на сайтах</b><span class="mono">${list.length}</span></div>
    ${list.map(f => coRow({ ...coFormRow(f), time: fmtWhen(f.at), tag: [coFormName(f.col), CO_STATES[f.col][1]] }, () => body(f), false)).join('')}</section>`;
}
// журнал «Что ушло»: только письма — ушли, ответили, вернулись
function coLogRows() {
  return CO.mail.items.filter(r => r.status !== 'draft').map(r => ({ ...r, kind: 'mail', id: 's:' + r.email, sub: 'Письмо · ' + (r.subject || r.email), f: r.status === 'sent' ? 'sent' : r.status === 'replied' ? 'replied' : 'bad',
    tag: r.status === 'sent' ? (r.follow_up ? ['напоминание готово', 'y'] : null) : LETTER_ST[r.status] }));
}
function coLogBody(r) {
  const bad = r.status === 'bounced' || r.status === 'failed';
  return `<small class="t2">кому: ${esc(r.email)}${r.reason ? ' · ' + esc(r.reason) : ''}</small>${r.subject ? `<b class="co-subj">${esc(r.subject)}</b>` : ''}<p>${esc(r.text) || 'Текст письма не сохранился.'}</p>
    <div class="co-form-act">${r.status === 'replied' ? `<a class="pill" href="https://mail.google.com/mail/u/0/#search/from%3A${encodeURIComponent(r.email)}" target="_blank" rel="noopener noreferrer">Открыть ответ в Gmail ↗</a>` : ''}
    ${r.follow_up ? `<button type="button" class="pill" data-co-remind="${esc(r.follow_up)}">Отправить напоминание</button>` : ''}
    ${bad && r.key ? `<button type="button" class="lnk danger" data-co-mute="${esc(r.key)}">Больше не писать этой компании</button>` : ''}</div>`;
}
const CO_LF = [['all', 'Все'], ['replied', 'Ответили'], ['bad', 'Вернулись и не ушли']];
function coLogHtml() {
  const all = coLogRows(), rows = CO.lf === 'all' ? all : all.filter(r => r.f === CO.lf), m = CO.mail;
  const days = [];
  for (const r of rows) { const d = coDayName(r.at), last = days[days.length - 1]; if (last && last.d === d) last.rows.push(r); else days.push({ d, rows: [r] }); }
  if (!CO.days) CO.days = new Set(days.length ? [days[0].d] : []); // открыт только последний день
  const shown = days.slice(0, CO.dayLim), loaded = m.items.filter(r => r.status === 'sent').length;
  const more = days.length > shown.length || loaded < m.counts.sent;
  const c = m.counts;
  const total = { all: c.sent + c.replied + c.bounced + c.failed, replied: c.replied, bad: c.bounced + c.failed };
  const chips = CO_LF.map(([k, label]) => [k, label, total[k]]).filter(x => x[0] === 'all' || x[2] || x[0] === CO.lf);
  const day = ({ d, rows: list }) => {
    const open = CO.days.has(d), n = k => list.filter(r => r.f === k).length, mails = list.length;
    const lim = CO.dmore[d] || 20;
    const sum = mails ? plural(mails, 'письмо', 'письма', 'писем') : '';
    const tags = (n('replied') ? `<span class="co-st b">ответили ${n('replied')}</span>` : '') + (n('bad') ? `<span class="co-st r">вернулось ${n('bad')}</span>` : '');
    return `<div class="co-day${open ? ' is-open' : ''}"><button type="button" class="co-day-h" data-co-day="${esc(d)}" aria-expanded="${open}"><b>${esc(d)}</b><span class="grow">${sum}</span>${tags}<i class="co-chev" aria-hidden="true">›</i></button>
      ${open ? list.slice(0, lim).map(r => coRow({ ...r, time: r.at ? new Date(r.at).toTimeString().slice(0, 5) : '' }, () => coLogBody(r), false)).join('')
        + (list.length > lim ? `<button type="button" class="lnk c co-more" data-co-dmore="${esc(d)}">Ещё ${coNum(Math.min(40, list.length - lim))} за этот день</button>` : '') : ''}</div>`;
  };
  return `<section class="co-stg" id="st-log"><div class="co-stg-h">${ic('clock', 16)}<b>Что ушло</b><span class="mono">${coNum(total.all)}</span></div>
    <div class="co-lf" role="group" aria-label="Что показать">${chips.map(([k, label, c]) => `<button type="button" class="co-lf-b${CO.lf === k ? ' on' : ''}" data-co-lf="${k}" aria-pressed="${CO.lf === k}">${label} <span class="mono">${coNum(c)}</span></button>`).join('')}</div>
    ${shown.length ? shown.map(day).join('') : '<p class="co-stg-e">Пока ничего не ушло.</p>'}
    ${more ? '<button type="button" class="lnk c co-more" data-co-more="log">Показать дни раньше</button>' : ''}</section>`;
}
// история Планшета: только ушедшие анкеты, со своими ответами и ссылкой
function coFormLogHtml() {
  const rows = CO.forms.filter(f => f.col === 'gone').map(f => ({ ...coFormRow(f), time: fmtWhen(f.at), at: f.at || '', tag: ['анкета ушла', 'g'] }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const body = r => `${coAnswers(r)}<div class="co-form-act"><a class="lnk" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Страница анкеты ↗</a></div>`;
  return `<section class="co-stg" id="st-formlog"><div class="co-stg-h">${ic('clock', 16)}<b>Ушли анкеты</b><span class="mono">${coNum(rows.length)}</span></div>
    ${rows.length ? rows.map(r => coRow(r, () => body(r), false)).join('') : '<p class="co-stg-e">Пока ни одной анкеты не ушло.</p>'}</section>`;
}
const coMailLettersHtml = () => CO.mail ? coStageHtml('write') + coStageHtml('draft') + coLogHtml() : hint('Нет связи с приложением.');
const coFormsLettersHtml = () => coFormsStage() + coFormLogHtml();
const CO_PART = { write: () => coStageHtml('write'), draft: () => coStageHtml('draft'), log: coLogHtml, forms: coFormsStage, formlog: coFormLogHtml };
// одна часть — на месте: прокрутка не прыгает, раскрытые строки и галочки остаются
function coRepart(k) {
  const el = $('#st-' + k), fn = CO_PART[k];
  const html = CO.ov && CO.mail && fn ? fn() : '';
  if (!el || !html) return coRepaint();
  el.outerHTML = html;
  const box = $('#coLetters'); if (box) box.dataset.sig = CO.tab === 'form' ? coFormsLettersHtml() : coMailLettersHtml();
}
const coRepaint = () => { const box = $('#coLetters'); if (box) { const html = CO.tab === 'form' ? coFormsLettersHtml() : coMailLettersHtml(); box.innerHTML = html; box.dataset.sig = html; } };
async function coLoad() {
  const [o, f, m] = await Promise.all([
    fetch('/api/companies/overview').then(r => r.ok ? r.json() : Promise.reject(new Error('Сервер не ответил'))),
    formsApi().catch(e => ({ err: e.message })),
    fetch('/api/companies/letters?sent=' + CO.sent).then(r => r.ok ? r.json() : null).catch(() => null)]);
  CO.ov = o; CO.mail = m;
  if (f.err) { CO.err = f.err; return; }
  CO.err = '';
  CO.forms = f.items.filter(x => x.source !== 'chat').map(x => ({ ...x, col: x.state === 'queued' ? 'fill' : CO_STATES[x.state] ? x.state : 'fail' }));
}
// показать письмо или анкету в списках ниже: раскрыть день и строку
function coShow(id) {
  if (id[0] === 's') {
    const rows = coLogRows(), r = rows.find(x => x.id === id); if (!r) return;
    const d = coDayName(r.at), days = [...new Set(rows.map(x => coDayName(x.at)))];
    CO.lf = 'all'; CO.days = (CO.days || new Set()).add(d);
    CO.dayLim = Math.max(CO.dayLim, days.indexOf(d) + 1); CO.dmore[d] = Math.max(CO.dmore[d] || 20, rows.filter(x => coDayName(x.at) === d).length);
  }
  CO.open.add(id); coRepaint();
  const row = $(`#coLetters [data-co-open="${CSS.escape(id)}"]`);
  if (row) { row.focus({ preventScroll: true }); row.closest('.co-row').scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'center' }); }
}
const coSig = html => html.replace(/\bbud\w?\d+/g, ''); // у каждого рисунка персонажа свой номер — на «изменилось» он не влияет
function coHead(force) {
  const put = (id, html) => {
    const box = $('#' + id); if (!box || (!force && box.dataset.sig === coSig(html))) return;
    const had = box.contains(document.activeElement);
    box.innerHTML = html; box.dataset.sig = coSig(html);
    if (had) (box.querySelector('[aria-selected="true"]') || box.firstElementChild)?.focus();
  };
  put('coTabs', coTabs()); put('coRun', coRun());
}
function coTabBody() {
  const o = CO.ov, m = CO.mail, form = CO.tab === 'form';
  if (coJoin()) return coJoinHtml() + `<div id="coLetters">${m.items.length ? coLogHtml() : ''}</div>`;
  return `<div id="coScene">${coScene(CO.tab)}</div><div id="coNeed">${coNeed(o, m, CO.tab)}</div>${form ? '' : `<div id="coMail">${coMailCard(o)}</div>`}<div id="coLetters">${form ? coFormsLettersHtml() : coMailLettersHtml()}</div>`;
}
function coPaint(first) {
  const b = $('#coBody'); if (!b) return;
  if (!CO.ov) { b.innerHTML = hint('Нет связи с приложением. Запустите CrossJob и откройте раздел снова.'); return; }
  coHead(true);
  b.innerHTML = `<div class="co${first ? ' co-in' : ''}">${coTabBody()}</div>`;
  const sc = $('#coScene'); if (sc) sc.dataset.sig = coSig(coScene(CO.tab));
  if (!first) return;
  coReplay();
  setTimeout(() => { const c = $('#coBody .co'); if (c) c.classList.remove('co-in'); }, 1200); // вход — один раз
}
// обновить на месте: каждый блок — только если в нём правда что-то поменялось; пока вы правите письмо — не трогаем
function coRefresh() {
  if (!CO.ov || !$('#coBody .co')) return coPaint(false);
  if (coJoin() !== !!$('.co-join')) return coPaint(false); // почту подключили или отключили
  coHead(false);
  if (coJoin()) return;
  const put = (id, html) => { const box = $('#' + id), sig = coSig(html); if (box && box.dataset.sig !== sig && !(box.contains(document.activeElement) && id !== 'coScene')) { box.innerHTML = html; box.dataset.sig = sig; return true; } };
  const stop = () => ($('#coScene .co-stop') || { dataset: {} }).dataset.coShow, site = () => ($('.co-site') || { dataset: {} }).dataset, was = stop(), old = { ...site() };
  if (put('coScene', coScene(CO.tab))) {
    if (CO.tab === 'mail') { if (stop() !== was) coFly($('.co-map'), 0, 0); } // ушло новое письмо
    else if (site().link !== old.link) coWrite();
    else if (+site().done > +old.done) coWrite(Math.min(+old.done, 4)); // агент вписал новые ответы
  }
  put('coNeed', coNeed(CO.ov, CO.mail, CO.tab));
  if (CO.tab === 'form') put('coLetters', coFormsLettersHtml());
  else { put('coMail', coMailCard(CO.ov)); put('coLetters', coMailLettersHtml()); }
}
/* «Компании» — своя вкладка, как «Общение»: не шторка поверх, поэтому переключение вкладок ничего не ломает.
   Вернулись на вкладку — сразу видно прошлое, а свежее подтягивается тихо. */
let coPoll = 0;
async function openCompanies() {
  const s = $('#co'); if (!s) return;
  if (!$('#coBody')) s.innerHTML = `<div class="wrap co-wrap"><header class="co-top"><h1>Компании</h1><div id="coTabs" class="co-chips" role="tablist" aria-label="Агенты компаний"></div><div id="coRun"></div></header><div id="coBody">${spinner('Смотрю, что делают агенты…')}</div></div>`;
  const first = !CO.ov;
  CO.sel = new Set();
  if (!first) coPaint(false);
  try { await coLoad(); } catch { /* нет связи — покажем, что есть */ }
  if (cur !== 'co') return; // ушли, пока грузилось
  first ? coPaint(true) : coRefresh();
  clearInterval(coPoll);
  // агент работает — раз в 4 с, тихо — раз в ~30 с; ушли с вкладки — опрос стоп
  let tick = 0;
  coPoll = setInterval(async () => {
    if (cur !== 'co') return clearInterval(coPoll);
    const busy = CO.ov && (CO.ov.running || (CO.ov.replies && CO.ov.replies.running) || (CO.mail && CO.mail.working));
    if (!busy && ++tick % 8) return;
    try { await coLoad(); } catch { return; }
    if (cur === 'co') coRefresh();
  }, 4000);
}
// действие над выбранными в этапе: по одному, с отчётом; упёрлись в лимит или ошибку — стоп
async function coBulk(stage, act, btn) {
  const rows = coLetterRows(stage).filter(r => CO.sel.has(r.id));
  if (!rows.length) return;
  const n = plural(rows.length, 'компании', 'компаниям', 'компаниям');
  const ask = { write: `Почтальон напишет письма ${n} по вашему резюме. Они появятся в «Готово к отправке» и без вас не уйдут.`, skip: `Пропустить ${n}? Агент не будет им писать.`,
    send: `Отправить ${plural(rows.length, 'письмо', 'письма', 'писем')} с вашей почты? Это настоящая отправка HR.`, unsend: `Убрать ${plural(rows.length, 'черновик', 'черновика', 'черновиков')}? Эти компании выпадут из рассылки.` }[act];
  if (!confirm(ask)) return;
  btn.disabled = true;
  let ok = 0;
  try {
    if (act === 'write') { const c = await tgApi('campaigns', { keys: rows.map(r => r.key) }); await tgApi('campaigns/' + encodeURIComponent(c.id) + '/prepare', {}); ok = rows.length; toast('Письма появятся в «Готово к отправке»'); }
    else if (act === 'skip') { await tgApi('contacts/bulk', { keys: rows.map(r => r.key), action: 'skip' }); ok = rows.length; toast(`Агент больше не напишет: ${ok}`); }
    else {
      for (const r of rows) {
        const ta = $(`#coLetters [data-co-code="${CSS.escape(r.code || '')}"]`);
        if (act === 'send') await tgApi('hr-drafts/' + encodeURIComponent(r.code) + '/send', { text: ta ? ta.value : '' });
        else await tgApi('hr-drafts/' + encodeURIComponent(r.code) + '/skip', {});
        ok++;
      }
      toast((act === 'send' ? 'Ушло писем: ' : 'Убрано черновиков: ') + ok);
    }
  } catch (err) { toast((ok ? `Готово ${ok} из ${rows.length}. ` : '') + err.message); }
  rows.forEach(r => CO.sel.delete(r.id));
  try { await coLoad(); } catch { /* покажем, что есть */ }
  coRefresh(); coRepaint();
}
document.addEventListener('change', e => {
  const t = e.target; if (!t.closest || !t.closest('#coLetters')) return;
  const stg = t.closest('.co-stg'), stage = stg && stg.id.slice(3);
  if (t.dataset.coSel) t.checked ? CO.sel.add(t.dataset.coSel) : CO.sel.delete(t.dataset.coSel);
  else if (t.dataset.coAll) coLetterRows(t.dataset.coAll).slice(0, CO.show[t.dataset.coAll] || 8).forEach(r => t.checked ? CO.sel.add(r.id) : CO.sel.delete(r.id));
  else return;
  coRepart(stage);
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
  const t = e.target.closest && e.target.closest('[data-co-fix],[data-co-mute],[data-co-open],[data-co-go],[data-co-lf],[data-co-day],[data-co-do],[data-co-more],[data-co-dmore],[data-co-remind],[data-co-check],[data-co-hourly],[data-co-tab],[data-co-show],[data-co-form]');
  if (!t || !$('#coBody') || !t.closest('#co')) return;
  const part = () => (t.closest('.co-stg') || { id: 'st-log' }).id.slice(3);
  if (t.dataset.coTab) { const tab = t.dataset.coTab === 'form' ? 'form' : 'mail'; if (tab === CO.tab) return; CO.tab = tab; try { localStorage.setItem('cj.co.tab', tab); } catch (err) { /* ignore */ } CO.sel = new Set(); coPaint(false); coHop(); coReplay(); $('#coTabs [aria-selected="true"]').focus(); return; }
  if (t.dataset.coForm) { // другой сайт в окно
    CO.form = t.dataset.coForm; const box = $('#coScene'), html = coScene('form');
    box.innerHTML = html; box.dataset.sig = coSig(html); $('.co-tr.is-on')?.focus({ preventScroll: true }); coWrite(); return;
  }
  if (t.dataset.coShow) { coShow(t.dataset.coShow); return; }
  if (t.dataset.coOpen) { const id = t.dataset.coOpen; CO.open.has(id) ? CO.open.delete(id) : CO.open.add(id); coRepart(part()); return; }
  if (t.dataset.coDay) { const d = t.dataset.coDay; CO.days.has(d) ? CO.days.delete(d) : CO.days.add(d); coRepart('log'); return; }
  if (t.dataset.coLf) { CO.lf = t.dataset.coLf; CO.days = null; coRepart('log'); }
  if (t.dataset.coGo) { const el = $('#' + t.dataset.coGo); if (el) el.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'start' }); return; }
  if (t.dataset.coLf) return;
  if (t.dataset.coDo) { const [stage, act] = t.dataset.coDo.split(':'); coBulk(stage, act, t); return; }
  if (t.dataset.coDmore) { const d = t.dataset.coDmore; CO.dmore[d] = (CO.dmore[d] || 20) + 40; coRepart('log'); return; }
  if (t.dataset.coMore) {
    const st = t.dataset.coMore; t.disabled = true;
    if (st !== 'log') { CO.show[st] = (CO.show[st] || 8) + 20; coRepart(st); return; }
    CO.dayLim += 7;
    if (CO.mail.items.filter(r => r.status === 'sent').length < CO.mail.counts.sent) { CO.sent += 150; try { await coLoad(); } catch { /* покажем, что есть */ } }
    coRepart('log'); return;
  }
  if (t.dataset.coRemind) {
    if (!confirm('Отправить напоминание в той же ветке письма? Это настоящая отправка HR.')) return;
    t.disabled = true;
    try { await tgApi('hr-drafts/' + encodeURIComponent(t.dataset.coRemind) + '/send', {}); toast('Напоминание ушло'); await coLoad(); coRefresh(); } catch (err) { t.disabled = false; toast(err.message); }
    return;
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
  // резюме и «Анкета о себе» — в Настройках hh, из них агент и отвечает; поиск на сайтах — там же
  try { if (fix === 'profile') CJSettingsHub.openProfile(); else { show('set'); CJSettingsHub.openTab('hh'); } } catch { show('set'); }
});
// одна рассылка «всем»: агент пишет письма по резюме, дальше сам дописывает новые компании и отправляет в пределах лимита
async function coStartMail(m) {
  if (m.mail_ok && coFresh(m)) {
    if (!confirm('Начать рассылку? Агент напишет письма HR по вашему резюме и будет отправлять их, пока вы его не остановите, не больше дневного лимита.')) return false;
    const c = await tgApi('campaigns', {});
    await tgApi('campaigns/' + encodeURIComponent(c.id) + '/prepare', {});
  }
  await tgApi('agents/mail/start', {});
  return true;
}
ACT['co-start'] = async b => {
  b.disabled = true;
  try {
    if (await coStartMail(CO.mail)) { toast('Почтальон сел писать письма'); await coLoad(); coPaint(false); }
  } catch (err) { toast(err.message); }
  b.disabled = false;
};
// карточка «Сайты» на Главной: оба агента компаний одним нажатием. Один не готов — второй всё равно работает
async function siteAgents(on) {
  if (!on) {
    await Promise.all(['mail', 'form'].map(k => tgApi('agents/' + k + '/stop', {})));
    return 'Почтальон и Планшет остановлены';
  }
  const errs = [];
  try { if (!await coStartMail(await tgApi('companies/letters?sent=1'))) return ''; } catch (e) { errs.push('Почтальон не запущен: ' + e.message); }
  try { await tgApi('agents/form/start', {}); } catch (e) { errs.push('Планшет не запущен: ' + e.message); }
  return errs.join('. ') || 'Почтальон и Планшет запущены';
}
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
ONSHOW.co = openCompanies;
// из бокового меню — сразу к своему агенту
function coOpenAgent(tab) {
  if (cur === 'co' && CO.ov) { $(`#coTabs [data-co-tab="${tab}"]`).click(); return; }
  CO.tab = tab; show('co');
}
ACT.forms = ACT.companies = ACT.direct = () => show('co');
