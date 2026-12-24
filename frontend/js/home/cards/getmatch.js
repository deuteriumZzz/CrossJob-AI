'use strict';
/* GetMatch: карточка на Главной. Логика общая — ../platform-card.js: состояние и цифры
   с сервера, нажатие — настоящее действие площадки, сцена GetMatchStage только показывает. */

function getmatchCard() {
  return `<div class="gm-card" id="getmatchCard" data-pc-state="load">
    <div class="gm-stage pc-stage" id="getmatchArt" role="button" tabindex="0" aria-label="GetMatch: загрузка">
      <div class="gm-root" id="getmatchRoot"></div>
    </div>
  </div>`;
}

const GetMatchScene = platformCard({ tab: 'getmatch', id: 'getmatch', name: 'GetMatch', stage: 'GetMatchStage', card: 'getmatchCard', art: 'getmatchArt', mount: 'getmatchRoot' });
function initGetMatchCard() { GetMatchScene.init(); }
