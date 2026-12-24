'use strict';
/* Действия кнопок, формы и общие обработчики. */

const ACT = {
  toast: b => toast(b.dataset.msg),
  whynot: openWhy, stories: openStories, skips: () => skippedSheet(), queries: () => openQueries(),
  filter: () => { show('set'); window.CJSettingsHub?.openSection('filters'); },
  'q-del': b => { D.queries.splice(+b.dataset.i, 1); renderQ(); saved(); },
  'st-go': b => storyStep(+b.dataset.d),
  'ob-next': () => obGo(1), 'ob-back': () => obBack(),
  'ob-finish': async () => { closeAll(); agentStore(); show('home'); await wait(300); agentStart(); },
};
/* ---------- формы ---------- */
const FORMS = {
  why: f => whyCheck(f.u.value.trim()),
  qadd: f => { addQuery(f.q.value); f.reset(); saved(); },
  'ob-phone': f => { OB.phone = f.p.value; hhSend('login', { username: '+7' + OB.phone.replace(/\D/g, '') }); },
  'ob-captcha': f => { if (f.c.value.trim().length < 4) { shake(f.c); return; } hhSend('answer', { value: f.c.value.trim() }); },
  'ob-qadd': f => { const q = f.q.value.trim(); if (!q) return; addQuery(q); $('#obq').append(el(`<span class="chip static">${esc(q)}</span>`)); f.reset(); },
};

/* ---------- общие обработчики ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-act]');
  if (!b || b.disabled) return;
  if (b.hasAttribute('data-close')) return close();
  if (b.dataset.tab) return show(b.dataset.tab);
  if (b.dataset.act) return ACT[b.dataset.act]?.(b, e);
  if (b.dataset.src) return switchSrc(b.dataset.src);
  if (b.classList.contains('tg')) { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', v); ST[b.dataset.k] = v; return changed(b.dataset.k); }
  const segEl = b.parentElement?.classList.contains('seg') ? b.parentElement : null;
  if (segEl) {
    const k = segEl.dataset.k, v = b.dataset.v, btns = $$('button', segEl);
    btns.forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    segEl.style.setProperty('--i', btns.indexOf(b)); ST[k] = v;
    const scope = segEl.closest('.card,.sheet') || document;
    $$(`[data-pane^="${k}:"]`, scope).forEach(p => { const on = p.dataset.pane === `${k}:${v}`; p.hidden = !on; if (on) restart(p, 'in'); });
    return changed(k);
  }
  const box = b.closest('.chips[data-k]');
  if (box && b.classList.contains('chip')) {
    const k = box.dataset.k, v = b.dataset.v, multi = box.hasAttribute('data-multi');
    if (multi) {
      let a = (ST[k] || []).filter(x => x !== 'any');
      a = k === 'fmt' && v === 'any' ? ['any'] : a.includes(v) ? a.filter(x => x !== v) : [...a, v];
      ST[k] = a;
    } else ST[k] = v;
    $$('.chip', box).forEach(c => { const on = multi ? ST[k].includes(c.dataset.v) : ST[k] === c.dataset.v; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    restart(b, 'pop'); return changed(k);
  }
  const rg = b.closest('.radios[data-k]');
  if (rg && b.classList.contains('rc')) {
    ST[rg.dataset.k] = b.dataset.v;
    $$('.rc', rg).forEach(r => { r.classList.toggle('on', r === b); r.setAttribute('aria-checked', r === b); });
    restart($('.rd', b), 'pop'); return changed(rg.dataset.k);
  }
});
document.addEventListener('submit', e => { e.preventDefault(); FORMS[e.target.dataset.form]?.(e.target); });
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k;
  if (!k) return;
  ST[k] = k === 'min_salary' ? t.value.replace(/\D/g, '') : t.value;
  if (k === 'min_salary') t.value = ST[k] ? num(ST[k]) : '';
  clearTimeout(t._sv); t._sv = setTimeout(saved, 600);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') close();
});
