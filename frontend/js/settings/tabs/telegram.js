/* Вкладка Telegram. */

import { shIcon, shUI } from '../icons.js';
import { HUB } from '../state.js';
import { fmtShort, h, shNum } from '../helpers.js';
import {
  chipBox, fieldLabel, hintLine, inputField, selectField, textareaField, toggleRow,
} from '../controls.js';
import { isPlatformConnected, platformGateHtml, platformShell } from '../platform-gate.js';
import { resumeExtraList, resumeSlots } from '../resumes.js';

function tgWatchBody() {
  const w = HUB.snap.telegram_watch || {};
  const tg = HUB.snap.telegram || {};
  const defaults = (w.default_keywords || []).slice(0, 6);
  const running = !!w.running;
  const warn = w.enabled && !running ? '<div class="sh-warn-line">' + shUI('info', 14) + '<span>Парсер подключается к каналам. Если это надолго, проверьте вход в Telegram.</span></div>' : '';
  return toggleRow('watch.enabled', 'Собирать новые посты', '', w.enabled) + warn +
    '<div class="sh-field">' + fieldLabel('Ключевые слова', '<span class="sh-count-badge" data-sh-chip-count="watch.keywords">' + (w.keywords || []).length + '</span>') +
    chipBox('watch.keywords', w.keywords || [], 'info', 'Добавить слово…') +
    (defaults.length && !(w.keywords || []).length ? '<div class="sh-field-hint sh-mt6">По умолчанию из должностей: ' + h(defaults.join(', ')) + '</div>' : '') + '</div>' +
    '<div class="sh-field">' + fieldLabel('Стоп-слова', '<span class="sh-count-badge" data-sh-chip-count="watch.stop_words">' + (w.stop_words || []).length + '</span>') +
    chipBox('watch.stop_words', w.stop_words || [], 'danger', 'Добавить стоп-слово…') + '</div>' +
    hintLine('filter', 'Города, уровни, формат, зарплата и чёрные списки берутся из <button type="button" class="sh-link" data-sh-action="goto-general-filters">«Общих»</button>.') +
    '<div class="sh-split">' +
    toggleRow('watch.llm_vacancy_filter', 'ИИ-фильтр вакансий', 'Проверять соответствие должности и стека', w.llm_vacancy_filter) +
    toggleRow('watch.preview_before_send', 'Показывать текст перед отправкой', 'Автоотправка готовит черновик', w.preview_before_send) +
    toggleRow('watch.night_to_morning', 'Ночные вакансии — утром', 'Откладывать уведомления до утра', w.night_to_morning) +
    '</div>' +
    inputField('watch.role_bonus', w.role_bonus || '', { labelTop: 'Что для вас плюс', placeholder: 'Например, работа с ИИ-инструментами', attrs: ' maxlength="500"' }) +
    '<div class="sh-mini-grid sh-mini-grid-3">' +
    inputField('telegram.max_post_age_days', tg.max_post_age_days, { type: 'number', min: 1, max: 30, labelTop: 'Смотреть посты за последние', suffix: 'дней', mono: true }) +
    '<div class="sh-field"><div class="sh-field-label"><span>Парсер</span></div><div class="sh-window-line">' + (running ? 'работает' : 'не запущен') + (w.last_post_at ? ' · последний пост ' + h(fmtShort(w.last_post_at)) : '') + '</div></div>' +
    '</div>';
}

const CHANNELS_SHOWN = 12;

function tgChannelsBody(list) {
  list = list || 'channels';
  const tg = HUB.snap.telegram || {};
  const channels = tg[list] || [];
  const counts = tg.channel_counts || {};
  const ckey = s => String(s || '').trim().replace(/^@/, '').toLowerCase();
  const countMap = {};
  Object.keys(counts).forEach(k => { countMap[ckey(k)] = counts[k]; });
  // Сначала каналы, которые дают больше вакансий; заливка плитки — доля от лучшего.
  const rows = channels.map(c => String(c).replace(/^@/, '')).map(name => ({ name, n: countMap[ckey(name)] || 0 })).sort((a, b) => b.n - a.n);
  const top = rows.length ? rows[0].n : 0;
  const open = !!HUB.ui['open_' + list] || rows.length <= CHANNELS_SHOWN + 3;
  return '<form class="sh-query-add sh-channel-add" data-sh-form="tg-channel" data-list="' + list + '"><input class="sh-input" name="channel" placeholder="@канал или t.me/…" autocomplete="off" aria-label="Добавить канал">' +
    '<button type="submit" class="sh-btn primary sm">' + shUI('plus', 13) + 'Добавить канал</button></form>' +
    (rows.length ? '<ul class="sh-channels">' + (open ? rows : rows.slice(0, CHANNELS_SHOWN)).map(r =>
      '<li class="sh-channel' + (r.n ? '' : ' is-quiet') + '" style="--fill:' + (top ? Math.round(r.n / top * 100) : 0) + '%">' +
      '<a class="sh-channel-link" href="https://t.me/' + encodeURIComponent(r.name) + '" target="_blank" rel="noopener noreferrer" title="Открыть @' + h(r.name) + ' в Telegram">' +
      '<span class="sh-channel-ava" aria-hidden="true">' + h(r.name[0] || '').toUpperCase() + '</span><b>' + h(r.name) + '</b></a>' +
      (r.n ? '<span class="sh-channel-count" title="Найдено постов с вакансиями: ' + r.n + '">' + shNum(r.n) + '</span>' : '') +
      '<button type="button" class="sh-mini-x" data-sh-action="tg-remove-channel" data-list="' + list + '" data-channel="' + h(r.name) + '" aria-label="Убрать канал @' + h(r.name) + '" title="Убрать канал">' + shUI('close', 12) + '</button></li>').join('') + '</ul>' +
      (rows.length > CHANNELS_SHOWN + 3 ? '<button type="button" class="sh-btn ghost sm sh-channels-more" data-sh-action="tg-channels-more" data-list="' + list + '" aria-expanded="' + open + '">' + (open ? 'Свернуть' : 'Показать ещё ' + (rows.length - CHANNELS_SHOWN)) + '</button>' : '')
      : '<div class="sh-empty-line">' + shIcon('channels', 18) + '<span>Каналов пока нет.</span></div>') +
    (list === 'web_channels' ? hintLine('info', 'Читаются раз в час, подписка и аккаунт не нужны. Почту из вакансий получает «Почтальон» в «Компаниях».') : '');
}

function tgAutoBody() {
  const tg = HUB.snap.telegram || {};
  const hourOpts = [['', '—']].concat(Array.from({ length: 24 }, (_, i) => [String(i), String(i).padStart(2, '0') + ':00']));
  return toggleRow('telegram.auto_message', 'Автоотправка сообщений', 'Бот сам пишет HR по найденным постам. Выключена: вы отвечаете вручную в «Общении»', tg.auto_message) +
    toggleRow('telegram.smart_greeting', 'ИИ-приветствие', 'Адаптировать первый текст под вакансию', tg.smart_greeting) +
    '<div class="sh-mini-grid sh-mini-grid-3">' +
    inputField('telegram.daily_message_limit', tg.daily_message_limit, { type: 'number', min: 1, max: 200, labelTop: 'Сообщений в сутки', suffix: 'не больше', mono: true }) +
    selectField('telegram.active_hours_start', hourOpts, tg.active_hours_start == null ? '' : String(tg.active_hours_start), 'Бот пишет сам с', { attrs: ' data-sh-nullable="start"' }) +
    selectField('telegram.active_hours_end', hourOpts, tg.active_hours_end == null ? '' : String(tg.active_hours_end), 'до', { attrs: ' data-sh-nullable="end"' }) +
    '</div>' +
    hintLine('info', 'Часы действуют на автоотправку и «Ночные вакансии — утром». Вручную можно писать в любое время. «—» в обоих полях: круглосуточно.') +
    '<div class="sh-mini-grid sh-mini-grid-3">' +
    inputField('telegram.message_delay_min_seconds', tg.message_delay_min_seconds, { type: 'number', min: 30, max: 3600, step: 30, labelTop: 'Пауза между сообщениями от', suffix: 'сек', mono: true }) +
    inputField('telegram.message_delay_max_seconds', tg.message_delay_max_seconds, { type: 'number', min: 30, max: 3600, step: 30, labelTop: 'Пауза до', suffix: 'сек', mono: true }) +
    '<div class="sh-field"><div class="sh-field-label"><span>Ждут отправки</span></div><div class="sh-window-line">' + h(shNum(tg.pending_sends || 0)) + '</div></div>' +
    '</div>' +
    textareaField('telegram.intro_message_template', tg.intro_message_template || '', 4, 'Здравствуйте! Увидел вакансию…', 'Шаблон первого сообщения');
}

export function renderTelegram() {
  if (!isPlatformConnected('telegram')) return platformGateHtml('telegram');
  const tg = HUB.snap.telegram || {};
  return platformShell('telegram', {
    search: [{ anchor: 'tg-watch', icon: 'filter', color: '#8B5CF6', title: 'Какие посты брать', sub: 'Ключевые слова, стоп-слова и отсев ИИ', body: tgWatchBody(), search: 'telegram парсер ключевые слова стоп-слова ии отсев' }],
    filters: [{ anchor: 'tg-channels', icon: 'channels', color: '#0EA5E9', title: 'Каналы и чаты', sub: 'Сверху те, где больше вакансий', badge: (tg.channels || []).length + ' каналов', body: tgChannelsBody(), search: 'telegram каналы чаты добавить канал' },
      { anchor: 'tg-web-channels', icon: 'channels', color: '#0EA5E9', title: 'Каналы без подписки', sub: 'Только почты из вакансий, читаются через веб', badge: (tg.web_channels || []).length + ' каналов', body: tgChannelsBody('web_channels'), search: 'telegram каналы без подписки почта веб' }],
    resume: [{ anchor: 'tg-resume', icon: 'resume', color: '#8FA3BF', title: 'Резюме для откликов в Telegram', sub: 'Файл уходит HR вместе с сообщением, по языку вакансии. Это те же «Мои резюме» из Общих',
      body: resumeSlots() +
        '<div class="sh-field-label"><span>Ещё файлы</span><span class="sh-field-hint">для кнопки «👋 + 📎»</span></div>' + resumeExtraList(),
      search: 'telegram резюме pdf русское английское файлы' }],
    messages: [{ anchor: 'tg-auto', icon: 'letter', color: '#F97316', title: 'Первое сообщение HR', sub: 'Лимит, часы активности и шаблон', body: tgAutoBody(), search: 'telegram автосообщения hr лимит часы шаблон приветствие' }]
  });
}
