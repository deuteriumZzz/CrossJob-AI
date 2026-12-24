'use strict';
/* Чаты hh и напоминания молчащим. */

const CHAT = { items: [], next: '', busy: false };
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
      try { field.value = await chatApi('draft', { chat_id: c.id }); field.placeholder = 'ИИ не предложил текст, напишите сами'; }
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
