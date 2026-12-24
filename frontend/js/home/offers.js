'use strict';
/* Сравнение офферов. */

async function offersApi(path = '', opts) {
  const r = await fetch('/api/offers' + path, opts);
  const j = await r.json();
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Не получилось');
  return j;
}
ACT.offers = async () => {
  sheet('Офферы', `<div class="stack"><div id="offers">${spinner('Загружаю…')}</div>
    <form class="stack" data-form="offer"><input class="field" name="company" placeholder="Компания" maxlength="120" aria-label="Компания">
    <input class="field mono" name="amount" inputmode="numeric" placeholder="Сумма в месяц, ₽" aria-label="Сумма">
    <input class="field" name="notes" placeholder="Заметка: бонусы, график, сроки" maxlength="300" aria-label="Заметка">
    <label class="opt"><span class="t">Удалённо</span><input type="checkbox" name="remote" checked></label><button class="btn red w">Добавить оффер</button></form></div>`);
  const render = async () => {
    const box = $('#offers'); if (!box) return;
    try {
      const list = await offersApi();
      box.innerHTML = list.length ? `<div class="card">${list.map((o, i) => `<div class="row"><span class="t">${esc(o.company)}<small>${Number(o.amount).toLocaleString('ru-RU')} ${esc(o.currency || '₽')} · ${o.remote ? 'удалённо' : 'офис'}${o.notes ? ' · ' + esc(o.notes) : ''}</small></span><button type="button" class="lnk c" data-act="offer-del:${i}">убрать</button></div>`).join('')}</div>` : hint('Добавьте предложения, чтобы сравнить их рядом.');
      list.forEach((o, i) => { ACT['offer-del:' + i] = async () => { if (confirm(`Убрать оффер ${o.company}?`)) { await offersApi('/' + encodeURIComponent(o.id), { method: 'DELETE' }); render(); } }; });
    } catch (e) { box.innerHTML = hint(esc(e.message)); }
  };
  FORMS.offer = async f => {
    const e = f.elements, company = e.company.value.trim(), amount = parseInt(e.amount.value.replace(/\D/g, ''), 10);
    if (!company) return shake(e.company);
    if (!amount) return shake(e.amount);
    try {
      await offersApi('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, amount, notes: e.notes.value.trim(), remote: e.remote.checked }) });
      f.reset(); render();
    } catch (err) { toast(err.message); }
  };
  render();
};
