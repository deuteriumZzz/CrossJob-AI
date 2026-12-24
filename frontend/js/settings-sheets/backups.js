'use strict';
/* Копии данных и автозапуск. */

ACT.safety = async () => {
  sheet('Копии и запуск', `<div class="stack" id="safe">${spinner('Загружаю…')}</div>`, { sub: 'всё хранится на этом компьютере' });
  try {
    const [auto, copies] = await Promise.all([tgApi('settings/autostart'), tgApi('backups')]);
    copies.backups = copies.backups.filter(b => /^\d{4}-\d\d-\d\d(-\d{6})?$/.test(b.date));
    const box = $('#safe'); if (!box) return;
    box.innerHTML = `${auto.supported ? `<label class="opt"><span class="t">Запускать при входе в систему и сразу начинать отклики</span><input type="checkbox" id="auto" ${auto.enabled ? 'checked' : ''}></label>` : ''}
      <button type="button" class="btn w" data-act="copy-now">Сделать копию сейчас</button>
      ${copies.backups.length ? `<div class="card">${copies.backups.map((b, i) => `<div class="row"><span class="t">${esc(b.date.slice(0, 10))}<small>${b.manual ? 'ручная' : 'дневная'} · файлов: ${b.files}</small></span><button type="button" class="pill" data-act="copy-back:${i}">Вернуть</button></div>`).join('')}</div>` : hint('Копий пока нет.')}`;
    if ($('#auto')) $('#auto').onchange = e => tgApi('settings/autostart', { enabled: e.target.checked }).then(() => toast('Сохранено'), x => toast(x.message));
    ACT['copy-now'] = () => tgApi('backups/now', {}).then(ACT.safety, x => toast(x.message));
    copies.backups.forEach((b, i) => {
      ACT['copy-back:' + i] = () => confirm(`Вернуть данные из копии ${b.date}? Нынешние будут заменены.`)
        && tgApi('backups/restore', { date: b.date }).then(r => toast(`Восстановлено файлов: ${r.restored.length}`), x => toast(x.message));
    });
  } catch (e) { const box = $('#safe'); if (box) box.innerHTML = hint(esc(e.message)); }
};
