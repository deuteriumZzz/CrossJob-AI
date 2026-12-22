/* Presentation helpers for the settings screens. Form names stay unchanged. */
const SETTINGS_CATEGORIES = {
  search: ['Ключевые слова', 'Что искать на площадке', 'search'],
  location: ['География', 'Города, регионы и переезд', 'globe'],
  conditions: ['Условия работы', 'Занятость, график и рабочие дни', 'bag'],
  experience: ['Опыт и уровень', 'Квалификация и требования к опыту', 'stats'],
  salary: ['Зарплата', 'Сумма, валюта и наличие зарплаты', 'card'],
  expertise: ['Профиль вакансии', 'Специализации, навыки и отрасли', 'filter'],
  publication: ['Публикация и порядок', 'Свежесть вакансий и сортировка', 'clock'],
  control: ['Дополнительные условия', 'Исключения, метки и режим запросов', 'cog'],
};

const SETTINGS_SUBGROUPS = {
  keywords: ['search', 'Ключевые слова', 'search_positions'],
  searchScope: ['search', 'Где искать ключевые слова', 'search_fields title_only'],
  locations: ['location', 'Города и регионы', 'locations location_ids search_locations city city_any'],
  relocation: ['location', 'Переезд', 'relocate reloc'],
  metro: ['location', 'Метро', 'metro'],
  map: ['location', 'Границы на карте', 'top_lat bottom_lat left_lng right_lng'],
  format: ['conditions', 'Формат работы', 'format_choice fmt remote hybrid onsite work_types'],
  employment: ['conditions', 'Тип занятости', 'employment_types employment_type employment_values job_types emp'],
  schedule: ['conditions', 'График работы', 'schedule work_schedule_by_days'],
  experience: ['experience', 'Опыт работы', 'levels qualification seniority experience experience_codes'],
  salaryMin: ['salary', 'Минимальная зарплата', 'salary salary_min min_salary'],
  salaryMax: ['salary', 'Максимальная зарплата', 'salary_max'],
  currency: ['salary', 'Валюта', 'salary_currency currency'],
  salaryPresence: ['salary', 'Указание зарплаты', 'only_with_salary only_salary'],
  specializations: ['expertise', 'Специализации и технологии', 'specialization_ids specializations search_tags'],
  skills: ['expertise', 'Навыки', 'skill_ids'],
  roles: ['expertise', 'Профессиональные роли', 'professional_role_ids function_ids'],
  industries: ['expertise', 'Отрасли', 'industry_ids industry'],
  companies: ['expertise', 'Компании', 'company_ids employer_ids'],
  excludedCompanies: ['control', 'Исключённые компании', 'excluded_employer_ids'],
  dates: ['publication', 'Даты публикации', 'date_from date_to'],
  freshness: ['publication', 'Свежесть вакансий', 'posted_within_days period'],
  sorting: ['publication', 'Сортировка', 'sort sort_by order_by sort_point_lat sort_point_lng'],
  requestMode: ['control', 'Режим запросов', 'careful'],
  exclusions: ['control', 'Исключения', 'stop no_magic exclude_agencies skip_tests'],
  features: ['control', 'Особенности вакансий', 'tags labels premium'],
};

function settingsSubgroup(name = '') {
  const key = name.replace(/^hh_native_/, '').replace(/^hh_/, '').replace(/^filter_/, '');
  return Object.entries(SETTINGS_SUBGROUPS).find(([, [, , names]]) => names.split(' ').includes(key))?.[0] || 'other';
}

function settingsCategory(name = '') {
  return SETTINGS_SUBGROUPS[settingsSubgroup(name)]?.[0] || 'control';
}

function hhLegacyCategory(fold = '', key = '') {
  if (['city', 'reloc', 'fmt'].includes(fold)) return 'location';
  if (fold === 'emp') return 'conditions';
  if (fold === 'rating' || ['unrated', 'accr'].includes(key)) return 'expertise';
  if (['stop', 'excl'].includes(fold)) return 'control';
  if (['min_salary', 'show_no_salary'].includes(key)) return 'salary';
  return 'control';
}

function organizeHHLegacyFilters(filters) {
  for (const pane of filters.querySelectorAll('[data-pane="fpane:vac"], [data-pane="fpane:comp"]')) {
    if (pane.dataset.organized) continue;
    pane.dataset.organized = '1';
    const groups = new Map();
    for (const child of [...pane.children]) {
      const key = child.querySelector('[data-k]')?.dataset.k || '';
      const category = hhLegacyCategory(child.dataset.fold, key);
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(child);
    }
    const fragment = document.createDocumentFragment();
    for (const [key, controls] of groups) {
      const [title, , glyph] = SETTINGS_CATEGORIES[key];
      const section = document.createElement('section');
      section.className = 'settings-legacy-group';
      section.dataset.category = key;
      const heading = document.createElement('h3');
      heading.className = 'settings-legacy-title';
      heading.innerHTML = '<span class="settings-group-icon" aria-hidden="true">' + ic(glyph, 18) + '</span>' + title;
      section.append(heading, ...controls);
      fragment.append(section);
    }
    pane.append(fragment);
  }
}

function bindPlatformScroller(switcher) {
  if (!switcher) return;
  const tabs = switcher.querySelector('.plats');
  const buttons = [...tabs.querySelectorAll('[data-plat-tab]')];
  const refresh = () => {
    const overflow = tabs.scrollWidth > tabs.clientWidth + 2;
    switcher.classList.toggle('has-overflow', overflow);
    switcher.querySelector('[data-direction="-1"]').disabled = tabs.scrollLeft <= 1;
    switcher.querySelector('[data-direction="1"]').disabled = tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 1;
  };
  switcher.querySelectorAll('[data-direction]').forEach(button => {
    button.onclick = () => tabs.scrollBy({ left: Number(button.dataset.direction) * tabs.clientWidth * .65, behavior: REDUCE ? 'auto' : 'smooth' });
  });
  tabs.addEventListener('scroll', refresh, { passive: true });
  tabs.addEventListener('keydown', event => {
    const current = buttons.indexOf(document.activeElement);
    const next = event.key === 'ArrowRight' ? (current + 1) % buttons.length :
      event.key === 'ArrowLeft' ? (current - 1 + buttons.length) % buttons.length :
      event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault(); buttons[next].click(); buttons[next].focus();
  });
  const reveal = () => {
    const active = tabs.querySelector('[aria-selected="true"]');
    if (!active) return;
    const left = active.offsetLeft, right = left + active.offsetWidth;
    if (left < tabs.scrollLeft) tabs.scrollTo({ left: left - 6, behavior: 'auto' });
    else if (right > tabs.scrollLeft + tabs.clientWidth) tabs.scrollTo({ left: right - tabs.clientWidth + 6, behavior: 'auto' });
    refresh();
  };
  tabs.addEventListener('click', () => requestAnimationFrame(reveal));
  const observer = new ResizeObserver(() => {
    if (!switcher.isConnected) { observer.disconnect(); return; }
    reveal();
  });
  observer.observe(tabs);
  requestAnimationFrame(reveal);
}

function markSettingsSaved(form) {
  if (!form) return;
  form.dataset.state = 'saved';
  const status = form.querySelector('.settings-save-status');
  if (status) status.textContent = 'Изменения сохранены';
}

function enhanceSettingsTokens(label) {
  const input = label.querySelector('input[type="text"][name]');
  if (!input || (input.name !== 'search_positions' && !label.textContent.includes('через запятую'))) return label;
  const title = label.firstChild.textContent.trim();
  const field = document.createElement('div');
  field.className = 'settings-token-field';
  const caption = document.createElement('span');
  caption.className = 'settings-token-label'; caption.textContent = title;
  const box = document.createElement('div'); box.className = 'settings-token-box';
  const tokens = document.createElement('div'); tokens.className = 'settings-tokens';
  const entry = document.createElement('input');
  entry.type = 'text'; entry.placeholder = 'Добавить и нажать Enter';
  entry.setAttribute('aria-label', 'Добавить: ' + title);
  entry.autocomplete = 'off';
  let values = input.value.split(',').map(s => s.trim()).filter(Boolean);
  input.type = 'hidden';
  const render = () => {
    tokens.replaceChildren();
    for (const value of values) {
      const chip = document.createElement('button'); chip.type = 'button';
      chip.className = 'settings-token'; chip.textContent = value + ' ×';
      chip.setAttribute('aria-label', 'Удалить ' + value);
      chip.onclick = () => { values = values.filter(v => v !== value); update(); entry.focus(); };
      tokens.append(chip);
    }
  };
  const update = () => {
    input.value = values.join(', ');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    render();
  };
  const commit = () => {
    const added = entry.value.split(',').map(s => s.trim()).filter(Boolean);
    entry.value = '';
    if (added.length) { values = [...new Set([...values, ...added])]; update(); }
  };
  entry.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); commit(); }
    else if (event.key === 'Backspace' && !entry.value && values.length) { values = values.slice(0, -1); update(); }
  });
  entry.addEventListener('blur', commit);
  entry.addEventListener('input', () => { if (entry.value.includes(',')) commit(); });
  label.closest('form')?.addEventListener('submit', commit, true);
  box.append(tokens, entry); field.append(caption, box, input); render();
  label.replaceWith(field);
  return field;
}

function appendSettingsSubgroups(body, controls, categoryTitle) {
  const subgroups = new Map();
  for (const { subgroup, element } of controls) {
    if (!subgroups.has(subgroup)) subgroups.set(subgroup, []);
    subgroups.get(subgroup).push(element);
  }
  for (const [key, elements] of subgroups) {
    const group = document.createElement('div');
    group.className = 'settings-subgroup';
    const title = document.createElement('h4');
    title.className = 'settings-subgroup-title';
    title.textContent = SETTINGS_SUBGROUPS[key]?.[1] || 'Другие параметры';
    if (title.textContent !== categoryTitle) group.append(title);
    for (const element of elements) {
      // Preserve the accessible label when the heading already names the field.
      const caption = element.querySelector('.settings-token-label') || element.querySelector('legend');
      if (caption && caption.textContent.trim() === title.textContent) caption.classList.add('settings-sr-only');
      if (element.matches('label.stack') && element.firstChild?.nodeType === 3 &&
          element.firstChild.textContent.trim() === title.textContent) {
        const hidden = document.createElement('span');
        hidden.className = 'settings-sr-only';
        hidden.textContent = element.firstChild.textContent;
        element.firstChild.replaceWith(hidden);
      }
      group.append(element);
    }
    body.append(group);
  }
}

function organizeSettingsForm(form) {
  if (!form || form.dataset.organized) return;
  form.dataset.organized = '1';
  const categories = new Map();
  const submit = form.querySelector('button[type="submit"]');
  for (const child of [...form.children]) {
    if (child === submit || child.classList.contains('platform-form-title')) {
      if (child !== submit) child.remove();
      continue;
    }
    const control = child.matches('[name]') ? child : child.querySelector('[name]');
    if (!control) continue;
    const category = settingsCategory(control.name);
    const subgroup = settingsSubgroup(control.name);
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push({
      subgroup,
      element: child.matches('label.stack') ? enhanceSettingsTokens(child) : child,
    });
  }
  const fragment = document.createDocumentFragment();
  for (const [key, [title, description, glyph]] of Object.entries(SETTINGS_CATEGORIES)) {
    const controls = categories.get(key);
    if (!controls?.length) continue;
    if (form.classList.contains('platform-filter-form') && form.dataset.site !== 'headhunter') {
      const section = document.createElement('section');
      section.className = 'settings-section';
      section.dataset.category = key;
      const heading = document.createElement('h2');
      heading.className = 'cap settings-section-title';
      heading.innerHTML = '<span class="settings-section-icon" aria-hidden="true">' + ic(glyph, 18) + '</span>' + title;
      const card = document.createElement('div');
      card.className = 'card settings-group-body';
      appendSettingsSubgroups(card, controls, title);
      section.append(heading, card);
      fragment.append(section);
      continue;
    }
    const group = document.createElement('details');
    group.className = 'settings-group';
    group.dataset.category = key;
    group.open = fragment.childElementCount < 2;
    const summary = document.createElement('summary');
    summary.innerHTML = '<span class="settings-group-icon" aria-hidden="true">' + ic(glyph, 19) + '</span>' +
      '<span class="settings-group-heading"><strong>' + title + '</strong><small>' + description + '</small></span>' +
      '<span class="settings-group-count">' + controls.length + '</span><span class="settings-group-chevron">' + ic('chev', 18) + '</span>';
    const body = document.createElement('div');
    body.className = 'settings-group-body';
    appendSettingsSubgroups(body, controls, title);
    group.append(summary, body);
    fragment.append(group);
  }
  const footer = document.createElement('div');
  footer.className = 'settings-save-bar';
  const status = document.createElement('span');
  status.className = 'settings-save-status';
  status.setAttribute('role', 'status');
  status.textContent = 'Параметры площадки';
  footer.append(status);
  if (submit) footer.append(submit);
  form.append(fragment, footer);
  form.addEventListener('change', () => {
    form.dataset.state = 'dirty';
    status.textContent = 'Есть несохранённые изменения';
  });
  form.addEventListener('input', () => {
    form.dataset.state = 'dirty';
    status.textContent = 'Есть несохранённые изменения';
  });
}
