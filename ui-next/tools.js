'use strict';
/* Все команды hh-applicant-tool: список и формы строятся по схеме самого
   модуля (/api/hh/commands), поэтому здесь нет ни одного зашитого параметра. */
const TOOLS = { schema: null, run: 0 };
const TOOL_NAMES = {
  'apply-vacancies': 'Отклики на вакансии', 'reply-chats': 'Автоответчик в чатах',
  'clear-negotiations': 'Очистка откликов и отказов', 'update-resumes': 'Поднять резюме',
  'list-resumes': 'Мои резюме', whoami: 'Мой аккаунт', authorize: 'Вход в hh',
  logout: 'Выход из hh', 'call-api': 'Запрос к API hh', config: 'Конфигурация модуля', log: 'Журнал',
};
const TOOL_READ_ONLY = ['whoami', 'list-resumes', 'log'];

function toolField(a, scope) {
  const id = `t-${scope}-${a.dest}`, name = `${scope}.${a.dest}`;
  const label = `<label class="sm" for="${id}"><b class="mono">${esc(a.flag || a.dest)}</b><br><span class="t2">${esc(a.help)}</span></label>`;
  const preset = a.dest === 'dry_run' ? 'yes' : ''; // настоящие отклики — только осознанно
  if (a.kind === 'flag' || a.kind === 'bool' || (a.kind === 'choice' && a.choices.length)) {
    const options = a.kind === 'choice' ? a.choices.map(c => [c, c]) : a.kind === 'bool' ? [['yes', 'да'], ['no', 'нет']] : [['yes', 'да']];
    return `${label}<select class="field" id="${id}" name="${name}"><option value="">по умолчанию</option>${options.map(([v, t]) => `<option value="${esc(v)}" ${v === preset ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  }
  if (a.kind === 'list') return `${label}<textarea class="field" id="${id}" name="${name}" rows="2" placeholder="${a.flag ? 'через пробел или запятую' : 'по одному на строку'}"></textarea>`;
  return `${label}<input class="field" id="${id}" name="${name}" ${a.dest === 'password' ? 'type="password"' : ''} autocomplete="off">`;
}

async function toolList() {
  sheet('Все функции hh', `<div id="tl">${spinner('Читаю команды модуля…')}</div>`, { sub: 'всё, что умеет hh-applicant-tool' });
  try {
    TOOLS.schema ||= await hhApi('commands');
  } catch (e) { toast(e.message); return; }
  const l = $('#tl');
  if (l) l.innerHTML = `<div class="card">${TOOLS.schema.commands.map(c => navRow('tool:' + c.name, TOOL_NAMES[c.name] || c.name, '', esc(c.help.split('\n')[0]))).join('')}</div>`;
  TOOLS.schema.commands.forEach(c => { ACT['tool:' + c.name] = () => toolForm(c); });
}

function toolForm(c) {
  if (AG.on) return toast('Сначала остановите поиск: нажмите на сцену');
  sheet(TOOL_NAMES[c.name] || c.name, `<form class="stack" data-form="tool">
      <input type="hidden" name="cmd" value="${esc(c.name)}">
      ${c.args.map(a => toolField(a, 'args')).join('')}
      <details><summary class="t2 sm">Общие параметры модуля</summary><div class="stack">${TOOLS.schema.common.map(a => toolField(a, 'common')).join('')}</div></details>
      <button class="btn red w">Выполнить</button></form>`, { sub: c.help.split('\n')[0] });
}

async function toolRun(body) {
  const run = ++TOOLS.run;
  sheet(TOOL_NAMES[body.name] || body.name, `<pre class="sm" id="tout" style="overflow-x:auto;margin:0"></pre>
    <div id="task"></div><button type="button" class="btn w" data-act="tool-stop">Остановить</button>`);
  let seen = 0, asked = '';
  try {
    let st = await hhApi('run', body);
    for (;;) {
      const out = $('#tout');
      if (run !== TOOLS.run) return;
      if (!out) return hhApi('cancel', {}); // окно закрыли
      st.events.forEach(e => out.append((e.line ?? e.notice ?? '') + '\n'));
      seen += st.events.length;
      if (['captcha', 'code', 'input'].includes(st.stage) && asked !== st.stage + (st.image || st.prompt || '')) {
        asked = st.stage + (st.image || st.prompt || '');
        $('#task').innerHTML = `<form class="inl" data-form="tool-answer">${st.image ? `<img src="data:image/png;base64,${st.image}" alt="Капча hh" style="max-width:100%">` : ''}
          <input class="field" name="v" placeholder="${esc(st.prompt || (st.stage === 'code' ? 'Код из SMS' : 'Текст с картинки'))}" autocomplete="off" aria-label="Ответ"><button class="btn">Отправить</button></form>`;
      }
      if (st.stage === 'error') { out.append('Ошибка: ' + st.error); break; }
      if (st.stage === 'done') { out.append(seen ? 'Готово' : 'Готово, модуль ничего не вывел'); break; }
      if (st.stage === 'idle') break;
      await wait(1000);
      st = await hhApi('status?since=' + seen);
    }
  } catch (e) { toast(e.message); }
}

FORMS.tool = f => {
  const body = { name: f.elements.cmd.value, args: {}, common: {} };
  const c = TOOLS.schema.commands.find(x => x.name === body.name);
  [['args', c.args], ['common', TOOLS.schema.common]].forEach(([scope, list]) => list.forEach(a => {
    let v = f.elements[`${scope}.${a.dest}`].value.trim();
    if (!v) return;
    if (a.kind === 'flag' || a.kind === 'bool') v = v === 'yes';
    body[scope][a.dest] = v;
  }));
  const readOnly = TOOL_READ_ONLY.includes(body.name) && !body.args.clear;
  if (!readOnly) {
    const real = body.name === 'apply-vacancies' && body.args.dry_run !== true;
    if (!confirm(real ? 'Это настоящие отклики работодателям, отменить их нельзя. Отправить?' : `Выполнить «${TOOL_NAMES[body.name] || body.name}»? Команда может изменить данные на hh или на этом компьютере.`)) return;
    body.confirm = true;
  }
  toolRun(body);
};
FORMS['tool-answer'] = f => {
  hhApi('answer', { value: f.elements.v.value }).catch(e => toast(e.message));
  $('#task').innerHTML = '';
};
ACT['tool-stop'] = () => { hhApi('cancel', {}).catch(() => {}); toast('Остановлено'); };
ACT.tools = toolList;
