/* Линк, агент LinkedIn: плашка наверху «Общения» и меню по нажатию — что делает, что заполнил последним,
   какие вопросы ждут вас (/api/linkedin/agent). Слова о работе — те же, что на карточках Главной (home/doing.js). */

import { esc, fmtDate, icon, plural } from './common.js';
import { buddy } from './buddy.js';
import { post } from './detail.js';
import { toast } from './toast.js';

const MOOD = { ok: 'done', no: 'oops' };
const STATE = { sent: ['Отправил', 'ok'], ready: ['Заполнил, не отправлял', 'wait'], need_answer: ['Ждёт вашего ответа', 'no'], asks_documents: ['Отсеял: просят документы', 'no'],
  no_button: ['Отклик уже закрыт', ''], closed: ['Отклик уже закрыт', ''], no_modal: ['Анкета не открылась', ''], resume_not_attached: ['Резюме не прикрепилось', 'no'] };
const stateOf = f => STATE[f.state] || ['Анкета не поддалась', 'no'];

let data = null, sig = '', timer = 0;

// что делает прямо сейчас: [настроение, заголовок, вакансия]
function said() {
  if (!data.now) return ['idle', 'Жду хода LinkedIn', 'Проснусь, когда поиск дойдёт до LinkedIn'];
  const t = doingText(data.now);
  return [MOOD[t.tone] || 'work', t.title, t.job];
}

function questionsHtml(list) {
  if (!list.length) return '<p class="lk-calm">' + icon('check', 15) + 'От вас ничего не нужно</p>';
  return '<p class="hint">Этого нет в вашем резюме, а выдумывать Линк не будет. Ответите один раз, дальше он справится сам.</p><div class="card ks-learned">' +
    list.map((x, i) => '<div class="ks-qa"><label><span>' + esc(x.question) + (x.company ? ' · ' + esc(x.company) : '') + '</span>' +
      (x.options.length ? '<select class="field" data-lk-q="' + i + '"><option value="">Выберите</option>' + x.options.map(o => '<option>' + esc(o) + '</option>').join('') + '</select>'
        : '<input class="field" data-lk-q="' + i + '" placeholder="Ваш ответ">') + '</label></div>').join('') + '</div>';
}

const answersHtml = rows => '<dl class="lk-ans">' + rows.map(([q, a], i) => '<div style="--i:' + i + '"' + (a ? '' : ' class="is-miss"') + '><dt>' + esc(q) + '</dt><dd>' + (a ? icon('check', 12) + esc(a) : 'нужен ваш ответ') + '</dd></div>').join('') + '</dl>';

function formHtml(f, open) {
  const [word, tone] = stateOf(f), rows = [...Object.entries(f.answers), ...f.missing.map(q => [q, ''])];
  return '<details class="lk-form"' + (open ? ' open' : '') + '><summary>' + coLogo(f.company, '', 32) + '<span><b>' + esc(f.company) + '</b><small>' + esc(f.title) + '</small></span>' +
    '<em class="t-' + tone + '">' + word + '<small>' + esc(fmtDate(f.at, true)) + '</small></em></summary>' +
    (rows.length ? answersHtml(rows) : '<p class="hint">Ответы Линк записывает с этой версии, для этой анкеты их нет.</p>') +
    '<a class="lnk" href="' + esc(f.link) + '" target="_blank" rel="noopener noreferrer">Вакансия ' + icon('up', 11) + '</a></details>';
}

function menuHtml() {
  const [mood, title, text] = said(), forms = data.forms, known = forms[0] && Object.keys(forms[0].answers).length;
  return '<div class="lk-hero">' + buddy('linkedin', mood, 'Линк') + '<div class="lk-say"><b>' + esc(title) + '</b>' + (text ? '<p>' + esc(text) + '</p>' : '') + '</div></div>' +
    '<div class="lk-facts"><span><b class="mono">' + data.sent + '</b>' + plural(data.sent, 'отклик ушёл', 'отклика ушло', 'откликов ушло').replace(/^\d+ /, '') + '</span>' +
    '<span><b class="mono">' + data.learned + '</b>' + plural(data.learned, 'ответ помнит', 'ответа помнит', 'ответов помнит').replace(/^\d+ /, '') + '</span>' +
    '<span' + (data.questions.length ? ' class="warn"' : '') + '><b class="mono">' + data.questions.length + '</b>ждут вас</span></div>' +
    '<div class="cap">НУЖНЫ ВЫ</div>' + questionsHtml(data.questions) +
    '<div class="cap">ЗАПОЛНИЛ ПОСЛЕДНИМ</div>' + (forms.length ? forms.map((f, i) => formHtml(f, !i && known)).join('') : '<p class="hint">Анкет ещё не было.</p>') +
    (!known && data.recent.length ? '<div class="cap">ЧТО ОТВЕЧАЛ В АНКЕТАХ</div>' + answersHtml(data.recent.map(r => [r.question, r.answer])) : '') +
    '<button type="button" class="lnk" data-act="kase-set">Зарплата для зарубежных анкет и выученные ответы</button>';
}

async function refresh() {
  clearTimeout(timer);
  const box = document.getElementById('linkMenu');
  if (!box) return;
  try {
    const r = await fetch('/api/linkedin/agent', { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('Не удалось узнать, что делает Линк');
    data = await r.json();
    const now = JSON.stringify(data);
    // пока вы пишете ответ, меню под руками не перерисовываем
    if (now !== sig && !(box.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName))) {
      const open = [...box.querySelectorAll('.lk-form')].map(d => d.open);
      box.classList.toggle('is-fresh', !sig);
      sig = now; box.innerHTML = menuHtml();
      if (open.length) box.querySelectorAll('.lk-form').forEach((d, i) => { d.open = !!open[i]; });
    }
  } catch (e) { if (!sig) box.innerHTML = hint(esc(e.message)); }
  timer = setTimeout(refresh, document.hidden ? 15000 : 3000);
}

ACT['link-open'] = () => {
  sig = '';
  sheet('Линк', '<div id="linkMenu" class="lk">' + spinner('Загружаю…') + '</div>', { sub: 'агент LinkedIn' });
  document.getElementById('linkMenu').addEventListener('change', async e => {
    const i = e.target.dataset.lkQ, answer = e.target.value.trim();
    if (!i || !answer) return;
    try { await post('/api/forms/learned', { question: data.questions[+i].question, answer }); toast('Линк запомнил ответ'); } catch (err) { toast(err.message); return; }
    e.target.blur();
    refresh();
  });
  refresh();
};
