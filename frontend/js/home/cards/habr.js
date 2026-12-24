'use strict';
/* Хабр Карьера: карточка на Главной. Логика общая — ../platform-card.js: состояние и цифры
   с сервера, нажатие — настоящее действие площадки, сцена HabrLaserStage только показывает. */

function habrCard() {
  return `<div class="habr-card habr-card--press" id="habrCard" data-pc-state="load">
    <div class="hb-stage pc-stage" id="hbArt" role="button" tabindex="0" aria-label="Хабр Карьера: загрузка">
      <div class="hb-press-root" id="habrPressRoot"></div>
    </div>
  </div>`;
}

const HabrScene = platformCard({ tab: 'habr', id: 'habr_career', name: 'Хабр Карьера', stage: 'HabrLaserStage', card: 'habrCard', art: 'hbArt', mount: 'habrPressRoot' });
function initHabrCard() { HabrScene.init(); }
