/* Мелкие помощники: разметка, числа, даты, уведомления. */

import { shIcon } from './icons.js';
import { HUB } from './state.js';

export function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }

export function h(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function q(sel, scope) { return (scope || document).querySelector(sel); }
export function qa(sel, scope) { return Array.from((scope || document).querySelectorAll(sel)); }
// «watch.…» в разметке — это блок telegram_watch в данных сервера.
const pathParts = path => String(path).replace(/^watch\./, 'telegram_watch.').split('.');
export function getPath(obj, path) { return pathParts(path).reduce((o, k) => (o == null ? undefined : o[k]), obj); }

export function setPath(obj, path, value) {
  const parts = pathParts(path);
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
}

export function shNum(n) { return Number(n || 0).toLocaleString('ru-RU'); }
export function pct(value, min, max) { return Math.max(0, Math.min(100, ((Number(value) - min) / (max - min)) * 100)); }
export function curSym(cur) { return cur === 'USD' ? '$' : cur === 'EUR' ? '€' : '₽'; }

const dayMonth = d => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

export function fmtShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const diff = (d.getTime() - Date.now()) / 60000;
  if (Math.abs(diff) < 1) return 'сейчас';
  if (diff > 0) {
    if (diff < 60) return 'через ' + Math.round(diff) + ' мин';
    if (diff < 1440) return 'через ' + Math.round(diff / 60) + ' ч';
    return dayMonth(d);
  }
  const past = -diff;
  if (past < 60) return Math.round(past) + ' мин назад';
  if (past < 2880) return Math.round(past / 60) + ' ч назад';
  return dayMonth(d);
}

// Ближайший ход: время уже прошло — очередь дойдёт, как только освободится.
export function fmtNext(iso) { return new Date(iso) > Date.now() ? fmtShort(iso) : 'скоро'; }

export function brandIcon(key, size) {
  if (window.CJBrandIcon) {
    const img = window.CJBrandIcon(key, size || 20);
    if (img) return img;
  }
  return shIcon(key === 'general' ? 'sliders' : 'layers', size || 18);
}

export function providerLogo(p, size) {
  return '<img src="' + p.logo + '" alt="" width="' + (size || 20) + '" height="' + (size || 20) + '" loading="lazy" decoding="async">';
}

export function toastHub(html, ms) {
  const setEl = document.getElementById('set');
  if (setEl && setEl.hidden && !document.body.classList.contains('sh-active') && !q('.sh-embed')) return;
  if (window.crewFix?.(html)) return;
  let t = q('#shToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'shToast';
    t.className = 'sh-toast';
    t.setAttribute('role', 'status');
    document.body.append(t);
  }
  t.innerHTML = html;
  t.classList.add('show');
  clearTimeout(HUB.ui.toastTimer);
  HUB.ui.toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2800);
}

export function restartClass(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
