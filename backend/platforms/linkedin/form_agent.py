"""Агент LinkedIn: читает все поля шага Easy Apply, отвечает, перечитывает
введённое и учится на ответах формы.

Откуда ответ, по порядку: ваш ответ из памяти Кейса → контакты из резюме →
ответ, который такая же форма уже приняла (form_memory) → ИИ по резюме и
анкете с опытом прошлых форм в промпте. Фактов нет — агент не выдумывает:
вопрос попадает в «Нужен ваш ответ», и дальше агент знает его сам."""

from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Any, Optional, cast

from langchain_core.language_models import BaseChatModel
from pydantic import BaseModel, Field
from selenium.webdriver.common.by import By

from backend.ai.patience import patiently
from backend.ai.provider import get_chat_llm
from backend.browser import form_fields
from backend.core import agent_journal
from backend.core.language import has_cyrillic
from backend.core.logging import logger
from backend.jobs import pay
from backend.jobs.job import Job
from backend.platforms.linkedin.form_memory import FormMemory

MAX_PASSES = 3  # ответ открыл новое поле или React перерисовал шаг — ещё круг
MIN_CONF = 40
OPTIONAL_CONF = 80  # необязательное поле лучше пустое, чем с догадкой

_CONSENT = re.compile(
    r"consent|agree|accept|certify|acknowledge|have read|confirm|"
    r"соглас|принимаю|подтверждаю",
    re.I,
)
# Работодатель прямо просит писать без ИИ — это вопрос человеку.
_HUMAN_ONLY = re.compile(
    r"(?:without|not|don.?t|no)\b[^.?!]{0,25}\b(?:ai|chatgpt|llms?)\b|^photo$",
    re.I,
)
_CITY = re.compile(r"\bcity\b|^(?:current )?location", re.I)
_YEARS = re.compile(r"how many years|years of|number of years", re.I)
# Уровень языка; русский и английский — в резюме и анкете, их решает ИИ.
_LANGUAGE_LEVEL = re.compile(
    r"proficien|fluen|\bspeak|\blevel\b|command of|knowledge of|\blanguage",
    re.I,
)
_LANGUAGES = {
    "german": "немецк",
    "french": "французск",
    "spanish": "испанск",
    "italian": "итальянск",
    "portuguese": "португальск",
    "dutch": "нидерландск",
    "polish": "польск",
    "czech": "чешск",
    "ukrainian": "украинск",
    "romanian": "румынск",
    "hungarian": "венгерск",
    "greek": "греческ",
    "turkish": "турецк",
    "hebrew": "иврит",
    "arabic": "арабск",
    "swedish": "шведск",
    "norwegian": "норвежск",
    "danish": "датск",
    "finnish": "финск",
    "japanese": "японск",
    "chinese": "китайск",
    "mandarin": "китайск",
    "korean": "корейск",
    "hindi": "хинди",
}
_NO_LANGUAGE = re.compile(r"^(?:none|no|not)\b|^n/?a$", re.I)
_RESUME_OPTION = re.compile(r"\.(?:pdf|docx?)\b", re.I)

# Видимые ошибки формы и поле, к которому каждая относится: сообщение стоит
# под полем, значит это последнее поле перед ним. role=alert у LinkedIn
# бывает и у зелёных сообщений («Resume uploaded successfully»).
_ERRORS_JS = """
const root = arguments[0];
const bad = /required|valid answer|invalid|please enter|enter a|must be|select an option|make a selection|too long|обязательн|заполните/i;
const good = /success|uploaded|saved|успешно|erfolgreich|correctamente/i;
const fields = [...root.querySelectorAll('[data-cj-q]')];
const seen = new Set(), out = [];
[...root.querySelectorAll('div,span,p,li')].filter(e => (e.offsetWidth || e.offsetHeight)
  && !e.closest('label,legend,[role=radio],[role=checkbox],button')
  && (e.children.length === 0 || e.matches('[role=alert],[class*=error]'))).forEach(e => {
  const text = (e.innerText || '').replace(/\\s+/g, ' ').trim();
  if (!text || text.length > 160 || !bad.test(text) || good.test(text)) return;
  const before = fields.filter(f => f.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);
  // вопрос может сам содержать «required»: ошибка — это красный текст или явная роль
  const [r, g, b] = (getComputedStyle(e).color.match(/\\d+/g) || [0, 0, 0]).map(Number);
  if (!(r > 120 && r > g * 1.6 && r > b * 1.6) && !e.closest('[role=alert],[class*=error],[id*=error]')) return;
  const i = before.length ? +before[before.length - 1].getAttribute('data-cj-q') : -1;
  const key = i + text; if (seen.has(key)) return; seen.add(key);
  out.push({ i, text });
});
return out;
"""

# Отмеченное резюме, все сохранённые имена и закончилась ли загрузка: само
# имя в окне ничего не значит — там же лежат прошлые файлы (вживую 24.12:
# ушло бы старое). Если передан аргумент, отмечает сохранённое резюме с
# таким именем — повторно файл не загружается.
_RESUME_JS = """
const all = document.querySelectorAll("dialog[data-testid='dialog']");
const box = all[all.length - 1]; if (!box) return {};
// имя файла — в aria-label кружка или рядом с ним, в той же карточке
const file = r => {
  const own = r.getAttribute('aria-label') || '';
  if (/[.](pdf|docx?)$/i.test(own)) return own;
  for (let e = r.parentElement; e && e !== box; e = e.parentElement) {
    if (e.querySelectorAll('input[type=radio]').length > 1) break;
    const hit = (e.innerText || '').split('\\n').map(s => s.trim())
      .find(s => /[.](pdf|docx?)$/i.test(s));
    if (hit) return hit;
  }
  return '';
};
const radios = [...box.querySelectorAll('input[type=radio]')]
  .map(r => ({ r, name: file(r) })).filter(x => x.name);
if (arguments.length && arguments[0]) {
  const hit = radios.find(x => x.name === arguments[0]);
  if (hit && !hit.r.checked) hit.r.click();
}
const busy = !!box.querySelector('button[aria-busy=true]');
return {
  name: radios.filter(x => x.r.checked).map(x => x.name)[0] || '',
  files: radios.map(x => x.name),
  busy,
  done: !busy && [...document.querySelectorAll('[role=alert]')].some(
    a => /uploaded successfully/i.test(a.innerText)),
};
"""
UPLOAD_SECONDS = 30

_PROMPT = (
    "You are filling out a LinkedIn Easy Apply form on behalf of the "
    "candidate. Answer every field using only facts from the resume, the "
    "profile and the candidate's own earlier answers. First person, briefly. "
    "ALWAYS write in English, even if the question, the vacancy or the "
    "candidate's own answer is in Russian: translate it, no Cyrillic. Only "
    "options are copied as they are.\n"
    "Kinds: select and one — copy exactly one of the options; many — exact "
    "options joined with ' | '; check — yes or no; combo — the option as it "
    "is most likely written; text — free text within the limit.\n"
    "'How many years' — one whole number, digits only; a technology missing "
    "from the facts is 0, but one the candidate names anywhere in them is "
    "never 0: count the years of the jobs or projects that use it, at least "
    "1. A language missing from the facts is not spoken. Pay: take the "
    "numbers only "
    "from 'Expected pay', in the currency and period the question asks for; "
    "in a list choose the range that contains them; never convert yourself "
    "and never state the current pay. For a cover letter, motivation or 'why this role' "
    "reuse the cover letter below.\n"
    "A field not marked required stays empty unless the facts state exactly "
    "what it asks: a city is not a street, a job title list without the "
    "candidate's title has no answer.\n"
    "Never name a tool, product, company or habit the facts do not mention: "
    "if the question asks which ones the candidate uses and the facts are "
    "silent, the answer is empty.\n"
    "confidence is 0-100: how well the facts support the answer. If the facts "
    "do not contain it and it cannot be derived, return an empty answer with "
    "confidence 0 — never invent personal facts, dates, IDs or experience."
)


class _Answer(BaseModel):
    i: int = Field(description="Номер поля")
    answer: str = Field(default="", description="Ответ; пусто — фактов нет")
    confidence: int = Field(default=0, description="0–100")


class _Answers(BaseModel):
    answers: list[_Answer]


class LinkedInFormAgent:
    def __init__(
        self,
        resume_pdf: Path,
        resume_text: str,
        profile_text: str,
        cover_letter: str,
        llm_api_key: str,
        memory: FormMemory,
        learned: Optional[dict[str, str]] = None,
        salary: str = "",
    ):
        self.resume_pdf = Path(resume_pdf)
        self.uploaded = False
        self.resume_text = resume_text
        self.profile_text = profile_text
        self.cover_letter = cover_letter
        self.memory = memory
        self.learned = learned or {}
        self.salary = salary  # доллары в год, рублей здесь не бывает
        self._key = llm_api_key
        self._person = form_fields.applicant(resume_text)
        # поля текущего шага: номер → (вопрос, что стоит, уверенность)
        self.step: dict[int, tuple[dict, str, int]] = {}
        self.missing: list[dict] = []
        self.documents: list[str] = []  # просят номер паспорта или карты
        self.filled: dict[str, str] = {}  # вся анкета: вопрос → ответ

    # --- чтение -----------------------------------------------------------
    def read(self, driver: Any, form: Any) -> list[dict]:
        return [
            q
            for q in driver.execute_script(form_fields.QUESTIONS_JS, form)
            or []
            # резюме выбирает choose_resume, а не ответы на вопросы
            if q["kind"] != "file"
            and not any(
                _RESUME_OPTION.search(o) for o in [q["label"], *q["options"]]
            )
        ]

    @staticmethod
    def errors(driver: Any, form: Any) -> list[dict]:
        return driver.execute_script(_ERRORS_JS, form) or []

    @staticmethod
    def shown(driver: Any, i: int) -> str:
        return driver.execute_script(form_fields.READ_JS, i) or ""

    # --- ответы -----------------------------------------------------------
    def _own(self, questions: list[dict]) -> dict[int, tuple[str, int]]:
        """Без ИИ: ваши ответы, контакты, согласия, код страны телефона."""
        texts = {q["i"] for q in questions if q["kind"] == "text"}
        out = {
            i: (value, conf)
            for i, (value, conf, _src) in form_fields.known_answers(
                questions, self._person, {}, self.learned
            ).items()
            # русский ответ ИИ переведёт: он видит его среди ваших
            if i not in texts or not has_cyrillic(value)
        }
        for q in questions:
            if (no := self._no_language(q)) and form_fields.norm(
                q["label"]
            ) not in {form_fields.norm(k) for k in self.learned}:
                out[q["i"]] = (no, 100)
            elif (
                q["kind"] == "select"
                and sum("(+" in o for o in q["options"]) > 50
            ):
                # LinkedIn ставит код по стране проживания, а не по номеру
                code = _phone_country(
                    q["options"], self._person.get("phone", "")
                )
                if code:
                    out[q["i"]] = (code, 100)
            elif _follow(q):
                out[q["i"]] = ("no", 100)  # отклик — не подписка на компанию
            elif (
                q["kind"] == "check"
                and q["required"]
                and _CONSENT.search(q["label"])
            ):
                out[q["i"]] = ("yes", 100)
        return out

    def _ask(
        self, questions: list[dict], job: Job, notes: dict[int, str]
    ) -> dict[int, tuple[str, int]]:
        fields = "\n".join(
            f"{q['i']}. [{q['kind']}{'/' + q['type'] if q['type'] else ''}]"
            f"{' required' if q['required'] else ''} {q['label']}"
            + (f" | hint: {q['hint']}" if q["hint"] else "")
            + (f" | options: {q['options']}" if q["options"] else "")
            + (f" | max {q['max']} characters" if q.get("max") else "")
            + (
                f" | REJECTED BEFORE: {notes[q['i']]}"
                if q["i"] in notes
                else ""
            )
            for q in questions
        )
        lessons = self.memory.lessons(questions)
        mine = "\n".join(
            f"- {k}: {v}"
            for k, v in self.learned.items()
            if not pay.about(k) or pay.named(k)
        )
        money = pay.facts(
            self.salary,
            self.memory.path.parent,
            job.location,
            job.description,
            questions,
        )
        llm = cast(BaseChatModel, get_chat_llm(self._key, temperature=0.2))
        prompt = (
            f"{_PROMPT}\n\n## Job: {job.role} at {job.company} "
            f"({job.location})\n{job.description[:5000]}\n\n"
            f"## Resume:\n{self.resume_text}\n\n"
            f"## Profile:\n{self.profile_text}\n\n"
            f"## Expected pay (already converted, the only valid numbers):\n"
            f"{money or '- unknown'}\n\n"
            f"## Candidate's own earlier answers:\n{mine or '-'}\n\n"
            f"## Lessons from earlier forms:\n{lessons or '-'}\n\n"
            f"## Cover letter:\n{self.cover_letter}\n\n"
            f"## Fields:\n{fields}"
        )
        model = llm.with_structured_output(_Answers)
        result = cast(
            _Answers,
            patiently(lambda: model.invoke(prompt), "Форма LinkedIn"),
        )
        needed = {q["i"]: q["required"] for q in questions}
        return {
            a.i: (a.answer.strip(), a.confidence)
            for a in result.answers
            if a.answer.strip()
            and a.confidence
            >= (MIN_CONF if needed.get(a.i, True) else OPTIONAL_CONF)
        }

    def _answers(
        self, questions: list[dict], job: Job, notes: dict[int, str]
    ) -> dict[int, tuple[str, int]]:
        out = self._own(questions)
        paid = {
            q["i"]: (value, 100)
            for q in questions
            if (value := self._pay(q, job, notes.get(q["i"], "")))
        }
        out.update(paid)
        for q in questions:
            if q["i"] in out or q["i"] in notes:
                continue
            known = self.memory.known(q)
            if (
                known
                and not self._foreign_city(q, known[0])
                and not (q["kind"] == "text" and has_cyrillic(known[0]))
            ):
                out[q["i"]] = known[:2]
        rest = [
            q
            for q in questions
            if (q["i"] not in out or q["i"] in notes)
            and q["i"] not in paid
            and not _HUMAN_ONLY.search(q["label"])
        ]
        if rest:
            got = self._ask(rest, job, notes)
            wrong = self._wrong(rest, got, job)
            if wrong:  # переспросить только эти поля, назвав лишнее
                again = [q for q in rest if q["i"] in wrong]
                got.update(self._ask(again, job, wrong))
                for i, why in self._wrong(rest, got, job).items():
                    logger.info(f"LinkedIn: не ставлю {got[i]}: {why}")
                    del got[i]
            out.update(got)
        return out

    def _pay(self, q: dict, job: Job, rejected: str) -> str:
        """Желаемый доход в валюте и периоде вопроса; отклонённую вилку
        меняет на одно число, отклонённое число оставляет ИИ."""
        if q["kind"] != "text" or (
            pay.named(q["label"])
            and form_fields.norm(q["label"])
            in {form_fields.norm(k) for k in self.learned}
        ):
            return ""  # на вопрос с этой валютой вы уже ответили сами
        value = pay.answer(
            self.salary,
            q["label"],
            self.memory.path.parent,
            job.location,
            job.description,
            single=bool(rejected) or q["type"] == "number",
            words=q["type"] == "textarea",
        )
        return "" if rejected.startswith(repr(value)) else value

    def _wrong(
        self, questions: list[dict], got: dict[int, tuple[str, int]], job: Job
    ) -> dict[int, str]:
        """Что не так с ответом: русский текст или названия, которых нет ни
        в ваших данных, ни в вакансии (вживую 24.12 ИИ с уверенностью 100
        приписал Copilot и ChatGPT)."""
        facts = (
            f"{self.resume_text} {self.profile_text} {self.cover_letter} "
            f"{self.learned} {job.role} {job.company} {job.location} "
            f"{job.description}"
        ).lower()
        out = {}
        for q in questions:
            answer = got.get(q["i"], ("", 0))[0]
            if q["kind"] != "text":
                continue
            if has_cyrillic(answer):
                out[q["i"]] = "write it in English, no Cyrillic"
                continue
            known = f"{facts} {q['label'].lower()}"
            names = [n for n in _names(answer) if n.lower() not in known]
            if names and len(answer.split()) >= 3:
                out[q["i"]] = (
                    f"{', '.join(names)} — not in the candidate's facts; "
                    "answer without it or leave empty"
                )
        return out

    # --- заполнение -------------------------------------------------------
    def fill_step(
        self, driver: Any, form: Any, job: Job, errors: list[dict]
    ) -> None:
        """Заполняет шаг и перечитывает его: self.step — что стоит в полях,
        self.missing — обязательные вопросы, на которые ответа нет."""
        self.step, self.missing = {}, []
        # ошибки прошлой попытки — по подписи: номера после перерисовки другие
        notes = {
            e["label"]: f"{e['value']!r} — {e['text']}"
            for e in errors
            if e.get("label")
        }
        sure: dict[str, int] = {}
        questions = self.read(driver, form)
        if documents := form_fields.asks_documents(questions):
            self.documents = documents
            return
        for _ in range(MAX_PASSES):
            todo = self._unanswered(driver, questions, notes)
            answers = {}
            if todo:
                answers = self._answers(
                    todo,
                    job,
                    {
                        q["i"]: notes[q["label"]]
                        for q in todo
                        if q["label"] in notes
                    },
                )
            tried = {}
            for q in todo:
                value, conf = answers.get(q["i"], ("", 0))
                if value and _YEARS.search(q["label"]):
                    value = _whole(value)
                if value and q.get("max"):
                    value = value[: q["max"]]
                if value:
                    tried[q["label"]] = value
                    sure[q["label"]] = conf
                    form_fields.put(driver, q, value)
            time.sleep(0.4)
            # перечитываем форму заново: что в полях на самом деле
            before = {q["label"] for q in questions}
            questions = self.read(driver, form)
            self.step, self.missing, notes = {}, [], {}
            for q in questions:
                label, shown = q["label"], ""
                if q["had"]:
                    shown = self.shown(driver, q["i"])
                    self.step[q["i"]] = (q, shown, sure.get(label, 100))
                elif q["required"]:
                    self.missing.append(q)
                if (
                    label in tried
                    and q["kind"] != "check"  # снятая галочка — тоже ответ
                    and not form_fields.stuck(tried[label], shown, q["kind"])
                ):
                    notes[label] = f"{tried[label]!r} — field refused it"
            opened = {q["label"] for q in questions} - before
            if not opened and not notes:
                break  # всё встало; без ответа — только то, чего мы не знаем
        # склеенный ответ («Bali, IndonesiaMurmansk») отправлять нельзя
        self.missing += [
            q
            for q, _, _ in self.step.values()
            if q["kind"] == "combo" and q["label"] in notes
        ]
        self.filled.update(
            {
                q["label"]: v
                for q, v, _ in self.step.values()
                if v and not _follow(q)
            }
        )
        logger.info(
            "LinkedIn, шаг формы: "
            + "; ".join(
                f"[{q['kind']}] {q['label'][:60]!r} -> {v[:50]!r} ({c})"
                for q, v, c in self.step.values()
            )
            + (
                " | без ответа: "
                + "; ".join(q["label"][:80] for q in self.missing)
                if self.missing
                else ""
            )
        )

    def _no_language(self, q: dict) -> str:
        """Вариант «не владею», если спрашивают язык, которого нет в ваших
        данных (вживую 25.12 ушёл «разговорный немецкий»)."""
        label = q["label"].lower()
        facts = f"{self.resume_text} {self.profile_text}".lower()
        asked = [w for w in _LANGUAGES if re.search(rf"\b{w}\b", label)]
        if (
            q["kind"] not in ("select", "one")
            or not asked
            or not _LANGUAGE_LEVEL.search(label)
            or re.search(r"\b(?:english|russian)\b", label)
            or any(w in facts or _LANGUAGES[w] in facts for w in asked)
        ):
            return ""
        return next((o for o in q["options"] if _NO_LANGUAGE.search(o)), "")

    def _foreign_city(self, q: dict, value: str) -> bool:
        """Город, которого нет ни в резюме, ни в анкете: LinkedIn подставляет
        свой (вживую 24.12 — Бали при Мурманске в резюме)."""
        city = value.split(",")[0].strip().lower()
        facts = f"{self.resume_text} {self.profile_text}".lower()
        return bool(_CITY.search(q["label"]) and city and city not in facts)

    def _unanswered(
        self, driver: Any, questions: list[dict], notes: dict[str, str]
    ) -> list[dict]:
        """Пустые поля, отклонённые ответы и то, что LinkedIn подставил
        вопреки вашему ответу или резюме (город). Остальное не трогаем."""
        mine = self._own(questions)
        return [
            q
            for q in questions
            if not q["had"]
            or q["label"] in notes
            or self._foreign_city(q, self.shown(driver, q["i"]))
            or (
                q["i"] in mine
                and (_overrides(q, self.learned) or self._no_language(q))
                and not form_fields.same(
                    mine[q["i"]][0], self.shown(driver, q["i"])
                )
            )
        ]

    def choose_resume(self, driver: Any, form: Any) -> bool:
        """Шаг «Resume»: сначала ищет сохранённое резюме с тем же именем и
        просто отмечает его — так один файл не плодит копии в профиле.
        Только если такого нет, загружает файл из настроек и ждёт, пока
        LinkedIn его примет и отметит. False — отмечен чужой файл или
        загрузка не удалась: с таким выбором отправлять нельзя. Клик —
        скриптом: настоящий открывает системный выбор файла."""
        name = self.resume_pdf.name
        now = self._resume(driver)
        files = now.get("files") or []
        if name in files:
            if now.get("name") == name and not now.get("busy"):
                return True
            self._resume(driver, name)
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline:
                time.sleep(0.2)
                now = self._resume(driver)
                if now.get("name") == name and not now.get("busy"):
                    logger.info(f"LinkedIn: выбрано сохранённое резюме {name}")
                    return True
            logger.warning(
                f"LinkedIn: сохранённое резюме {name} не отметилось, "
                f"отмечено {now.get('name') or 'ничего'}"
            )
            return False
        buttons = [
            btn
            for btn in form.find_elements(
                By.XPATH,
                ".//button[contains(normalize-space(.),'Upload resume')]",
            )
            if btn.is_displayed()
        ]
        if not buttons:
            # сохранённые резюме есть, но нашего среди них нет — чужое не шлём
            return not files
        if self.uploaded and now.get("name") == name and not now.get("busy"):
            return True
        driver.execute_script("arguments[0].click();", buttons[0])
        time.sleep(1)
        inputs = driver.find_elements(By.CSS_SELECTOR, "input[type='file']")
        if not inputs:
            return False
        inputs[0].send_keys(str(self.resume_pdf.resolve()))
        deadline = time.monotonic() + UPLOAD_SECONDS
        while time.monotonic() < deadline:
            time.sleep(0.3)
            now = self._resume(driver)
            if now.get("done") and now.get("name") == name:
                self.uploaded = True
                logger.info(f"LinkedIn: приложено резюме {name}")
                return True
        logger.warning(
            f"LinkedIn: резюме {name} не загрузилось, "
            f"отмечено {self._resume(driver).get('name') or 'ничего'}"
        )
        return False

    def _resume(self, driver: Any, pick: str = "") -> dict:
        return driver.execute_script(_RESUME_JS, pick) or {}

    # --- обучение ---------------------------------------------------------
    def step_accepted(self) -> None:
        for q, value, conf in self.step.values():
            # «Follow <компания>» — не вопрос, у каждой вакансии свой
            if value and conf and not _follow(q):
                self.memory.accepted(q, value, conf)

    def step_rejected(self, errors: list[dict]) -> list[dict]:
        """Запоминает, что форма не приняла; возвращает ошибки с подписью и
        отклонённым значением — для исправления на следующем круге."""
        out = []
        for e in errors:
            q, value, _conf = self.step.get(e["i"], ({}, "", 0))
            if q:
                self.memory.rejected(q, value, e["text"])
            out.append({**e, "label": q.get("label", ""), "value": value})
        return out

    def ask_human(self, job: Job) -> None:
        for q in self.missing:
            self.memory.unknown(q, job.company)
        agent_journal.note(
            self.memory.path.parent,
            "form",
            f"LinkedIn: нужен ваш ответ · {job.company}",
            why="; ".join(q["label"] for q in self.missing)[:300],
            link=job.link,
        )


def _names(text: str) -> list[str]:
    """Имена собственные: заглавная не в начале предложения или внутри
    слова. Текст, где с заглавной каждое третье слово (немецкий), не судим.
    """
    words = re.findall(r"[^\W\d_][\w+#-]*", text)
    if sum(w[0].isupper() for w in words) * 3 > len(words) > 12:
        return [w for w in words if len(w) > 2 and w[1:] != w[1:].lower()]
    starts = {m.start(1) for m in re.finditer(r"(?:^|[.!?:\n]\s*)(\w)", text)}
    return [
        m.group()
        for m in re.finditer(r"[^\W\d_][\w+#-]*", text)
        if len(m.group()) > 2
        and (
            m.group()[1:] != m.group()[1:].lower()
            or (m.group()[0].isupper() and m.start() not in starts)
        )
    ]


def _whole(value: str) -> str:
    """«1.5 years» → «1»: поле принимает только целое, вниз — честнее."""
    m = re.search(r"\d+(?:[.,]\d+)?", value)
    return str(int(float(m.group().replace(",", ".")))) if m else value


def _phone_country(options: list[str], phone: str) -> str:
    digits = re.sub(r"\D", "", phone)
    if not phone.startswith("+"):
        return ""
    if digits.startswith("7"):  # +7 делят Россия и Казахстан
        return next((o for o in options if re.match(r"russia", o, re.I)), "")
    hits = [
        (len(code), o)
        for o in options
        for code in re.findall(r"\(\+([\d ]+)\)", o)
        if digits.startswith(code.replace(" ", ""))
    ]
    return max(hits)[1] if hits else ""


def _follow(q: dict) -> bool:
    """Галочка «Follow <компания>»: LinkedIn ставит её сам."""
    return q["kind"] == "check" and q["label"].startswith("Follow ")


def _overrides(q: dict, learned: dict[str, str]) -> bool:
    """Чем можно заменить подставленное LinkedIn: вашим ответом, кодом
    страны и отказом от подписки. Почту и телефон аккаунта не трогаем."""
    mine = {form_fields.norm(k) for k in learned}
    return (
        form_fields.norm(q["label"]) in mine
        or _follow(q)
        or (q["kind"] == "select" and any("(+" in o for o in q["options"]))
    )
