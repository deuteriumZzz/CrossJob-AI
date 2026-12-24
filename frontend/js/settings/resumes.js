/* Резюме: места для PDF с перетаскиванием. */

import { shIcon, shUI } from './icons.js';
import { HUB } from './state.js';
import { h, q, qa, restartClass, toastHub } from './helpers.js';
import { api } from './api.js';
import { icTile } from './controls.js';
import { openOverlay } from './drawers/index.js';

const RESUME_META = {
  primary: { title: 'Русское', sub: 'Для вакансий и анкет на русском' },
  linkedin: { title: 'Английское', sub: 'Для LinkedIn, вакансий и анкет на английском' },
  extra: { title: 'Ещё файл', sub: 'Для кнопки «👋 + 📎» в Telegram' }
};

const DOC_SVG = '<svg class="sh-doc" viewBox="0 0 40 48" aria-hidden="true"><path class="sh-doc-body" d="M7 2h19l11 11v31a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path class="sh-doc-fold" d="M26 2v11h11"/><path class="sh-doc-lines" d="M11 22h18M11 28h18M11 34h11"/></svg>';
function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ'; }

function fmtWhen(iso) {
  const d = new Date(iso), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return 'обновлено сегодня';
  if (days === 1) return 'обновлено вчера';
  return 'обновлено ' + d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export function resumeState() { return HUB.resume || null; }

export function resumeLoad(force) {
  if (HUB.resumePromise && !force) return HUB.resumePromise;
  HUB.resumePromise = api('/api/resume/slots').then(res => {
    HUB.resume = { slots: res.slots || {}, extra: res.extra || [], preview: (HUB.resume || {}).preview || {} };
    Object.keys(RESUME_META).forEach(kind => resumeRefresh(kind));
    qa('[data-sh-resume-info]', HUB.root).forEach(el => { el.outerHTML = resumeInfo(el.dataset.shResumeInfo); });
    const ex = q('[data-sh-resume-extra]', HUB.root);
    if (ex) ex.outerHTML = resumeExtraList();
  }).catch(() => { HUB.resumePromise = null; });
  return HUB.resumePromise;
}

// «Мои резюме»: одни и те же два файла в Общих, Telegram, LinkedIn и у Кейса
export function resumeSlots() { return '<div class="sh-split">' + resumeSlot('primary') + resumeSlot('linkedin') + '</div>'; }

export function resumeSlot(kind) {
  const m = RESUME_META[kind];
  const st = resumeState() && resumeState().slots[kind];
  const has = !!(st && st.exists);
  let meta;
  if (kind === 'extra') meta = 'Перетащите PDF сюда или выберите файл';
  else if (!resumeState()) meta = 'Загружаю…';
  else if (has) meta = st.name + ' · ' + fmtSize(st.size) + ' · ' + fmtWhen(st.updated_at);
  else meta = 'Перетащите PDF сюда или выберите файл';
  return '<div class="sh-drop' + (has ? ' has' : '') + (kind === 'extra' ? ' sm' : '') + '" data-sh-drop="' + kind + '">' +
    '<input type="file" accept="application/pdf,.pdf" hidden data-sh-drop-input>' +
    '<span class="sh-drop-doc">' + DOC_SVG + '<i class="sh-drop-scan"></i>' +
    '<svg class="sh-drop-ring" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" pathLength="1"/><path d="M7.5 12.5l3 3 6-6.5" pathLength="1"/></svg></span>' +
    '<span class="sh-drop-txt"><b>' + h(m.title) + '</b><small data-sh-drop-meta aria-live="polite" title="' + h(meta) + '">' + h(meta) + '</small><small class="sh-drop-sub">' + h(m.sub) + '</small></span>' +
    '<span class="sh-drop-acts">' +
    (has && kind !== 'extra' ? '<button type="button" class="sh-btn ghost sm" data-sh-action="resume-view" data-kind="' + kind + '">Текст</button>' : '') +
    '<button type="button" class="sh-btn outline sm" data-sh-action="resume-pick">' + (has && kind !== 'extra' ? 'Заменить' : 'Выбрать PDF') + '</button>' +
    (has && kind !== 'extra' ? '<button type="button" class="sh-icon-btn" data-sh-action="resume-delete" data-kind="' + kind + '" title="Удалить" aria-label="Удалить: ' + h(m.title) + '">' + shUI('trash', 14) + '</button>' : '') +
    '</span></div>';
}

function resumeRefresh(kind, cls) {
  const all = () => qa('[data-sh-drop="' + kind + '"]');
  all().forEach(zone => { zone.outerHTML = resumeSlot(kind); });
  if (!cls) return;
  all().forEach(fresh => { restartClass(fresh, cls); setTimeout(() => fresh.classList.remove(cls), 1400); });
}

// по чему ИИ пишет письма на площадке без своего места для резюме
const RESUME_ON = { habr: 'Хабр Карьере', avito: 'Авито', geekjob: 'GeekJob', getmatch: 'GetMatch' };

export function resumeInfo(platform) {
  const st = resumeState() && resumeState().slots.primary;
  const label = RESUME_ON[platform] || platform;
  const line = !resumeState() ? 'Загружаю…'
    : st && st.exists ? st.name + ' · ' + fmtWhen(st.updated_at)
    : 'Загрузите русское резюме: без него письма не пишутся.';
  return '<div class="sh-stack" data-sh-resume-info="' + h(platform) + '">' +
    '<div class="sh-resume-src">' + shIcon('resume', 18) + '<span><b>' + h(line) + '</b><small>Письма и оценка вакансий на ' + h(label) + ' — по нему. Своё резюме с площадки пока не читаем.</small></span></div>' +
    '<div class="sh-row-btns">' + (st && st.exists ? '<button type="button" class="sh-btn ghost sm" data-sh-action="resume-view" data-kind="primary">Посмотреть текст</button>' : '') +
    '<button type="button" class="sh-btn outline sm" data-sh-action="goto-resume">' + (st && st.exists ? 'Заменить в Общих' : 'Загрузить в Общих') + '</button></div></div>';
}

export function resumeExtraList() {
  const extra = (resumeState() && resumeState().extra) || [];
  return '<div class="sh-stack" data-sh-resume-extra>' +
    (extra.length ? '<div class="sh-file-list">' + extra.map(f =>
      '<div class="sh-file">' + shIcon('resume', 15) + '<span>' + h(f.name) + '<small>' + fmtSize(f.size) + '</small></span>' +
      '<button type="button" class="sh-icon-btn" data-sh-action="resume-extra-delete" data-name="' + h(f.name) + '" aria-label="Удалить ' + h(f.name) + '">' + shUI('trash', 14) + '</button></div>').join('') + '</div>' : '') +
    resumeSlot('extra') + '</div>';
}

export function linkedinRead() {
  const pv = resumeState() && resumeState().preview.linkedin;
  if (!pv) return '<div class="sh-ai-read" data-sh-ai-read></div>';
  return '<div class="sh-ai-read on" data-sh-ai-read><div class="sh-field-label"><span>Что прочитал ИИ</span><span class="sh-field-hint">' + pv.chars + ' символов</span></div>' +
    (pv.name ? '<div class="sh-ai-name">' + h(pv.name) + '</div>' : '') +
    (pv.skills.length ? '<div class="sh-spec-tags">' + pv.skills.map((s, i) => '<span class="sh-tag info" style="--i:' + i + '">' + h(s) + '</span>').join('') + '</div>'
      : '<div class="sh-empty-line">' + shIcon('tag', 18) + '<span>Навыков не нашёл. Проверьте, что в PDF текст, а не картинка.</span></div>') + '</div>';
}

export async function resumeReadLinkedin() {
  const zone = q('[data-sh-drop="linkedin"]', HUB.root);
  if (zone) zone.classList.add('scanning');
  try {
    resumeState().preview.linkedin = await api('/api/resume/preview?kind=linkedin');
    const box = q('[data-sh-ai-read]', HUB.root);
    if (box) box.outerHTML = linkedinRead();
  } catch (e) { /* без превью карточка всё равно рабочая */ }
  if (zone) zone.classList.remove('scanning');
}

async function resumeCheck(file) {
  if (!file) return 'Файл не выбран';
  if (file.size > 20 * 1024 * 1024) return 'Файл больше 20 МБ — его не примут';
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode.apply(null, head) !== '%PDF-') return 'Это не PDF — нужен файл в формате PDF';
  return '';
}

function resumeFail(zone, msg) {
  zone.classList.remove('busy');
  restartClass(zone, 'bad');
  setTimeout(() => zone.classList.remove('bad'), 700);
  const m = q('[data-sh-drop-meta]', zone);
  if (m) { m.textContent = msg; m.classList.add('err'); }
}

function resumeSend(url, file, zone) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.upload.onprogress = ev => { if (ev.lengthComputable) zone.style.setProperty('--prog', (ev.loaded / ev.total).toFixed(3)); };
    x.onload = () => {
      let d = null;
      try { d = JSON.parse(x.responseText); } catch (e) { /* not json */ }
      if (x.status < 300) resolve(d); else reject(new Error((d && d.detail) || 'Не загрузилось'));
    };
    x.onerror = () => reject(new Error('Нет связи с приложением'));
    const fd = new FormData();
    fd.append('file', file);
    x.send(fd);
  });
}

export async function resumeUpload(zone, file) {
  const kind = zone.dataset.shDrop;
  const err = await resumeCheck(file);
  if (err) { resumeFail(zone, err); return; }
  zone.classList.add('busy');
  restartClass(zone, 'dropped');
  zone.style.setProperty('--prog', '0');
  try {
    if (kind === 'extra') {
      await resumeSend('/api/telegram/resumes', file, zone);
      await resumeLoad(true);
      toastHub('<b>Файл добавлен</b> — ' + h(file.name));
      return;
    }
    const res = await resumeSend('/api/resume/upload?kind=' + kind, file, zone);
    resumeState().slots[kind] = res.slot;
    resumeRefresh(kind, 'done');
    undoToast('<b>' + h(RESUME_META[kind].title) + ' резюме</b> загружено', kind);
    if (kind === 'linkedin') resumeReadLinkedin();
    if (kind === 'primary') qa('[data-sh-resume-info]', HUB.root).forEach(el => { el.outerHTML = resumeInfo(el.dataset.shResumeInfo); });
  } catch (e) { resumeFail(zone, e.message); }
}

function undoToast(html, kind) {
  toastHub(html + ' <button type="button" class="sh-toast-btn" data-sh-undo-resume="' + kind + '">Отменить</button>', 5000);
}

export async function resumeUndo(kind) {
  try {
    const res = await api('/api/resume/undo?kind=' + kind, 'POST');
    resumeState().slots[kind] = res.slot;
    resumeRefresh(kind, 'done');
    if (kind === 'linkedin') resumeReadLinkedin();
    toastHub('<b>Вернули прежний файл</b>');
  } catch (e) { toastHub('<b>Не получилось отменить</b> — ' + h(e.message || '')); }
}

export async function resumeDelete(kind) {
  try {
    const res = await api('/api/resume/' + kind, 'DELETE');
    resumeState().slots[kind] = res.slot;
    resumeRefresh(kind);
    if (kind === 'linkedin') { resumeState().preview.linkedin = null; const b = q('[data-sh-ai-read]', HUB.root); if (b) b.outerHTML = linkedinRead(); }
    undoToast('<b>' + h(RESUME_META[kind].title) + ' резюме</b> удалено', kind);
  } catch (e) { toastHub('<b>Не убрали</b> — ' + h(e.message || '')); }
}

export async function resumeExtraDelete(btn) {
  if (!btn.classList.contains('confirm')) { // файл удаляется насовсем — второй нажим подтверждает
    btn.classList.add('confirm');
    btn.setAttribute('aria-label', 'Нажмите ещё раз, чтобы удалить');
    setTimeout(() => btn.classList.remove('confirm'), 3000);
    return;
  }
  try {
    await api('/api/telegram/resumes/' + encodeURIComponent(btn.dataset.name), 'DELETE');
    await resumeLoad(true);
  } catch (e) { toastHub('<b>Не удалили</b> — ' + h(e.message || '')); }
}

export async function resumeView(kind) {
  openOverlay('<div class="sh-drawer sh-drawer-wide" role="dialog" aria-modal="true" aria-label="Текст резюме">' +
    '<div class="sh-drawer-head">' + icTile('resume', '#8FA3BF') + '<div class="sh-card-titles"><h2>' + h(RESUME_META[kind].title) + ' резюме</h2><p>Тот же текст, по которому ИИ пишет письма</p></div>' +
    '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button></div>' +
    '<div class="sh-drawer-body" id="shDrawerBody"><div class="sh-loading"><span class="sh-skeleton"></span><span>Читаю PDF…</span></div></div></div>', false);
  HUB.ui.drawer = 'resume';
  const body = q('#shDrawerBody', HUB.root);
  try {
    const pv = await api('/api/resume/preview?kind=' + kind);
    if (!body.isConnected) return;
    body.innerHTML = (pv.name ? '<div class="sh-ai-name">' + h(pv.name) + '</div>' : '') +
      (pv.skills.length ? '<div class="sh-spec-tags">' + pv.skills.map((s, i) => '<span class="sh-tag info" style="--i:' + i + '">' + h(s) + '</span>').join('') + '</div>' : '') +
      (pv.chars ? '<pre class="sh-resume-text">' + h(pv.text) + '</pre>' : '<div class="sh-empty-line">' + shIcon('resume', 18) + '<span>В PDF только картинка, ИИ её не прочитает. Сохраните резюме как текстовый PDF.</span></div>');
  } catch (e) {
    if (body.isConnected) body.innerHTML = '<div class="sh-empty-line">' + h(e.message || 'Не прочиталось') + '</div>';
  }
}

// перетаскивание файла: места «примагничивают» — ближайшее к курсору подсвечено
function dragHasFiles(e) { return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')); }

function dropZones() { return qa('[data-sh-drop]').filter(z => z.offsetParent); }

function dragEnd() {
  document.body.classList.remove('sh-dragging');
  dropZones().forEach(z => z.classList.remove('near'));
}

export function onDragOver(e) {
  if (!dragHasFiles(e)) return;
  const zones = dropZones();
  if (!zones.length) return;
  e.preventDefault();
  document.body.classList.add('sh-dragging');
  clearTimeout(HUB.ui.dragTimer);
  HUB.ui.dragTimer = setTimeout(dragEnd, 250); // dragover идёт непрерывно; затих — файл унесли
  let best = null, bd = Infinity;
  zones.forEach(z => {
    const r = z.getBoundingClientRect();
    const d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
    if (d < bd) { bd = d; best = z; }
  });
  const near = bd < 140 ? best : null;
  zones.forEach(z => z.classList.toggle('near', z === near));
  e.dataTransfer.dropEffect = near ? 'copy' : 'none';
}

export function onDrop(e) {
  if (!dragHasFiles(e) || !dropZones().length) return;
  e.preventDefault(); // иначе браузер откроет PDF вместо приложения
  const zone = dropZones().find(z => z.classList.contains('near'));
  dragEnd();
  if (zone) resumeUpload(zone, e.dataTransfer.files[0]);
}
