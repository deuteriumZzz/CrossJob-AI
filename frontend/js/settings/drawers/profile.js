/* Шторка анкеты о себе. */

import { shUI } from '../icons.js';
import { HUB } from '../state.js';
import { h, shNum } from '../helpers.js';
import { draftPills } from './controls.js';

/* L17: анкета о себе — кнопками, а не полями */
const PROFILE_PICK = {
  relocate: ['Нет', 'Да', 'Возможен'],
  trips: ['Нет', 'Иногда', 'Да'],
  english: ['Не владею', 'A1 — Начальный', 'A2 — Элементарный', 'B1 — Средний', 'B2 — Средне-продвинутый', 'C1 — Продвинутый', 'C2 — В совершенстве'],
  citizenship: ['Россия', 'Беларусь', 'Казахстан', 'Узбекистан', 'Киргизия', 'Армения', 'Другое'],
};

const PROFILE_PH = { salary: 'например, 200000', salary_abroad: 'например, 60000', start: 'например, сразу или через 2 недели', city: 'например, Москва', years: 'например, 2 года 3 мес.', education: 'например, высшее техническое' };
const PROFILE_LONG = ['reason', 'strengths', 'about'];
export function profileData() { return (HUB.snap.hh && HUB.snap.hh.profile) || { fields: {}, values: {} }; }

export function profileFilled() {
  const p = profileData(), keys = Object.keys(p.fields);
  return keys.filter(k => String(p.values[k] || '').trim()).length + ' из ' + (keys.length || 12);
}

export function profileSummary() {
  const v = profileData().values;
  const bits = [v.years && 'опыт ' + v.years, v.english && 'английский ' + v.english, v.relocate && 'переезд: ' + String(v.relocate).toLowerCase(), v.salary && 'от ' + shNum(Number(String(v.salary).replace(/\D/g, '')) || 0) + ' ₽'].filter(Boolean);
  return bits.length ? bits.join(' · ') : 'Не заполнена';
}

export function profileFromResume() { try { return JSON.parse(localStorage.getItem('cj-prof-src') || '[]'); } catch (e) { return []; } }

export function profileDrawerBody() {
  const p = profileData(), d = HUB.ui.drawerDraft || {}, src = profileFromResume();
  const label = (k, extra) => '<div class="sh-field-label"><span>' + h(String(p.fields[k] || k).replace(', ₽', ' (₽)')) + '</span>' +
    (src.includes(k) && d[k] === p.values[k] && d[k] ? '<span class="sh-from-resume">из резюме</span>' : '') + (extra || '') + '</div>';
  const keys = Object.keys(p.fields);
  return '<div class="sh-hint-line">' + shUI('info', 14) + '<span>ИИ берёт эти ответы для тестов и чата. Пустые поля пропускает.</span></div>' +
    keys.map(k => {
      if (PROFILE_PICK[k]) {
        const opts = PROFILE_PICK[k].concat(d[k] && !PROFILE_PICK[k].includes(d[k]) ? [d[k]] : []);
        return '<div class="sh-field">' + label(k) + draftPills(k, [['', 'Не указано']].concat(opts.map(o => [o, o])), k, false, d[k] || '') + '</div>';
      }
      if (PROFILE_LONG.includes(k)) return '<div class="sh-field">' + label(k) + '<textarea class="sh-textarea" rows="2" maxlength="500" data-sh-draft-text="' + h(k) + '">' + h(d[k] || '') + '</textarea></div>';
      return '<div class="sh-field">' + label(k) + '<input class="sh-input" maxlength="500" data-sh-draft-text="' + h(k) + '" value="' + h(d[k] || '') + '" placeholder="' + h(PROFILE_PH[k] || '') + '"' + (k === 'salary' ? ' inputmode="numeric"' : '') + '></div>';
    }).join('');
}
