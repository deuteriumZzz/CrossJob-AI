from fastapi.testclient import TestClient

from backend.api.app import app
from backend.api.services import suggest

_ANSWERS = {
    "https://api.hh.ru/professional_roles": {
        "categories": [
            {
                "name": "ИТ",
                "roles": [{"id": "96", "name": "Программист, разработчик"}],
            },
            {
                "name": "Другое",
                "roles": [{"id": "96", "name": "Программист, разработчик"}],
            },
        ]
    },
    "https://api.hh.ru/metro": [
        {
            "name": "Москва",
            "lines": [
                {
                    "name": "Кольцевая",
                    "hex_color": "915133",
                    "stations": [
                        {
                            "id": "5.71",
                            "name": "Курская",
                            "lat": 55.75,
                            "lng": 37.66,
                        }
                    ],
                },
            ],
        }
    ],
    "https://career.habr.com/api/frontend/suggestions/locations": {
        "list": [
            {"value": "c_678", "title": "Москва", "subtitle": "Россия"},
            {
                "value": "r_14068",
                "title": "Москва и область",
                "subtitle": "Россия",
            },
        ]
    },
}


def _fake(monkeypatch):
    monkeypatch.setattr(
        suggest, "_get", lambda url, params=None: _ANSWERS[url]
    )
    for fn in (
        suggest._hh_roles,
        suggest._hh_industries,
        suggest._hh_metro,
        suggest.suggest,
    ):
        fn.cache_clear()


def test_dictionaries_give_real_ids_and_names(monkeypatch):
    _fake(monkeypatch)
    assert suggest.suggest("hh_role", "програм") == (
        {"id": "96", "title": "Программист, разработчик", "sub": "ИТ"},
    )
    station = suggest.suggest("hh_metro", "курс")[0]
    assert (station["id"], station["color"], station["lat"]) == (
        "5.71",
        "#915133",
        55.75,
    )
    assert suggest.labels("hh_role", ["96", "1"]) == {
        "96": "Программист, разработчик"
    }


def test_habr_offers_only_cities_with_plain_ids(monkeypatch):
    _fake(monkeypatch)
    assert [r["id"] for r in suggest.suggest("habr_city", "моск")] == ["678"]


def test_route_checks_kind_and_short_queries(monkeypatch):
    _fake(monkeypatch)
    client = TestClient(app)
    assert (
        client.get(
            "/api/suggest", params={"kind": "nope", "q": "ab"}
        ).status_code
        == 400
    )
    assert client.get(
        "/api/suggest", params={"kind": "hh_role", "q": "п"}
    ).json() == {"items": []}
    assert client.get(
        "/api/suggest", params={"kind": "hh_role", "ids": "96"}
    ).json() == {"labels": {"96": "Программист, разработчик"}}


def test_address_title_skips_house_number():
    assert (
        suggest._short("77, 1-я Тверская-Ямская улица, Москва")
        == "1-я Тверская-Ямская улица, 77"
    )
    assert (
        suggest._short("Центральный телеграф, 7, Тверская улица")
        == "Центральный телеграф"
    )
