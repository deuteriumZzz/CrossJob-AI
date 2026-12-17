/* «Напрямую компаниям»: компании, контакты, письма и рассылка HR. */
'use strict';

const dApi = (path, body) => tgApi(path, body);
const dDel = async path => {
  const r = await fetch('/api/' + path, { method: 'DELETE' });
  if (!r.ok) throw new Error((await r.json()).detail || 'Не удалилось');
};
const dPart = (id, title, open) => `<details class="adv" data-part="${id}" ${open ? 'open' : ''}><summary>${title}</summary><div class="stack" id="d-${id}">${spinner('Загружаю…')}</div></details>`;
const dFail = (id, e) => { const box = $('#d-' + id); if (box) box.innerHTML = hint(esc(e.message)); };
const dRun = async (work, done) => {
  try { await work(); if (done) toast(done); } catch (e) { toast(e.message); }
};

async function dLetters() {
  const box = $('#d-letters'); if (!box) return;
  try {
    const list = await dApi('hr-drafts');
    box.innerHTML = list.length ? list.map((d, i) => `<div class="card pad stack" data-d="${i}"><b>${esc(d.company || d.contact)}</b>
      <small class="t2">${d.channel === 'email' ? 'письмо на ' : 'Telegram '}${esc(d.contact)}${d.subject ? ' · ' + esc(d.subject) : ''}</small>
      <textarea class="field" rows="6" maxlength="8000" aria-label="Текст письма">${esc(d.text || '')}</textarea>
      <button type="button" class="btn red w" data-act="d-send:${i}">Отправить</button>
      <button type="button" class="lnk danger c" data-act="d-skip:${i}">Убрать письмо</button></div>`).join('')
      : hint('Писем на проверку нет. Напишите кому-нибудь из контактов ниже.');
    list.forEach((d, i) => {
      const path = 'hr-drafts/' + encodeURIComponent(d.code);
      ACT['d-send:' + i] = () => {
        const text = $(`[data-d="${i}"] textarea`, box).value.trim();
        if (!text || !confirm(`Отправить это письмо: ${d.contact}?`)) return;
        dRun(async () => { await dApi(path + '/send', { text }); dLetters(); }, 'Отправлено');
      };
      ACT['d-skip:' + i] = () => dRun(async () => { await dApi(path + '/skip', {}); dLetters(); });
    });
  } catch (e) { dFail('letters', e); }
}

async function dContacts() {
  const box = $('#d-contacts'); if (!box) return;
  try {
    const all = await dApi('contacts');
    box.innerHTML = `<input class="field" id="d-find" placeholder="Компания" aria-label="Найти компанию"><div class="stack" id="d-rows"></div>`;
    const draw = () => {
      const q = $('#d-find').value.trim().toLowerCase();
      const found = all.filter(c => String(c.company).toLowerCase().includes(q));
      const list = found.slice(0, 30);
      $('#d-rows').innerHTML = list.length ? `<div class="card">${list.map((c, i) => {
        const to = (c.contacts || []).find(x => x.kind === 'email' || x.kind === 'telegram');
        const skip = c.status === 'skip';
        return `<div class="row"><span class="t">${esc(c.company)}<small>${to ? esc(to.value) : 'нет почты и Telegram'}${skip ? ' · не писать' : ''}</small></span>
          ${to && !skip ? `<button type="button" class="pill" data-act="d-write:${i}">Написать</button>` : ''}
          <button type="button" class="pill" data-act="d-mute:${i}">${skip ? 'Вернуть' : 'Не писать'}</button></div>`;
      }).join('')}</div>${found.length > 30 ? hint(`Найдено компаний: ${found.length}, показаны 30. Уточните название.`) : ''}`
        : hint('Контактов нет. Добавьте компании или загрузите список.');
      list.forEach((c, i) => {
        const to = (c.contacts || []).find(x => x.kind === 'email' || x.kind === 'telegram');
        ACT['d-write:' + i] = () => dRun(async () => {
          toast('Пишу письмо…');
          await dApi('contacts/draft', { key: c.key, kind: to.kind, value: to.value });
          await dLetters();
          $('[data-part="letters"]').open = true;
        }, 'Письмо ждёт проверки');
        ACT['d-mute:' + i] = () => dRun(async () => {
          await dApi('contacts/bulk', { keys: [c.key], action: c.status === 'skip' ? 'unskip' : 'skip' });
          dContacts();
        });
      });
    };
    $('#d-find').oninput = draw;
    draw();
  } catch (e) { dFail('contacts', e); }
}

async function dCampaigns() {
  const box = $('#d-mass'); if (!box) return;
  try {
    const data = await dApi('campaigns');
    box.innerHTML = `${data.email_connected ? '' : hint('Почта не подключена: заполните раздел «Почта».')}
      ${hint(`Можно написать компаниям: ${data.available}. Не больше ${data.daily_limit} писем в день. Сначала письма составляются, вы их читаете, потом отправляете.`)}
      <button type="button" class="btn w" data-act="d-new">Новая рассылка</button>
      ${data.campaigns.map((c, i) => {
        const drafts = c.items.filter(x => x.status === 'draft').length;
        const sent = c.items.filter(x => ['sent', 'replied'].includes(x.status)).length;
        return `<div class="card pad stack"><b>${esc(c.name || 'Рассылка')}</b><small class="t2">компаний ${c.items.length} · готово писем ${drafts} · отправлено ${sent}${c.sending ? ' · идёт' : ''}</small>
          <details class="adv"><summary>Прочитать письма</summary><div class="stack">${c.items.filter(x => x.text).map(x => `<div><small class="t2">${esc(x.email)} · ${esc(x.subject)}</small><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(x.text)}</p></div>`).join('') || hint('Писем ещё нет.')}</div></details>
          <button type="button" class="btn w" data-act="d-prepare:${i}">Составить письма</button>
          ${c.sending ? `<button type="button" class="btn w" data-act="d-stop:${i}">Остановить</button>` : `<button type="button" class="btn red w" data-act="d-go:${i}" ${drafts ? '' : 'disabled'}>Отправить: ${drafts}</button>`}
          <button type="button" class="lnk danger c" data-act="d-drop:${i}">Удалить рассылку</button></div>`;
      }).join('')}`;
    const after = async work => { await work(); dCampaigns(); };
    ACT['d-new'] = () => dRun(() => after(() => dApi('campaigns', {})));
    data.campaigns.forEach((c, i) => {
      const path = 'campaigns/' + encodeURIComponent(c.id);
      const drafts = c.items.filter(x => x.status === 'draft').length;
      ACT['d-prepare:' + i] = () => dRun(() => after(() => dApi(path + '/prepare', {})), 'Пишу письма, загляните через пару минут');
      ACT['d-stop:' + i] = () => dRun(() => after(() => dApi(path + '/stop', {})));
      ACT['d-go:' + i] = () => confirm(`Отправить писем: ${drafts}? Отозвать отправленное нельзя.`) && dRun(() => after(() => dApi(path + '/send', {})), 'Отправка началась');
      ACT['d-drop:' + i] = () => confirm('Удалить рассылку и её неотправленные письма?') && dRun(() => after(() => dDel(path)));
    });
  } catch (e) { dFail('mass', e); }
}

async function dSources() {
  const box = $('#d-sources'); if (!box) return;
  try {
    const [sum, list] = await Promise.all([dApi('direct/summary'), dApi('direct/companies')]);
    const flag = (k, t) => `<label class="opt"><span class="t">${t}</span><input type="checkbox" data-src="${k}" ${sum[k] ? 'checked' : ''}></label>`;
    box.innerHTML = `${hint(`Компаний в списке: ${sum.companies}. В базе контактов с сайтов: ${sum.in_base}, можно написать: ${sum.ready}.`)}
      <div class="card">${flag('wwr', 'We Work Remotely')}${flag('hn', 'Hacker News «Who is hiring»')}${flag('talanto', 'Talanto')}${flag('hirify', 'Hirify')}</div>
      <input class="field" id="d-site" placeholder="Сайт компании, например https://company.com" aria-label="Сайт компании">
      <button type="button" class="btn w" data-act="d-add">Добавить компанию</button>
      <details class="adv"><summary>Список компаний</summary><div class="card">${list.slice(0, 200).map((c, i) => `<div class="row"><span class="t">${esc(c.name)}<small>${esc(c.ats)}</small></span><button type="button" class="pill" data-act="d-rm:${i}">Убрать</button></div>`).join('')}</div></details>`;
    $$('[data-src]', box).forEach(input => { input.onchange = () => dRun(() => dApi('direct/settings', { [input.dataset.src]: input.checked }), 'Сохранено'); });
    ACT['d-add'] = () => {
      const website = $('#d-site').value.trim();
      if (!website) return shake($('#d-site'));
      toast('Ищу вакансии на сайте…');
      dRun(async () => { const c = await dApi('direct/companies', { website }); toast(`${c.name}: вакансий ${c.jobs}`); dSources(); });
    };
    list.slice(0, 200).forEach((c, i) => {
      ACT['d-rm:' + i] = () => confirm(`Убрать ${c.name} из списка?`) && dRun(async () => { await dDel('direct/companies/' + encodeURIComponent(c.slug)); dSources(); });
    });
  } catch (e) { dFail('sources', e); }
}

function dImport() {
  $('#d-import').innerHTML = `${hint('XLSX, CSV, TSV, MD, TXT, PDF или DOCX с компаниями и адресами.')}<input type="file" class="field" id="d-file" accept=".xlsx,.csv,.tsv,.md,.txt,.pdf,.docx" aria-label="Файл с контактами"><div class="stack" id="d-preview"></div>`;
  $('#d-file').onchange = () => dRun(async () => {
    const out = $('#d-preview'), body = new FormData();
    body.append('file', $('#d-file').files[0]);
    out.innerHTML = spinner('Разбираю файл…');
    const r = await fetch('/api/import/preview', { method: 'POST', body });
    let job = await r.json();
    if (!r.ok) { out.innerHTML = hint(esc(job.detail || 'Файл не принят')); return; }
    const token = job.token;
    do {
      await new Promise(done => setTimeout(done, 1500));
      job = await dApi('import/preview/' + token);
    } while (job.state === 'running' && out.isConnected);
    if (job.state !== 'done') { out.innerHTML = hint(esc(job.error || job.stage || 'Не получилось разобрать')); return; }
    out.innerHTML = `<div class="card">${job.items.slice(0, 30).map(x => `<div class="row"><span class="t">${esc(x.company || x.email)}<small>${esc(x.email || '')} · ${esc(x.check || '')}</small></span></div>`).join('')}</div>
      <button type="button" class="btn red w" data-act="d-commit">Добавить в контакты: ${job.items.length}</button>`;
    ACT['d-commit'] = () => dRun(async () => {
      await dApi('import/commit', { token });
      out.innerHTML = hint('Добавлено.');
      dContacts(); dCampaigns();
    });
  });
}

function dMail() {
  $('#d-mail').innerHTML = `${hint('Нужен пароль приложения Google, не обычный пароль. Он сохраняется только на этом компьютере.')}
    <input class="field" id="d-addr" type="email" autocomplete="off" placeholder="Адрес Gmail" aria-label="Адрес Gmail">
    <input class="field" id="d-pass" type="password" autocomplete="off" placeholder="Пароль приложения" aria-label="Пароль приложения">
    <button type="button" class="btn w" data-act="d-mail-save">Сохранить</button>
    <button type="button" class="btn w" data-act="d-mail-test">Прислать письмо себе для проверки</button>`;
  ACT['d-mail-save'] = () => dRun(async () => {
    await dApi('settings/outreach', { email_address: $('#d-addr').value.trim() || null, email_app_password: $('#d-pass').value || null });
    $('#d-pass').value = '';
    dCampaigns();
  }, 'Сохранено');
  ACT['d-mail-test'] = () => confirm('Отправить проверочное письмо на ваш адрес?') && dRun(() => dApi('settings/outreach/test-email', {}), 'Письмо отправлено');
}

ACT.direct = () => {
  sheet('Напрямую компаниям', `<div class="stack">${dPart('letters', 'Письма на проверку', true)}${dPart('contacts', 'Контакты', true)}${dPart('mass', 'Рассылка')}${dPart('sources', 'Откуда брать компании')}${dPart('import', 'Загрузить свой список')}${dPart('mail', 'Почта')}</div>`, { sub: 'вакансии в обход площадок: письмо HR' });
  dImport(); dMail(); dLetters(); dContacts(); dCampaigns(); dSources();
};
