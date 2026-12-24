/* Состояние экрана настроек. */

import { GENERAL_SECTIONS, GENERAL_SECTION_KEY, TAB_KEY, TAB_LABEL } from './constants.js';

export const HUB = {
  snap: null,
  status: null,
  catalogs: { habr: [], geekjob: [], getmatch: [] },
  funnel: null,
  hhCounts: null,
  hhCountsBusy: false,
  queue: {},
  pending: new Set(),
  ui: {
    tab: localStorage.getItem(TAB_KEY) || 'general',
    generalSection: localStorage.getItem(GENERAL_SECTION_KEY) || 'ai',
    aiNet: null,
    paletteOpen: false,
    paletteSel: 0,
    drawer: null,
    drawerDraft: null,
    modal: null,
    modalDraft: null,
    login: null,
    lastFocus: null,
    saveState: 'saved',
    saving: 0,
    lastError: '',
    toastTimer: 0,
    gate: null,
    tabTimer: 0,
    refreshTimer: 0,
    refreshing: false
  },
  root: null,
  searchIndex: []
};

if (!TAB_LABEL[HUB.ui.tab]) HUB.ui.tab = 'general';
if (!GENERAL_SECTIONS.some(x => x.key === HUB.ui.generalSection)) HUB.ui.generalSection = 'ai';
