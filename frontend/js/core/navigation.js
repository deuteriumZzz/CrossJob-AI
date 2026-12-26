'use strict';
/* Тема и вкладки. */

function applyTheme() {
  const was = localStorage.getItem('cj-theme');
  localStorage.setItem('cj-theme', ST.theme);
  // окно приложения память страницы не хранит: выбор помнит сервер и отдаёт его в адресе (?theme=)
  if (was && was !== ST.theme) fetch('/api/settings/theme', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: ST.theme }) }).catch(() => {});
  const dark = ST.theme === 'dark' || (ST.theme === 'sys' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => ST.theme === 'sys' && applyTheme());

/* ---------- вкладки ---------- */
const TABS = [['home', 'Главная', 'home'], ['resume', 'Резюме', 'resume'], ['stats', 'Общение', 'chat'], ['co', 'Компании', 'building'], ['set', 'Настройки', 'cog']];
let cur = null;
const ONSHOW = {}; // вкладка, которая рисует себя сама при открытии (например «Компании»)
function renderTabs() {
  $('#tabs').innerHTML = `<div class="brand"><b>Cross</b>Job</div><i class="lens"></i>` + TABS.map(([k, n, i]) => `<button type="button" class="tab" data-tab="${k}" aria-label="${n}">${ic(i, 22)}<span>${n}</span><i class="tdot" data-dot="${k}"></i></button>`).join('');
}
function show(v) {
  closeAll();
  if (cur === v) { $('#' + v).scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' }); return; }
  cur = v;
  $$('.scr').forEach(s => { const on = s.id === v; s.hidden = !on; if (on) { s.scrollTop = 0; restart(s, 'in'); } });
  $$('.tab').forEach(b => { const on = b.dataset.tab === v; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  moveLens(true);
  ONSHOW[v]?.();
}
function moveLens(sweep) {
  const nav = $('#tabs'), lens = $('.lens', nav), tabs = $$('.tab', nav).filter(t => t.offsetParent), i = tabs.findIndex(t => t.classList.contains('on'));
  if (DESK.matches || i < 0) return;
  const W = nav.clientWidth - 16, g = 2.5, u = W / (g + tabs.length - 1); // активная вкладка в 2,5 раза шире (flex-grow у .tab.on)
  lens.style.left = 8 + i * u + 'px'; lens.style.width = g * u + 'px';
  if (sweep) restart(lens, 'sweep');
}
addEventListener('resize', () => moveLens(false));
