'use strict';
/* Слои: шторки, страницы, уведомления. */

const stack = [];
function open(html, o = {}) {
  const kind = o.kind || 'sheet';
  const ov = el(`<div class="ov k-${kind} ${o.cls || ''}"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(o.label || '')}">${kind === 'sheet' ? '<div class="grip" aria-hidden="true"></div>' : ''}${html}</div></div>`);
  $('#layer').append(ov);
  const item = { ov, kind, onClose: o.onClose, from: document.activeElement };
  stack.push(item); syncInert();
  ov.firstElementChild.tabIndex = -1; ov.firstElementChild.focus({ preventScroll: true });
  ov.addEventListener('pointerdown', e => { item.down = e.target === ov; });
  ov.addEventListener('click', e => { if (e.target === ov && item.down) close(); item.down = false; });
  if (kind === 'sheet') dragToClose(ov);
  setTimeout(() => $('[autofocus]', ov)?.focus({ preventScroll: true }), 320);
  return ov.firstElementChild;
}
function close() {
  const top = stack.pop(); if (!top) return;
  top.ov.classList.add('out'); top.onClose?.(); syncInert();
  if (top.from?.isConnected) top.from.focus({ preventScroll: true });
  setTimeout(() => top.ov.remove(), REDUCE ? 0 : 260);
}
// под открытым слоем Tab не ходит; левое меню остаётся рабочим, пока открыта боковая панель
function syncInert() {
  $('main').inert = !!stack.length;
  $('#tabs').inert = stack.some(s => s.kind === 'sheet') && !DESK.matches;
  stack.forEach((s, i) => { s.ov.inert = i < stack.length - 1; });
}
function closeAll() { while (stack.length) close(); }
const headHtml = (title, o = {}) => `<div class="sh-head">${o.icon || ''}<div class="grow"><h3>${title}</h3>${o.sub ? `<div class="sub">${o.sub}</div>` : ''}</div>${o.right || ''}<button type="button" class="sq" data-close aria-label="Закрыть">${ic('x', 18)}</button></div>`;
function sheet(title, body, o = {}) {
  return open(headHtml(title, o) + `<div class="sh-body">${body}</div>${o.foot ? `<div class="sh-foot">${o.foot}</div>` : ''}`, { ...o, label: title });
}
// шторку можно стянуть вниз за ручку или шапку
function dragToClose(ov) {
  const sh = ov.firstElementChild; let y0 = null, dy = 0;
  sh.addEventListener('pointerdown', e => {
    if (DESK.matches || !e.target.closest('.grip,.sh-head') || e.target.closest('button')) return;
    y0 = e.clientY; dy = 0; sh.setPointerCapture(e.pointerId); sh.classList.add('drag');
  });
  sh.addEventListener('pointermove', e => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); sh.style.transform = `translateY(${dy}px)`; });
  const end = () => { if (y0 === null) return; y0 = null; sh.classList.remove('drag'); if (dy > 110) close(); else sh.style.transform = ''; };
  sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
}
function toast(msg, act) {
  if (!act && window.crewFix?.(msg)) return; // сбой системы — выйдет Механик
  const t = el(act ? `<button type="button" class="toast tap">${esc(msg)}</button>` : `<div class="toast">${esc(msg)}</div>`);
  if (act) t.addEventListener('click', () => { act(); t.remove(); });
  $('#toasts').append(t);
  const hide = () => {
    if (t.matches(':hover,:focus')) return setTimeout(hide, 1500);
    t.classList.add('out'); setTimeout(() => t.remove(), 320);
  };
  setTimeout(hide, act ? 8000 : Math.max(2600, String(msg).length * 70)); // длинное сообщение висит дольше
}
function shake(e) { restart(e, 'shake'); }
