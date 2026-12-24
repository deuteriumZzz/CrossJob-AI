/* «Искать рядом»: точка и радиус на карте. */

import { HUB } from './state.js';
import { h, pct, q } from './helpers.js';
import { refreshStatusSoon, saveHHNow, scheduleSave } from './saving.js';
import { hintLine } from './controls.js';
import { hhParams } from './tabs/headhunter.js';
import { suggestField } from './suggestions.js';

const NEAR_KEYS = ['top_lat', 'bottom_lat', 'left_lng', 'right_lng', 'sort_point_lat', 'sort_point_lng'];
const KM_LAT = 111.32;

export function nearRadius() {
  const p = hhParams();
  if (p.top_lat != null && p.bottom_lat != null) return Math.max(1, Math.min(30, Math.round((p.top_lat - p.bottom_lat) / 2 * KM_LAT)));
  return HUB.ui.nearRadius || 5;
}

function nearBox(lat, lng, r) {
  const dLat = r / KM_LAT;
  const dLng = r / (KM_LAT * Math.max(0.05, Math.cos(lat * Math.PI / 180)));
  const f = v => Math.round(v * 1e6) / 1e6;
  return { top_lat: f(lat + dLat), bottom_lat: f(lat - dLat), left_lng: f(lng - dLng), right_lng: f(lng + dLng), sort_point_lat: f(lat), sort_point_lng: f(lng) };
}

export function nearSet(lat, lng, r, title) {
  const p = hhParams();
  const patch = lat == null ? Object.fromEntries(NEAR_KEYS.map(k => [k, null])) : nearBox(lat, lng, r);
  // без точки сортировка «по расстоянию» не работает — включаем и выключаем вместе
  if (lat != null && !p.order_by) patch.order_by = 'distance';
  if (lat == null && p.order_by === 'distance') patch.order_by = '';
  Object.assign(p, patch);
  if (title != null) HUB.ui.nearTitle = title;
  const body = q('[data-sh-near]', HUB.root);
  if (body) body.outerHTML = nearBody();
  scheduleSave('hh-near', () => saveHHNow({ params: patch }).then(() => refreshStatusSoon()), 450);
}

// карта OSM без библиотек: тайлы вокруг точки, круг радиуса, клик — новая точка
function nearMap(lat, lng, r) {
  const z = Math.max(3, Math.min(16, Math.floor(Math.log2(156543.03 * Math.cos(lat * Math.PI / 180) * 80 / (r * 1000)))));
  const n = 256 * Math.pow(2, z);
  const x = (lng + 180) / 360 * n;
  const s = Math.sin(lat * Math.PI / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const rPx = r * 1000 / (156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z));
  const W = 1024, H = 240, max = Math.pow(2, z);
  let tiles = '';
  for (let tx = Math.floor((x - W / 2) / 256); tx <= Math.floor((x + W / 2) / 256); tx++) {
    for (let ty = Math.floor((y - H / 2) / 256); ty <= Math.floor((y + H / 2) / 256); ty++) {
      if (ty < 0 || ty >= max) continue;
      tiles += '<img alt="" draggable="false" src="https://tile.openstreetmap.org/' + z + '/' + ((tx % max) + max) % max + '/' + ty + '.png" style="left:' + Math.round(tx * 256 - x + W / 2) + 'px;top:' + Math.round(ty * 256 - y + H / 2) + 'px">';
    }
  }
  return '<div class="sh-map" data-sh-map data-z="' + z + '" data-x="' + x + '" data-y="' + y + '" aria-hidden="true">' +
    '<div class="sh-map-tiles">' + tiles + '</div>' +
    '<span class="sh-map-circle" style="width:' + Math.round(rPx * 2) + 'px;height:' + Math.round(rPx * 2) + 'px"></span><span class="sh-map-pin"></span>' +
    '<span class="sh-map-copy">© OpenStreetMap</span>' +
    '<div class="sh-map-fail">Карта не загрузилась. Выберите станцию метро или найдите адрес выше.</div></div>';
}

export function nearMapClick(el, e) {
  const rect = el.getBoundingClientRect();
  const z = Number(el.dataset.z), n = 256 * Math.pow(2, z);
  const X = Number(el.dataset.x) + (e.clientX - rect.left - rect.width / 2);
  const Y = Number(el.dataset.y) + (e.clientY - rect.top - rect.height / 2);
  const lng = X / n * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / n))) * 180 / Math.PI;
  nearSet(lat, lng, nearRadius(), '');
}

export function nearBody() {
  const p = hhParams();
  const has = p.sort_point_lat != null && p.sort_point_lng != null;
  const r = nearRadius();
  const lat = has ? p.sort_point_lat : 55.7558, lng = has ? p.sort_point_lng : 37.6173;
  const where = HUB.ui.nearTitle ? '«' + HUB.ui.nearTitle + '»' : 'точки ' + lat.toFixed(4) + ', ' + lng.toFixed(4);
  return '<div class="sh-stack" data-sh-near>' +
    suggestField('hh.near', 'hh_metro', 'Адрес или станция метро', 'Станция метро или адрес', { sep: 'point' }) +
    '<div class="sh-near-map' + (has ? '' : ' off') + '">' + nearMap(lat, lng, r) + '</div>' +
    '<div class="sh-field"><div class="sh-field-label"><span>Радиус</span><span class="sh-field-hint" data-sh-near-out>' + r + ' км</span></div>' +
    '<input class="sh-range" type="range" min="1" max="30" step="1" value="' + r + '" style="--p:' + pct(r, 1, 30).toFixed(1) + '%" data-sh-near-radius aria-label="Радиус поиска, км"></div>' +
    (has
      ? hintLine('geo', h('Ищем вакансии в ' + r + ' км от ' + where + ', ближние — первыми.')) +
        '<button type="button" class="sh-btn ghost sm" data-sh-action="near-clear">Искать везде</button>'
      : hintLine('geo', 'Точка не выбрана, расстояние не учитывается. Нажмите на карту или выберите станцию.')) +
    '</div>';
}

export function nearRadiusInput(t, final) {
  const r = Number(t.value);
  HUB.ui.nearRadius = r;
  t.style.setProperty('--p', pct(r, 1, 30).toFixed(1) + '%');
  const out = q('[data-sh-near-out]', HUB.root);
  if (out) out.textContent = r + ' км';
  const p = hhParams();
  const has = p.sort_point_lat != null && p.sort_point_lng != null;
  const lat = has ? p.sort_point_lat : 55.7558, lng = has ? p.sort_point_lng : 37.6173;
  if (final && has) { nearSet(lat, lng, r); return; }
  const box = q('.sh-near-map', HUB.root);
  if (box && final) box.innerHTML = nearMap(lat, lng, r);
  const map = q('[data-sh-map]', HUB.root), circle = q('.sh-map-circle', HUB.root);
  if (map && circle) {
    const px = 2 * r * 1000 / (156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, Number(map.dataset.z)));
    circle.style.width = circle.style.height = Math.round(px) + 'px';
  }
}
