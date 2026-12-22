'use strict';
/* Единый набор официальных фирменных значков площадок и AI-провайдеров.
   Используется в шапке настроек, на Главной (переключатель и карточки)
   и в экране «Отклики»/архиве газет. */
(function () {
  const FILES = {
    hh: 'hh.png',
    telegram: 'telegram.svg',
    tg: 'telegram.svg',
    habr: 'habr.svg',
    habr_career: 'habr.svg',
    linkedin: 'linkedin.svg',
    avito: 'avito.svg',
    geekjob: 'geekjob.svg',
    getmatch: 'getmatch.svg',
  };
  const LABELS = {
    hh: 'hh.ru', telegram: 'Telegram', tg: 'Telegram', habr: 'Хабр',
    habr_career: 'Хабр Карьера', linkedin: 'LinkedIn', avito: 'Авито',
    geekjob: 'GeekJob', getmatch: 'GetMatch', direct: 'Компании',
    email_campaign: 'Рассылка', sites: 'Сайты', general: 'Общие',
    other: 'Другая площадка',
  };
  const ALIAS = {
    'hh.ru': 'hh', headhunter: 'hh', hh_career: 'hh', habr: 'habr',
    'habr career': 'habr_career', 'habr_career': 'habr_career',
    telegram: 'telegram', tg: 'tg', linkedin: 'linkedin', avito: 'avito',
    geekjob: 'geekjob', getmatch: 'getmatch',
  };
  const PROVIDER_FILES = {
    gemini: 'gemini.svg', claude: 'claude.svg', groq: 'groq.svg',
    openai: 'openai-white.svg', deepseek: 'deepseek.svg',
  };

  function canon(key) {
    const raw = String(key || '').toLowerCase();
    return ALIAS[raw] || raw;
  }

  function brandIcon(key, size, cls) {
    const id = canon(key);
    const file = FILES[id];
    const s = Number(size) || 20;
    if (!file) return '';
    return '<img class="cj-brand' + (cls ? ' ' + cls : '') + '" src="brands/' + file +
      '" alt="" width="' + s + '" height="' + s + '" loading="lazy" decoding="async" aria-hidden="true">';
  }

  function providerIcon(id, size, cls) {
    const file = PROVIDER_FILES[id];
    const s = Number(size) || 18;
    if (!file) return '';
    const extra = id === 'openai' ? ' cj-brand-openai' : '';
    return '<img class="cj-brand cj-brand-provider' + extra + (cls ? ' ' + cls : '') +
      '" src="brands/' + file + '" alt="" width="' + s + '" height="' + s +
      '" loading="lazy" decoding="async" aria-hidden="true">';
  }

  function brandLabel(key) {
    const id = canon(key);
    return LABELS[id] || id;
  }

  window.CJBrandIcon = brandIcon;
  window.CJProviderIcon = providerIcon;
  window.CJBrandLabel = brandLabel;
  window.CJBrandFiles = FILES;
})();
