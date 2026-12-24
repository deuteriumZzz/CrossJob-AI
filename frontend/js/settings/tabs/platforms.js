/* Вкладки Хабр Карьеры, LinkedIn, Авито, GeekJob и GetMatch. */

import { HUB } from '../state.js';
import { fieldLabel, hintLine, inputField, selectField, toggleRow } from '../controls.js';
import { isPlatformConnected, platformGateHtml, platformShell } from '../platform-gate.js';
import { suggestField } from '../suggestions.js';
import { linkedinRead, resumeInfo, resumeSlot } from '../resumes.js';
import {
  generalFiltersNote, platformCatalogBody, platformKeywordsField,
} from '../platform-catalog.js';

const AVITO_FEATURES = [['', 'Любые'], ['daily_pay', 'Ежедневные выплаты'], ['until_17', 'До 17:00'], ['no_heavy_lifting', 'Без тяжёлых нагрузок'], ['start_tomorrow', 'Начать завтра']];

export function renderHabr() {
  if (!isPlatformConnected('habr')) return platformGateHtml('habr');
  const p = HUB.snap.platform.habr_career || {};
  return platformShell('habr', {
    resume: [{ anchor: 'habr-resume', icon: 'resume', color: '#F59E0B', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('habr'), search: 'резюме pdf письма оценка' }],
    search: [{ anchor: 'habr-search', icon: 'code', color: '#38BDF8', title: 'Должности и специализации', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('habr_career', p) + platformCatalogBody('habr_career'), search: 'хабр ключевые слова специализации каталог' }],
    filters: [{ anchor: 'habr-filters', icon: 'filter', color: '#F59E0B', title: 'Фильтры Хабра', sub: 'Зарплата, навыки, города и компании',
      body: generalFiltersNote('habr_career') +
        '<div class="sh-split">' +
        inputField('platform.habr_career.salary_min', p.salary_min, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
        selectField('platform.habr_career.salary_currency', [['RUR', '₽ Рубль'], ['EUR', '€ Евро'], ['USD', '$ Доллар'], ['KZT', '₸ Тенге'], ['UAH', '₴ Гривна']], p.salary_currency || 'RUR', 'Валюта') +
        '</div>' +
        '<div class="sh-split">' +
        suggestField('platform.habr_career.skill_ids', 'habr_skill', 'Навыки', 'Например, Redis') +
        suggestField('platform.habr_career.location_ids', 'habr_city', 'Города', 'Например, Москва', { tone: 'amber' }) +
        '</div>' +
        suggestField('platform.habr_career.company_ids', 'habr_company', 'Только эти компании', 'Название компании'),
      search: 'хабр фильтры опыт квалификация занятость зарплата валюта навыки города компании' }]
  });
}

export function renderLinkedIn() {
  if (!isPlatformConnected('linkedin')) return platformGateHtml('linkedin');
  const p = HUB.snap.platform.linkedin || {};
  return platformShell('linkedin', {
    agent: [{ anchor: 'li-agent', icon: 'spark', color: '#0A66C2', title: 'Агент Линк', sub: 'Заполняет анкеты LinkedIn', body: window.CJAppsHub.linkedinAgentHtml(), search: 'linkedin агент линк анкета easy apply ответы' }],
    resume: [{ anchor: 'li-resume', icon: 'resume', color: '#0A66C2', title: 'Резюме для LinkedIn', sub: 'Английское из «Моих резюме»: уходит с Easy Apply', body: resumeSlot('linkedin') + linkedinRead(), search: 'linkedin резюме pdf easy apply английское' }],
    search: [{ anchor: 'li-search', icon: 'search', color: '#0A66C2', title: 'Должности', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('linkedin', p), search: 'linkedin должности ключевые слова' }],
    filters: [{ anchor: 'li-filters', icon: 'filter', color: '#38BDF8', title: 'Фильтры LinkedIn', sub: 'Где, сортировка и компании',
      body: generalFiltersNote('linkedin') +
        suggestField('platform.linkedin.locations', 'li_geo', 'Страны и города', 'Например, Berlin', { tone: 'amber' }) +
        selectField('platform.linkedin.sort_by', [['', 'По соответствию'], ['DD', 'Сначала новые']], p.sort_by || '', 'Сортировка') +
        suggestField('platform.linkedin.company_ids', 'li_company', 'Только эти компании', 'Название компании, например Revolut'),
      search: 'linkedin страны города формат опыт занятость сортировка компании свежесть' }]
  });
}

// На Авито опыт — один вариант и точное совпадение, а уровней в Общих может быть несколько.
function avitoLevelNote(p) {
  const chosen = HUB.snap.search.levels || [];
  if (p.qualification || chosen.length < 2) return '';
  return hintLine('briefcase', 'В «Общих» выбрано несколько уровней, а Авито принимает только один. Поэтому опыт не ограничиваем: подходит ли вакансия, решает оценка ИИ.');
}

export function renderAvito() {
  if (!isPlatformConnected('avito')) return platformGateHtml('avito');
  const p = HUB.snap.platform.avito || {};
  return platformShell('avito', {
    resume: [{ anchor: 'av-resume', icon: 'resume', color: '#00AAFF', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('avito'), search: 'резюме pdf письма оценка' }],
    search: [{ anchor: 'av-search', icon: 'search', color: '#00AAFF', title: 'Должности', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('avito', p), search: 'авито ключевые слова должности' }],
    filters: [{ anchor: 'av-filters', icon: 'filter', color: '#10B981', title: 'Фильтры Авито', sub: 'Точный опыт, график, зарплата и особенности',
      body: generalFiltersNote('avito') +
        '<div class="sh-mini-grid sh-mini-grid-3">' +
        selectField('platform.avito.qualification', [['', 'По уровню из Общих'], ['no_experience', 'Без опыта'], ['under_1_year', 'До года'], ['over_1_year', 'От года'], ['over_3_years', 'От 3 лет'], ['over_5_years', 'От 5 лет']], p.qualification || '', 'Опыт') +
        selectField('platform.avito.employment_type', [['', 'Как в Общих'], ['temporary', 'Временная']], p.employment_type || '', 'Занятость') +
        selectField('platform.avito.schedule', [['', 'Любой график'], ['fixed', 'Фиксированный'], ['flexible', 'Гибкий'], ['shift', 'Сменный'], ['rotation', 'Вахта']], p.schedule || '', 'График') +
        '</div>' + avitoLevelNote(p) +
        '<div class="sh-split">' +
        inputField('platform.avito.salary_min', p.salary_min, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
        inputField('platform.avito.salary_max', p.salary_max, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата до', suffix: '₽', mono: true }) +
        '</div>' +
        selectField('platform.avito.feature', AVITO_FEATURES, p.feature || '', 'Особенности'),
      search: 'авито опыт занятость график формат удалённо гибрид офис зарплата особенности выплаты' }]
  });
}

export function renderGeekJob() {
  if (!isPlatformConnected('geekjob')) return platformGateHtml('geekjob');
  const p = HUB.snap.platform.geekjob || {};
  return platformShell('geekjob', {
    resume: [{ anchor: 'geekjob-resume', icon: 'resume', color: '#65B762', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('geekjob'), search: 'резюме pdf письма оценка' }],
    search: [{ anchor: 'geekjob-search', icon: 'code', color: '#65B762', title: 'Должности и специализации', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('geekjob', p) + platformCatalogBody('geekjob'), search: 'geekjob ключевые слова специализации теги' }],
    filters: [{ anchor: 'geekjob-filters', icon: 'filter', color: '#65B762', title: 'Фильтры GeekJob', sub: 'Зарплата, сортировка, переезд и агентства',
      body: generalFiltersNote('geekjob') +
        '<div class="sh-split">' +
        inputField('platform.geekjob.min_salary', p.min_salary, { type: 'number', min: 0, max: 10000000, step: 10000, labelTop: 'Зарплата от', suffix: '₽', mono: true }) +
        selectField('platform.geekjob.sort', [[0, 'По соответствию'], [1, 'По дате'], [2, 'По зарплате']], String(p.sort || 0), 'Сортировка') +
        '</div>' +
        '<div class="sh-split">' +
        toggleRow('platform.geekjob.relocate', 'С переездом', 'Показывать вакансии с релокацией', p.relocate) +
        toggleRow('platform.geekjob.exclude_agencies', 'Без агентств', 'Скрывать кадровые агентства', p.exclude_agencies) +
        '</div>',
      search: 'geekjob формат удалённо офис занятость зарплата сортировка переезд агентства свежесть' }]
  });
}

export function renderGetMatch() {
  if (!isPlatformConnected('getmatch')) return platformGateHtml('getmatch');
  const p = HUB.snap.platform.getmatch || {};
  return platformShell('getmatch', {
    resume: [{ anchor: 'getmatch-resume', icon: 'resume', color: '#8B5CF6', title: 'По чему ИИ пишет письма', sub: 'Резюме для писем и оценки вакансий', body: resumeInfo('getmatch'), search: 'резюме pdf письма оценка' }],
    search: [{ anchor: 'getmatch-search', icon: 'search', color: '#8B5CF6', title: 'Должности и специализации', sub: 'Пусто — берём должности из Общих', body: platformKeywordsField('getmatch', p) + platformCatalogBody('getmatch'), search: 'getmatch ключевые слова специализации' }],
    filters: [{ anchor: 'getmatch-filters', icon: 'filter', color: '#8B5CF6', title: 'Фильтры GetMatch', sub: 'Зарплата от',
      body: generalFiltersNote('getmatch') +
        selectField('platform.getmatch.salary', [[0, 'Любая'], [150000, 'от 150 000 ₽'], [200000, 'от 200 000 ₽'], [250000, 'от 250 000 ₽'], [350000, 'от 350 000 ₽']], p.salary || 0, 'Зарплата'),
      search: 'getmatch регион формат опыт уровень зарплата свежесть' }]
  });
}
