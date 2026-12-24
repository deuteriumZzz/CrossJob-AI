'use strict';
/* «Прожарка» резюме. */

ACT.roast = async () => {
  if (!OB.resumes.length) return onboarding(0);
  if (!AG.ai.configured) { show('set'); window.CJSettingsHub?.openSection('ai'); return toast('Сначала подключите нейросеть'); }
  const resume = ST.ob_resume || OB.resumes[0].id;
  sheet('Прожарка резюме', `<div id="roast">${spinner('Читаю резюме…')}</div>`);
  try {
    const text = await chatApi('roast', { resume_id: resume });
    const box = $('#roast'); if (box) box.innerHTML = `<div class="card pad"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(text)}</p></div><button type="button" class="btn red w" data-act="ri">Ответить на вопросы и переписать</button>${hint('Резюме на hh не меняется.')}`;
    ACT.ri = () => { close(); resumeInterview(resume); };
  } catch (e) { const box = $('#roast'); if (box) box.innerHTML = hint(esc(e.message)); }
};
