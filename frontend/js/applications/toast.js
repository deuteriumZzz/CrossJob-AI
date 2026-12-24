/* Уведомления экрана. */

export function toast(msg) {
  if (typeof window.toast === 'function') { try { window.toast(msg); return; } catch (e) { /* ignore */ } }
  const t = document.createElement('div');
  t.className = 'ah-toast';
  t.textContent = msg;
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); }, 2200);
}

export function toastAct(msg, act) {
  if (typeof window.toast === 'function') { try { window.toast(msg, act); return; } catch (e) { /* ignore */ } }
  toast(msg);
}
