'use strict';
/* Подключение к серверу: первые данные после загрузки страницы. */

// модули настроек и общения подключаются до DOMContentLoaded: им нужно событие cj:live-ready
const pageReady = new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
Promise.all([liveReady, pageReady]).then(async () => {
  if (!LIVE) return;
  loadToday();
  setInterval(() => { if (!document.hidden && !AG.on) loadToday(); }, 60000); // отклики по расписанию и сброс в полночь

  tgPane();
  const stored = JSON.parse(localStorage.getItem('cj-hh') || '{}');
  AG_KEEP.forEach(k => { if (stored[k] !== undefined) ST[k] = stored[k]; });
  D.queries.splice(0, D.queries.length, ...(stored.queries || []).map(q => ({ q })));

  const st = await hhApi('status').catch(() => null);
  OB.resumes = st?.resumes || [];
  ST.ob_resume = stored.resume === '' || OB.resumes.some(r => r.id === stored.resume) ? stored.resume : OB.resumes[0]?.id;
  // Первое подключение: ИИ читает резюме и заполняет анкету и поисковые запросы (только пустое).
  const autofill = async (force = false) => {
    const rid = ST.ob_resume || OB.resumes[0]?.id; if (!rid) return;
    if (!force && localStorage.getItem('cj-autofill') === rid) return;
    try {
      const r = await chatApi('autofill', { resume_id: rid });
      localStorage.setItem('cj-autofill', rid);
      localStorage.setItem('cj-prof-src', JSON.stringify([...new Set([...profSrc(), ...r.from_resume])]));
      const addQ = D.queries.length ? 0 : r.queries.length;
      if (addQ) r.queries.forEach(q => D.queries.push({ q }));
      renderQ(); agentStore(); if (addQ) agentCount();
      if (force) ACT.profile();
      window.CJSettingsHub?.resync?.();
      const got = [r.from_resume.length && plural(r.from_resume.length, 'поле анкеты', 'поля анкеты', 'полей анкеты'), addQ && plural(addQ, 'поисковый запрос', 'поисковых запроса', 'поисковых запросов')].filter(Boolean);
      if (got.length || force) toast(got.length ? 'Из резюме: ' + got.join(' и ') : 'Всё уже заполнено — пустых полей нет');
    } catch (e) { if (force) toast(e.message); }
  };
  ACT['autofill'] = () => autofill(true);
  if (OB.resumes.length) setTimeout(autofill, 400);
  if (OB.resumes.length && D.queries.length) agentCount(); // числа у запросов сразу, без открытия шторки
  if (st && ['wait', 'captcha'].includes(st.stage)) hhApi('cancel', {}).catch(() => {}); // остаток прошлой вкладки

  onLiveCount = () => renderToday();

  const baseSaved = saved;
  saved = () => {
    baseSaved(); agentStore(); agentCount();
    const careful = ST.tempo !== 'normal';
    if (careful !== hhCarefulStored) {
      tgApi('settings/platform-search/headhunter', { values: { careful } })
        .then(() => { hhCarefulStored = careful; }).catch(e => toast(e.message));
    }
  };

  // Чего hh не отдаёт или что появится вместе с настоящими откликами.
  AG.ai = await hhApi('ai').catch(() => AG.ai);
  ST.experience ||= ''; ST.period ||= '0';
  const protection = await tgApi('settings/platform-search').catch(() => null);
  hhCarefulStored = protection?.headhunter?.careful !== false;
  ST.tempo = hhCarefulStored ? 'careful' : 'normal';
  await schLoad();
  APPLIED = await hhApi('applied-companies').catch(() => []);
  $('#home .agsec').insertBefore(el(dockHtml()), $('#home .sw'));
  [['hh', 'hh'], ['tg', 'tg']].forEach(([src, k]) => { const svg = $(`.swb[data-src="${src}"] .swi svg`); if (svg) svg.outerHTML = BRAND[k]; });
  sideBuild();
  if (OB.resumes.length) hhApi('areas').then(a => { D.areas.splice(0, D.areas.length, ...a); }).catch(() => {});
  AG.ready = true;
  Scene.set('pause');
  window.dispatchEvent(new Event('cj:live-ready'));
});
