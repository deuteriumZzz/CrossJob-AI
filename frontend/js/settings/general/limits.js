/* Общие настройки: лимиты по площадкам. */

import { EMPLOYMENT, FORMATS, LEVELS, PLATFORM_LABEL } from '../constants.js';
import { shIcon, shUI } from '../icons.js';
import { HUB } from '../state.js';
import { brandIcon, h } from '../helpers.js';
import { fieldLabel, pills, selectField, statusDot, toggleRow } from '../controls.js';
import { sourceState } from './cycle.js';

export function sourceLimitInput(id, s) {
  return s.isHH
    ? '<div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="200" data-sh-input="hh.schedule.per_day" value="' + h(s.limit) + '" aria-label="Откликов hh в день"><span>в день</span></div>'
    : '<div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="500" data-sh-source-limit="' + h(id) + '" value="' + h(s.override ? s.overrideVal : s.limit) + '" aria-label="Лимит ' + h(PLATFORM_LABEL[id]) + ' в день"><span>в день</span>' +
      (s.override ? '<button type="button" class="sh-mini-x" data-sh-action="clear-source-limit" data-id="' + h(id) + '" title="Вернуть общий лимит">' + shUI('close', 12) + '</button>' : '') + '</div>';
}

export function distributionRowsHtml() {
  const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
  return ids.map(id => {
    const s = sourceState(id);
    const { enabled, limit, applied, continuous, stateWord, stateKind, nextText, errTitle, usedPct, togglePath } = s;
    const limitInput = sourceLimitInput(id, s);
    return '<div class="sh-dist-row ' + (enabled ? '' : 'is-off') + '" data-sh-dist-row="' + h(id) + '">' +
      '<div class="sh-dist-plat"><span class="sh-dist-ic">' + brandIcon(id, 20) + '</span><div><b>' + h(PLATFORM_LABEL[id] || id) + '</b><small>' + (continuous && enabled ? 'участвует в круге 24/7' : 'своё расписание') + '</small></div></div>' +
      '<div class="sh-dist-toggle"><button type="button" class="sh-switch" role="switch" aria-checked="' + (enabled ? 'true' : 'false') + '" aria-label="' + h(PLATFORM_LABEL[id]) + ' в расписании" data-sh-toggle="' + h(togglePath) + '"><i></i></button></div>' +
      '<div class="sh-dist-limit-cell">' + limitInput + '</div>' +
      '<div class="sh-dist-today"><span class="mono"><b>' + h(applied) + '</b> / ' + h(limit) + '</span><div class="sh-dist-meter"><i style="width:' + usedPct + '%"></i></div></div>' +
      '<div class="sh-dist-status"><span class="sh-status-dot ' + stateKind + '"></span>' + (s.connected ? '<span title="' + h(errTitle) + '">' + h(stateWord) + '</span>' : '<button type="button" class="sh-link" data-sh-tab="' + (id === 'headhunter' ? 'hh' : id === 'habr_career' ? 'habr' : id) + '">' + h(stateWord) + '</button>') + '</div>' +
      '<div class="sh-dist-next">' + h(nextText) + '</div>' +
      '</div>';
  }).join('');
}

export function distributionBody() {
  const l = HUB.snap.limits;
  const totalOn = !!l.total_daily_application_limit;
  const st = HUB.status || {};
  const running = !!st.daemon_running;
  return '<div class="sh-dist-top">' +
    '<div class="sh-dist-total">' +
    '<div class="sh-row"><div class="sh-row-text"><div class="sh-row-title">Общий дневной лимит</div><div class="sh-row-sub">«Распределить» разделит его между включёнными площадками</div></div>' +
    '<button type="button" class="sh-switch" role="switch" aria-checked="' + (totalOn ? 'true' : 'false') + '" aria-label="Общий дневной лимит" data-sh-action="toggle-total-limit"><i></i></button></div>' +
    '<div class="sh-dist-total-row"><div class="sh-dist-limit"><input class="sh-input mono" type="number" min="1" max="1000" data-sh-input="limits.total_daily_application_limit" value="' + h(totalOn ? l.total_daily_application_limit : '') + '" placeholder="' + (totalOn ? '20' : 'выкл.') + '"' + (totalOn ? '' : ' disabled') + ' aria-label="Общий дневной лимит"><span>откликов в день</span></div>' +
    '<button type="button" class="sh-btn outline sm" data-sh-action="distribute"' + (totalOn ? '' : ' disabled') + '>' + shUI('spark', 13) + ' Распределить</button></div></div>' +
    '<div class="sh-dist-summary"><span>' + (running ? statusDot('ok') + ' Работает' : statusDot('warn') + ' Остановлено') + '</span><span>Сегодня всего: <b class="mono">' + h(st.total_applied_today ?? 0) + '</b>' + (st.total_daily_limit ? ' из ' + h(st.total_daily_limit) : '') + '</span></div>' +
    '</div>' +
    '<div class="sh-dist-head"><span>Площадка</span><span>Вкл.</span><span>Лимит в день</span><span>Сегодня</span><span>Статус</span><span>Следующий ход</span></div>' +
    '<div class="sh-dist-body" id="shDistRows">' + distributionRowsHtml() + '</div>' +
    '<div class="sh-hint-line">' + shIcon('info', 14) + '<span>Крестик в строке возвращает лимит по умолчанию.</span></div>';
}

export function selectionBody() {
  const s = HUB.snap.search;
  return '<div class="sh-field">' + fieldLabel('Формат работы', '<span class="sh-field-hint">ничего не выбрано — любой</span>') +
    '<div class="sh-pills" data-sh-group="search-formats">' + FORMATS.map(function (f) {
      const on = !!s[f[0]];
      return '<button type="button" class="sh-pill ' + (on ? 'on' : '') + '" data-sh-search-format="' + f[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + h(f[1]) + '</button>';
    }).join('') + '</div></div>' +
    '<div class="sh-split">' +
    '<div class="sh-field">' + fieldLabel('Уровни') + pills('search.levels', LEVELS, s.levels || [], true) + '</div>' +
    '<div class="sh-field">' + fieldLabel('Занятость') + pills('search.employment_types', EMPLOYMENT, s.employment_types || [], true) + '</div>' +
    '</div>' +
    '<div class="sh-split">' +
    selectField('search.posted_within_days', [[0, 'Любой срок'], [1, 'За сутки'], [3, 'За 3 дня'], [7, 'За неделю'], [30, 'За месяц']], s.posted_within_days, 'Опубликовано за') +
    '<div class="sh-field">' +
    toggleRow('search.only_with_salary', 'Только с зарплатой', 'Пропускать вакансии без зарплаты', s.only_with_salary) +
    toggleRow('search.apply_once_at_company', 'Один отклик в компанию', 'Не писать в одну компанию дважды', s.apply_once_at_company) +
    '</div></div>';
}
