'use strict';
/* Список каналов. */

function tgChannels() {
  const hue = c => [...c].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  const count = c => TG.posts.filter(p => (p.channel || '').toLowerCase().replace(/^@/, '') === c.toLowerCase()).length;
  const row = (c, i) => `<div class="row chr" style="--h:${hue(c)};--i:${i}"><span class="chav">${esc(c[0].toUpperCase())}</span>
    <span class="t">@${esc(c)}<small>${count(c) ? `в ленте: ${count(c)}` : "пока без вакансий"}</small></span>
    <a class="ib" href="https://t.me/${encodeURIComponent(c)}" target="_blank" rel="noopener" aria-label="Открыть @${esc(c)}">${ic('out', 15)}</a>
    <button type="button" class="ib" data-act="tg-del:${i}" aria-label="Убрать @${esc(c)}">${ic('x', 15)}</button></div>`;
  sheet('Каналы', `<form class="chadd" data-form="tg-add"><span class="chat">@</span>
      <input class="field" name="channel" placeholder="канал, ссылка t.me или несколько через пробел" aria-label="Каналы" autocomplete="off">
      <button class="btn red" aria-label="Добавить">${ic('plus', 18)}</button></form>
    ${TG.channels.length > 8 ? `<input class="field" id="chq" placeholder="Найти среди ${TG.channels.length} каналов" aria-label="Поиск канала">` : ''}
    <div class="card chl">${TG.channels.map(row).join('') || `<p class="t2 sm chempty">Каналов пока нет. Вставьте ссылку вида t.me/название.</p>`}</div>`,
    { sub: `${plural(TG.channels.length, 'канал', 'канала', 'каналов')}` });
  const save = async (channels, msg) => {
    try { TG.channels = (await tgApi('settings/telegram', { channels })).channels; tgPane(); tgChannels(); if (msg) msg(); }
    catch (e) { toast(e.message); }
  };
  TG.channels.forEach((c, i) => {
    ACT['tg-del:' + i] = b => {
      b.closest('.chr').classList.add('out');
      const before = TG.channels;
      setTimeout(() => save(before.filter(x => x !== c), () => toast(`@${c} убран · нажмите, чтобы вернуть`, () => save(before))), REDUCE ? 0 : 260);
    };
  });
  const q = $('#chq');
  if (q) q.oninput = () => $$('.chr').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q.value.trim().toLowerCase().replace(/^@/, '')); });
  FORMS['tg-add'] = f => {
    const add = f.elements.channel.value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
    if (!add.length) return shake(f.elements.channel);
    const bare = x => x.replace(/^(https?:\/\/)?(t\.me\/|@)/i, '').toLowerCase();
    const fresh = add.filter(x => !TG.channels.some(c => c.toLowerCase() === bare(x)));
    if (!fresh.length) return toast('Эти каналы уже есть');
    return save([...TG.channels, ...fresh], () => { toast(fresh.length > 1 ? `Добавлено каналов: ${fresh.length}` : 'Канал добавлен'); const last = $('.chl .chr:last-child'); if (last) restart(last, 'pop'); });
  };
}
ACT['tg-posts'] = b => tgEnter(b && b.closest ? b.closest('.npc') : null);
ACT['tg-channels'] = tgChannels;
