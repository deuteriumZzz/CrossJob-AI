'use strict';
/* GeekJob: карточка на Главной. Логика общая — ../platform-card.js: состояние и цифры
   с сервера, нажатие — настоящее действие площадки, сцена GeekJobStage только показывает. */

function geekjobCard() {
  return `<div class="gj-card" id="geekjobCard" data-pc-state="load">
    <div class="gj-stage pc-stage" id="geekjobArt" role="button" tabindex="0" aria-label="GeekJob: загрузка">
      <div class="gj-root" id="geekjobRoot"></div>
    </div>
  </div>`;
}

const GeekJobScene = platformCard({ tab: 'geekjob', id: 'geekjob', name: 'GeekJob', stage: 'GeekJobStage', card: 'geekjobCard', art: 'geekjobArt', mount: 'geekjobRoot' });
function initGeekJobCard() { GeekJobScene.init(); }
