'use strict';
/* «Вестник Telegram»: вакансии из каналов. */

async function tgApi(path, body) {
  const r = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || j === null) throw new Error(typeof j?.detail === 'string' ? j.detail : 'Сервер не ответил');
  return j;
}
const TG = { channels: [], webChannels: [], posts: [], total: 0 };

/* ── Q2: «Вестник Telegram» — газета и письмо. Карточка на Главной — выпуск с настоящими цифрами парсера →
   газета разворачивается, как вход в канал → стопка вырезок. Влево — мимо, вниз — на потом, вправо — вырезка
   переворачивается в письмо: Кейс делает пометки, прикрепляет резюме и пишет; ушло — лист складывается
   в самолётик (Telegram) или в конверт со штампом (почта). ── */
const TGS = { seen: 0, wrote: 0, skipped: 0 }; // счётчик за этот вход
const tgDirect = () => localStorage.getItem('cj-tg-direct') === '1';
const tgContactOf = p => (p.recipient_options || []).find(c => c.kind === 'telegram') || (p.recipient_options || []).find(c => c.kind === 'email') || null;
const tgEmailOf = p => (p.recipient_options || []).find(c => c.kind === 'email') || null;
const tgChannelCount = () => (TG.channels || []).length + (TG.webChannels || []).length;
const tgKase = (m, l) => window.CJAppsHub?.kase ? CJAppsHub.kase(m, l) : '';
// метка вырезки — честно из того, что знает парсер: свежесть и найден ли контакт
function tgSignal(p) {
  const h = p.found_at ? (Date.now() - new Date(p.found_at)) / 36e5 : Infinity, c = tgContactOf(p), email = tgEmailOf(p);
  const age = h < 24 ? ['fresh', 'свежая'] : h < 72 ? ['', 'за 3 дня'] : ['old', 'старше 3 дней'];
  const state = c ? (c.kind === 'email' ? c.state_label : '') : (email && email.state_label);
  const who = c
    ? (c.kind === 'telegram' ? ['by-tg', 'контакт в Telegram'] : ['mail', state ? `почта: ${state}` : 'есть почта'])
    : email ? ['mail', state ? `почта: ${state}` : 'есть почта']
    : ['none', p.links && p.links.length ? 'есть ссылка' : 'контакта нет'];
  const mailTag = c && c.kind === 'telegram' && email && email.state_label ? `<span class="ntag mail">почта: ${esc(email.state_label)}</span>` : '';
  return `<div class="nsig"><span class="ntag ${age[0]}">${age[1]}</span><span class="ntag ${who[0]}">${esc(who[1])}</span>${mailTag}</div>`;
}
function tgIssue(s) {
  const date = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const off = !s.loading && !s.error && !s.connected;
  const head = s.loading ? 'Печатаем выпуск…' : s.error ? 'Выпуск не напечатан' : off ? 'Выпуск не вышел' : plural(s.wait, 'вакансия ждёт', 'вакансии ждут', 'вакансий ждут') + ' решения';
  const lead = s.loading ? '' : s.error ? esc(s.error) : off ? 'Подключите Telegram, и агент начнёт собирать вакансии из каналов.'
    : `<span><b>${s.day}</b> новых за сутки</span><span><b>${s.contact}</b> с контактом</span><span><b>${s.sent}</b> из ${s.limit} писем сегодня</span>`;
  const act = s.loading || s.error ? '' : off ? 'tg-connect' : 'tg-posts';
  return `<div class="npc${off ? ' is-off' : ''}${s.loading ? ' is-wait' : ''}"${act ? ` role="button" tabindex="0" data-act="${act}" aria-label="${off ? 'Подключить Telegram' : 'Открыть Вестник Telegram'}"` : ''}><div class="npc-sheet">
      <div class="npc-mast"><span>${esc(date)}</span><b>Вестник Telegram</b><span>${plural(s.channels || tgChannelCount(), 'канал', 'канала', 'каналов')}</span></div>
      <h3 class="npc-head">${head}</h3>
      <div class="npc-lead">${lead}</div>
      <nav class="npc-menu" aria-label="Вестник Telegram"><button type="button" data-act="tg-channels">Каналы · ${tgChannelCount()}</button><button type="button" data-act="tg-settings">Отсев и парсер</button>
        ${act ? `<span class="npc-hint" aria-hidden="true">${off ? 'нажмите, чтобы подключить' : 'нажмите, чтобы открыть'} →</span>` : ''}</nav>
    </div></div>`;
}
async function tgPane() {
  const box = $('[data-pane-src="tg"]'); if (!box) return;
  box.innerHTML = tgIssue({ loading: true });
  box.onkeydown = e => { const c = e.target.closest('.npc[role="button"]'); if (c && e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); c.click(); } };
  try {
    const [settings, page, status] = await Promise.all([tgApi('settings/telegram'), tgApi('telegram/posts?scope=all&limit=200'), tgApi('telegram/status')]);
    Object.assign(TG, { channels: settings.channels || [], webChannels: settings.web_channels || [], posts: page.posts, resumes: page.resume_options || [], files: page.resumes || [] });
    const fresh = TG.posts.filter(p => p.status === 'new' && !p.done);
    box.innerHTML = tgIssue({ connected: !!status.connected || TG.webChannels.length > 0, channels: tgChannelCount(), day: dayCount(), wait: fresh.length, contact: fresh.filter(tgContactOf).length, sent: page.sent_today || 0, limit: page.daily_limit || 0 });
  } catch (e) { box.innerHTML = tgIssue({ error: e.message }); }
}
const dayCount = () => TG.posts.filter(p => p.found_at && Date.now() - new Date(p.found_at) < 864e5).length;
ACT['tg-connect'] = () => { show('set'); window.CJSettingsHub?.openTab('telegram'); };

/* стопка вырезок */
const savedIds = () => new Set(JSON.parse(localStorage.getItem('cj-tg-saved') || '[]'));
const setSaved = (id, on) => { const s = savedIds(); if (on) s.add(id); else s.delete(id); localStorage.setItem('cj-tg-saved', JSON.stringify([...s])); };
const deckPost = () => TG.deck[TG.at];
const ago = t => {
  const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000));
  return m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : when(t);
};
function deckList() {
  const saved = savedIds(), q = (TG.q || '').toLowerCase();
  TG.deck = TG.posts.filter(p => p.status === 'new' && !p.done && saved.has(p.id) === !!TG.onlySaved
    && `${p.title} ${p.text} ${p.channel}`.toLowerCase().includes(q));
  TG.at = 0; TG.undo = [];
  renderDeck();
}
// вход: первая полоса перелистывается, как обложка газеты, — прямо в карточке, — и открывается выпуск
function tgEnter(card) {
  if (REDUCE || !card || card.classList.contains('is-open')) return tgDeck();
  card.classList.add('is-open');
  setTimeout(() => { tgDeck(); setTimeout(() => card.classList.remove('is-open'), 400); }, 480);
}
function tgDeck() {
  Object.assign(TG, { q: '', onlySaved: false }); Object.assign(TGS, { seen: 0, wrote: 0, skipped: 0 });
  open(`<div class="tgd news">
    <header class="nch"><button type="button" class="sq" data-close aria-label="Назад">${ic('back', 20)}</button>
      <span class="nch-ava" aria-hidden="true">${ic('send', 20)}</span>
      <div class="grow"><h2>Вестник Telegram</h2><div class="sub" id="tgsub"></div></div>
      <input class="field" type="search" id="tgq" placeholder="Поиск" aria-label="Поиск по вакансиям">
      <button type="button" class="sq" data-act="tg-fav" aria-label="Отложенные" aria-pressed="false">${ic('star', 18)}</button></header>
    <div id="deck" tabindex="0" aria-label="Стрелка влево — мимо, вправо — написать письмо, вниз — на потом"></div>
    <footer><button type="button" class="rnd" data-act="tg-undo" aria-label="Вернуть">${ic('refresh', 18)}</button>
      <button type="button" class="rnd no" data-act="tg-skip" aria-label="Мимо">${ic('x', 22)}</button>
      <button type="button" class="btn red tgmain" data-act="tg-main" id="tgmain">${ic('send', 18)} Написать письмо</button>
      <button type="button" class="rnd star" data-act="tg-save" aria-label="На потом">${ic('star', 22)}</button></footer>
    <div class="tgd-foot"><label class="tgd-direct"><input type="checkbox" id="tgdirect" ${tgDirect() ? 'checked' : ''}> Отправлять письмо сразу, без проверки</label><span id="tgsess"></span></div></div>`, { kind: 'tg', label: 'Вестник Telegram' });
  $('#tgq').oninput = e => { TG.q = e.target.value.trim(); deckList(); };
  $('#tgdirect').onchange = e => {
    if (e.target.checked && !confirm('После смахивания вправо агент напишет письмо и сразу отправит его с вашего Telegram или почты. Включить?')) { e.target.checked = false; return; }
    localStorage.setItem('cj-tg-direct', e.target.checked ? '1' : '0');
  };
  deckList();
}
function tgSess() {
  const s = $('#tgsess'); if (s) s.textContent = `прочитано ${TGS.seen} · писем ${TGS.wrote} · мимо ${TGS.skipped}`;
  const sub = $('#tgsub'); if (sub) sub.textContent = `${plural(Math.max(0, TG.deck.length - TG.at), 'вырезка', 'вырезки', 'вырезок')} в стопке · новых за сутки ${dayCount()} · ${plural(tgChannelCount(), 'канал', 'канала', 'каналов')}`;
}
const renderDeck = () => {
  const d = $('#deck'); if (!d) return;
  const rest = TG.deck.slice(TG.at, TG.at + 3).reverse(), main = $('#tgmain');
  main.disabled = !deckPost();
  tgSess();
  if (!rest.length) { d.innerHTML = `<div class="post clip endp"><div class="face fr"><b>Выпуск прочитан</b><p>${TG.onlySaved ? 'Отложенных нет.' : 'Новые вакансии придут, когда каналы их опубликуют.'}</p></div></div>`; return; }
  d.innerHTML = '';
  rest.forEach((x, k) => {
    const ct = tgContactOf(x), email = tgEmailOf(x), channel = String(x.channel || x.source || 'telegram').replace(/^@/, '');
    const link = String(x.link || '').startsWith('https://') ? `<a class="nlink" href="${esc(x.link)}" target="_blank" rel="noopener">пост ↗</a>` : '';
    const withState = c => c.kind === 'email' && c.state_label ? ' · ' + c.state_label : '';
    const to = ct ? '→ ' + esc(ct.kind === 'email' ? ct.value + withState(ct) : '@' + String(ct.value).replace(/^@/, ''))
      : email ? '→ ' + esc(email.value + withState(email))
      : x.links && x.links.length ? '→ ' + esc(x.links[0]) : '→ контакта нет — впишете сами';
    d.append(el(`<article class="post clip" style="--k:${rest.length - 1 - k}"><div class="clip-in">
      <section class="face fr"><span class="stamp l">МИМО</span><span class="stamp r">ПИСЬМО</span><span class="stamp d">НА ПОТОМ</span>
        <div class="clip-h"><span>№ ${TG.deck.indexOf(x) + 1} из ${TG.deck.length}</span><b>@${esc(channel)}</b><span>${x.found_at ? ago(x.found_at) : ''}</span></div>
        ${tgSignal(x)}
        <h3>${esc(x.title || x.company || 'Вакансия')}</h3><div class="nbody">${esc(x.text || '')}</div>
        <div class="clip-f"><span>${to}</span>${link}</div></section>
      <section class="face bk" aria-label="Письмо"></section></div></article>`));
  });
  flingByHand(d.lastElementChild);
  dupMark();
  d.onkeydown = e => {
    if (e.target.closest('.bk')) return; // в письме стрелки — для текста
    if (e.key === 'ArrowLeft') swipe(-1);
    if (e.key === 'ArrowRight') swipe(1);
    if (e.key === 'ArrowDown') { e.preventDefault(); ACT['tg-save'](); }
  };
  if (document.activeElement?.id !== 'tgq') d.focus({ preventScroll: true }); // не отбираем фокус у поиска
};
// вырезка улетает: влево, вправо или вниз
const nextPost = dir => {
  const c = $('#deck')?.lastElementChild;
  TGS.seen++;
  if (c && !REDUCE && dir !== 0) {
    c.dataset.gone = 1;
    c.style.transition = 'transform .38s cubic-bezier(.5,0,.75,.3), opacity .38s';
    c.style.transform = dir === 2 ? 'translateY(110%) scale(.92)' : `translate(${dir > 0 ? 130 : -130}%, 40px) rotate(${dir > 0 ? 16 : -16}deg)`;
    c.style.opacity = 0;
  }
  setTimeout(() => { TG.at++; renderDeck(); }, REDUCE || dir === 0 ? 0 : 380);
};
// тянем вырезку: штампы проявляются по мере сдвига; вверх — прокрутка текста; письмо не тянется
function flingByHand(c) {
  let x0 = null, y0 = 0, dx = 0, dy = 0;
  const vars = (l, r, d) => { c.style.setProperty('--l', l); c.style.setProperty('--r', r); c.style.setProperty('--d', d); };
  const reset = () => { c.style.transform = ''; vars(0, 0, 0); };
  c.onpointerdown = e => { if (c.classList.contains('is-letter') || e.target.closest('a,button,input,textarea')) return; x0 = e.clientX; y0 = e.clientY; dx = dy = 0; };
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
    reset(); swipe(Math.sign(dx));
  };
}
const setStatus = (p, status) => tgApi(`telegram/posts/${encodeURIComponent(p.id)}/status`, { status }).then(() => { p.status = status; }).catch(e => toast(e.message));
const deckBusy = () => { const c = $('#deck')?.lastElementChild; return !c || !deckPost() || c.dataset.gone || c.classList.contains('is-letter'); };
const swipe = dir => {
  if (deckBusy()) return;
  const p = deckPost();
  if (dir > 0) return tgLetter(p, $('#deck').lastElementChild);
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
  if ($('#deck .is-letter')) return;
  const last = TG.undo.pop(); if (!last) return toast('Возвращать нечего');
  const [p, dir] = last;
  if (dir === 2) setSaved(p.id, TG.onlySaved); else { await setStatus(p, 'new'); TGS.skipped--; }
  TGS.seen--; TG.at--; renderDeck();
};
ACT['tg-fav'] = b => { TG.onlySaved = !TG.onlySaved; b.setAttribute('aria-pressed', TG.onlySaved); deckList(); };
ACT['tg-main'] = () => swipe(1);
