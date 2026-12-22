from unittest.mock import MagicMock

from src.job_sources.habr_career.mapping import (
    habr_vacancy_to_job,
    parse_search_results,
)
from src.job_sources.habr_career.source import HabrCareerSource

SEARCH_HTML = """
<div class="vacancy-card">
  <a class="vacancy-card__backdrop-link" href="/vacancies/111"></a>
  <div class="vacancy-card__title"><a class="vacancy-card__title-link" href="/vacancies/111">Python разработчик</a></div>
</div>
<div class="vacancy-card">
  <a class="vacancy-card__backdrop-link" href="/vacancies/222"></a>
  <div class="vacancy-card__title"><a class="vacancy-card__title-link" href="/vacancies/222">Backend Engineer</a></div>
</div>
<div class="vacancy-card">
  <a class="vacancy-card__backdrop-link" href="/vacancies/111"></a>
</div>
"""

VACANCY_HTML = """
<html><body>
<div class="vacancy-header__title">
  <div class="page-title"><h1 class="page-title__title">Python разработчик</h1></div>
</div>
<div class="vacancy-header__salary">
  <div class="predicted-salary"><h4 class="predicted-salary__title">200 000 - 300 000 RUR</h4></div>
</div>
<div class="vacancy-company">
  <h2 class="vacancy-company__title">Acme LLC</h2>
</div>
<div class="vacancy-description__text"><p>Нужен <b>питонист</b>.</p></div>
</body></html>
"""


def test_parse_search_results_dedupes():
    assert parse_search_results(SEARCH_HTML) == ["111", "222"]


def test_habr_vacancy_to_job_maps_fields():
    job = habr_vacancy_to_job(VACANCY_HTML, "111")
    assert job.role == "Python разработчик"
    assert job.company == "Acme LLC"
    assert job.salary == "200 000 - 300 000 RUR"
    assert job.link == "https://career.habr.com/vacancies/111"
    assert job.source == "habr_career"
    assert job.external_id == "111"
    assert job.apply_method == "habr_career_manual"
    assert "питонист" in job.description
    assert "<" not in job.description


def test_habr_vacancy_to_job_missing_fields_degrades_gracefully():
    job = habr_vacancy_to_job("<html></html>", "111")
    assert job.link == "https://career.habr.com/vacancies/111"
    assert job.source == "habr_career"
    assert job.role == ""
    assert job.location == ""


def _conditions_html(chip_svg_class: str, chip_text: str) -> str:
    return f"""
<html><body>
<div class="vacancy-meta">
  <div class="basic-chip">
    <div class="chip-with-icon__icon"><svg class="svg-icon {chip_svg_class}"></svg></div>
    <span class="chip-with-icon__text">{chip_text}</span>
  </div>
</div>
</body></html>
"""


def test_habr_vacancy_to_job_extracts_remote_location():
    html = _conditions_html("svg-icon--icon-format", "Можно удалённо")
    assert habr_vacancy_to_job(html, "111").location == "Можно удалённо"


def test_habr_vacancy_to_job_extracts_city_location():
    html = _conditions_html("svg-icon--icon-placemark", "Новосибирск")
    assert habr_vacancy_to_job(html, "111").location == "Новосибирск"


def test_source_search_passes_remote_only_and_qualification_filters():
    """preferences.habr_career.{remote_only,qualification,employment_type}
    должны долетать до client.search_html как есть (см. remote=true/
    qid=/employment_type= в src/job_sources/habr_career/client.py)."""
    client = MagicMock()
    client.search_html.return_value = ""
    source = HabrCareerSource(client)

    source.search(
        {
            "habr_career": {
                "positions": ["python"],
                "remote_only": True,
                "qualification": "senior",
                "employment_type": "full_time",
            }
        }
    )

    client.search_html.assert_called_with(
        "python",
        page=1,
        remote_only=True,
        qualification="senior",
        employment_type="full_time",
        only_with_salary=False,
        specialization_ids=None,
        skill_ids=None,
        company_ids=None,
        city_id=None,
        salary_min=None,
        salary_currency="RUR",
    )


def test_source_search_without_filters_passes_none():
    client = MagicMock()
    client.search_html.return_value = ""
    source = HabrCareerSource(client)

    source.search({"habr_career": {"positions": ["python"]}})

    client.search_html.assert_called_with(
        "python",
        page=1,
        remote_only=False,
        qualification=None,
        employment_type=None,
        only_with_salary=False,
        specialization_ids=None,
        skill_ids=None,
        company_ids=None,
        city_id=None,
        salary_min=None,
        salary_currency="RUR",
    )


if __name__ == "__main__":
    test_parse_search_results_dedupes()
    test_habr_vacancy_to_job_maps_fields()
    test_habr_vacancy_to_job_missing_fields_degrades_gracefully()
    test_habr_vacancy_to_job_extracts_remote_location()
    test_habr_vacancy_to_job_extracts_city_location()
    test_source_search_passes_remote_only_and_qualification_filters()
    test_source_search_without_filters_passes_none()
    print("All tests passed.")
