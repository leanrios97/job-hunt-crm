"""fetch_opportunities: one run against Get on Board (HTTP mocked at fetch_page)."""

import datetime as dt

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from opportunities import getonboard, service
from opportunities.models import FetchRun, Opportunity, SearchPreferences, recency_cutoff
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
            failure = state["fail"][query]
            raise failure if isinstance(failure, Exception) else getonboard.SourceError(failure)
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
    source["fail"]["python"] = "HTTP 404"
    source["jobs"]["react"] = [job("r")]
    run = service.fetch_opportunities()
    assert not run.ok and run.error_code == FetchRun.ErrorCode.SOURCE_ERROR
    assert run.error == "python: HTTP 404"
    assert run.new_count == 1 and run.finished_at is not None


def test_the_time_budget_stops_the_run_but_keeps_what_was_read(prefs, source, monkeypatch):
    prefs.keywords = ["python", "react"]
    prefs.save()
    source["jobs"] = {"python": [job("a")], "react": [job("r")]}
    # The first tick is the request's start (the manual budget); the rest are the run's own.
    ticks = iter([0, 0, 1, 1000, 1000, 1000, 1000])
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


def test_counts_and_the_bell_only_include_rows_this_run_inserted(prefs, source, skills, monkeypatch):
    # Another writer stores "b" after this run decided it was new: it must not be counted.
    source["jobs"]["python"] = [job("a"), job("b")]
    real_score = service.matching.score

    def score_and_race(posting, *args):
        if posting["external_id"] == "a":
            Opportunity.objects.create(source="getonboard", external_id="b", url="https://x.example/b", title="B")
        return real_score(posting, *args)

    monkeypatch.setattr(service.matching, "score", score_and_race)
    run = service.fetch_opportunities()
    assert run.ok and (run.new_count, run.high_score_count) == (1, 1)
    assert Notification.objects.get().count == 1
    assert Opportunity.objects.get(external_id="b").title == "B"


def test_a_failing_notification_keeps_the_run_stats(prefs, source, skills, monkeypatch):
    source["jobs"]["python"] = [job("a"), job("b")]

    def broken(count):
        raise IntegrityError("unique_open_opportunities_notification")

    monkeypatch.setattr(service, "notify_new_opportunities", broken)
    run = service.fetch_opportunities()
    assert run.ok and run.error_code == ""
    assert (run.new_count, run.high_score_count) == (2, 2)
    assert Opportunity.objects.count() == 2


def test_an_unexpected_error_after_storing_still_records_the_counts(prefs, source, skills, monkeypatch):
    source["jobs"]["python"] = [job("a")]

    def bug(count):
        raise RuntimeError("bug")

    monkeypatch.setattr(service, "notify_new_opportunities", bug)
    run = service.fetch_opportunities()
    assert run.error_code == FetchRun.ErrorCode.UNEXPECTED
    assert (run.fetched_count, run.new_count, run.high_score_count) == (1, 1, 1)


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


def test_a_429_stops_the_run_and_records_when_to_retry(prefs, source):
    prefs.keywords = ["python", "react", "django"]
    prefs.save()
    source["jobs"]["react"] = [job("r")]
    source["fail"]["python"] = getonboard.RateLimited(retry_after=7200)
    before = timezone.now()
    run = service.fetch_opportunities()
    # The remaining keywords are not requested: the source asked to slow down.
    assert [q for q, _, _ in source["queries"]] == ["python"]
    assert not run.ok and run.error_code == FetchRun.ErrorCode.RATE_LIMITED
    assert run.error == "python: HTTP 429"
    assert run.retry_at >= before + dt.timedelta(seconds=7200)


def test_a_429_without_retry_after_waits_the_minimum_backoff(prefs, source):
    source["fail"]["python"] = getonboard.RateLimited()
    before = timezone.now()
    run = service.fetch_opportunities()
    assert before + service.RETRY_BACKOFF <= run.retry_at <= timezone.now() + service.RETRY_BACKOFF


def test_a_short_retry_after_still_waits_the_minimum_backoff(prefs, source):
    source["fail"]["python"] = getonboard.RateLimited(retry_after=30)
    run = service.fetch_opportunities()
    assert run.retry_at >= run.started_at + service.RETRY_BACKOFF


def ago(**delta):
    return timezone.now() - dt.timedelta(**delta)


def test_only_a_successful_run_counts_toward_the_daily_interval(prefs):
    FetchRun.objects.create(started_at=ago(hours=3), finished_at=ago(hours=3), ok=False, error_code="source_error")
    assert service.is_due()


def test_a_failed_run_is_retried_on_the_next_hourly_check_not_sooner(prefs):
    FetchRun.objects.create(started_at=ago(minutes=30), finished_at=ago(minutes=29), ok=False, error_code="source_error")
    assert not service.is_due()
    FetchRun.objects.update(started_at=ago(minutes=61), finished_at=ago(minutes=60))
    assert service.is_due()


def test_a_partial_run_is_retried_with_the_same_backoff(prefs):
    FetchRun.objects.create(started_at=ago(minutes=61), finished_at=ago(minutes=60), ok=False, error_code="time_budget")
    assert service.is_due()
    FetchRun.objects.update(started_at=ago(minutes=5))
    assert not service.is_due()


def test_a_crashed_run_is_retried_after_the_backoff(prefs):
    # Never finished: its process died. Recent, it still blocks; later it is closed as stale.
    FetchRun.objects.create(started_at=ago(minutes=20))
    assert not service.is_due()
    FetchRun.objects.update(started_at=ago(minutes=70))
    assert service.is_due()
    assert FetchRun.objects.get().error_code == FetchRun.ErrorCode.STALE


def test_a_rate_limited_run_waits_for_its_retry_at(prefs):
    FetchRun.objects.create(
        started_at=ago(hours=2), finished_at=ago(hours=2), ok=False, error_code="rate_limited",
        retry_at=timezone.now() + dt.timedelta(hours=1),
    )
    assert not service.is_due()
    FetchRun.objects.update(retry_at=ago(minutes=1))
    assert service.is_due()


def test_a_recent_success_wins_over_a_later_failure(prefs):
    FetchRun.objects.create(started_at=ago(hours=5), finished_at=ago(hours=5), ok=True)
    FetchRun.objects.create(started_at=ago(hours=2), finished_at=ago(hours=2), ok=False, error_code="source_error")
    assert not service.is_due()


def test_a_daily_run_is_due_once_a_day_and_only_when_enabled(prefs):
    assert service.is_due()
    FetchRun.objects.create(finished_at=timezone.now(), ok=True)
    assert not service.is_due()
    FetchRun.objects.update(started_at=timezone.now() - dt.timedelta(hours=24))
    assert service.is_due()
    prefs.enabled = False
    prefs.save()
    assert not service.is_due()


def test_a_tracked_url_with_tracking_params_and_other_case_host_is_skipped(prefs, source, make_application):
    make_application(job_url="https://WWW.getonbrd.com/jobs/a/?utm_source=linkedin")
    source["jobs"]["python"] = [job("a"), job("b")]
    service.fetch_opportunities()
    assert list(Opportunity.objects.values_list("external_id", flat=True)) == ["b"]


def test_long_source_texts_are_cut_to_the_model_fields(prefs, source):
    source["jobs"]["python"] = [job("a", title="python " + "x" * 400, company="C" * 300)]
    service.fetch_opportunities()
    a = Opportunity.objects.get()
    assert len(a.title) == Opportunity._meta.get_field("title").max_length
    assert len(a.company_name) == Opportunity._meta.get_field("company_name").max_length


def test_keywords_are_trimmed_and_blank_or_non_text_ones_dropped(prefs, source):
    prefs.keywords = ["  python ", "", "   ", 42, "react"]
    prefs.save()
    service.fetch_opportunities()
    assert [q for q, _, _ in source["queries"]] == ["python", "react"]


# --- Recency window -------------------------------------------------------------


def _ago(**delta):
    return int((timezone.now() - dt.timedelta(**delta)).timestamp())


def test_postings_older_than_the_window_are_dropped_before_store_score_and_count(prefs, source):
    source["jobs"]["python"] = [
        job("old", published_at=_ago(days=8)),
        job("fresh", published_at=_ago(days=6)),
        job("undated", published_at=None),
    ]
    run = service.fetch_opportunities()
    assert run.ok
    assert set(Opportunity.objects.values_list("external_id", flat=True)) == {"fresh", "undated"}
    assert (run.fetched_count, run.new_count, run.filtered_count) == (2, 2, 0)


def test_a_posting_without_a_date_is_kept(prefs, source):
    source["jobs"]["python"] = [job("undated", published_at=None)]
    service.fetch_opportunities()
    assert Opportunity.objects.get(external_id="undated").published_at is None


def test_an_old_posting_never_notifies(prefs, source, skills):
    source["jobs"]["python"] = [job("old", published_at=_ago(days=9))]
    run = service.fetch_opportunities()
    assert run.high_score_count == 0 and not Notification.objects.exists()


def test_the_exact_window_edge_is_still_recent():
    now = timezone.now()
    edge = now - dt.timedelta(days=service.max_age_days())
    assert service.is_too_old(edge, now) is False
    assert service.is_too_old(edge - dt.timedelta(seconds=1), now) is True
    assert service.is_too_old(None, now) is False
    assert recency_cutoff(now) == edge


def test_the_window_is_seven_days_by_default():
    assert service.max_age_days() == 7


def test_an_old_stored_row_is_neither_resurrected_nor_duplicated_by_the_next_fetch(prefs, source):
    source["jobs"]["python"] = [job("a")]
    service.fetch_opportunities()
    Opportunity.objects.filter(external_id="a").update(
        published_at=timezone.now() - dt.timedelta(days=30), status=Opportunity.Status.DISMISSED
    )
    run = service.fetch_opportunities()
    assert run.new_count == 0
    row = Opportunity.objects.get(external_id="a")
    assert Opportunity.objects.count() == 1 and row.status == Opportunity.Status.DISMISSED


def test_an_old_posting_already_stored_is_skipped_and_left_untouched(prefs, source):
    source["jobs"]["python"] = [job("a", title="Original")]
    service.fetch_opportunities()
    before = Opportunity.objects.values().get(external_id="a")
    source["jobs"]["python"] = [job("a", title="Changed", published_at=_ago(days=30))]
    run = service.fetch_opportunities()
    assert (run.fetched_count, run.new_count) == (0, 0)
    assert Opportunity.objects.count() == 1
    assert Opportunity.objects.values().get(external_id="a") == before


@pytest.mark.parametrize(
    "raw, expected",
    [(None, 7), ("14", 14), ("abc", 7), ("", 7), ("0", 1), ("-3", 1), ("2.5", 7)],
)
def test_the_window_setting_parses_safely_and_never_drops_below_one(monkeypatch, raw, expected):
    from config.settings import _int_env

    if raw is None:
        monkeypatch.delenv("X_DAYS", raising=False)
    else:
        monkeypatch.setenv("X_DAYS", raw)
    assert _int_env("X_DAYS", 7, minimum=1) == expected
