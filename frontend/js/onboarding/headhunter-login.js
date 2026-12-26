'use strict';
/* Вход в hh и первый запуск: телефон, капча, код, резюме. */

const OB = { i: 0, start: 0, phone: '', run: 0, image: '', resumes: [] };

/* Вход в hh настоящий, когда страницу отдаёт наш сервер (/next); иначе заглушки. */
let LIVE = false;
const liveReady = fetch('/api/hh/status').then(r => { LIVE = r.ok; }).catch(() => {});
async function hhApi(path, body) {
  const r = await fetch('/api/hh/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || j === null) throw new Error(typeof j?.detail === 'string' ? j.detail : 'Сервер не ответил');
  return j;
}
// отправить и ждать, пока воркер спросит следующее или закончит
async function hhSend(path, body) {
  const run = ++OB.run;
  $$('#obs input, #obs button.btn').forEach(e => { e.disabled = true; });
  const note = $('#obs button.btn') || $('#resend'); if (note) note.textContent = 'Связываемся с hh…';
  try {
    let st = await hhApi(path, body);
    while (st.stage === 'wait' && run === OB.run) { await wait(1000); st = await hhApi('status'); }
    if (run !== OB.run) return;
    if (st.stage === 'code') obShow('code');
    else if (st.stage === 'captcha') { OB.image = st.image; obShow('captcha'); }
    else if (st.stage === 'done') { OB.resumes = st.resumes; obShow('resume'); }
    else throw new Error(st.error || 'Вход прерван');
  } catch (e) { if (run === OB.run) { obShow('phone'); toast(e.message); } }
}
function obShow(k) { OB.i = OBS.indexOf(k); obRender(1); }
function obBack() {
  if (['captcha', 'code'].includes(OBS[OB.i])) { OB.run++; hhApi('cancel', {}).catch(() => {}); obShow('phone'); } else obGo(-1);
}
const OBS = ['hello', 'phone', 'captcha', 'code', 'resume', 'w1', 'w2', 'w3', 'w4', 'w5', 'done'];
const next = (t = 'Далее') => `<button type="button" class="btn red w obn" data-act="ob-next">${t}</button>`;
const OBV = {
  hello: () => `<div class="ob-art"><div class="mini-np"><i></i><i></i><i></i><i></i></div></div><h2>Подключите hh.ru</h2><p class="t2">Вход по номеру телефона и коду из SMS. Пароль не нужен.</p>${next('Подключить по телефону')}`,
  phone: () => `${loginStage('hh', 0)}<h2>Номер телефона</h2><p class="t2">Тот, к которому привязан аккаунт hh.</p><form data-form="ob-phone" class="stack"><div class="phonef"><span class="mono">+7</span><input class="field mono" name="p" inputmode="tel" placeholder="900 000-00-00" autocomplete="tel-national" autofocus aria-label="Номер телефона"></div><button class="btn red w" disabled>Получить код</button></form>`,
  captcha: () => `${loginStage('hh', 1)}<h2>Подтвердите, что вы человек</h2><p class="t2">hh просит ввести символы с картинки.</p><div class="capbox"><span><img class="cap-img" src="data:image/png;base64,${esc(OB.image)}" alt="Картинка с символами от hh"></span></div><form data-form="ob-captcha" class="stack"><input class="field mono" name="c" placeholder="Символы с картинки" autocomplete="off" autofocus aria-label="Символы с картинки"><button class="btn red w">Продолжить</button></form>`,
  code: () => `${loginStage('hh', 2)}<h2>Код из SMS</h2><p class="t2">Отправили на +7 ${esc(OB.phone)}. <button type="button" class="lnk red" data-act="ob-back">Изменить номер</button></p><label class="cells"><span class="cellv">${'<i></i>'.repeat(4)}</span><input class="cells-in" inputmode="numeric" maxlength="4" autocomplete="one-time-code" autofocus aria-label="Код из SMS"></label><p class="hint c" id="resend"></p>`,
  resume: () => {
    const list = OB.resumes.map(r => [esc(r.id), esc(r.title), esc(r.status)]);
    if (!list.some(r => r[0] === ST.ob_resume)) ST.ob_resume = list[0]?.[0];
    return `<h2>Выберите резюме</h2><p class="t2">Им агент будет откликаться. Поменять можно в разделе «Резюме».</p>${list.length ? radio('ob_resume', list) : '<p class="t2">В аккаунте нет резюме. Создайте его на hh.ru.</p>'}${next('Продолжить')}`;
  },
  w1: () => `<span class="cap red">ШАГ 1 ИЗ 5</span><h2>Что ищем</h2><p class="t2">Без запросов агент берёт вакансии, которые hh рекомендует к резюме.</p><div class="chips" id="obq">${D.queries.map(q => `<span class="chip static">${esc(q.q)}</span>`).join('')}</div><form class="inl" data-form="ob-qadd"><input class="field" name="q" placeholder="Например, Python-разработчик" autocomplete="off" aria-label="Запрос"><button class="btn" aria-label="Добавить">${ic('plus', 18)}</button></form>${next()}`,
  w2: () => `<span class="cap red">ШАГ 2 ИЗ 5</span><h2>Условия</h2><label class="pf"><span>Зарплата от, ₽</span><input class="field mono" data-k="min_salary" inputmode="numeric" placeholder="любая" value="${ST.min_salary ? num(ST.min_salary) : ''}"></label>${cap('ФОРМАТ')}${chips('fmt', Object.entries(FMT), true)}${cap('ЗАНЯТОСТЬ')}${chips('emp', Object.entries(EMP))}${next()}`,
  w3: () => `<span class="cap red">ШАГ 3 ИЗ 5</span><h2>Отбор</h2>${radio('mode', MODES)}${cap('НЕ ОТКЛИКАТЬСЯ')}${chips('rules', D.rules.slice(0, 6).map(r => [r, r]), true)}${next()}`,
  w4: () => `<span class="cap red">ШАГ 4 ИЗ 5</span><h2>Сопроводительное письмо</h2>${seg('letter_mode', [['ai', 'ИИ под вакансию'], ['own', 'Свой текст']])}${cap('СТИЛЬ ПИСЬМА')}${chips('letter_style', Object.entries(LSTYLE))}${cap('ТОН')}${chips('letter_tone', Object.entries(TONE))}${cap('КОНТАКТЫ')}<textarea class="field" rows="2" data-k="letter_contacts" aria-label="Контакты">${esc(ST.letter_contacts)}</textarea>${next()}`,
  w5: () => `<span class="cap red">ШАГ 5 ИЗ 5</span><h2>Переписка</h2><p class="t2">Что делать, когда работодатель пишет в чат.</p>${radio('reply', REPLY)}${next('Готово')}`,
  done: () => `<div class="okbig"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" pathLength="1"/><path d="M26 41l10 10 18-20" pathLength="1"/></svg></div><h2 class="c">Агент готов</h2><p class="t2 c">Запустим его сейчас. Остановить можно нажатием на сцену на главной.</p><button type="button" class="btn red w" data-act="ob-finish">Запустить агента</button>`,
};
const OBI = {
  phone: st => {
    const inp = $('[name=p]', st), b = $('button', st);
    inp.addEventListener('input', () => {
      const d = inp.value.replace(/\D/g, '').slice(0, 10), p = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10)];
      inp.value = p[0] + (d.length > 3 ? ' ' + p[1] : '') + (d.length > 6 ? '-' + p[2] : '') + (d.length > 8 ? '-' + p[3] : '');
      b.disabled = d.length < 10;
    });
  },
  code: st => {
    const inp = $('.cells-in', st), cells = $$('.cellv i', st);
    inp.addEventListener('input', async () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 4);
      cells.forEach((c, i) => { const ch = inp.value[i] || ''; if (c.textContent !== ch) { c.textContent = ch; if (ch) restart(c, 'pop'); } c.classList.toggle('cur', i === inp.value.length); });
      if (inp.value.length === 4) { await wait(350); hhSend('answer', { value: inp.value }); }
    });
    cells[0].classList.add('cur');
  },
};
function onboarding(start = 0) {
  open(`<div class="ob"><div class="ob-top"><button type="button" class="sq" data-act="ob-back" aria-label="Назад">${ic('back', 20)}</button><div class="ob-prog"><i id="obp"></i></div><button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div><div class="ob-stage" id="obs"></div></div>`, { kind: 'full', label: 'Подключение hh', onClose: () => { OB.run++; hhApi('cancel', {}).catch(() => {}); } });
  OB.i = start; OB.start = start; obRender(1);
}
function obGo(d) { const n = OB.i + d; if (n < OB.start) { close(); return; } if (n >= OBS.length) return; OB.i = n; obRender(d); }
function obRender(dir) {
  const k = OBS[OB.i], st = $('#obs'); if (!st) return;
  $('#obp').style.width = (OB.i / (OBS.length - 1) * 100) + '%';
  st.innerHTML = `<div class="ob-step ${dir > 0 ? 'inR' : 'inL'}">${OBV[k]()}</div>`;
  OBI[k]?.(st);
  setTimeout(() => $('[autofocus]', st)?.focus({ preventScroll: true }), 60);
}
