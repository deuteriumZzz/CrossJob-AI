import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Optional

from selenium.common.exceptions import (
    ElementClickInterceptedException,
    StaleElementReferenceException,
)
from selenium.webdriver.common.by import By

from backend.core import agent_journal
from backend.core.logging import logger
from backend.jobs import activity
from backend.platforms.common.block_detection import (
    PlatformBlockedError,
    raise_if_page_blocked,
)
from backend.platforms.common.http_session import SubmissionUncertain
from backend.platforms.common.request_pacing import (
    note_rate_limit,
    wait_before_request,
)
from backend.platforms.linkedin.form_agent import LinkedInFormAgent

# ponytail: сверено на живой залогиненной сессии (2026-08-23, реальная
# 5-шаговая форма Easy Apply: Contact info → Resume → Additional
# Questions → Work authorization → Review). LinkedIn использует
# CSS-in-JS с хэшированными классами, которые меняются от сборки к
# сборке — по ним ничего не селектится стабильно, поэтому везде ниже
# либо атрибуты (role=, aria-label=, componentkey=), либо видимый
# текст кнопки. EASY_APPLY_BUTTON_XPATH/DISMISS_XPATH/DISCARD_XPATH
# подтверждены как есть, без изменений — остальное ниже было неверным
# и переписано по факту.
EASY_APPLY_BUTTON_XPATH = (
    "//button[contains(@class,'jobs-apply-button') or "
    ".//span[contains(text(),'Easy Apply')]]"
)
# Кнопки "Next"/"Review"/"Submit application" не имеют aria-label
# вообще (подтверждено — было null на живой форме), только видимый
# текст — раньше матчилось по несуществующему aria-label и НИКОГДА не
# срабатывало.
NEXT_OR_REVIEW_XPATH = (
    "//button[normalize-space(.)='Next' or normalize-space(.)='Review']"
)
SUBMIT_XPATH = "//button[normalize-space(.)='Submit application']"
# «Job search safety reminder» вместо формы — напоминание, жмём дальше.
CONTINUE_XPATH = "//button[normalize-space(.)='Continue applying']"
_CLOSED_XPATH = (
    "//*[contains(text(),'No longer accepting') or "
    "contains(text(),'Not currently accepting')]"
)
DISMISS_XPATH = "//button[@aria-label='Dismiss']"
DISCARD_XPATH = "//button[contains(.,'Discard')]"
# Нативный <dialog>, не div.jobs-easy-apply-modal/div[role='dialog']
# (подтверждено — старый селектор не находит ничего на текущей
# разметке).
MODAL_SELECTOR = "dialog[data-testid='dialog']"
# Плашка под названием вакансии. Гостевой поиск с f_WT=2 («удалённо») всё
# равно отдаёт офисные (вживую 24.12) — сверяем на самой странице.
_FORMAT_XPATH = (
    "//*[normalize-space(text())='On-site' or normalize-space(text())="
    "'Hybrid' or normalize-space(text())='Remote']"
)
_FORMATS = {"On-site": "onsite", "Hybrid": "hybrid", "Remote": "remote"}
MAX_STEPS = 12
MAX_REJECTIONS = 3
STEP_WAIT_SECONDS = 12


def _wait_for_submission(driver) -> bool:
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        body = driver.find_element(By.TAG_NAME, "body").text
        if re.search(
            r"application (?:was |has been )?(?:submitted|sent)", body, re.I
        ):
            return True
        time.sleep(1)
    return False


def _submit_once(driver) -> bool:
    for button in driver.find_elements(By.XPATH, SUBMIT_XPATH):
        try:
            if not button.is_displayed():
                continue
        except StaleElementReferenceException:
            continue
        try:
            button.click()
            if _wait_for_submission(driver):
                return True
        except Exception as exc:
            raise SubmissionUncertain(
                "LinkedIn submission could not be confirmed"
            ) from exc
        raise SubmissionUncertain("LinkedIn did not confirm the submission")
    return False


def open_job(driver, job, formats: list[str]) -> bool:
    """Открывает вакансию; False — формат работы не из выбранных."""
    wait_before_request("linkedin")
    driver.get(job.link)
    try:
        raise_if_page_blocked(driver)
    except PlatformBlockedError:
        note_rate_limit("linkedin")
        raise
    shown = _work_format(driver) if formats else ""
    if shown and shown not in formats:
        logger.info(f"{job.link}: формат {shown}, а ищем {formats} — мимо.")
        return False
    return True


def run_easy_apply(
    driver,
    job,
    agent: LinkedInFormAgent,
    dry_run: bool,
    failure_log: Optional[Path] = None,
) -> tuple[bool, str]:
    """Проводит кандидата через многошаговую форму Easy Apply на уже
    открытой странице (open_job). Возвращает
    (True, "") если отклик отправлен (или был бы отправлен, в dry-run
    режиме); (False, reason) — если форма упёрлась в то, что нельзя
    безопасно обработать: вакансия пропускается, а не обрабатывается
    наугад. reason разделяет "closed" (вакансию закрыли между поиском
    и откликом — нормальный race condition, не баг) от "no_button"/
    "stuck"/"exceeded_steps" (форма действительно не прошла) — вызывающий
    код в main.py пишет их в applied_log разными статусами, чтобы
    закрытые вакансии не раздували метрику реальных сломанных форм.

    Поля читает, заполняет и запоминает LinkedInFormAgent. need_answer —
    в форме обязательный вопрос, на который в резюме и анкете нет ответа:
    агент не выдумывает, вопрос ждёт человека в настройках Кейса."""
    # ponytail: вакансия дошла сюда уже пройдя f_AL=true в поиске (см.
    # search.py) — Easy Apply на ней точно был. Тяжёлый SPA-рендер
    # LinkedIn не всегда укладывается в 2с, из-за чего единственная
    # попытка клика ловила кнопку до её появления в DOM и хорошо
    # подходящие вакансии ложно уходили в "No Easy Apply button".
    # Поллинг вместо одного sleep+click, пока кнопка не появится.
    clicked = False
    for _ in range(8):
        if _click(driver, EASY_APPLY_BUTTON_XPATH):
            clicked = True
            break
        time.sleep(1)
    if not clicked:
        # ponytail: подтверждено живьём 2026-09-12 — вакансия, которая
        # была открыта в момент поиска, к моменту отклика уже закрыта
        # ("No longer accepting applications" прямо на странице). Это
        # не баг разбора формы, а нормальный исход гонки между поиском
        # и откликом — отдельное сообщение в логе, чтобы не гонять
        # живой браузер заново, выясняя то же самое.
        closed = driver.find_elements(By.XPATH, _CLOSED_XPATH)
        if closed:
            logger.info(
                f"{job.link} is no longer accepting applications, skipping."
            )
            return False, "closed"
        logger.warning(f"No Easy Apply button on {job.link}, skipping.")
        log_failure(driver, job, "no_button", 0, [], failure_log)
        return False, "no_button"
    # Подтверждено живьём 2026-10-07: кнопка есть уже на недогруженной
    # странице (серые заглушки), клик по ней тогда ничего не открывает, а
    # окно формы на загруженной странице появляется не за 2с, а за
    # несколько секунд — раньше бот смотрел на пустую страницу и писал
    # "stuck (no Next/Submit)" на ВСЕХ вакансиях. Ждём окно и, если его
    # нет, жмём кнопку ещё раз.
    for attempt in range(3):
        if _wait_for_modal(driver, 10):
            break
        logger.info(
            f"Окно Easy Apply не открылось (попытка {attempt + 1}/3) на "
            f"{job.link} — жму кнопку ещё раз."
        )
        if attempt == 1:
            # Страница могла так и не догрузиться (серые заглушки на
            # месте описания) — тогда клик не доходит до обработчика.
            # Перезагрузка и пауза, потом снова клик.
            driver.refresh()
            time.sleep(8)
        _click(driver, EASY_APPLY_BUTTON_XPATH)
    else:
        logger.warning(f"Easy Apply modal never opened on {job.link}.")
        log_failure(driver, job, "no_modal", 0, [], failure_log)
        return False, "no_modal"
    time.sleep(1)

    if _click(driver, CONTINUE_XPATH):
        time.sleep(2)

    def give_up(reason: str, step: int) -> tuple[bool, str]:
        log_failure(driver, job, reason, step, _asked(agent), failure_log)
        _dismiss(driver)
        return False, reason

    errors: list[dict] = []
    rejections = 0
    for step in range(1, MAX_STEPS + 1):
        form = _form(driver)
        if form is None:
            log_failure(driver, job, "stuck", step, [], failure_log)
            return False, "stuck"
        if not agent.choose_resume(driver, form):
            return give_up("resume_not_attached", step)
        activity.say("form", job, step=step)
        agent.fill_step(driver, form, job, errors)
        activity.say("form", job, step=step, fields=len(agent.step))
        if agent.documents:
            agent_journal.note(
                agent.memory.path.parent,
                "form",
                f"LinkedIn: отсеял отклик · {job.company}",
                why="похоже на мошенников, просят: "
                + "; ".join(agent.documents)[:200],
                link=job.link,
            )
            return give_up("asks_documents", step)
        if agent.missing:
            activity.say("ask", job)
            agent.ask_human(job)
            return give_up("need_answer", step)

        # dry-run: до кнопки Submit дошли — это и есть «отправили бы», но
        # НЕ нажимаем её. Раньше здесь стоял _click(SUBMIT_XPATH) и в
        # dry-run: он настоящим кликом отправлял отклик, а затем только
        # писал "Would submit" (найдено 2026-10-07 — тестовый проход ушёл
        # реальными откликами).
        if dry_run:
            if _is_displayed(driver, SUBMIT_XPATH):
                logger.info(
                    f"[dry run] Would submit Easy Apply: {job.role} "
                    f"at {job.company}"
                )
                _dismiss(driver)
                return True, ""
        elif _submit_once(driver):
            agent.step_accepted()
            return True, ""

        before = form.text
        if not _click(driver, NEXT_OR_REVIEW_XPATH):
            return give_up("stuck", step)
        found = _wait_next_step(driver, agent, before)
        if found is None:
            return give_up("stuck", step)
        if not found:
            agent.step_accepted()
            errors, rejections = [], 0
            continue
        errors = agent.step_rejected(found)
        rejections += 1
        logger.info(f"LinkedIn: форма не приняла ответы: {errors}")
        if rejections >= MAX_REJECTIONS:
            return give_up("validation", step)

    return give_up("exceeded_steps", MAX_STEPS)


def _work_format(driver) -> str:
    """Формат работы с плашки вакансии; плашки нет — пусто. Страница
    догружается, поэтому ждём несколько секунд."""
    for _ in range(6):
        for el in driver.find_elements(By.XPATH, _FORMAT_XPATH):
            try:
                if el.is_displayed():
                    return _FORMATS.get(el.text.strip(), "")
            except StaleElementReferenceException:
                continue
        time.sleep(1)
    return ""


def _form(driver):
    found = driver.find_elements(By.CSS_SELECTOR, MODAL_SELECTOR)
    return found[-1] if found else None


def _asked(agent: LinkedInFormAgent) -> list[list[str]]:
    filled = [[q["kind"], q["label"]] for q, _v, _c in agent.step.values()]
    return filled + [[q["kind"], q["label"]] for q in agent.missing]


def _wait_next_step(
    driver, agent: LinkedInFormAgent, before: str
) -> Optional[list[dict]]:
    """После «Next»: [] — открылся следующий шаг, список — ошибки формы,
    None — не произошло ничего."""
    deadline = time.monotonic() + STEP_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(0.7)
        try:
            form = _form(driver)
            if form is None:
                continue
            errors = agent.errors(driver, form)
            if errors:
                return errors
            if form.text != before:
                time.sleep(0.7)  # ошибка появляется чуть позже перерисовки
                return agent.errors(driver, form)
        except StaleElementReferenceException:
            continue
    return None


def _is_displayed(driver, xpath: str) -> bool:
    for el in driver.find_elements(By.XPATH, xpath):
        try:
            if el.is_displayed():
                return True
        except StaleElementReferenceException:
            continue
    return False


def _wait_for_modal(driver, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while True:
        if driver.find_elements(By.CSS_SELECTOR, MODAL_SELECTOR):
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.5)


_ERROR_SELECTOR = (
    "[role='alert'], .artdeco-inline-feedback--error, "
    "[data-test-form-element-error-messages]"
)


def log_failure(
    driver,
    job,
    reason: str,
    step: int,
    fields: list,
    failure_log: Optional[Path],
    error: str = "",
) -> None:
    """Одна строка JSON на каждый сбой Easy Apply + скриншот рядом — в
    applied_log причина пропуска не сохраняется (всё пишется как
    skipped_easy_apply_failed), и без неё не понять, на каком шаге/поле
    форма ломается. Диагностика не должна сама ронять отклик."""
    if failure_log is None:
        return
    try:
        try:
            errors = [
                e.text.strip()
                for e in driver.find_elements(By.CSS_SELECTOR, _ERROR_SELECTOR)
                if e.text.strip()
            ]
        except Exception:
            errors = []
        shot = ""
        try:
            shots = failure_log.parent / "easy_apply_failures"
            shots.mkdir(parents=True, exist_ok=True)
            job_id = str(job.link).rstrip("/").split("/")[-1] or "job"
            shot_path = shots / f"{datetime.now():%Y%m%d_%H%M%S}_{job_id}.png"
            if driver.save_screenshot(str(shot_path)):
                shot = shot_path.name
            form = _form(driver)
            if form is not None:  # разметка окна — чтобы разобрать сбой
                shot_path.with_suffix(".html").write_text(
                    form.get_attribute("outerHTML") or "", encoding="utf-8"
                )
        except Exception:
            pass
        record = {
            "at": datetime.now().astimezone().isoformat(),
            "link": job.link,
            "company": job.company,
            "role": job.role,
            "reason": reason,
            "step": step,
            "fields": fields,
            "errors": errors[:5],
            "error": error[:300],
            "screenshot": shot,
        }
        with failure_log.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception as e:
        logger.debug(f"Could not record Easy Apply failure: {e}")


def _click(driver, xpath: str) -> bool:
    """find_elements (не find_element) + фильтр по видимости: во время
    перехода между шагами модалка LinkedIn может держать в DOM узел
    предыдущего шага, совпадающий с тем же xpath, но скрытый — если
    он идёт первым, старый find_element(...).is_displayed() молча
    возвращал False, хотя рабочая кнопка рядом уже видна (это и есть
    "stuck (no Next/Submit)" из логов при реально доступной кнопке).
    Отдельно ретраим на ElementClickInterceptedException (кнопка
    видна, но перекрыта анимацией — прокручиваем и жмём ещё раз) и на
    StaleElementReferenceException (узел от предыдущего рендера —
    перезапрашиваем DOM), вместо того чтобы, как раньше, глушить обе
    вместе с «кнопки нет» одним bare except."""
    for attempt in range(2):
        for el in driver.find_elements(By.XPATH, xpath):
            try:
                if not el.is_displayed():
                    continue
            except StaleElementReferenceException:
                continue
            try:
                el.click()
                return True
            except ElementClickInterceptedException:
                try:
                    driver.execute_script(
                        "arguments[0].scrollIntoView({block: 'center'});", el
                    )
                    el.click()
                    return True
                except Exception as e:
                    logger.debug(
                        f"_click intercepted+scroll failed on {xpath}: {e}"
                    )
            except StaleElementReferenceException:
                break
            except Exception as e:
                logger.debug(f"_click failed on {xpath}: {e}")
        time.sleep(0.5)
    return False


def _dismiss(driver) -> None:
    if _click(driver, DISMISS_XPATH):
        time.sleep(0.5)
        _click(driver, DISCARD_XPATH)
