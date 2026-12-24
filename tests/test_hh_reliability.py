import pytest

from backend.api.routers import system as system_routes
from backend.core import backup
from backend.platforms.headhunter import worker


class _Api:
    def get(self, path):
        if path == "/industries":
            return [
                {
                    "id": "7",
                    "name": "Информационные технологии",
                    "industries": [{"id": "7.540", "name": "Разработка ПО"}],
                }
            ]
        stations = [{"id": "1.2", "name": "Курская"}]
        return [{"id": "1", "lines": [{"stations": stations}]}]


def test_industry_and_metro_names_become_ids():
    params = {"industry": "разработка по", "metro": "Курская"}
    assert worker._named_ids(_Api(), params) == {
        "industry_ids": ["7.540"],
        "metro_ids": ["1.2"],
    }
    assert worker._named_ids(
        _Api(), {"industry": "Информационные технологии; Разработка ПО"}
    ) == {"industry_ids": ["7", "7.540"]}
    with pytest.raises(ValueError):
        worker._named_ids(_Api(), {"metro": "Нет такой"})
    # старая подсказка просила номера — они тоже работают
    assert worker._named_ids(_Api(), {"industry": "7", "metro": "1.2"}) == {
        "industry_ids": ["7"],
        "metro_ids": ["1.2"],
    }


def test_backup_includes_hh_data(tmp_path):
    output = tmp_path / "output"
    output.mkdir()
    (tmp_path / "hh").mkdir()
    (tmp_path / "hh" / "profile.json").write_text("{}")
    assert (backup.backup_now(output) / "profile.json").exists()


def test_negotiations_are_requested_with_params():
    class Api:
        def get(self, path, params):
            return {"items": [params["page"]], "pages": 2}

    class Tool:
        api_client = Api()

    assert list(worker._get_negotiations(Tool())) == [0, 1]


def test_restore_returns_hh_files(tmp_path):
    output = tmp_path / "output"
    output.mkdir()
    profile = tmp_path / "hh" / "profile.json"
    profile.parent.mkdir()
    profile.write_text("old")
    name = backup.backup_now(output).name
    profile.write_text("new")

    class Ctx:
        output_folder = output

    system_routes.post_backups_restore(
        system_routes.BackupRestoreRequest(date=name), Ctx()
    )
    assert profile.read_text() == "old"
