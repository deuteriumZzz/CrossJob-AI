/* Вкладки, площадки, провайдеры и справочники настроек. */

export const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const TAB_KEY = 'cj-settings-hub-tab';

export const TABS = [
  { key: 'general', label: 'Общие', accent: '#6366F1' },
  { key: 'hh', label: 'hh.ru', accent: '#EF4444' },
  { key: 'telegram', label: 'Telegram', accent: '#0EA5E9' },
  { key: 'habr', label: 'Хабр', accent: '#38BDF8' },
  { key: 'linkedin', label: 'LinkedIn', accent: '#0A66C2' },
  { key: 'avito', label: 'Авито', accent: '#10B981' },
  { key: 'geekjob', label: 'GeekJob', accent: '#65B762' },
  { key: 'getmatch', label: 'GetMatch', accent: '#8B5CF6' }
];

export const GENERAL_SECTIONS = [
  { key: 'ai', label: 'ИИ и отклики', icon: 'ai' },
  { key: 'filters', label: 'Отбор вакансий', icon: 'filter' },
  { key: 'app', label: 'Приложение', icon: 'sliders' }
];

export const GENERAL_SECTION_KEY = 'cj-settings-general-section';
export const TAB_LABEL = Object.fromEntries(TABS.map(t => [t.key, t.label]));
export const TAB_ACCENT = Object.fromEntries(TABS.map(t => [t.key, t.accent]));

export const PLATFORM_LABEL = {
  headhunter: 'hh.ru', hh: 'hh.ru', telegram: 'Telegram', habr_career: 'Хабр Карьера',
  habr: 'Хабр Карьера', linkedin: 'LinkedIn', avito: 'Авито',
  geekjob: 'GeekJob', getmatch: 'GetMatch', direct: 'Компании', sites: 'Сайты'
};

export const LEVELS = [['intern', 'Стажёр'], ['junior', 'Junior'], ['middle', 'Middle'], ['senior', 'Senior'], ['lead', 'Lead']];
export const EMPLOYMENT = [['full', 'Полная'], ['part', 'Частичная'], ['project', 'Проект'], ['internship', 'Стажировка']];
export const FORMATS = [['remote', 'Удалённо'], ['hybrid', 'Гибрид'], ['onsite', 'Офис']];
export const HH_SCHEDULE = [['', 'Любой график'], ['fullDay', 'Полный день'], ['shift', 'Сменный'], ['flexible', 'Гибкий'], ['remote', 'Удалённый'], ['flyInFlyOut', 'Вахта']];
export const HH_ORDER = [['', 'По соответствию'], ['publication_time', 'Сначала новые'], ['salary_desc', 'Зарплата по убыванию'], ['salary_asc', 'Зарплата по возрастанию'], ['distance', 'По расстоянию']];
export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const CHANNEL_OK = /^[A-Za-z0-9_]{5,32}$/;

// Формат, уровень, занятость, свежесть и «только с зарплатой» — только в Общих:
// своих копий у площадок нет (filters.py переводит общие для каждого сайта).
export const PLATFORM_EDITABLE = {
  habr_career: ['search_positions', 'specialization_ids', 'skill_ids', 'location_ids', 'company_ids', 'salary_min', 'salary_currency'],
  linkedin: ['search_positions', 'locations', 'company_ids', 'sort_by'],
  avito: ['search_positions', 'qualification', 'employment_type', 'schedule', 'feature', 'salary_min', 'salary_max'],
  geekjob: ['search_positions', 'search_tags', 'relocate', 'exclude_agencies', 'min_salary', 'sort'],
  getmatch: ['search_positions', 'specializations', 'salary']
};
