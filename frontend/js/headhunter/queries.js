'use strict';
/* Поисковые запросы и нажатие на сцену. */

function sceneTap() {
  if (!AG.ready) return;
  if (Scene.state === 'wait') openCaptcha();
  else if (AG.on) agentStop();
  else agentStart();
}
function openQueries() {
  sheet('Поисковые запросы', `<form class="inl query-form" data-form="qadd"><input class="field" name="q" placeholder="Например, Python-разработчик" autocomplete="off" aria-label="Новый запрос"><button class="btn red">${ic('plus', 16)} Добавить</button></form>
    ${hint('Без запросов агент берёт вакансии, которые hh рекомендует к резюме.')}<div class="card" id="ql"></div>`);
  renderQ(); agentCount();
}
function renderQ() {
  const l = $('#ql'); if (!l) return;
  l.innerHTML = D.queries.map((q, i) => `<div class="row qrow"><span class="t">${esc(q.q)}</span><span class="mono t2 ${q.n === null ? 'counting' : ''}">${q.n === null ? 'считаем…' : q.n === undefined ? '' : num(q.n)}</span><button type="button" class="sq sm" data-act="q-del" data-i="${i}" aria-label="Удалить запрос ${esc(q.q)}">${ic('x', 14)}</button></div>`).join('');
}
function addQuery(q) { q = q.trim(); if (q) { D.queries.push({ q }); renderQ(); agentStore(); agentCount(); } }
FORMS.captcha = f => {
  const value = f.c.value.trim();
  if (!value) { shake(f.c); return; }
  close(); Scene.note(false); Scene.set('run');
  hhApi('answer', { value }).catch(e => agentStop(e.message));
};
