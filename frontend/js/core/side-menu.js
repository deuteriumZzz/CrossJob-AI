'use strict';
/* Левое меню на компьютере. */

/* ---------- компьютер: левое меню ----------
   Разделы с цифрой на «Откликах» (сколько чатов hh ждут вас), «Сегодня», воронка и тема.
   На телефоне карточки остаются на главной, меню — нижней панелью. */
const WIDE = matchMedia('(min-width:1024px)');
function sideNeed() {
  const tab = $('#tabs [data-tab="stats"]'); if (!tab) return;
  const n = (CHAT.items || []).filter(c => chatKind(c) === 'need').length;
  let b = $('.tbadge', tab);
  if (!b) { b = el('<b class="tbadge mono"></b>'); $('svg', tab).after(b); }
  b.textContent = n > 99 ? '99+' : n; b.hidden = !n;
  $$('[data-need]').forEach(x => { x.textContent = n; x.hidden = !n; }); // колокольчик «Действия» — то же число
  tab.setAttribute('aria-label', n ? `Общение, ждут ответа: ${n}` : 'Общение');
}
const themeLabel = () => document.documentElement.dataset.theme === 'dark' ? [ic('moon', 18), 'Тёмная тема'] : [ic('spark', 18), 'Светлая тема'];
ACT['theme-flip'] = () => {
  ST.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  const [i, t] = themeLabel(), b = $('#sideTheme'); if (b) b.innerHTML = `${i}<span>${t}</span>`;
};
// карточки .plan (подсказка по запросам): на компьютере — внизу меню, на телефоне — на главной
function sidePlace() {
  const low = $('#sideCards'), colB = $('#home .colB'); if (!low || !colB) return;
  $$('.card.plan', WIDE.matches ? colB : low).forEach(c => (WIDE.matches ? low : colB).append(c));
}
function sideBuild() {
  const tabs = $('#tabs'); if (!tabs || $('#sideLow', tabs)) return;
  // «Аналитика» — слой, который выезжает из меню поверх раздела (applications/analytics.js)
  $('[data-tab="co"]', tabs).insertAdjacentHTML('afterend', `<button type="button" class="tab side-only" data-act="analytics" aria-label="Аналитика">${ic('stats', 22)}<span>Аналитика</span></button>`);
  const [i, t] = themeLabel();
  tabs.insertAdjacentHTML('beforeend', `<div id="sideLow" class="side-only"><div id="sideCards"></div>
    <button type="button" id="sideTheme" class="side-theme" data-act="theme-flip">${i}<span>${t}</span></button></div>`);
  sidePlace();
  WIDE.addEventListener('change', sidePlace);
  window.CJAppsHub?.watchTree?.(); // агенты у разделов меню — сразу, не дожидаясь списка чатов
  ACT.need = () => { show('stats'); window.CJAppsHub?.openNeed?.(); }; // «Действия» — «Нужно действие» из всей переписки
}
