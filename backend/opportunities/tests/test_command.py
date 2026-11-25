"""The fetch_opportunities command, its scheduler loop and the dependency direction."""

import datetime as dt
import re
from io import StringIO
from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import call_command
from django.utils import timezone

from opportunities import apify_linkedin, getonboard
from opportunities.models import FetchRun, SearchPreferences
from opportunities.tests.fixtures import job, page
from tracker.tests.test_deployment import needs_sh, run_script, stub

pytestmark = pytest.mark.django_db

BACKEND = Path(settings.BASE_DIR)


@pytest.fixture
def source(monkeypatch):
    prefs = SearchPreferences.load()
    prefs.keywords = ["python"]
    prefs.save()
    monkeypatch.setattr(getonboard, "fetch_page", lambda q, n, remote=None, **kw: page([job("a")]))
    return prefs


def run(*args):
    out = StringIO()
    call_command("fetch_opportunities", *args, stdout=out)
    return out.getvalue()


def test_the_command_runs_a_search(source):
    output = run()
    run_row = FetchRun.objects.get()
    assert run_row.trigger == "manual" and run_row.new_count == 1
    assert "1 new" in output


def test_if_due_runs_once_per_interval_as_a_scheduled_run(source):
    assert "1 new" in run("--if-due")
    assert FetchRun.objects.get().trigger == "scheduled"
    assert "Not due" in run("--if-due")
    assert FetchRun.objects.count() == 1


def test_if_due_respects_the_daily_switch(source):
    source.enabled = False
    source.save()
    assert "Not due" in run("--if-due")
    assert not FetchRun.objects.exists()


def test_if_due_runs_linkedin_on_its_own_when_getonboard_is_not_due(source, monkeypatch):
    monkeypatch.setenv("APIFY_TOKEN", "apify_api_DUMMYSECRET123")
    items = [{"id": "9", "url": "https://www.linkedin.com/jobs/view/9", "title": "Python Dev"}]
    monkeypatch.setattr(apify_linkedin, "run_actor", lambda *a, **k: items)
    started = timezone.now() - dt.timedelta(hours=1)
    FetchRun.objects.create(source="getonboard", ok=True, started_at=started, finished_at=started)
    output = run("--if-due")
    assert "Not due" not in output and "LinkedIn OK: 1 fetched, 1 new" in output
    assert [r.source for r in FetchRun.objects.order_by("id")] == ["getonboard", "linkedin"]


def test_if_due_reports_a_linkedin_failure_without_raising(source, monkeypatch):
    monkeypatch.setenv("APIFY_TOKEN", "apify_api_DUMMYSECRET123")

    def fail(*args, **kwargs):
        raise apify_linkedin.ApifyError("HTTP 500")

    monkeypatch.setattr(apify_linkedin, "run_actor", fail)
    output = run("--if-due")
    assert "Search OK" in output and "LinkedIn ERROR (source_error)" in output


def test_a_failed_run_is_reported_not_raised(source, monkeypatch):
    def fail(q, n, remote=None, **kwargs):
        raise getonboard.SourceError("HTTP 503")

    monkeypatch.setattr(getonboard, "fetch_page", fail)
    assert "ERROR" in run()


@needs_sh
def test_the_scheduler_loop_checks_with_if_due_and_survives_failures(tmp_path):
    calls = tmp_path / "calls.log"
    stub(tmp_path, "python", f'echo "$*" >> "{calls.as_posix()}"; exit 1')
    stub(tmp_path, "sleep", 'kill -TERM "$PPID"')
    result = run_script("scheduler-loop.sh", tmp_path)
    assert calls.read_text().split() == ["manage.py", "fetch_opportunities", "--if-due"]
    assert "ERROR" in result.stdout


def test_the_scheduler_service_shares_the_data_volume():
    compose = (BACKEND.parent / "docker-compose.yml").read_text(encoding="utf-8")
    scheduler = compose.split("  scheduler:", 1)[1].split("\n  frontend:", 1)[0]
    assert 'entrypoint: ["sh", "./scheduler-loop.sh"]' in scheduler
    assert "- crm-data:/data\n" in scheduler
    assert "SQLITE_PATH: /data/db.sqlite3" in scheduler


IMPORT = re.compile(r"^\s*(from\s+opportunities[\s.]|import\s+opportunities\b)", re.MULTILINE)


@pytest.mark.parametrize("app", ["usage", "tracker", "assistant", "resume"])
def test_no_other_app_imports_opportunities(app):
    offenders = [
        path.relative_to(BACKEND).as_posix()
        for path in (BACKEND / app).rglob("*.py")
        if "tests" not in path.parts and IMPORT.search(path.read_text(encoding="utf-8"))
    ]
    assert offenders == []
