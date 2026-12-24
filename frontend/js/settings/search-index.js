/* Что находит поиск по настройкам. */

import { TAB_LABEL } from './constants.js';
import { HUB } from './state.js';

export const SEARCH_INDEX = [
  { tab: 'general', section: 'ai', anchor: 'card-ai', color: '#6366F1', icon: 'ai', title: 'Нейросеть', sub: 'Кто отвечает, ключи и свой роутер', keys: 'нейросети ии провайдер gemini anthropic claude deepseek groq openai chatgpt роутер tokenrouter openrouter модель запасная ключи api' },
  { tab: 'general', section: 'ai', anchor: 'card-cycle', color: '#FF3B30', icon: 'loop', title: 'Отклики 24/7', sub: 'Какие площадки в круге', keys: '24/7 круглосуточно постоянный цикл расписание планировщик пауза ходов' },
  { tab: 'general', section: 'ai', anchor: 'card-distribution', color: '#0EA5E9', icon: 'layers', title: 'Распределение по площадкам', sub: 'Лимиты, включение площадок, общий дневной лимит', keys: 'распределение лимиты площадки общий дневной лимит distribute' },
  { tab: 'general', section: 'filters', anchor: 'card-selection', color: '#F43F5E', icon: 'stop', title: 'Отбор вакансий', sub: 'Формат, уровни, занятость, свежесть, дубликаты', keys: 'отбор формат уровни занятость свежесть дубликаты зарплата' },
  { tab: 'general', section: 'filters', anchor: 'card-queries', color: '#F59E0B', icon: 'tag', title: 'Запросы и исключения', sub: 'Должности, стоп-слова, компании-исключения', keys: 'запросы должности стоп-слова компании исключения blacklist' },
  { tab: 'general', section: 'filters', anchor: 'card-limits', color: '#22C55E', icon: 'speedometer', title: 'Лимиты и оценка ИИ', sub: 'Порог отсева, балл совпадения, суточные лимиты', keys: 'лимиты оценка ии match score порог балл суточный лимит linkedin' },
  { tab: 'general', section: 'filters', anchor: 'card-letters', color: '#A855F7', icon: 'letter', title: 'Письма', sub: 'Кто пишет, стиль, тон и контакты', keys: 'письма стиль тон голос пожелания контакты свой текст cover letter' },
  { tab: 'general', section: 'filters', anchor: 'card-resume', color: '#8FA3BF', icon: 'resume', title: 'Мои резюме', sub: 'Основной PDF для писем', keys: 'резюме pdf загрузить заменить cv' },
  { tab: 'general', section: 'app', anchor: 'card-notes', color: '#F97316', icon: 'bolt', title: 'Приложение', sub: 'Тема и первая настройка', keys: 'тема оформление первая настройка мастер' },
  { tab: 'hh', anchor: 'hh-head', color: '#10B981', icon: 'speedometer', title: 'hh.ru: площадка работает и лимит', sub: 'Включить, сегодня N из M, выйти', keys: 'hh.ru лимит в день площадка работает выйти' },
  { tab: 'hh', anchor: 'hh-account', color: '#8FA3BF', icon: 'resume', title: 'Резюме с hh.ru', sub: 'С каким резюме откликаться, поднимать резюме', keys: 'hh.ru резюме поднимать' },
  { tab: 'hh', anchor: 'hh-queries', color: '#F59E0B', icon: 'tag', title: 'Ключевые запросы hh', sub: 'Запросы и живые счётчики вакансий', keys: 'hh ключевые запросы python backend счётчики' },
  { tab: 'hh', anchor: 'hh-salary', drawer: 'hh-salary', color: '#22C55E', icon: 'wallet', title: 'Зарплата на hh', sub: 'Минимум и валюта', keys: 'hh зарплата валюта' },
  { tab: 'hh', anchor: 'hh-geo', drawer: 'hh-geo', color: '#06B6D4', icon: 'geo', title: 'География hh', sub: 'Город, переезд, удалёнка', keys: 'hh география город удалёнка переезд' },
  { tab: 'hh', anchor: 'hh-conditions', drawer: 'hh-conditions', color: '#0EA5E9', icon: 'briefcase', title: 'График и выдача hh', sub: 'График, тесты, сортировка', keys: 'hh график тесты сортировка аккредитованные' },
  { tab: 'hh', anchor: 'hh-schedule', color: '#F97316', icon: 'calendar', title: 'Когда откликаться на hh', sub: 'Дни и часы заходов', keys: 'hh расписание дни часы заходы' },
  { tab: 'hh', anchor: 'hh-chat', color: '#F97316', icon: 'letter', title: 'Чат с работодателем hh', sub: 'Автоответ ботам и уведомления', keys: 'hh чат автоответ боты уведомления прощание напоминание' },
  { tab: 'hh', anchor: 'hh-near', color: '#10B981', icon: 'geo', title: 'Искать рядом', sub: 'Точка на карте, метро или адрес и радиус', keys: 'hh рядом карта радиус метро адрес расстояние' },
  { tab: 'hh', anchor: 'hh-extra', color: '#0EA5E9', icon: 'filter', title: 'Редкие фильтры hh', sub: 'Рабочие дни, метки, роли, компании, отрасли, метро', keys: 'hh рабочие дни метки роли компании отрасли метро премиум' },
  
  { tab: 'telegram', anchor: 'telegram-head', color: '#0EA5E9', icon: 'shield', title: 'Telegram: площадка работает', sub: 'Сбор постов и выход из аккаунта', keys: 'telegram аккаунт сессия выйти парсер' },
  { tab: 'telegram', anchor: 'tg-watch', color: '#8B5CF6', icon: 'filter', title: 'Парсер и фильтры постов', sub: 'Ключевые слова, стоп-слова, ИИ-отсев', keys: 'telegram парсер фильтры постов слова ии' },
  { tab: 'telegram', anchor: 'tg-channels', color: '#0EA5E9', icon: 'channels', title: 'Каналы и чаты Telegram', sub: 'Список каналов и счётчики постов', keys: 'telegram каналы чаты добавить канал' },
  { tab: 'telegram', anchor: 'tg-auto', color: '#F97316', icon: 'letter', title: 'Автосообщения HR', sub: 'Лимит, часы, задержки, шаблон', keys: 'telegram автосообщения лимит часы задержка шаблон' },
  
  { tab: 'habr', anchor: 'habr-search', color: '#38BDF8', icon: 'code', title: 'Поиск и фильтры Хабр Карьеры', sub: 'Ключевые слова, уровень, зарплата', keys: 'хабр поиск фильтры ключевые слова уровень зарплата' },
  
  { tab: 'linkedin', anchor: 'li-search', color: '#0A66C2', icon: 'search', title: 'Поиск LinkedIn', sub: 'Ключевые слова, страны и города', keys: 'linkedin поиск ключевые слова страны города' },
  { tab: 'linkedin', anchor: 'li-filters', color: '#38BDF8', icon: 'filter', title: 'Фильтры LinkedIn', sub: 'Где, сортировка и компании', keys: 'linkedin фильтры страны города сортировка компании' },
  
  { tab: 'avito', anchor: 'av-search', color: '#00AAFF', icon: 'search', title: 'Поиск Авито', sub: 'Ключевые слова, опыт, занятость, график', keys: 'авито avito поиск ключевые слова опыт занятость график' },
  { tab: 'avito', anchor: 'av-filters', color: '#10B981', icon: 'filter', title: 'Зарплата и особенности Авито', sub: 'Вилка и теги вакансий', keys: 'авито avito зарплата вилка особенности теги' },
  { tab: 'geekjob', anchor: 'geekjob-search', color: '#65B762', icon: 'code', title: 'Поиск и специализации GeekJob', sub: 'Ключевые слова, теги, зарплата и сортировка', keys: 'geekjob гикджоб поиск специализации теги зарплата сортировка' },
  { tab: 'geekjob', anchor: 'geekjob-filters', color: '#65B762', icon: 'filter', title: 'Фильтры GeekJob', sub: 'Зарплата, сортировка, переезд и агентства', keys: 'geekjob фильтры формат занятость зарплата свежесть' },
  { tab: 'getmatch', anchor: 'getmatch-search', color: '#8B5CF6', icon: 'search', title: 'Поиск и специализации GetMatch', sub: 'Ключевые слова, регион, уровень и зарплата', keys: 'getmatch гетматч поиск специализации регион уровень зарплата' },
  { tab: 'getmatch', anchor: 'getmatch-filters', color: '#8B5CF6', icon: 'filter', title: 'Фильтры GetMatch', sub: 'Зарплата и свежесть', keys: 'getmatch фильтры зарплата свежесть' }
];

HUB.searchIndex = SEARCH_INDEX;

export function paletteGroupLabel(key) {
  return TAB_LABEL[key] || (key === 'action' ? 'Быстрые действия' : String(key || ''));
}
