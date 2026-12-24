/* Агент LinkedIn в настройках площадки: кто он, что делает сейчас и чему научился (/api/linkedin/agent).
   Слова о работе — те же, что на карточках Главной (home/doing.js). */

import { esc } from './common.js';
import { buddy } from './buddy.js';

const LA = { data: null };
const MOOD = { ok: 'done', no: 'oops' };
const said = () => { const n = LA.data && LA.data.now; if (!n) return null; const t = doingText(n); return [MOOD[t.tone] || 'work', t.title, t.job]; };

export function linkedinAgentHtml() {
  const d = LA.data, s = said() || ['idle', 'Жду хода LinkedIn', ''];
  const open = d ? d.questions : 0;
  return '<div class="sh-li-agent" data-li-agent>' + buddy('linkedin', s[0], 'Агент LinkedIn') +
    '<div><b>' + esc(s[1]) + '</b><p>' + esc(s[2] || 'Сам заполняет анкеты Easy Apply: прикладывает английское резюме, пишет письмо и отвечает на вопросы. Чего не знает, не выдумывает.') + '</p>' +
    (d ? '<div class="sh-li-facts"><span>помнит <b>' + plural(d.learned, 'ответ', 'ответа', 'ответов') + '</b>, которые приняли анкеты</span><span>отправлено <b>' + plural(d.sent, 'отклик', 'отклика', 'откликов') + '</b></span>' +
      (open ? '<span class="warn"><b>' + plural(open, 'вопрос', 'вопроса', 'вопросов') + '</b> ждёт ответа в настройках Кейса</span>' : '') + '</div>' : '') + '</div></div>';
}

function paint() {
  const box = document.querySelector('[data-li-agent]');
  if (!box) return;
  const html = linkedinAgentHtml();
  if (box.dataset.sig !== JSON.stringify(LA.data)) { box.outerHTML = html; document.querySelector('[data-li-agent]').dataset.sig = JSON.stringify(LA.data); }
}

const seen = sel => { const n = document.querySelector(sel); return !!n && n.offsetParent !== null; };
async function tick() {
  if (!document.hidden && seen('[data-li-agent]')) {
    try {
      const r = await fetch('/api/linkedin/agent');
      if (r.ok) { LA.data = await r.json(); paint(); }
    } catch (e) { /* сервер недоступен — оставляем, что было */ }
  }
  setTimeout(tick, 3000);
}
window.addEventListener('cj:live-ready', tick, { once: true });
