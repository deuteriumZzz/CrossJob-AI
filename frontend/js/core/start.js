'use strict';
/* Запуск интерфейса. */

applyTheme();
document.documentElement.dataset.src = APP.src;
renderTabs(); renderHome();
// нажатие на карточку — запуск или пауза площадки (на капче — ввод символов)
Scene.on('tap', () => sceneTap());
Scene.on('state', onState);
Scene.on('count', (sent, cut, ev) => onLiveCount?.(sent, cut, ev));
show('home');
onState(Scene.state);
liveReady.then(() => { if (!LIVE) offline(); });
// Сервер не ответил: честный экран, а как только он поднимется — обычная загрузка
function offline() {
  document.body.append(el(`<div class="offline" role="alert"><b>Нет связи с приложением</b><p>Запустите CrossJob. Страница откроется сама.</p><button type="button" class="btn red">Повторить</button></div>`));
  $('.offline button').onclick = () => location.reload();
  setInterval(() => fetch('/api/hh/status').then(r => { if (r.ok) location.reload(); }).catch(() => {}), 3000);
}
if (location.hash === '#onboarding') onboarding(0);
