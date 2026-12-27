/* Открытая переписка. */

import { $$, AH, REDUCE, esc, icon } from './common.js';
import { paneEmptyHtml } from './shell.js';
import { CH, chatStatus, chatTaskOf, formInMessages, formStateOf, isAgentForm, syncLive } from './chat-data.js';
import { paintAct } from './activity.js';
import { avatar, bubble, renderChats } from './chat-list.js';
import { buddy, kase, setMood } from './buddy.js';
import { findEntry, openDetail, post } from './detail.js';
import { toast } from './toast.js';

export async function openChat(c) {
  const api = '/api/chats/' + encodeURIComponent(c.platform) + '/' + encodeURIComponent(c.id);
  const entry0 = c.external_id ? findEntry(c.platform, c.external_id) : null;
  const st = chatStatus(c);
  const stamp = '<span class="ah-st ah-st-' + st.cls + '" id="ahChatSt">' + esc(st.label) + '</span>';
  const inLast = chatTaskOf(c); // у приглашений статус другой, но анкета в письме та же
  let task = inLast && isAgentForm(inLast.url) ? inLast : null;
  CH.cur = task ? { c: c, task: task } : null;
  const banner = task && st.url ? '' : st.note ? '<div class="ah-chat-banner ah-st-' + st.cls + '">' + icon(st.cls === 'invitation' || st.cls === 'offer' ? 'inv' : st.cls === 'rejected' ? 'reject' : 'spark', 16) + '<span>' + esc(st.note) + '</span>' +
    (st.url ? '<a class="ah-btn outline" href="' + esc(st.url) + '" target="_blank" rel="noopener noreferrer">Открыть ' + icon('up', 12) + '</a>' : '') + '</div>' : '';
  const logo = avatar(c, 42);
  const sub = (c.link ? '<a class="sub ah-chat-link" href="' + esc(c.link) + '" target="_blank" rel="noopener noreferrer">' + esc(c.platform === 'telegram' ? 'Открыть в Telegram' : c.company) + ' ' + icon('up', 11) + '</a>' : '<span class="sub">' + esc(c.company) + '</span>') +
    (c.salary ? '<span class="sub mono ah-d-pay"> · ' + esc(c.salary) + '</span>' : '');
  const html = '<div class="sh-head app-h ah-d-head"><span class="ah-d-logo">' + logo + '</span><div class="grow"><h3 class="ell">' + esc(c.title) + '</h3>' + sub + '</div>' + stamp +
    '<button type="button" class="sq ah-app-open" data-ah-detail-open title="Отклик: этап и оценка" aria-label="Карточка отклика: этап и оценка" hidden>' + icon('list', 17) + '</button>' +
    '<button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' + banner +
    '<div class="sh-body chat ah-chat-body' + (c.state === 'rejected' ? ' is-closed' : '') + '" id="ahChatBody" aria-busy="true"><div class="ah-skel" aria-label="Открываю переписку…"><i></i><i class="me"></i><i></i><i class="me s"></i></div></div>' +
    '<div class="ah-ai-bar" id="ahAiBar" hidden></div><form class="sh-foot chatbar ah-compose" id="ahChatBar" hidden>' +
    '<div class="ah-field"><textarea class="field" name="text" rows="1" maxlength="4000" placeholder="Сообщение работодателю" aria-label="Сообщение работодателю"></textarea></div>' +
    '<span class="ah-send-wrap"><button type="button" class="ah-bot" data-ah-ai title="' + (c.state === 'rejected' ? 'После отказа агент сам не пишет — разбудите, если нужно' : 'Кейс напишет ответ') + '" aria-label="Кейс напишет ответ">' + kase(c.state === 'rejected' ? 'sleep' : 'idle') + '</button>' +
    '<button class="send" aria-label="Отправить">' + icon('send', 18) + '</button></span></form>';
  const pane = matchMedia('(min-width:1024px)').matches && document.getElementById('ahPane');
  if (pane) {
    pane.innerHTML = '<div class="ah-pane-in" role="region" aria-label="' + esc(c.title) + '">' + html.replace('data-close aria-label="Закрыть"', 'data-ah-action="pane-close" aria-label="Закрыть диалог"') + '</div>';
    CH.open = c.platform + ':' + c.id;
    markOpenRow();
  } else {
    try { window.open(html, { cls: 'tall ah-drawer', label: c.title, onClose: () => { AH.openEntry = null; } }); } catch (e) { return; }
  }
  const box = document.getElementById('ahChatBody'), bar = document.getElementById('ahChatBar');
  let chatEntry = null, interviewOn = false, interviewBusy = false, interviewDone = false;
  let savedChatHtml = null, savedTitle = '', savedSubHtml = '', savedStampClass = '', savedStampText = '', savedBarHidden = false;
  const shell = box.closest('.ah-pane-in') || box.closest('.sheet') || box;
  const headEl = shell.querySelector('.ah-d-head');
  const titleEl = headEl?.querySelector('h3');
  let subEl = headEl?.querySelector('.sub');
  const closeBtn = headEl?.querySelector('[data-close], [data-ah-action="pane-close"]');
  const appBtn = headEl?.querySelector('[data-ah-detail-open]');
  let savedCloseHtml = '', savedCloseLabel = '', savedCloseTitle = '';
  const stampEl = () => document.getElementById('ahChatSt');
  // карточка отклика (этап и оценка) открывается шторкой из шапки, а не живёт в ленте чата
  appBtn?.addEventListener('click', () => { if (chatEntry) openDetail(chatEntry); });
  // крестик в режиме интервью не закрывает чат, а возвращает к переписке
  headEl?.addEventListener('click', ev => {
    if (interviewOn && ev.target.closest('[data-close], [data-ah-action="pane-close"]')) {
      ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); leaveInterview();
    }
  }, true);
  const scroll = () => box.scrollTo({ top: box.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' });
  const tail = () => box.querySelector('.ah-chat-tail');
  const drafts = [], pending = []; // pending — отправленное отсюда, чего площадка ещё не вернула
  async function send(text, btn) {
    if (!text) return;
    if (btn) btn.disabled = true;
    pending.push(text.trim());
    // пузырь вылетает сразу, «отправляю…» → галочка; не ушло — помечаем и возвращаем текст
    tail().insertAdjacentHTML('beforebegin', bubble({ mine: true, text: text, time: new Date().toISOString() }, c));
    const b = tail().previousElementSibling;
    b.classList.add('fly', 'sending');
    b.querySelector('.b-time').insertAdjacentHTML('beforeend', '<span class="ah-sent">Отправляю…</span>');
    scroll();
    try {
      await post(api + '/send', { text: text });
      c.last = text; c.mine = true; c.time = new Date().toISOString(); c.unread = 0;
      b.classList.remove('sending');
      b.querySelector('.ah-sent').innerHTML = icon('check', 12) + 'Отправлено';
      syncLive(); renderChats();
    } catch (e) {
      b.classList.replace('sending', 'failed');
      const i = pending.indexOf(text.trim());
      if (i >= 0) pending.splice(i, 1);
      b.querySelector('.ah-sent').textContent = 'Не ушло · нажмите, чтобы повторить';
      toast(e.message);
      if (btn && btn.closest('#ahChatBar')) throw e;
    } finally { if (btn) btn.disabled = false; }
  }
  // ответ агента пишется прямо в поле: ✦ рядом с самолётиком, текст печатается, его можно поправить и отправить
  const field = bar.elements.text, aiBar = document.getElementById('ahAiBar');
  let cur = -1, typing = 0;
  const grow = () => { field.style.height = 'auto'; field.style.height = Math.min(field.scrollHeight, 180) + 'px'; };
  function paintAi() {
    const on = cur >= 0 && field.value.trim() && field.dataset.ai === '1';
    aiBar.hidden = !on;
    if (!on) return;
    aiBar.innerHTML = '<span class="ah-ai-tag">' + icon('spark', 12) + 'Ответ агента — поправьте или отправьте</span>' +
      (drafts.length > 1 ? '<span class="ah-ai-nav"><button type="button" data-ah-ai-go="-1" aria-label="Предыдущий вариант">‹</button><b class="mono">' + (cur + 1) + '/' + drafts.length + '</b><button type="button" data-ah-ai-go="1" aria-label="Следующий вариант">›</button></span>' : '') +
      '<button type="button" class="ah-ai-more" data-ah-ai>' + icon('refresh', 12) + 'Другой</button><button type="button" class="ah-ai-x" data-ah-ai-clear aria-label="Убрать ответ">' + icon('close', 12) + '</button>';
  }
  function typeIn(text) {
    if (interviewOn) return;
    const t = ++typing;
    field.dataset.ai = '1'; cur = drafts.indexOf(text);
    if (REDUCE) { field.value = text; grow(); paintAi(); return; }
    const words = text.split(/(\s+)/);
    let n = 0;
    field.value = '';
    (function next() {
      if (t !== typing) return; // пользователь начал печатать сам — не перебиваем
      n = Math.min(words.length, n + 2);
      field.value = words.slice(0, n).join(''); grow();
      if (n < words.length) setTimeout(next, Math.max(14, 900 / words.length));
      else { bar.classList.add('ai-done'); setMood(bar, 'done'); setTimeout(() => { bar.classList.remove('ai-done'); setMood(bar, 'idle'); }, 1400); paintAi(); field.focus(); }
    })();
  }
  async function draft() {
    if (bar.classList.contains('ai-busy') || interviewOn) return;
    const keep = field.value;
    bar.classList.add('ai-busy'); aiBar.hidden = true; setMood(bar, 'think');
    field.value = ''; field.placeholder = 'Агент пишет ответ…'; grow();
    try {
      const out = await post(api + '/draft', {});
      if (interviewOn) return;
      if (!out.drafts || !out.drafts.length) throw new Error('Агент не предложил ответа');
      drafts.push.apply(drafts, out.drafts);
      bar.classList.remove('ai-busy'); setMood(bar, 'think');
      typeIn(out.drafts[0]);
    } catch (e) { if (interviewOn) return; toast(e.message); field.value = keep; grow(); bar.classList.remove('ai-busy'); setMood(bar, 'oops'); setTimeout(() => setMood(bar, 'idle'), 1600); }
    finally { if (!interviewOn) field.placeholder = 'Сообщение работодателю'; }
  }
  field.oninput = () => { typing++; grow(); if (!field.value.trim()) { field.dataset.ai = ''; aiBar.hidden = true; } };
  field.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); bar.requestSubmit(); } };
  // ── ИИ-собеседование: Кейс уходит в сторону, на его место приходит Интервьюер,
  //    дальше — чистый чат: вопрос печатается, ждём ответ, разбор и следующий вопрос ──
  const ivChat = () => box.querySelector('#ahIvChat');
  const ivScroll = () => box.scrollTo({ top: box.scrollHeight, behavior: REDUCE ? 'auto' : 'smooth' });
  const ivTime = () => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  function ivAppend(html) {
    const host = ivChat(); if (!host) return null;
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    const el = wrap.firstElementChild;
    host.append(el);
    ivScroll();
    return el;
  }
  function ivAiHtml(inner, cls) {
    return '<div class="bw iv' + (cls ? ' ' + cls : '') + '"><div class="iv-line"><span class="iv-ava" aria-hidden="true">' + buddy('hr', 'idle') + '</span>' +
      '<div class="b">' + inner + '</div></div><div class="b-time">Интервьюер · ' + ivTime() + '</div></div>';
  }
  const IV_DOTS = '<span class="iv-typing" aria-label="Интервьюер печатает"><i></i><i></i><i></i></span>';
  const IV_LABELS = { right: 'Верно', partly: 'Частично верно', wrong: 'Есть неточность', unknown: 'Не знаете — отвечу за вас' };
  function ivFeedbackHtml(turn) {
    const v = IV_LABELS[turn.verdict] ? turn.verdict : 'partly';
    const betterTitle = v === 'unknown' ? 'Как можно ответить' : 'Как ответить сильнее';
    return '<div class="iv-fb iv-v-' + v + '"><span class="iv-vlabel">' + esc(IV_LABELS[v]) + '</span>' +
      (turn.comment ? '<p>' + esc(turn.comment) + '</p>' : '') +
      (turn.better_answer ? '<div class="iv-better"><b>' + betterTitle + '</b><p>' + esc(turn.better_answer) + '</p></div>' : '') +
      '</div>';
  }
  function ivAppendUser(text, time) {
    return ivAppend('<div class="bw me iv-me"><div class="b me">' + esc(text) + '</div><div class="b-time">Вы' + (time ? ' · ' + esc(time) : '') + '</div></div>');
  }
  function ivType(el, text, done) {
    const b = el && el.querySelector('.b'); if (!b) { if (done) done(); return; }
    if (REDUCE) { b.textContent = text; ivScroll(); if (done) done(); return; }
    const chars = Array.from(text), step = Math.max(1, Math.ceil(chars.length / 100));
    let i = 0; b.textContent = ''; b.classList.add('iv-typing-text');
    const timer = setInterval(() => {
      if (!b.isConnected) { clearInterval(timer); return; }
      i = Math.min(chars.length, i + step);
      b.textContent = chars.slice(0, i).join('');
      ivScroll();
      if (i >= chars.length) { clearInterval(timer); b.classList.remove('iv-typing-text'); if (done) done(); }
    }, 24);
  }
  function ivAsk(question) {
    return new Promise(resolve => {
      const el = ivAppend(ivAiHtml(IV_DOTS, 'iv-question'));
      const go = () => ivType(el, question, resolve);
      if (REDUCE) go(); else setTimeout(go, 480); // короткая пауза «печатает…» перед текстом
    });
  }
  function ivSetProgress(n, done) {
    if (titleEl) titleEl.textContent = 'ИИ-собеседование';
    if (subEl) {
      if (subEl.tagName === 'A') { subEl.removeAttribute('href'); subEl.removeAttribute('target'); subEl.removeAttribute('rel'); subEl.classList.remove('ah-chat-link'); }
      if (done) subEl.textContent = 'интервью завершено' + (c.title ? ' · ' + c.title : '');
      else if (n) subEl.textContent = 'вопрос ' + n + (c.title ? ' · ' + c.title : '');
    }
    const s = stampEl();
    if (done) {
      if (s) s.textContent = 'Интервью завершено';
    } else if (n && s) {
      s.textContent = 'Идёт интервью';
    }
  }
  function ivFinish() {
    interviewDone = true;
    field.disabled = true;
    const sb = bar.querySelector('.send'); if (sb) sb.disabled = true;
    field.placeholder = 'Интервью завершено';
    ivSetProgress(0, true);
  }
  function ivPaintHistory(turns) {
    (turns || []).forEach(t => {
      ivAppend(ivAiHtml(esc(t.question || ''), 'iv-question'));
      ivAppendUser(t.answer || '', '');
      if (t.comment || t.better_answer) ivAppend(ivAiHtml(ivFeedbackHtml(t), 'iv-feedback'));
    });
  }
  async function ivStart() {
    interviewBusy = true;
    try {
      const res = await post('/api/interview/start', { source: chatEntry.source, external_id: chatEntry.external_id });
      if (!interviewOn) { interviewBusy = false; return; }
      if (!ivChat()) return;
      ivChat().querySelector('.iv-thinking')?.remove();
      ivPaintHistory(res.turns || []);
      if (res.done || !res.question) {
        if (res.turns && res.turns.length) {
          await new Promise(resolve => {
            const el = ivAppend(ivAiHtml(IV_DOTS));
            const go = () => ivType(el, 'На этом интервью закончено. Удачи!', resolve);
            if (REDUCE) go(); else setTimeout(go, 380);
          });
        } else {
          ivAppend(ivAiHtml(esc('Не получилось получить вопрос. Попробуйте открыть чат заново.'), 'iv-error'));
        }
        ivFinish();
      } else {
        ivSetProgress(res.index || ((res.turns || []).length + 1));
        await ivAsk(res.question);
        field.disabled = false;
        const sb = bar.querySelector('.send'); if (sb) sb.disabled = false;
        field.focus();
      }
    } catch (e) {
      if (!interviewOn) { interviewBusy = false; return; }
      ivChat()?.querySelector('.iv-thinking')?.remove();
      ivAppend(ivAiHtml(esc('Не получилось начать собеседование. ' + (e.message || 'ИИ не ответил')), 'iv-error'));
      const s = stampEl(); if (s) s.textContent = 'ИИ недоступен';
      field.placeholder = 'ИИ не ответил — откройте чат заново';
    }
    interviewBusy = false;
  }
  async function ivAnswer(text) {
    if (!interviewOn || interviewBusy || interviewDone) return;
    interviewBusy = true;
    field.value = ''; grow(); field.disabled = true;
    const sb = bar.querySelector('.send'); if (sb) sb.disabled = true;
    const userEl = ivAppendUser(text, ivTime());
    const waitEl = ivAppend(ivAiHtml(IV_DOTS, 'iv-thinking'));
    try {
      const res = await post('/api/interview/answer', { source: chatEntry.source, external_id: chatEntry.external_id, answer: text });
      if (!interviewOn) { interviewBusy = false; return; }
      waitEl?.remove();
      if (res.turn) ivAppend(ivAiHtml(ivFeedbackHtml(res.turn), 'iv-feedback'));
      if (res.done || !res.question) {
        await new Promise(resolve => {
          const el = ivAppend(ivAiHtml(IV_DOTS));
          const go = () => ivType(el, 'На этом интервью закончено. Удачи!', resolve);
          if (REDUCE) go(); else setTimeout(go, 420);
        });
        ivFinish();
      } else {
        ivSetProgress(res.index || 0);
        await ivAsk(res.question);
        field.disabled = false; if (sb) sb.disabled = false; field.focus();
      }
    } catch (e) {
      if (!interviewOn) { interviewBusy = false; return; }
      waitEl?.remove(); userEl?.remove();
      field.value = text; grow();
      field.disabled = false; if (sb) sb.disabled = false;
      toast(e.message || 'ИИ не ответил');
      field.focus();
    }
    interviewBusy = false;
  }
  function leaveInterview() {
    if (!interviewOn) return;
    interviewOn = false; interviewBusy = false; interviewDone = false;
    shell.classList.remove('is-interview');
    box.classList.remove('is-chat-out');
    if (savedChatHtml !== null) box.innerHTML = savedChatHtml;
    savedChatHtml = null;
    if (titleEl) titleEl.textContent = savedTitle || c.title;
    if (headEl) {
      const curSub = headEl.querySelector('.sub');
      if (curSub && savedSubHtml) curSub.outerHTML = savedSubHtml;
      subEl = headEl.querySelector('.sub');
    }
    if (closeBtn) {
      closeBtn.innerHTML = savedCloseHtml || icon('close', 18);
      closeBtn.classList.remove('is-back');
      if (savedCloseLabel) closeBtn.setAttribute('aria-label', savedCloseLabel);
      if (savedCloseTitle) closeBtn.setAttribute('title', savedCloseTitle);
      else closeBtn.removeAttribute('title');
    }
    const tag = stampEl();
    if (tag) { tag.className = savedStampClass; tag.textContent = savedStampText; }
    const bot = bar.querySelector('.ah-bot');
    if (bot) {
      bot.hidden = false;
      bot.innerHTML = kase(c.state === 'rejected' ? 'sleep' : 'idle');
      bot.setAttribute('data-ah-ai', '');
      bot.setAttribute('title', c.state === 'rejected' ? 'После отказа агент сам не пишет — разбудите, если нужно' : 'Кейс напишет ответ');
      bot.setAttribute('aria-label', 'Кейс напишет ответ');
      bot.removeAttribute('aria-hidden');
      bot.classList.remove('is-bot-out', 'is-bot-in');
    }
    bar.hidden = savedBarHidden;
    field.disabled = false;
    const sb = bar.querySelector('.send'); if (sb) sb.disabled = false;
    field.value = ''; field.dataset.ai = ''; cur = -1;
    field.placeholder = 'Сообщение работодателю';
    field.setAttribute('aria-label', 'Сообщение работодателю');
    grow();
    aiBar.hidden = true;
    bar.classList.remove('ai-busy', 'ai-done', 'ai-send');
    if (task) paintAct(true);
    box.scrollTop = box.scrollHeight;
    if (typeof CH.refreshOpen === 'function') CH.refreshOpen();
  }
  function enterInterview(btn) {
    if (interviewOn) return;
    if (!chatEntry) { toast('Не нашёл отклик в журнале — собеседование недоступно'); return; }
    // снимок переписки — до любых правок DOM, иначе кнопка вернётся disabled
    savedChatHtml = box.innerHTML;
    savedTitle = titleEl ? titleEl.textContent : c.title;
    savedSubHtml = subEl ? subEl.outerHTML : '';
    const tag0 = stampEl();
    savedStampClass = tag0 ? tag0.className : 'ah-st ah-st-' + st.cls;
    savedStampText = tag0 ? tag0.textContent : st.label;
    savedBarHidden = bar.hidden;
    if (closeBtn) {
      savedCloseHtml = closeBtn.innerHTML;
      savedCloseLabel = closeBtn.getAttribute('aria-label') || '';
      savedCloseTitle = closeBtn.getAttribute('title') || '';
      closeBtn.innerHTML = '<span class="ah-back-ic">' + icon('arrow', 18) + '</span>';
      closeBtn.classList.add('is-back');
      closeBtn.setAttribute('aria-label', 'Вернуться к переписке');
      closeBtn.setAttribute('title', 'Вернуться к переписке');
    }
    interviewOn = true; interviewBusy = true;
    if (btn) btn.disabled = true;
    typing++; cur = -1;
    field.value = ''; field.dataset.ai = ''; grow();
    aiBar.hidden = true;
    bar.classList.remove('ai-busy', 'ai-done', 'ai-send');
    shell.classList.add('is-interview');
    const bot = bar.querySelector('.ah-bot') || bar;
    const hideBot = () => {
      bot.hidden = true;
      bot.removeAttribute('data-ah-ai');
      bot.setAttribute('aria-hidden', 'true');
      bot.classList.remove('is-bot-out', 'is-bot-in');
    };
    const swapBody = () => {
      box.innerHTML = '<div class="ah-iv-chat" id="ahIvChat" aria-live="polite"></div>';
      box.classList.remove('is-chat-out');
      bar.hidden = false;
      field.placeholder = 'Ответьте на вопрос или напишите «не знаю»';
      field.setAttribute('aria-label', 'Ответ на вопрос собеседования');
      ivSetProgress(1);
      ivAppend(ivAiHtml(IV_DOTS, 'iv-thinking'));
      ivStart();
    };
    if (REDUCE) { hideBot(); swapBody(); return; }
    bot.classList.add('is-bot-out');
    box.classList.add('is-chat-out');
    setTimeout(() => {
      if (!interviewOn) { bot.classList.remove('is-bot-out'); box.classList.remove('is-chat-out'); return; }
      hideBot(); swapBody();
    }, 260);
  }
  bar.onclick = aiBar.onclick = ev => {
    if (interviewOn) return;
    if (ev.target.closest('[data-ah-ai]')) { draft(); return; }
    const g = ev.target.closest('[data-ah-ai-go]');
    if (g) { cur = (cur + +g.dataset.ahAiGo + drafts.length) % drafts.length; typeIn(drafts[cur]); return; }
    if (ev.target.closest('[data-ah-ai-clear]')) { typing++; field.value = ''; field.dataset.ai = ''; grow(); aiBar.hidden = true; field.focus(); }
  };
  box.onclick = ev => {
    const fb = ev.target.closest('.bw.failed');
    if (fb) { const t = fb.querySelector('.b').textContent; fb.remove(); send(t); return; }
    const o = ev.target.closest('[data-ah-opt]');
    if (o) { send(o.textContent, o); return; }
    const pgo = ev.target.closest('[data-ah-prep-open]');
    if (pgo) { enterInterview(pgo); return; }
    if (ev.target.closest('[data-ah-chat-leave]')) {
      if (!confirm('Выйти из чата на hh? Вернуться в него будет нельзя.')) return;
      post(api + '/leave', {}).then(() => { CH.items = CH.items.filter(x => x !== c); syncLive(); renderChats(); if (pane) closePane(); else if (typeof close === 'function') close(); }).catch(e => toast(e.message));
    }
  };
  bar.onsubmit = ev => {
    ev.preventDefault();
    if (interviewOn) {
      const t = field.value.trim();
      if (t && !interviewBusy && !interviewDone) ivAnswer(t);
      return;
    }
    const f = field, text = f.value.trim();
    if (!text) return;
    typing++; f.value = ''; f.dataset.ai = ''; aiBar.hidden = true; grow();
    bar.classList.remove('ai-send'); void bar.offsetWidth; bar.classList.add('ai-send'); // талисман подпрыгивает вместе с самолётиком
    send(text, bar.querySelector('.send')).catch(() => { if (!f.value) { f.value = text; grow(); } });
  };
  const read = async () => {
    const r = await fetch(api + (c.external_id ? '?external_id=' + encodeURIComponent(c.external_id) : ''), { headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || 'Сервер не ответил');
    return d;
  };
  const optsHtml = d => (d.options || []).length ? '<div class="chips c-opts">' + d.options.map(o => '<button type="button" class="chip" data-ah-opt>' + esc(o) + '</button>').join('') + '</div>' : '';
  const keyOf = m => (m.mine ? 1 : 0) + '|' + m.time + '|' + m.text;
  // новое в открытом диалоге дописываем снизу: поле ввода, анкета и прокрутка не трогаются
  function live(known, at) {
    const mine = CH.refreshOpen = async () => {
      if (!box.isConnected) { if (CH.refreshOpen === mine) CH.refreshOpen = null; return; }
      if (interviewOn) return; // в режиме собеседования лента чата спрятана
      if (c.platform !== 'telegram' && c.time === at) return; // hh: в списке ничего не изменилось
      const d = await read().catch(() => null);
      if (!d || !box.isConnected) return;
      at = c.time;
      const fresh = (d.messages || []).filter(m => !known.has(keyOf(m)));
      const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
      fresh.forEach(m => {
        known.add(keyOf(m));
        const i = m.mine ? pending.indexOf(m.text.trim()) : -1;
        if (i >= 0) { pending.splice(i, 1); return; } // этот пузырь уже на экране
        tail().insertAdjacentHTML('beforebegin', bubble(m, c));
      });
      c.readTime = c.time;
      if (c.unread) { c.unread = 0; syncLive(); renderChats(); }
      const st = chatStatus(c), tag = document.getElementById('ahChatSt');
      if (tag) { tag.className = 'ah-st ah-st-' + st.cls; tag.textContent = st.label; }
      if (!fresh.length) return;
      box.querySelector('.c-opts')?.remove();
      tail().insertAdjacentHTML('beforebegin', optsHtml(d));
      bar.hidden = !d.writable;
      if (bottom) scroll();
    };
  }
  try {
    const d = await read();
    if (!box.isConnected) return; // пока грузилось, открыли другой диалог
    c.unread = 0; c.readTime = c.time; syncLive(); renderChats();
    const entry = entry0 || d.application;
    AH.openEntry = entry || null;
    chatEntry = entry || null;
    if (appBtn) appBtn.hidden = !chatEntry;
    const msgs = d.messages || [], sent = entry && entry.cover_letter || '';
    // письмо обычно уже лежит в переписке — копию из журнала показываем, только если его там нет
    const flat = t => t.replace(/\s+/g, ' ').trim(), own = sent && msgs.find(m => m.mine && flat(m.text) === flat(sent));
    if (own) own.letter = true;
    const letter = sent && !own ? bubble({ mine: true, letter: true, text: sent, time: entry.applied_at }, c) : '';
    if (!task && c.state !== 'rejected' && (task = formInMessages(msgs))) CH.cur = { c: c, task: task };
    live(new Set(msgs.map(keyOf)), c.time);
    const invited = c.state === 'invited' || (!!entry && entry.stage === 'interview' && c.state !== 'rejected' && c.state !== 'hired');
    const invite = invited ? '<div class="bw iv ah-invite" id="ahInvite">' +
      '<div class="iv-line"><span class="iv-ava ah-invite-ava" aria-hidden="true">' +
      '<span class="ah-invite-bot">' + buddy('hr', 'idle') + '</span>' +
      '<span class="ah-invite-env"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/></svg><i></i><i></i></span>' +
      '</span><div class="b"><span class="ah-invite-txt">Могу потренировать перед собеседованием: задам вопросы по вакансии и разберу ответы.</span>' +
      (entry ? '<button type="button" class="ah-invite-link" data-ah-prep-open><span>Подготовиться к собеседованию</span>' + icon('arrow', 13) + '</button>' : '') +
      '</div></div><div class="b-time">Интервьюер</div></div>' : '';
    box.innerHTML = letter + msgs.map(m => bubble(m, c)).join('') + optsHtml(d) +
      '<div class="ah-chat-tail">' + (d.writable ? '' : '<p class="ah-d-stage-hint ah-sleep-hint">' + kase('sleep') + '<span>В этот чат писать нельзя — Кейс отдыхает.</span></p>') +
      invite +
      (c.platform === 'headhunter' ? '<button type="button" class="ah-link ah-chat-leave" data-ah-chat-leave>Выйти из чата</button>' : '') + '</div>';
    bar.hidden = !d.writable;
    box.removeAttribute('aria-busy');
    if (task) {
      const host = new URL(task.url).host;
      const at = [...box.querySelectorAll('.bw')].reverse().find(n => n.textContent.includes(host)) || tail().previousElementSibling;
      const el = '<div class="ah-act" id="ahFormBox" role="group" aria-label="Анкета"></div>';
      if (at) at.insertAdjacentHTML('afterend', el); else tail().insertAdjacentHTML('beforebegin', el);
      paintAct(true);
    }
    const bws = box.querySelectorAll('.bw, .c-opts .chip');
    bws.forEach((n, i) => n.style.setProperty('--d', Math.max(0, i - bws.length + 8) * 45 + 'ms')); // каскадом — только последние
    scroll();
    const last = msgs[msgs.length - 1];
    if (d.writable && last && !last.mine && c.state !== 'rejected' && !field.value && !(task && formStateOf(task) === 'gone')) draft(); // работодатель написал последним — агент сразу готовит ответ
  } catch (e) {
    box.innerHTML = '<div class="ah-empty"><b>Не открылось</b><p>' + esc(e.message) + '</p></div>';
  }
}

export function markOpenRow() {
  $$('[data-ah-chat].on').forEach(n => n.classList.remove('on'));
  if (CH.open) $$('#ahChatList [data-ah-chat="' + CH.open.replace(/"/g, '') + '"]').forEach(n => n.classList.add('on'));
}

export function closePane() {
  const pane = document.getElementById('ahPane');
  CH.open = ''; AH.openEntry = null;
  if (pane) pane.innerHTML = paneEmptyHtml();
  markOpenRow();
}
