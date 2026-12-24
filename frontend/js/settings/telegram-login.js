/* Окно входа в Telegram. */

import { shUI } from './icons.js';
import { HUB } from './state.js';
import { q } from './helpers.js';
import { icTile } from './controls.js';
import { openModal } from './drawers/index.js';

/* Telegram login wizard */
function tgLoginModalBody() {
  const step = HUB.ui.login ? HUB.ui.login.step : 'keys';
  if (step === 'keys') {
    return '<div class="sh-modal-body">' +
      '<div class="sh-modal-note">' + shUI('info', 14) + '<span>Откройте my.telegram.org → API development tools, создайте приложение и скопируйте оттуда api_id и api_hash. Ключи останутся на этом компьютере.</span></div>' +
      '<label class="sh-field"><span class="sh-field-label"><span>api_id</span></span><input class="sh-input mono" id="shTgApiId" inputmode="numeric" placeholder="12345678" autocomplete="off" autofocus></label>' +
      '<label class="sh-field"><span class="sh-field-label"><span>api_hash</span></span><input class="sh-input mono" id="shTgApiHash" placeholder="32 символа a–f и 0–9" autocomplete="off"></label>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="tg-login-keys">Сохранить и продолжить</button></div></div>';
  }
  if (step === 'phone') {
    return '<div class="sh-modal-body">' +
      '<p class="sh-modal-text">Код придёт в чат Telegram.</p>' +
      '<label class="sh-field"><span class="sh-field-label"><span>Номер телефона</span></span><input class="sh-input mono" id="shTgPhone" inputmode="tel" placeholder="+7 900 000-00-00" autocomplete="tel" autofocus></label>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="tg-login-start">Отправить код</button></div></div>';
  }
  if (step === 'code') {
    return '<div class="sh-modal-body">' +
      '<label class="sh-field"><span class="sh-field-label"><span>Код из Telegram</span></span><input class="sh-input mono" id="shTgCode" inputmode="numeric" placeholder="12345" autocomplete="one-time-code" autofocus></label>' +
      '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
      '<button type="button" class="sh-btn primary" data-sh-action="tg-login-code">Войти</button></div></div>';
  }
  return '<div class="sh-modal-body">' +
    '<p class="sh-modal-text">На аккаунте стоит облачный пароль. Введите его.</p>' +
    '<label class="sh-field"><span class="sh-field-label"><span>Облачный пароль Telegram</span></span><input class="sh-input" id="shTgPass" type="password" autocomplete="current-password" autofocus></label>' +
    '<div class="sh-modal-foot"><button type="button" class="sh-btn ghost" data-sh-action="close-overlay">Отмена</button>' +
    '<button type="button" class="sh-btn primary" data-sh-action="tg-login-password">Войти</button></div></div>';
}

export function openTgLogin() {
  const configured = !!((HUB.snap.telegram || {}).status || {}).configured;
  HUB.ui.login = { step: configured ? 'phone' : 'keys' };
  const html = '<div class="sh-modal" role="dialog" aria-modal="true" aria-label="Подключение Telegram">' +
    '<div class="sh-modal-head">' + icTile('channels', '#0EA5E9') +
    '<div class="sh-card-titles"><h2>Подключение Telegram</h2></div>' +
    '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
    window.loginStage('telegram') +
    '<div id="shTgLoginBody">' + tgLoginModalBody() + '</div></div>';
  openModal(html);
}

export function refreshTgLoginBody() {
  const body = q('#shTgLoginBody', HUB.root);
  if (!body) return;
  body.innerHTML = tgLoginModalBody();
  const phase = { code: 1, password: 2 }[HUB.ui.login && HUB.ui.login.step] || 0;
  const stage = body.previousElementSibling;
  stage.dataset.n = phase;
  stage.style.setProperty('--n', phase);
}
