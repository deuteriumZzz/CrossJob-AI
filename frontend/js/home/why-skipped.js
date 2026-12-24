'use strict';
/* «Почему не откликнулся?» и ввод капчи. */

/* «Почему не откликнулся»: ищем вакансию в журнале откликов и в отсеянном hh */
function openWhy() {
  sheet('Почему не откликнулся?', `<form class="inl" data-form="why"><input class="field" name="u" placeholder="Ссылка на вакансию" autocomplete="off" autofocus aria-label="Ссылка на вакансию"><button class="btn red">Проверить</button></form><div id="whyR" aria-live="polite"></div>`);
}
const SKIP_WHY = { skipped_requirements: 'Не прошла ваши требования.', skipped_easy_apply_failed: 'Форма отклика не открылась.', skipped_closed_posting: 'Вакансию закрыли.' };
const whyCard = (cls, icon, title, about, why, foot = '') => `<div class="card pad res ${cls}"><div class="rh">${ic(icon, 18)} ${title}</div>${about ? `<p>${esc(about)}</p>` : ''}${why ? `<p class="t2">${esc(why)}</p>` : ''}${foot}</div>`;
async function whyCheck(u) {
  const r = $('#whyR'); if (!r) return;
  if (!/\d{4,}/.test(u)) { shake($('#layer [name=u]')); r.innerHTML = hint('Нужна ссылка на страницу вакансии.'); return; }
  r.innerHTML = spinner('Ищу в журнале…');
  try {
    const get = p => fetch(p).then(x => { if (!x.ok) throw new Error('Сервер не ответил'); return x.json(); });
    const [log, cut] = await Promise.all([get('/api/applications?link=' + encodeURIComponent(u)), get('/api/hh/skipped?days=30')]);
    const id = u.match(/vacancy\/(\d+)/)?.[1], e = log[log.length - 1], sk = id && cut.find(x => String(x.url).endsWith('/' + id));
    if (e && !e.status.startsWith('skipped_')) r.innerHTML = whyCard('ok', 'check', 'Отклик отправлен', `${e.title} · ${e.company}`, new Date(e.applied_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }));
    else if (e) {
      r.innerHTML = whyCard('no', 'x', 'Агент пропустил', `${e.title} · ${e.company}`, [SKIP_WHY[e.status], e.score == null ? '' : `Оценка ${e.score} из 10.`, ...(e.gaps || [])].filter(Boolean).join(' '), e.apply_anyway ? '<p class="t2">Откликнется, когда снова увидит вакансию.</p>' : '<button type="button" class="btn red w" data-act="why-apply">Всё равно откликнуться</button>');
      ACT['why-apply'] = async b => {
        b.disabled = true;
        const x = await fetch('/api/applications/apply-anyway', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: e.source, external_id: e.external_id }) }).catch(() => null);
        if (x?.ok) { toast('Откликнется, когда снова увидит вакансию'); b.remove(); } else { b.disabled = false; toast('Не получилось. Попробуйте ещё раз'); }
      };
    } else if (sk) r.innerHTML = whyCard('no', 'x', `Отсеяно: ${esc(sk.reason)}`, `${sk.t} · ${sk.c}`, sk.why);
    else r.innerHTML = whyCard('wait', 'search', 'Агент её не видел', '', 'Вакансия не попала в поиск. Проверьте должности и фильтры.', '<button type="button" class="btn w" data-act="filter">Открыть отбор</button>');
  } catch (err) { r.innerHTML = hint(esc(err.message)); }
}

/* капча: вводит человек, агент её не обходит */
function openCaptcha() {
  sheet('Нужна капча', `<p class="t2">Введите символы с картинки hh — поиск сразу продолжится.</p><div class="capbox"><span><img class="cap-img" src="data:image/png;base64,${esc(AG.image)}" alt="Картинка с символами от hh"></span></div><form data-form="captcha" class="stack"><input class="field mono" name="c" placeholder="Символы с картинки" autocomplete="off" autofocus aria-label="Символы с картинки"><button class="btn red w">Отправить</button></form>`);
}
