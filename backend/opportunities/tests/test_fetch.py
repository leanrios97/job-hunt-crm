"""fetch_opportunities: one run against Get on Board (HTTP mocked at fetch_page)."""

import datetime as dt

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from opportunities import getonboard, service
from opportunities.models import FetchRun, Opportunity, SearchPreferences
from opportunities.tests.fixtures import job, page
from resume.models import Profile, Skill
from tracker.models import Notification

pytestmark = pytest.mark.django_db


@pytest.fixture
def prefs():
    p = SearchPreferences.load()
    p.keywords = ["python"]
    p.save()
    return p


@pytest.fixture
def source(monkeypatch):
    """Serves {keyword: [jobs]} (one page each) and records the queries."""
    state = {"jobs": {}, "queries": [], "fail": {}}

    def fetch_page(query, number, remote=None, **kwargs):
        state["queries"].append((query, number, remote))
        if query in state["fail"]:
            raise getonboard.SourceError(state["fail"][query])
        return page(state["jobs"].get(query, []), number=number, total_pages=1)

    monkeypatch.setattr(getonboard, "fetch_page", fetch_page)
    return state


@pytest.fixture
def skills():
    profile = Profile.load()
    for name in ("Python", "Django", "PostgreSQL", "Docker"):
        Skill.objects.create(profile=profile, name=name)


def test_new_postings_are_stored_scored_and_counted(prefs, source, skills):
    source["jobs"]["python"] = [job("a"), job("b", title="Data Engineer", tags=["Spark"])]
    run = service.fetch_opportunities()
    assert run.ok and run.finished_at is not None and run.error == ""
    assert (run.fetched_count, run.new_count, run.filtered_count) == (2, 2, 0)
    a = Opportunity.objects.get(external_id="a")
    assert a.source == "getonboard" and a.status == Opportunity.Status.NEW
    assert a.title == "Senior Python Developer" and a.company_name == "Acme"
    assert a.score >= service.HIGH_SCORE
    assert {r["code"] for r in a.reasons} >= {"keyword_in_title", "cv_skills"}
    assert a.url == "https://www.getonbrd.com/jobs/a"


def test_a_second_run_skips_known_postings_and_dismissed_ones_never_return(prefs, source):
    source["jobs"]["python"] = [job("a"), job("b")]
    service.fetch_opportunities()
    Opportunity.objects.filter(external_id="a").update(status=Opportunity.Status.DISMISSED)
    run = service.fetch_opportunities()
    assert (run.fetched_count, run.new_count) == (2, 0)
    assert Opportunity.objects.get(external_id="a").status == Opportunity.Status.DISMISSED
    assert Opportunity.objects.count() == 2


def test_postings_found_by_several_keywords_are_stored_once(prefs, source):
    prefs.keywords = ["python", "django"]
    prefs.save()
    source["jobs"] = {"python": [job("a")], "django": [job("a"), job("c")]}
    run = service.fetch_opportunities()
    assert (run.fetched_count, run.new_count) == (2, 2)


def test_postings_already_tracked_as_applications_are_skipped(prefs, source, make_application):
    make_application(job_url="https://www.getonbrd.com/jobs/a/")
    source["jobs"]["python"] = [job("a"), job("b")]
    run = service.fetch_opportunities()
    assert list(Opportunity.objects.values_list("external_id", flat=True)) == ["b"]
    assert run.new_count == 1


def test_filters_drop_postings(prefs, source):
    prefs.work_modes = ["remote"]
    prefs.seniorities = ["senior"]
    prefs.save()
    source["jobs"]["python"] = [job("a"), job("b", remote_modality="no_remote"), job("c", seniority="junior")]
    run = service.fetch_opportunities()
    assert (run.new_count, run.filtered_count) == (1, 2)
    # Only remote wanted: the source is asked for remote postings.
    assert source["queries"][0] == ("python", 1, True)


def test_a_failing_keyword_is_recorded_and_the_others_still_run(prefs, source):
    prefs.keywords = ["python", "react"]
    prefs.save()
    source["fail"]["python"] = "HTTP 429"
    source["jobs"]["react"] = [job("r")]
    run = service.fetch_opportunities()
    assert not run.ok and run.error_code == FetchRun.ErrorCode.SOURCE_ERROR
    assert run.error == "python: HTTP 429"
    assert run.new_count == 1 and run.finished_at is not None


def test_the_time_budget_stops_the_run_but_keeps_what_was_read(prefs, source, monkeypatch):
    prefs.keywords = ["python", "react"]
    prefs.save()
    source["jobs"] = {"python": [job("a")], "react": [job("r")]}
    ticks = iter([0, 1, 1000, 1000, 1000])
    run = service.fetch_opportunities(clock=lambda: next(ticks))
    assert run.error_code == FetchRun.ErrorCode.TIME_BUDGET and not run.ok
    assert list(Opportunity.objects.values_list("external_id", flat=True)) == ["a"]


def test_no_keywords_is_an_error_without_requests(source):
    run = service.fetch_opportunities()
    assert run.error_code == FetchRun.ErrorCode.NO_KEYWORDS and not run.ok
    assert source["queries"] == []


def test_an_unexpected_failure_is_recorded_not_raised(prefs, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("bug")

    monkeypatch.setattr(getonboard, "fetch_page", boom)
    run = service.fetch_opportunities()
    assert run.error_code == FetchRun.ErrorCode.UNEXPECTED and run.finished_at is not None


def test_good_matches_raise_one_notification(prefs, source, skills):
    source["jobs"]["python"] = [job("a"), job("b"), job("weak", title="Recepcionista", tags=[], description="", functions="",
                                                       desirable="", projects="", min_salary=None, max_salary=None)]
    run = service.fetch_opportunities()
    assert run.high_score_count == 2
    notification = Notification.objects.get()
    assert notification.kind == Notification.Kind.NEW_OPPORTUNITIES and notification.count == 2


def test_no_notification_without_good_matches(prefs, source):
    source["jobs"]["python"] = [job("weak", title="Recepcionista", tags=[], min_salary=None, max_salary=None)]
    service.fetch_opportunities()
    assert not Notification.objects.exists()


def test_a_run_in_progress_blocks_another(prefs, source):
    FetchRun.objects.create()
    with pytest.raises(service.RunInProgress):
        service.fetch_opportunities()
    assert source["queries"] == [] and FetchRun.objects.count() == 1


def test_the_database_allows_one_open_run_per_source():
    # The lock is the constraint itself, not a check-then-insert: a second open run that
    # slips past any check still cannot be stored.
    FetchRun.objects.create()
    with pytest.raises(IntegrityError), transaction.atomic():
        FetchRun.objects.create()
    FetchRun.objects.create(finished_at=timezone.now())
    assert FetchRun.objects.count() == 2


def test_a_second_start_racing_the_first_is_a_run_in_progress(prefs, source, monkeypatch):
    # The other run is inserted between the stale cleanup and our insert.
    real = service.close_stale_runs

    def cleanup_then_race(now=None):
        real(now)
        FetchRun.objects.create()

    monkeypatch.setattr(service, "close_stale_runs", cleanup_then_race)
    with pytest.raises(service.RunInProgress):
        service.fetch_opportunities()


def test_a_stale_open_run_is_closed_and_stops_blocking(prefs, source):
    abandoned = FetchRun.objects.create()
    FetchRun.objects.update(started_at=timezone.now() - dt.timedelta(minutes=service.RUN_STALE_MINUTES + 1))
    run = service.fetch_opportunities()
    assert run.finished_at is not None and run.ok
    abandoned.refresh_from_db()
    assert abandoned.finished_at is not None and not abandoned.ok
    assert abandoned.error_code == FetchRun.ErrorCode.STALE


def test_a_recent_open_run_is_not_closed_as_stale():
    FetchRun.objects.create()
    assert service.close_stale_runs() == 0
    assert FetchRun.objects.get().finished_at is None


def test_a_daily_run_is_due_once_a_day_and_only_when_enabled(prefs):
    assert service.is_due()
    FetchRun.objects.create(finished_at=timezone.now(), ok=True)
    assert not service.is_due()
    FetchRun.objects.update(started_at=timezone.now() - dt.timedelta(hours=24))
    assert service.is_due()
    prefs.enabled = False
    prefs.save()
    assert not service.is_due()
