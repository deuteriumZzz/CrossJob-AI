'use strict';
/* Истории «Как это работает». */

const STORIES = [
  ['Читает вакансии', 'Агент берёт свежие вакансии с подключённых площадок и сверяет их с вашими должностями и фильтрами.', '#FF2E3D'],
  ['Отсеивает лишнее', 'ИИ сравнивает вакансию с резюме и записывает, почему пропустил. Список — в «Аналитике».', '#FFB020'],
  ['Пишет письмо', 'Стиль, тон и контакты для письма задаются в «Настройки → Отбор вакансий».', '#30D46C'],
  ['Зовёт вас', 'Анкеты, тесты и вопросы работодателей попадают в «Общение».', '#7FB6FF'],
];
const STO = { i: 0, t: null };
function openStories() {
  open(`<div class="stories"><div class="sbars">${STORIES.map(() => '<i><b></b></i>').join('')}</div><button type="button" class="sq sclose" data-close aria-label="Закрыть">${ic('x', 18)}</button><div class="sstage" id="sst"></div><button type="button" class="snav l" data-act="st-go" data-d="-1" aria-label="Назад"></button><button type="button" class="snav r" data-act="st-go" data-d="1" aria-label="Дальше"></button></div>`, { kind: 'full', label: 'Как это работает', onClose: () => clearTimeout(STO.t) });
  STO.i = 0; storyGo();
}
function storyGo() {
  clearTimeout(STO.t);
  const [t, d, c] = STORIES[STO.i], arts = ['news', 'funnel', 'news', 'q'];
  $$('.sbars i').forEach((b, k) => { b.className = k < STO.i ? 'done' : k === STO.i ? 'run' : ''; });
  $('#sst').innerHTML = `<div class="slide" style="--c:${c}"><svg class="sart" viewBox="0 0 80 80" aria-hidden="true">${ART[arts[STO.i]]}</svg><span class="cap">${STO.i + 1} ИЗ ${STORIES.length}</span><h2>${t}</h2><p>${d}</p></div>`;
  STO.t = setTimeout(() => storyStep(1), 5000);
}
function storyStep(d) { const n = STO.i + d; if (n < 0) return; if (n >= STORIES.length) { close(); return; } STO.i = n; storyGo(); }
