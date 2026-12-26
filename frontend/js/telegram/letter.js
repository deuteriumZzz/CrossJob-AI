'use strict';
/* Письмо на вакансию из канала. */

// резюме выбирает агент: по языку поста, и честно показывает, что из названия резюме нашлось в вакансии
function pickResume(p) {
  const r = TG.resumes.find(x => x.russian === p.russian) || TG.resumes[0];
  if (!r) return null;
  const text = `${p.title || ''} ${p.text || ''}`.toLowerCase();
  const hits = String(r.label || r.name).split('—').pop().replace(/\(.*?\)|·.*$/g, '').split(/[\s,/]+/)
    .filter(w => w.length > 1 && new RegExp(`(^|[^a-zа-яё])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-zа-яё]|$)`).test(text));
  const why = p.russian === true ? 'пост на русском — беру русское резюме' : p.russian === false ? 'пост не на русском — беру английское' : 'язык поста не понял — беру первое резюме';
  return { r, why, hits };
}
const fileSize = name => { const f = (TG.files || []).find(x => x.value === name || x.name === name); return f ? Math.max(1, Math.round(f.size / 1024)) + ' КБ' : 'PDF'; };

// письмо на обороте вырезки: Кейс делает пометки на полях, пристёгивает резюме, находит адресата и пишет
function tgLetter(p, card) {
  card.classList.add('is-letter');
  const bk = card.querySelector('.bk');
  if (bk.dataset.ready) return; // перевернули обратно и снова — письмо как было
  bk.dataset.ready = 1;
  const known = () => (p.recipient_options || []).filter(c => ['telegram', 'email'].includes(c.kind));
  const label = c => c.kind === 'email' ? c.value : '@' + String(c.value).replace(/^@/, '');
  const channel = String(p.channel || 'telegram').replace(/^@/, ''), path = `telegram/posts/${encodeURIComponent(p.id)}`;
  bk.innerHTML = `<div class="lt-h"><button type="button" class="lnk" data-lt="back">← к вырезке</button><b>Письмо</b><span class="lt-st">черновик</span></div>
    <div class="lt-to"><span>Кому:</span><span class="lt-to-v">ищу в посте…</span></div>
    <ol class="lt-notes" aria-live="polite"></ol>
    <textarea class="lt-text" rows="4" maxlength="4000" aria-label="Письмо работодателю" placeholder="Кейс пишет письмо…"></textarea>
    <div class="lt-att"></div>
    <div class="lt-f"><span class="lt-kase">${tgKase('think')}</span><span class="lt-ai"></span>
      <button type="button" class="lnk" data-lt="ai">${ic('refresh', 13)} Другой</button>
      <button type="button" class="btn red lt-send" data-lt="send">${ic('send', 16)} Отправить</button></div>`;
  const $b = q => bk.querySelector(q), notes = $b('.lt-notes'), field = $b('.lt-text'), att = $b('.lt-att'), aiTag = $b('.lt-ai'), toBox = $b('.lt-to-v');
  const mood = m => { const k = bk.querySelector('.kase'); if (k) k.dataset.mood = m; };
  const wait = ms => new Promise(r => setTimeout(r, REDUCE ? 0 : ms));
  const note = (html, cls = '') => { const li = el(`<li class="${cls}">${html}</li>`); notes.append(li); notes.scrollTop = notes.scrollHeight; return li; };
  let resume = null, contact = null, code = '', typing = 0, tpl = false, busy = false;

  function attach(r, how) {
    resume = r;
    att.innerHTML = r ? `<div class="lt-file${REDUCE ? '' : ' in'}"><span class="lt-clip" aria-hidden="true"></span><span class="lt-sheet" aria-hidden="true">${ic('doc', 16)}</span>
        <span class="lt-fn"><b>${esc(r.label || r.name)}</b><small>${esc(fileSize(r.name))} · ${esc(how)}</small></span><button type="button" class="lnk" data-lt="pick">сменить</button></div>`
      : `<div class="lt-file is-none"><span class="lt-fn"><b>Без резюме</b><small>письмо уйдёт без вложения</small></span><button type="button" class="lnk" data-lt="pick">прикрепить</button></div>`;
  }
  function picker() {
    const list = [...TG.resumes, null];
    att.innerHTML = `<div class="lt-pick" role="listbox" aria-label="Резюме">${list.map((r, i) => `<button type="button" role="option" data-lt-r="${i}" aria-selected="${r ? r.name === resume?.name : !resume}">${ic(r ? 'doc' : 'x', 14)}<span>${esc(r ? r.label || r.name : 'Без резюме')}</span></button>`).join('')}</div>`;
    att.onclick = e => {
      const b = e.target.closest('[data-lt-r]'); if (!b) return;
      const r = list[+b.dataset.ltR]; att.onclick = null;
      attach(r, 'выбрали вы');
      if (!r) return note('без вложения — как скажете', 'you');
      note(`пристегнул ${esc(r.label || r.name)}`, 'you');
      if (!contact || busy) return;
      if (field.dataset.ai === '1' || !field.value.trim()) draft(true, 'переписываю под это резюме…');
      else note('письмо вы правили сами — <button type="button" class="lnk" data-lt="ai">переписать под это резюме</button>', 'you');
    };
  }
  async function recipient() {
    if (contact) return contact;
    const value = ($b('[name="lt-to"]')?.value || '').trim();
    if (!value) throw new Error('Укажите, кому написать');
    const found = known().find(c => String(c.value).replace(/^@/, '').toLowerCase() === value.replace(/^@/, '').toLowerCase());
    if (found) return (contact = found);
    const added = { kind: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? 'email' : 'telegram', value };
    await tgApi(path + '/contacts', added);
    (p.recipient_options ||= []).push(added);
    return (contact = added);
  }
  const blockedEmail = c => c && c.kind === 'email' && c.can_send === false;
  const stateNote = c => c && c.kind === 'email' && c.state_label ? ' · ' + esc(c.state_label) : '';
  const showTo = () => { toBox.innerHTML = `<b>${esc(label(contact))}</b> <small>${contact.kind === 'email' ? 'почта' + stateNote(contact) : 'Telegram'}</small>`; };
  // пишущая машинка: буквы ложатся по одной
  function typeIn(text, then) {
    const t = ++typing; let n = 0;
    field.dataset.ai = '1';
    if (REDUCE) { field.value = text; return then?.(); }
    (function next() {
      if (t !== typing) return;
      n = Math.min(text.length, n + 3); field.value = text.slice(0, n); field.scrollTop = field.scrollHeight;
      if (n < text.length) setTimeout(next, 12); else { mood('done'); setTimeout(() => mood('idle'), 1400); then?.(); }
    })();
  }
  const paintAi = () => {
    aiTag.className = 'lt-ai' + (tpl ? ' is-tpl' : '');
    aiTag.textContent = !field.value.trim() ? '' : field.dataset.ai !== '1' ? 'правите вы' : tpl ? 'шаблон из настроек — ИИ не ответил' : 'написал Кейс — поправьте или отправьте';
    $b('[data-lt="ai"]').innerHTML = `${ic('refresh', 13)} ${tpl ? 'Попробовать ещё раз' : 'Другой'}`;
  };
  async function draft(rewrite, what) {
    if (busy) return;
    busy = true; mood('think');
    const keep = field.value, li = note(what || 'пишу письмо под эту вакансию…', 'busy');
    field.value = ''; field.placeholder = 'Кейс пишет письмо…'; paintAi();
    try {
      const c = await recipient();
      const d = await tgApi(path + '/draft', { contact: c.value, rewrite, resume: resume ? resume.name : '' });
      const was = tpl; code = d.code; tpl = d.source === 'template';
      li.classList.remove('busy');
      li.innerHTML = tpl ? 'ИИ не ответил, подставлен ваш шаблон' : was ? 'ИИ ответил — написал по вакансии и резюме' : what ? `переписал под ${esc(resume ? resume.label || resume.name : 'резюме')}` : rewrite ? 'вот другой вариант' : 'написал по вакансии и вашему резюме';
      if (tpl) li.classList.add('warn');
      busy = false;
      typeIn(d.text || '', () => { paintAi(); if (tgDirect() && !tpl && !rewrite) send(true); });
    } catch (e) { li.remove(); field.value = keep; busy = false; paintAi(); mood('oops'); setTimeout(() => mood('idle'), 1600); toast(e.message); }
    finally { field.placeholder = 'Письмо работодателю'; }
  }
  // ушло: лист складывается в самолётик (Telegram) или в конверт со штампом (почта)
  async function send(auto) {
    const text = field.value.trim();
    if (!text) return shake(field);
    if (busy) return;
    try {
      const c = await recipient();
      if (c.kind === 'email' && c.can_send === false) return toast(`Почта: ${c.state_label || 'уже обработано'} — повторно не отправляем`);
      if (!auto && !confirm(`Отправить ${label(c)} ${c.kind === 'email' ? 'с вашей почты' : 'с вашего аккаунта Telegram'}${resume ? ' вместе с резюме' : ''}?`)) return;
      busy = true; typing++; card.classList.add('is-sending'); $b('.lt-st').textContent = 'отправляю…';
      const file = resume ? resume.name : '';
      if (c.kind === 'email') { if (!code) code = (await tgApi(path + '/draft', { contact: c.value, rewrite: false, resume: file })).code; await tgApi(`hr-drafts/${encodeURIComponent(code)}/send`, { text, resume: file }); }
      else await tgApi(path + '/send', { contact: c.value, text, resume: file });
      p.status = 'sent'; TGS.wrote++;
      card.classList.remove('is-sending'); card.dataset.gone = 1;
      card.append(el(c.kind === 'email'
        ? `<div class="lt-env" aria-hidden="true"><i class="lt-env-b"></i><i class="lt-env-f"></i><b class="lt-mark">ОТПРАВЛЕНО</b></div>`
        : `<div class="lt-plane" aria-hidden="true">${ic('send', 54)}</div>`));
      card.classList.add(c.kind === 'email' ? 'fold-mail' : 'fold-plane');
      const nick = String(c.value).replace(/^@/, '');
      await wait(1100);
      if (c.kind === 'telegram' && window.CJAppsHub?.openChatWith) {
        toast(`Письмо @${nick} ушло — открыть переписку`, () => { closeAll(); CJAppsHub.openChatWith({ platform: 'telegram', id: nick, title: '@' + nick, company: '@' + channel, link: 'https://t.me/' + nick }); });
      } else toast(`Письмо ${label(c)} ушло`);
      nextPost(0);
    } catch (err) {
      busy = false; card.classList.remove('is-sending'); $b('.lt-st').textContent = 'не ушло';
      mood('oops'); toast(err.message);
    }
  }

  // сценарий агента: каждое решение — пометка красным карандашом
  (async () => {
    await wait(420); // пока вырезка переворачивается
    const read = note('читаю вакансию…', 'busy'); await wait(600);
    const pick = pickResume(p);
    read.classList.remove('busy');
    read.innerHTML = pick && pick.hits.length ? `в вакансии есть то, что в названии резюме: <b>${pick.hits.map(esc).join(', ')}</b>` : 'прочитал вакансию';
    await wait(300);
    if (pick) { note(esc(pick.why)); await wait(250); attach(pick.r, 'пристегнул Кейс'); }
    else note('резюме для Telegram не загружены, уйдёт без вложения', 'warn');
    await wait(450);
    const cs = known();
    if (cs.length) {
      contact = cs.find(c => c.kind !== 'email' || c.can_send !== false) || cs[0];
      showTo();
      if (cs.length > 1) note(`в посте ещё: ${cs.map((c, i) => c === contact ? '' : `<button type="button" class="lnk" data-lt-c="${i}">${esc(label(c))}</button>`).join(', ')}`);
      if (blockedEmail(contact)) { mood('idle'); return note(`по этому адресу писать уже не нужно: ${esc(contact.state_label || 'письмо уже отправлено')}`, 'warn'); }
      return draft(false);
    }
    mood('idle');
    toBox.innerHTML = `<input class="field" name="lt-to" placeholder="@username или email" autocomplete="off" aria-label="Кому написать"><button type="button" class="btn" data-lt="to">Готово</button>`;
    note('в посте нет контакта, впишите, кому написать', 'ask');
    const inp = $b('[name="lt-to"]');
    setTimeout(() => inp.focus({ preventScroll: true }), 200);
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $b('[data-lt="to"]').click(); } };
  })();

  bk.addEventListener('click', async e => {
    const a = e.target.closest('[data-lt]')?.dataset.lt, alt = e.target.closest('[data-lt-c]');
    if (alt) {
      contact = known()[+alt.dataset.ltC]; code = ''; showTo();
      if (blockedEmail(contact)) { mood('idle'); return note(`по этому адресу писать уже не нужно: ${esc(contact.state_label || 'письмо уже отправлено')}`, 'warn'); }
      return draft(false, `пишу на ${esc(label(contact))}…`);
    }
    if (a === 'back') { card.classList.remove('is-letter'); $('#deck').focus({ preventScroll: true }); }
    if (a === 'pick') picker();
    if (a === 'ai') draft(true, tpl ? 'пробую ИИ ещё раз…' : 'пишу другой вариант…');
    if (a === 'send') send(false);
    if (a === 'to') {
      try { await recipient(); showTo(); const ask = notes.querySelector('.ask'); if (ask) { ask.className = 'you'; ask.textContent = 'пишем на ' + label(contact); } draft(false); }
      catch (err) { shake($b('[name="lt-to"]')); toast(err.message); }
    }
  });
  field.oninput = () => { typing++; field.dataset.ai = ''; paintAi(); };
}
