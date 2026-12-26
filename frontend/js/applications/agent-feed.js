/* Чем агент занят сейчас и его журнал. */

import { esc, icon } from './common.js';
import { CH, chatTaskOf } from './chat-data.js';
import { post } from './detail.js';
import { toast } from './toast.js';
import { AG, hop, kaseX, paintTrees, runBtn, seatOf, treeHtml } from './agent-branches.js';
import { chatByKey, chatTime, renderChats } from './chat-list.js';
import { buddy, buddyMood, kase } from './buddy.js';
import { troupe } from './troupe.js';
import { announceWork } from './crew.js';

export function nowHtml() {
  const last = AG.events[AG.events.length - 1];
  const fresh = last && Date.now() - new Date(last.at) < 15 * 60e3;
  const mood = AG.now ? (AG.now.kind === 'form' ? 'pen' : 'think') : fresh && /^(Нужна|Не смог|Не узнал|Форма просит)/.test(last.text) ? 'oops' : 'idle';
  const t = AG.now ? AG.now.text : fresh ? last.text : 'Кейс на месте';
  const sub = AG.now ? AG.now.step || 'работает…' : fresh ? (last.why || chatTime(last.at)) : AG.events.length ? 'что делал и почему' : 'всё, что делает агент, видно здесь';
  const seat = AG.branches.find(x => x.key === AG.seat);
  const head = seat && seat.key === 'bot' && seat.state === 'on' && !AG.now ? seat.text : t; // о других агентах говорят они сами
  const botB = AG.branches.find(x => x.key === 'bot');
  const face0 = AG.now || mood === 'oops' || !botB ? mood : buddyMood(botB);
  return '<button type="button" class="ah-now' + (AG.now ? ' is-busy' : '') + '" data-ah-journal title="Что делает агент">' + kase(face0) + '<span><b>' + esc(head) + '</b><small>' + esc(sub) + '</small></span></button>' + runBtn(botB, 'агента') +
    '<button type="button" class="ah-btn ghost sq" data-act="kase-set" title="Настройки Кейса" aria-label="Настройки Кейса">' + icon('cog', 16) + '</button>';
}

const RAN = { bot: ['Агент отвечает в чатах', 'Агент чатов остановлен'], mail: ['Почтальон начал работу', 'Почтальон остановлен'], form: ['Планшет начал работу', 'Планшет остановлен'] };
ACT['agent-run'] = async b => {
  const key = b.dataset.agent, on = !!b.dataset.on;
  b.disabled = true;
  try {
    await post('/api/agents/' + key + '/' + (on ? 'start' : 'stop'), {});
    toast(RAN[key][on ? 0 : 1]);
  } catch (e) { toast(e.message); }
  b.disabled = false;
  loadAgent();
  if (document.getElementById('coBody')) coLoad().then(coRefresh, () => {});
};

export async function loadAgent() {
  let was = [];
  clearTimeout(AG.timer);
  try {
    const r = await fetch('/api/agent/journal?since=' + AG.since, { headers: { Accept: 'application/json' } });
    if (r.ok) {
      const d = await r.json();
      AG.events = AG.events.concat(d.events || []).slice(-80);
      if (AG.events.length) AG.since = AG.events[AG.events.length - 1].id;
      AG.now = d.now || null;
      was = AG.branches;
      AG.branches = d.branches || [];
    }
  } catch (e) { /* без журнала Кейс просто «на месте» */ }
  const slot = document.getElementById('ahNow');
  const from = AG.seat;
  AG.seat = seatOf();
  const key = JSON.stringify([AG.now, AG.since, AG.branches, AG.seat]);
  if (key !== AG.key) {
    const had = !!AG.key, old = kaseX(); AG.key = key;
    if (slot) { slot.innerHTML = nowHtml(); if (had || AG.events.some(e => e.kind === 'bot')) renderChats(); }
    paintTrees();
    if (had && from !== AG.seat) hop(old);
  }
  troupe().then(fresh => announceWork(was, fresh));
  const busy = AG.now || AG.branches.some(x => x.state === 'on');
  clearTimeout(AG.timer); // два обновления разом не должны заводить два опроса
  if (slot || document.querySelector('[data-ag-tree], #tabs, [data-ag-chips]')) AG.timer = setTimeout(loadAgent, document.hidden ? 20000 : busy ? 3000 : 8000);
}

export function openJournal() {
  const ic = { form: 'paper', draft: 'chat', learn: 'edit', bot: 'reply' };
  const rows = AG.events.slice().reverse().map(e => '<li class="ah-j-row"><span class="ah-j-ic">' + icon(ic[e.kind] || 'spark', 15) + '</span><span class="ah-j-t"><b>' + esc(e.text) + '</b>' +
    (e.why ? '<span class="ah-j-why">' + icon('spark', 11) + esc(e.why) + '</span>' : '') + '<small>' + esc(chatTime(e.at)) + (e.conf != null ? ' · уверенность ' + e.conf + '%' : '') + '</small></span>' +
    (journalChat(e) ? '<button type="button" class="ah-btn ghost sq" data-ah-jopen="' + esc(String(e.id)) + '" aria-label="Открыть чат">' + icon('up', 13) + '</button>' : '') + '</li>').join('');
  const now = AG.now ? '<div class="ah-j-now">' + (AG.now.kind === 'form' ? buddy('form', 'work') : kase('think')) + '<span><b>' + esc(AG.now.text) + '</b><small>' + esc(AG.now.step || '') + '</small></span></div>' : '';
  window.open('<div class="sh-head"><span class="ah-j-head">' + kase(AG.now ? 'pen' : 'idle') + '</span><div class="grow"><h3>Что делает агент</h3><span class="sub">каждое решение и почему так</span></div><button type="button" class="sq" data-close aria-label="Закрыть">' + icon('close', 18) + '</button></div>' +
    '<div class="sh-body"><div class="ag-wrap" data-ag-tree="big">' + treeHtml(true) + '</div>' + now + (rows ? '<ol class="ah-j">' + rows + '</ol>' : '<div class="ah-empty"><b>Пока тихо</b><p>Здесь появятся ответы и анкеты Кейса с причинами.</p></div>') + '</div>', { cls: 'tall', label: 'Что делает агент' });
}

export function journalChat(e) {
  if (e.chat && e.chat.includes(':')) return chatByKey(e.chat);
  return e.link ? CH.items.find(c => (chatTaskOf(c) || {}).url === e.link) : null;
}
