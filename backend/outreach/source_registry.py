"""Реестр найденных источников: сайты компаний и Telegram-каналы.

Поверх уже собираемых данных (посты и вакансии): разведка находит в них
ссылки на ATS/сайты/каналы, проверяет и складывает сюда. Активные
компании подмешиваются в «Прямой поиск», активные каналы — в
telegram_web.channels. Реестр — обычный JSON рядом с остальными файлами
состояния (output/source_registry.json), чтобы не заводить БД ради
тысячи записей."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

from backend.core.file_lock import atomic_write_text, state_file_lock

REGISTRY_FILE = "source_registry.json"


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def normalize_domain(value: str) -> str:
    """«https://www.Acme.io/jobs», «acme.io», «hr@acme.io» → acme.io."""
    value = str(value or "").strip().lower()
    if not value:
        return ""
    if "@" in value and "://" not in value:
        value = value.split("@", 1)[1]
    if "://" not in value:
        value = "https://" + value
    try:
        host = (urlparse(value).hostname or "").lower()
    except ValueError:
        return ""
    return host.removeprefix("www.")


def normalize_channel(value: str) -> str:
    """«@Back_Rabota», «https://t.me/back_rabota» → back_rabota."""
    value = str(value or "").strip().rstrip("/")
    if "t.me/" in value.lower():
        value = value.rsplit("/", 1)[-1]
    return value.lstrip("@").strip().lower()


class SourceRegistry:
    """{companies: {key: {...}}, channels: {username: {...}}}."""

    def __init__(self, output_folder: Path):
        self.path = Path(output_folder) / REGISTRY_FILE

    def _load(self) -> dict:
        if not self.path.exists():
            return {"companies": {}, "channels": {}}
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"companies": {}, "channels": {}}
        if not isinstance(data, dict):
            return {"companies": {}, "channels": {}}
        data.setdefault("companies", {})
        data.setdefault("channels", {})
        return data

    def _save(self, data: dict) -> None:
        data["updated_at"] = _now()
        atomic_write_text(
            self.path, json.dumps(data, ensure_ascii=False, indent=2)
        )

    def all(self) -> dict:
        return self._load()

    def companies(self) -> dict:
        return self._load()["companies"]

    def channels(self) -> dict:
        return self._load()["channels"]

    def company(self, key: str) -> dict | None:
        return self.companies().get(key)

    def channel(self, username: str) -> dict | None:
        return self.channels().get(normalize_channel(username))

    def find_company(
        self,
        *,
        domain: str = "",
        website: str = "",
        ats: str = "",
        slug: str = "",
    ) -> str | None:
        return self._find_company(
            self._load(),
            domain=domain,
            website=website,
            ats=ats,
            slug=slug,
        )

    def _find_company(
        self,
        data: dict,
        *,
        domain: str = "",
        website: str = "",
        ats: str = "",
        slug: str = "",
    ) -> str | None:
        domain = normalize_domain(domain) or normalize_domain(website)
        for key, item in data["companies"].items():
            if domain and item.get("domain") == domain:
                return key
            if website and item.get("website") == website:
                return key
            if (
                ats
                and slug
                and str(item.get("ats", "")).lower() == ats.lower()
                and str(item.get("slug", "")).lower() == slug.lower()
            ):
                return key
        return None

    def add_company_candidate(
        self,
        *,
        domain: str = "",
        website: str = "",
        name: str = "",
        ats: str = "",
        slug: str = "",
        found_from: str = "",
    ) -> tuple[str, dict]:
        """Добавить кандидата, если его ещё нет; существующего не
        понижаем (active остаётся active). Возвращает (ключ, запись)."""
        domain = normalize_domain(domain) or normalize_domain(website)
        with state_file_lock(self.path):
            data = self._load()
            key = self._find_company(
                data, domain=domain, website=website, ats=ats, slug=slug
            )
            if key is None:
                key = (
                    domain
                    or website
                    or (f"{ats}:{slug}" if ats and slug else "")
                    or slug
                    or name.lower()
                )
                now = _now()
                data["companies"][key] = {
                    "domain": domain,
                    "website": website,
                    "name": name or slug or domain,
                    "ats": ats,
                    "slug": slug,
                    "status": "new",
                    "found_from": found_from,
                    "created_at": now,
                    "updated_at": now,
                    "last_checked": "",
                    "last_error": "",
                    "attempts": 0,
                    "jobs_seen": 0,
                    "matches": 0,
                    "sent": 0,
                    "replied": 0,
                }
                self._save(data)
                return key, data["companies"][key]
            item = data["companies"][key]
            changed = False
            for field, value in (
                ("domain", domain),
                ("website", website),
                ("name", name),
                ("ats", ats),
                ("slug", slug),
            ):
                if value and not item.get(field):
                    item[field] = value
                    changed = True
            if found_from and not item.get("found_from"):
                item["found_from"] = found_from
                changed = True
            if changed:
                item["updated_at"] = _now()
                self._save(data)
            return key, item

    def update_company(self, key: str, **fields) -> dict | None:
        with state_file_lock(self.path):
            data = self._load()
            item = data["companies"].get(key)
            if item is None:
                return None
            item.update(fields)
            item["updated_at"] = _now()
            self._save(data)
            return item

    def add_channel_candidate(
        self, username: str, found_from: str = ""
    ) -> tuple[str, dict]:
        username = normalize_channel(username)
        with state_file_lock(self.path):
            data = self._load()
            item = data["channels"].get(username)
            if item is None:
                now = _now()
                data["channels"][username] = {
                    "username": username,
                    "status": "candidate",
                    "found_from": found_from,
                    "created_at": now,
                    "updated_at": now,
                    "last_checked": "",
                    "last_post_at": "",
                    "last_error": "",
                    "posts_seen": 0,
                    "matches": 0,
                }
                self._save(data)
                return username, data["channels"][username]
            if found_from and not item.get("found_from"):
                item["found_from"] = found_from
                item["updated_at"] = _now()
                self._save(data)
            return username, item

    def update_channel(self, username: str, **fields) -> dict | None:
        username = normalize_channel(username)
        with state_file_lock(self.path):
            data = self._load()
            item = data["channels"].get(username)
            if item is None:
                return None
            item.update(fields)
            item["updated_at"] = _now()
            self._save(data)
            return item

    def active_companies(self) -> list[dict]:
        """Активные компании в виде, который понимает DirectSource."""
        out = []
        for item in self.companies().values():
            if item.get("status") != "active":
                continue
            if not (
                (item.get("ats") and item.get("slug"))
                or item.get("parser") == "jsonld"
            ):
                continue
            out.append(
                {
                    "name": item.get("name")
                    or item.get("slug")
                    or item.get("domain", ""),
                    "ats": item.get("ats", ""),
                    "slug": item.get("slug", ""),
                    "website": item.get("website", ""),
                    "parser": item.get("parser", ""),
                    "careers_url": item.get("careers_url", ""),
                }
            )
        return out

    def stats(self) -> dict:
        data = self._load()
        companies: dict[str, int] = {}
        channels: dict[str, int] = {}
        for item in data["companies"].values():
            companies[item.get("status", "")] = (
                companies.get(item.get("status", ""), 0) + 1
            )
        for item in data["channels"].values():
            channels[item.get("status", "")] = (
                channels.get(item.get("status", ""), 0) + 1
            )
        return {"companies": companies, "channels": channels}
