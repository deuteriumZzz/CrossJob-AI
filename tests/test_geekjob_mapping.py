from backend.platforms.geekjob.mapping import (
    geekjob_vacancy_to_job,
    parse_search_results,
)
from backend.platforms.geekjob.source import GeekjobSource

SEARCH_HTML = """
<ul class="collection serp-list" id="serplist">
  <li class="collection-item avatar ">
    <div class="info"><a href="/vacancy/abc123" target="_blank">Москва<br>
    <span class="salary">до 300K</span></a></div>
    <p class="truncate vacancy-name">
    <a href="/vacancy/abc123" class="title"
    target="_blank">Python разработчик</a></p>
    <p class="truncate company-name">
    <a href="/vacancy/abc123" target="_blank"> Acme LLC</a></p>
  </li>
  <li class="collection-item avatar ">
    <p class="truncate vacancy-name">
    <a href="/vacancy/def456" class="title"
    target="_blank">Backend Engineer</a></p>
    <p class="truncate company-name">
    <a href="/vacancy/def456" target="_blank"> Wayfair</a></p>
  </li>
</ul>
"""

VACANCY_HTML = """
<header>
  <h1>Python разработчик</h1>
  <h5 class="company-name">Прямой работодатель
  <a href="/company/1">Acme LLC</a></h5>
  <div class="location">Москва</div>
</header>
<div id="vacancy-description"><p>Нужен <b>питонист</b>.</p></div>
"""


def test_parse_search_results_extracts_id_and_title():
    results = parse_search_results(SEARCH_HTML)
    assert [(r["id"], r["title"]) for r in results] == [
        ("abc123", "Python разработчик"),
        ("def456", "Backend Engineer"),
    ]


def test_geekjob_vacancy_to_job_maps_fields():
    job = geekjob_vacancy_to_job(VACANCY_HTML, "abc123")
    assert job.role == "Python разработчик"
    assert job.company == "Acme LLC"
    assert job.location == "Москва"
    assert job.link == "https://geekjob.ru/vacancy/abc123"
    assert job.source == "geekjob"
    assert job.external_id == "abc123"
    assert job.apply_method == "geekjob_manual"
    assert "питонист" in job.description
    assert "<" not in job.description


def test_removed_vacancy_stub_is_not_a_vacancy():
    """Снятую вакансию GeekJob отдаёт с кодом 200 и страницей без h1."""

    class FakeClient:
        def search_vacancies(self, position, page=1, filters=None):
            if page > 1:
                return []
            return [{"id": "gone"}, {"id": "abc123"}]

        def get_vacancy_html(self, vacancy_id):
            stub = "<title>🐷🐷🐷</title><p>архив</p>"
            return stub if vacancy_id == "gone" else VACANCY_HTML

    jobs = GeekjobSource(FakeClient()).search({"positions": ["Python"]})
    assert [job.external_id for job in jobs] == ["abc123"]
