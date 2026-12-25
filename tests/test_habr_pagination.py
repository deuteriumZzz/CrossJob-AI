"""Habr Career: выдача читается страницами, пока те приносят новое."""

from types import SimpleNamespace

from backend.platforms.habr_career import source as habr


def test_walks_pages_until_nothing_new(tmp_path, monkeypatch):
    pages = {1: ["1", "2"], 2: ["3", "4"], 3: ["4"]}  # на 3-й только повтор
    asked = []

    class Client:
        def search_html(self, position, page=1, **k):
            asked.append(page)
            return page

        def get_vacancy_html(self, vacancy_id):
            return vacancy_id

    monkeypatch.setattr(
        habr, "parse_search_results", lambda p: pages.get(p, [])
    )
    monkeypatch.setattr(habr, "parse_search_dates", lambda p: {})
    monkeypatch.setattr(habr, "parse_search_texts", lambda p: {})
    monkeypatch.setattr(
        habr,
        "habr_vacancy_to_job",
        lambda html, vid: SimpleNamespace(role=f"r{vid}", location=""),
    )
    monkeypatch.setattr(habr, "passes_blacklists", lambda j, p: True)

    jobs = habr.HabrCareerSource(Client()).search(
        {
            "outputFileDirectory": tmp_path,
            "habr_career": {"positions": ["Python"]},
        }
    )

    assert [j.role for j in jobs] == ["r1", "r2", "r3", "r4"]
    assert asked == [1, 2, 3]


def test_vacancy_without_level_is_found_with_level_filter(tmp_path):
    """Habr по фильтру уровня прячет вакансии, где уровень не указан."""

    def card(vid, title, grade=False):
        icon = '<svg><use xlink:href="/i.svg?v=1#grade"></use></svg>'
        return (
            '<div class="vacancy-card"><a class="vacancy-card__backdrop-link"'
            f' href="/vacancies/{vid}"></a><div class="vacancy-card__title">'
            f'{title}</div>{icon if grade else ""}</div>'
        )

    pages = {
        ("middle", 1): card(1, "Python разработчик", grade=True),
        (None, 1): card(1, "Python разработчик", grade=True)
        + card(2, "Python инженер")
        + card(3, "Python разработчик", grade=True)  # уровень не наш
        + card(4, "Senior Python разработчик"),
    }
    opened, asked = [], []

    class Client:
        def search_html(self, position, page=1, qualification=None, **k):
            asked.append((qualification, page))
            # после конца выдачи Habr отдаёт ту же страницу
            return pages[(qualification, 1)]

        def get_vacancy_html(self, vacancy_id):
            opened.append(vacancy_id)
            return ""

    habr.HabrCareerSource(Client()).search(
        {
            "outputFileDirectory": tmp_path,
            "levels": ["middle"],
            "habr_career": {"positions": ["Python"]},
        }
    )
    assert opened == ["1", "2"]
    assert asked == [("middle", 1), ("middle", 2), (None, 1), (None, 2)]
