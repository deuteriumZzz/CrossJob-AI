'use strict';
/* Строка «что делаю сейчас» на карточках площадок. Слова одни на всех, а место у каждой
   своё: предмет, вписанный в её рисунок (вид — css/doing.css). Данные с сервера:
   /api/activity у пяти площадок, у hh — события его модуля через сцену. */

const DOING_SAY = {
  search: ['Ищу вакансии'],
  read: ['Читаю вакансию'],
  letter: ['Пишу письмо'],
  pause: ['Выжидаю перед откликом'],
  form: ['Заполняю анкету'],
  answers: ['Кейс отвечает боту'],
  ask: ['Не знаю ответа, пропускаю', 'no'],
  skip: ['Не подошла', 'no'],
  sent: ['Отклик отправлен', 'ok'],
  ready: ['Подходит, не отправляю', 'ok'],
  fail: ['Отклик не ушёл', 'no'],
};
function doingText(n) {
  const [title, tone = ''] = DOING_SAY[n.stage] || DOING_SAY.search;
  const step = n.stage === 'form' && n.step ? ', шаг ' + n.step : '';
  return { title: title + step, tone, job: [n.role, n.company].filter(Boolean).join(', '), reason: n.reason || '' };
}

const Doing = (() => {
  // где стоит предмет: x, y, ширина — в координатах рисунка площадки
  const PLACE = {
    scene: [715, 598, 570], habrCard: [790, 165, 440], linkedinCard: [130, 108, 430],
    avitoCard: [1120, 68, 362], geekjobCard: [770, 672, 780], getmatchCard: [690, 730, 640],
  };
  const HOLD_MS = 6000; // итог по вакансии держим: следующий шаг начинается сразу за ним
  const cards = {}; // id → { box, source, seen, hold, until }
  let timer = 0;

  function place(id) {
    const { root, box } = cards[id], vb = root.querySelector('svg')?.viewBox.baseVal, W = root.clientWidth, H = root.clientHeight;
    if (!vb || !W) return;
    const strip = W / H < 1.3; // узкая карточка: рисунок обрезан, места нет — строка внизу
    box.classList.toggle('is-strip', strip);
    if (strip) { box.style.cssText = ''; return; }
    const s = Math.max(W / vb.width, H / vb.height), [x, y, w] = PLACE[id];
    const width = Math.min(w * s, W - 24), left = (x - vb.x) * s + (W - vb.width * s) / 2;
    box.style.cssText = `width:${width}px;left:${Math.max(12, Math.min(left, W - width - 12))}px`;
    const top = (y - vb.y) * s + (H - vb.height * s) / 2; // длинная причина растёт вверх, а не за край карточки
    box.style.top = Math.max(12, Math.min(top, H - box.offsetHeight - 14)) + 'px';
  }

  function show(id, now) {
    const root = document.getElementById(id);
    if (!root || !now) return;
    let c = cards[id];
    if (!c || c.root !== root) {
      c = cards[id] = { ...c, root };
      new ResizeObserver(() => c.box && place(id)).observe(root);
    }
    if (now.last && now.last.at !== c.seen) { c.seen = now.last.at; c.hold = now.last; c.until = Date.now() + HOLD_MS; }
    const t = doingText(c.hold && Date.now() < c.until ? c.hold : now), sig = JSON.stringify(t);
    if (!c.box) {
      c.box = document.createElement('div');
      c.box.className = 'doing doing--' + id;
      root.append(c.box);
    }
    if (c.sig === sig) return;
    c.sig = sig;
    c.box.dataset.tone = t.tone;
    c.box.innerHTML = '<b>' + esc(t.title) + '</b>' + (t.job ? '<span>' + esc(t.job) + '</span>' : '') + (t.reason ? '<em>' + esc(t.reason) + '</em>' : '');
    place(id);
  }

  function hide(id) {
    const c = cards[id];
    if (!c) return;
    c.box?.remove(); c.box = c.sig = c.source = c.hold = null;
  }

  async function tick() {
    clearTimeout(timer);
    const on = Object.entries(cards).filter(([, c]) => c.source);
    if (!on.length) return;
    if (!document.hidden && on.some(([, c]) => c.root.offsetWidth)) {
      try {
        const r = await fetch('/api/activity');
        if (r.ok) { const all = await r.json(); on.forEach(([id, c]) => c.source && all[c.source] && show(id, all[c.source])); }
      } catch (e) { /* сервер недоступен — оставляем, что было */ }
    }
    timer = setTimeout(tick, 2000);
  }

  // площадка работает: показать строку и обновлять, пока не остановится
  function watch(id, source) {
    if (cards[id]?.source) return;
    show(id, { stage: 'search' });
    cards[id].source = source;
    tick();
  }

  return { show, hide, watch };
})();
