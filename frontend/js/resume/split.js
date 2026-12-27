'use strict';
/* Из одного резюме — три: лист встаёт в кольцо, ИИ ищет смежные роли,
   заготовки выезжают по бокам и превращаются в готовые листы.
   RSD.split = { key, busy, text, sides: [левый, правый] }, side = { role, key, blank } */

const rsRoom = () => RSD.max - rsKeys().length;
const rsSideAt = i => i ? 1 : -1;

/* Место листа в тройке: −1 слева, 0 в центре, 1 справа, null — убран за край. */
function rsSplitSide(key) {
  if (key === RSD.split.key) return 0;
  const i = RSD.split.sides.findIndex(s => s.key === key || s.blank === key);
  return i < 0 ? null : rsSideAt(i);
}

function rsSplitPose(key, i, n, w, cw) {
  const side = rsSplitSide(key);
  if (side === null) return { x: (i < n / 2 ? -1 : 1) * w * .5, y: 120, r: i < n / 2 ? -18 : 18, s: .7, z: 0, off: true };
  const alone = !RSD.split.sides.length, step = Math.min(cw * .9, Math.max(0, (w - cw * .82) / 2));
  return { x: side * step, y: side ? 6 : -20, r: side * 2.5, s: alone ? .82 : side ? .8 : .84, z: side ? 10 : 20 };
}

function rsRing(on) {
  const deck = $('#rsDeck'); let ring = deck.querySelector('.rs-ring');
  if (on && !ring) {
    const dots = [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3; return `<circle class="dot" r="${i % 3 ? 2 : 3}" cx="${(100 + 90 * Math.cos(a)).toFixed(1)}" cy="${(100 + 90 * Math.sin(a)).toFixed(1)}"/>`; }).join('');
    ring = el(`<svg class="rs-ring" viewBox="0 0 200 200" aria-hidden="true"><circle class="halo" cx="100" cy="100" r="90"/><circle class="halo late" cx="100" cy="100" r="90"/><circle class="fill" cx="100" cy="100" r="90"/><g class="spin"><circle class="dash" cx="100" cy="100" r="90"/>${dots}</g></svg>`);
    deck.prepend(ring);
  } else if (!on && ring && !ring.classList.contains('burst')) {
    ring.classList.add('burst'); setTimeout(() => ring.remove(), REDUCE ? 0 : 600);
  }
}

function rsBlank(side) {
  const card = el(`<article class="rs-card rs-blank t-extra" aria-hidden="true"><div class="rs-lift"><div class="rs-sheet"><header><b>ИИ</b><span>${esc(side.role)}</span></header>
    <div class="rs-page"><div class="rs-who"><div><b data-dec>${esc(side.role)}</b></div></div><div class="rs-skel">${'<i></i>'.repeat(9)}</div></div><span class="rs-pill">${ic('spark', 13)} собираю лист</span></div></div></article>`);
  card.dataset.key = side.blank;
  card.dataset.tint = side.blank === 'blank:1' ? 1 : 0;
  card.style.transform = 'translate(0, -20px) scale(.8)'; // выезжает из-под исходного
  return card;
}

/* Приводит кольцо и заготовки к состоянию; возвращает заготовки для веера. */
function rsSplitSync() {
  const deck = $('#rsDeck'), split = RSD.split;
  rsRing(!!split?.busy);
  rsKeys().forEach(key => rsCardEl(key)?.classList.toggle('is-split', !!split?.busy && key === split.key));
  const need = (split?.sides || []).filter(s => s.blank);
  deck.querySelectorAll('.rs-blank').forEach(card => { if (!need.some(s => s.blank === card.dataset.key)) card.remove(); });
  return need.map(side => {
    let card = deck.querySelector(`.rs-blank[data-key="${side.blank}"]`);
    if (!card) { card = rsBlank(side); deck.append(card); void card.offsetWidth; rsDecode(card); }
    return card;
  });
}

function rsSplitBar() {
  const { busy, text, sides } = RSD.split;
  if (busy) return `<p class="rs-cap" role="status">${ic('spark', 15)} ${esc(text)}<i></i><i></i><i></i></p><small class="rs-cap-sub">Опыт, даты и цифры беру только из вашего листа. Обычно это минута.</small>`;
  return `<p class="rs-cap" role="status"><span class="ok">${ic('check', 16)}</span> ${sides.length > 1 ? 'Было одно, стало три' : 'Новая версия готова'}</p><small class="rs-cap-sub">Нажмите на лист, чтобы прочитать, скачать PDF или откликаться с ним.</small>`;
}

async function rsSplit(key) {
  if (RSD.split || RSD.busy || !RSD_SLOT[key] && !key.startsWith('extra:')) return;
  if (rsRoom() < 1) { toast('В веере уже шесть листов — уберите лишний'); return; }
  const S = RS.states[key] || (RS.states[key] = {}), split = { key, busy: true, text: 'Ищу смежные роли в вашем опыте', sides: [] };
  S.error = ''; S.review = false; RS.kind = key; RSD.open = ''; RSD.split = split;
  rsDeckSync(); rsSyncFire();
  $('#rsDeck').scrollIntoView({ block: 'nearest', behavior: REDUCE ? 'auto' : 'smooth' });
  let failed = '';
  try {
    const { roles } = await rsApi('resume/versions/roles', 'POST', { kind: key });
    split.sides = roles.map((r, i) => ({ role: r.role, blank: 'blank:' + i }));
    split.text = 'Собираю: ' + roles.map(r => r.role).join(' и ');
    rsDeckSync();
    await Promise.all(roles.map(async (r, i) => {
      const side = split.sides[i];
      try {
        const made = await rsApi('resume/versions', 'POST', { kind: key, role: r.role, focus: r.focus });
        side.key = made.kind;
        await rsLoad(true); // лист появится на месте своей заготовки
      } catch (e) { failed = e.message || 'ИИ не ответил'; }
      side.blank = '';
      const wait = split.sides.filter(s => s.blank);
      if (wait.length) split.text = 'Собираю: ' + wait.map(s => s.role).join(' и ');
      rsDeckSync();
    }));
  } catch (e) { failed = e.message || 'ИИ не ответил'; }
  split.busy = false;
  split.sides = split.sides.filter(s => s.key);
  if (!split.sides.length) { RSD.split = null; S.error = failed; RSD.open = key; } else if (failed) toast('Одна версия не собралась: ' + failed);
  rsDeckSync(); rsSyncFire();
}

function rsSaveFile(key) {
  const a = document.createElement('a');
  a.href = '/api/resume/file?kind=' + encodeURIComponent(key); a.download = rsFile(key).name || 'resume.pdf';
  document.body.append(a); a.click(); a.remove();
}

async function rsMakeMain(key) {
  try {
    const { kind } = await rsApi('resume/main', 'POST', { kind: key });
    const m = RSD_SLOT[kind] || RSD_SLOT.primary;
    RSD.cards = {}; RS.states = { primary: {}, linkedin: {} }; RSD.open = kind;
    await rsLoad(true); rsOpen(kind);
    toast(`Теперь главное — ${m.short} резюме: ${m.note.toLowerCase()}. Прежнее главное осталось запасным в веере`);
  } catch (e) { toast(e.message); }
}
