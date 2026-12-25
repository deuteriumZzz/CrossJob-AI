"""Заполнение анкет на сайтах компаний."""

from pathlib import Path
from typing import Any, Callable

import yaml
from pdfminer.high_level import extract_text

from backend.browser import form_fields, forms_browser
from backend.contacts.contact_book import ContactBook
from backend.core import agent_journal
from backend.core.constants import PLAIN_TEXT_RESUME_YAML, RESUME_PDF
from backend.core.logging import logger
from backend.jobs import pay
from backend.outreach.form_fill import prefill_application
from backend.platforms.headhunter import candidate_profile
from backend.resume.routing import resolve_resume


def _direct_applicant(
    parameters: dict, russian: bool
) -> tuple[dict, Path, str]:
    """Кто откликается: личные данные, PDF резюме на языке анкеты и его текст."""

    data_folder: Path = parameters["dataFolder"]
    resume_yaml = Path(
        parameters.get("plainTextResumeFile")
        or data_folder / PLAIN_TEXT_RESUME_YAML
    )
    text = (
        resume_yaml.read_text(encoding="utf-8") if resume_yaml.exists() else ""
    )
    person = (yaml.safe_load(text) or {}).get("personal_information") or {}
    resume_pdf = resolve_resume(parameters, "email", russian)
    # контактов нет в одном резюме — бывают в другом
    other = resolve_resume(parameters, "email", not russian)
    for path in dict.fromkeys(p for p in (resume_pdf, other) if p):
        try:
            pdf_text = extract_text(str(path))
        except Exception as e:  # noqa: BLE001 — битый PDF: берём, что есть
            logger.warning(f"Резюме PDF для анкет: {e}")
            continue
        if path == resume_pdf and pdf_text.strip():
            text = pdf_text
        person = form_fields.applicant(pdf_text, person)
    return person, resume_pdf or data_folder / RESUME_PDF, text


class Applicant:
    """Кто отвечает в анкете. Язык узнаёт по её вопросам и берёт резюме на
    нём; start() — перед каждой следующей анкетой."""

    def __init__(self, parameters: dict):
        self._parameters = parameters
        self._hh_dir = parameters["dataFolder"] / "hh"
        self._read: dict[bool, tuple[dict, Path, str]] = {}
        self.russian = False
        self._questions: list[dict] = []

    def start(self) -> None:
        self.russian = False

    def data(self) -> tuple[dict, Path, str]:
        if self.russian not in self._read:
            self._read[self.russian] = _direct_applicant(
                self._parameters, self.russian
            )
        return self._read[self.russian]

    def resume(self) -> str:
        path = self.data()[1]
        return path.name if path.exists() else ""

    def facts(self) -> str:
        return (
            f"Резюме:\n{self.data()[2][:6000]}"
            f"{candidate_profile.profile_text(self._hh_dir, abroad=not self.russian)}"
            + candidate_profile.money_abroad(self._hh_dir, self._questions)
        )

    def own(self, questions: list[dict]) -> dict[int, tuple]:
        """Ответы без ИИ: контакты из резюме, анкета о себе, выученные."""

        # русская анкета остаётся русской и на странице из одних ссылок
        self.russian = self.russian or form_fields.is_russian(questions)
        self._questions = questions
        person, resume_pdf, _ = self.data()
        out = form_fields.known_answers(
            questions,
            person,
            candidate_profile.load_profile(self._hh_dir),
            candidate_profile.load_learned(self._hh_dir),
            str(resume_pdf) if resume_pdf.exists() else "",
        )
        for q in questions:
            # анкета не на русском или вопрос о долларах, евро —
            # рублёвая сумма не годится
            options = " ".join(map(str, q.get("options") or []))
            currency = pay.named(f"{q.get('label', '')} {options}")
            if (
                out.get(q["i"], ("", 0, ""))[2] == "learned"
                or currency == "RUB"
                or (self.russian and not currency)
            ):
                continue
            if not pay.about(q["label"]):
                continue
            out.pop(q["i"], None)
            if q.get("kind") == "text":
                value = pay.answer(
                    candidate_profile.salary_abroad(
                        self._parameters["dataFolder"]
                    ),
                    q["label"],
                    self._parameters["outputFileDirectory"],
                    single=q.get("type") == "number",
                    words=q.get("type") != "number" and not currency,
                )
                if value:
                    out[q["i"]] = (value, 100, "profile")
        return out


def open_direct_form(
    parameters: dict,
    link: str,
    cover_letter: str = "",
    on_sent: Callable[[], Any] = lambda: None,
) -> list[str]:
    """Окно Chrome с предзаполненной анкетой: дозаполняет и жмёт
    «Отправить» человек. Отправку агент замечает сам, а ответы, которые
    человек вписал в окне, запоминает для следующих анкет."""
    from backend.outreach import forms_agent

    output_folder: Path = parameters["outputFileDirectory"]
    applicant = Applicant(parameters)
    store = forms_agent.FormStore(output_folder)
    known: dict[str, str] = {}

    def fill(driver: Any) -> None:
        if not any(h in link for h in ("greenhouse.io", "lever.co")):
            # форма из чата или с любого сайта: с ответами агента и своими
            answers = (store.all().get(link) or {}).get("answers") or {}
            known.update(
                forms_agent.fill_saved(
                    driver, link, answers, own=applicant.own
                )
            )
            return
        person, resume_pdf, _ = applicant.data()
        for label in prefill_application(
            driver, link, person, resume_pdf, cover_letter
        ):
            known[label] = ""

    def learn(answers: dict[str, str]) -> None:
        learned = [
            label
            for label, value in answers.items()
            if candidate_profile.learn(
                parameters["dataFolder"] / "hh", label, value
            )
        ]
        if learned:
            agent_journal.note(
                output_folder,
                "learn",
                f"Запомнил ваши ответы: {len(learned)}",
                why="; ".join(learned)[:300],
                link=link,
            )
        on_sent()

    forms_browser.open_for_person(
        output_folder,
        fill,
        forms_agent.watch_sending(store, link, known, learn),
    )
    return list(known)


def run_direct_forms(
    parameters: dict, stop_event=None, only: str = "", chat: bool = False
) -> dict[str, int]:
    """Агент анкет: проходит вакансии «Сайтов компаний» из Базы с формой
    на Greenhouse/Lever и по режиму direct.form_mode отправляет сам или
    оставляет человеку (backend/outreach/forms_agent.py). chat — вместо них
    формы из чатов, only — одна анкета («Заполнить с агентом» в чате)."""
    from backend.ai import provider_chain
    from backend.outreach import forms_agent

    output_folder: Path = parameters["outputFileDirectory"]
    store = forms_agent.FormStore(output_folder)
    hh_dir = parameters["dataFolder"] / "hh"
    # в очередь чатов формы попадают, когда обновляется список диалогов
    items = (
        []
        if chat
        else forms_agent.queue(ContactBook(output_folder).all(), store)
    )
    if chat or only:
        items += forms_agent.chat_queue(store)
    if only:
        items = [i for i in items if i["link"] == only]
    if not items:
        return {}
    applicant = Applicant(parameters)

    def prefill(driver: Any, link: str) -> list[str]:
        applicant.start()
        # Greenhouse и Lever — знакомые поля по месту; любой другой сайт —
        # общий движок: прочитает подписи и типы полей сам
        if any(h in link for h in ("greenhouse.io", "lever.co")):
            person, resume_pdf, _ = applicant.data()
            return prefill_application(driver, link, person, resume_pdf, "")
        return forms_agent.open_page(driver, link)

    prefs = forms_agent.settings(parameters)
    counts = forms_agent.run(
        items,
        prefs,
        store,
        new_driver=lambda: forms_browser.AgentWindow(output_folder),
        prefill=prefill,
        ask=lambda system, user: provider_chain.ask(hh_dir, system, user),
        facts=applicant.facts,
        stop=(lambda: stop_event.is_set()) if stop_event is not None else None,
        own=applicant.own,
        resume=applicant.resume,
    )
    return counts


def send_direct_form(parameters: dict, link: str) -> dict[str, int]:
    """«Отправить» в карточке чата: без окна вписывает ответы из неё и шлёт."""
    from backend.outreach import forms_agent

    output_folder: Path = parameters["outputFileDirectory"]
    store = forms_agent.FormStore(output_folder)
    before = store.all()[link]
    store.set(link, state="fill", note="Вписываю ваши ответы")
    driver = None
    try:
        driver = forms_browser.AgentWindow(output_folder)
        rec = forms_agent.send_saved(
            driver, link, store, Applicant(parameters).own
        )
    except Exception as e:  # noqa: BLE001 — до кнопки не дошли, ответы целы
        logger.warning(f"Анкета из карточки: {e}")
        rec = store.set(
            link,
            state=before.get("state", "check"),
            note="Не отправил: форма не открылась — попробуйте ещё раз",
        )
    finally:
        if driver is not None:
            driver.quit()
    gone = rec["state"] == "gone"
    agent_journal.note(
        output_folder,
        "form",
        ("Отправил анкету" if gone else "Не отправил анкету")
        + f" · {rec.get('company') or link}",
        why="вы нажали «Отправить» в чате" if gone else rec["note"],
        link=link,
        chat=rec.get("chat_id", ""),
    )
    return {rec["state"]: 1}
