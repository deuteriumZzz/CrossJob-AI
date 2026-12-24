/* Шторка нейросети: список → модель и ключ. Каждую сеть подключают один раз:
   подключённых в списке нет, модель и ключ меняют по нажатию на карточку. */

import { HUB } from '../state.js';
import { h, q, toastHub } from '../helpers.js';
import { shUI } from '../icons.js';
import { api } from '../api.js';
import { execSave, saveLLMNow } from '../saving.js';
import { fieldLabel, hintLine } from '../controls.js';
import { renderContent } from '../render.js';
import { closeOverlay, openOverlay } from '../drawers/index.js';
import { hasKey, logoOf, netName, netState, network } from './ai.js';
import { MAIN, ROUTERS, hostOf, makerOf, netById } from './nets.js';

const INDIGO = '#6366F1';
let keyTimer = 0;
let F = null; // открытая форма; null — список

const form = o => ({ id: '', net: null, name: '', url: '', icon: '', key: '', models: null, keyFirst: false, good: [], model: '', was: '', find: '', busy: '', error: '', pop: false, ...o });
const tint = () => ({ net: !F ? INDIGO : F.net ? F.net.color : INDIGO, mod: F && F.model ? makerOf(F.model).color : F && F.net ? F.net.color : INDIGO });
const needModels = () => !F.models;
const locked = () => F.busy && F.busy !== 'models'; // список моделей грузится в фоне и ничего не держит
const idle = () => F.id && !F.key && F.model === F.was; // у подключённой ничего не поменяли

/* ---------- вид ---------- */

function listView() {
  const tile = (id, name, note, logo, color) => '<button type="button" class="sh-provider" style="--net:' + color + '" data-sh-action="net-pick" data-id="' + h(id) + '"><span class="sh-prov-logo">' + logo + '</span><span class="sh-prov-meta"><b>' + h(name) + '</b>' + (note ? '<small>' + note + '</small>' : '') + '</span></button>';
  const free = nets => nets.filter(n => !hasKey(n.id)).map(n => tile(n.id, n.name, n.note, logoOf(n), n.color)).join('');
  const main = free(MAIN);
  return '<div class="sh-drawer-head sh-net-head"><div class="sh-card-titles"><h2>Добавить нейросеть</h2><p>Дальше останется модель и ключ</p></div>' + closeBtn + '</div>' +
    '<div class="sh-drawer-body">' +
    (main ? '<div class="sh-field">' + fieldLabel('Основные') + '<div class="sh-net-tiles">' + main + '</div></div>' : '') +
    '<div class="sh-field">' + fieldLabel('Роутеры: много моделей по одному ключу') + '<div class="sh-net-tiles">' + free(ROUTERS) +
    tile('', 'Другой адрес', 'если нет в списке', shUI('edit', 15), INDIGO) + '</div></div></div>';
}

const closeBtn = '<button type="button" class="sh-icon-btn" data-sh-action="close-overlay" aria-label="Закрыть">' + shUI('close', 16) + '</button>';

function makerLogo(model) {
  const m = makerOf(model);
  return m.logo ? logoOf({ id: '', logo: m.logo }) : '<i style="color:' + m.color + '">' + h(m.name.slice(0, 1).toUpperCase()) + '</i>';
}

function formView() {
  const saved = F.id && network(F.id);
  const model = F.model.split('/').pop();
  const head = '<div class="sh-drawer-head sh-net-head is-form">' +
    (saved ? '<span></span>' : '<button type="button" class="sh-icon-btn sh-net-back" data-sh-action="net-list" aria-label="Все нейросети">' + shUI('chev', 16) + '</button>') +
    '<div class="sh-net-stage' + (F.model ? ' is-on' : '') + (F.busy ? ' is-busy' : '') + '" aria-hidden="true"><span class="sh-net-tile">' + (F.net || F.icon || F.name ? logoOf(F.net || F) : shUI('edit', 20)) + '</span><i class="sh-net-wire"></i>' +
    '<span class="sh-net-tile is-model' + (F.pop ? ' pop' : '') + '">' + (F.model ? makerLogo(F.model) : '<i>?</i>') + '</span></div>' + closeBtn +
    '<div class="sh-card-titles"><h2>' + h(F.name || 'Другой адрес') + '</h2><p>' + h(model || 'Модель ещё не выбрана') + (saved ? ' · ' + h(netState(saved)) : '') + '</p></div></div>';
  const url = F.net || saved ? '' : '<div class="sh-field">' + fieldLabel('Адрес') + input('url', 'https://адрес-сервиса/v1', 'Адрес роутера', 'text') + '</div>';
  const models = F.models ? modelsHtml() : F.busy === 'models' ? '<div class="sh-field">' + fieldLabel('Модель') + '<div class="sh-net-list is-loading" role="status" aria-label="Загружаю модели"><b></b><b></b><b></b><b></b></div></div>' : '';
  const preview = saved ? (HUB.snap.llm.api_key_previews || {})[F.id] : '';
  const key = '<div class="sh-field">' + fieldLabel('Ключ', preview ? '<span class="sh-field-hint">сохранён · ' + h(preview) + '</span>' : '') +
    input('key', saved ? 'Новый ключ, если меняете' : 'Вставьте API-ключ', 'API-ключ', 'password') +
    (F.net ? '<a class="sh-net-link" href="' + h(F.net.keys) + '" target="_blank" rel="noopener noreferrer">Где взять ключ: ' + h(hostOf(F.net.keys).replace('www.', '')) + '</a>' : '') + '</div>';
  const go = F.busy === 'connect' ? 'Проверяю…' : needModels() ? (F.busy === 'models' ? 'Загружаю модели…' : 'Показать модели') : saved ? 'Сохранить' : 'Проверить и подключить';
  return head + '<div class="sh-drawer-body">' + url + (F.keyFirst ? key + models : models + key) +
    (F.error ? '<p class="sh-net-err" role="alert">' + h(F.error) + '</p>' : '') +
    hintLine('shield', 'Ключ проверяется настоящим запросом и хранится на этом компьютере.') + '</div>' +
    '<div class="sh-drawer-foot">' +
    (saved ? '<button type="button" class="sh-btn ghost sh-net-remove" data-sh-action="net-delete"' + (locked() ? ' disabled' : '') + '>Убрать</button>' : '') +
    (saved && F.id !== HUB.snap.llm.provider ? '<button type="button" class="sh-btn outline" data-sh-action="net-main"' + (locked() ? ' disabled' : '') + '>Сделать основной</button>' : '') +
    '<button type="button" class="sh-btn primary" data-sh-action="' + (needModels() ? 'net-models' : 'net-connect') + '"' + ((needModels() ? F.busy : locked() || idle() || !F.model) ? ' disabled' : '') + '>' + go + '</button></div>';
}

const input = (field, placeholder, label, type) => '<input class="sh-input mono" type="' + type + '" data-sh-net="' + field + '" value="' + h(F[field]) + '" placeholder="' + placeholder + '" aria-label="' + label + '" autocomplete="off" spellcheck="false">';
const rowInner = (id, note) => '<span class="sh-net-dot">' + makerLogo(id) + '</span><span class="sh-net-id">' + h(id) + '</span>' + (note ? '<small>' + note + '</small>' : '');

function modelsHtml() {
  return '<div class="sh-field">' + fieldLabel('Модель', '<span class="sh-field-hint">' + F.models.length + '</span>') +
    '<input class="sh-input" type="search" data-sh-net="find" value="' + h(F.find) + '" placeholder="Найти: deepseek, gpt, claude…" aria-label="Найти модель">' +
    '<div class="sh-net-list" role="radiogroup" aria-label="Модель">' + rowsHtml() + '</div></div>';
}

function rowsHtml() {
  const words = F.find.toLowerCase().split(/\s+/).filter(Boolean);
  return F.models.filter(id => words.every(w => id.toLowerCase().includes(w)))
    .map(id => '<button type="button" role="radio" aria-checked="' + (id === F.model) + '" class="sh-net-row' + (id === F.model ? ' on' : '') + '" style="--mod:' + makerOf(id).color + '" data-sh-action="net-model" data-id="' + h(id) + '">' + rowInner(id, F.good.includes(id) ? 'подойдёт' : '') + '</button>')
    .join('') || '<p>Такой модели нет</p>';
}

/* Шторка остаётся той же, меняется начинка: так цвет перетекает, а не мигает. */
function paint() {
  const box = HUB.ui.drawer === 'net' && q('.sh-net', HUB.root);
  if (!box) return;
  const { net, mod } = tint();
  box.style.setProperty('--net', net);
  box.style.setProperty('--mod', mod);
  const at = document.activeElement, d = box.contains(at) ? at.dataset : {};
  const focus = d.shNet ? '[data-sh-net="' + d.shNet + '"]' : d.shAction ? '[data-sh-action="' + d.shAction + '"]' + (d.id ? '[data-id="' + CSS.escape(d.id) + '"]' : '') : '';
  const top = q('.sh-net-list', box)?.scrollTop || 0;
  box.innerHTML = F ? formView() : listView();
  const list = q('.sh-net-list', box);
  if (list) list.scrollTop = top;
  ((focus && q(focus, box)) || box).focus({ preventScroll: true });
  if (F) F.pop = false;
}

function open(next) {
  F = next;
  if (HUB.ui.drawer !== 'net') {
    HUB.ui.drawer = 'net';
    openOverlay('<div class="sh-drawer sh-drawer-wide sh-net" role="dialog" aria-modal="true" aria-label="Нейросеть" tabindex="-1"></div>', false);
  }
  paint();
}

/* ---------- действия ---------- */

export function netInput(el) {
  F[el.dataset.shNet] = el.value;
  if (el.dataset.shNet === 'find') q('.sh-net-list', HUB.root).innerHTML = rowsHtml();
  if (el.dataset.shNet === 'key' && needModels() && F.url) { // вставили ключ — модели появляются сами
    clearTimeout(keyTimer);
    const f = F;
    if (f.key.trim().length >= 20) keyTimer = setTimeout(() => { if (f === F && !f.models) loadModels(false); }, 500);
  }
  const go = q('[data-sh-action="net-connect"]', HUB.root);
  if (go) go.disabled = !!locked() || idle() || !F.model;
}

/* Ответ ложится в ту форму, из которой спросили: её могли уже закрыть. */
async function run(busy, fn) {
  const f = F;
  if (locked() || f.busy === busy) return;
  f.busy = busy; f.error = ''; paint();
  try { await fn(f); } catch (e) {
    f.error = e.message || 'Не получилось';
    if (busy !== 'models' && (f !== F || HUB.ui.drawer !== 'net')) toastHub('<b>' + h(f.name || 'Нейросеть') + '</b> — ' + h(f.error));
  }
  if (f.busy === busy) f.busy = '';
  if (f === F) paint();
}

function done(f, llm, text) {
  HUB.snap.llm = { ...HUB.snap.llm, ...llm };
  if (f === F && HUB.ui.drawer === 'net') closeOverlay();
  renderContent(false);
  toastHub(text);
}

function loadModels(quiet) {
  return run('models', async f => {
    const id = hostOf(f.url);
    if (!f.id && !f.net && hasKey(id)) throw new Error('Этот сервис уже подключён: модель меняется на его карточке');
    try {
      const r = await api('/api/settings/llm-router/models', 'POST', { base_url: f.url, api_key: f.key, icon: !f.net });
      Object.assign(f, { url: r.base_url, models: r.models, good: r.recommended, icon: r.icon });
      if (!r.models.includes(f.model)) { f.model = r.recommended[0] || ''; f.pop = true; }
      if (!f.name) f.name = hostOf(f.url).replace(/^(api|www)\./, '');
    } catch (e) {
      f.keyFirst = true; // без ключа список не отдают — сначала ключ
      if (!quiet) throw e;
    }
  });
}

function openSaved(id) {
  const n = network(id), net = netById(id);
  open(form({ id, net, name: netName(n), url: n.base_url || (net && net.url) || '', icon: n.icon, model: n.model, was: n.model }));
  loadModels(false);
}

function pick(id) {
  const net = netById(id);
  if (!net) { open(form({ keyFirst: true })); q('[data-sh-net="url"]', HUB.root).focus(); return; }
  open(form({ net, name: net.name, url: net.url, keyFirst: MAIN.includes(net) }));
  if (ROUTERS.includes(net)) loadModels(true);
}

export function netAction(action, button) {
  const id = button.dataset.id;
  if (action === 'net-add' || action === 'net-list') open(null);
  else if (action === 'net-open') openSaved(id);
  else if (action === 'net-pick') pick(id);
  else if (action === 'net-model') { F.pop = F.model !== id; F.model = id; paint(); }
  else if (action === 'net-models') loadModels(false);
  else if (action === 'net-connect') run('connect', connect);
  else if (action === 'net-main') run('main', async f => {
    HUB.snap.llm.provider = f.id;
    await execSave('llm', saveLLMNow);
    done(f, {}, '<b>' + h(f.name) + '</b> отвечает первой');
  });
  else if (action === 'net-delete') run('delete', async f => done(f, await api('/api/settings/llm-router/' + encodeURIComponent(f.id), 'DELETE'), '<b>' + h(f.name) + '</b> убрана'));
}

async function connect(f) {
  if (!f.id && !f.key.trim() && f.net) throw new Error('Вставьте ключ');
  const llm = await api('/api/settings/llm-router', 'POST', { base_url: f.url, api_key: f.key, model: f.model, name: f.name, icon: !f.net });
  done(f, llm, '<b>' + h(f.name) + '</b> отвечает первой');
}
