'use strict';
/* Расписание hh, уборка отказов и доработка резюме по вопросам. */

async function schLoad() {
  const s = await hhApi('schedule').catch(() => ({}));
  Object.assign(ST, { sch_apply: !!s.apply, sch_bump: !!s.bump, sch_reply: !!s.reply, sch_per_day: String(s.per_day || 30), sch_days: s.days ?? [0, 1, 2, 3, 4, 5, 6], sch_hours: s.hours || [9, 11, 13, 15, 17, 19, 21], chat_farewell: s.chat_farewell || '', chat_bump: s.chat_bump || '' });
  // Письмо: в localStorage лежит выбор этого браузера, на сервере — последний
  // сохранённый. Ключа, которого в браузере нет (новый браузер или старая
  // версия), берём с сервера — иначе первое же сохранение затирало бы тон,
  // пометки и стиль письма заводскими значениями. Стиль один на всё
  // приложение: сервер уже подставляет действующий из limits, когда в
  // schedule.json его ещё нет.
  const local = JSON.parse(localStorage.getItem('cj-hh') || '{}');
  const params = s.params || {};
  const directKeys = [...LETTER_KEYS, 'fmt', 'emp', 'stop', 'city', 'city_any', 'reloc', 'excl', 'accr', 'mode', 'rules', 'rule_text', 'min_fit', 'experience', 'period', 'industry', 'metro', 'email_employer', 'title_only', 'skip_tests', 'labels', 'order_by', ...HH_NATIVE_FILTERS.map(([key]) => key)];
  directKeys.forEach(k => {
    if (local[k] === undefined && params[k] !== undefined) ST[k] = k === 'period' ? String(params[k]) : params[k];
  });
  if (local.min_salary === undefined && params.salary !== undefined) ST.min_salary = params.salary == null ? '' : String(params.salary);
  if (local.show_no_salary === undefined && params.only_with_salary !== undefined) ST.show_no_salary = !params.only_with_salary;
  if (local.tempo === undefined && params.careful !== undefined) ST.tempo = params.careful ? 'careful' : 'normal';
}

const HH_NATIVE_FILTERS = [
  ['schedule', 'График', 'select', [['', 'Любой'], ['fullDay', 'Полный день'], ['shift', 'Сменный'], ['flexible', 'Гибкий'], ['remote', 'Удалённый'], ['flyInFlyOut', 'Вахта']]],
  ['work_schedule_by_days', 'Рабочие дни', 'choices', [
    ['FIVE_ON_TWO_OFF', '5/2'], ['TWO_ON_TWO_OFF', '2/2'], ['SIX_ON_ONE_OFF', '6/1'],
    ['THREE_ON_THREE_OFF', '3/3'], ['FOUR_ON_FOUR_OFF', '4/4'], ['FOUR_ON_THREE_OFF', '4/3'],
    ['FOUR_ON_TWO_OFF', '4/2'], ['THREE_ON_TWO_OFF', '3/2'], ['TWO_ON_ONE_OFF', '2/1'],
    ['ONE_ON_THREE_OFF', '1/3'], ['ONE_ON_TWO_OFF', '1/2'], ['WEEKEND', 'Выходные'],
    ['FLEXIBLE', 'Гибкий'], ['OTHER', 'Другой']]],
  ['employment_values', 'Тип занятости', 'choices', [['full', 'Полная'], ['part', 'Частичная'], ['project', 'Проект'], ['probation', 'Стажировка'], ['volunteer', 'Волонтёрство']]],
  ['search_fields', 'Где искать запрос', 'choices', [['name', 'Название'], ['company_name', 'Компания'], ['description', 'Описание']]],
  ['currency', 'Валюта зарплаты', 'select', [['', 'По умолчанию'], ['RUR', '₽'], ['USD', '$'], ['EUR', '€']]],
  ['professional_role_ids', 'ID профессиональных ролей через запятую', 'list'],
  ['employer_ids', 'ID компаний через запятую', 'list'],
  ['excluded_employer_ids', 'Исключить ID компаний через запятую', 'list'],
  ['date_from', 'Дата с (ГГГГ-ММ-ДД)', 'text'],
  ['date_to', 'Дата по (ГГГГ-ММ-ДД)', 'text'],
  ['top_lat', 'Границы карты: северная широта', 'coordinate'],
  ['bottom_lat', 'Границы карты: южная широта', 'coordinate'],
  ['left_lng', 'Границы карты: западная долгота', 'coordinate'],
  ['right_lng', 'Границы карты: восточная долгота', 'coordinate'],
  ['sort_point_lat', 'Точка сортировки: широта', 'coordinate'],
  ['sort_point_lng', 'Точка сортировки: долгота', 'coordinate'],
  ['no_magic', 'Без автоматического расширения поиска', 'bool'],
];

ACT['clear-discards'] = () => {
  if (!OB.resumes.length) return onboarding(0);
  sheet('Убрать отказы', `<p class="hint">Отменяет на hh отклики, по которым пришёл отказ. Вернуть их нельзя.</p>
    <div class="card">${tgRow('clr_block', 'Блокировать отказавших', 'больше не откликаться в эти компании')}${tgRow('clr_chat', 'Удалять и чаты', 'вместе с откликом')}</div>
    ${cap('ЕЩЁ И СТАРЫЕ ОТКЛИКИ')}${chips('clr_old', [['', 'Не трогать'], ['14', 'Старше 14 дней'], ['30', 'Старше 30 дней'], ['60', 'Старше 60 дней']])}
    <p class="hint">Старые убираются любые, даже без отказа.</p>
    <button type="button" class="btn red w" data-act="clear-run">Убрать</button>`);
};
ACT['clear-run'] = async () => {
  const old = +ST.clr_old || 0;
  if (!confirm(`Убрать на hh отклики с отказом${old ? ` и все старше ${old} дней` : ''}${ST.clr_block ? ', заблокировав отказавших' : ''}? Вернуть нельзя.`)) return;
  const args = { blacklist_discard: !!ST.clr_block, delete_chat: !!ST.clr_chat, ...(old ? { older_than: old } : {}) };
  try {
    closeAll();
    await hhApi('run', { name: 'clear-negotiations', args, confirm: true });
    toast('Убираю отказы…');
    let st;
    do { await wait(1500); st = await hhApi('status'); } while (st.stage === 'wait');
    toast(st.stage === 'done' ? 'Готово' : st.error || 'hh просит капчу: нажмите на сцену и введите её');
  } catch (e) { toast(e.message); }
};
// на этих экранах окна капчи нет: сцена (запуск агента) его показывает
const hhFail = text => /капч|captcha/i.test(text) ? toast('hh просит капчу — нажмите здесь', () => { show('home'); agentStart(); }) : null;

async function resumeInterview(resume) {
  sheet('Улучшить резюме', `<div id="ri">${spinner('Придумываю вопросы…')}</div>`);
  try {
    const list = await chatApi('questions', { resume_id: resume });
    const box = $('#ri'); if (!box) return;
    box.innerHTML = `<form class="stack" data-form="ri">${list.map((q, i) => `<label class="stack"><span class="sm">${esc(q)}</span><textarea class="field" name="a${i}" rows="2" maxlength="600"></textarea></label>`).join('')}<input class="field" name="vacancy" placeholder="Под вакансию: ссылка hh.ru, необязательно" autocomplete="off" aria-label="Вакансия"><button class="btn red w">Переписать резюме</button></form>`;
    FORMS.ri = async f => {
      const text = list.map((q, i) => [q, f.elements['a' + i].value.trim()]).filter(x => x[1]).map(x => x.join('\n')).join('\n\n').slice(0, 4000);
      if (!text) return shake(f.elements.a0);
      const vacancy = f.elements.vacancy.value.match(/vacancy\/(\d{5,})/)?.[1] || '';
      box.innerHTML = spinner('Переписываю и сверяю факты…');
      try {
        const { text: out, check } = await chatApi('rewrite', { resume_id: resume, text, vacancy });
        const warn = check.length ? `<div class="card pad warnbox">Этих чисел нет ни в резюме, ни в ответах: <b>${esc(check.join(', '))}</b>. Проверьте их перед публикацией.</div>` : '';
        box.innerHTML = `${warn}<div class="card pad" id="printable"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(out)}</p></div><button type="button" class="btn w" data-act="ri-copy">Скопировать</button><button type="button" class="btn w ghost" data-act="ri-pdf">Сохранить в PDF</button>${hint('Вставьте на hh сами: резюме там не меняется.')}`;
        ACT['ri-pdf'] = () => {
          const copy = el(`<pre id="print">${esc(out)}</pre>`);
          document.body.append(copy); window.print(); copy.remove();
        };
        ACT['ri-copy'] = () => navigator.clipboard.writeText(out).then(() => toast('Скопировано'));
      } catch (e) { box.innerHTML = hint(esc(e.message)); }
    };
  } catch (e) { const box = $('#ri'); if (box) box.innerHTML = hint(esc(e.message)); }
}
