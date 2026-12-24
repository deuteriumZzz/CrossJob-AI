/* Вкладка «Общие». */

import { GENERAL_SECTIONS } from '../constants.js';
import { shIcon } from '../icons.js';
import { HUB } from '../state.js';
import { h } from '../helpers.js';
import { shCard } from '../controls.js';
import { aiBody } from './ai.js';
import { cycleBody } from './cycle.js';
import { distributionBody, selectionBody } from './limits.js';
import { queriesBody, strictnessBody } from './search.js';
import { lettersBody, notesBody } from './letters.js';
import { resumeSlots } from '../resumes.js';

export function currentTheme() {
  try { return localStorage.getItem('cj-theme') || (typeof ST !== 'undefined' && ST.theme) || 'dark'; } catch (e) { return 'dark'; }
}

function renderGeneralSubnav() {
  const cur = HUB.ui.generalSection || 'ai';
  return '<nav class="sh-subnav-wrap" aria-label="Разделы общих настроек">' +
    '<div class="sh-subnav" role="tablist">' +
    GENERAL_SECTIONS.map(function (sec) {
      const on = sec.key === cur;
      return '<button type="button" class="sh-subnav-btn' + (on ? ' on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-sh-action="general-section" data-sh-section="' + h(sec.key) + '">' +
        shIcon(sec.icon, 15) + '<span>' + h(sec.label) + '</span></button>';
    }).join('') +
    '</div>' +
    '</nav>';
}

export function renderGeneral() {
  const sec = HUB.ui.generalSection || 'ai';
  let body = '';
  if (sec === 'ai') {
    body = '<div class="sh-bento">' +
      shCard({ anchor: 'card-ai', icon: 'ai', color: '#6366F1', title: 'Нейросеть', sub: '', cls: 'sh-col-7', index: 0, body: aiBody(), search: 'нейросети провайдеры gemini anthropic claude deepseek groq openai chatgpt свой роутер tokenrouter openrouter api ключи' }) +
      shCard({ anchor: 'card-cycle', icon: 'loop', color: '#FF3B30', title: 'Отклики 24/7', sub: '', cls: 'sh-col-5', index: 1, body: cycleBody(), search: '24/7 круглосуточно постоянный цикл расписание планировщик пауза ходов' }) +
      shCard({ anchor: 'card-distribution', icon: 'layers', color: '#0EA5E9', title: 'Лимиты по площадкам', sub: '', cls: 'sh-col-12', index: 2, body: distributionBody(), search: 'распределение лимиты площадки hh хабр linkedin авито geekjob getmatch общий дневной лимит distribute' }) +
      '</div>';
  } else if (sec === 'filters') {
    body = '<div class="sh-bento">' +
      shCard({ anchor: 'card-selection', icon: 'stop', color: '#F43F5E', title: 'Отбор вакансий', sub: '', cls: 'sh-col-6', index: 0, body: selectionBody(), search: 'отбор вакансий формат работы уровни занятость свежесть только с зарплатой один отклик в компанию дубликаты' }) +
      shCard({ anchor: 'card-queries', icon: 'tag', color: '#F59E0B', title: 'Запросы и исключения', sub: 'Для всех площадок', cls: 'sh-col-6', index: 1, body: queriesBody(), search: 'запросы должности стоп-слова компании исключения blacklist positions title_blacklist' }) +
      shCard({ anchor: 'card-limits', icon: 'speedometer', color: '#22C55E', title: 'Строгость отбора', sub: 'Для всех площадок', cls: 'sh-col-6', index: 2, body: strictnessBody(), search: 'лимиты оценка ии match score порог балл суточный лимит linkedin хранение история' }) +
      shCard({ anchor: 'card-letters', icon: 'letter', color: '#A855F7', title: 'Письма', sub: 'Для всех площадок', cls: 'sh-col-6', index: 3, body: lettersBody(), search: 'сопроводительные письма стиль тон голос пожелания контакты свой текст cover letter prompt' }) +
      shCard({ anchor: 'card-resume', icon: 'resume', color: '#8FA3BF', title: 'Мои резюме', sub: 'Одни на всё приложение: письма, площадки, Telegram и анкеты Кейса', cls: 'sh-col-12', index: 4, body: resumeSlots(), search: 'резюме pdf основное загрузить заменить cv' }) +
      '</div>';
  } else {
    body = '<div class="sh-bento">' +
      shCard({ anchor: 'card-notes', icon: 'sliders', color: '#F97316', title: 'Приложение', sub: '', cls: 'sh-col-12', index: 0, body: notesBody(), search: 'тема оформление первая настройка мастер' }) +
      '</div>';
  }
  return renderGeneralSubnav() + body;
}
