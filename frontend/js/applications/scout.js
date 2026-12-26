/* Сыщик: каналы Telegram и сайты компаний. Рассказывает только о своём поиске и находках;
   что происходит на самих площадках, говорят их карточки (home/doing.js). */

import { esc, fmtDate, icon } from './common.js';
import { buddy } from './buddy.js';
import { AG } from './agent-branches.js';

export const SC = { items: [], today: { company: 0, channel: 0, post: 0 }, loaded: false };

const LOOK = { channels: 'Читаю канал', new_channels: 'Проверяю новый канал', sites: 'Осматриваю сайт', boards: 'Листаю вакансии на сайтах компаний', emails: 'Ищу почту компаний', links: 'Открываю ссылку из поста' };
export const FOUND = { company: 'Нашёл компанию', channel: 'Нашёл канал' }; // вакансии — только в меню: их и так видно в Telegram
const KIND_IC = { company: 'layers', channel: 'send', post: 'paper' };
export const kindIcon = (kind, size) => icon(KIND_IC[kind], size);

// строка «что делает»: [действие, где именно]
export function scoutSays(b) {
  const n = b.now;
  if (!n) return [b.text, ''];
  if (n.stage === 'look') return [LOOK[n.what], [n.name, n.of ? n.n + ' из ' + n.of : ''].filter(Boolean).join(' · ')];
  if (n.stage === 'read') return ['Читаю вакансию', [n.role, n.company].filter(Boolean).join(', ')];
  return ['Выхожу на поиск', 'каналы и сайты компаний'];
}

export async function loadScout() {
  const r = await fetch('/api/scout', { headers: { Accept: 'application/json' } });
  if (!r.ok) return [];
  const d = await r.json(), known = new Set(SC.items.map(x => x.kind + x.link + x.name));
  const fresh = SC.loaded ? d.items.filter(x => FOUND[x.kind] && !known.has(x.kind + x.link + x.name)) : []; // найденное до открытия — не новость
  Object.assign(SC, d, { loaded: true });
  return fresh;
}

export const findHtml = (x, i) => '<a class="sc-find k-' + x.kind + '" style="--i:' + i + '" href="' + esc(x.link) + '" target="_blank" rel="noopener noreferrer"><i>' + kindIcon(x.kind, 15) + '</i>' +
  '<span><b>' + esc(x.name) + '</b><small>' + esc([x.about, fmtDate(x.at, true)].filter(Boolean).join(' · ')) + '</small></span></a>';

ACT.scout = async () => {
  const b = AG.branches.find(x => x.key === 'search') || { state: 'off', text: 'Поиск на паузе' };
  const [title, where] = scoutSays(b);
  sheet('Сыщик', '<div class="lk is-fresh"><div class="lk-hero h-search">' + buddy('search', b.state === 'on' ? 'work' : 'idle', 'Сыщик') + '<div class="lk-say"><b>' + esc(title) + '</b>' + (where ? '<p>' + esc(where) + '</p>' : '') + '</div></div><div id="scFinds">' + spinner('Загружаю…') + '</div></div>', { sub: 'каналы и сайты компаний' });
  try { await loadScout(); } catch (e) { /* покажем, что уже знаем */ }
  const box = document.getElementById('scFinds');
  if (!box) return;
  const t = SC.today, fact = (n, w) => '<span><b class="mono">' + n + '</b>' + w + '</span>';
  box.innerHTML = '<div class="cap">СЕГОДНЯ</div><div class="lk-facts">' + fact(t.company, 'компаний') + fact(t.channel, 'каналов') + fact(t.post, 'вакансий') + '</div>' +
    '<div class="cap">НАХОДКИ ЗА НЕДЕЛЮ</div>' + (SC.items.length ? '<div class="sc-list">' + SC.items.map(findHtml).join('') + '</div>' : '<p class="hint">За неделю новых находок нет.</p>');
};
