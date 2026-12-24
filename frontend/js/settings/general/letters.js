/* Общие настройки: письма и уведомления. */

import { shIcon } from '../icons.js';
import { HUB } from '../state.js';
import { h, q } from '../helpers.js';
import { api } from '../api.js';
import { fieldLabel, hintLine, inputField, pills, textareaField } from '../controls.js';
import { currentTheme } from './index.js';

// I/L12/L13: одни настройки писем для всех площадок, включая hh.ru
export function lettersBody() {
  const l = HUB.snap.limits;
  const labels = l.cover_letter_style_labels || {};
  const labelOf = (id) => (labels[id] || id).split('(')[0].trim();
  const styles = ['neutral', 'memorable', 'classic'].map(id => [id, labelOf(id)]);
  const cur = l.cover_letter_style || 'neutral';
  const hint = (labels[cur] || '').match(/\(([^)]+)\)/);
  const own = l.cover_letter_mode === 'own';
  const body = own
    ? textareaField('limits.cover_letter_own', l.cover_letter_own || '', 7, 'Здравствуйте! Меня заинтересовала вакансия…', 'Текст письма', { right: '<span class="sh-field-hint">уйдёт без изменений</span>' })
    : '<div class="sh-field">' + fieldLabel('Стиль', '<span class="sh-field-hint">' + h(hint ? hint[1] : '') + '</span>') + pills('limits.cover_letter_style', styles, cur, false) + '</div>' +
      '<div class="sh-field">' + fieldLabel('Тон') + pills('limits.cover_letter_tone', [['business', 'Деловой'], ['natural', 'Естественный'], ['lively', 'Живой']], l.cover_letter_tone || 'natural', false) + '</div>' +
      textareaField('limits.cover_letter_prompt', l.cover_letter_prompt || '', 4, 'Например: пишу коротко, без восклицаний, на «вы»…', 'Как вы пишете', {}) +
      inputField('limits.cover_letter_notes', l.cover_letter_notes || '', { labelTop: 'Пожелания', placeholder: 'Например: упоминай удалёнку, не пиши про зарплату' });
  return '<div class="sh-field">' + fieldLabel('Кто пишет письмо') + pills('limits.cover_letter_mode', [['ai', 'ИИ под вакансию'], ['own', 'Свой текст']], own ? 'own' : 'ai', false) + '</div>' +
    body +
    textareaField('limits.cover_letter_contacts', l.cover_letter_contacts || '', 2, 'Телеграм: @nickname\nGitHub: github.com/…', 'Контакты в конце письма', { right: '<span class="sh-field-hint">до 300 символов</span>' }) +
    hintLine('letter', 'Контакты добавляются к письму слово в слово, на всех площадках.') +
    '<button type="button" class="sh-btn" data-sh-action="letter-preview">' + shIcon('sparkles', 15) + 'Показать пример на настоящей вакансии</button>' +
    '<div id="shLetterPreview" aria-live="polite"></div>';
}

export async function letterPreview(btn) {
  const box = q('#shLetterPreview', HUB.root);
  if (!box) return;
  btn.disabled = true;
  box.innerHTML = '<div class="sh-hint-line">' + shIcon('sparkles', 14) + '<span>Пишу письмо… никуда не отправляется</span></div>';
  try {
    const r = await api('/api/settings/letter-preview', 'POST', {});
    box.innerHTML = '<div class="sh-letter-sample"><div class="sh-field-hint">' + h(r.title) + (r.company ? ' · ' + h(r.company) : '') + '</div><p>' + h(r.text) + '</p></div>';
  } catch (e) {
    box.innerHTML = '<div class="sh-hint-line">' + shIcon('info', 14) + '<span>' + h(e.message || 'Не получилось') + '</span></div>';
  } finally { btn.disabled = false; }
}

export function notesBody() {
  return '<div class="sh-split">' +
    '<div class="sh-field">' + fieldLabel('Тема приложения') +
    '<div class="sh-seg" data-sh-group="app-theme">' +
    [['dark', 'Тёмная', 'moon'], ['light', 'Светлая', 'sun'], ['sys', 'Системная', 'monitor']].map(function (t) {
      const on = currentTheme() === t[0];
      return '<button type="button" class="' + (on ? 'on' : '') + '" data-sh-action="set-theme" data-theme="' + t[0] + '" aria-pressed="' + on + '">' + h(t[1]) + '</button>';
    }).join('') + '</div>' + '</div>' +
    '<div class="sh-field">' + fieldLabel('Первая настройка') +
    '<button type="button" class="sh-btn" data-sh-action="first-run">' + shIcon('sparkles', 15) + 'Пройти заново</button></div>' +
    '</div>' +
    '<div class="sh-field">' + fieldLabel('Данные') +
    '<button type="button" class="sh-btn" data-act="safety">' + shIcon('shield', 15) + 'Копии и автозапуск</button></div>';
}
