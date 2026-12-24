/* Действия кнопок по data-action. */

import { PLATFORM_LABEL } from './constants.js';
import { HUB } from './state.js';
import { h, q, qa, toastHub } from './helpers.js';
import { api } from './api.js';
import { execSave, flushSaves, queuePathSave, saveHHNow } from './saving.js';
import { loadHubData, refreshAll } from './loading.js';
import { PLATFORM_GATE_META, logoutPlatform } from './platform-gate.js';
import { addRule, setStrictness } from './general/search.js';
import { letterPreview } from './general/letters.js';
import { netAction } from './general/ai-drawer.js';
import { nearSet } from './nearby.js';
import { resumeDelete, resumeExtraDelete, resumeView } from './resumes.js';
import {
  applyCatalogDrawer, applyDrawer, closeOverlay, openConfirmModal, refreshDrawerBody,
  removeCatalogItem,
} from './drawers/index.js';
import { openTgLogin, refreshTgLoginBody } from './telegram-login.js';
import { SEARCH_INDEX } from './search-index.js';
import {
  refreshDistributionRows, renderContent, rerenderKeepScroll, setGeneralSection,
} from './render.js';
import { openPalette, openSearchResult } from './palette.js';
import { loadHhCounts } from './query-counts.js';

export async function handleAction(action, button, e) {
  if (action.startsWith('net-')) { netAction(action, button); return; }
  if (action === 'letter-preview') { letterPreview(button); return; }
  if (action === 'rule-add') { addRule(button.dataset.rule); return; }
  if (action === 'near-clear') { nearSet(null, null, 0, ''); return; }
  if (action === 'resume-pick') { q('[data-sh-drop-input]', button.closest('[data-sh-drop]')).click(); return; }
  if (action === 'resume-view') { resumeView(button.dataset.kind); return; }
  if (action === 'resume-delete') { resumeDelete(button.dataset.kind); return; }
  if (action === 'resume-extra-delete') { resumeExtraDelete(button); return; }
  if (action === 'goto-general-filters') { openSearchResult(SEARCH_INDEX.findIndex(x => x.anchor === 'card-selection')); return; }
  if (action === 'goto-resume') { openSearchResult(SEARCH_INDEX.findIndex(x => x.anchor === 'card-resume')); return; }
  if (action === 'strict-preset') { setStrictness(Number(button.dataset.v), true); return; }
  if (action === 'toggle-total-limit') {
    const l = HUB.snap.limits;
    const on = !l.total_daily_application_limit;
    l.total_daily_application_limit = on ? (Number(l.daily_application_limit) || 15) * 2 : null;
    renderContent(false);
    queuePathSave('limits.total_daily_application_limit', 0);
    await flushSaves().catch(() => {});
    return;
  }
  if (action === 'distribute') {
    const total = HUB.snap.limits.total_daily_application_limit;
    if (!total) { toastHub('Сначала включите общий дневной лимит'); return; }
    await flushSaves();
    button.disabled = true;
    try {
      const res = await api('/api/settings/limits/distribute', 'POST', {});
      const shares = (res && res.shares) || {};
      if (shares.headhunter) HUB.snap.hh.schedule.per_day = shares.headhunter;
      Object.keys(shares).forEach(id => {
        if (HUB.snap.sources[id]) {
          HUB.snap.sources[id].daily_limit_override = true;
          HUB.snap.sources[id].daily_application_limit = shares[id];
          HUB.snap.sources[id].effective_daily_limit = shares[id];
        }
      });
      HUB.status = await api('/api/status').catch(() => HUB.status);
      const text = Object.keys(shares).map(id => (PLATFORM_LABEL[id] || id) + ' — ' + shares[id]).join(' · ');
      toastHub('<b>Лимиты распределены</b> — ' + h(text));
      rerenderKeepScroll(false);
    } catch (err) {
      toastHub('<b>Не удалось распределить</b> — ' + h(err.message || ''));
    } finally { button.disabled = false; }
    return;
  }
  if (action === 'clear-source-limit') {
    const id = button.dataset.id;
    const src = HUB.snap.sources[id];
    if (src) { src.daily_limit_override = false; delete src.daily_application_limit; }
    refreshDistributionRows();
    try {
      await api('/api/settings', 'POST', { source: id, clear_daily_application_limit: true });
      HUB.status = await api('/api/status').catch(() => HUB.status);
      refreshDistributionRows();
      toastHub('<b>' + h(PLATFORM_LABEL[id]) + '</b> — снова общий лимит');
    } catch (err) { toastHub('<b>Не удалось сбросить лимит</b> — ' + h(err.message || '')); }
    return;
  }
  if (action === 'refresh') {
    button.classList.add('is-spinning');
    await refreshAll(true);
    button.classList.remove('is-spinning');
    return;
  }
  if (action === 'general-section') { setGeneralSection(button.dataset.shSection || '', {}); return; }
  if (action === 'retry-load') { HUB.ui.loadError = ''; renderContent(false); loadHubData(true).then(() => renderContent(true)); return; }
  if (action === 'open-search') { openPalette(); return; }
  if (action === 'close-overlay') { closeOverlay(); return; }
  if (action === 'apply-drawer') { applyDrawer(); return; }
  if (action === 'apply-catalog') { applyCatalogDrawer(); return; }
  if (action === 'catalog-clear' || action === 'habr-spec-clear') {
    if (HUB.ui.drawerDraft) HUB.ui.drawerDraft.selected = [];
    refreshDrawerBody();
    return;
  }
  if (action === 'platform-cat-remove' || action === 'habr-spec-remove') {
    const source = button.dataset.source || 'habr_career';
    await removeCatalogItem(source, button.dataset.id);
    return;
  }
  if (action === 'gate-back') {
    HUB.ui.gate = null;
    renderContent(false);
    return;
  }
  if (action === 'relogin-hh') {
    closeOverlay();
    if (typeof window.onboarding === 'function') window.onboarding(0);
    else window.location.hash = '#onboarding';
    return;
  }
  if (action === 'hh-set-resume') {
    const id = button.dataset.id || '';
    HUB.snap.hh.schedule.params.resume_id = id;
    qa('.sh-resume-opt', HUB.root).forEach(b => b.classList.toggle('on', (b.dataset.id || '') === id));
    await execSave('hh', () => saveHHNow({ params: { resume_id: id } })).catch(() => {});
    toastHub('<b>Резюме выбрано</b>');
    return;
  }
  if (action === 'hh-remove-query') {
    const idx = Number(button.dataset.index);
    const queries = HUB.snap.hh.schedule.params.queries || [];
    queries.splice(idx, 1);
    renderContent(false);
    await execSave('hh', () => saveHHNow({ params: { queries: queries.slice() } })).catch(() => {});
    loadHhCounts();
    return;
  }
  if (action === 'hh-refresh-counts') { loadHhCounts(true); return; }
  if (action === 'platform-logout') {
    const tabKey = button.dataset.tab || '';
    const cfg = PLATFORM_GATE_META[tabKey] || {};
    openConfirmModal('Выйти из аккаунта?', 'Сессия ' + h(cfg.label || 'площадки') + ' будет удалена с этого компьютера. Настройки сохранятся — войти можно снова в любой момент.', 'platform-logout-confirm', { tab: tabKey });
    return;
  }
  if (action === 'platform-logout-confirm') {
    const tabKey = button.dataset.tab || '';
    closeOverlay();
    await logoutPlatform(tabKey);
    return;
  }
  if (action === 'tg-login') { openTgLogin(); return; }
  if (action === 'tg-logout') {
    openConfirmModal('Выйти из Telegram?', 'Сессия Telegram будет удалена с этого компьютера. Новые посты перестанут приходить до повторного входа.', 'tg-logout-confirm', {});
    return;
  }
  if (action === 'tg-logout-confirm') {
    try {
      await api('/api/telegram/logout', 'POST', {});
      if (HUB.snap.telegram && HUB.snap.telegram.status) HUB.snap.telegram.status.connected = false;
      closeOverlay();
      rerenderKeepScroll(false);
      toastHub('<b>Вы вышли из Telegram</b>');
    } catch (err) { toastHub('<b>Не удалось выйти</b> — ' + h(err.message || '')); }
    return;
  }
  if (action === 'tg-login-keys') {
    const apiId = (q('#shTgApiId', HUB.root) || {}).value || '';
    const apiHash = (q('#shTgApiHash', HUB.root) || {}).value || '';
    if (!/^\d+$/.test(apiId.trim()) || !/^[0-9a-fA-F]{32}$/.test(apiHash.trim())) {
      toastHub('api_id состоит из цифр, api_hash из 32 символов: a–f и 0–9');
      return;
    }
    button.disabled = true;
    try {
      await api('/api/telegram/keys', 'POST', { api_id: apiId.trim(), api_hash: apiHash.trim() });
      HUB.snap.telegram.status = { ...(HUB.snap.telegram.status || {}), configured: true };
      HUB.ui.login = { step: 'phone' };
      refreshTgLoginBody();
    } catch (err) {
      button.disabled = false;
      toastHub('<b>Ключи не приняты</b> — ' + h(err.message || ''));
    }
    return;
  }
  if (action === 'tg-login-start') {
    const phone = (q('#shTgPhone', HUB.root) || {}).value || '';
    if (!phone.trim()) { toastHub('Введите номер телефона'); return; }
    button.disabled = true;
    button.textContent = 'Отправляю код…';
    try {
      await api('/api/telegram/login/start', 'POST', { phone: phone.trim() });
      HUB.ui.login = { step: 'code' };
      refreshTgLoginBody();
    } catch (err) {
      button.disabled = false; button.textContent = 'Отправить код';
      toastHub('<b>Код не отправлен</b> — ' + h(err.message || ''));
    }
    return;
  }
  if (action === 'tg-login-code') {
    const code = (q('#shTgCode', HUB.root) || {}).value || '';
    if (!code.trim()) { toastHub('Введите код из Telegram'); return; }
    button.disabled = true;
    try {
      const res = await api('/api/telegram/login/code', 'POST', { code: code.trim() });
      if (res && res.needs_password) { HUB.ui.login = { step: 'password' }; refreshTgLoginBody(); return; }
      HUB.snap.telegram.status = { ...(HUB.snap.telegram.status || {}), configured: true, connected: true };
      HUB.ui.login = null;
      closeOverlay();
      rerenderKeepScroll(false);
      toastHub('<b>Telegram подключён</b>');
    } catch (err) {
      button.disabled = false;
      toastHub('<b>Неверный код</b> — ' + h(err.message || ''));
    }
    return;
  }
  if (action === 'tg-login-password') {
    const pass = (q('#shTgPass', HUB.root) || {}).value || '';
    if (!pass) { toastHub('Введите пароль 2FA'); return; }
    button.disabled = true;
    try {
      await api('/api/telegram/login/password', 'POST', { password: pass });
      HUB.snap.telegram.status = { ...(HUB.snap.telegram.status || {}), configured: true, connected: true };
      HUB.ui.login = null;
      closeOverlay();
      rerenderKeepScroll(false);
      toastHub('<b>Telegram подключён</b>');
    } catch (err) {
      button.disabled = false;
      toastHub('<b>Пароль не подошёл</b> — ' + h(err.message || ''));
    }
    return;
  }
  if (action === 'tg-channels-more') {
    const key = 'open_' + button.dataset.list;
    HUB.ui[key] = !HUB.ui[key];
    renderContent(false);
    return;
  }
  if (action === 'tg-remove-channel') {
    const ch = button.dataset.channel;
    const list = button.dataset.list || 'channels';
    const channels = (HUB.snap.telegram[list] || []).filter(c => String(c).replace(/^@/, '').toLowerCase() !== String(ch).toLowerCase());
    const prev = HUB.snap.telegram[list];
    HUB.snap.telegram[list] = channels;
    renderContent(false);
    try {
      await api('/api/settings/telegram', 'POST', { [list]: channels });
      toastHub('<b>@' + h(ch) + '</b> убран из парсинга');
    } catch (err) {
      HUB.snap.telegram[list] = prev;
      renderContent(false);
      toastHub('<b>Не удалось убрать канал</b> — ' + h(err.message || ''));
    }
    return;
  }
  if (action === 'first-run') { if (window.CJFirstRun) window.CJFirstRun.open(); return; }
  if (action === 'set-theme') {
    const theme = button.dataset.theme || 'dark';
    if (typeof ST !== 'undefined') ST.theme = theme;
    try { localStorage.setItem('cj-theme', theme); } catch (err) { /* ignore */ }
    if (typeof applyTheme === 'function') applyTheme();
    const group = button.closest('[data-sh-group]');
    if (group) qa('button', group).forEach(b => {
      const on = b === button;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    return;
  }
}
