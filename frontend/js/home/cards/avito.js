'use strict';
/* Avito Работа: карточка на Главной. Логика общая — ../platform-card.js: состояние и цифры
   с сервера, нажатие — настоящее действие площадки, сцена AvitoCheckStage только показывает. */

function avitoCard() {
  return `<div class="avito-card" id="avitoCard" data-pc-state="load">
    <div class="av-stage pc-stage" id="avitoArt" role="button" tabindex="0" aria-label="Avito Работа: загрузка">
      <div class="av-root" id="avitoRoot"></div>
    </div>
  </div>`;
}

const AvitoScene = platformCard({ tab: 'avito', id: 'avito', name: 'Avito Работа', stage: 'AvitoCheckStage', card: 'avitoCard', art: 'avitoArt', mount: 'avitoRoot' });
function initAvitoCard() { AvitoScene.init(); }
