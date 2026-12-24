/* Каркас экрана. */

import { icon } from './common.js';
import { nowHtml } from './agent-feed.js';
import { chatsHtml } from './chat-list.js';

export function shellLoading() {
  return '<div class="wrap ah"><div class="ah-loading"><i class="ah-spin"></i><span>Собираю отклики по площадкам…</span></div></div>';
}

// C8: без сервера — честный экран, а не выдуманная лента
export function shellOffline() {
  return '<div class="wrap ah"><div class="ah-empty ah-offline"><span class="ah-empty-art">' + icon('inbox', 34) + '</span>' +
    '<b>Нет связи с приложением</b><p>Запустите CrossJob и повторите.</p>' +
    '<button type="button" class="ah-btn outline" data-ah-action="retry">' + icon('refresh', 14) + '<span>Повторить</span></button></div></div>';
}

// «Общение»: диалоги всех площадок; на компьютере чат открывается справа от списка
export function shellHtml() {
  return '<div class="wrap ah ah-inbox">' +
    '<header class="ah-top"><h1>Общение</h1><span class="ah-now-slot" id="ahNow">' + nowHtml() + '</span><span class="grow"></span>' +
    '<button type="button" class="ah-btn outline ah-an-btn" data-act="analytics">' + icon('chart', 15) + '<span>Аналитика</span></button></header>' +
    '<div class="ah-split"><div class="ah-split-list">' + chatsHtml() + '</div>' +
    '<div class="ah-pane" id="ahPane" aria-live="polite">' + paneEmptyHtml() + '</div></div></div>';
}

export function paneEmptyHtml() {
  return '<div class="ah-pane-empty"><span class="ah-empty-art">' + icon('chat', 30) + '</span><b>Выберите диалог</b><p>Переписка и черновик ответа откроются здесь.</p></div>';
}
