"""Подсказки для фильтров площадок: пишешь название — получаешь настоящий ID.

Все источники открыты без входа: справочники api.hh.ru, подсказки Хабр
Карьеры и гостевые подсказки LinkedIn. Ответ — [{id, title, sub}].
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any, Callable

import httpx

_UA = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) CrossJob/1.0"
}
_LIMIT = 12


def _get(url: str, params: dict | None = None) -> Any:
    response = httpx.get(
        url,
        params=params,
        headers={**_UA, "Accept": "application/json"},
        timeout=8,
    )
    response.raise_for_status()
    return response.json()


# ── справочники hh: целиком один раз за запуск ─────────────────────────
@lru_cache(maxsize=1)
def _hh_roles() -> list[dict]:
    roles: dict[str, dict] = {}  # одна роль бывает в нескольких категориях
    for c in _get("https://api.hh.ru/professional_roles")["categories"]:
        for r in c["roles"]:
            roles.setdefault(
                r["id"], {"id": r["id"], "title": r["name"], "sub": c["name"]}
            )
    return list(roles.values())


@lru_cache(maxsize=1)
def _hh_industries() -> list[dict]:
    return [
        {"id": i["id"], "title": i["name"], "sub": top["name"]}
        for top in _get("https://api.hh.ru/industries")
        for i in [top, *top["industries"]]
    ]


@lru_cache(maxsize=1)
def _hh_metro() -> list[dict]:
    return [
        {
            "id": s["id"],
            "title": s["name"],
            "sub": f"{city['name']} · {line['name']}",
            "color": "#" + (line.get("hex_color") or "888888"),
            "lat": s.get("lat"),
            "lng": s.get("lng"),
        }
        for city in _get("https://api.hh.ru/metro")
        for line in city["lines"]
        for s in line["stations"]
    ]


def _local(rows: Callable[[], list[dict]]) -> Callable[[str], list[dict]]:
    def search(q: str) -> list[dict]:
        q = q.lower()
        hits = [r for r in rows() if q in r["title"].lower()]
        # сначала те, что начинаются с запроса
        return sorted(hits, key=lambda r: not r["title"].lower().startswith(q))

    return search


# ── подсказки по запросу ───────────────────────────────────────────────
def _hh_company(q: str) -> list[dict]:
    items = (
        _get("https://api.hh.ru/suggests/companies", {"text": q}).get("items")
        or []
    )
    return [
        {
            "id": i["id"],
            "title": i["text"],
            "sub": (i.get("area") or {}).get("name", ""),
        }
        for i in items
    ]


def _habr(kind: str) -> Callable[[str], list[dict]]:
    def search(q: str) -> list[dict]:
        rows = (
            _get(
                f"https://career.habr.com/api/frontend/suggestions/{kind}",
                {"term": q},
            ).get("list")
            or []
        )
        out = []
        for r in rows:
            value = str(r.get("value"))
            if kind == "locations":
                if not value.startswith(
                    "c_"
                ):  # поиск Хабра принимает только города
                    continue
                value = value[2:]
            out.append(
                {
                    "id": value,
                    "title": r.get("title") or "",
                    "sub": r.get("subtitle") or "",
                }
            )
        return out

    return search


def _linkedin(kind: str) -> Callable[[str], list[dict]]:
    params = {"typeaheadType": kind}
    if kind == "GEO":
        params["geoTypes"] = (
            "POPULATED_PLACE,ADMIN_DIVISION_2,MARKET_AREA,COUNTRY_REGION"
        )

    def search(q: str) -> list[dict]:
        rows = _get(
            "https://www.linkedin.com/jobs-guest/api/typeaheadHits",
            {**params, "query": q},
        )
        return [
            {
                "id": str(r["id"]),
                "title": r.get("displayName") or "",
                "sub": "",
            }
            for r in rows or []
        ]

    return search


def _address(q: str) -> list[dict]:
    """Адрес → точка (OpenStreetMap). Только по кнопке «Найти»: правила
    Nominatim запрещают подсказки на каждую букву."""
    rows = _get(
        "https://nominatim.openstreetmap.org/search",
        {"q": q, "format": "json", "limit": 6, "accept-language": "ru"},
    )
    return [
        {
            "id": r["place_id"],
            "title": _short(r["display_name"]),
            "sub": r["display_name"],
            "lat": float(r["lat"]),
            "lng": float(r["lon"]),
        }
        for r in rows or []
    ]


def _short(name: str) -> str:
    parts = [p.strip() for p in name.split(",")]
    # «77, 1-я Тверская-Ямская улица, …» → «1-я Тверская-Ямская улица, 77»
    return (
        f"{parts[1]}, {parts[0]}"
        if parts[0].isdigit() and len(parts) > 1
        else parts[0]
    )


KINDS: dict[str, Callable[[str], list[dict]]] = {
    "hh_role": _local(_hh_roles),
    "hh_industry": _local(_hh_industries),
    "hh_metro": _local(_hh_metro),
    "hh_company": _hh_company,
    "habr_skill": _habr("skills"),
    "habr_city": _habr("locations"),
    "habr_company": _habr("companies"),
    "li_company": _linkedin("COMPANY"),
    "li_geo": _linkedin("GEO"),
    "address": _address,
}
# у справочников название находится и по сохранённому ID
_DICTS = {
    "hh_role": _hh_roles,
    "hh_industry": _hh_industries,
    "hh_metro": _hh_metro,
}


@lru_cache(maxsize=512)
def suggest(kind: str, q: str) -> tuple[dict, ...]:
    return tuple(KINDS[kind](q)[:_LIMIT])


def labels(kind: str, ids: list[str]) -> dict[str, str]:
    rows = _DICTS.get(kind)
    if not rows:
        return {}
    wanted = set(ids)
    return {r["id"]: r["title"] for r in rows() if r["id"] in wanted}
