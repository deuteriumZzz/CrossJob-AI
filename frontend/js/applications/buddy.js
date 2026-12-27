/* Персонаж в пустом окне переписки. */

import { REDUCE, esc } from './common.js';

// L3: отклик открывается как чат — сверху вакансия и статус, первым — наше
// письмо, внизу поле ввода; этап и оценка отклика — прямо здесь
// Кейс — лицо агента, одинаковый везде. Поза = что агент делает: idle на месте, think пишет ответ,
// pen заполняет анкету, done готово, oops не вышло / нужны вы, sleep здесь агент не пишет
// у каждой копии свой id градиента: с общим id браузер берёт первый в документе, а он бывает в скрытом блоке — тело чернеет
let GID = 0;

export function kase(mood, label) {
  const g = 'kaseG' + (++GID);
  return '<span class="kase" data-mood="' + (mood || 'idle') + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '>' +
    '<svg viewBox="0 0 44 44"><defs><linearGradient id="' + g + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F0734F"/><stop offset="1" stop-color="#C9472A"/></linearGradient></defs>' +
    '<g class="k-z"><text x="33" y="9">z</text><text x="38" y="4">z</text></g>' +
'<g class="k-all"><path d="M16 11V8.2A3.2 3.2 0 0 1 19.2 5h5.6A3.2 3.2 0 0 1 28 8.2V11" fill="none" stroke="#7A2E17" stroke-width="2.4"/>' +
    '<rect x="4" y="11" width="36" height="29" rx="8" fill="url(#' + g + ')"/>' +
    '<g class="k-papers"><rect x="10" y="9" width="12" height="14" rx="1.5" fill="#F6F4EE" transform="rotate(-8 16 16)"/><rect x="20" y="8" width="12" height="14" rx="1.5" fill="#fff" transform="rotate(7 26 15)"/><path d="M22.5 11.5h6M22.5 14h6M22.5 16.5h4" stroke="#B4B2A9" stroke-width="1" transform="rotate(7 26 15)"/></g>' +
          '<g class="k-lid"><path d="M4 19V18.8C4 14.5 7.5 11 11.8 11h20.4C36.5 11 40 14.5 40 18.8V19z" fill="#F38A63"/><path d="M4 19h36" stroke="#8E3218" stroke-width="1.4"/><rect x="18.5" y="16" width="7" height="5.6" rx="1.4" fill="#FFC861" stroke="#8E3218" stroke-width=".8"/></g>' +
    '<g class="k-face"><g class="k-open"><ellipse cx="15.5" cy="28.5" rx="3.6" ry="4.1" fill="#fff"/><ellipse cx="28.5" cy="28.5" rx="3.6" ry="4.1" fill="#fff"/><g class="k-pupils"><circle cx="16" cy="29" r="1.9" fill="#1B1712"/><circle cx="29" cy="29" r="1.9" fill="#1B1712"/></g></g>' +
    '<path class="k-happy" d="M12.3 29.5q3.2-3.6 6.4 0M25.3 29.5q3.2-3.6 6.4 0" stroke="#1B1712" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
    '<path class="k-shut" d="M12.5 29h6M25.5 29h6" stroke="#1B1712" stroke-width="1.6" stroke-linecap="round"/>' +
    '<circle cx="10.5" cy="34" r="1.8" fill="#FF4F6D" opacity=".5"/><circle cx="33.5" cy="34" r="1.8" fill="#FF4F6D" opacity=".5"/>' +
    '<path class="k-mouth" d="M19.8 35q2.2 1.8 4.4 0" stroke="#1B1712" stroke-width="1.4" fill="none" stroke-linecap="round"/>' +
    '<path class="k-o" d="M21 35.5a1.4 1.4 0 1 0 2 0" stroke="#1B1712" stroke-width="1.4" fill="none"/></g>' +
    '<path class="k-sweat" d="M37 22c1.4 2 2 3 2 3.8a2 2 0 0 1-4 0c0-.8.6-1.8 2-3.8z" fill="#8FD0FF"/>' +
    '<g class="k-pen"><rect x="36" y="22" width="3.4" height="15" rx="1" fill="#FFC861" transform="rotate(28 37.7 29.5)"/><path d="M33.3 35.6l-1.2 3.6 3-2.3z" fill="#1B1712"/></g></g></svg></span>';
}

/* Семья агентов: у каждого своё тело, костюм и рабочая анимация, лицо общее с Кейсом (глаза следят за курсором,
   моргают, щёки). Кейс — чаты, Сыщик — поиск вакансий, Планшет — анкеты, Почтальон — письма HR. Классы частей те же,
   что у Кейса (k-all, k-open, k-pupils, k-shut, k-z…), поэтому сон, радость, испуг и взгляд работают у всех. */
export const BUDDY = { bot: 'Кейс', search: 'Сыщик', form: 'Планшет', recruit: 'Рекрутёр', mail: 'Почтальон', linkedin: 'Линк', fix: 'Механик', hr: 'Интервьюер' };

function face(cx, cy, ring) {
  const o = ring ? ' stroke="' + ring + '" stroke-width=".8"' : '';
  return '<g class="k-face"><g class="k-open"><ellipse cx="' + (cx - 6.5) + '" cy="' + cy + '" rx="3.6" ry="4.1" fill="#fff"' + o + '/><ellipse cx="' + (cx + 6.5) + '" cy="' + cy + '" rx="3.6" ry="4.1" fill="#fff"' + o + '/>' +
    '<g class="k-pupils"><circle cx="' + (cx - 6) + '" cy="' + (cy + .5) + '" r="1.9" fill="#1B1712"/><circle cx="' + (cx + 7) + '" cy="' + (cy + .5) + '" r="1.9" fill="#1B1712"/></g></g>' +
    '<path class="k-happy" d="M' + (cx - 9.7) + ' ' + (cy + 1) + 'q3.2-3.6 6.4 0M' + (cx + 3.3) + ' ' + (cy + 1) + 'q3.2-3.6 6.4 0" stroke="#1B1712" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
    '<path class="k-shut" d="M' + (cx - 9.5) + ' ' + (cy + .5) + 'h6M' + (cx + 3.5) + ' ' + (cy + .5) + 'h6" stroke="#1B1712" stroke-width="1.6" stroke-linecap="round"/>' +
    '<circle cx="' + (cx - 11.5) + '" cy="' + (cy + 5.5) + '" r="1.8" fill="#FF4F6D" opacity=".5"/><circle cx="' + (cx + 11.5) + '" cy="' + (cy + 5.5) + '" r="1.8" fill="#FF4F6D" opacity=".5"/>' +
    '<path class="k-mouth" d="M' + (cx - 2.2) + ' ' + (cy + 6.5) + 'q2.2 1.8 4.4 0" stroke="#1B1712" stroke-width="1.4" fill="none" stroke-linecap="round"/>' +
    '<path class="k-o" d="M' + (cx - 1) + ' ' + (cy + 7) + 'a1.4 1.4 0 1 0 2 0" stroke="#1B1712" stroke-width="1.4" fill="none"/></g>';
}

const ZZ = '<g class="k-z"><text x="33" y="9">z</text><text x="38" y="4">z</text></g>';
const SWEAT = '<path class="k-sweat" d="M37 20c1.4 2 2 3 2 3.8a2 2 0 0 1-4 0c0-.8.6-1.8 2-3.8z" fill="#8FD0FF"/>';
const grad = (id, a, b) => '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs>';

const BODY = {
  // Сыщик: капсула в охотничьей шапке, лупа в руке
  search: grad('budS', '#3FE0BC', '#00876D') + ZZ + '<g class="k-all"><rect x="6" y="15" width="30" height="25" rx="12" fill="url(#budS)"/>' + face(20.5, 28) + SWEAT +
    '<g class="k-hat"><path d="M8.5 17.5Q9 8 21 8t12.5 9.5z" fill="#7A6142"/><path d="M12 12.8q9-3 18 0" stroke="#5C482F" stroke-width="1.2" fill="none"/><circle cx="21" cy="8.3" r="1.4" fill="#5C482F"/><path d="M5.5 17.8h31" stroke="#4E3D27" stroke-width="2.2" stroke-linecap="round"/></g>' +
    '<g class="k-glass"><path d="M37.6 36.6l3 3.4" stroke="#4E3D27" stroke-width="2.6" stroke-linecap="round"/><circle cx="35" cy="33" r="4.6" fill="rgba(190,240,255,.3)" stroke="#E6EDF5" stroke-width="1.8"/><path class="k-glint" d="M32.6 31.3a2.8 2.8 0 0 1 2.3-1.5" stroke="#fff" stroke-width="1.1" fill="none" stroke-linecap="round"/></g></g>',
  // Планшет: планшет с листом, круглые очки, карандаш за ухом
  form: grad('budF', '#B6AAFF', '#6F5DD6') + ZZ + '<g class="k-all"><rect x="6" y="9" width="32" height="31" rx="6" fill="url(#budF)"/><rect x="9.5" y="13" width="25" height="24.5" rx="2.5" fill="#F7F5FF"/>' +
    '<rect x="12.4" y="15.7" width="2.8" height="2.8" rx=".6" fill="none" stroke="#B9B0E8" stroke-width=".9"/><path class="k-ln" d="M17 17.1h13" stroke="#CFC8F5" stroke-width="1.5" stroke-linecap="round"/>' +
    '<path class="k-tick" d="M12.7 17l1.1 1.1 2-2.3" stroke="#16A34A" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' + face(22, 28.5, '#D5CEF7') +
    '<g class="k-specs"><circle cx="15.5" cy="28.5" r="4.7" fill="none" stroke="#3D3191" stroke-width="1.3"/><circle cx="28.5" cy="28.5" r="4.7" fill="none" stroke="#3D3191" stroke-width="1.3"/><path d="M20.2 28.1q1.8-1.2 3.6 0" stroke="#3D3191" stroke-width="1.2" fill="none"/></g>' +
    '<rect x="18.5" y="4.4" width="7" height="3.6" rx="1.6" fill="none" stroke="#3D3191" stroke-width="1.4"/><rect x="15" y="6.2" width="14" height="6.4" rx="2.2" fill="#3D3191"/>' + SWEAT +
    '<g class="k-pencil"><rect x="36.4" y="14.5" width="3.2" height="15" rx="1" fill="#FFC861" transform="rotate(24 38 22)"/><path d="M33.6 28.4l-.9 3.6 2.8-2z" fill="#1B1712"/></g></g>',
  // Рекрутёр: серьёзный HR в костюме с галстуком, но в нашем «квадратном» мультяшном стиле
  recruit: grad('budT', '#9A4064', '#5B213F') + ZZ + '<g class="k-all">' +
    '<rect x="4.6" y="27.6" width="34.8" height="16.4" rx="7.6" fill="url(#budT)"/>' +
    '<path d="M15.8 27.8l6.2 8.4 6.2-8.4z" fill="#FFF8F1"/>' +
    '<path d="M15 28l4.2 6.8-5.4-1.3-1.5-5zM29 28l-4.2 6.8 5.4-1.3 1.5-5z" fill="#B25F84" opacity=".72"/>' +
    '<g class="k-tie"><path d="M20.6 29.8h2.8l.7 2.3-2.1 6.6-2.1-6.6z" fill="#FFC861" stroke="#C98A1B" stroke-width=".5" stroke-linejoin="round"/></g>' +
    '<rect x="30.3" y="35" width="4.6" height="2.8" rx=".9" fill="#FFF8F1" opacity=".92" transform="rotate(-5 32.6 36.4)"/>' +
    '<rect x="8.6" y="4.6" width="26.8" height="25.2" rx="7.8" fill="#F8CBA6"/>' +
    face(22, 19.8) +
    '<path d="M8.6 17.2V12.4C8.6 7.6 13.7 4.6 22 4.6s13.4 3 13.4 7.8v4.8h-3.8V14c-2.7-1.9-5.9-2.8-9.6-2.8s-6.9.9-9.6 2.8v3.2z" fill="#2E2945"/>' +
    '<path d="M15.6 9.4q5.2-2.2 10.2.2" stroke="#4A4268" stroke-width="1.3" stroke-linecap="round" fill="none"/>' +
    '<path d="M14.8 14.7q3.3-.7 6.1.1M23.1 14.8q2.8-.8 6.1-.1" stroke="#2E2945" stroke-width="1.5" stroke-linecap="round" fill="none"/>' +
    SWEAT +
    '<g class="k-mag"><path d="M6.6 36.3L11 40.9" stroke="#3E172D" stroke-width="3.6" stroke-linecap="round"/><path d="M6.6 36.3L11 40.9" stroke="#FFC861" stroke-width="1.8" stroke-linecap="round"/><circle cx="9.8" cy="39.6" r="2.4" fill="#F8CBA6" stroke="#C98E68" stroke-width=".6"/><circle cx="2" cy="32.2" r="5.8" fill="rgba(190,220,255,.32)" stroke="#E6EDF5" stroke-width="2"/><circle cx="2" cy="32.2" r="5.8" fill="none" stroke="#FFC861" stroke-width=".9" opacity=".55"/><path class="k-mag-glint" d="M-.8 30.5a3.1 3.1 0 0 1 2.5-2.2" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round"/></g>' +
    '</g>',
  // Почтальон: конверт в фуражке, внутри — самолётик
  mail: grad('budM', '#FFF4EA', '#EBCDB8') + ZZ + '<g class="k-all"><path class="k-plane" d="M17 22l10-4.6-3.2 9.4-2.6-2.8z" fill="#fff" stroke="#C9C2B8" stroke-width=".8" stroke-linejoin="round"/>' +
    '<rect x="5" y="15" width="34" height="25" rx="5" fill="url(#budM)"/><path class="k-flap" d="M5.6 16.4L22 25.6l16.4-9.2z" fill="#F6DAC6" stroke="#D6A688" stroke-width="1.1" stroke-linejoin="round"/>' + face(22, 31) +
    '<rect x="31.6" y="35" width="4.2" height="3.4" rx=".6" fill="#E76624" opacity=".85"/>' + SWEAT +
    '<g class="k-cap"><path d="M10.5 15.6Q11 6.6 22 6.6t11.6 9z" fill="#E76624"/><rect x="18.6" y="9.2" width="6.8" height="3.4" rx="1" fill="#FFC861"/><path d="M7.5 15.8h21" stroke="#7A2E17" stroke-width="2.2" stroke-linecap="round"/></g></g>',
  // Линк: синий, при галстуке, на макушке звено цепи; заполняет анкету на планшете
  linkedin: grad('budL', '#4BA6F5', '#0A5CB0') + ZZ + '<g class="k-all"><g class="k-chain" fill="none" stroke-width="1.9"><rect x="13.2" y="5.6" width="9.6" height="5.4" rx="2.7" stroke="#9CCBF7" transform="rotate(-24 18 8.3)"/><rect x="19.4" y="3.6" width="9.6" height="5.4" rx="2.7" stroke="#D7E9FC" transform="rotate(-24 24.2 6.3)"/></g>' +
    '<rect x="4" y="12" width="33" height="28" rx="8" fill="url(#budL)"/>' + face(19, 23.5) + '<path d="M17.2 33.2h3.6l-.9 2 1.5 4.8h-4.8l1.5-4.8z" fill="#FFC861" stroke="#C98A1B" stroke-width=".6" stroke-linejoin="round"/>' +
    '<g class="k-sheet"><rect x="27.5" y="25.5" width="13.5" height="15.5" rx="2" fill="#fff" stroke="#BCD4EE" stroke-width=".8"/><path class="k-ln" d="M32.6 29.8h6" stroke="#7FB2E6" stroke-width="1.4" stroke-linecap="round"/><path class="k-ln k-ln2" d="M32.6 33.6h6" stroke="#7FB2E6" stroke-width="1.4" stroke-linecap="round"/><path class="k-ln k-ln3" d="M32.6 37.4h4" stroke="#7FB2E6" stroke-width="1.4" stroke-linecap="round"/>' +
    '<path class="k-tick" d="M29.2 29.7l.8.9 1.4-1.7M29.2 33.5l.8.9 1.4-1.7M29.2 37.3l.8.9 1.4-1.7" stroke="#16A34A" stroke-width="1.1" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>' +
    '<g class="k-pencil"><rect x="38.2" y="18.4" width="2.9" height="11.5" rx="1" fill="#FFC861" transform="rotate(26 39.6 24)"/><path d="M36 29.2l-.7 3 2.5-1.7z" fill="#1B1712"/></g>' + SWEAT + '</g>',
  // Механик: стальной корпус, джинсовый комбинезон, кепка набок, пятна масла, гаечный ключ в перчатке
  fix: grad('budW', '#D3DAE3', '#8792A1') + ZZ + '<g class="k-all"><rect x="4" y="10" width="33" height="30" rx="9" fill="url(#budW)"/>' +
    '<path d="M4 31.5h33A8.5 8.5 0 0 1 28.5 40h-16A8.5 8.5 0 0 1 4 31.5z" fill="#2F5D93"/><path d="M7.2 31.8l1.2-7.6M33.8 31.8l-1.2-7.6" stroke="#2F5D93" stroke-width="3" stroke-linecap="round"/>' +
    '<circle cx="7.4" cy="31.6" r="1.3" fill="#FFC861"/><circle cx="33.6" cy="31.6" r="1.3" fill="#FFC861"/><path d="M15.6 34.4h9.8v2.2a3 3 0 0 1-3 3h-3.8a3 3 0 0 1-3-3z" fill="#264C7A" stroke="#6F9BD0" stroke-width=".7" stroke-dasharray="1.4 1"/>' +
    '<path class="k-rag" d="M22.4 34.6l.5-3 1.6 1 1.4-1.2.4 3.4z" fill="#E4572E"/>' + face(20.5, 22.5) +
    '<g fill="#1F2126"><path d="M9.2 26.4q2.2-1.4 3.6.2 1.5 1.8-.6 2.7-2.9.7-3.6-.7-.4-1.3.6-2.2z" opacity=".66"/><path d="M26.4 13.9q2.4-.6 4 .9" fill="none" stroke="#1F2126" stroke-width="1.3" stroke-linecap="round" opacity=".32"/><path d="M12.8 29.6l.5 2.1" stroke="#1F2126" stroke-width="1" stroke-linecap="round" opacity=".45"/><ellipse cx="31.6" cy="17.6" rx="2" ry="1.3" transform="rotate(-24 31.6 17.6)" opacity=".42"/><circle cx="34" cy="20" r=".7" opacity=".4"/><ellipse cx="10.6" cy="36.4" rx="2.2" ry="1.3" transform="rotate(18 10.6 36.4)" opacity=".5"/><circle cx="28.6" cy="37.4" r="1" opacity=".45"/></g>' +
    '<g class="k-cap"><path d="M7.4 13.4Q8.4 4.4 20 4.4t12.2 9z" fill="#F08A24"/><path d="M20 4.4v9" stroke="#C46610" stroke-width="1" opacity=".4"/><path d="M3 13.6h24.5" stroke="#B4570F" stroke-width="2.6" stroke-linecap="round"/><path d="M15.2 7.4l2.4-1.4 2.4 1.4v2.8l-2.4 1.4-2.4-1.4z" fill="#F4F5F7"/><circle cx="17.6" cy="8.8" r="1.1" fill="#B4570F"/><ellipse cx="26.6" cy="9.6" rx="1.9" ry="1.1" transform="rotate(38 26.6 9.6)" fill="#1F2126" opacity=".4"/></g>' +
    '<g class="k-wrench"><path d="M38 33.4l1-10.6" stroke="#5E6875" stroke-width="4.4" stroke-linecap="round"/><path d="M38 33.2l1-10.2" stroke="#C9D1DB" stroke-width="2.6" stroke-linecap="round"/><path d="M36.3 24.4a4.9 4.9 0 0 1-.6-8.3l.9 4.2 3 1.1 2.6-2.1.4-4a4.9 4.9 0 0 1-1.6 9.3z" fill="#C9D1DB" stroke="#5E6875" stroke-width=".9" stroke-linejoin="round"/><circle cx="38" cy="33.2" r="3.3" fill="#FFC861" stroke="#C98A1B" stroke-width=".8"/><path d="M36.4 32.4h3M36.4 34h2.6" stroke="#C98A1B" stroke-width=".7" stroke-linecap="round"/></g>' + SWEAT + '</g>',
  // Интервьюер: синий пиджак с воротником, планшет с вопросами и облачко «?» над плечом
  hr: grad('budH', '#7C8CFF', '#3D46B8') + ZZ + '<g class="k-all"><rect x="5" y="12" width="34" height="28" rx="9" fill="url(#budH)"/>' +
    '<path d="M16.6 12l4 5.2 4-5.2" fill="none" stroke="#E7EAFF" stroke-width="1.8" stroke-linejoin="round"/><path d="M20.6 17.2l-1.2 5.2M20.6 17.2l1.2 5.2" stroke="#E7EAFF" stroke-width="1.3" stroke-linecap="round"/>' +
    face(19, 24) + '<rect x="8" y="33.5" width="6" height="3.6" rx="1" fill="#FFC861"/><path d="M9.2 35.3h3.6" stroke="#B67C12" stroke-width=".8" stroke-linecap="round"/>' +
    '<g class="k-sheet"><rect x="29.5" y="26.5" width="12" height="13.5" rx="2" fill="#fff" stroke="#C9CFF5" stroke-width=".8"/>' +
    '<path class="k-box" d="M31.6 29.6h1.8v1.8h-1.8zM31.6 32.8h1.8v1.8h-1.8zM31.6 36h1.8v1.8h-1.8z" fill="none" stroke="#9AA4E8" stroke-width=".8"/>' +
    '<path class="k-tick" d="M31.8 30.4l.6.7 1.2-1.3M31.8 33.6l.6.7 1.2-1.3M31.8 36.8l.6.7 1.2-1.3" stroke="#16A34A" stroke-width="1" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path class="k-ln" d="M34.8 30.3h5" stroke="#8E9AED" stroke-width="1.4" stroke-linecap="round"/><path class="k-ln k-ln2" d="M34.8 33.5h5" stroke="#8E9AED" stroke-width="1.4" stroke-linecap="round"/><path class="k-ln k-ln3" d="M34.8 36.7h3.6" stroke="#8E9AED" stroke-width="1.4" stroke-linecap="round"/></g>' +
    '<g class="k-qmark"><circle cx="35" cy="10" r="6.6" fill="#fff" stroke="#3D46B8" stroke-width="1.2"/><path d="M32.7 8.4a2.4 2.4 0 1 1 3.4 2.2c-.6.3-.9.8-.9 1.4" fill="none" stroke="#3D46B8" stroke-width="1.5" stroke-linecap="round"/><circle cx="35.2" cy="14" r=".9" fill="#3D46B8"/></g>' +
    SWEAT + '</g>'
};

export function buddy(kind, mood, label) {
  if (!BODY[kind]) return kase(mood, label);
  const g = 'bud' + (++GID);
  return '<span class="kase bud bud-' + kind + '" data-mood="' + (mood || 'idle') + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '><svg viewBox="0 0 44 44">' + BODY[kind].replace(/bud[SFMLWIHT](?=[")])/g, g) + '</svg></span>';
}

// какой сейчас агент: работает — своя рабочая анимация, ждёт дела — бодрствует, выключен — спит
export function buddyMood(b) {
  if (/^(Нужна|Не смог|Не узнал|Форма просит|Ждёт вас|Сайт показал)/.test(b.text)) return 'oops';
  if (b.state === 'on') return b.key === 'bot' ? 'think' : 'work';
  return b.state === 'armed' ? 'idle' : 'sleep';
}

export function setMood(host, mood) { const k = host && host.querySelector('.kase'); if (k) k.dataset.mood = mood; }
let botLook = 0;

document.addEventListener('pointermove', ev => {
  if (REDUCE || botLook) return;
  botLook = requestAnimationFrame(() => {
    botLook = 0;
    document.querySelectorAll('.kase:not([data-mood="sleep"])').forEach(b => {
      const r = b.getBoundingClientRect(), dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1;
      b.style.setProperty('--px', (dx / d * 1.6).toFixed(2) + 'px'); b.style.setProperty('--py', (dy / d * 1.6).toFixed(2) + 'px');
    });
  });
}, { passive: true });
