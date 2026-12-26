'use strict';
/* Состояние интерфейса и подписи вариантов. */

// Настройки. У Sizif каждое изменение сразу уходит в POST /api/app/settings, кнопки «Сохранить» нет.
const ST = {
  min_salary: '', show_no_salary: true, city: [], city_any: false, reloc: [], fmt: ['remote'], emp: 'full',
  stop: [], title_only: false, skip_tests: false, labels: [], order_by: '', clr_block: false, clr_chat: false, clr_old: '', accr: false, excl: [], mode: 'balance', rules: [], rule_text: '', min_fit: '0',
  letter_mode: 'ai', letter_style: 'neutral', letter_tone: 'natural', letter_contacts: '', letter_notes: '', letter_prompt: '', letter_links: '', letter_own: '',
  reply: 'bots', theme: localStorage.getItem('cj-theme') || new URLSearchParams(location.search).get('theme') || 'dark',
};
const APP = { src: 'hh' };
const FMT = { any: 'Любой', remote: 'Удалёнка', office: 'Офис', hybrid: 'Гибрид', travel: 'Разъездной' }, EMP = { full: 'Полная', part: 'Подработка', all: 'Всё вместе' };
const TONE = { business: 'деловой', natural: 'естественный', lively: 'живой' };
// Структура письма; подписи дублируют бэкенд (hh_ai.LETTER_STYLE_LABELS),
// потому что сводка рисуется до ответа /api/hh/ai.
const LSTYLE = { memorable: 'запоминающийся', neutral: 'нейтральный', classic: 'классический' };
const MODES = [['normal', 'Как обычно', 'ИИ убирает только явные несовпадения'], ['balance', 'Баланс', 'строже: отсеивает всё, что не подходит по резюме', 'СОВЕТУЕМ']];
const REPLY = [['off', 'Не переписываться', 'ИИ только отправляет отклики, переписку ведёте вы'], ['drafts', 'Черновики', 'ИИ готовит ответ, вы отправляете одной кнопкой'], ['bots', 'Только с ботами', 'ИИ отвечает роботам и автоворонкам, людям — вы']];
