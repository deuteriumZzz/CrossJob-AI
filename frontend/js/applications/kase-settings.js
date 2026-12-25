/* Настройки Кейса: зарплата для ответов (в рублях и для зарубежных форм), кто отправляет анкеты, резюме, чему научился и вход для анкет. */

import { esc, icon } from './common.js';
import { CH } from './chat-data.js';
import { post } from './detail.js';
import { toast } from './toast.js';

Object.assign(ST, { form_mode: 'me', form_conf: '80', form_unknown: true }); // настоящие — с сервера

const FORM_MODES = [['me', 'Только после меня', 'Заполню анкету, а отправите её вы.'],
  ['sure', 'Сам, если уверен', 'Уверенные уходят сразу, остальные ждут вашей проверки.', 'СОВЕТУЕМ'],
  ['agent', 'Всегда сам', 'Отправлю всё, что смогу заполнить.']];

export function takeFormSettings(s) { if (s) Object.assign(ST, s, { form_conf: String(s.form_conf) }); }

// кто нажмёт «Отправить» — одной строкой для карточки анкеты
export function whoSends() { return ST.form_mode === 'me' ? 'отправите вы' : ST.form_mode === 'agent' ? 'отправит сам' : 'отправит сам, если уверен'; }

function learnedHtml(list) {
  if (!list.length) return '<p class="hint">Пока ничего. Допишите ответ в карточке анкеты или в окне Chrome — в следующей анкете Кейс ответит сам.</p>';
  return '<div class="card ks-learned">' + list.map((x, i) => '<div class="ks-qa"><label><span>' + esc(x.question) + '</span><input class="field" data-ks-a="' + i + '" value="' + esc(x.answer) + '"></label>' +
    '<button type="button" class="sq" data-ks-forget="' + i + '" title="Забыть ответ" aria-label="Забыть ответ: ' + esc(x.question) + '">' + icon('close', 14) + '</button></div>').join('') + '</div>';
}

// обязательный вопрос формы LinkedIn, на который в резюме нет ответа: агент не выдумывает
function questionsHtml(list) {
  if (!list.length) return '';
  return '<div class="cap">НУЖЕН ВАШ ОТВЕТ · ' + list.length + '</div><p class="hint">Это спросили формы LinkedIn. Ответите один раз, дальше агент справится сам.</p>' +
    '<div class="card ks-learned">' + list.map((x, i) => '<div class="ks-qa"><label><span>' + esc(x.question) + (x.company ? ' · ' + esc(x.company) : '') + '</span>' +
    (x.options.length ? '<select class="field" data-ks-q="' + i + '"><option value="">Выберите</option>' + x.options.map(o => '<option>' + esc(o) + '</option>').join('') + '</select>'
      : '<input class="field" data-ks-q="' + i + '">') + '</label></div>').join('') + '</div>';
}

let data = null, profile = null; // анкета о себе: вопрос → ответ

// только для ответов: на поиск и отбор вакансий не влияет
function salaryHtml() {
  const abroad = data.abroad;
  return cap('ЗАРПЛАТА ДЛЯ ОТВЕТОВ') + '<p class="hint">Рублёвую сумму Кейс называет на российских площадках. На поиск и отбор вакансий она не влияет.</p>' +
    '<div class="card ks-learned"><div class="ks-qa"><label><span>Ожидаемая зарплата, ₽</span><input class="field" data-ks-salary maxlength="100" placeholder="Например, от 150 000 на руки" value="' + esc(profile.salary || '') + '"></label></div>' +
    '<div class="ks-qa"><label><span>Для Линка: за рубежом, $ до вычета налогов</span><input class="field" data-ks-abroad maxlength="60" inputmode="numeric" placeholder="5000 в месяц или 60000 в год" value="' + esc(abroad.salary) + '"></label></div></div>' +
    '<p class="hint">Её Линк называет в анкетах LinkedIn и сам пересчитывает в валюту и период, о которых спросят. Меньше 12 000 считает суммой за месяц, больше — за год.</p>' +
    (abroad.rows.length ? '<div class="ks-pay">' + abroad.rows.map(r => '<div><span>' + esc(r.country) + '</span><b>' + esc(r.sum) + ' ' + esc(r.currency) + '</b><small>' + esc(r.period) + '</small></div>').join('') + '</div>' : '') +
    '<button type="button" class="lnk" data-ks-profile>Переезд, срок выхода и другое — в «Анкете о себе»</button>';
}

function paint(box) {
  const learned = data.learned;
  box.innerHTML = salaryHtml() + cap('КТО ОТПРАВЛЯЕТ АНКЕТУ') + '<p class="hint">Планшет на сайтах компаний поступает так же.</p>' + radio('form_mode', FORM_MODES) +
    '<div data-ks-auto' + (ST.form_mode === 'me' ? ' hidden' : '') + '><div class="fm-conf"' + (ST.form_mode === 'sure' ? '' : ' hidden') + '><span class="cap">УВЕРЕННОСТЬ ОТ</span>' + seg('form_conf', [['80', '80%'], ['90', '90%'], ['95', '95%']]) + '</div>' +
    '<div class="card">' + tgRow('form_unknown', 'Незнакомые формы тоже сам', 'Если выключить, первую анкету с нового адреса Кейс покажет вам.') + '</div></div>' +
    cap('МОИ РЕЗЮМЕ') + '<p class="hint">Те же, что в Настройках: замените здесь, и они сменятся везде. На русскую анкету Кейс отвечает по русскому, на английскую по английскому.</p><div class="sh-embed">' + window.CJSettingsHub.resumeCards() + '</div>' +
    questionsHtml(data.questions || []) +
    '<div class="cap">ЧЕМУ НАУЧИЛСЯ' + (learned.length ? ' · ' + learned.length : '') + '</div>' + learnedHtml(learned) +
    cap('ВХОД ДЛЯ АНКЕТ') + '<p class="hint">Некоторые формы открываются только после входа. «Выйти» удаляет оба входа.</p><div class="card" id="fmAuth" data-platform-auth="google yandex"></div>';
  window.renderPlatformAuth(box.querySelector('#fmAuth'));
}

async function loadProfile() {
  const r = await fetch('/api/hh/profile', { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Не удалось загрузить анкету о себе');
  return (await r.json()).values;
}

async function loadSetup() {
  const r = await fetch('/api/forms/setup', { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Не удалось загрузить настройки');
  return r.json();
}

ACT['kase-set'] = async () => {
  sheet('Настройки Кейса', '<div id="kaseSet">' + spinner('Загружаю…') + '</div>', { sub: 'ответы в чатах, анкеты и формы LinkedIn' });
  const box = document.getElementById('kaseSet');
  const send = async (path, body) => {
    try { data = await post('/api/forms/' + path, body); saved(); } catch (e) { toast(e.message); return false; }
    CH.learned = data.learned.length;
    return true;
  };
  box.addEventListener('change', async e => {
    const a = e.target.dataset.ksA, q = e.target.dataset.ksQ;
    if ('ksSalary' in e.target.dataset || 'ksAbroad' in e.target.dataset) {
      const key = 'ksSalary' in e.target.dataset ? 'salary' : 'salary_abroad';
      try {
        const fresh = await post('/api/hh/profile', { ...await loadProfile(), [key]: e.target.value.trim() });
        profile = fresh.values;
        window.CJSettingsHub.setProfile(fresh); // иначе «Анкета о себе» вернёт старую сумму
        saved();
        if (key === 'salary_abroad') { data = await loadSetup(); paint(box); }
      } catch (err) { toast(err.message); }
    }
    if (q && e.target.value.trim() && await send('learned', { question: data.questions[+q].question, answer: e.target.value.trim() })) paint(box);
    if (a && await send('learned', { question: data.learned[+a].question, answer: e.target.value.trim() })) paint(box);
  });
  box.addEventListener('click', async e => {
    const f = e.target.closest('[data-ks-forget]');
    if (f && await send('learned', { question: data.learned[+f.dataset.ksForget].question, answer: '' })) paint(box);
    if (e.target.closest('[data-ks-profile]')) { closeAll(); window.CJSettingsHub.openProfile(); }
  });
  try {
    data = await loadSetup();
    profile = await loadProfile();
  } catch (e) { box.innerHTML = hint(esc(e.message)); return; }
  takeFormSettings(data.settings);
  if (box.isConnected) paint(box);
};

// режим хранится в конфиге (direct.form_*): после щелчка ST уже обновлён — отправляем
document.addEventListener('click', e => {
  const k = e.target.closest('#kaseSet [data-k^="form_"]');
  if (!k || !e.target.closest('button')) return;
  setTimeout(async () => {
    const auto = document.querySelector('[data-ks-auto]'), conf = document.querySelector('#kaseSet .fm-conf');
    if (auto) auto.hidden = ST.form_mode === 'me';
    if (conf) conf.hidden = ST.form_mode !== 'sure';
    try { await post('/api/forms/settings', { form_mode: ST.form_mode, form_conf: +ST.form_conf, form_unknown: !!ST.form_unknown }); saved(); } catch (err) { toast(err.message); }
  }, 0);
});
