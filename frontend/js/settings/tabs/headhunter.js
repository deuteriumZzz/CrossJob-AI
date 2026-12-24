/* Вкладка hh.ru. */

import { HH_SCHEDULE, WEEKDAYS } from '../constants.js';
import { shIcon, shUI } from '../icons.js';
import { HUB } from '../state.js';
import { curSym, h, shNum } from '../helpers.js';
import {
  fieldLabel, hintLine, pills, shFilterCard, textareaField, toggleRow,
} from '../controls.js';
import { isPlatformConnected, platformGateHtml, platformShell } from '../platform-gate.js';
import { suggestField } from '../suggestions.js';
import { nearBody } from '../nearby.js';
import { generalFiltersNote } from '../platform-catalog.js';
import { profileFilled, profileSummary } from '../drawers/profile.js';

export function hhParams() { return HUB.snap.hh.schedule.params || {}; }

// Очередь категорий опыта: первой — та, куда попадает стаж в профессии;
// лимит откликов тратится слева направо.
const HH_BUCKET = { noExperience: 'без опыта', between1And3: '1–3 года', between3And6: '3–6 лет', moreThan6: 'более 6 лет' };

function hhExperienceQueue() {
  const e = (HUB.snap.hh && HUB.snap.hh.experience) || {};
  const queue = e.queue || [];
  if (!queue.length) return hintLine('briefcase', 'Уровни в «Общих» не выбраны, поэтому опыт не ограничен.');
  const steps = queue.map((b, i) => '<span class="sh-xq' + (i === 0 ? ' main' : '') + '" style="--i:' + i + '">' + h(HH_BUCKET[b] || b) + '</span>').join('<span class="sh-xq-arrow" aria-hidden="true">→</span>');
  return '<div class="sh-xq-line">' + shIcon('briefcase', 14) + '<span class="sh-xq-cap">Опыт по очереди</span>' + steps +
    (e.profession ? '<span class="sh-xq-note">первым идёт ваш стаж: ' + h(e.profession) + '</span>' : '') + '</div>';
}

function hhLabelSalary(p) {
  const cur = p.currency || 'RUR';
  return p.salary > 0 ? 'от ' + shNum(p.salary) + ' ' + curSym(cur) : 'Любая';
}

function hhLabelGeo(p) {
  const parts = [];
  if (p.city_any) parts.push('Все города');
  else if ((p.city || []).length) parts.push(p.city.slice(0, 2).join(', ') + ((p.city || []).length > 2 ? ' +' + (p.city.length - 2) : ''));
  if ((p.reloc || []).length) parts.push('переезд: ' + p.reloc.length);
  return parts.join(' · ') || 'Любая география';
}

function hhLabelConditions(p) {
  const parts = [];
  if (p.schedule) parts.push((HH_SCHEDULE.find(s => s[0] === p.schedule) || [])[1] || p.schedule);
  if (p.skip_tests) parts.push('без тестов');
  if (p.title_only) parts.push('только в названии');
  if (p.accr) parts.push('аккредитованные IT');
  return parts.join(' · ') || 'Любой график';
}

function hhQueriesBody() {
  const queries = hhParams().queries || [];
  const counts = HUB.hhCounts || null;
  return '<div class="sh-query-chips" data-sh-query-list>' +
    (queries.length ? queries.map((text, i) => {
      let cnt = null;
      if (counts && Object.prototype.hasOwnProperty.call(counts, text)) cnt = counts[text];
      return '<span class="sh-query-chip" data-sh-query-index="' + i + '" data-sh-query-text="' + h(text) + '">' +
        '<span class="sh-query-text">' + h(text) + '</span>' +
        '<span class="sh-query-count mono' + (counts === null ? ' loading' : '') + '" data-sh-query-count="' + i + '">' + (counts === null ? '[…]' : cnt != null ? '[' + shNum(cnt) + ']' : '[—]') + '</span>' +
        '<button type="button" class="sh-query-x" data-sh-action="hh-remove-query" data-index="' + i + '" aria-label="Удалить запрос ' + h(text) + '">' + shUI('close', 11) + '</button></span>';
    }).join('') : '<span class="sh-query-empty">Запросов пока нет.</span>') +
    '</div>' +
    '<form class="sh-query-add" data-sh-form="hh-query"><input class="sh-input" name="query" placeholder="Например, Python Backend" autocomplete="off" aria-label="Новый ключевой запрос">' +
    '<button type="submit" class="sh-btn primary sm">' + shUI('plus', 13) + 'Добавить запрос</button></form>';
}

function hhAccountBody() {
  const hh = HUB.snap.hh;
  const selected = hhParams().resume_id || '';
  const resumes = hh.resumes || [];
  const rows = resumes.length ? '<div class="sh-resumes">' +
    resumes.map(r => '<button type="button" class="sh-resume-opt' + (selected === r.id ? ' on' : '') + '" data-sh-action="hh-set-resume" data-id="' + h(r.id || '') + '">' +
      '<span class="sh-resume-ic">' + shIcon('resume', 15) + '</span><span class="sh-resume-txt"><b>' + h(r.title || 'Резюме') + '</b><small>' + h(r.status || 'на hh.ru') + '</small></span>' +
      '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>').join('') +
    (resumes.length > 1 ? '<button type="button" class="sh-resume-opt' + (!selected ? ' on' : '') + '" data-sh-action="hh-set-resume" data-id="">' +
      '<span class="sh-resume-ic">' + shIcon('layers', 15) + '</span><span class="sh-resume-txt"><b>Все резюме по очереди</b><small>чередовать при откликах</small></span>' +
      '<span class="sh-prov-check">' + shUI('check', 11) + '</span></button>' : '') + '</div>'
    : '<div class="sh-empty-line">' + shIcon('resume', 18) + '<span>Резюме с hh.ru ещё не загружены.</span></div>';
  return rows + toggleRow('hh.schedule.bump', 'Поднимать резюме', 'каждые 4 часа, пока приложение открыто', hh.schedule.bump);
}

function hhQueriesCardBody() {
  const counts = HUB.hhCounts;
  const total = counts ? Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0) : null;
  const base = (HUB.snap.search && HUB.snap.search.positions) || [];
  return (base.length ? hintLine('tag', 'Сначала ищем по должностям из <button type="button" class="sh-link" data-sh-action="goto-general-filters">Общих</button>: ' + h(base.join(', ')) + '. Потом по запросам ниже.') : '') +
    '<div data-sh-region="hh-queries">' + hhQueriesBody() + '</div>' +
    '<div class="sh-inline-note"><span>Суммарно по запросам: <b class="mono" id="shQueriesTotal">' + (total == null ? '—' : shNum(total)) + '</b> вакансий</span>' +
    '<button type="button" class="sh-mini-link" data-sh-action="hh-refresh-counts">' + shUI('refresh', 12) + ' обновить счётчики</button></div>';
}

function hhScheduleBody() {
  const sched = HUB.snap.hh.schedule;
  const continuous = !!HUB.snap.limits.continuous_cycle_enabled;
  const days = Array.isArray(sched.days) ? sched.days.map(String) : [];
  const hours = Array.isArray(sched.hours) ? sched.hours.map(String) : [];
  const hoursHtml = '<div class="sh-hours" data-sh-group="hh.schedule.hours">' + Array.from({ length: 24 }, (_, hh) => {
    const on = hours.includes(String(hh));
    return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-multi="hh.schedule.hours" data-sh-value="' + hh + '" aria-pressed="' + on + '" aria-label="' + hh + ':00">' + hh + '</button>';
  }).join('') + '</div>';
  const note = continuous
    ? '<div class="sh-warn-line">' + shUI('loop', 14) + '<span>Включён круг 24/7: отклики идут весь день в пределах лимита.</span></div>'
    : hintLine('calendar', 'Дневной лимит делится между заходами.');
  if (continuous) return note;
  return '<div class="sh-field">' + fieldLabel('Дни недели') + pills('hh.schedule.days', WEEKDAYS.map((d, i) => [String(i), d]), days, true) + '</div>' +
    '<div class="sh-field">' + fieldLabel('Часы заходов', '<span class="sh-field-hint">' + (hours.length ? hours.length + ' заходов' : 'не выбрано') + '</span>') + hoursHtml + '</div>' +
    note;
}

export function hhMessagesBody() {
  const sched = HUB.snap.hh.schedule;
  const bots = !!sched.reply;
  const opts = [['off', 'Не переписываться', 'Переписку ведёте вы'], ['bots', 'Только с чат-ботами', 'ИИ отвечает роботам работодателей, людям — вы · рекомендуем']];
  return '<div class="sh-field">' + fieldLabel('Переписка', replierLine(sched)) +
    '<div class="sh-choice2" data-sh-group="hh.schedule.reply">' + opts.map(o => {
      const on = (o[0] === 'bots') === bots;
      return '<button type="button" class="sh-choice' + (on ? ' on' : '') + '" data-sh-choose="hh.schedule.reply" data-sh-value="' + o[0] + '" aria-pressed="' + on + '"><b>' + h(o[1]) + '</b><small>' + h(o[2]) + '</small></button>';
    }).join('') + '</div></div>' +
    (bots ? toggleRow('hh.schedule.remind', 'Напоминать о себе, если 2 дня тишина', 'ИИ напишет работодателю, если тот не ответил', sched.remind) : '') +
    toggleRow('hh.schedule.notify', 'Сообщать о новых ответах', 'раз в полчаса проверять чаты', sched.notify) +
    '<details class="sh-adv"><summary>Тексты автоответов</summary><div class="sh-stack">' +
    textareaField('hh.schedule.chat_farewell', sched.chat_farewell || '', 2, 'Если работодатель отказал…', 'Прощальное сообщение') +
    textareaField('hh.schedule.chat_bump', sched.chat_bump || '', 2, 'Например: коротко, без извинений', 'Пожелания к напоминанию о себе') +
    '</div></details>';
}

// K4: работает ли автоответчик — одной строкой
function replierLine(sched) {
  if (!sched.reply) return '';
  const r = sched.replier || {};
  const since = r.started ? new Date(r.started).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
  const text = { wait: 'автоответчик работает' + (since ? ' с ' + since : ''), captcha: 'автоответчик ждёт капчу', code: 'автоответчик ждёт код входа', input: 'автоответчик ждёт ответа', error: 'автоответчик остановился с ошибкой' }[r.stage] || 'начнёт отвечать, когда запустите агента в «Общении»';
  return '<span class="sh-field-hint">' + h(text) + '</span>';
}

function hhExtraFiltersBody() {
  const p = hhParams();
  const workdays = [
    ['FIVE_ON_TWO_OFF', '5/2'], ['TWO_ON_TWO_OFF', '2/2'], ['SIX_ON_ONE_OFF', '6/1'],
    ['THREE_ON_THREE_OFF', '3/3'], ['FOUR_ON_FOUR_OFF', '4/4'], ['FOUR_ON_THREE_OFF', '4/3'],
    ['FOUR_ON_TWO_OFF', '4/2'], ['THREE_ON_TWO_OFF', '3/2'], ['TWO_ON_ONE_OFF', '2/1'],
    ['ONE_ON_THREE_OFF', '1/3'], ['ONE_ON_TWO_OFF', '1/2'], ['WEEKEND', 'Выходные'],
    ['FLEXIBLE', 'Гибкий'], ['OTHER', 'Другой']
  ];
  const labels = [
    ['not_from_agency', 'Без агентств'], ['low_performance', 'Мало откликов'], ['accept_labor_contract', 'Трудовой договор'],
    ['with_address', 'С адресом'], ['internship', 'Стажировка'], ['night_shifts', 'Ночные смены'],
    ['accept_kids', 'Для детей'], ['accept_teens', 'Для подростков']
  ];
  return '<div class="sh-field">' + fieldLabel('Рабочие дни', '<span class="sh-field-hint">график сменности hh.ru</span>') +
    pills('hh.schedule.params.work_schedule_by_days', workdays, p.work_schedule_by_days || [], true) + '</div>' +
    '<div class="sh-field">' + fieldLabel('Метки вакансий', '<span class="sh-field-hint">фильтры hh.ru</span>') + pills('hh.schedule.params.labels', labels, p.labels || [], true) + '</div>' +
    '<details class="sh-adv"><summary>Роли, компании, отрасли и метро</summary><div class="sh-stack">' +
    '<div class="sh-split">' +
    suggestField('hh.schedule.params.professional_role_ids', 'hh_role', 'Профессиональные роли', 'Например, программист') +
    suggestField('hh.schedule.params.employer_ids', 'hh_company', 'Только эти компании', 'Название компании') +
    '</div>' +
    suggestField('hh.schedule.params.excluded_employer_ids', 'hh_company', 'Не откликаться в компании', 'Название компании', { tone: 'danger' }) +
    '<div class="sh-split">' +
    suggestField('hh.schedule.params.industry', 'hh_industry', 'Отрасли', 'Например, банк', { sep: ';' }) +
    suggestField('hh.schedule.params.metro', 'hh_metro', 'Станции метро', 'Например, Курская', { sep: ',' }) +
    '</div>' +
    toggleRow('hh.schedule.params.no_magic', 'Без автоматического расширения поиска', 'Не расширять запросы синонимами', !!p.no_magic) +
    toggleRow('hh.schedule.params.email_employer', 'Письмо на почту работодателя', 'Вместе с откликом, без отдельной проверки', !!p.email_employer) +
    '</div></details>';
}

export function renderHH() {
  if (!isPlatformConnected('hh')) return platformGateHtml('hh');
  const p = hhParams();
  return platformShell('hh', {
    search: [{ anchor: 'hh-queries', icon: 'tag', color: '#F59E0B', title: 'Запросы', sub: 'Число рядом с запросом: сколько вакансий сейчас на hh.ru', badge: (p.queries || []).length + ' активных', body: hhQueriesCardBody(), search: 'ключевые запросы hh python backend fastapi добавить запрос счётчики' }],
    filters: [
      '<div class="sh-col-12">' + generalFiltersNote('headhunter') + hhExperienceQueue() + '</div>' +
      '<div class="sh-hh-filters sh-col-12">' +
      shFilterCard({ drawer: 'hh-salary', anchor: 'hh-salary', icon: 'wallet', color: '#22C55E', title: 'Зарплата', sub: 'Минимум и валюта', value: hhLabelSalary(p), index: 2 }) +
      shFilterCard({ drawer: 'hh-geo', anchor: 'hh-geo', icon: 'geo', color: '#06B6D4', title: 'Где', sub: 'Город, переезд, удалёнка', value: hhLabelGeo(p), index: 3 }) +
      shFilterCard({ drawer: 'hh-conditions', anchor: 'hh-conditions', icon: 'briefcase', color: '#0EA5E9', title: 'График и выдача', sub: 'График, тесты, поиск в названии, сортировка', value: hhLabelConditions(p), index: 4 }) +
      '</div>'
    ],
    resume: [{ anchor: 'hh-account', icon: 'resume', color: '#8FA3BF', title: 'Резюме с hh.ru', sub: 'С каким резюме откликаться', body: hhAccountBody(), search: 'hh.ru резюме поднимать' },
      '<div class="sh-col-12">' + shFilterCard({ drawer: 'hh-profile', anchor: 'hh-profile', icon: 'user', color: '#A78BFA', title: 'Анкета о себе · ' + profileFilled(), sub: 'Ответы ИИ на тесты и вопросы работодателей', value: profileSummary(), hint: 'Пустые поля ИИ не использует', index: 1 }) + '</div>'],
    messages: [{ anchor: 'hh-chat', icon: 'letter', color: '#F97316', title: 'Чат с работодателем', sub: '', body: hhMessagesBody(), search: 'hh чат переписка автоответ боты уведомления прощание напоминание' }],
    schedule: [{ anchor: 'hh-schedule', icon: 'calendar', color: '#F97316', title: 'Когда откликаться', sub: '', body: hhScheduleBody(), search: 'расписание hh дни часы заходы' }],
    more: [
      { anchor: 'hh-near', icon: 'geo', color: '#10B981', title: 'Искать рядом', sub: 'Ближние вакансии идут первыми', body: nearBody(), search: 'рядом карта радиус метро адрес расстояние координаты точка' },
      { anchor: 'hh-extra', icon: 'filter', color: '#0EA5E9', title: 'Редкие фильтры hh.ru', sub: '', body: hhExtraFiltersBody(), search: 'hh фильтры рабочие дни сменность метки роли компании отрасли метро no_magic' },
      { anchor: 'hh-discards', icon: 'trash', color: '#F43F5E', title: 'Уборка отказов', sub: 'Отменяет отклики, на которые пришёл отказ', body: '<button type="button" class="sh-btn" data-act="clear-discards">Убрать отказы…</button>', search: 'hh убрать отказы очистить отклики' }
    ]
  });
}
