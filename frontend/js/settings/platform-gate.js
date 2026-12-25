/* Подключение площадки: вход, выход, каркас вкладки. */

import { shUI } from './icons.js';
import { HUB } from './state.js';
import { brandIcon, h, qa, toastHub } from './helpers.js';
import { api } from './api.js';
import { scheduleResync } from './saving.js';
import { loadHubData } from './loading.js';
import { shCard, statusDot } from './controls.js';
import { sourceState } from './general/cycle.js';
import { sourceLimitInput } from './general/limits.js';
import { closeOverlay } from './drawers/index.js';
import { openTgLogin } from './telegram-login.js';
import { renderContent, updateHeaderData, updateTabsDOM } from './render.js';

/* ── подключение площадок: основная карточка входа и компактный выход ── */
export const PLATFORM_GATE_META = {
  hh: {
    platform: 'headhunter', brand: 'hh', label: 'hh.ru', icon: 'shield',
    title: 'Подключите hh.ru',
    sub: 'Вход по номеру телефона и коду из SMS. Пароль не нужен.',
    submit: 'Войти',
  },
  telegram: {
    platform: 'telegram', brand: 'telegram', label: 'Telegram', icon: 'channels',
    title: 'Подключите Telegram',
    sub: 'Понадобятся ключи api_id и api_hash с my.telegram.org и код из Telegram. Ключи остаются на этом компьютере.',
    submit: 'Подключить',
  },
  habr: {
    platform: 'habr_career', brand: 'habr', label: 'Хабр Карьера', icon: 'code',
    title: 'Подключите Хабр Карьеру',
    sub: 'Вход по email и паролю Хабр Аккаунта. Пароль не сохраняется. Если Хабр попросит проверку «Я не робот», для неё откроется окно Chrome.',
    submit: 'Войти',
  },
  linkedin: {
    platform: 'linkedin', brand: 'linkedin', label: 'LinkedIn', icon: 'search',
    title: 'Подключите LinkedIn',
    sub: 'Откроется окно Chrome с сайтом LinkedIn. Войдите в нём; пароль CrossJob не видит.',
    submit: 'Войти',
  },
  avito: {
    platform: 'avito', brand: 'avito', label: 'Авито', icon: 'filter',
    title: 'Подключите Авито',
    sub: 'Откроется окно Chrome с сайтом Авито. Войдите по телефону или почте; пароль CrossJob не видит.',
    submit: 'Войти',
  },
  geekjob: {
    platform: 'geekjob', brand: 'geekjob', label: 'GeekJob', icon: 'code',
    title: 'Подключите GeekJob',
    sub: 'GeekJob пришлёт на почту одноразовый код. Пароль не нужен.',
    submit: 'Войти',
  },
  getmatch: {
    platform: 'getmatch', brand: 'getmatch', label: 'GetMatch', icon: 'search',
    title: 'Подключите GetMatch',
    sub: 'GetMatch пришлёт код на почту или в Telegram. Пароль не нужен.',
    submit: 'Войти',
  }
};

const TAB_TO_PLATFORM_KEY = { hh: 'headhunter', telegram: 'telegram', habr: 'habr_career', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };

export function isPlatformConnected(tab) {
  if (!HUB.snap) return false;
  const platform = TAB_TO_PLATFORM_KEY[tab] || tab;
  if (platform === 'headhunter') return !!(HUB.snap.hh && HUB.snap.hh.connected);
  if (platform === 'telegram') return !!(((HUB.snap.telegram || {}).status || {}).connected);
  return !!(HUB.snap.auth && HUB.snap.auth[platform]);
}

function platformAccountLabel(tab) {
  if (!HUB.snap) return '';
  const platform = TAB_TO_PLATFORM_KEY[tab] || tab;
  if (platform === 'headhunter' && HUB.snap.hh && HUB.snap.hh.resumes && HUB.snap.hh.resumes.length) return HUB.snap.hh.resumes.length + ' резюме';
  return '';
}

function platformGateInnerHtml(tab) {
  const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
  if (!cfg) return '';
  return '<div class="aut-platform-gate" data-platform-gate="' + h(tab) + '">' +
    '<div class="aut-gate-grid">' +
    '<div class="aut-gate-intro">' +
    '<span class="aut-gate-brand">' + brandIcon(cfg.brand, 40) + '</span>' +
    '<span class="aut-gate-status"><span class="sh-status-dot"></span>Не подключено</span>' +
    '<h2>' + h(cfg.title) + '</h2>' +
    '<p class="aut-gate-sub">' + h(cfg.sub) + '</p>' +
    '</div>' +
    '<form class="aut-gate-form" novalidate data-sh-form="platform-connect" data-platform-tab="' + h(tab) + '" data-platform="' + h(cfg.platform) + '">' +
    '<div class="aut-gate-error" role="alert" hidden></div>' +
    '<button type="submit" class="aut-btn primary w">' + h(cfg.submit) + '</button>' +
    '</form></div></div>';
}

export function platformGateHtml(tab) {
  return '<div class="sh-bento aut-gate-bento"><section class="sh-card sh-col-12 aut-platform-gate-card" style="--cat:#7FA99B"><div class="sh-card-body">' + platformGateInnerHtml(tab) + '</div></section></div>';
}

/* ── общий каркас вкладки площадки (G1) ──
   Шапка: значок, состояние, «Площадка работает», «сегодня N из M», «Выйти».
   Дальше разделы всегда в одном порядке: Что ищу · Фильтры · Резюме ·
   Сообщения и ответы · Расписание · Ещё. Пустой раздел не показывается. */
const TAB_SOURCE = { hh: 'headhunter', habr: 'habr_career', linkedin: 'linkedin', avito: 'avito', geekjob: 'geekjob', getmatch: 'getmatch' };

function platformHead(tab) {
  const cfg = PLATFORM_GATE_META[tab] || {};
  const id = TAB_SOURCE[tab];
  let sub, toggle, today = '', err = '', kind = 'ok';
  if (id) {
    const s = sourceState(id);
    kind = s.enabled ? (s.stateKind || 'ok') : 'off';
    const extra = platformAccountLabel(tab);
    sub = (s.enabled ? s.stateWord : 'не откликается') + (extra ? ' · ' + extra : '') + (s.enabled ? ' · следующий ход: ' + s.nextText : '');
    if ((kind === 'err' || s.waiting) && s.errTitle) err = '<p class="sh-ph-err">' + shUI('info', 14) + '<span>' + h(s.errTitle) + '</span></p>';
    toggle = { path: s.togglePath, on: s.enabled };
    today = '<div class="sh-ph-today"><span class="sh-ph-k">Сегодня</span>' +
      '<span class="sh-ph-num mono"><b>' + h(s.applied) + '</b> из</span>' + sourceLimitInput(id, s) +
      '<span class="sh-ph-meter"><i style="width:' + s.usedPct + '%"></i></span></div>';
  } else {
    const w = HUB.snap.telegram_watch || {};
    kind = w.enabled ? (w.running ? 'ok' : 'warn') : 'off';
    sub = w.enabled ? (w.running ? 'слушает каналы' : 'подключается к каналам') : 'не собирает посты';
    toggle = { path: 'watch.enabled', on: !!w.enabled };
  }
  return '<section class="sh-card sh-col-12 sh-plat-head" id="' + h(tab) + '-head" data-sh-anchor="' + h(tab) + '-head" style="--cat:#7FA99B" data-search="' + h((cfg.label || tab) + ' аккаунт площадка работает лимит сегодня выйти') + '">' +
    '<span class="sh-ph-brand">' + brandIcon(cfg.brand || tab, 34) + '</span>' +
    '<div class="sh-ph-main"><b>' + h(cfg.label || tab) + '</b><small>' + statusDot(kind) + h(sub) + '</small></div>' +
    today +
    '<label class="sh-ph-switch"><span>Площадка работает</span><button type="button" class="sh-switch" role="switch" aria-checked="' + (toggle.on ? 'true' : 'false') + '" aria-label="Площадка работает" data-sh-toggle="' + h(toggle.path) + '"><i></i></button></label>' +
    (id && id !== 'headhunter' ? '<label class="sh-ph-switch"><span>Отправлять отклики</span><button type="button" class="sh-switch" role="switch" aria-checked="' + (HUB.snap.sources[id]?.auto_apply ? 'true' : 'false') + '" aria-label="Отправлять отклики" data-sh-toggle="sources.' + h(id) + '.auto_apply"><i></i></button></label>' : '') +
    '<button type="button" class="sh-btn ghost sm" data-sh-action="platform-logout" data-tab="' + h(tab) + '">' + shUI('logout', 13) + '<span>Выйти</span></button>' + err +
    '</section>';
}

const PLAT_SECTIONS = [['agent', 'Агент'], 
  ['search', 'Что ищу'], ['filters', 'Фильтры'], ['resume', 'Резюме'],
  ['messages', 'Сообщения и ответы'], ['schedule', 'Расписание'], ['more', 'Ещё']
];

export function platformShell(tab, parts) {
  let index = 0;
  const body = PLAT_SECTIONS.map(([key, title]) => {
    const cards = (parts[key] || []).filter(Boolean);
    if (!cards.length) return '';
    return '<div class="sh-sec-label sh-col-12">' + h(title) + '</div>' +
      cards.map(c => typeof c === 'string' ? c : shCard({ cls: 'sh-col-12', index: ++index, ...c })).join('');
  }).join('');
  return '<div class="sh-bento sh-plat">' + platformHead(tab) + body + '</div>';
}

export async function handlePlatformConnectSubmit(form) {
  const tab = form.dataset.platformTab || '';
  const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
  if (!cfg) return;
  if (tab === 'hh') {
    if (typeof window.onboarding === 'function') window.onboarding(0);
    return;
  }
  if (tab === 'telegram') { closeOverlay(); openTgLogin(); return; }
  if (typeof window.openPlatformAuthLogin === 'function') {
    window.openPlatformAuthLogin(cfg.platform, function () {
      loadHubData(true).then(function () {
        renderContent(false);
        updateTabsDOM();
      });
    });
  }
}

export async function logoutPlatform(tab) {
  const cfg = PLATFORM_GATE_META[tab] || PLATFORM_GATE_META[Object.keys(PLATFORM_GATE_META).find(k => PLATFORM_GATE_META[k].platform === tab)];
  if (!cfg) return;
  const platform = cfg.platform;
  try {
    if (platform === 'telegram') await api('/api/telegram/logout', 'POST', {});
    else if (platform === 'headhunter') await api('/api/hh/run', 'POST', { name: 'logout', confirm: true, args: {} });
    else await api('/api/platform-auth/' + encodeURIComponent(platform) + '/logout', 'POST', {});
  } catch (e) {
    toastHub('<b>Не вышли из ' + h(cfg.label) + '</b> — ' + h(e.message || ''));
    return;
  }
  try { HUB.snap = await api('/api/settings/hub'); } catch (e) { scheduleResync(); }
  HUB.ui.gate = null;
  updateHeaderData();
  renderContent(true);
  updateTabsDOM();
  toastHub('<b>' + h(cfg.label) + '</b> — вы вышли из аккаунта');
}

export function mountPlatformAuth() {
  if (typeof window.renderPlatformAuth !== 'function') return;
  qa('[data-sh-auth]', HUB.root).forEach(host => {
    if (host.dataset.mounted === '1') return;
    host.dataset.mounted = '1';
    const id = host.dataset.shAuth;
    const tmp = document.createElement('div');
    tmp.dataset.platformAuth = id;
    host.replaceChildren(tmp);
    window.renderPlatformAuth(tmp);
  });
}
