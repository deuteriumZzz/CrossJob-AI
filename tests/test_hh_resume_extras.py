from backend.platforms.headhunter import letters, resume_review


def test_links_are_added_only_when_the_vacancy_asks():
    links = (
        "Портфолио | https://a.dev\n"
        "ML-проект | https://b.dev | ml, нейросет\n"
        "мусор без ссылки"
    )
    text = letters.links_for(links, "Python developer")
    assert text == "Портфолио: https://a.dev"
    assert "https://b.dev" in letters.links_for(links, "Нейросети и Python")


def test_numbers_absent_from_the_source_are_reported():
    source = "5 лет опыта, 60 тестов"
    assert resume_review.invented("60 тестов, ускорил на 40%", source) == [
        "40"
    ]
    assert resume_review.invented("5 лет", source) == []
