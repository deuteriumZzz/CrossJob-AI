'use strict';
/* Анкета о себе и настройки Telegram. */

// Анкета о себе живёт в Настройках → hh → «Анкета о себе» (settings/drawers/profile.js).
const profSrc = () => JSON.parse(localStorage.getItem('cj-prof-src') || '[]');
ACT.profile = () => window.CJSettingsHub?.openProfile?.();
/* ---------- Telegram: переписки (сюда попадает всё, что отправлено с карточек) ---------- */
/* настройки парсера: те же ключи, стоп-слова и отсев, что уже есть на сервере */
async function tgSettings() {
  sheet('Telegram: отсев и парсер', `<div id="tgset">${spinner('Загружаю…')}</div>`);
  try {
    const [watch, s] = await Promise.all([tgApi('settings/telegram-watch'), tgApi('settings/telegram')]);
    const box = $('#tgset'); if (!box) return;
    const area = (name, label, list, ph = '') => `<label class="hint">${label}<textarea class="field" name="${name}" rows="3" placeholder="${esc(ph)}">${esc(list.join(', '))}</textarea></label>`;
    const num = (name, label, value) => `<label class="hint">${label}<input class="field" type="number" min="1" name="${name}" value="${value}"></label>`;
    const check = (name, label, on) => `<label class="row"><span class="t">${label}</span><input type="checkbox" name="${name}" ${on ? 'checked' : ''}></label>`;
    box.innerHTML = `<form class="stack" data-form="tg-set">
      <p class="t2 sm">${watch.running ? 'Парсер работает.' : 'Парсер сейчас не запущен, новые посты не приходят.'}</p>
      ${check('enabled', 'Собирать новые посты', watch.enabled)}
      ${area('keywords', 'Ключевые слова (через запятую)', watch.keywords, watch.default_keywords.join(', '))}
      ${area('stop_words', 'Стоп-слова', watch.stop_words)}
      ${check('llm_vacancy_filter', 'Отсеивать ИИ по целевой должности', s.llm_vacancy_filter)}
      ${num('max_post_age_days', 'Брать посты не старше, дней', s.max_post_age_days)}
      ${num('daily_message_limit', 'Сообщений в сутки, не больше', s.daily_message_limit)}
      <button class="btn red w">Сохранить</button></form>`;
    FORMS['tg-set'] = async f => {
      const words = name => f.elements[name].value.split(/[,\n]/).map(w => w.trim()).filter(Boolean);
      const enabled = f.elements.enabled.checked;
      try {
        await tgApi('settings/telegram', { llm_vacancy_filter: f.elements.llm_vacancy_filter.checked, max_post_age_days: +f.elements.max_post_age_days.value, daily_message_limit: +f.elements.daily_message_limit.value });
        await tgApi('settings/telegram-watch', { keywords: words('keywords'), stop_words: words('stop_words'), ...(enabled === watch.enabled ? {} : { enabled }) });
        close(); toast('Сохранено');
      } catch (e) { toast(e.message); }
    };
  } catch (e) { const box = $('#tgset'); if (box) box.innerHTML = hint(esc(e.message)); }
}
ACT['tg-settings'] = tgSettings;
