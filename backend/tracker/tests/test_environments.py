from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import CommandError, call_command
from django.db import connection

from tracker.models import JobApplication

DEV_DB = Path(settings.BASE_DIR) / "db.sqlite3"
PROD_DB = "/data/db.sqlite3"


def test_app_env_defaults_to_development():
    assert settings.APP_ENV == "development"


@pytest.mark.django_db
def test_tests_run_on_throwaway_database():
    name = str(connection.settings_dict["NAME"])
    assert Path(name) != DEV_DB
    assert not name.replace("\\", "/").startswith("/data")
    assert "memory" in name or Path(name).name.startswith("test_")


@pytest.mark.django_db
def test_reset_dev_db_refuses_in_production(settings, make_application):
    settings.APP_ENV = "production"
    make_application()
    with pytest.raises(CommandError, match="production"):
        call_command("reset_dev_db", "--yes")
    assert JobApplication.objects.count() == 1


@pytest.mark.django_db
def test_reset_dev_db_refuses_on_data_volume_path(monkeypatch, make_application):
    make_application()
    monkeypatch.setitem(connection.settings_dict, "NAME", PROD_DB)
    with pytest.raises(CommandError, match="/data"):
        call_command("reset_dev_db", "--yes")
    monkeypatch.undo()
    assert JobApplication.objects.count() == 1


@pytest.mark.django_db
def test_reset_dev_db_aborts_without_confirmation(monkeypatch, make_application):
    make_application()
    monkeypatch.setattr("builtins.input", lambda prompt="": "no")
    with pytest.raises(CommandError, match="Aborted"):
        call_command("reset_dev_db")
    assert JobApplication.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_reset_dev_db_replaces_data_with_seeds(make_application):
    make_application(position_title="Throwaway experiment")
    call_command("reset_dev_db", "--yes", verbosity=0)
    assert JobApplication.objects.count() == 4
    assert not JobApplication.objects.filter(position_title="Throwaway experiment").exists()
    from resume.models import Profile

    assert Profile.objects.count() == 1
