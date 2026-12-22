/* Общие настройки используют отдельные API приложения и площадок. */
function mountGeneralSettings(wrap) {
  if ($('[data-general-settings]', wrap)) return;
  const first = $('[data-plat="all"]', wrap);
  if (!first) return;
  first.insertAdjacentHTML('beforebegin',
    '<section data-plat="all" data-general-settings="ai"><h2 class="cap">Нейросети</h2><div class="card pad general-settings-card" data-general-host="ai">Загрузка…</div></section>' +
    '<section data-plat="all" data-general-settings="selection"><h2 class="cap">Отбор вакансий</h2><div class="card pad general-settings-card" data-general-host="selection">Загрузка…</div></section>' +
    '<section data-plat="all" data-general-settings="letters"><h2 class="cap">Сопроводительные письма</h2><div class="card pad general-settings-card" data-general-host="letters">Загрузка…</div></section>');
}

function generalStatus(form, message, state = '') {
  const status = $('.general-status', form);
  if (status) { status.textContent = message; status.dataset.state = state; }
  form.dataset.state = state;
}

function generalFormState(form) {
  form.addEventListener('input', () => generalStatus(form, 'Есть несохранённые изменения', 'dirty'));
  form.addEventListener('change', () => generalStatus(form, 'Есть несохранённые изменения', 'dirty'));
}

function generalFooter() {
  return '<div class="general-footer"><span class="general-status" role="status">Настройки загружены</span><button class="btn red" type="submit">Сохранить</button></div>';
}

function renderGeneralAI(host, data) {
  AG.ai = data;
  renderInlineAiPanel(host);
}

function renderGeneralSelection(host, data) {
  host.innerHTML = '<form class="general-form">' +
    '<p class="general-description">Общие пороги оценки для автоматического поиска на площадках. У HH свои правила отбора.</p>' +
    '<label class="stack">Минимальная оценка<input class="field" name="min" type="number" min="0" max="10" step="0.1" required></label>' +
    '<label class="stack">Уверенное совпадение<input class="field" name="strong" type="number" min="0" max="10" step="0.1" required></label>' +
    '<p class="general-description">Шкала от 0 до 10. Ниже минимальной оценки отклик пропускается.</p>' + generalFooter() + '</form>';
  const form = $('form', host), e = form.elements;
  e.min.value = data.job_min_score; e.strong.value = data.job_suitability_score;
  generalFormState(form);
  form.onsubmit = async event => {
    event.preventDefault();
    const min = Number(e.min.value), strong = Number(e.strong.value);
    if (min > strong) return generalStatus(form, 'Минимальная оценка не может быть выше уверенного совпадения', 'error');
    const button = $('button[type="submit"]', form); button.disabled = true;
    try {
      await tgApi('settings/limits', { job_min_score: min, job_suitability_score: strong });
      generalStatus(form, 'Сохранено', 'saved');
    } catch (error) { generalStatus(form, error.message, 'error'); }
    finally { button.disabled = false; }
  };
}

function renderGeneralLetters(host, data) {
  const styles = { memorable: 'Запоминающийся', neutral: 'Нейтральный', classic: 'Классический' };
  host.innerHTML = '<form class="general-form">' +
    '<p class="general-description">Общий стиль и дополнительные инструкции для писем на площадках.</p>' +
    '<fieldset class="general-style-picks"><legend>Стиль письма</legend>' +
    Object.entries(styles).map(([key, title]) => '<label><input type="radio" name="style" value="' + esc(key) + '"' + (key === data.cover_letter_style ? ' checked' : '') + '><span>' + esc(title) + '</span></label>').join('') +
    '</fieldset><label class="stack">Инструкции для ИИ<textarea class="field" name="prompt" rows="5" maxlength="8000" placeholder="Например, пиши кратко и упоминай только подтверждённый опыт"></textarea></label>' +
    '<p class="general-description">Инструкции дополняют выбранный стиль. Оставьте поле пустым для стандартного поведения.</p>' + generalFooter() + '</form>';
  const form = $('form', host); form.elements.prompt.value = data.cover_letter_prompt || '';
  generalFormState(form);
  form.onsubmit = async event => {
    event.preventDefault();
    const button = $('button[type="submit"]', form); button.disabled = true;
    try {
      await tgApi('settings/limits', { cover_letter_style: form.elements.style.value, cover_letter_prompt: form.elements.prompt.value.trim() });
      ST.letter_style = form.elements.style.value; ST.letter_prompt = form.elements.prompt.value.trim();
      agentStore(); generalStatus(form, 'Сохранено', 'saved');
    } catch (error) { generalStatus(form, error.message, 'error'); }
    finally { button.disabled = false; }
  };
}

function loadGeneralSettings(refresh = false) {
  for (const [key, endpoint, render] of [
    ['ai', 'hh/ai', renderGeneralAI], ['letters', 'settings/limits', renderGeneralLetters],
    ['selection', 'settings/limits', renderGeneralSelection],
  ]) {
    const host = $('[data-general-host="' + key + '"]');
    if (!host || (host.dataset.loaded && (!refresh || $('[data-state="dirty"]', host) || $('[name="key"]', host)?.value))) continue;
    host.dataset.loaded = '1';
    tgApi(endpoint).then(data => render(host, data)).catch(error => {
      delete host.dataset.loaded;
      host.replaceChildren();
      const text = document.createElement('p'); text.textContent = error.message;
      const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn';
      retry.textContent = 'Повторить'; retry.onclick = loadGeneralSettings; host.append(text, retry);
    });
  }
}
