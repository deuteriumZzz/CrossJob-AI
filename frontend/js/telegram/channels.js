'use strict';
/* Список каналов: и те, что читаются через аккаунт, и те, что без подписки
   (t.me/s). Новые каналы добавляются без подписки — аккаунт в них не вступает. */

function tgChannels() {
  const hue = c => [...c].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  const count = c => TG.posts.filter(p => (p.channel || '').toLowerCase().replace(/^@/, '') === c.toLowerCase()).length;
  const known = new Set((TG.channels || []).map(c => c.toLowerCase()));
  const rows = [
    ...(TG.channels || []).map(c => ({ c, list: 'channels' })),
    ...(TG.webChannels || []).filter(c => !known.has(c.toLowerCase())).map(c => ({ c, list: 'web_channels' })),
  ];
  const row = ({ c, list }, i) => `<div class="row chr" style="--h:${hue(c)};--i:${i}"><span class="chav">${esc(c[0].toUpperCase())}</span>
    <span class="t">@${esc(c)}<small>${count(c) ? `в ленте: ${count(c)}` : "пока без вакансий"}${list === 'web_channels' ? ' · без подписки' : ' · через аккаунт'}</small></span>
    <a class="ib" href="https://t.me/${encodeURIComponent(c)}" target="_blank" rel="noopener" aria-label="Открыть @${esc(c)}">${ic('out', 15)}</a>
    <button type="button" class="ib" data-act="tg-del:${i}" aria-label="Убрать @${esc(c)}">${ic('x', 15)}</button></div>`;
  const webCount = rows.filter(r => r.list === 'web_channels').length;
  sheet('Каналы', `<form class="chadd" data-form="tg-add"><span class="chat">@</span>
      <input class="field" name="channel" placeholder="канал, ссылка t.me или несколько через пробел" aria-label="Каналы" autocomplete="off">
      <button class="btn red" aria-label="Добавить">${ic('plus', 18)}</button></form>
    ${rows.length > 8 ? `<input class="field" id="chq" placeholder="Найти среди ${rows.length} каналов" aria-label="Поиск канала">` : ''}
    <div class="card chl">${rows.map(row).join('') || `<p class="t2 sm chempty">Каналов пока нет. Вставьте ссылку вида t.me/название.</p>`}</div>`,
    { sub: `${plural(rows.length, 'канал', 'канала', 'каналов')} · без подписки ${webCount}` });
  const apply = res => { TG.channels = res.channels || []; TG.webChannels = res.web_channels || []; tgPane(); tgChannels(); };
  const save = async (list, channels, msg) => {
    try { apply(await tgApi('settings/telegram', { [list]: channels })); if (msg) msg(); }
    catch (e) { toast(e.message); }
  };
  rows.forEach((entry, i) => {
    ACT['tg-del:' + i] = b => {
      b.closest('.chr').classList.add('out');
      const before = entry.list === 'channels' ? (TG.channels || []) : (TG.webChannels || []);
      setTimeout(() => save(entry.list, before.filter(x => x !== entry.c), () => toast(`@${entry.c} убран · нажмите, чтобы вернуть`, () => save(entry.list, before))), REDUCE ? 0 : 260);
    };
  });
  const q = $('#chq');
  if (q) q.oninput = () => $$('.chr').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q.value.trim().toLowerCase().replace(/^@/, '')); });
  FORMS['tg-add'] = f => {
    const add = f.elements.channel.value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
    if (!add.length) return shake(f.elements.channel);
    const bare = x => x.replace(/^(https?:\/\/)?(t\.me\/|@)/i, '').toLowerCase();
    const seen = new Set([...(TG.channels || []), ...(TG.webChannels || [])].map(bare));
    const fresh = add.filter(x => { const b = bare(x); if (seen.has(b)) return false; seen.add(b); return true; });
    if (!fresh.length) return toast('Эти каналы уже есть');
    return save('web_channels', [...(TG.webChannels || []), ...fresh], () => { toast(fresh.length > 1 ? `Добавлено каналов без подписки: ${fresh.length}` : 'Канал добавлен без подписки'); const last = $('.chl .chr:last-child'); if (last) restart(last, 'pop'); });
  };
}
ACT['tg-posts'] = b => tgEnter(b && b.closest ? b.closest('.npc') : null);
ACT['tg-channels'] = tgChannels;
