/* Значки настроек. */

const SH_ICONS = {
  user: '<circle class="sh-duo" cx="12" cy="8.5" r="3.8"/><path d="M4.8 20c.9-3.7 3.7-5.6 7.2-5.6s6.3 1.9 7.2 5.6"/>',
  ai: '<path class="sh-duo" d="M10.8 3.4 12.5 8l4.6 1.7-4.6 1.7-1.7 4.6L9.1 11.4 4.5 9.7 9.1 8Z"/><circle cx="18.3" cy="17" r="1.6"/><circle cx="5.7" cy="18" r="1.4"/><path d="M14.3 14.7 16.8 16M8.8 16.4 6.9 17.4"/>',
  key: '<circle class="sh-duo" cx="8" cy="8.2" r="4.1"/><path d="m11.1 11.3 8.4 8.4m-3.2-3.2 2.4-2.4m-4.3.1 2.1-2.1"/>',
  shield: '<path class="sh-duo" d="M12 3.2 19 5.8v5.4c0 4.4-2.9 7.8-7 9.6-4.1-1.8-7-5.2-7-9.6V5.8Z"/><path d="m8.8 12 2.2 2.2 4.4-4.6"/>',
  tag: '<path class="sh-duo" d="M4 5.4V11l8.2 8.2a1.8 1.8 0 0 0 2.6 0l4.4-4.4a1.8 1.8 0 0 0 0-2.6L11 4H5.4A1.4 1.4 0 0 0 4 5.4Z"/><circle cx="7.6" cy="7.6" r="1.2"/><path d="m15.6 11.4-4.4 4.4"/>',
  wallet: '<rect class="sh-duo" x="3.2" y="6" width="17.6" height="13" rx="3"/><path d="M3.5 9.8h17M15.6 12.4h5.2v3.2h-5.2a1.6 1.6 0 0 1 0-3.2Z"/>',
  geo: '<path class="sh-duo" d="M12 21s6.2-5.7 6.2-10.6A6.2 6.2 0 0 0 5.8 10.4C5.8 15.3 12 21 12 21Z"/><circle cx="12" cy="10.4" r="2.3"/><path d="M4 6.2c3.2-3.5 11.6-3.5 15.8.2"/>',
  briefcase: '<rect class="sh-duo" x="3.2" y="7.2" width="17.6" height="12.6" rx="2.8"/><path d="M9 7.2V5.6a1.8 1.8 0 0 1 1.8-1.8h2.4A1.8 1.8 0 0 1 15 5.6v1.6M3.5 12.2h17m-8.5 0V15"/>',
  resume: '<rect class="sh-duo" x="4" y="3.2" width="16" height="17.6" rx="2.6"/><path d="M8 8.2h8M8 12h8M8 15.8h5"/>',
  calendar: '<rect class="sh-duo" x="3.5" y="4.6" width="17" height="15.9" rx="2.8"/><path d="M7.5 2.8v3.4M16.5 2.8v3.4M3.8 9.2h16.4M8 13l1.5 1.5L8 16M12.5 13v4m0-4-1.6 1.6m1.6-1.6L14 14.6"/>',
  stop: '<path class="sh-duo" d="M3.2 5.2h17.6l-6.8 7.5v5.5l-4 1.9v-7.4Z"/><path d="m15.7 12.7 4.1 4.1m0-4.1-4.1 4.1"/>',
  letter: '<path class="sh-duo" d="M20.2 3.8c-6.6.5-11.8 2.5-14 6.6-1.7 3.2-.7 6.6 1.7 8.5 2.5-2.3 4.2-4.8 5.2-7.2 1.2 2.5.5 5.7-2 9 3.5.3 6.8-1.7 8-5.2 1.4-4.1 1.2-8.5 1.1-11.7Z"/><path d="M4.6 20.4c2.2-3.4 5.8-7.4 9.2-10.4"/>',
  bolt: '<circle class="sh-duo" cx="12" cy="12" r="8.8"/><path d="m12.9 6.3-3.8 6.3h3.1l-.8 5.1 4.2-6.5h-3.2Z"/>',
  speedometer: '<path class="sh-duo" d="M4.2 17.2a8.8 8.8 0 1 1 15.6 0Z"/><path d="M4.2 17.2a8.8 8.8 0 1 1 15.6 0M12 13.5l3.8-3.8"/><circle cx="12" cy="13.5" r="1.3" fill="currentColor" stroke="none"/>',
  channels: '<path class="sh-duo" d="M4 10.2v3.6c0 1 .8 1.8 1.8 1.8H8l2.4 4.4c.4.7 1.5.5 1.6-.3l.4-3.8 7.2 2.3c.8.2 1.6-.4 1.6-1.2V6c0-.8-.8-1.4-1.6-1.2L8 9H5.8C4.8 9 4 9.7 4 10.2Z"/><path d="M7.8 9.3v6m11.7-5.4h1.2m-1.8 3.2h1.5"/>',
  code: '<path class="sh-duo" d="M8.2 8.2 4.5 12l3.7 3.8M15.8 8.2 19.5 12l-3.7 3.8"/><path d="M13.6 5.5l-3.2 13"/>',
  braces: '<path class="sh-duo" d="M9.6 4.6c-2.3 0-3.2 1.1-3.2 3.2v1.8c0 1.4-.7 2.2-2.1 2.4 1.4.2 2.1 1 2.1 2.4v1.8c0 2.1.9 3.2 3.2 3.2h1.6v-2H9.6c-.7 0-1-.5-1-1.2v-1.8c0-1.3-.5-2.2-1.6-2.6 1.1-.4 1.6-1.3 1.6-2.6V7.8c0-.7.3-1.2 1-1.2h1.6v-2Zm4.8 0v2h1.6c.7 0 1 .5 1 1.2v1.8c0 1.3.5 2.2 1.6 2.6-1.1.4-1.6 1.3-1.6 2.6v1.8c0 .7-.3 1.2-1 1.2h-1.6v2h1.6c2.3 0 3.2-1.1 3.2-3.2v-1.8c0-1.4.7-2.2 2.1-2.4-1.4-.2-2.1-1-2.1-2.4V7.8c0-2.1-.9-3.2-3.2-3.2Z"/>',
  sliders: '<path class="sh-duo" d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="2" fill="var(--sh-card,#13151B)"/><circle cx="15" cy="12" r="2" fill="var(--sh-card,#13151B)"/><circle cx="10" cy="17" r="2" fill="var(--sh-card,#13151B)"/>',
  filter: '<path class="sh-duo" d="M3.8 5h16.4l-6.2 7v5.2l-4 1.8V12Z"/>',
  chat: '<path class="sh-duo" d="M20 11.5a7.5 7.5 0 0 1-10.9 6.6L4.6 19.5l1.5-3.8A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8.5 10.5h7m-7 3h4.5"/>',
  layers: '<path class="sh-duo" d="m12 3.5 8.5 4.4L12 12.3 3.5 7.9Z"/><path d="m4.5 11.5 7.5 3.9 7.5-3.9M4.5 15.5l7.5 3.9 7.5-3.9"/>',
  clock: '<circle class="sh-duo" cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.1 1.8"/>',
  loop: '<path class="sh-duo" d="M17.5 4.5 21 8l-3.5 3.5"/><path d="M3 11V9.5A2.5 2.5 0 0 1 5.5 7H21M6.5 19.5 3 16l3.5-3.5"/><path d="M21 13v1.5a2.5 2.5 0 0 1-2.5 2.5H3"/>',
  save: '<path class="sh-duo" d="M5 4.5h11.5L19.5 8v11.5H5Z"/><path d="M8 4.5v5h7v-5M8 19.5v-6h8v6"/>',
  trash: '<path class="sh-duo" d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path class="sh-duo" d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  monitor: '<rect class="sh-duo" x="3" y="4.5" width="18" height="12" rx="2.4"/><path d="M8 20h8M12 16.5V20"/>',
  check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>'
};

const SH_UI = {
  search: '<circle cx="11" cy="11" r="6.4"/><path d="m20 20-4.3-4.3"/>',
  chev: '<path d="m7 9.5 5 5 5-5"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>',
  copy: '<rect x="8" y="8" width="11" height="11" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  save: '<path d="M5 12.5 9.5 17 19 7.5"/>',
  trash: '<path d="M5 7h14M9.5 7V5h5v2M7.5 7l.9 12h7.2l.9-12"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
  send: '<path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="m10 13 4.5-4.5"/>',
  logout: '<path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10"/><path d="m15 8 4 4-4 4M19 12H9"/>'
};

export function shIcon(name, size, cls) {
  const s = size || 20;
  return '<svg class="sh-svg ' + (cls || '') + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (SH_ICONS[name] || SH_ICONS.sliders) + '</svg>';
}

export function shUI(name, size) {
  const s = size || 16;
  return '<svg class="sh-svg" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (SH_UI[name] || '') + '</svg>';
}
