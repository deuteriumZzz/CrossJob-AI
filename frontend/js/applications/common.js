/* Состояние, значки, даты и числа экрана «Отклики». */

export const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SOURCE_LABEL = {
  headhunter: 'hh.ru', hh: 'hh.ru', habr_career: 'Хабр Карьера', habr: 'Хабр Карьера',
  linkedin: 'LinkedIn', avito: 'Авито', geekjob: 'GeekJob', getmatch: 'GetMatch',
  telegram: 'Telegram', direct: 'Напрямую', email_campaign: 'Рассылка', djinni: 'Djinni'
};

const OUTCOME = {
  sent: { cls: 'sent', label: 'ОТКЛИК', ru: 'Отправлен' },
  replied: { cls: 'replied', label: 'ОТВЕТ', ru: 'Ответили' },
  invitation: { cls: 'invitation', label: 'ПРИГЛАШЕНИЕ', ru: 'Приглашение' },
  test: { cls: 'test', label: 'ТЕСТ', ru: 'Тестовое' },
  offer: { cls: 'offer', label: 'ОФФЕР', ru: 'Оффер' },
  rejected: { cls: 'rejected', label: 'ОТКАЗ', ru: 'Отказ' },
  skipped: { cls: 'skipped', label: 'ОТСЕЯНО', ru: 'Отсеяно ИИ' }
};

export const PERIODS = [['week', 'Неделя', 7], ['month', 'Месяц', 30], ['all', 'Всё время', 0]];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const POLL_MS = 45000;

export const AH = {
  live: false,
  error: '',
  data: null,
  feed: 400,
  loading: false,
  openEntry: null,
};

export function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function $$(s, r) { return Array.from((r || document).querySelectorAll(s)); }
export function num(n) { return Number(n || 0).toLocaleString('ru-RU'); }
export function plural(n, a, b, c) { const m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); }

export function brand(key, size) {
  if (window.CJBrandIcon) {
    const img = window.CJBrandIcon(key, size || 18);
    if (img) return img;
  }
  return '';
}

export function sourceLabel(id) {
  if (SOURCE_LABEL[id]) return SOURCE_LABEL[id];
  const row = AH.data && (AH.data.sources || []).find(s => s.id === id);
  return row ? row.label : id;
}

export function icon(name, size) {
  const paths = {
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    cog: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    paper: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h4"/><path d="M3 7v13h3M21 7v13h-3"/>',
    play: '<path d="M8 5v14l11-7z"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    chat: '<path d="M20 11.5a7.5 7.5 0 0 1-10.9 6.6L4.6 19.5l1.5-3.8A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8.5 10.5h7m-7 3h4.5"/>',
    send: '<path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="m10 13 4.5-4.5"/>',
    reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 7 7v4"/>',
    inv: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
    reject: '<circle cx="12" cy="12" r="8.5"/><path d="m6.5 17.5 11-11"/>',
    cut: '<path d="M4.5 5.5h15l-5.7 6.7v5.5l-3.6 1.5v-7zM18 15.5h3"/>',
    offer: '<rect x="4" y="7" width="16" height="12.5" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12.5h16M11 12v2.5h2V12"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
    arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    up: '<path d="M7 17 17 7M9 7h8v8"/>',
    down: '<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    layers: '<path d="m12 4 8.5 4.5L12 13 3.5 8.5z"/><path d="m4 13 8 4.3 8-4.3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h10"/><circle cx="19" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
    inbox: '<path d="M4 13.5h4.5l1.5 2h4l1.5-2H20"/><path d="M5.5 5h13L20 13.5v4A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5v-4Z"/>'
  };
  return '<svg class="ah-svg" width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.list) + '</svg>';
}

export function outcomeOf(entry) {
  const key = OUTCOME[entry.outcome] ? entry.outcome : 'sent';
  return { key: key, cls: OUTCOME[key].cls, label: entry.outcome_label || OUTCOME[key].label, ru: OUTCOME[key].ru };
}

// C3: журнал хранит оценку ИИ 0–10 — показываем «7/10», а не «7%»
export function scoreText(v) { return esc(String(Math.round(Number(v) * 10) / 10)) + '/10'; }

function localDateKey(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

export function fmtDate(iso, withTime) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const today = new Date();
  const key = localDateKey(d), todayKey = localDateKey(today);
  const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  let dayLabel;
  if (key === todayKey) dayLabel = 'Сегодня';
  else if (key === localDateKey(yest)) dayLabel = 'Вчера';
  else dayLabel = d.getDate() + ' ' + MONTHS_GEN[d.getMonth()];
  if (!withTime) return dayLabel;
  return dayLabel + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

export function fmtSalary(raw) {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'number') return num(raw) + ' ₽';
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d+$/.test(s)) return num(Number(s)) + ' ₽';
  return s;
}
