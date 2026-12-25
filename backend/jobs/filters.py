"""Единые фильтры поиска: пользователь задаёт формат работы и «только с
зарплатой» один раз («Что ищу»), а каждая площадка сама переводит их на
параметры своего сайта. Площадка, которая фильтра не умеет, его пропускает
(см. FILTER_SUPPORT — по нему же интерфейс показывает «не поддерживается»).
Свои настройки площадки (<source>.remote_only и т.п.) главнее общих."""

from __future__ import annotations

import re
from datetime import date
from typing import Optional

FORMATS = ("remote", "hybrid", "onsite")
EMPLOYMENT = ("full", "part", "project", "internship")
PERIOD_DAYS = (1, 3, 7, 30)
LEVELS = ("intern", "junior", "middle", "senior", "lead")

# employment — тип занятости, period — «опубликовано за N дней».
# Что умеет каждая площадка. formats — формат работы, salary — «только с
# зарплатой», levels — уровень (junior/middle/...) на стороне сайта.
# Подтверждено по коду поиска каждой площадки; нет в списке — не разобрано.
FILTER_SUPPORT: dict[str, dict] = {
    "headhunter": {
        "formats": True,
        "salary": True,
        "levels": True,
        "employment": True,
        "period": True,
    },
    "linkedin": {
        "formats": True,
        "salary": False,
        "levels": True,
        "employment": True,
        "period": True,
    },
    "getmatch": {
        "formats": True,
        "salary": True,
        "employment": False,
        "levels": True,
        "period": True,
    },
    "habr_career": {
        "formats": "remote",
        "salary": True,
        "levels": True,
        "employment": "single",
        "period": True,
    },
    "avito": {
        "formats": "single",
        "salary": False,
        "levels": "single",
        "employment": "single",
        "period": False,
    },
    # GeekJob: rm=1 — удалённо, ih=1 — офис (inhouse), s=1&money — только с
    # зарплатой; своего «гибрида» нет, уровень отбираем сами по названию.
    "geekjob": {
        "formats": "single",
        "salary": True,
        "levels": True,
        "employment": "single",
        "period": True,
    },
    # Telegram: у постов нет полей — формат и уровень определяет ИИ по
    # тексту, зарплату ищем в тексте, свежесть — по дате поста.
    "telegram": {
        "formats": True,
        "salary": True,
        "levels": True,
        "employment": False,
        "period": True,
    },
}

# LinkedIn f_WT: 1 — на месте, 2 — удалённо, 3 — гибрид.
_LINKEDIN_WORK_TYPE = {"onsite": "1", "remote": "2", "hybrid": "3"}


def work_formats(preferences: dict) -> list[str]:
    """Включённые общие форматы работы ("Что ищу" → «Формат работы»)."""
    return [f for f in FORMATS if preferences.get(f)]


def employment_types(preferences: dict) -> list[str]:
    """Выбранные типы занятости («Что ищу»): пусто — любой."""
    chosen = preferences.get("employment_types") or []
    return [e for e in EMPLOYMENT if e in chosen]


def posted_within_days(preferences: dict) -> int:
    """«Опубликовано за N дней» (1, 3, 7 или 30); 0 — без ограничения."""
    try:
        days = int(preferences.get("posted_within_days") or 0)
    except (TypeError, ValueError):
        return 0
    return days if days in PERIOD_DAYS else 0


_RU_MONTHS = {
    "января": 1, "февраля": 2, "марта": 3, "апреля": 4, "мая": 5,
    "июня": 6, "июля": 7, "августа": 8, "сентября": 9, "октября": 10,
    "ноября": 11, "декабря": 12,
}  # fmt: skip


def parse_ru_date(text: str, today: Optional["date"] = None) -> str:
    """«24 сентября» / «сегодня» / «вчера» → ISO-дата ('' если не
    разобрали). Года на карточке нет: берём текущий, а если дата вышла бы в
    будущем — прошлый."""
    from datetime import date as _date
    from datetime import timedelta

    today = today or _date.today()
    word = (text or "").strip().lower()
    if word == "сегодня":
        return today.isoformat()
    if word == "вчера":
        return (today - timedelta(days=1)).isoformat()
    parts = word.split()
    if len(parts) >= 2 and parts[0].isdigit() and parts[1] in _RU_MONTHS:
        try:
            day = _date(today.year, _RU_MONTHS[parts[1]], int(parts[0]))
        except ValueError:
            return ""
        if day > today:
            day = day.replace(year=today.year - 1)
        return day.isoformat()
    return ""


def posted_too_old(posted_at: str, preferences: dict) -> bool:
    """True, если вакансия опубликована раньше выбранного периода.
    Для Habr период применяем по
    дате самой вакансии; неизвестная дата — не отсекаем."""
    days = posted_within_days(preferences)
    if not days or not posted_at:
        return False
    from datetime import datetime, timedelta

    try:
        # Python 3.9 не читает «Z» на конце — заменяем на +00:00.
        posted = datetime.fromisoformat(
            posted_at[:-1] + "+00:00" if posted_at.endswith("Z") else posted_at
        )
    except ValueError:
        return False
    now = datetime.now(posted.tzinfo) if posted.tzinfo else datetime.now()
    return now - posted > timedelta(days=days)


def single_employment(preferences: dict) -> Optional[str]:
    """full_time или part_time для площадок с одним значением занятости
    (Habr, Avito, GeekJob): ставится, только если выбрана ровно одна из
    «полная» / «частичная»."""
    chosen = [
        e for e in employment_types(preferences) if e in ("full", "part")
    ]
    if len(chosen) != 1:
        return None
    return "full_time" if chosen[0] == "full" else "part_time"


# employment у hh-applicant-tool (--employment): старые коды hh, стажировка — probation.
_HH_EMPLOYMENT = {
    "full": "full",
    "part": "part",
    "project": "project",
    "internship": "probation",
}


def hh_employment(preferences: dict) -> list[str]:
    return [_HH_EMPLOYMENT[e] for e in employment_types(preferences)]


_HH_BUCKETS = ["noExperience", "between1And3", "between3And6", "moreThan6"]


def hh_experience_queue(
    preferences: dict, months: Optional[int] = None
) -> list[str]:
    """Категории опыта hh по выбранным уровням — в порядке смысла, а не
    по возрастанию: первая — та, куда попадает стаж в профессии, дальше на
    шаг выше (требования к стажу мягкие, ИИ всё равно сверит вакансию с
    резюме), потом ниже, «без опыта» — в конце. Лимит откликов тратится
    сверху вниз. Уровни не выбраны — фильтра по опыту нет."""
    allowed = hh_experience(preferences)
    if not allowed or months is None:
        return allowed
    i = 0 if months < 12 else 1 if months < 36 else 2 if months < 72 else 3
    order = [i, i + 1, *range(i - 1, -1, -1), *range(i + 2, len(_HH_BUCKETS))]
    return [
        _HH_BUCKETS[k]
        for k in order
        if k < len(_HH_BUCKETS) and _HH_BUCKETS[k] in allowed
    ]


def hh_general(preferences: dict, months: Optional[int] = None) -> dict:
    """Общие фильтры («Что ищу») на языке hh: должности, формат, стаж,
    занятость, свежесть, «только с зарплатой». Воркер ставит их поверх
    сохранённых параметров hh — своих копий этих пунктов у hh больше нет."""
    return {
        "positions": [
            str(p).strip()
            for p in preferences.get("positions") or []
            if str(p).strip()
        ],
        "levels": levels(preferences),
        "fmt": work_formats(preferences),
        "experiences": hh_experience_queue(preferences, months),
        "employment_values": hh_employment(preferences),
        "period": posted_within_days(preferences),
        "only_with_salary": bool(preferences.get("only_with_salary")),
    }


# LinkedIn f_JT: F полная, P частичная, C контракт, T временная, I стажировка.
_LINKEDIN_JOB_TYPE = {
    "full": "F",
    "part": "P",
    "project": "C",
    "internship": "I",
}
# f_TPR: секунды; «3 дня» округляем до недели (у LinkedIn нет 3 дней).
_LINKEDIN_PERIOD = {1: "r86400", 3: "r604800", 7: "r604800", 30: "r2592000"}


def levels(preferences: dict) -> list[str]:
    """Выбранные уровни («Что ищу»): пусто — любой, фильтр не ставится."""
    chosen = preferences.get("levels") or []
    return [level for level in LEVELS if level in chosen]


_TITLE_LEVELS = {
    "intern": r"intern|trainee|стаж[её]р\w*",
    "junior": r"junior|jr|джуниор|младший|entry.level",
    "middle": r"middle|mid|мидл",
    "senior": r"senior|sr|сеньор|синьор|старший",
    "lead": r"lead|тимлид|техлид|лид|ведущий|главный|principal|staff|head|"
    r"director|cto|руководитель|директор",
}


def title_breaks_filters(title: str, preferences: dict) -> bool:
    """Название прямо говорит, что вакансия мимо фильтров: чужой уровень
    («Senior …» при junior/middle) или офис/гибрид при «Только удалённо».
    Для площадок, которые сами по этому не отбирают (GeekJob) или отбирают
    нестрого (LinkedIn). В названии ничего нет — решает оценка."""
    text = title.lower()
    named = {
        level
        for level, words in _TITLE_LEVELS.items()
        if re.search(rf"\b(?:{words})\b", text)
    }
    chosen = set(levels(preferences))
    if chosen and named and not named & chosen:
        return True
    return remote_only(preferences) and bool(
        re.search(r"\b(?:hybrid|on.?site|гибрид\w*)\b", text)
    )


# Офис считаем явным, только когда так сказано о самой работе: «hybrid cloud»,
# «(hybrid search, …)» и «onsite interview» — не про формат.
_OFFICE_TEXT = re.compile(
    r"\bhybrid[ -](?:work(?!load|flow)\w*|schedule|role|position|office|"
    r"arrangement|setup)\b|\(\s*(?:hybrid|on-?site)\s*(?:[),;/|–-]|\d)|"
    r"\b(?:days?|times?)(?: (?:a|per|each) week)? "
    r"(?:on-?site|in[- ](?:the |our |person|office))|"
    r"\b(?:work|working|be) on-?site\b|\bin-office (?:presence|role|position)|"
    r"\b(?:on-?site|in-office|office-based) (?:role|position|job|work)\b|"
    r"\b(?:location|work (?:mode|model|type|arrangement|setting)) ?: ?"
    r"(?:hybrid|on-?site)\b",
    re.I,
)
_NO_REMOTE = re.compile(
    r"\b(?:no|not|isn.t|without)(?: \w+){0,3} remote(?:ly)?\b", re.I
)
_REMOTE_TEXT = re.compile(
    r"\bremotely\b|\b(?:fully|100%|completely|entirely|or|/) ?-?remote\b|"
    r"\bremote(?:[ -](?:first|friendly|role|position|job|work|option|eligible)"
    r"\b| ?(?:/|,|or\b))|: ?remote\b|\(\s*remote\b",
    re.I,
)
# Просят на столько лет больше, чем есть, — мимо; меньший разрыв решает ИИ.
YEARS_GAP = 3
_YEARS_TEXT = re.compile(
    r"(?<![\d.,$€£])(\d{1,2}) ?(?:\+|(?:-|–|—|to) ?\d{1,2} ?\+?|or more)? ?"
    r"(?:years?|yrs?)\b[^.;\n]{0,60}?\bexperience\b",
    re.I,
)
# «наша команда с 20 годами опыта» и «будет плюсом» — не требование
_NOT_REQUIRED = re.compile(
    r"\b(?:our|we|we.ve|us|team|combined|collective|company|preferred|"
    r"preferably|ideally|nice to have|a plus|bonus)\b",
    re.I,
)


def text_breaks_filters(
    description: str, preferences: dict, months: Optional[int] = None
) -> str:
    """Почему вакансия мимо, если это прямо написано в английском тексте:
    офис или гибрид при «Только удалённо», опыта просят на YEARS_GAP лет
    больше, чем months — стаж в профессии из резюме (None — неизвестен, не
    судим). Сомнение — в пользу вакансии, её посмотрит нейросеть."""
    if remote_only(preferences):
        text = _NO_REMOTE.sub(" ", description)
        office = _OFFICE_TEXT.search(text)
        if office and not _REMOTE_TEXT.search(text):
            return f"Нужно ходить в офис: «{_around(text, office)}»"
    if months is None:
        return ""
    years = (months + 6) // 12  # 1 год 10 мес. — это около двух лет
    for found in _YEARS_TEXT.finditer(description):
        before = description[max(0, found.start() - 40) : found.start()]
        before = re.split(r"[.;:\n]", before)[-1]
        if int(found[1]) >= years + YEARS_GAP and not _NOT_REQUIRED.search(
            before + found[0]
        ):
            return f"Просят опыт от {found[1]} лет, в резюме " + (
                f"около {years}" if years else "меньше года"
            )
    return ""


def _around(text: str, found: re.Match) -> str:
    """Кусок текста вокруг находки целыми словами — человеку для проверки."""
    piece = text[max(0, found.start() - 30) : found.end() + 30]
    words = piece.split()
    if found.start() > 30:
        words = words[1:]
    if found.end() + 30 < len(text):
        words = words[:-1]
    return " ".join(words)


# Поиск сайтов нечёткий: «Python Developer» приносит и Java, и 1С.
_TECHNOLOGY = re.compile(
    r"(?<![\w.+#])(python|javascript|typescript|java|golang|go|php|ruby|rust|"
    r"scala|kotlin|swift|c\+\+|c#|\.net|1[cс]|react|vue|angular|node(?:\.js)?|"
    r"django|flutter)(?![\w+#])",
    re.I,
)
_SAME_TECHNOLOGY = {"golang": "go", "1c": "1с", "node.js": "node"}


def _technologies(text: str) -> set[str]:
    found = {t.lower() for t in _TECHNOLOGY.findall(text)}
    return {_SAME_TECHNOLOGY.get(t, t) for t in found}


def title_rank(title: str, positions: list[str]) -> int:
    """Насколько название похоже на искомые должности: больше — читаем
    раньше. Чужая технология без своей («Java Developer») тянет вниз."""

    def plain(text: str) -> str:
        return re.sub(r"\b(?:django|fastapi|flask)\b", "python", text.lower())

    title, wanted = plain(title), plain(" ".join(positions))
    words = set(re.findall(r"[^\W\d_]{2,}", title))
    rank = 2 * len(words & set(re.findall(r"[^\W\d_]{2,}", wanted)))
    if _technologies(title) and misses_technology(title, wanted):
        rank -= 3
    return rank


def misses_technology(text: str, position: str) -> bool:
    """В должности названа технология, а в вакансии её нет совсем."""
    wanted = _technologies(position)
    return bool(wanted) and not wanted & _technologies(text)


# HH: опыт задаётся стажем, а не грейдом (experience=…, повторяемый).
_HH_EXPERIENCE = {
    "intern": ["noExperience"],
    "junior": ["noExperience", "between1And3"],
    "middle": ["between1And3", "between3And6"],
    "senior": ["between3And6", "moreThan6"],
    "lead": ["moreThan6"],
}
# LinkedIn f_E: 1 стажёр, 2 начальный, 3 ассоциированный, 4 средний-старший,
# 5 директор, 6 топ.
_LINKEDIN_EXPERIENCE = {
    "intern": ["1"],
    "junior": ["2"],
    "middle": ["3", "4"],
    "senior": ["4"],
    "lead": ["5", "6"],
}
# GetMatch se= uses seniority names.
_GETMATCH_SENIORITY = {
    "junior": "junior",
    "middle": "middle",
    "senior": "senior",
    "lead": "lead",
}


def _mapped(table: dict, chosen: list[str]) -> list[str]:
    out: list[str] = []
    for level in chosen:
        for value in (
            table.get(level, [])
            if isinstance(table.get(level), list)
            else [table.get(level)]
        ):
            if value and value not in out:
                out.append(value)
    return out


def hh_experience(preferences: dict) -> list[str]:
    return _mapped(_HH_EXPERIENCE, levels(preferences))


def getmatch_seniority(preferences: dict) -> list[str]:
    return _mapped(_GETMATCH_SENIORITY, levels(preferences))


def habr_qualifications(preferences: dict) -> list[str]:
    """Названия квалификаций Habr (одно значение за запрос — вызывающий код
    ищет по каждому). Стажёр и остальные совпадают с QUALIFICATION_IDS."""
    return levels(preferences)


# GetMatch l= (проверено вживую 2026-10-08 по чекбоксам и адресу): remote —
# «Удалённо»; «офис или гибрид» — moscow, saints_p, regions_ru, relocate.
_GETMATCH_OFFICE_PLACES = ["moscow", "saints_p", "regions_ru", "relocate"]
_GETMATCH_PERIOD = {1: "1d", 3: "3d", 7: "7d", 30: "30d"}


def getmatch_locations(preferences: dict) -> list[str]:
    """l= GetMatch из общих форматов. Офис и гибрид у сайта — один пункт
    «Офис или гибрид в …» (по городам), поэтому они идут вместе. Все
    форматы выбраны или ни одного — без фильтра."""
    formats = work_formats(preferences)
    places: list[str] = []
    if "remote" in formats:
        places.append("remote")
    if "hybrid" in formats or "onsite" in formats:
        places += _GETMATCH_OFFICE_PLACES
    if len(places) == 1 + len(_GETMATCH_OFFICE_PLACES):
        return []
    return places


def getmatch_period(preferences: dict) -> str:
    return _GETMATCH_PERIOD.get(posted_within_days(preferences), "")


# Avito «Опыт работы» — один выбор и точное совпадение: при «До 1 года»
# вакансия «Опыт более года» из выдачи пропадает (вживую 24.12). Поэтому
# ставим его, только когда выбран один уровень; иначе решает оценка ИИ.
_AVITO_EXPERIENCE = {
    "intern": "no_experience",
    "junior": "under_1_year",
    "middle": "over_1_year",
    "senior": "over_3_years",
    "lead": "over_5_years",
}


def avito_experience(preferences: dict) -> str:
    """Свой выбор «Опыт работы» на вкладке Avito точнее общего уровня и
    главнее его; иначе — из общих «Уровней»."""
    own = (preferences.get("avito") or {}).get("qualification")
    if own:
        return own
    chosen = levels(preferences)
    return _AVITO_EXPERIENCE[chosen[0]] if len(chosen) == 1 else ""


def avito_click_format(preferences: dict) -> str:
    """Формат Avito, который ставится кликом по радио «Формат работы» (на
    сайте один выбор): office или hybrid, если выбран ровно он один.
    Удалённо идёт через адрес (см. remote_only), остальное — без фильтра.
    Проверено вживую 2026-10-08: «В офисе» — 84 из 89 по «python»;
    клик «Гибрид» выдачу не изменил (в этой выдаче гибридных нет или
    маркер не срабатывает) — не подтверждено."""
    formats = work_formats(preferences)
    if formats == ["onsite"]:
        return "office"
    if formats == ["hybrid"]:
        return "hybrid"
    return ""


def remote_only(preferences: dict) -> bool:
    """«Только удалённые» для площадок с двоичным фильтром: в «Общих»
    выбран ровно один формат — «Удалённо»."""
    return work_formats(preferences) == ["remote"]


def linkedin_search_params(preferences: dict) -> dict:
    """f_WT и сортировка LinkedIn из общих форматов; пока ни один не выбран —
    формат не ограничивается (любой). f_AL (только Easy Apply) не
    настраивается: бот умеет откликаться лишь так."""
    formats = work_formats(preferences)
    # Без sortBy=DD: по релевантности, как до 7.10 (по дате шла нерелевантная
    # выдача; свежесть даёт пропуск просмотренных вакансий).
    params = {"f_AL": "true"}
    if formats:
        params["f_WT"] = ",".join(
            sorted(_LINKEDIN_WORK_TYPE[f] for f in formats)
        )
    experience = _mapped(_LINKEDIN_EXPERIENCE, levels(preferences))
    if experience:
        params["f_E"] = ",".join(sorted(experience))
    job_types = [_LINKEDIN_JOB_TYPE[e] for e in employment_types(preferences)]
    if job_types:
        params["f_JT"] = ",".join(sorted(job_types))
    days = posted_within_days(preferences)
    if days:
        params["f_TPR"] = _LINKEDIN_PERIOD[days]
    own = preferences.get("linkedin") or {}
    # отрасли (f_I) и функции (f_F) гостевой поиск LinkedIn не учитывает — только компании
    if own.get("company_ids"):
        params["f_C"] = ",".join(own["company_ids"])
    if own.get("sort_by") == "DD":
        params["sortBy"] = "DD"
    return params


def geekjob_search_params(preferences: dict) -> dict:
    """Параметры /vacancies и /json/find/vacancy у GeekJob (проверено
    вживую 2026-10-07: python — 43 вакансии, rm=1 — 37, ih=1 — 22,
    s=1&money=120000 — 16). Сортировка sort=1 работает только в JSON-запросе,
    страница её из адреса не читает — поэтому её здесь нет. Формат ставится
    при одном выбранном (удалённо или офис), «гибрида» на сайте нет."""
    params: dict = {}
    source = preferences.get("geekjob") or {}
    if single_employment(preferences) == "part_time":
        params["pt"] = "1"
    formats = work_formats(preferences)
    if formats == ["remote"]:
        params["rm"] = "1"
    elif formats == ["onsite"]:
        params["ih"] = "1"
    tags = str(source.get("search_tags") or "").split(",")
    tags = list(dict.fromkeys(t.strip() for t in tags if t.strip().isdigit()))
    if tags:
        params["t"] = ",".join(tags)
    if source.get("relocate") is True:
        params["rl"] = "1"
    if source.get("exclude_agencies") is True:
        params["na"] = "1"
    if source.get("sort") in (1, 2):
        params["sort"] = str(source["sort"])
    try:
        salary = int(source.get("min_salary") or 0)
    except (TypeError, ValueError):
        salary = 0
    if preferences.get("only_with_salary") or 0 < salary <= 10_000_000:
        params["s"] = "1"
        params["money"] = str(salary if 0 < salary <= 10_000_000 else 10000)
    return params


def support_matrix() -> dict[str, dict]:
    return FILTER_SUPPORT
