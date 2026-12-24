'use strict';
/* Отсеянные вакансии, задачи из писем и дубли. */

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
  if (found && !$('.dup', post)) $('.nsig', post)?.insertAdjacentHTML('afterend', `<div class="dup">вы уже откликались в «${esc(found)}» на hh</div>`);
  if (post && /вступительн\S* взнос|оплат\S* обучени|внести депозит|whats ?app|инвестиц\S* не требу|доход без опыта/i.test(text) && !$('.warn', post))
    $('.nsig', post)?.insertAdjacentHTML('afterend', '<div class="dup warn">Похоже на мошенничество. Проверьте компанию до ответа</div>');
}
