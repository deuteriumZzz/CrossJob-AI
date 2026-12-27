/* Обработчики нажатий и ввода. */

import { AH } from './common.js';
import { loadData } from './loading.js';
import { AN, loadAnalytics, refreshLayer, setPeriod } from './analytics.js';
import { CH, SETTINGS_TAB, actOf, chatTaskOf, loadChats, loadForms } from './chat-data.js';
import { editAnswer, runForm, sendForm, saveAnswer } from './activity.js';
import { AG } from './agent-branches.js';
import { journalChat, openJournal } from './agent-feed.js';
import { chatByKey, chatsListHtml, deleteChat, openChatMenu, openNeed, renderChats } from './chat-list.js';
import { closePane, openChat } from './chat-pane.js';
import {
  applyAnyway, downloadIcs, findEntry, openDetail, post, prep, quiz, quizCheck, setFeedback,
  setStage,
} from './detail.js';
import { toast } from './toast.js';

export function onDocClick(e) {
  const target = e.target;
  if (!target || !target.closest) return;
  const appEl = target.closest('[data-ah-app]');
  if (appEl && !target.closest('.k-sheet, .k-page')) {
    const key = appEl.dataset.ahApp || '';
    const idx = key.indexOf(':');
    const entry = findEntry(key.slice(0, idx), key.slice(idx + 1));
    if (entry) { e.preventDefault(); openDetail(entry); }
    return;
  }
  const pick = (sel, fn) => { const n = target.closest(sel); if (n) { fn(n); return true; } return false; };
  if (pick('[data-ah-chat-del]', n => deleteChat(n.dataset.ahChatDel))) return;
  if (pick('[data-ah-period]', n => setPeriod(n.dataset.ahPeriod))) return;
  if (pick('[data-ah-stage]', n => setStage(n.dataset.ahStage))) return;
  if (pick('[data-ah-fb]', n => setFeedback(n.dataset.ahFb))) return;
  if (pick('[data-ah-chat]', n => {
    const c = chatByKey(n.dataset.ahChat); if (!c) return;
    // из шторки или слоя Аналитики — сначала к Общению, чат откроется в ней
    if (n.closest('.ov')) { if (typeof closeAll === 'function') closeAll(); const st = document.getElementById('stats'); if (st && st.hidden && typeof window.show === 'function') window.show('stats'); }
    openChat(c);
  })) return;
  if (pick('[data-ah-action="pane-close"]', closePane)) return;
  if (pick('[data-ah-journal]', () => openJournal())) return;
  if (pick('[data-ah-jopen]', n => { const e = AG.events.find(x => String(x.id) === n.dataset.ahJopen), c = e && journalChat(e); if (c) { if (typeof close === 'function') close(); openChat(c); } })) return;
  if (pick('[data-ah-fq]', editAnswer)) return;
  if (pick('[data-ah-fqa]', n => { n.closest('.ah-fq-ask').classList.add('busy'); saveAnswer(+n.dataset.ahFqa, n.dataset.v); })) return;
  if (pick('[data-ah-act-toggle]', n => { const box = n.closest('.ah-act'), a = CH.cur && actOf(CH.cur.task.url); if (!a) return; a.open = !a.open; box.classList.toggle('open', a.open); n.setAttribute('aria-expanded', a.open); })) return;
  if (pick('[data-ah-form-run]', n => { const c = chatByKey(n.dataset.ahFormRun), t = CH.cur && CH.cur.c === c ? CH.cur.task : c && chatTaskOf(c); if (t) runForm(c, t, n.dataset.ahFormLogin); })) return;
  if (pick('[data-ah-form-send]', n => sendForm(n.dataset.ahFormSend))) return;
  if (pick('[data-ah-form-open]', n => { post('/api/forms/open', { link: n.dataset.ahFormOpen }).then(() => { toast('Анкета открыта в Chrome. Проверьте и нажмите «Отправить»'); loadForms(); }).catch(e => toast(e.message)); })) return;
  if (pick('[data-ah-form-mark]', n => { post('/api/forms/mark', { link: n.dataset.link, state: n.dataset.ahFormMark }).then(loadForms).catch(e => toast(e.message)); })) return;
  if (pick('[data-ah-connect]', n => { const tab = SETTINGS_TAB[n.dataset.ahConnect]; if (typeof window.show === 'function') window.show('set'); setTimeout(() => { try { window.CJSettingsHub.openTab(tab); } catch (err) { /* ignore */ } }, 80); })) return;
  if (pick('[data-ah-chat-kind]', n => { CH.kind = n.dataset.ahChatKind; renderChats(); })) return;
  const actEl = target.closest('[data-ah-action]');
  if (!actEl) return;
  const action = actEl.dataset.ahAction;
  if (action === 'retry') { AN.error = ''; AH.error = ''; refreshLayer(); loadAnalytics(); loadData(true); return; }
  if (action === 'apply-anyway') { applyAnyway(); return; }
  if (action === 'ics') { downloadIcs(); return; }
  if (action === 'prep') { prep(actEl); return; }
  if (action === 'quiz') { quiz(actEl); return; }
  if (action === 'quiz-check') { quizCheck(actEl); return; }
  if (action === 'need') { openNeed(); return; }
  if (action === 'chats-retry') { CH.errors = {}; loadChats(); return; }
  if (action === 'remind') { try { if (typeof ACT !== 'undefined' && ACT.remind) ACT.remind(); } catch (err) { /* ignore */ } return; }
}

export function onDocInput(e) {
  if (e.target && e.target.id === 'ahChatQ') {
    CH.q = e.target.value;
    const list = document.getElementById('ahChatList');
    const tmp = document.createElement('div');
    tmp.innerHTML = chatsListHtml();
    const fresh = tmp.querySelector('#ahChatList');
    if (list && fresh) list.innerHTML = fresh.innerHTML;
    return;
  }
}

export function onDocContextMenu(e) {
  const item = e.target?.closest?.('#ahChatList .ah-chat-item');
  const btn = item?.querySelector('[data-ah-chat]');
  if (!btn) return;
  const c = chatByKey(btn.dataset.ahChat);
  if (c) openChatMenu(e, c);
}
