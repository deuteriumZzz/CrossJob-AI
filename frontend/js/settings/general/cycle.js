/* Общие настройки: отклики 24/7. */

import { PLATFORM_LABEL } from '../constants.js';
import { shIcon } from '../icons.js';
import { HUB } from '../state.js';
import { brandIcon, fmtNext, h } from '../helpers.js';

export function activeCycleSources() {
  const src = HUB.snap.sources || {};
  const hhOn = !!(HUB.snap.hh && HUB.snap.hh.schedule && HUB.snap.hh.schedule.apply);
  const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
  return ids.filter(id => (id === 'headhunter' ? hhOn : !!(src[id] && src[id].schedule_enabled)));
}

/* Орбита: цветные — ходят в круге (номер — очередь), с жёлтым — включены,
   но нужен вход, бледные — выключены. Запуск — кнопкой «Отклики 24/7» в меню. */
export function cycleVisualHtml() {
  const st = HUB.status || {};
  const running = !!st.daemon_running;
  const now = running && st.now && st.now.source;
  const next = running && st.cycle_next && st.cycle_next.source;
  const ids = ['headhunter', 'habr_career', 'linkedin', 'avito', 'geekjob', 'getmatch'];
  const ring = activeCycleSources();
  const lost = ring.filter(id => !sourceState(id).connected);
  const orbit = ids.map((id, i) => {
    const active = ring.includes(id);
    const angle = (i / ids.length) * Math.PI * 2 - Math.PI / 2;
    const x = 50 + Math.cos(angle) * 43, y = 50 + Math.sin(angle) * 43;
    const word = !active ? 'выключена' : id === now ? 'ходит сейчас' : lost.includes(id) ? 'нужен вход' : 'в круге';
    return '<span class="sh-orbit-node' + (active ? ' on' : '') + (lost.includes(id) ? ' lost' : '') + (id === now ? ' now' : '') + '" title="' + h(PLATFORM_LABEL[id]) + ': ' + word + '" style="--x:' + x.toFixed(1) + '%;--y:' + y.toFixed(1) + '%;--i:' + i + '">' + brandIcon(id, 17) + (active ? '<b class="sh-orbit-n">' + (ring.indexOf(id) + 1) + '</b>' : '') + '</span>';
  }).join('');
  const line = !running ? 'запуск кнопкой «Отклики 24/7» в меню'
    : ring.includes(now) ? 'сейчас ' + PLATFORM_LABEL[now] + (next ? ', дальше ' + PLATFORM_LABEL[next] : '')
      : next ? 'дальше ' + PLATFORM_LABEL[next] : 'ходы идут по кругу';
  return '<div class="sh-cycle is-on' + (running ? ' is-running' : '') + '">' +
    '<div class="sh-orbit-ring"></div><div class="sh-orbit-ring r2"></div>' + orbit +
    '<div class="sh-orbit-core">' + shIcon('loop', 24) + '<span>24/7</span></div></div>' +
    '<div class="sh-cycle-stats"><span><b>' + ring.length + '</b> из 6 площадок в круге</span><span>' + h(line) + '</span></div>' +
    (lost.length ? '<div class="sh-cycle-lost">Нужен вход: ' + h(lost.map(id => PLATFORM_LABEL[id]).join(', ')) + '</div>' : '');
}

export function cycleBody() {
  return '<div class="sh-cycle-visual">' + cycleVisualHtml() + '</div>';
}

/* Состояние площадки для таблицы распределения и шапки вкладки. */
export function sourceState(id) {
  const isHH = id === 'headhunter';
  const st = HUB.status || {};
  const stRow = (st.sources || []).find(s => s.name === id) || {};
  const src = HUB.snap.sources[id] || {};
  const continuous = !!HUB.snap.limits.continuous_cycle_enabled;
  const enabled = isHH ? !!HUB.snap.hh.schedule.apply : !!src.schedule_enabled;
  const limit = isHH ? Number(HUB.snap.hh.schedule.per_day) || 30 : (Number(stRow.daily_limit) || Number(src.effective_daily_limit) || 15);
  const applied = isHH ? Number(HUB.snap.hh.today.sent) || 0 : (Number(stRow.applied_today ?? src.applied_today) || 0);
  const override = !isHH && !!(stRow.daily_limit_override ?? src.daily_limit_override);
  const connected = isHH ? !!HUB.snap.hh.connected : !!(HUB.snap.auth || {})[id];
  let stateWord = 'выключена', stateKind = '';
  if (!connected) { stateWord = 'не подключена'; stateKind = enabled ? 'warn' : ''; }
  else if (enabled) {
    const raw = isHH ? 'ok' : stRow.status;
    if (raw === 'ok') { stateWord = 'работает'; stateKind = 'ok'; }
    else if (raw === 'error' && (stRow.last_error || {}).kind === 'wait') {
      const until = new Date(stRow.last_error.until), wait = until > new Date();
      stateWord = wait ? 'пауза до ' + until.toTimeString().slice(0, 5) : 'ждёт хода'; stateKind = wait ? 'warn' : 'ok';
    }
    else if (raw === 'error') { stateWord = 'ошибка'; stateKind = 'err'; }
    else if (raw === 'blocked' || stRow.paused) { stateWord = 'пауза'; stateKind = 'warn'; }
    else { stateWord = 'ещё не запускалась'; }
    if (!isHH && !src.auto_apply && stateKind !== 'err' && stateKind !== 'warn') stateWord = 'только ищет';
  }
  let nextText = '—';
  if (enabled && connected) nextText = !st.daemon_running ? 'после запуска' : continuous ? 'по кругу 24/7' : isHH ? 'по календарю HH' : stRow.next_run ? fmtNext(stRow.next_run) : 'скоро';
  return {
    isHH, connected, enabled, limit, applied, override, continuous, stateWord, stateKind, nextText,
    overrideVal: override ? (src.daily_application_limit ?? limit) : '',
    togglePath: isHH ? 'hh.schedule.apply' : 'sources.' + id + '.schedule_enabled',
    waiting: stateKind === 'warn' && (stRow.last_error || {}).kind === 'wait',
    errTitle: stRow.last_error && (stRow.last_error.summary || stRow.last_error) || '',
    usedPct: limit ? Math.min(100, Math.round(applied / limit * 100)) : 0
  };
}
