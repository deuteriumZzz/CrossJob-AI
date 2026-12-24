/* Подсказки со списком по наведению. */

import { esc } from './common.js';
import { AG, NAV_GO, NAV_SAY, art, runBtn } from './agent-branches.js';

export const POP = { key: '', pinned: false, anchor: null };

function popEl() {
  let p = document.getElementById('nagPop');
  if (!p) { p = document.createElement('div'); p.id = 'nagPop'; p.className = 'nag-pop'; p.setAttribute('role', 'dialog'); document.body.append(p); }
  return p;
}

export function fillPop() {
  const b = AG.branches.find(x => x.key === POP.key), p = popEl();
  if (!b) return hidePop();
  const sig = b.key + b.state + b.run + POP.pinned;
  if (p.dataset.sig !== sig) {
    p.dataset.sig = sig;
    p.className = 'nag-pop is-in' + (POP.pinned ? ' is-pinned' : '');
    p.setAttribute('aria-label', b.label);
    p.innerHTML = '<span class="nag big n-' + b.key + ' s-' + b.state + '">' + art(b.key) + '</span><span class="nag-pop-t"><b></b><small></small><em class="s-' + b.state + '"></em></span>' +
      (POP.pinned ? '<span class="nag-pop-acts">' + runBtn(b) + '<button type="button" class="ah-btn" data-nag-go>' + esc(NAV_GO[b.key][0]) + '</button><button type="button" class="ah-btn ghost" data-ah-journal>Журнал</button></span>' : '');
  }
  p.querySelector('.nag-pop-t b').textContent = b.label;
  p.querySelector('.nag-pop-t small').textContent = b.text;
  p.querySelector('.nag-pop-t em').textContent = NAV_SAY[b.state];
  const r = POP.anchor.getBoundingClientRect(), side = document.getElementById('tabs').getBoundingClientRect();
  p.style.left = side.right + 10 + 'px';
  p.style.top = Math.max(8, Math.min(innerHeight - p.offsetHeight - 8, r.top + r.height / 2 - p.offsetHeight / 2)) + 'px';
}

function showPop(n, pinned) { POP.key = n.dataset.nag; POP.pinned = pinned; POP.anchor = n; fillPop(); }
function hidePop() { POP.key = ''; POP.pinned = false; const p = document.getElementById('nagPop'); if (p) { p.className = 'nag-pop'; p.dataset.sig = ''; } }
document.addEventListener('pointerover', e => { const n = e.target.closest && e.target.closest('#tabs .nag'); if (n && !POP.pinned) showPop(n, false); });
document.addEventListener('pointerout', e => { const n = e.target.closest && e.target.closest('#tabs .nag'); if (n && !POP.pinned && !(e.relatedTarget && n.contains(e.relatedTarget))) hidePop(); });
document.addEventListener('focusin', e => { const n = e.target.closest && e.target.closest('#tabs .nag'); if (n && !POP.pinned) showPop(n, false); });
document.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('#tabs .nag') && !POP.pinned) hidePop(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && POP.key) hidePop(); });

document.addEventListener('click', e => {
  const t = e.target; if (!t || !t.closest) return;
  const n = t.closest('#tabs .nag');
  if (n) {
    e.stopPropagation();
    if (POP.pinned && POP.key === n.dataset.nag) hidePop(); else showPop(n, true);
    return;
  }
  if (t.closest('[data-nag-go]')) { e.stopPropagation(); const go = NAV_GO[POP.key]; hidePop(); if (go) go[1](); return; }
  if (t.closest('#nagPop [data-ah-journal]')) { setTimeout(hidePop); return; }
  if (POP.pinned && !t.closest('#nagPop')) hidePop();
}, true);
