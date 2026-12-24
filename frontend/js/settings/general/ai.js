/* Карточка «Нейросеть»: подключённые и плюсик. Выбор, модель и ключ — в шторке
   ai-drawer.js. */

import { shUI } from '../icons.js';
import { HUB } from '../state.js';
import { h, providerLogo } from '../helpers.js';
import { toggleRow } from '../controls.js';
import { makerOf, netById } from './nets.js';

const networks = () => HUB.snap.llm.networks || [];
export const network = id => networks().find(n => n.id === id);
export const hasKey = id => !!(HUB.snap.llm.api_key_previews || {})[id];
export const netName = n => (netById(n.id) || n).name;

export function netState(n) {
  const llm = HUB.snap.llm;
  if (n.error) return n.error.replace(/^.*?: /, '');
  if (n.id === llm.provider) return 'отвечает первой';
  return llm.fallback_enabled ? 'запасная' : 'подключена';
}

/* Нет в списке: картинка пришла с сайта сервиса, а нет её — первая буква. */
export function logoOf(n) {
  const known = netById(n.id) || (n.logo ? n : null);
  if (known) return providerLogo(known, 22);
  return /^data:image\//.test(n.icon || '') ? '<img src="' + h(n.icon) + '" alt="" width="22" height="22">' : '<i>' + h((n.name || '?').slice(0, 1).toUpperCase()) + '</i>';
}

function card(n) {
  const main = n.id === HUB.snap.llm.provider;
  return '<button type="button" class="sh-provider' + (main ? ' on' : '') + '" data-sh-action="net-open" data-id="' + h(n.id) + '" title="' + h(n.model) + '" style="--net:' + (netById(n.id) || makerOf(n.model)).color + '">' +
    '<span class="sh-prov-logo">' + logoOf(n) + '</span>' +
    '<span class="sh-prov-meta"><b>' + h(netName(n)) + '</b><small>' + h(n.model_name.split('/').pop() + ' · ' + netState(n)) + '</small></span>' +
    (main ? '<span class="sh-prov-check">' + shUI('check', 11) + '</span>' : '') + '</button>';
}

export function aiBody() {
  const on = networks().filter(n => hasKey(n.id));
  return '<div class="sh-providers">' + on.map(card).join('') +
    '<button type="button" class="sh-provider sh-net-add" data-sh-action="net-add"><span class="sh-prov-logo">' + shUI('plus', 15) + '</span>' +
    '<span class="sh-prov-meta"><b>Добавить нейросеть</b>' + (on.length ? '' : '<small>без неё приложение не пишет письма</small>') + '</span></button></div>' +
    (on.length > 1 ? toggleRow('llm.fallback_enabled', 'Если нейросеть не отвечает, пробовать другие подключённые', '', HUB.snap.llm.fallback_enabled) : '');
}
