'use strict';
/* LinkedIn: карточка на Главной. Логика общая — ../platform-card.js: состояние и цифры
   с сервера, нажатие — настоящее действие площадки, сцена LinkedInTowerStage только показывает. */

function linkedinCard() {
  return `<div class="linkedin-card" id="linkedinCard" data-pc-state="load">
    <div class="li-stage pc-stage" id="liArt" role="button" tabindex="0" aria-label="LinkedIn: загрузка">
      <div class="li-tower-root" id="liTowerRoot"></div>
    </div>
  </div>`;
}

const LinkedInScene = platformCard({ tab: 'linkedin', id: 'linkedin', name: 'LinkedIn', stage: 'LinkedInTowerStage', card: 'linkedinCard', art: 'liArt', mount: 'liTowerRoot' });
function initLinkedInCard() { LinkedInScene.init(); }
