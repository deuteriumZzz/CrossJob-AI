from typing import Optional, Union

from bs4 import BeautifulSoup

from backend.jobs.html_text import strip_html
from backend.jobs.job import Job

HC_BASE_URL = "https://career.habr.com"
REMOTE_LABEL = "Можно удалённо"


def _extract_location(soup: BeautifulSoup) -> str:
    """Подтверждено прямым запросом (2026-09-05) на 2 живых вакансиях:
    блок "Условия" (.vacancy-meta) содержит один чип с иконкой формата
    работы (svg-icon--icon-format -> "Можно удалённо") ЛИБО с иконкой
    геометки (svg-icon--icon-placemark -> название города, например
    "Новосибирск"). Тот же класс .vacancy-meta есть и у блока
    "Требования" (роль/грейд/навыки) — поэтому матчим по классу иконки,
    а не по позиции чипа. Если чипов формата/локации нет вообще —
    вакансия без пометки, возвращаем ''."""
    location = ""
    for icon in soup.select(".vacancy-meta svg.svg-icon"):
        raw_classes: Optional[Union[str, list]] = icon.get("class")
        if raw_classes is None:
            classes: list[str] = []
        elif isinstance(raw_classes, str):
            classes = [raw_classes]
        else:
            classes = raw_classes
        chip = icon.find_parent(class_="basic-chip")
        text_el = chip.select_one(".chip-with-icon__text") if chip else None
        text = text_el.get_text(strip=True) if text_el else ""
        if any("icon-format" in c for c in classes):
            return text or REMOTE_LABEL
        if any("icon-placemark" in c for c in classes):
            location = text
    return location


def parse_search_results(html: str) -> list[str]:
    """id вакансий с /vacancies?q=... — карточка отдаёт достаточно
    для дедупликации (ссылка), остальные поля надёжнее взять со
    страницы вакансии (см. habr_vacancy_to_job)."""
    soup = BeautifulSoup(html, "html.parser")
    seen: set = set()
    results = []
    for link in soup.select("a.vacancy-card__backdrop-link[href]"):
        href = str(link.get("href", ""))
        if not href.startswith("/vacancies/"):
            continue
        vacancy_id = href.removeprefix("/vacancies/")
        if vacancy_id in seen:
            continue
        seen.add(vacancy_id)
        results.append(vacancy_id)
    return results


def parse_search_dates(html: str) -> dict[str, str]:
    """id вакансии → дата публикации (ISO) из <time datetime> карточки
    выдачи: по ней период «Опубликовано» применяется без открытия
    страницы вакансии."""
    soup = BeautifulSoup(html, "html.parser")
    dates: dict[str, str] = {}
    for card in soup.select(".vacancy-card"):
        link = card.select_one("a.vacancy-card__backdrop-link[href]")
        stamp = card.select_one("time[datetime]")
        if link is None or stamp is None:
            continue
        href = str(link.get("href", ""))
        if href.startswith("/vacancies/"):
            dates[href.removeprefix("/vacancies/")] = str(
                stamp.get("datetime", "")
            )
    return dates


def parse_search_texts(html: str) -> dict[str, str]:
    """id вакансии → название и навыки карточки: видно, та ли технология."""
    soup = BeautifulSoup(html, "html.parser")
    texts: dict[str, str] = {}
    for card in soup.select(".vacancy-card"):
        link = card.select_one("a.vacancy-card__backdrop-link[href]")
        if link is None:
            continue
        parts = card.select(".vacancy-card__title, .vacancy-card__skills")
        texts[str(link.get("href", "")).removeprefix("/vacancies/")] = (
            " ".join(p.get_text(" ", strip=True) for p in parts)
        )
    return texts


def parse_levelled_ids(html: str) -> set[str]:
    """id карточек, где работодатель указал уровень (значок «grade»)."""
    return {
        str(link.get("href", "")).removeprefix("/vacancies/")
        for card in BeautifulSoup(html, "html.parser").select(".vacancy-card")
        if (link := card.select_one("a.vacancy-card__backdrop-link[href]"))
        and any(
            str(icon.get("xlink:href", "")).endswith("#grade")
            for icon in card.select("use")
        )
    }


def habr_vacancy_to_job(html: str, vacancy_id: str) -> Job:
    """Подтверждено прямым запросом (2026-08-28): .vacancy-header__title/
    .vacancy-company__title/.vacancy-header__salary/.vacancy-description__text
    — стабильные CSS-классы разметки career.habr.com (JSON-LD на странице
    нет). location — см. docstring _extract_location. apply_method всегда
    "habr_career_manual" — отклик требует входа через SSO Хабра, см.
    client.py."""
    soup = BeautifulSoup(html, "html.parser")

    title = soup.select_one(".vacancy-header__title .page-title__title")
    company = soup.select_one(".vacancy-company__title")
    salary = soup.select_one(
        ".vacancy-header__salary .predicted-salary__title"
    )
    description = soup.select_one(".vacancy-description__text")

    return Job(
        role=title.get_text(strip=True) if title else "",
        company=company.get_text(strip=True) if company else "",
        location=_extract_location(soup),
        link=f"{HC_BASE_URL}/vacancies/{vacancy_id}",
        description=strip_html(str(description)) if description else "",
        source="habr_career",
        external_id=vacancy_id,
        apply_method="habr_career_manual",
        salary=salary.get_text(strip=True) if salary else "",
    )
