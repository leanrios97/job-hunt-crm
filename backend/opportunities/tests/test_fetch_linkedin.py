"""fetch_opportunities with the LinkedIn (Apify) source. Apify is mocked at run_actor; the
token is a dummy and no test makes a network call."""

import datetime as dt
import logging
import time

import pytest
from django.utils import timezone

from opportunities import apify_linkedin as apify
from opportunities import getonboard, service
from opportunities.models import FetchRun, Opportunity, SearchPreferences
from opportunities.tests.fixtures import job, page

pytestmark = pytest.mark.django_db

TOKEN = "apify_api_DUMMYSECRET123"


def item(job_id="1", **overrides):
    today = timezone.now().date().isoformat()
    data = {
        "id": job_id,
        "url": f"https://www.linkedin.com/jobs/view/{job_id}",
        "title": "Senior Python Developer",
        "companyName": "Acme",
        "location": "Remote",
        "postedDate": today,
        "description": "Python and Django.",
        "workType": "Remote",
    }
    data.update(overrides)
    return data


@pytest.fixture
def prefs():
    p = SearchPreferences.load()
    p.keywords = ["python"]
    p.save()
    return p


@pytest.fixture
def gob(monkeypatch):
    state = {"jobs": [], "fail": None}

    def fetch_page(query, number, remote=None, **kwargs):
        if state["fail"]:
            raise state["fail"]
        return page(state["jobs"], number=number, total_pages=1)

    monkeypatch.setattr(getonboard, "fetch_page", fetch_page)
    return state


@pytest.fixture
def actor(monkeypatch, settings):
    """Token set; serves {keyword: items | Exception} and records every call."""
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    state = {"items": {}, "calls": []}

    def run_actor(actor_input, token, timeout_seconds, max_items, clock=None):
        state["calls"].append({"input": actor_input, "token": token, "timeout": timeout_seconds, "max_items": max_items})
        result = state["items"].get(actor_input["keywords"], [])
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(apify, "run_actor", run_actor)
    return state


def linkedin_run():
    return FetchRun.objects.filter(source="linkedin").order_by("-id").first()


def test_new_linkedin_postings_are_stored_and_counted(prefs, gob, actor):
    actor["items"]["python"] = [item("1"), item("2")]
    service.fetch_opportunities()
    run = linkedin_run()
    assert run.ok and run.fetched_count == 2 and run.new_count == 2 and run.finished_at is not None
    row = Opportunity.objects.get(source="linkedin", external_id="1")
    assert row.title == "Senior Python Developer" and row.score > 0 and row.status == "new"
    assert actor["calls"][0]["token"] == TOKEN


def test_returned_run_is_the_getonboard_one(prefs, gob, actor):
    run = service.fetch_opportunities()
    assert run.source == "getonboard"


def test_without_a_token_the_source_is_skipped_silently(prefs, gob, monkeypatch, caplog):
    called = []
    monkeypatch.setattr(apify, "run_actor", lambda *a, **k: called.append(1))
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert called == [] and linkedin_run() is None
    infos = [r for r in caplog.records if "APIFY_TOKEN" in r.getMessage()]
    assert len(infos) == 1 and infos[0].levelno == logging.INFO
    assert not [r for r in caplog.records if r.levelno >= logging.WARNING]


def test_a_blank_token_counts_as_unset(prefs, gob, monkeypatch):
    monkeypatch.setenv("APIFY_TOKEN", "   ")
    monkeypatch.setattr(apify, "run_actor", lambda *a, **k: pytest.fail("must not run"))
    service.fetch_opportunities()
    assert linkedin_run() is None


def test_actor_input_uses_preferences_and_settings(prefs, gob, actor, settings):
    settings.OPPORTUNITY_MAX_AGE_DAYS = 7
    settings.APIFY_LINKEDIN_LIMIT = 25
    settings.APIFY_RUN_TIMEOUT_SECONDS = 99
    prefs.countries = ["argentina"]
    prefs.save()
    # The actor's timeout is what is left of the run budget on the clock: a frozen clock makes it exact
    # (with the real one it was 99 or, a millisecond later, 98).
    service.fetch_opportunities(clock=lambda: 1000.0)
    call = actor["calls"][0]
    assert call["input"] == {"keywords": "python", "location": "Argentina", "datePosted": "r604800", "limit": 25}
    assert call["max_items"] == 25 and call["timeout"] == 99


def test_location_is_omitted_for_several_or_regional_places(prefs, gob, actor):
    prefs.countries = ["argentina", "chile"]
    prefs.save()
    service.fetch_opportunities()
    assert "location" not in actor["calls"][0]["input"]
    prefs.countries = ["latam"]
    prefs.save()
    FetchRun.objects.all().delete()
    service.fetch_opportunities()
    assert "location" not in actor["calls"][-1]["input"]


def test_no_remote_filter_is_sent(prefs, gob, actor):
    prefs.work_modes = ["remote"]
    prefs.save()
    service.fetch_opportunities()
    assert "urlParam" not in actor["calls"][0]["input"]


def test_one_run_per_keyword_up_to_the_maximum(prefs, gob, actor, settings):
    settings.APIFY_MAX_KEYWORDS_PER_RUN = 2
    prefs.keywords = ["python", "django", "react"]
    prefs.save()
    service.fetch_opportunities()
    assert [c["input"]["keywords"] for c in actor["calls"]] == ["python", "django"]


def test_postings_are_truncated_to_the_limit(prefs, gob, actor, settings):
    settings.APIFY_LINKEDIN_LIMIT = 2
    actor["items"]["python"] = [item(str(i)) for i in range(5)]
    service.fetch_opportunities()
    assert Opportunity.objects.filter(source="linkedin").count() == 2
    assert linkedin_run().fetched_count == 2


@pytest.mark.parametrize("value, expected", [(0, 1), (-3, 1), (5000, 1000)])
def test_limit_setting_is_clamped(prefs, gob, actor, settings, value, expected):
    settings.APIFY_LINKEDIN_LIMIT = value
    service.fetch_opportunities()
    assert actor["calls"][0]["input"]["limit"] == expected


def test_skip_job_ids_are_the_stored_linkedin_ids_most_recent_first_capped(prefs, gob, actor):
    now = timezone.now()
    for n in range(520):
        Opportunity.objects.create(
            source="linkedin", external_id=f"id{n}", url=f"https://x.example/{n}", title="t",
            fetched_at=now - dt.timedelta(minutes=n),
        )
    Opportunity.objects.create(source="getonboard", external_id="gob", url="https://x.example/g", title="t")
    service.fetch_opportunities()
    skip = actor["calls"][0]["input"]["skipJobId"]
    assert len(skip) == 500 and skip[0] == "id0" and skip[-1] == "id499" and "gob" not in skip


def test_old_postings_are_dropped_by_the_recency_rule(prefs, gob, actor, settings):
    settings.OPPORTUNITY_MAX_AGE_DAYS = 7
    old = (timezone.now() - dt.timedelta(days=30)).date().isoformat()
    actor["items"]["python"] = [item("new"), item("old", postedDate=old), item("nodate", postedDate=None)]
    service.fetch_opportunities()
    ids = set(Opportunity.objects.filter(source="linkedin").values_list("external_id", flat=True))
    # fetched_count is what Apify returned, billed_items what it charged: the dropped old posting was both.
    assert ids == {"new", "nodate"} and linkedin_run().fetched_count == 3


def test_items_dropped_after_the_actor_still_count_as_billed(prefs, gob, actor, settings):
    settings.APIFY_LINKEDIN_LIMIT = 50
    Opportunity.objects.create(source="linkedin", external_id="known", url="https://x.example/k", title="t")
    prefs.work_modes = ["onsite"]
    prefs.save()
    actor["items"]["python"] = [
        None,  # unreadable
        {"id": "x"},  # unreadable
        item("known"),  # already stored
        item("dup"),
        item("dup"),  # duplicate in the same answer
        item("remote", workType="Remote"),  # dropped by the work-mode filter
        item("keep", workType="On-site"),
    ]
    service.fetch_opportunities()
    run = linkedin_run()
    assert run.fetched_count == 7 and run.new_count == 1 and run.filtered_count == 2  # only "keep" is on-site
    assert service.month_items_used(timezone.now(), "linkedin") == 7


def test_dedup_by_source_and_id(prefs, gob, actor):
    actor["items"]["python"] = [item("1"), item("1", title="Duplicate")]
    service.fetch_opportunities()
    service.fetch_opportunities()
    assert Opportunity.objects.filter(source="linkedin", external_id="1").count() == 1
    assert linkedin_run().new_count == 0


def test_same_id_in_another_source_is_not_a_duplicate(prefs, gob, actor):
    gob["jobs"] = [job("1")]
    actor["items"]["python"] = [item("1")]
    service.fetch_opportunities()
    assert sorted(Opportunity.objects.filter(external_id="1").values_list("source", flat=True)) == ["getonboard", "linkedin"]


def test_unreadable_items_are_skipped_not_fatal(prefs, gob, actor, caplog):
    actor["items"]["python"] = [None, {"id": "x"}, "junk", item("ok")]
    with caplog.at_level(logging.WARNING):
        service.fetch_opportunities()
    run = linkedin_run()
    assert run.ok and run.new_count == 1
    assert "Skipped 3 unreadable" in caplog.text


def test_filters_apply_to_linkedin_postings(prefs, gob, actor):
    prefs.work_modes = ["onsite"]
    prefs.save()
    actor["items"]["python"] = [item("1", workType="Remote"), item("2", workType="On-site"), item("3", workType=None)]
    service.fetch_opportunities()
    run = linkedin_run()
    assert run.new_count == 2 and run.filtered_count == 1


# --- failure isolation ---------------------------------------------------------


@pytest.mark.parametrize(
    "error, code",
    [
        (apify.ApifyError("HTTP 401"), FetchRun.ErrorCode.SOURCE_ERROR),
        (apify.ApifyError("HTTP 500"), FetchRun.ErrorCode.SOURCE_ERROR),
        (apify.RunFailed("run ended FAILED"), FetchRun.ErrorCode.SOURCE_ERROR),
        (apify.RunTimeout("run did not finish in 240 s and was aborted"), FetchRun.ErrorCode.SOURCE_ERROR),
        (RuntimeError("bug"), FetchRun.ErrorCode.UNEXPECTED),
    ],
)
def test_apify_failure_never_breaks_getonboard(prefs, gob, actor, error, code):
    gob["jobs"] = [job("a")]
    actor["items"]["python"] = error
    run = service.fetch_opportunities()
    assert run.ok and run.new_count == 1
    assert Opportunity.objects.filter(source="getonboard").count() == 1
    failed = linkedin_run()
    assert failed is not None and not failed.ok and failed.finished_at is not None
    assert failed.error_code == code


def test_getonboard_failure_does_not_block_linkedin(prefs, gob, actor):
    gob["fail"] = getonboard.SourceError("HTTP 500")
    actor["items"]["python"] = [item("1")]
    run = service.fetch_opportunities()
    assert not run.ok
    assert linkedin_run().ok and Opportunity.objects.filter(source="linkedin").count() == 1


def test_a_crash_outside_the_run_is_swallowed(prefs, gob, actor, monkeypatch):
    monkeypatch.setattr(service, "_fetch_linkedin", lambda *a, **k: 1 / 0)
    run = service.fetch_opportunities()
    assert run.ok


def test_rate_limit_records_retry_at_and_stops(prefs, gob, actor, settings):
    prefs.keywords = ["python", "django"]
    prefs.save()
    actor["items"]["python"] = apify.RateLimited(retry_after=7200)
    service.fetch_opportunities()
    run = linkedin_run()
    assert run.error_code == FetchRun.ErrorCode.RATE_LIMITED and not run.ok
    assert run.retry_at is not None and run.retry_at - run.started_at >= dt.timedelta(hours=2)
    assert len(actor["calls"]) == 1


def test_a_failing_keyword_does_not_stop_the_others(prefs, gob, actor):
    prefs.keywords = ["python", "django"]
    prefs.save()
    actor["items"]["python"] = apify.ApifyError("HTTP 500")
    actor["items"]["django"] = [item("d")]
    service.fetch_opportunities()
    run = linkedin_run()
    assert not run.ok and run.error == "python: HTTP 500" and run.new_count == 1


def test_token_never_reaches_the_run_error_logs_or_exceptions(prefs, gob, actor, caplog):
    actor["items"]["python"] = RuntimeError(f"boom with {TOKEN} inside")
    with caplog.at_level(logging.DEBUG):
        service.fetch_opportunities()
    run = linkedin_run()
    assert TOKEN not in run.error
    assert TOKEN not in caplog.text
    assert all(TOKEN not in r.getMessage() and TOKEN not in str(r.exc_info) for r in caplog.records)


def test_token_not_in_logs_for_apify_errors(prefs, gob, actor, caplog):
    actor["items"]["python"] = apify.ApifyError("HTTP 500")
    with caplog.at_level(logging.DEBUG):
        service.fetch_opportunities()
    assert TOKEN not in caplog.text


# --- scheduling guards -----------------------------------------------------------


def test_linkedin_runs_do_not_affect_the_getonboard_schedule(prefs):
    FetchRun.objects.create(source="linkedin", ok=True, finished_at=timezone.now())
    assert service.is_due()
    FetchRun.objects.create(source="linkedin", ok=False, finished_at=timezone.now())
    assert service.is_due()


def test_scheduled_run_skips_linkedin_after_a_recent_success(prefs, gob, actor):
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)
    assert len(actor["calls"]) == 1
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)  # e.g. the retry after a Get on Board failure
    assert len(actor["calls"]) == 1
    service.fetch_opportunities(FetchRun.Trigger.MANUAL)  # "Search now" always searches
    assert len(actor["calls"]) == 2


def test_scheduled_run_waits_for_a_linkedin_retry_at(prefs, gob, actor):
    FetchRun.objects.create(
        source="linkedin", ok=False, error_code="rate_limited", finished_at=timezone.now(),
        retry_at=timezone.now() + dt.timedelta(hours=5),
    )
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)
    assert actor["calls"] == []


# --- monthly credit guard --------------------------------------------------------


def seed_month_run(items, when=None):
    return FetchRun.objects.create(source="linkedin", ok=True, finished_at=timezone.now(), fetched_count=items,
                                   billed_items=items, started_at=when or timezone.now())


def test_at_the_monthly_cap_the_source_is_skipped_and_logged(prefs, gob, actor, settings, caplog):
    settings.APIFY_MAX_ITEMS_PER_MONTH = 100
    seed_month_run(100)
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert actor["calls"] == []
    assert "APIFY_MAX_ITEMS_PER_MONTH" in caplog.text
    assert FetchRun.objects.filter(source="linkedin").count() == 1  # only the seeded one


def test_runs_of_other_months_and_sources_do_not_count(prefs, gob, actor, settings):
    settings.APIFY_MAX_ITEMS_PER_MONTH = 100
    first_of_month = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    seed_month_run(100, when=first_of_month - dt.timedelta(days=1))
    FetchRun.objects.create(source="getonboard", ok=True, finished_at=timezone.now(), fetched_count=500, billed_items=500)
    service.fetch_opportunities()
    assert len(actor["calls"]) == 1


def test_remaining_monthly_budget_shrinks_the_limit(prefs, gob, actor, settings):
    settings.APIFY_MAX_ITEMS_PER_MONTH = 100
    settings.APIFY_LINKEDIN_LIMIT = 50
    seed_month_run(80)
    actor["items"]["python"] = [item(str(i)) for i in range(50)]
    service.fetch_opportunities()
    call = actor["calls"][0]
    assert call["input"]["limit"] == 20 and call["max_items"] == 20
    assert Opportunity.objects.filter(source="linkedin").count() == 20


def test_the_budget_is_shared_across_keywords(prefs, gob, actor, settings):
    settings.APIFY_MAX_ITEMS_PER_MONTH = 30
    settings.APIFY_LINKEDIN_LIMIT = 20
    prefs.keywords = ["python", "django", "react"]
    prefs.save()
    actor["items"]["python"] = [item(f"p{i}") for i in range(20)]
    actor["items"]["django"] = [item(f"d{i}") for i in range(20)]
    service.fetch_opportunities()
    assert [c["input"]["limit"] for c in actor["calls"]] == [20, 10]
    assert linkedin_run().fetched_count == 30


def test_the_overall_run_budget_is_the_apify_timeout(prefs, gob, actor, settings, monkeypatch):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 100
    prefs.keywords = ["python", "django"]
    prefs.save()
    now = {"t": 0}
    inner = apify.run_actor

    def slow(*args, **kwargs):
        now["t"] += 1000  # the first keyword used up the whole budget
        return inner(*args, **kwargs)

    monkeypatch.setattr(apify, "run_actor", slow)
    service.fetch_opportunities(clock=lambda: now["t"])
    run = linkedin_run()
    assert [c["input"]["keywords"] for c in actor["calls"]][0] == "python"
    assert len(actor["calls"]) == 1 and not run.ok and run.error_code == FetchRun.ErrorCode.TIME_BUDGET


def test_settings_defaults():
    from config import settings as real  # the module's own values, not the test overrides

    assert real.APIFY_RUN_TIMEOUT_SECONDS == 150
    assert real.APIFY_SCHEDULED_TIMEOUT_SECONDS == 600
    assert real.APIFY_KEYWORD_TIMEOUT_SECONDS == 120
    assert real.APIFY_FAILURE_BACKOFF_MINUTES == 180
    assert real.APIFY_MANUAL_COOLDOWN_MINUTES == 60
    assert real.APIFY_MAX_KEYWORDS_PER_RUN == 5
    assert real.APIFY_LINKEDIN_LIMIT == 50
    assert real.APIFY_MAX_ITEMS_PER_MONTH == 8000


# --- billed items: failures are charged pessimistically ------------------------


def started_error(cls=apify.RunFailed, message="run ended FAILED"):
    """An Apify failure after the run was accepted (so it may have been billed)."""
    error = cls(message)
    error.run_started = True
    return error


@pytest.mark.parametrize("error", [started_error(), started_error(apify.RunTimeout, "aborted"), RuntimeError("bug")])
def test_a_started_run_that_fails_is_charged_its_limit(prefs, gob, actor, settings, error):
    settings.APIFY_LINKEDIN_LIMIT = 20
    actor["items"]["python"] = error
    service.fetch_opportunities()
    run = linkedin_run()
    assert not run.ok and run.fetched_count == 0 and run.billed_items == 20  # returned nothing, charged the limit
    assert service.month_items_used(timezone.now(), "linkedin") == 20


def test_a_run_that_never_started_is_not_charged(prefs, gob, actor, settings):
    settings.APIFY_LINKEDIN_LIMIT = 20
    actor["items"]["python"] = apify.ApifyError("HTTP 401")
    service.fetch_opportunities()
    assert linkedin_run().fetched_count == 0 and linkedin_run().billed_items == 0


def test_a_charged_failure_shrinks_the_budget_of_the_next_keyword(prefs, gob, actor, settings):
    settings.APIFY_MAX_ITEMS_PER_MONTH = 30
    settings.APIFY_LINKEDIN_LIMIT = 20
    prefs.keywords = ["python", "django", "react"]
    prefs.save()
    actor["items"]["python"] = started_error()
    actor["items"]["django"] = [item(f"d{i}") for i in range(10)]
    service.fetch_opportunities()
    assert [c["input"]["limit"] for c in actor["calls"]] == [20, 10]  # 30 - 20 charged; react gets nothing
    assert linkedin_run().fetched_count == 10 and linkedin_run().billed_items == 30


def test_a_rate_limit_after_the_run_started_is_charged_too(prefs, gob, actor, settings):
    settings.APIFY_LINKEDIN_LIMIT = 20
    error = apify.RateLimited(retry_after=60)
    error.run_started = True
    actor["items"]["python"] = error
    service.fetch_opportunities()
    run = linkedin_run()
    assert run.error_code == FetchRun.ErrorCode.RATE_LIMITED and run.fetched_count == 0 and run.billed_items == 20


# --- "Search now" cooldown -------------------------------------------------------


def test_manual_search_skips_linkedin_inside_the_cooldown(prefs, gob, actor, settings, caplog):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 60
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
        service.fetch_opportunities()
    assert len(actor["calls"]) == 1 and FetchRun.objects.filter(source="linkedin").count() == 1
    assert len([r for r in caplog.records if "APIFY_MANUAL_COOLDOWN_MINUTES" in r.getMessage()]) == 1
    assert not [r for r in caplog.records if r.levelno >= logging.WARNING]


def test_manual_search_runs_linkedin_again_after_the_cooldown(prefs, gob, actor, settings):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 60
    FetchRun.objects.create(
        source="linkedin", ok=True, finished_at=timezone.now(), started_at=timezone.now() - dt.timedelta(minutes=61)
    )
    service.fetch_opportunities()
    assert len(actor["calls"]) == 1


def test_a_zero_cooldown_never_throttles_manual_searches(prefs, gob, actor, settings):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 0
    service.fetch_opportunities()
    service.fetch_opportunities()
    assert len(actor["calls"]) == 2


def test_the_cooldown_does_not_gate_scheduled_runs(prefs, gob, actor, settings):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 600
    FetchRun.objects.create(
        source="linkedin", ok=False, finished_at=timezone.now(), started_at=timezone.now() - dt.timedelta(hours=4)
    )
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)
    assert len(actor["calls"]) == 1


# --- the "Search now" request must finish before nginx gives up (300 s) ----------


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture
def slow_world(prefs, monkeypatch, settings):
    """Get on Board takes `gob_seconds`; every Apify HTTP call takes its whole timeout."""
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    clock = FakeClock()
    state = {"gob_seconds": 100, "http": []}

    def fetch_page(query, number, remote=None, **kwargs):
        clock.advance(state["gob_seconds"])
        return page([], number=number, total_pages=1)

    def http(method, url, token, body=None, timeout=apify.HTTP_TIMEOUT_SECONDS):
        state["http"].append((method, timeout))
        clock.advance(timeout)  # the worst case: the server answers at the very last moment
        return {"data": {"id": "R1", "status": "RUNNING", "defaultDatasetId": "D1"}}

    monkeypatch.setattr(getonboard, "fetch_page", fetch_page)
    monkeypatch.setattr(apify, "_http", http)
    monkeypatch.setattr(apify, "sleep", clock.advance)
    state["clock"] = clock
    return state


NGINX_PROXY_READ_TIMEOUT = 300
HARD_BUDGET = 270


def test_the_default_apify_timeout_fits_the_manual_budget():
    from config import settings as real

    assert real.APIFY_RUN_TIMEOUT_SECONDS == 150
    assert service.MANUAL_BUDGET_SECONDS == HARD_BUDGET < NGINX_PROXY_READ_TIMEOUT


@pytest.mark.parametrize("gob_seconds", [5, 90, 100, 120])
def test_worst_case_manual_run_stays_under_270_seconds(slow_world, settings, gob_seconds):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 240  # even a generous configured value is capped by the budget
    slow_world["gob_seconds"] = gob_seconds
    service.fetch_opportunities(clock=slow_world["clock"])
    assert slow_world["http"], "LinkedIn should still have been tried"
    assert slow_world["clock"].now <= HARD_BUDGET
    run = linkedin_run()
    assert not run.ok  # it had to be aborted, and the run says so


def test_the_manual_linkedin_deadline_is_the_remaining_budget(prefs, gob, actor, settings, monkeypatch):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 240
    clock = FakeClock()
    original = getonboard.fetch_page

    def slow_page(*args, **kwargs):
        clock.advance(100)
        return original(*args, **kwargs)

    monkeypatch.setattr(getonboard, "fetch_page", slow_page)
    service.fetch_opportunities(clock=clock)
    assert actor["calls"][0]["timeout"] == HARD_BUDGET - 100 - 3 * apify.HTTP_TIMEOUT_SECONDS


def test_a_manual_run_with_too_little_time_left_skips_linkedin(slow_world, caplog):
    slow_world["gob_seconds"] = 160  # leaves 270 - 160 - 90 = 20 s, under the 30 s minimum
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities(clock=slow_world["clock"])
    assert slow_world["http"] == [] and linkedin_run() is None
    assert [r for r in caplog.records if "time left" in r.getMessage() and r.levelno == logging.INFO]


def test_scheduled_runs_use_the_scheduled_budget_not_the_manual_one(prefs, gob, actor, settings):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 150
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 600
    settings.APIFY_KEYWORD_TIMEOUT_SECONDS = 500
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)
    assert actor["calls"][0]["timeout"] == 500  # the per-keyword cap, below the 600 s total


# --- the scheduler path decides each source on its own ---------------------------


def seed(source, started_ago, ok, **extra):
    when = timezone.now() - started_ago
    return FetchRun.objects.create(
        source=source, ok=ok, started_at=when, finished_at=None if extra.pop("open", False) else when, **extra
    )


def test_linkedin_retries_while_getonboard_is_still_within_its_interval(prefs, gob, actor):
    seed("getonboard", dt.timedelta(hours=1), ok=True)
    seed("linkedin", dt.timedelta(hours=4), ok=False)
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run is None and linkedin is not None and linkedin.ok
    assert len(actor["calls"]) == 1
    assert FetchRun.objects.filter(source="getonboard").count() == 1  # Get on Board did not run


def test_linkedin_is_still_evaluated_while_getonboard_is_in_progress(prefs, gob, actor):
    seed("getonboard", dt.timedelta(minutes=1), ok=False, open=True)
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run is None and linkedin is not None and linkedin.trigger == "scheduled"
    assert len(actor["calls"]) == 1


def test_both_sources_run_when_both_are_due(prefs, gob, actor):
    gob["jobs"] = [job("a")]
    actor["items"]["python"] = [item("1")]
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run.source == "getonboard" and getonboard_run.trigger == "scheduled" and getonboard_run.new_count == 1
    assert linkedin.source == "linkedin" and linkedin.trigger == "scheduled" and linkedin.new_count == 1


def test_nothing_runs_when_neither_source_is_due(prefs, gob, actor):
    seed("getonboard", dt.timedelta(hours=1), ok=True)
    seed("linkedin", dt.timedelta(hours=1), ok=True)
    assert service.fetch_due() == (None, None, None)
    assert actor["calls"] == [] and FetchRun.objects.count() == 2


def test_a_recent_linkedin_failure_waits_while_getonboard_runs(prefs, gob, actor):
    seed("linkedin", dt.timedelta(minutes=30), ok=False)
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run is not None and linkedin is None
    assert actor["calls"] == []


def test_a_linkedin_retry_at_in_the_future_is_honored_on_the_scheduler_path(prefs, gob, actor):
    seed("linkedin", dt.timedelta(hours=2), ok=False, retry_at=timezone.now() + dt.timedelta(hours=5))
    assert service.fetch_due()[1] is None


def test_a_getonboard_failure_does_not_block_linkedin_on_the_scheduler_path(prefs, gob, actor):
    gob["fail"] = getonboard.SourceError("HTTP 500")
    actor["items"]["python"] = [item("1")]
    getonboard_run, linkedin, _ = service.fetch_due()
    assert not getonboard_run.ok and linkedin.ok


def test_a_linkedin_failure_does_not_block_getonboard_on_the_scheduler_path(prefs, gob, actor):
    gob["jobs"] = [job("a")]
    actor["items"]["python"] = RuntimeError("bug")
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run.ok and not linkedin.ok


def test_a_crash_in_linkedin_on_the_scheduler_path_is_swallowed(prefs, gob, actor, monkeypatch):
    monkeypatch.setattr(service, "_fetch_linkedin", lambda *a, **k: 1 / 0)
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run.ok and linkedin is None


def test_the_scheduler_path_respects_the_daily_switch(prefs, gob, actor):
    prefs.enabled = False
    prefs.save()
    assert service.fetch_due() == (None, None, None)
    assert actor["calls"] == []


def test_the_scheduler_path_without_a_token_only_runs_getonboard(prefs, gob):
    getonboard_run, linkedin, _ = service.fetch_due()
    assert getonboard_run is not None and linkedin is None


# --- one open run per source, not one overall -------------------------------------


def test_open_runs_of_different_sources_coexist_but_not_of_the_same_source():
    from django.db import IntegrityError, transaction

    FetchRun.objects.create(source="getonboard")
    FetchRun.objects.create(source="linkedin")  # does not raise
    assert FetchRun.objects.filter(finished_at__isnull=True).count() == 2
    with pytest.raises(IntegrityError), transaction.atomic():
        FetchRun.objects.create(source="linkedin")


# --- partial success is success for the scheduler ---------------------------------


def test_the_prod_run_4_counts_as_completed_for_the_scheduler(prefs):
    """The real prod row: 4 keywords ok, the 5th aborted, 191 items billed, no retry_at."""
    now = timezone.now()
    started = now - dt.timedelta(hours=2)  # past the 1 h backoff the prod row used to get
    FetchRun.objects.create(
        source="linkedin", trigger="scheduled", ok=False, error_code="source_error", fetched_count=191, new_count=133,
        error="ia: run did not finish within 27 s and was aborted", started_at=started, finished_at=started,
        retry_at=None,
    )
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin") is False
    later = started + service.fetch_interval()
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, later, "linkedin") is True


def test_the_prod_run_4_after_the_0008_backfill_is_still_completed_and_its_191_count_as_billed(prefs, gob, actor):
    """The exact prod row (id 4) as migration 0008 leaves it: billed_items is its old fetched_count."""
    from importlib import import_module

    from django.apps import apps

    now = timezone.now()
    started = now - dt.timedelta(hours=2)
    row = FetchRun.objects.create(
        source="linkedin", trigger="scheduled", ok=False, error_code="source_error", fetched_count=191, new_count=133,
        error="ia: run did not finish within 27 s and was aborted", started_at=started, finished_at=started, retry_at=None,
    )
    assert row.billed_items == 0
    import_module("opportunities.migrations.0008_billed_items_and_extraction").backfill_billed_items(apps, None)
    row.refresh_from_db()
    assert row.billed_items == 191 and row.fetched_count == 191
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin") is False  # completed: no immediate re-run
    assert service.month_items_used(now, "linkedin") == 191
    service.fetch_due()
    assert actor["calls"] == []  # and the scheduler really does not call Apify


def test_a_run_with_no_items_uses_the_failure_backoff(prefs, settings):
    settings.APIFY_FAILURE_BACKOFF_MINUTES = 180
    now = timezone.now()
    when = now - dt.timedelta(minutes=170)
    FetchRun.objects.create(source="linkedin", ok=False, error_code="source_error", fetched_count=0,
                            started_at=when, finished_at=when)
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin") is False
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now + dt.timedelta(minutes=11), "linkedin") is True


# --- budgets: total per trigger, cap per keyword, skipped keywords ----------------


@pytest.fixture
def timed_actor(prefs, gob, actor, settings, monkeypatch):
    """Five keywords; every actor run takes `seconds` on a fake clock."""
    prefs.keywords = ["k1", "k2", "k3", "k4", "k5"]
    prefs.save()
    clock = FakeClock()
    state = {"seconds": 20, "clock": clock}

    def run_actor(actor_input, token, timeout_seconds, max_items, clock=None):
        actor["calls"].append({"input": actor_input, "timeout": timeout_seconds, "max_items": max_items})
        state["clock"].advance(state["seconds"])
        return [item(f"{actor_input['keywords']}-{i}") for i in range(10)]

    monkeypatch.setattr(apify, "run_actor", run_actor)
    state["actor"] = actor
    return state


def test_each_keyword_is_capped_so_one_cannot_starve_the_others(timed_actor, settings):
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 600
    settings.APIFY_KEYWORD_TIMEOUT_SECONDS = 120
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED, clock=timed_actor["clock"])
    assert [c["timeout"] for c in timed_actor["actor"]["calls"]] == [120, 120, 120, 120, 120]


def test_four_successes_and_a_starved_keyword_charge_only_the_four(timed_actor, settings):
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 100  # 4 x 20 s used, 20 s left: under the 30 s minimum
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED, clock=timed_actor["clock"])
    run = linkedin_run()
    assert len(timed_actor["actor"]["calls"]) == 4
    assert run.fetched_count == 40 and run.billed_items == 40  # the starved keyword never started a run: not charged
    assert service.month_items_used(timezone.now(), "linkedin") == 40
    assert run.error_code == FetchRun.ErrorCode.TIME_BUDGET
    assert "Not reached: k5" in run.error


def test_the_skipped_keywords_go_first_on_the_next_run(timed_actor, settings):
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 100
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED, clock=timed_actor["clock"])
    timed_actor["actor"]["calls"].clear()
    timed_actor["seconds"] = 1
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 600
    service.fetch_opportunities(FetchRun.Trigger.MANUAL, clock=timed_actor["clock"])
    assert [c["input"]["keywords"] for c in timed_actor["actor"]["calls"]] == ["k5", "k1", "k2", "k3", "k4"]


def test_a_keyword_is_not_started_with_less_than_the_minimum_time_left(timed_actor, settings):
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 25
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED, clock=timed_actor["clock"])
    assert timed_actor["actor"]["calls"] == [] and not linkedin_run().ok


# --- billed_items for the jobs source ---------------------------------------------------


def test_a_successful_run_bills_what_it_returned(prefs, gob, actor):
    actor["items"]["python"] = [item(str(i)) for i in range(4)]
    service.fetch_opportunities()
    run = linkedin_run()
    assert run.fetched_count == 4 and run.billed_items == 4


def test_a_started_run_that_failed_is_reported_failed_not_partial(prefs, gob, actor, settings):
    settings.APIFY_LINKEDIN_LIMIT = 20
    actor["items"]["python"] = started_error()
    _, outcomes = service.search(FetchRun.Trigger.MANUAL, sources=["linkedin"])
    assert outcomes[0]["status"] == "failed" and outcomes[0]["fetched_count"] == 0
    assert linkedin_run().billed_items == 20


def test_the_maximum_is_recorded_when_the_run_starts(prefs, gob, actor, settings, monkeypatch):
    settings.APIFY_LINKEDIN_LIMIT = 20
    prefs.keywords = ["python", "django"]
    prefs.save()
    seen = []
    inner = apify.run_actor

    def run_actor(actor_input, token, timeout_seconds, max_items, clock=None):
        seen.append(FetchRun.objects.get(source="linkedin", finished_at__isnull=True).billed_items)
        return inner(actor_input, token, timeout_seconds, max_items, clock)

    monkeypatch.setattr(apify, "run_actor", run_actor)
    actor["items"]["python"] = [item("a")]
    service.fetch_opportunities()
    assert seen == [40, 40]  # two keywords x the limit of 20, until the run is reconciled
    assert linkedin_run().billed_items == 1


def test_a_killed_process_still_leaves_the_jobs_spend_recorded(prefs, gob, actor, settings, monkeypatch):
    settings.APIFY_LINKEDIN_LIMIT = 20

    def killed(*args, **kwargs):
        raise KeyboardInterrupt()

    monkeypatch.setattr(apify, "run_actor", killed)
    with pytest.raises(KeyboardInterrupt):
        service._fetch_linkedin(FetchRun.Trigger.MANUAL, time.monotonic)
    run = linkedin_run()
    assert run.finished_at is None and run.billed_items == 20
    service.close_stale_runs(timezone.now() + dt.timedelta(minutes=service.RUN_STALE_MINUTES + 1))
    run.refresh_from_db()
    assert run.error_code == FetchRun.ErrorCode.STALE and run.billed_items == 20
    assert service.month_items_used(timezone.now(), "linkedin") == 20


def test_the_caps_read_billed_items_not_fetched_count(prefs, gob, actor, settings):
    settings.APIFY_MAX_ITEMS_PER_MONTH = 100
    FetchRun.objects.create(source="linkedin", ok=True, finished_at=timezone.now(), fetched_count=100, billed_items=0)
    service.fetch_opportunities()
    assert len(actor["calls"]) == 1  # 100 returned but never billed: the cap is untouched
    FetchRun.objects.all().delete()
    FetchRun.objects.create(source="linkedin", ok=False, finished_at=timezone.now(), fetched_count=0, billed_items=100)
    service.fetch_opportunities()
    assert len(actor["calls"]) == 1  # 100 billed, none returned: the cap is reached


def test_a_charged_run_that_returned_nothing_uses_the_failure_backoff(prefs, settings):
    settings.APIFY_FAILURE_BACKOFF_MINUTES = 180
    now = timezone.now()
    when = now - dt.timedelta(hours=4)
    FetchRun.objects.create(source="linkedin", ok=False, error_code="source_error", fetched_count=0, billed_items=50,
                            started_at=when, finished_at=when)
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin") is True


def test_the_manual_cooldown_never_goes_below_one_minute(monkeypatch):
    import importlib

    from config import settings as real

    monkeypatch.setenv("APIFY_MANUAL_COOLDOWN_MINUTES", "0")
    try:
        importlib.reload(real)
        assert real.APIFY_MANUAL_COOLDOWN_MINUTES == 1
        monkeypatch.setenv("APIFY_MANUAL_COOLDOWN_MINUTES", "-5")
        importlib.reload(real)
        assert real.APIFY_MANUAL_COOLDOWN_MINUTES == 1
    finally:
        monkeypatch.undo()
        importlib.reload(real)
    assert real.APIFY_MANUAL_COOLDOWN_MINUTES == 60



def test_an_unexpected_jobs_crash_is_logged_with_frames_only(prefs, gob, actor, caplog):
    gob["jobs"] = [job("a")]
    actor["items"]["python"] = RuntimeError(f"bug with {TOKEN} inside")
    with caplog.at_level(logging.DEBUG):
        service.fetch_opportunities()
    failed = linkedin_run()
    assert failed.error_code == FetchRun.ErrorCode.UNEXPECTED and TOKEN not in failed.error
    assert "RuntimeError" in caplog.text and "File " in caplog.text
    assert TOKEN not in caplog.text and "bug with" not in caplog.text
