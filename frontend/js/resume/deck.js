'use strict';
/* Веер резюме: листы с настоящим текстом из PDF, перетаскивание и скан.
   Листы живут в DOM между перерисовками — иначе веер не собирался бы плавно. */

const RSD = { cards: {}, max: 6, open: '', split: null, drag: false, busy: false, tint: {}, seen: new Set() };
const RSD_SLOT = {
  primary: { lang: 'RU', title: 'Русское', note: 'Это читают HR на русском', sites: ['habr', 'avito', 'geekjob', 'getmatch'] },
  linkedin: { lang: 'EN', title: 'Английское', note: 'Для LinkedIn и писем на английском', sites: ['linkedin'] },
};
const RSD_EXTRA = { lang: 'PDF', title: 'Запасное', note: 'Лежит про запас', sites: [] };

const rsMeta = key => RSD_SLOT[key] || RSD_EXTRA;
const rsExtraName = key => key.slice(6); // «extra:имя.pdf»
const rsFile = key => RSD_SLOT[key] ? rsSlotOf(key) : ((RS.data?.extra || []).find(f => f.name === rsExtraName(key)) || {});
const rsKeys = () => !RS.data ? [] : [...Object.keys(RSD_SLOT).filter(rsHas), ...(RS.data.extra || []).map(f => 'extra:' + f.name)].slice(0, RSD.max);
const rsCardEl = key => $$('#rsDeck .rs-card').find(c => c.dataset.key === key && !c.classList.contains('out'));

/* Куда уходит файл — по настоящим маршрутам приложения, а не по названию. */
function rsNoteHtml(key) {
  const m = rsMeta(key), name = rsFile(key).name, routes = RS.data?.routes || {};
  const uses = channel => Object.entries(routes).some(([k, r]) => k.startsWith(channel) && r.name === name);
  const sites = [...m.sites, ...(uses('telegram') ? ['telegram'] : [])];
  const ai = RSD.cards[key]?.ai;
  if (!RSD_SLOT[key]) return `<div class="rs-tip"><b>${ai ? 'Собрал из вашего опыта' : esc(m.note)}</b><small>${ai ? 'прочитайте, прежде чем отправлять' : 'сам никуда не отправляю'}</small></div>`;
  const icons = [...new Set(sites)].map(s => `<span title="${esc(CJBrandLabel(s))}">${CJBrandIcon(s, 18)}</span>`).join('')
    + (uses('email') ? `<span title="Письма компаниям">${ic('mail', 17)}</span>` : '');
  return `<div class="rs-tip"><b>${esc(m.note)}</b><small>подставляю сам при каждом отклике</small><div class="rs-tip-ic">${icons}</div></div>`;
}

function rsMark(text, quotes) {
  const q = quotes.find(x => text.includes(x));
  if (!q) return esc(text);
  const i = text.indexOf(q);
  return esc(text.slice(0, i)) + `<mark>${esc(q)}</mark>` + esc(text.slice(i + q.length));
}

function rsPageHtml(key) {
  const c = RSD.cards[key], file = rsFile(key);
  if (!c) return `<div class="rs-skel" aria-hidden="true">${'<i></i>'.repeat(11)}</div>`;
  if (c.error || !c.blocks.length) return `<div class="rs-blind"><b>${esc(file.name || 'PDF')}</b><p>${esc(c.error || 'В PDF только картинка: ни я, ни площадки не прочитаем текст.')}</p></div>`;
  const quotes = (RS.states[key]?.roast?.analysis.issues || []).map(x => (x.quote || '').replace(/^[«"…\s]+|[»"….\s]+$/g, '')).filter(q => q.length > 5);
  const initials = c.name.split(' ').slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
  const blocks = c.blocks.map(b => b.kind === 'title' ? `<h4 data-dec>${esc(b.text)}</h4>`
    : b.kind === 'job' ? `<div class="rs-job"><b data-dec>${rsMark(b.head, quotes)}</b>${b.text ? `<p>${rsMark(b.text, quotes)}</p>` : ''}</div>`
      : b.kind === 'period' ? `<time>${esc(b.text)}</time>` : `<p>${rsMark(b.text, quotes)}</p>`).join('');
  return `<div class="rs-who"><i>${esc(initials || 'CV')}</i><div><b data-dec>${esc(c.name || file.name || 'Резюме')}</b>${c.role ? `<span data-dec>${esc(c.role)}</span>` : ''}</div></div>
    ${c.skills.length ? `<div class="rs-chips">${c.skills.map(s => `<span>${esc(s)}</span>`).join('')}</div>` : ''}${blocks}`;
}

function rsCardNew(key) {
  const m = rsMeta(key);
  const card = el(`<article class="rs-card t-${key.startsWith('extra') ? 'extra' : key}" tabindex="0" role="button" aria-expanded="false">
    <div class="rs-lift"><div class="rs-note-slot"></div>
      <div class="rs-sheet"><header><b>${m.lang}</b><span>${esc(RSD_SLOT[key] ? m.title : rsExtraName(key).replace(/\.pdf$/i, ''))}</span><small></small></header>
        <div class="rs-page"></div><i class="rs-beam" aria-hidden="true"></i><span class="rs-pill" role="status"></span><span class="rs-stamp"></span></div></div>
  </article>`);
  card.dataset.key = key;
  return card;
}

function rsCardFill(card) {
  const key = card.dataset.key, file = rsFile(key), S = RS.states[key] || {}, c = RSD.cards[key];
  card.dataset.tint = RSD.tint[key] ?? '';
  const sign = [file.name, file.size, file.updated_at, !!c, !!S.roast].join('|');
  if (card.dataset.sign === sign) return;
  card.dataset.sign = sign;
  card.setAttribute('aria-label', `${rsMeta(key).title} резюме, ${file.name || ''}`);
  card.querySelector('.rs-note-slot').innerHTML = rsNoteHtml(key);
  if (c?.ai && !RSD_SLOT[key]) { card.querySelector('header b').textContent = 'ИИ'; card.querySelector('header span').textContent = c.ai.role; }
  card.querySelector('header small').textContent = rsWhen(file.updated_at);
  card.querySelector('.rs-page').innerHTML = rsPageHtml(key);
  card.querySelector('.rs-stamp').textContent = S.roast ? S.roast.analysis.score + '/10' : '';
  card.classList.toggle('is-roasted', !!S.roast);
  if (c && !RSD.seen.has(file.name + file.size)) { RSD.seen.add(file.name + file.size); rsDecode(card); }
}

/* Текст проступает буква за буквой: приложение на глазах читает лист. */
function rsDecode(card) {
  if (REDUCE) return;
  const abc = 'АБВГДЖКЛМНПРСТФЦЧШABCDEFGHKMNPRSTX0123456789';
  card.classList.add('is-reading');
  const items = [...card.querySelectorAll('[data-dec]')].slice(0, 9).map((node, i) => ({ node, text: node.textContent, at: i * 90 }));
  const t0 = performance.now();
  const tick = now => {
    let live = false;
    items.forEach(({ node, text, at }) => {
      const p = Math.min(1, Math.max(0, (now - t0 - at) / 620)), n = Math.floor(p * text.length);
      if (p < 1) live = true;
      node.textContent = p === 1 ? text : text.slice(0, n) + [...text.slice(n)].map(ch => ch === ' ' ? ch : abc[Math.random() * abc.length | 0]).join('');
    });
    if (live && card.isConnected) requestAnimationFrame(tick); else items.forEach(x => { x.node.textContent = x.text; });
  };
  requestAnimationFrame(tick);
  setTimeout(() => card.classList.remove('is-reading'), 1500);
}

// ── раскладка веера ────────────────────────────────────────────────────
function rsPose(i, n, openAt, w, cw) {
  if (openAt >= 0) {
    if (i === openAt) return { x: 0, y: 0, r: 0, s: 1.05, z: 30 };
    // остальные расходятся в обе стороны поровну, а не стопкой с одной
    const rest = n - 1, left = Math.min(Math.ceil(rest / 2), Math.max(Math.floor(rest / 2), openAt)), j = i - (i > openAt);
    const d = j < left ? j - left : j - left + 1, far = Math.abs(d) - 1;
    const x = Math.min(cw * .74 + far * 54, Math.max(0, (w - cw * .62) / 2));
    return { x: Math.sign(d) * x, y: 34 + far * 14, r: Math.sign(d) * (6 + far * 4), s: .88, z: 10 - far };
  }
  const o = i - (n - 1) / 2;
  const step = n < 2 ? 0 : Math.min(n === 2 ? cw * .8 : cw * .54, Math.max(0, w - cw * 1.12) / (n - 1));
  return { x: o * step, y: o * o * 11 - 44, r: o * (n === 2 ? 5 : 6.5), s: 1, z: i + 1 };
}
const rsPoseCss = p => `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${p.r}deg) scale(${p.s})`;

function rsLayout() {
  const deck = $('#rsDeck'); if (!deck || !deck.clientWidth) return;
  const cards = [...deck.querySelectorAll('.rs-card:not(.out)')];
  const openAt = RSD.split ? -1 : cards.findIndex(c => c.dataset.key === RSD.open);
  const cw = cards[0]?.offsetWidth || 0;
  deck.classList.toggle('has-open', openAt >= 0);
  cards.forEach((card, i) => {
    const pose = RSD.split ? rsSplitPose(card.dataset.key, i, cards.length, deck.clientWidth, cw) : rsPose(i, cards.length, openAt, deck.clientWidth, cw), css = rsPoseCss(pose), on = i === openAt;
    const pull = on && !card.classList.contains('open') && !REDUCE && card.style.transform;
    if (pull) { // сперва вверх вдоль своей оси, потом поверх остальных
      const from = card.style.transform, up = from + ' translateY(-96px)', z = card.style.zIndex;
      card.animate([{ transform: from, zIndex: z, easing: 'cubic-bezier(.3,0,.2,1)' }, { transform: up, zIndex: z, offset: .42 },
        { transform: up, zIndex: 30, offset: .43, easing: 'cubic-bezier(.22,1,.36,1)' }, { transform: css, zIndex: 30 }], { duration: 640 });
    }
    card.style.transform = css; card.style.zIndex = pose.z;
    card.classList.toggle('open', on);
    card.classList.toggle('off', !!pose.off);
    card.classList.toggle('fresh', !!RSD.split && !RSD.split.busy && RSD.split.sides.some(s => s.key === card.dataset.key));
    if (!card.classList.contains('rs-ghost')) card.setAttribute('aria-expanded', on);
    if (!on) { const page = card.querySelector('.rs-page'); if (page) page.scrollTop = 0; }
  });
}

function rsGhost() {
  const g = el(`<article class="rs-card rs-ghost" tabindex="0" role="button" data-key="ghost" aria-label="Добавить резюме в PDF">
    <div class="rs-lift"><i class="rs-orbit" aria-hidden="true"></i><span class="rs-ghost-ic">${ic('plus', 26)}</span><b></b><small></small><u aria-hidden="true"></u></div></article>`);
  return g;
}

function rsDeckSync() {
  const deck = $('#rsDeck'); if (!deck) return;
  const keys = rsKeys(), n = keys.length;
  if (RSD.open && !keys.includes(RSD.open)) RSD.open = '';
  if (RSD.split && !RSD.split.busy && !keys.includes(RSD.split.key)) RSD.split = null;
  deck.querySelectorAll('.rs-card:not(.rs-ghost):not(.rs-blank):not(.out)').forEach(card => {
    if (keys.includes(card.dataset.key)) return;
    card.classList.add('out'); setTimeout(() => card.remove(), REDUCE ? 0 : 420);
  });
  keys.filter(k => !RSD_SLOT[k]).forEach((k, i) => { RSD.tint[k] = i % 3; });
  const wantGhost = !!RS.data && !RSD.split && (RSD.busy || !n || (RSD.drag && n < RSD.max && !RSD.open));
  let ghost = deck.querySelector('.rs-ghost');
  const want = [];
  keys.forEach(key => {
    let card = rsCardEl(key);
    if (!card) {
      card = rsCardNew(key);
      const side = RSD.split?.sides.find(s => s.key === key && s.blank); // лист встаёт на место заготовки
      card.style.transform = (side && deck.querySelector(`.rs-blank[data-key="${side.blank}"]`) || ghost)?.style.transform || 'translate(0, -120px) rotate(-3deg)';
      card.classList.add('enter');
      requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove('enter')));
    }
    want.push(card);
    if (!card.isConnected) deck.append(card);
    rsCardFill(card);
  });
  if (wantGhost && !ghost) { ghost = rsGhost(); deck.append(ghost); void ghost.offsetWidth; } else if (!wantGhost && ghost) { ghost.remove(); ghost = null; }
  if (ghost) want.push(ghost);
  want.push(...rsSplitSync());
  // переставляем, только если порядок другой: перестановка обрывает анимацию и фокус
  if (want.some((c, i) => c.nextElementSibling !== (want[i + 1] || null))) want.forEach(c => deck.append(c));
  if (ghost) {
    ghost.classList.toggle('busy', RSD.busy);
    ghost.querySelector('b').textContent = RSD.busy ? 'Читаю PDF…' : RSD.drag ? 'Отпустите — положу в веер' : 'Перетащите сюда PDF';
    ghost.querySelector('small').textContent = RSD.busy || RSD.drag ? 'язык пойму сам' : 'или нажмите, чтобы выбрать файл';
  }
  requestAnimationFrame(rsLayout);
  rsBarSync();
}

function rsBarSync() {
  const bar = $('#rsBar'); if (!bar) return;
  const keys = rsKeys(), key = RSD.open || (keys.length === 1 ? keys[0] : ''), S = RS.states[key] || {};
  $('#rsAdd').hidden = !keys.length || keys.length >= RSD.max || !!RSD.split;
  if (RSD.split) { bar.innerHTML = rsSplitBar(); return; }
  if (!keys.length) { bar.innerHTML = ''; return; }
  if (!key) { bar.innerHTML = `<p>${keys.length >= RSD.max ? 'Веер собран: шесть листов. Чтобы положить новый, вытяните лишний и уберите его.' : 'Нажмите на лист, чтобы вытянуть его. Новый PDF бросьте прямо сюда.'}</p>`; return; }
  const file = rsFile(key), slot = !!RSD_SLOT[key], ai = RSD.cards[key]?.ai;
  const html = `<span class="rs-bar-file" title="${esc(file.name || '')}">${esc(file.name || '')}</span>
    <button type="button" class="rs-btn fire" data-rs-act="roast" ${S.roasting ? 'disabled' : ''}>${RS_FLAME.replace('rs-flame-svg', 'rs-flame-svg rs-flame-mini')} ${S.roasting ? 'Прожариваю…' : S.roast ? 'Прожарить ещё раз' : 'Прожарить'}</button>
    ${S.roast ? `<button type="button" class="rs-btn outline" data-rs-act="verdict">${ic('file', 14)} Смотреть разбор</button>` : ''}
    <button type="button" class="rs-btn outline" data-rs-act="split" title="ИИ соберёт версии под смежные роли из этого же опыта">${ic('layers', 14)} ${rsRoom() === 1 ? 'Собрать ещё версию' : 'Сделать из одного три'}</button>
    ${slot ? '' : `<button type="button" class="rs-btn outline" data-rs-act="main" title="Этот лист пойдёт в отклики, письма и Telegram. Прежний останется в веере">${ic('check', 14)} Откликаться с ним</button>`}
    <button type="button" class="rs-btn outline" data-rs-act="save">${ic('download', 14)} Скачать PDF</button>
    ${slot ? `<button type="button" class="rs-icon-btn" data-rs-act="replace" aria-label="Заменить файл" title="Заменить файл">${ic('refresh', 16)}</button>` : ''}
    <button type="button" class="rs-icon-btn" data-rs-act="delete" aria-label="Убрать этот лист" title="Убрать">${ic('trash', 16)}</button>
    ${ai?.check?.length ? `<p class="rs-check"><b>Проверьте:</b> ${ai.check.map(esc).join(', ')}. В исходном листе я этого не нашёл.</p>` : ''}
    ${S.error ? `<p class="rs-err">${esc(S.error)}</p>` : ''}`;
  bar.dataset.key = key; bar.innerHTML = html;
}

function rsOpen(key) {
  if (RSD.split?.busy) return;
  if (RSD.split) { RSD.split = null; rsDeckSync(); }
  RSD.open = key;
  if (key) RS.kind = key;
  rsLayout(); rsBarSync(); rsSyncFire();
}

// ── скан во время прожарки ─────────────────────────────────────────────
function rsScan() {
  const S = rsState(), card = rsCardEl(RS.kind); if (!card) return;
  card.classList.toggle('is-scan', !!S.roasting);
  if (!S.roasting) return;
  const step = Math.min(RS.stage, RS_STAGES.length - 1), page = card.querySelector('.rs-page');
  card.querySelector('.rs-pill').innerHTML = `${ic('spark', 13)} ${esc(RS_STAGES[step])} <b>${step + 1}/${RS_STAGES.length}</b>`;
  page.scrollTo({ top: step / (RS_STAGES.length - 1) * (page.scrollHeight - page.clientHeight), behavior: REDUCE ? 'auto' : 'smooth' });
}

// ── файлы ──────────────────────────────────────────────────────────────
async function rsUpload(files, kind = '') {
  if (RSD.busy) return;
  if (RSD.split?.busy) { toast('Дособираю версии — потом положу и этот файл'); return; }
  RSD.split = null; RSD.drag = false;
  let last = '';
  for (const file of [...files].slice(0, kind ? 1 : RSD.max)) {
    if (file.size > 20 * 1024 * 1024) { toast('Файл больше 20 МБ — его не примут ни площадки, ни Telegram'); continue; }
    if (await file.slice(0, 5).text() !== '%PDF-') { toast('Это не PDF — нужен файл в формате PDF'); continue; }
    if (!kind && rsKeys().length >= RSD.max) { toast('Уже шесть листов — уберите лишний'); break; }
    RSD.busy = !kind; rsDeckSync();
    try {
      const res = await rsUploadXhr(kind ? '/api/resume/upload?kind=' + kind : '/api/resume/add', file, kind ? rsCardEl(kind) : $('#rsDeck .rs-ghost'));
      last = kind || res.kind;
      RS.states[last] = {};
      delete RSD.cards[last];
      await rsLoad(true);
    } catch (e) { toast(e.message || 'Не загрузилось'); }
    RSD.busy = false; rsDeckSync();
  }
  if (!last) return;
  const slot = RSD_SLOT[last];
  toast(slot ? `${slot.title} резюме ${kind ? 'заменено — нажмите, чтобы вернуть прежнее' : 'в работе'}` : 'Лист добавлен в веер', kind ? () => rsUndo(kind) : undefined);
}

async function rsDelete(key) {
  const slot = !!RSD_SLOT[key], name = slot ? '' : rsExtraName(key);
  if (!confirm(slot ? `Убрать «${rsMeta(key).title} резюме»? Отклики пойдут без него, сразу после можно вернуть.` : `Удалить файл «${name}»?`)) return;
  try {
    await rsApi('resume/' + encodeURIComponent(key), 'DELETE');
    delete RS.states[key]; delete RSD.cards[key]; RSD.open = '';
    await rsLoad(true);
    toast(slot ? 'Резюме убрано — нажмите, чтобы вернуть' : 'Файл удалён', slot ? () => rsUndo(key) : undefined);
  } catch (e) { toast(e.message); }
}

function rsPick(kind = '') { const inp = $('#rsInput'); inp.dataset.kind = kind; inp.multiple = !kind; inp.click(); }

// ── события ────────────────────────────────────────────────────────────
let rsDragTimer = 0;
const rsDragHasFiles = e => cur === 'resume' && !!RS.data && [...(e.dataTransfer?.types || [])].includes('Files');
/* Замена — только если лист уже вытянут и файл бросают прямо на него. */
const rsReplaceTarget = e => RSD_SLOT[RSD.open] && e.target.closest?.('.rs-card')?.dataset.key === RSD.open ? RSD.open : '';
function rsDragEnd() {
  clearTimeout(rsDragTimer); RSD.drag = false;
  $('#rsDeck')?.classList.remove('is-drag'); rsCardEl(RSD.open)?.classList.remove('near');
  rsDeckSync();
}
document.addEventListener('dragover', e => {
  if (!rsDragHasFiles(e)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  clearTimeout(rsDragTimer); rsDragTimer = setTimeout(rsDragEnd, 300);
  const target = rsReplaceTarget(e);
  rsCardEl(RSD.open)?.classList.toggle('near', !!target);
  if (RSD.split) { if (RSD.split.busy) return; RSD.split = null; rsDeckSync(); }
  // вытянутый RU/EN ждёт файл на замену; запасной лист заменить нельзя — убираем в веер
  if (RSD.open && !RSD_SLOT[RSD.open]) rsOpen('');
  if (!RSD.drag) { RSD.drag = true; $('#rsDeck').classList.add('is-drag'); rsDeckSync(); }
});
document.addEventListener('drop', e => {
  if (!rsDragHasFiles(e)) return;
  e.preventDefault();
  const kind = rsReplaceTarget(e), files = e.dataTransfer.files;
  rsDragEnd(); rsUpload(files, kind);
});
document.addEventListener('change', e => {
  if (e.target.id !== 'rsInput') return;
  const files = [...e.target.files]; e.target.value = '';
  rsUpload(files, e.target.dataset.kind);
});
document.addEventListener('click', e => {
  if (cur !== 'resume' || !e.target.closest) return;
  const card = e.target.closest('#rsDeck .rs-card');
  if (card?.dataset.key === 'ghost') { if (!RSD.busy) rsPick(); return; }
  if (card) { if (!String(getSelection())) rsOpen(card.dataset.key === RSD.open ? '' : card.dataset.key); return; }
  if ((RSD.open || RSD.split) && e.target.closest('#rsDeck')) rsOpen('');
});
document.addEventListener('keydown', e => {
  if (cur !== 'resume' || stack.length) return;
  if (e.key === 'Escape' && (RSD.open || RSD.split)) return rsOpen('');
  const card = e.target.closest?.('#rsDeck .rs-card'); if (!card) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); }
  const step = { ArrowLeft: 'previousElementSibling', ArrowRight: 'nextElementSibling' }[e.key];
  if (step && card[step]) { e.preventDefault(); card[step].focus(); if (RSD.open && card[step].dataset.key !== 'ghost') rsOpen(card[step].dataset.key); }
});
addEventListener('resize', () => { if (cur === 'resume') rsLayout(); });
