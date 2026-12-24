/* Обработчики нажатий и ввода. */

import { CHANNEL_OK, PLATFORM_LABEL } from './constants.js';
import { HUB } from './state.js';
import {
  curSym, getPath, h, pct, q, qa, restartClass, setPath, shNum, toastHub,
} from './helpers.js';
import { api } from './api.js';
import {
  execSave, queuePathSave, refreshStatusSoon, saveHHNow, saveKeyForPath, scheduleResync,
} from './saving.js';
import { chipTag } from './controls.js';
import { handlePlatformConnectSubmit } from './platform-gate.js';
import { netInput } from './general/ai-drawer.js';
import { setStrictness } from './general/search.js';
import { sugClick, sugClose, sugInput, sugKeydown } from './suggestions.js';
import { nearMapClick, nearRadiusInput } from './nearby.js';
import { resumeUndo, resumeUpload } from './resumes.js';
import { closeOverlay, openCatalogDrawer, openDrawer, refreshDrawerBody } from './drawers/index.js';
import { refreshDistributionRows, renderContent, switchTab } from './render.js';
import {
  closePalette, openPalette, openSearchResult, renderPaletteResults, updatePaletteSelection,
} from './palette.js';
import { loadHhCounts } from './query-counts.js';
import {
  coerceValue, handleChoosePath, handleMultiPath, handleSearchFormats, handleTogglePath,
  updateDerivedUI,
} from './mutations.js';
import { handleAction } from './actions.js';

export function handleClick(e) {
  if (!HUB.root) return;
  const target = e.target;
  const undoBtn = target.closest && target.closest('[data-sh-undo-resume]');
  if (undoBtn) { q('#shToast').classList.remove('show'); resumeUndo(undoBtn.dataset.shUndoResume); return; }
  const inHub = target.closest && (target.closest('#shOverlay') || target.closest('#shPalette') || target.closest('.sh-wrap') || target.closest('.sh-embed'));
  if (!inHub) {
    return;
  }
  if (target.id === 'shOverlay' || (target.classList && target.classList.contains('sh-overlay'))) { closeOverlay(); return; }
  if (target.id === 'shPalette') { closePalette(); return; }

  const result = target.closest('[data-sh-result]');
  if (result) { openSearchResult(Number(result.dataset.shResult)); return; }
  if (sugClick(target)) return;
  const dropEl = target.closest('[data-sh-drop]');
  if (dropEl && target.tagName !== 'INPUT' && !target.closest('[data-sh-action]')) { q('[data-sh-drop-input]', dropEl).click(); return; }
  const mapEl = target.closest('[data-sh-map]');
  if (mapEl && !mapEl.classList.contains('failed')) { nearMapClick(mapEl, e); return; }

  /* overlay-specific clicks */
  if (target.closest('#shOverlay')) {
    const actionEl = target.closest('[data-sh-action]');
    if (actionEl) { handleAction(actionEl.dataset.shAction, actionEl, e); return; }
    const draftSingle = target.closest('[data-sh-draft-single]');
    if (draftSingle) {
      const key = draftSingle.dataset.shDraftSingle;
      if (HUB.ui.drawerDraft) {
        HUB.ui.drawerDraft[key] = String(draftSingle.dataset.shValue);
        const group = draftSingle.closest('[data-sh-draft-group]');
        if (group) qa('button', group).forEach(b => { const on = b === draftSingle; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        const out = q('[data-sh-draft-out="salary"]', HUB.root);
        if (out && key === 'currency') out.textContent = (HUB.ui.drawerDraft.salary > 0 ? shNum(HUB.ui.drawerDraft.salary) + ' ' : '') + curSym(HUB.ui.drawerDraft.currency);
      }
      return;
    }
    const draftMulti = target.closest('[data-sh-draft-multi]');
    if (draftMulti) {
      const key = draftMulti.dataset.shDraftMulti;
      if (HUB.ui.drawerDraft) {
        const arr = Array.isArray(HUB.ui.drawerDraft[key]) ? HUB.ui.drawerDraft[key] : [];
        const val = String(draftMulti.dataset.shValue);
        const i = arr.indexOf(val);
        if (i >= 0) arr.splice(i, 1); else arr.push(val);
        HUB.ui.drawerDraft[key] = arr;
        const on = arr.includes(val);
        draftMulti.classList.toggle('on', on); draftMulti.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (on) restartClass(draftMulti, 'sh-pop');
      }
      return;
    }
    const draftToggle = target.closest('[data-sh-draft-toggle]');
    if (draftToggle) {
      const key = draftToggle.dataset.shDraftToggle;
      if (HUB.ui.drawerDraft) {
        HUB.ui.drawerDraft[key] = !HUB.ui.drawerDraft[key];
        draftToggle.setAttribute('aria-checked', HUB.ui.drawerDraft[key] ? 'true' : 'false');
      }
      return;
    }
    const draftChipRemove = target.closest('[data-sh-draft-chip-remove]');
    if (draftChipRemove) {
      const key = draftChipRemove.dataset.shDraftChipRemove;
      const val = draftChipRemove.dataset.shValue;
      if (HUB.ui.drawerDraft) {
        HUB.ui.drawerDraft[key] = (HUB.ui.drawerDraft[key] || []).filter(x => String(x) !== String(val));
        refreshDrawerBody();
      }
      return;
    }
    const draftCatRemove = target.closest('[data-sh-draft-cat-remove]');
    if (draftCatRemove) {
      const id = draftCatRemove.dataset.shDraftCatRemove;
      if (HUB.ui.drawerDraft && Array.isArray(HUB.ui.drawerDraft.selected)) {
        HUB.ui.drawerDraft.selected = HUB.ui.drawerDraft.selected.filter(x => String(x) !== String(id));
        refreshDrawerBody();
      }
      return;
    }
    const draftCat = target.closest('[data-sh-draft-cat]');
    if (draftCat) {
      const id = draftCat.dataset.shDraftCat;
      if (HUB.ui.drawerDraft) {
        const arr = Array.isArray(HUB.ui.drawerDraft.selected) ? HUB.ui.drawerDraft.selected : [];
        const i = arr.map(String).indexOf(String(id));
        if (i >= 0) arr.splice(i, 1); else arr.push(String(id));
        HUB.ui.drawerDraft.selected = arr;
        refreshDrawerBody();
      }
      return;
    }
    return;
  }

  const actionEl = target.closest('[data-sh-action]');
  if (actionEl) { handleAction(actionEl.dataset.shAction, actionEl, e); return; }

  const tab = target.closest('[data-sh-tab]');
  if (tab) { switchTab(tab.dataset.shTab, {}); return; }
  const drawerEl = target.closest('[data-sh-drawer]');
  if (drawerEl) {
    const type = drawerEl.dataset.shDrawer;
    if (type === 'habr-specs') openCatalogDrawer('habr_career');
    else if (type.indexOf('catalog:') === 0) openCatalogDrawer(type.slice(8));
    else openDrawer(type);
    return;
  }
  if (actionEl) { handleAction(actionEl.dataset.shAction, actionEl, e); return; }
  const toggleEl = target.closest('[data-sh-toggle]');
  if (toggleEl) { handleTogglePath(toggleEl.dataset.shToggle, toggleEl); return; }
  const searchFormat = target.closest('[data-sh-search-format]');
  if (searchFormat) { handleSearchFormats('', searchFormat.dataset.shSearchFormat, searchFormat); return; }
  const multiEl = target.closest('[data-sh-multi]');
  if (multiEl) { handleMultiPath(multiEl.dataset.shMulti, multiEl.dataset.shValue, multiEl); return; }
  const chooseEl = target.closest('[data-sh-choose]');
  if (chooseEl) { handleChoosePath(chooseEl.dataset.shChoose, chooseEl.dataset.shValue, chooseEl); return; }
  const chipRemove = target.closest('[data-sh-chip-remove]');
  if (chipRemove) { removeChip(chipRemove); return; }
}

export function handleInput(e) {
  if (!HUB.root) return;
  const t = e.target;
  if (t.matches && t.matches('[data-sh-net]')) { netInput(t); return; }
  if (t.matches && t.matches('[data-sh-sug-input]')) { sugInput(t); return; }
  if (t.matches && t.matches('[data-sh-near-radius]')) { nearRadiusInput(t, false); return; }
  if (t.closest && t.closest('#shOverlay')) {
    if (t.matches('[data-sh-draft-text]') && HUB.ui.drawerDraft) { HUB.ui.drawerDraft[t.dataset.shDraftText] = t.value; return; }
    if (t.matches('[data-sh-draft-range]')) {
      const key = t.dataset.shDraftRange;
      if (HUB.ui.drawerDraft) {
        HUB.ui.drawerDraft[key] = Number(t.value);
        t.style.setProperty('--p', pct(t.value, Number(t.min), Number(t.max)).toFixed(1) + '%');
        const out = q('[data-sh-draft-out="' + key + '"]', HUB.root);
        if (out) {
          if (key === 'salary') out.textContent = HUB.ui.drawerDraft.salary > 0 ? shNum(HUB.ui.drawerDraft.salary) + ' ' + curSym(HUB.ui.drawerDraft.currency || 'RUR') : 'Любая';
          else if (key === 'safetyCap') out.textContent = HUB.ui.drawerDraft.safetyCap + ' / день';
        }
      }
    }
    if (t.id === 'shCatSearch') {
      const qv = t.value.trim().toLowerCase();
      qa('[data-sh-cat-group]', HUB.root).forEach(group => {
        let any = false;
        qa('.sh-cat-item', group).forEach(btn => {
          const show = !qv || btn.textContent.toLowerCase().includes(qv);
          btn.style.display = show ? '' : 'none';
          if (show) any = true;
        });
        group.style.display = any ? '' : 'none';
      });
    }
    return;
  }
  if (t.closest && t.closest('#shPalette')) {
    if (t.id === 'shPaletteInput') {
      HUB.ui.paletteSel = 0;
      renderPaletteResults();
    }
    return;
  }
  if (!t.closest('.sh-wrap')) return;

  if (t.matches('[data-sh-range]')) {
    const path = t.dataset.shRange;
    let value = Number(t.value);
    if (path === 'limits.strictness') { setStrictness(value); return; }
    {
      setPath(HUB.snap, path, value);
    }
    t.style.setProperty('--p', pct(value, Number(t.min), Number(t.max)).toFixed(1) + '%');
    updateDerivedUI(path);
    queuePathSave(path, 220);
    return;
  }
  if (t.matches('[data-sh-input]')) {
    const path = t.dataset.shInput;
    if (t.type === 'number') {
      if (t.value === '' && path === 'limits.total_daily_application_limit') {
        HUB.snap.limits.total_daily_application_limit = null;
        t.classList.remove('is-error');
      } else if (t.value === '' && (path === 'telegram.active_hours_start' || path === 'telegram.active_hours_end' || /_(lat|lng)$/.test(path))) {
        setPath(HUB.snap, path, null);
      } else {
        const num = Number(t.value);
        const min = t.min !== '' ? Number(t.min) : -Infinity;
        const max = t.max !== '' ? Number(t.max) : Infinity;
        if (!isFinite(num) || num < min || num > max) { t.classList.add('is-error'); return; }
        t.classList.remove('is-error');
        setPath(HUB.snap, path, num);
      }
    } else {
      setPath(HUB.snap, path, t.value);
    }
    if (path === 'hh.schedule.params.queries' || path === 'hh.schedule.per_day') {
      /* per_day also appears in distribution table; leave until blur */
    }
    if (path.endsWith('.salary')) updateDerivedUI(path);
    const delay = t.tagName === 'TEXTAREA' || t.type !== 'number' ? 550 : 380;
    queuePathSave(path, delay);
    return;
  }
  if (t.matches('[data-sh-chip-add]')) {
    /* handled on Enter/comma; optional live suggestions nothing */
    return;
  }
  if (t.matches('[data-sh-draft-chip-add]')) {
    return;
  }
}

export function handleChange(e) {
  if (!HUB.root) return;
  const t = e.target;
  if (t.matches && t.matches('[data-sh-near-radius]')) { nearRadiusInput(t, true); return; }
  if (t.matches && t.matches('[data-sh-drop-input]')) { const f = t.files[0]; t.value = ''; resumeUpload(t.closest('[data-sh-drop]'), f); return; }
  if (t.closest && t.closest('#shOverlay')) {
    if (t.matches('[data-sh-draft-select]')) {
      const key = t.dataset.shDraftSelect;
      if (HUB.ui.drawerDraft) {
        HUB.ui.drawerDraft[key] = key === 'period' || key === 'sort' || key === 'salary' ? Number(t.value) : t.value;
      }
    }
    return;
  }
  if (!t.closest || !t.closest('.sh-wrap')) return;
  if (t.matches('[data-sh-select]')) {
    const path = t.dataset.shSelect;
    const old = getPath(HUB.snap, path);
    let value = coerceValue(path, t.value, old);
    if (path === 'telegram.active_hours_start' || path === 'telegram.active_hours_end') value = t.value === '' ? null : Number(t.value);
    if (path === 'limits.cover_letter_style' || path === 'platform.habr_career.salary_currency') value = String(t.value);
    setPath(HUB.snap, path, value);
    queuePathSave(path, 0);
    return;
  }
  if (t.matches('[data-sh-source-limit]')) {
    const id = t.dataset.shSourceLimit;
    const num = Number(t.value);
    if (!isFinite(num) || num < 1) { t.classList.add('is-error'); return; }
    t.classList.remove('is-error');
    const src = HUB.snap.sources[id];
    if (src) { src.daily_limit_override = true; src.daily_application_limit = num; src.effective_daily_limit = num; }
    api('/api/settings', 'POST', { source: id, daily_application_limit: num })
      .then(async () => {
        HUB.status = await api('/api/status').catch(() => HUB.status);
        refreshDistributionRows();
        toastHub('<b>' + h(PLATFORM_LABEL[id]) + '</b> — свой лимит ' + num + ' в день');
      })
      .catch(err => { toastHub('<b>Лимит не сохранён</b> — ' + h(err.message || '')); scheduleResync(); });
    return;
  }
  if (t.matches('[data-sh-input]')) {
    /* flush pending queued input immediately on blur/change */
    const path = t.dataset.shInput;
    const key = saveKeyForPath(path);
    if (HUB.queue[key]) {
      clearTimeout(HUB.queue[key].timer);
      const fn = HUB.queue[key].fn;
      delete HUB.queue[key];
      execSave(key, fn).then(() => refreshStatusSoon()).catch(() => {});
    }
    if (path === 'limits.daily_application_limit' || path === 'limits.linkedin_daily_application_limit' || path === 'hh.schedule.per_day') {
      refreshStatusSoon();
    }
    return;
  }
}

function addChipFromInput(input, draft) {
  const path = draft ? input.dataset.shDraftChipAdd : input.dataset.shChipAdd;
  const raw = input.value.trim();
  if (!path || !raw) return;
  const value = raw.replace(/,$/, '').trim();
  if (!value) return;
  if (draft) {
    const arr = Array.isArray(HUB.ui.drawerDraft[path]) ? HUB.ui.drawerDraft[path] : [];
    if (!arr.map(x => String(x).toLowerCase()).includes(value.toLowerCase())) arr.push(value);
    HUB.ui.drawerDraft[path] = arr;
    refreshDrawerBody();
    const nextInput = q('[data-sh-draft-chip-add="' + path + '"]', HUB.root);
    if (nextInput) nextInput.focus();
    return;
  }
  const arr = getPath(HUB.snap, path);
  if (!Array.isArray(arr)) return;
  if (arr.map(x => String(x).toLowerCase()).includes(value.toLowerCase())) { input.value = ''; return; }
  arr.push(value);
  input.value = '';
  const box = input.closest('.sh-chip-box');
  if (box) {
    const tmp = document.createElement('div');
    tmp.innerHTML = chipTag(path, value, chipTone(path));
    const el = tmp.firstElementChild;
    el.classList.add('sh-enter');
    box.insertBefore(el, input);
    const count = q('[data-sh-chip-count="' + path + '"]', HUB.root);
    if (count) { count.textContent = String(arr.length); restartClass(count, 'sh-pop'); }
  }
  queuePathSave(path, 380);
}

function chipTone(path) {
  if (/stop|blacklist/.test(path)) return 'danger';
  if (/reloc|locations|tags/.test(path)) return 'amber';
  return 'info';
}

function removeChip(button) {
  const path = button.dataset.shChipRemove;
  const value = button.dataset.shValue;
  const arr = getPath(HUB.snap, path);
  if (!Array.isArray(arr)) return;
  const i = arr.map(String).indexOf(String(value));
  if (i >= 0) arr.splice(i, 1);
  const tag = button.closest('.sh-tag');
  if (tag) tag.remove();
  const count = q('[data-sh-chip-count="' + path + '"]', HUB.root);
  if (count) { count.textContent = String(arr.length); restartClass(count, 'sh-pop'); }
  queuePathSave(path, 0);
}

export function handleKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
    const setVisible = !document.getElementById('set')?.hidden;
    if (!setVisible && HUB.ui.tab !== 'set') {
      if (document.body.classList.contains('sh-active')) { /* still allow */ } else return;
    }
    e.preventDefault();
    if (HUB.ui.paletteOpen) closePalette(); else openPalette();
    return;
  }
  if (!HUB.root) return;
  if (e.key === 'Escape') {
    if (HUB.ui.paletteOpen) { e.preventDefault(); closePalette(); return; }
    if (HUB.ui.drawer || HUB.ui.modal) { e.preventDefault(); closeOverlay(); return; }
  }
  if (HUB.ui.paletteOpen) {
    const items = qa('.sh-palette-item', HUB.root);
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); HUB.ui.paletteSel = (HUB.ui.paletteSel + 1) % items.length; updatePaletteSelection(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); HUB.ui.paletteSel = (HUB.ui.paletteSel - 1 + items.length) % items.length; updatePaletteSelection(); return; }
    if (e.key === 'Enter') { e.preventDefault(); const idx = Number(items[Math.min(HUB.ui.paletteSel, items.length - 1)].dataset.shResult); openSearchResult(idx); return; }
  }
  const t = e.target;
  if (e.key === 'Enter' && t && t.matches && t.matches('[data-sh-net="key"], [data-sh-net="url"]')) { e.preventDefault(); q('.sh-net .sh-btn.primary', HUB.root).click(); return; }
  const tabEl = t && t.closest && t.closest('.sh-tab');
  if (tabEl && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    const tabs = qa('.sh-tab', HUB.root);
    const idx = tabs.indexOf(tabEl);
    const next = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : e.key === 'ArrowLeft' ? (idx - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : tabs.length - 1;
    tabs[next].focus();
    switchTab(tabs[next].dataset.shTab, {});
    return;
  }
  if (t && t.matches && t.matches('[data-sh-sug-input]')) { sugKeydown(e, t); return; }
  if (t && t.matches && t.matches('.sh-suggest-item') && e.key === 'Escape') { sugClose(t.closest('[data-sh-sug]')); return; }
  if (t && t.matches && t.matches('[data-sh-chip-add]') && (e.key === 'Enter' || e.key === ',')) {
    e.preventDefault();
    addChipFromInput(t, false);
    return;
  }
  if (t && t.matches && t.matches('[data-sh-draft-chip-add]') && (e.key === 'Enter' || e.key === ',')) {
    e.preventDefault();
    addChipFromInput(t, true);
    return;
  }
  if (t && t.matches && t.matches('[data-sh-chip-add]') && e.key === 'Backspace' && !t.value) {
    const box = t.closest('.sh-chip-box');
    const last = box ? qa('.sh-tag', box).pop() : null;
    if (last) { const btn = q('[data-sh-chip-remove]', last); if (btn) { e.preventDefault(); removeChip(btn); } }
  }
}

export function handleSubmit(e) {
  if (!HUB.root) return;
  const form = e.target;
  if (!form.matches || !form.matches('[data-sh-form]')) return;
  e.preventDefault();
  const kind = form.dataset.shForm;
  if (kind === 'hh-query') {
    const input = form.elements.namedItem('query');
    const text = input ? input.value.trim() : '';
    if (!text) { if (input) restartClass(input, 'is-error'); return; }
    const queries = HUB.snap.hh.schedule.params.queries || [];
    if (!queries.map(x => x.toLowerCase()).includes(text.toLowerCase())) queries.push(text);
    HUB.snap.hh.schedule.params.queries = queries;
    renderContent(false);
    execSave('hh', () => saveHHNow({ params: { queries: queries.slice() } })).then(() => loadHhCounts()).catch(() => {});
    return;
  }
  if (kind === 'tg-channel') {
    const input = form.elements.namedItem('channel');
    let raw = input ? input.value.trim() : '';
    if (!raw) { if (input) restartClass(input, 'is-error'); return; }
    raw = raw.replace(/^https?:\/\/(t\.me\/)?/i, '').replace(/^@/, '').split('/')[0].trim();
    if (!CHANNEL_OK.test(raw)) {
      toastHub('Канал — публичный username 5–32 символа: @python_jobs');
      if (input) restartClass(input, 'is-error');
      return;
    }
    const list = form.dataset.list || 'channels';
    const channels = (HUB.snap.telegram[list] || []).slice();
    if (channels.some(c => String(c).replace(/^@/, '').toLowerCase() === raw.toLowerCase())) {
      toastHub('Канал <b>@' + h(raw) + '</b> уже в списке');
      return;
    }
    channels.push(raw);
    HUB.ui['open_' + list] = true; // новый канал ещё без вакансий, он в конце списка
    const prev = HUB.snap.telegram[list];
    HUB.snap.telegram[list] = channels;
    renderContent(false);
    api('/api/settings/telegram', 'POST', { [list]: channels })
      .then(res => { HUB.snap.telegram = { ...HUB.snap.telegram, ...res }; toastHub('<b>@' + h(raw) + '</b> добавлен в парсинг'); renderContent(false); })
      .catch(err => { HUB.snap.telegram[list] = prev; renderContent(false); toastHub('<b>Канал не добавлен</b> — ' + h(err.message || '')); });
    return;
  }
  if (kind === 'platform-connect') {
    handlePlatformConnectSubmit(form);
    return;
  }
}
