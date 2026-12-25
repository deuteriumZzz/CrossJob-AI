"""Доход для зарубежных анкет: одна сумма в долларах за год → валюта и период,
о которых спрашивает форма. Считает код, а не ИИ: ошибка в разы отсеивает
сразу. Рублёвая зарплата (анкета о себе) сюда не попадает."""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path
from typing import Sequence

import httpx

from backend.core.logging import logger

ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
CACHE = "currency_rates.json"
# За один доллар, 24.12.2026: только пока Центробанк ЕС ни разу не ответил.
_FALLBACK = {
    "USD": 1.0,
    "EUR": 0.935,
    "GBP": 0.783,
    "CAD": 1.436,
    "AUD": 1.535,
    "SGD": 1.299,
    "ILS": 3.303,
    "PLN": 4.137,
    "CHF": 0.865,
    "SEK": 10.51,
    "NOK": 9.971,
    "DKK": 6.989,
    "CZK": 22.90,
    "HUF": 341.8,
    "RON": 5.001,
    "INR": 92.89,
    "NZD": 1.856,
}
_AED = 3.6725  # дирхам жёстко привязан к доллару, у ЕЦБ его нет
MONTHLY_BELOW = 12000
_PER_YEAR = {"year": 1, "month": 12, "day": 260, "hour": 2080}
_ROUND = {"year": 1000, "month": 100, "day": 10, "hour": 1}
# Страна → валюта и период, в котором там называют зарплату.
_COUNTRIES = (
    (r"united kingdom|england|scotland|wales|london", "GBP", "year"),
    (r"canada", "CAD", "year"),
    (r"australia", "AUD", "year"),
    (r"new zealand", "NZD", "year"),
    (r"singapore", "SGD", "month"),
    (r"israel", "ILS", "month"),
    (r"emirates|dubai|abu dhabi|\buae\b", "AED", "month"),
    (r"poland", "PLN", "month"),
    (r"switzerland", "CHF", "year"),
    (r"sweden", "SEK", "month"),
    (r"norway", "NOK", "year"),
    (r"denmark", "DKK", "month"),
    (r"czech", "CZK", "month"),
    (r"hungary", "HUF", "month"),
    (r"romania", "RON", "month"),
    (r"india\b", "INR", "year"),
    (
        r"european (?:union|economic area)|\bemea\b|austria|belgium|bulgaria|"
        r"croatia|cyprus|estonia|finland|france|germany|greece|ireland|italy|"
        r"latvia|lithuania|luxembourg|malta|netherlands|portugal|slovakia|"
        r"slovenia|spain",
        "EUR",
        "year",
    ),
)
_CURRENCIES = (
    ("USD", r"us ?\$|\bus dollars?\b|доллар"),
    ("EUR", r"€|\beuros?\b|\bевро\b"),
    ("GBP", r"£|\bpounds?\b|\bsterling\b|\bфунт"),
    ("AED", r"\bdirhams?\b|дирхам"),
    ("ILS", r"₪|\bnis\b|\bshekels?\b"),
    ("PLN", r"\bzł|\bzlot|злот"),
    ("CZK", r"\bkč\b"),
    ("HUF", r"\bforint|\bft\b"),
    ("RON", r"\blei\b"),
    ("RUB", r"₽|\brub(?:les?)?\b|\brur\b|рубл"),
)
_DOLLAR = re.compile(r"\$|\bdollars?\b", re.I)
# Анкеты бывают на языке работодателя: английский, польский, немецкий,
# французский, испанский, итальянский, португальский, нидерландский,
# скандинавские, чешский, румынский, венгерский.
_PERIODS = (
    (
        "hour",
        r"\bhour|\bчас|/ ?hr?\b|godzin|\bstunde|\bheure|horaire|\bhora\b|\buur|"
        r"\btimm|\btimel|hodin|\b[oó]rab",
    ),
    (
        "day",
        r"\bper day\b|\bв день\b|\bdaily\b|\bday rate\b|/ ?day\b|dzienn|\bdzień|"
        r"\btag(?:es\w*)?\b|\bjour|\btjm\b|\bd[ií]a\b|\bdagtarief",
    ),
    (
        "month",
        r"\bmonth|месяц|/ ?mo\b|miesi[ąeę]c|\bmies\b|\bmonat|\bmois\b|\bmens|"
        r"\bmes(?:e)?\b|\bmês\b|\bmaand|månad|måned|měsí|\blun[aă]|\bhavi",
    ),
    (
        "year",
        r"\byear|\bгод|\bannu|\bp\.a\b|/ ?yr\b|roczn|\brok\b|\bjahr|jährlich|"
        r"\b(?:par|pe) an\b|\baño|\banual|\banno\b|\bano\b|\bjaar|"
        r"\b(?:per|om) år|årslø|\broční|\béves",
    ),
)
_ABOUT = re.compile(
    r"\bsal(?:ar|ár|air)|compensation|r[eé]mun[eé]ra|\bwages?\b|\bctc\b|"
    r"(?:desired|expected|hourly|daily|day|annual) (?:pay|rate|income)\b|"
    r"\b(?:pay|rate|income) (?:expect|range|requirement)|"
    r"зарплат|заработн\w+ плат|\bзп\b|\bз/п\b|оклад|ожидания по доходу|"
    r"(?:желаем|ожидаем)\w+ (?:уров\w+ )?доход|уров\w+ доход|вознагражден|"
    r"\bставк\w+ (?:в|за) |"
    r"(?:сколько|сумм).{0,40}(?:получать|зарабатывать|рассчитыва)|"
    r"wynagrodz|oczekiwania (?:finansowe|płacowe)|\bstawk|"
    r"gehalt|vergütung|lohnvorstellung|stundensatz|tagessatz|"
    r"\btjm\b|\bsueldo|retribuci|retribuzion|stipendi|(?-i:\bRAL\b)|"
    r"\bloon|uurtarief|\blön|\bløn|\bmzd|\bplat(?:ov\w*)?\b|\bfizet|\bbérig",
    re.I,
)
# Не «сколько хотите»: нынешний доход, «устроит ли вилка», два вопроса сразу.
_OTHER = re.compile(
    r"current|previous|present|\blast\b|\bwhy\b|comfortable|accept|\bok\b|"
    r"notice|start date|availab|"
    r"obecn|aktualn|aktuell|derzeitig|bisherig|actuel|\bactual\b|attual|"
    r"\batual|huidig|nuvarande|nuværende|nåværende|současn|jelenlegi|"
    r"wypowiedz|kündigung|eintritt|préavis|preavis|opzegtermijn|disponib|"
    r"текущ|нынешн|предыдущ|последн|прошл|почему|срок|когда|"
    r"^(?:устро|готов|подход|подойд|соглас)|"
    r"^(?:are|is|do|does|did|can|would|will|have|czy|est-ce) ",
    re.I,
)
# Язык вопроса выдаёт страну, даже если вакансия «Remote» или «EU».
_LANGUAGES = (
    (r"wynagrodz|oczekiwania (?:fin|pła)|\bstawk|miesięczn", "PLN", "month"),
    (r"\bmzd|\bplatov|měsí", "CZK", "month"),
    (r"\bfizet|\bbérig", "HUF", "month"),
    (r"\bsalari(?:u|al[aă])\b|\blun[aă]r", "RON", "month"),
    (r"\blön", "SEK", "month"),
    (r"\blønn", "NOK", "year"),
    (r"\bløn(?!n)", "DKK", "month"),
)
_EURO_LANGUAGE = re.compile(
    r"gehalt|vergütung|lohn|tagessatz|stundensatz|salair|rémun|prétention|"
    r"\btjm\b|salario|sueldo|retribu|stipendi|salário|salaris|\bloon",
    re.I,
)


def about(label: str) -> bool:
    return bool(_ABOUT.search(label))


def amounts(setting: str) -> list[int]:
    """«60 000», «$60k», «60000-80000» → доллары в год. «5000» — это за
    месяц: столько за год никто не просит."""
    found = []
    setting = re.sub(r"[.,]\d{1,2}(?!\d)", "", setting)  # копейки
    for m in re.finditer(r"(\d[\d\s.,]*)(k\b|к\b|тыс)?", setting, re.I):
        digits = re.sub(r"\D", "", m[1])
        found.append(int(digits) * (1000 if m[2] else 1))
    if len(found) == 2 and found[0] < 1000 <= found[1]:
        found[0] *= 1000  # «60-80k»
    return [n * 12 if n < MONTHLY_BELOW else n for n in found if n][:2]


def rates(folder: Path) -> dict[str, float]:
    """Сколько единиц валюты за доллар: раз в день у Центробанка ЕС."""
    path, today = Path(folder) / CACHE, date.today().isoformat()
    try:
        saved = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        saved = {}
    if saved.get("day") == today:
        return saved["usd"]
    try:
        response = httpx.get(ECB_URL, timeout=8)
        response.raise_for_status()
        euro = {
            code: float(rate)
            for code, rate in re.findall(
                r"currency=['\"]([A-Z]{3})['\"] rate=['\"]([\d.]+)['\"]",
                response.text,
            )
        }
        usd = {code: rate / euro["USD"] for code, rate in euro.items()}
        usd.update(USD=1.0, EUR=1 / euro["USD"], AED=_AED)
    except (httpx.HTTPError, KeyError, ZeroDivisionError) as e:
        logger.warning(f"Курсы валют не загрузились, беру прошлые: {e!r}")
        usd = saved.get("usd") or {**_FALLBACK, "AED": _AED}
    # и неудачу помним до завтра: форма не должна ждать сайт каждый раз
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"day": today, "usd": usd}), encoding="utf-8")
    return usd


def local(
    location: str, description: str = "", label: str = ""
) -> tuple[str, str]:
    """Валюта и период, принятые там, где вакансия."""
    for pattern, currency, period in _LANGUAGES:
        if re.search(pattern, label, re.I):
            return currency, period
    if re.search("[а-яё]", label, re.I):
        return "USD", "month"  # по-русски зарплату называют за месяц
    for pattern, currency, period in _COUNTRIES:
        if re.search(pattern, location, re.I):
            return currency, period
    if _EURO_LANGUAGE.search(label):
        return "EUR", "year"
    if not _DOLLAR.search(description):
        for currency in ("EUR", "GBP"):
            if named(description) == currency:
                return currency, "year"
    return "USD", "year"


def named(label: str, location: str = "") -> str:
    """Валюта, которую называет сам вопрос."""
    for currency, pattern in _CURRENCIES:
        if re.search(pattern, label, re.I):
            return currency
    code = re.search(rf"\b({'|'.join([*_FALLBACK, 'AED'])})\b", label)
    if code:
        return code[1]
    if _DOLLAR.search(label):
        here = local(location)[0]
        return here if here in ("CAD", "AUD", "SGD", "NZD") else "USD"
    return ""


def _sum(usd: int, currency: str, period: str, table: dict) -> int | None:
    if currency not in table:
        return None
    step = _ROUND[period]
    return (
        round(usd * table[currency] / _PER_YEAR[period] / step) * step or None
    )


def answer(
    setting: str,
    label: str,
    folder: Path,
    location: str = "",
    description: str = "",
    single: bool = False,
    words: bool = False,
) -> str:
    """Ответ на вопрос о желаемом доходе; пусто — вопрос не о нём.
    single — поле ждёт одно число, words — место для фразы."""
    if not about(label) or _OTHER.search(label.strip()):
        return ""
    currency, period = local(location, description, label)
    currency = named(label, location) or currency
    period = next(
        (p for p, r in _PERIODS if re.search(r, label, re.I)), period
    )
    table = rates(folder)
    sums = [_sum(n, currency, period, table) for n in amounts(setting)]
    if not sums or None in sums:
        return ""
    if single:
        sums = sums[:1]
    text = "-".join(str(n) for n in dict.fromkeys(sums))
    return f"{text} {currency} gross per {period}" if words else text


def facts(
    setting: str,
    folder: Path,
    location: str = "",
    description: str = "",
    questions: Sequence[dict] = (),
) -> str:
    """Та же сумма во всех периодах — для вариантов из списка и вопросов,
    где про деньги спрашивают вместе с чем-то ещё. Валюты: страны, самих
    вопросов (язык, подпись, варианты) и три главные."""
    if not amounts(setting):
        return ""
    table = rates(folder)
    asked = [local(location, description)[0]]
    for q in questions:
        label = str(q.get("label") or "")
        if about(label):
            options = " ".join(map(str, q.get("options") or []))
            asked.append(local(location, description, label)[0])
            asked.append(named(f"{label} {options}", location))
    lines = []
    for currency in dict.fromkeys([*asked, "USD", "EUR", "GBP"]):
        if currency not in table:
            continue
        sums = {
            p: "-".join(
                str(_sum(n, currency, p, table)) for n in amounts(setting)
            )
            for p in _PER_YEAR
        }
        if sums["year"]:
            lines.append(
                f"- {currency} gross: "
                + ", ".join(f"{v} per {p}" for p, v in sums.items())
            )
    return "\n".join(lines)


def examples(setting: str, folder: Path) -> list[dict[str, str]]:
    """Что агент напишет в разных странах — показать в настройках."""
    if not amounts(setting):
        return []
    table = rates(folder)
    rows = []
    for country, currency, period in (
        ("США", "USD", "year"),
        ("Евросоюз", "EUR", "year"),
        ("Великобритания", "GBP", "year"),
        ("Канада", "CAD", "year"),
        ("Польша", "PLN", "month"),
        ("ОАЭ", "AED", "month"),
    ):
        sums = [_sum(n, currency, period, table) for n in amounts(setting)]
        if sums and None not in sums:
            rows.append(
                {
                    "country": country,
                    "sum": "–".join(f"{n:,}".replace(",", " ") for n in sums),
                    "currency": currency,
                    "period": "в год" if period == "year" else "в месяц",
                }
            )
    return rows
