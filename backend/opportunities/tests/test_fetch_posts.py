"""fetch_opportunities with the LinkedIn posts source. Apify and Claude are mocked; the token is a
dummy and no test makes a network call."""

import datetime as dt
import json
import logging
import time
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.utils import timezone

from opportunities import analysis, getonboard, post_analysis, service
from opportunities import apify_linkedin as apify
from opportunities import apify_posts
from opportunities.models import FetchRun, Opportunity, SearchPreferences
from opportunities.tests.fixtures import page
from usage.models import UsageRecord

pytestmark = pytest.mark.django_db

TOKEN = "apify_api_DUMMYSECRET123"
HIRING = "Estamos buscando un Backend Developer Python para Acme, remoto LATAM. Escribime a ana@acme.com para postularte."
GOOD = {
    "is_hiring": True, "role": "Backend Developer Python", "company": "Acme", "seniority": "senior",
    "work_mode": "remote", "location": "LATAM", "contact_channel": "email", "contact_value": "ana@acme.com",
    "summary": "Acme busca un backend Python remoto.",
}


def post(post_id="1", content=HIRING, **overrides):
    data = {
        "type": "post", "id": post_id, "linkedinUrl": f"https://www.linkedin.com/posts/x-{post_id}", "content": content,
        "author": {"name": "Ana", "info": "Talent at Acme", "linkedinUrl": "https://www.linkedin.com/in/ana?trk=1"},
        "postedAt": {"date": timezone.now().isoformat()},
    }
    data.update(overrides)
    return data


def llm_message(data=None):
    usage = SimpleNamespace(
        input_tokens=1000, output_tokens=100, cache_creation_input_tokens=0, cache_read_input_tokens=0,
        cache_creation=None, iterations=None,
    )
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=json.dumps(dict(GOOD, **(data or {}))))],
        stop_reason="end_turn", model="claude-haiku-5-5", usage=usage,
    )


class FakeClient:
    def __init__(self):
        self.response, self.requests, self.messages = llm_message(), [], self

    def create(self, **kwargs):
        self.requests.append(kwargs)
        return self.response


@pytest.fixture
def prefs():
    p = SearchPreferences.load()
    p.keywords = ["python"]
    p.save()
    return p


@pytest.fixture
def world(prefs, settings, monkeypatch):
    """Token set, posts source on; Get on Board and the jobs source return nothing; Claude is a fake."""
    settings.APIFY_POSTS_ENABLED = True
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    state = {"items": [], "calls": [], "llm": FakeClient(), "jobs_calls": []}

    def run(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
        state["calls"].append(
            {"input": actor_input, "token": token, "timeout": timeout_seconds, "max_items": max_items, "max_charge": max_charge_usd}
        )
        if isinstance(state["items"], Exception):
            raise state["items"]
        return state["items"]

    def jobs(actor_input, token, timeout_seconds, max_items, clock=None):
        state["jobs_calls"].append({"input": actor_input, "max_items": max_items, "timeout": timeout_seconds})
        result = state.get("jobs_result", [])
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(apify_posts, "run", run)
    monkeypatch.setattr(apify, "run_actor", jobs)
    monkeypatch.setattr(getonboard, "fetch_page", lambda query, number, remote=None, **kw: page([], number=number, total_pages=1))
    monkeypatch.setattr(analysis, "make_client", lambda **kwargs: state["llm"])
    return state


def posts_run():
    return FetchRun.objects.filter(source="linkedin_post").order_by("-id").first()


def seed(source, ago, ok, fetched=0, billed=None, **extra):
    """A finished run. `fetched` is what the source returned; `billed` (by default the same) is what Apify
    charged; Get on Board never bills."""
    when = timezone.now() - ago
    billed = 0 if source == "getonboard" else (fetched if billed is None else billed)
    return FetchRun.objects.create(
        source=source, ok=ok, started_at=when, finished_at=when, fetched_count=fetched, billed_items=billed, **extra
    )


# --- the happy path ---------------------------------------------------------------------


def test_new_posts_are_stored_extracted_and_counted(world):
    world["items"] = [post("1"), post("2")]
    returned = service.fetch_opportunities()
    run = posts_run()
    assert returned.source == "getonboard"
    assert run.ok and run.fetched_count == 2 and run.new_count == 2 and run.finished_at is not None
    row = Opportunity.objects.get(source="linkedin_post", external_id="1")
    assert row.kind == "post" and row.status == "new" and row.title == "Backend Developer Python @ Acme"
    assert (row.contact_channel, row.contact_value) == ("email", "ana@acme.com")
    assert row.author_name == "Ana" and row.author_url == "https://www.linkedin.com/in/ana" and row.score > 0
    assert UsageRecord.objects.count() == 2


def test_the_actor_input_is_explicit_and_one_run_serves_every_query(world):
    world["items"] = [post("1")]
    service.fetch_opportunities()
    assert len(world["calls"]) == 1
    call = world["calls"][0]
    assert call["input"]["searchQueries"] == ['"estamos buscando" python', '"buscamos" python', '"we\'re hiring" python']
    assert call["input"]["maxPosts"] == 10 and call["input"]["scrapeReactions"] is False and call["input"]["scrapeComments"] is False
    assert call["input"]["sortBy"] == "date" and call["input"]["postedLimit"] == "week"
    assert call["max_items"] == 30 and call["token"] == TOKEN
    assert call["max_charge"] is not None and Decimal(str(call["max_charge"])) >= Decimal("0.06")


def test_saved_post_queries_win_over_the_keywords(world, prefs):
    prefs.post_queries = ['"vacante" "python"', "x" * 600]
    prefs.save()
    service.fetch_opportunities()
    assert world["calls"][0]["input"]["searchQueries"] == ['"vacante" "python"']


def test_invalid_saved_queries_are_counted_in_the_log_and_never_sent(world, prefs, caplog):
    prefs.post_queries = ["x" * 501, " AND ".join("w" for _ in range(8)), "ok query"]
    prefs.save()
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert world["calls"][0]["input"]["searchQueries"] == ["ok query"]
    assert "Skipped 2 invalid LinkedIn post queries" in caplog.text


def test_the_query_count_and_posts_per_query_come_from_settings(world, settings):
    settings.APIFY_POSTS_MAX_QUERIES = 2
    settings.APIFY_POSTS_PER_QUERY = 7
    service.fetch_opportunities()
    call = world["calls"][0]
    assert len(call["input"]["searchQueries"]) == 2 and call["input"]["maxPosts"] == 7 and call["max_items"] == 14


@pytest.mark.parametrize("value, expected", [(0, 1), (500, 50)])
def test_posts_per_query_is_clamped(world, settings, value, expected):
    settings.APIFY_POSTS_PER_QUERY = value
    service.fetch_opportunities()
    assert world["calls"][0]["input"]["maxPosts"] == expected


def test_extra_items_are_truncated_to_queries_times_max_posts(world, settings):
    settings.APIFY_POSTS_MAX_QUERIES = 1
    settings.APIFY_POSTS_PER_QUERY = 2
    world["items"] = [post(str(i)) for i in range(6)]
    service.fetch_opportunities()
    assert Opportunity.objects.filter(source="linkedin_post").count() == 2 and posts_run().fetched_count == 2


def test_the_source_is_off_with_the_setting_or_without_a_token_or_queries(world, settings, monkeypatch, caplog):
    settings.APIFY_POSTS_ENABLED = False
    service.fetch_opportunities()
    assert world["calls"] == [] and posts_run() is None
    settings.APIFY_POSTS_ENABLED = True
    monkeypatch.delenv("APIFY_TOKEN")
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    infos = [r for r in caplog.records if "posts source" in r.getMessage() and "APIFY_TOKEN" in r.getMessage()]
    assert len(infos) == 1 and infos[0].levelno == logging.INFO and not [r for r in caplog.records if r.levelno >= logging.WARNING]
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    SearchPreferences.objects.update(keywords=[], post_queries=[])
    service.fetch_opportunities()
    assert world["calls"] == [] and posts_run() is None


# --- postedLimit ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "ago_hours, ok, fetched, billed, expected",
    [
        (25, True, 5, 5, "24h"),
        (47, True, 5, 5, "24h"),
        (60, True, 5, 5, "week"),
        (30, False, 5, 5, "24h"),  # partial: it returned posts, so the window it covered is known
        (30, False, 0, 30, "week"),  # failed after starting: billed the maximum, returned nothing
        (30, False, 0, 0, "week"),
        (30, True, 0, 0, "week"),  # finished ok but returned nothing: nothing proves the window was covered
    ],
)
def test_a_scheduled_run_looks_back_a_day_only_after_a_run_that_returned_posts(world, ago_hours, ok, fetched, billed, expected):
    seed("linkedin_post", dt.timedelta(hours=ago_hours), ok=ok, fetched=fetched, billed=billed)
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)
    assert world["calls"][-1]["input"]["postedLimit"] == expected


def test_search_now_always_looks_back_the_whole_window(world):
    seed("linkedin_post", dt.timedelta(hours=1), ok=True, fetched=5)
    service.fetch_opportunities(FetchRun.Trigger.MANUAL)
    assert world["calls"][0]["input"]["postedLimit"] == "week"


def test_a_one_day_window_always_asks_for_a_day(world, settings):
    settings.OPPORTUNITY_MAX_AGE_DAYS = 1
    service.fetch_opportunities()
    assert world["calls"][0]["input"]["postedLimit"] == "24h"


# --- recency, dedup, repost, noise ---------------------------------------------------------------


def test_old_posts_are_dropped_before_storing_but_were_billed(world):
    old = (timezone.now() - dt.timedelta(days=30)).isoformat()
    world["items"] = [post("new"), post("old", postedAt={"date": old}), post("nodate", postedAt=None)]
    service.fetch_opportunities()
    ids = set(Opportunity.objects.filter(source="linkedin_post").values_list("external_id", flat=True))
    assert ids == {"new", "nodate"} and posts_run().fetched_count == 3


def test_dedup_by_source_and_id_and_a_known_post_is_not_analyzed_again(world):
    world["items"] = [post("1"), post("1")]
    service.fetch_opportunities()
    assert len(world["llm"].requests) == 1
    service.fetch_opportunities()
    assert Opportunity.objects.filter(source="linkedin_post").count() == 1
    assert posts_run().new_count == 0 and len(world["llm"].requests) == 1


def test_a_post_judged_not_hiring_is_dismissed_and_never_analyzed_again(world):
    world["llm"].response = llm_message({"is_hiring": False, "contact_channel": "unknown", "contact_value": ""})
    world["items"] = [post("1")]
    service.fetch_opportunities()
    row = Opportunity.objects.get(external_id="1")
    assert row.status == "dismissed" and row.dismiss_reason == "not_hiring" and posts_run().new_count == 0
    service.fetch_opportunities()
    assert len(world["llm"].requests) == 1


def test_noise_is_dismissed_by_the_prefilter_without_a_model_call(world):
    world["items"] = [post("1", content="Hoy aprendí algo nuevo sobre arquitectura hexagonal y quería compartirlo con todos ustedes.")]
    service.fetch_opportunities()
    row = Opportunity.objects.get(external_id="1")
    assert row.status == "dismissed" and row.dismiss_reason == "no_hiring_signal"
    assert world["llm"].requests == [] and posts_run().new_count == 0


def test_reposts_and_unreadable_items_are_skipped_and_counted(world, caplog):
    world["items"] = [post("1", repost={"id": "9"}), None, {"id": "x"}, post("ok")]
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert posts_run().ok and posts_run().new_count == 1 and posts_run().fetched_count == 4
    assert "Skipped 2 unreadable LinkedIn posts" in caplog.text and "1 reposts" in caplog.text


def test_the_same_id_as_a_job_is_not_a_duplicate(world):
    Opportunity.objects.create(source="linkedin", external_id="1", url="https://x.example/1", title="job")
    world["items"] = [post("1")]
    service.fetch_opportunities()
    assert Opportunity.objects.filter(external_id="1").count() == 2


# --- extraction limits ------------------------------------------------------------------------------


def test_the_analysis_cap_leaves_the_rest_new_and_analyzable_later(world, settings):
    settings.APIFY_POSTS_MAX_ANALYSES_PER_RUN = 2
    world["items"] = [post(str(i)) for i in range(4)]
    service.fetch_opportunities()
    assert len(world["llm"].requests) == 2
    rows = Opportunity.objects.filter(source="linkedin_post")
    assert rows.count() == 4 and set(rows.values_list("status", flat=True)) == {"new"}
    assert rows.filter(contact_channel="unknown").count() == 2 and posts_run().new_count == 4


def test_posts_stay_new_without_extraction_when_the_api_key_disappears_after_the_preflight(world, monkeypatch):
    calls = {"n": 0}

    def unavailable_after_the_preflight(**kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return world["llm"]  # the preflight finds the client
        raise analysis.AnalysisUnavailable("Set ANTHROPIC_API_KEY to enable the assistant.")

    monkeypatch.setattr(analysis, "make_client", unavailable_after_the_preflight)
    world["items"] = [post("1")]
    service.fetch_opportunities()
    run = posts_run()
    row = Opportunity.objects.get(external_id="1")
    assert run.ok and run.new_count == 1 and row.status == "new" and row.contact_channel == "unknown"
    assert row.title == "Estamos buscando un Backend Developer Python para Acme, remoto LATAM. Escribime a ana@acme.com para postularte."


def test_high_scoring_new_posts_are_counted(world, prefs):
    world["items"] = [post("1")]
    service.fetch_opportunities()
    row = Opportunity.objects.get(external_id="1")
    assert posts_run().high_score_count == (1 if row.score >= service.HIGH_SCORE else 0)


# --- failure isolation ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "error, code",
    [
        (apify.ApifyError("HTTP 401"), FetchRun.ErrorCode.SOURCE_ERROR),
        (apify.ApifyError("HTTP 500"), FetchRun.ErrorCode.SOURCE_ERROR),
        (apify.RunFailed("run ended FAILED"), FetchRun.ErrorCode.SOURCE_ERROR),
        (apify.RunTimeout("run did not finish in 240 s and was aborted"), FetchRun.ErrorCode.SOURCE_ERROR),
        (RuntimeError(f"bug with {TOKEN} inside"), FetchRun.ErrorCode.UNEXPECTED),
    ],
)
def test_a_posts_failure_never_breaks_the_other_sources(world, error, code, caplog):
    world["items"] = error
    world["jobs_result"] = [{"id": "j1", "url": "https://www.linkedin.com/jobs/view/1", "title": "Dev", "postedDate": timezone.now().date().isoformat(), "description": "Python"}]
    with caplog.at_level(logging.DEBUG):
        run = service.fetch_opportunities()
    assert run.ok
    assert Opportunity.objects.filter(source="linkedin").count() == 1
    failed = posts_run()
    assert not failed.ok and failed.finished_at is not None and failed.error_code == code
    assert TOKEN not in failed.error and TOKEN not in caplog.text


def test_a_jobs_failure_does_not_block_posts(world):
    world["jobs_result"] = apify.ApifyError("HTTP 500")
    world["items"] = [post("1")]
    service.fetch_opportunities()
    assert posts_run().ok and Opportunity.objects.filter(source="linkedin_post").count() == 1
    assert not FetchRun.objects.get(source="linkedin").ok


def test_a_crash_outside_the_posts_run_is_swallowed(world, monkeypatch):
    monkeypatch.setattr(service, "_fetch_posts", lambda *a, **k: 1 / 0)
    assert service.fetch_opportunities().ok


def test_a_crash_after_the_run_started_is_recorded_as_unexpected(world, monkeypatch):
    from opportunities import post_analysis

    monkeypatch.setattr(post_analysis, "process", lambda *a, **k: 1 / 0)
    world["items"] = [post("1")]
    service.fetch_opportunities()
    run = posts_run()
    assert not run.ok and run.error_code == "unexpected" and run.fetched_count == 1
    assert run.error == "ZeroDivisionError"


def test_an_unexpected_error_stores_only_its_class_name(world, monkeypatch, caplog):
    from opportunities import post_analysis

    def leak(*a, **k):
        raise RuntimeError(f"bug with {TOKEN} and secret@acme.example inside")

    monkeypatch.setattr(post_analysis, "process", leak)
    world["items"] = [post("1")]
    with caplog.at_level(logging.DEBUG):
        service.fetch_opportunities()
    run = posts_run()
    assert run.error == "RuntimeError" and TOKEN not in run.error and TOKEN not in caplog.text


def test_a_rate_limit_records_retry_at(world):
    world["items"] = apify.RateLimited(retry_after=7200)
    service.fetch_opportunities()
    run = posts_run()
    assert run.error_code == FetchRun.ErrorCode.RATE_LIMITED and run.retry_at - run.started_at >= dt.timedelta(hours=2)


# --- scheduling ----------------------------------------------------------------------------------------


def test_fetch_due_returns_one_run_per_source(world):
    world["items"] = [post("1")]
    gob, jobs, posts = service.fetch_due()
    assert gob.source == "getonboard" and jobs.source == "linkedin" and posts.source == "linkedin_post"
    assert posts.trigger == "scheduled" and posts.new_count == 1


def test_posts_run_while_the_other_sources_are_not_due(world):
    seed("getonboard", dt.timedelta(hours=1), ok=True)
    seed("linkedin", dt.timedelta(hours=1), ok=True)
    world["items"] = [post("1")]
    gob, jobs, posts = service.fetch_due()
    assert gob is None and jobs is None and posts is not None and posts.ok


def test_posts_wait_when_the_other_sources_run(world):
    seed("linkedin_post", dt.timedelta(hours=1), ok=True, fetched=3)
    gob, jobs, posts = service.fetch_due()
    assert gob is not None and jobs is not None and posts is None and world["calls"] == []


def test_nothing_runs_when_no_source_is_due(world):
    for source in ("getonboard", "linkedin", "linkedin_post"):
        seed(source, dt.timedelta(hours=1), ok=True)
    assert service.fetch_due() == (None, None, None)


def test_partial_success_counts_as_completed_for_posts(world):
    now = timezone.now()
    seed("linkedin_post", dt.timedelta(hours=2), ok=False, fetched=12, error_code="source_error")
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin_post") is False
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now + service.fetch_interval(), "linkedin_post") is True


def test_a_posts_failure_with_nothing_fetched_uses_the_failure_backoff(world, settings):
    settings.APIFY_FAILURE_BACKOFF_MINUTES = 180
    now = timezone.now()
    seed("linkedin_post", dt.timedelta(minutes=170), ok=False, fetched=0, error_code="source_error")
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin_post") is False
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now + dt.timedelta(minutes=11), "linkedin_post") is True


def test_a_failed_run_that_was_only_charged_is_not_partial_success_for_the_scheduler(world, settings):
    """Billed 30 items, returned none: that is a failure (backoff), not a completed run (a day's wait)."""
    settings.APIFY_FAILURE_BACKOFF_MINUTES = 180
    now = timezone.now()
    seed("linkedin_post", dt.timedelta(hours=4), ok=False, fetched=0, billed=30, error_code="source_error")
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, now, "linkedin_post") is True


def test_the_scheduler_honors_a_posts_retry_at(world):
    seed("linkedin_post", dt.timedelta(hours=2), ok=False, retry_at=timezone.now() + dt.timedelta(hours=5))
    assert service.fetch_due()[2] is None


def test_the_jobs_judgment_does_not_read_posts_runs(world):
    seed("linkedin_post", dt.timedelta(minutes=5), ok=True, fetched=3)
    assert service._apify_due(FetchRun.Trigger.SCHEDULED, timezone.now(), "linkedin") is True  # jobs have never run


def test_manual_cooldown_applies_to_posts_on_its_own(world, settings, caplog):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 60
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
        service.fetch_opportunities()
    assert len(world["calls"]) == 1 and len(world["jobs_calls"]) == 1
    assert FetchRun.objects.filter(source="linkedin_post").count() == 1


def test_open_runs_of_the_three_sources_coexist():
    from django.db import IntegrityError, transaction

    for source in ("getonboard", "linkedin", "linkedin_post"):
        FetchRun.objects.create(source=source)
    with pytest.raises(IntegrityError), transaction.atomic():
        FetchRun.objects.create(source="linkedin_post")


# --- the shared USD credit guard ------------------------------------------------------------------------


def test_month_spend_prices_each_source_by_its_billed_items_plus_one_start_fee_per_run(world, settings):
    seed("linkedin", dt.timedelta(minutes=1), ok=True, fetched=1000)
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=100)
    seed("getonboard", dt.timedelta(minutes=1), ok=True, fetched=999)
    assert service.month_spend_usd() == (
        Decimal("0.4") + service.JOBS_START_FEE_USD + Decimal("0.2") + service.POSTS_START_FEE_USD
    )


def test_the_fixed_fees_are_named_constants():
    assert service.POSTS_START_FEE_USD == Decimal("0.00005")
    assert service.POSTS_EMPTY_QUERY_FEE_USD == Decimal("0.001")
    assert service.JOBS_START_FEE_USD == Decimal("0.00005")


def test_the_usd_cap_of_a_run_covers_its_posts_and_its_fixed_fees(world):
    service.fetch_opportunities()
    call = world["calls"][0]  # 3 queries x 10 posts
    assert Decimal(str(call["max_charge"])) == (
        Decimal("0.002") * 30 + service.POSTS_EMPTY_QUERY_FEE_USD * 3 + service.POSTS_START_FEE_USD
    )


def test_the_posts_run_shrinks_to_what_the_budget_affords(world, settings, caplog):
    settings.APIFY_MONTHLY_BUDGET_USD = 1.0
    seed("linkedin", dt.timedelta(minutes=1), ok=True, fetched=1000)  # 0.40
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=290)  # 0.58 -> 0.02 left = 10 items
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    call = world["calls"][0]
    assert call["input"]["maxPosts"] == 3 and call["max_items"] == 9 and len(call["input"]["searchQueries"]) == 3


def test_with_fewer_affordable_items_than_queries_the_queries_are_cut(world, settings):
    settings.APIFY_MONTHLY_BUDGET_USD = 1.0
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=498)  # 0.996 + the start fee -> 0.00395 left = 1 item
    service.fetch_opportunities()
    call = world["calls"][0]
    assert call["input"]["maxPosts"] == 1 and call["max_items"] == 1 and len(call["input"]["searchQueries"]) == 1


def test_posts_are_skipped_when_not_even_one_item_is_affordable(world, settings, caplog):
    settings.APIFY_MONTHLY_BUDGET_USD = 1.0
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=499)  # 0.998
    seed("linkedin", dt.timedelta(minutes=1), ok=True, fetched=10)  # 0.004: over the 1.0 budget
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert world["calls"] == [] and "APIFY_MONTHLY_BUDGET_USD" in caplog.text
    assert FetchRun.objects.filter(source="linkedin_post").count() == 1  # only the seeded one


def test_the_jobs_limit_shrinks_to_the_shared_budget_too(world, settings):
    settings.APIFY_MONTHLY_BUDGET_USD = 4.01015
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=2000)  # 4.00 + the start fee -> 0.0101 left = 25 jobs
    service.fetch_opportunities()
    assert world["jobs_calls"][0]["input"]["limit"] == 25 and world["jobs_calls"][0]["max_items"] == 25


def test_the_jobs_source_is_skipped_when_the_shared_budget_is_spent(world, settings, caplog):
    settings.APIFY_MONTHLY_BUDGET_USD = 4.0
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=2000)
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert world["jobs_calls"] == [] and "APIFY_MONTHLY_BUDGET_USD" in caplog.text


def test_the_posts_item_cap_is_its_own(world, settings, caplog):
    settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 100
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=100)
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities()
    assert world["calls"] == [] and "APIFY_POSTS_MAX_ITEMS_PER_MONTH" in caplog.text
    assert len(world["jobs_calls"]) == 1  # the jobs source has its own cap


def test_the_posts_item_cap_shrinks_the_run(world, settings):
    settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 100
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=91)
    service.fetch_opportunities()
    assert world["calls"][0]["max_items"] <= 9


def test_a_started_posts_run_that_fails_is_charged_pessimistically(world):
    error = apify.RunFailed("run ended FAILED")
    error.run_started = True
    world["items"] = error
    service.fetch_opportunities()
    run = posts_run()
    assert not run.ok and run.fetched_count == 0 and run.billed_items == 30  # returned nothing, charged the maximum
    assert service.month_spend_usd() >= Decimal("0.06")


def test_a_posts_run_that_never_started_is_not_charged(world):
    world["items"] = apify.ApifyError("HTTP 401")
    service.fetch_opportunities()
    assert posts_run().fetched_count == 0 and posts_run().billed_items == 0


def test_the_jobs_month_counter_still_counts_only_jobs(world):
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=50)
    seed("linkedin", dt.timedelta(minutes=1), ok=True, fetched=7)
    assert service.month_items_used(timezone.now(), "linkedin") == 7
    assert service.month_items_used(timezone.now(), "linkedin_post") == 50


def test_settings_defaults():
    from config import settings as real

    assert real.APIFY_POSTS_ENABLED is True
    assert real.APIFY_POSTS_PER_QUERY == 10 and real.APIFY_POSTS_MAX_QUERIES == 4
    assert real.APIFY_POSTS_MAX_ANALYSES_PER_RUN == 40 and real.APIFY_POSTS_MAX_ITEMS_PER_MONTH == 1500
    assert real.APIFY_MONTHLY_BUDGET_USD == 4.5
    assert real.APIFY_PRICE_LINKEDIN_JOB_USD == 0.0004 and real.APIFY_PRICE_LINKEDIN_POST_USD == 0.002


# --- the "Search now" request: Get on Board + jobs + posts under 270 s -------------------------------------


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture
def slow_world(prefs, monkeypatch, settings):
    settings.APIFY_POSTS_ENABLED = True
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    clock = FakeClock()
    state = {"gob_seconds": 100, "http": [], "clock": clock}

    def fetch_page(query, number, remote=None, **kwargs):
        clock.advance(state["gob_seconds"])
        return page([], number=number, total_pages=1)

    def http(method, url, token, body=None, timeout=apify.HTTP_TIMEOUT_SECONDS):
        state["http"].append((method, url, timeout))
        clock.advance(timeout)  # the worst case: the server answers at the very last moment
        return {"data": {"id": "R1", "status": "RUNNING", "defaultDatasetId": "D1"}}

    monkeypatch.setattr(getonboard, "fetch_page", fetch_page)
    monkeypatch.setattr(apify, "_http", http)
    monkeypatch.setattr(apify, "sleep", clock.advance)
    monkeypatch.setattr(analysis, "make_client", lambda **kwargs: object())  # the AI preflight finds a client
    return state


@pytest.mark.parametrize("gob_seconds", [5, 40, 90, 100, 120])
def test_worst_case_manual_run_across_three_sources_stays_under_270_seconds(slow_world, settings, gob_seconds):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 240
    slow_world["gob_seconds"] = gob_seconds
    service.fetch_opportunities(clock=slow_world["clock"])
    assert slow_world["http"], "an Apify source should still have been tried"
    assert slow_world["clock"].now <= service.MANUAL_BUDGET_SECONDS == 270


def test_the_posts_source_gets_what_the_jobs_source_left_and_runs_after_it(world, settings, monkeypatch):
    world_clock = FakeClock()
    settings.APIFY_RUN_TIMEOUT_SECONDS = 240
    world["items"] = [post("1")]
    order = []

    def jobs(actor_input, token, timeout_seconds, max_items, clock=None):
        order.append("jobs")
        world_clock.advance(100)
        return []

    def run(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
        order.append(("posts", timeout_seconds))
        return world["items"]

    monkeypatch.setattr(apify, "run_actor", jobs)
    monkeypatch.setattr(apify_posts, "run", run)
    service.fetch_opportunities(clock=world_clock)
    # nothing used by Get on Board, 100 s by jobs: 270 - 100 - 3 HTTP timeouts left to posts
    assert order[0] == "jobs" and order[1] == ("posts", 270 - 100 - 3 * apify.HTTP_TIMEOUT_SECONDS)


def test_posts_are_skipped_with_an_info_log_under_thirty_seconds(slow_world, caplog):
    slow_world["gob_seconds"] = 160  # leaves 270 - 160 - 90 = 20 s: jobs and posts are both skipped
    with caplog.at_level(logging.INFO):
        service.fetch_opportunities(clock=slow_world["clock"])
    assert slow_world["http"] == [] and posts_run() is None
    skipped = [r for r in caplog.records if "time left" in r.getMessage() and "posts" in r.getMessage()]
    assert skipped and skipped[0].levelno == logging.INFO


def test_the_scheduler_uses_the_per_run_cap_not_the_manual_budget(world, settings):
    settings.APIFY_KEYWORD_TIMEOUT_SECONDS = 77
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED)
    assert world["calls"][0]["timeout"] == 77


# --- preflight: Apify is only paid when the posts can be read ------------------------------------------


def posts_outcome(trigger=FetchRun.Trigger.MANUAL, **kwargs):
    _, outcomes = service.search(trigger, sources=["linkedin_post"], **kwargs)
    return outcomes[0]


def no_api_key(monkeypatch):
    def unavailable(**kwargs):
        raise analysis.AnalysisUnavailable("Set ANTHROPIC_API_KEY to enable the assistant.")

    monkeypatch.setattr(analysis, "make_client", unavailable)


def test_without_an_api_key_apify_is_never_called(world, monkeypatch):
    no_api_key(monkeypatch)
    world["items"] = [post("1")]
    outcome = posts_outcome()
    assert outcome["status"] == "skipped" and outcome["reason"] == "no_ai" and outcome["fetched_count"] == 0
    assert world["calls"] == [] and posts_run() is None and Opportunity.objects.count() == 0


def test_the_scheduler_does_not_call_apify_without_an_api_key_either(world, monkeypatch):
    no_api_key(monkeypatch)
    gob, jobs, posts = service.fetch_due()
    assert posts is None and world["calls"] == []


def test_apify_is_not_called_when_the_daily_ai_cap_is_already_spent(world, monkeypatch, settings):
    settings.OPPORTUNITY_AI_DAILY_USD_CAP = "0.50"
    monkeypatch.setattr(analysis, "spent_today", lambda now=None: Decimal("0.50"))
    outcome = posts_outcome()
    assert outcome["status"] == "skipped" and outcome["reason"] == "no_ai" and world["calls"] == []
    monkeypatch.setattr(analysis, "spent_today", lambda now=None: Decimal("0.49"))
    assert posts_outcome()["status"] == "ran" and len(world["calls"]) == 1


# --- the backlog: stored posts nobody has read yet -------------------------------------------------------


def stored(n, days_ago=0, **extra):
    when = timezone.now() - dt.timedelta(days=days_ago, minutes=n)
    fields = dict(
        source="linkedin_post", kind="post", external_id=f"old{n}", url=f"https://www.linkedin.com/posts/old{n}", title="t",
        description=HIRING, published_at=when, fetched_at=when,
    )
    fields.update(extra)
    return Opportunity.objects.create(**fields)


def extracted(*rows):
    return {r.external_id for r in Opportunity.objects.filter(pk__in=[r.pk for r in rows], extracted_at__isnull=False)}


def test_a_run_reads_the_stored_backlog_after_the_fresh_posts_newest_first(world, settings):
    settings.APIFY_POSTS_MAX_ANALYSES_PER_RUN = 3
    older, middle, newest = stored(1, days_ago=3), stored(2, days_ago=2), stored(3, days_ago=1)
    world["items"] = [post("fresh")]
    service.fetch_opportunities()
    fresh = Opportunity.objects.get(external_id="fresh")
    order = [r.thread_id for r in UsageRecord.objects.order_by("id")]
    assert order == [f"opportunity:{o.pk}" for o in (fresh, newest, middle)]
    assert extracted(older, middle, newest) == {"old2", "old3"}  # the cap of 3 includes the fresh post


def test_a_failed_apify_run_still_drains_the_backlog(world):
    row = stored(1)
    world["items"] = apify.ApifyError("HTTP 500")
    service.fetch_opportunities()
    assert not posts_run().ok and extracted(row) == {"old1"}


@pytest.mark.parametrize("why", ["cooldown", "budget", "not_due"])
def test_a_skipped_apify_run_still_reads_the_backlog_when_the_ai_is_available(world, settings, why):
    older, newer = stored(1, days_ago=2), stored(2, days_ago=1)
    settings.APIFY_POSTS_MAX_ANALYSES_PER_RUN = 1
    if why == "cooldown":
        settings.APIFY_MANUAL_COOLDOWN_MINUTES = 60
        seed("linkedin_post", dt.timedelta(minutes=5), ok=True, fetched=3)
    elif why == "budget":
        settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 5
        seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=5)
    else:
        seed("getonboard", dt.timedelta(hours=1), ok=True)
        seed("linkedin", dt.timedelta(hours=1), ok=True)
        seed("linkedin_post", dt.timedelta(hours=1), ok=True, fetched=3)
    if why == "not_due":
        assert service.fetch_due() == (None, None, None)
    else:
        outcome = posts_outcome()
        assert outcome["status"] == "skipped" and outcome["reason"] == why
    assert world["calls"] == []
    assert extracted(older, newer) == {"old2"}  # newest first, within the per-run cap


def test_the_backlog_is_not_read_without_ai(world, monkeypatch):
    no_api_key(monkeypatch)
    row = stored(1)
    posts_outcome()
    assert extracted(row) == set() and UsageRecord.objects.count() == 0


def test_only_visible_new_unread_posts_are_read(world):
    unread = stored(1)
    hidden = stored(2, days_ago=30)
    done = stored(3, extracted_at=timezone.now())
    dismissed = stored(4, status="dismissed")
    saved = stored(5, status="saved")
    a_job = stored(6, source="linkedin", kind="job")
    world["items"] = []
    service.fetch_opportunities()
    assert extracted(unread) == {"old1"} and extracted(hidden, dismissed, saved, a_job) == set()
    assert len(world["llm"].requests) == 1 and done.extracted_at is not None


def test_the_backlog_respects_the_time_left_of_search_now(world, settings):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 60
    seed("linkedin_post", dt.timedelta(minutes=5), ok=True, fetched=3)
    row = stored(1)
    clock = FakeClock()
    # 270 s request budget, 260 s already used: not even one analysis fits.
    assert service._fetch_posts(FetchRun.Trigger.MANUAL, clock, 260, {}) is None
    assert extracted(row) == set() and world["llm"].requests == []
    assert service._fetch_posts(FetchRun.Trigger.MANUAL, clock, 0, {}) is None  # nothing used yet: it fits
    assert extracted(row) == {"old1"}


# --- billed vs fetched ---------------------------------------------------------------------------------------


def test_a_successful_run_bills_what_it_returned(world):
    world["items"] = [post("1"), post("2")]
    service.fetch_opportunities()
    run = posts_run()
    assert run.fetched_count == 2 and run.billed_items == 2


def test_a_started_run_that_failed_returned_nothing_so_it_is_reported_failed_not_partial(world):
    error = apify.RunFailed("run ended FAILED")
    error.run_started = True
    world["items"] = error
    outcome = posts_outcome()
    run = posts_run()
    assert run.fetched_count == 0 and run.billed_items == 30
    assert outcome["status"] == "failed" and outcome["fetched_count"] == 0


def test_the_maximum_is_recorded_when_the_run_starts_and_reconciled_when_it_ends(world, monkeypatch):
    seen = {}

    def run(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
        open_run = FetchRun.objects.get(source="linkedin_post", finished_at__isnull=True)
        seen.update(billed=open_run.billed_items, max_items=max_items)
        return [post("1")]

    monkeypatch.setattr(apify_posts, "run", run)
    service.fetch_opportunities()
    assert seen == {"billed": 30, "max_items": 30}
    assert posts_run().billed_items == 1


def test_a_killed_process_still_leaves_the_spend_recorded(world, monkeypatch):
    def killed(*args, **kwargs):
        raise KeyboardInterrupt()

    monkeypatch.setattr(apify_posts, "run", killed)
    with pytest.raises(KeyboardInterrupt):
        service._fetch_posts(FetchRun.Trigger.MANUAL, time.monotonic)
    open_run = posts_run()
    assert open_run.finished_at is None and open_run.billed_items == 30
    assert service.month_items_used(timezone.now(), "linkedin_post") == 30
    service.close_stale_runs(timezone.now() + dt.timedelta(minutes=service.RUN_STALE_MINUTES + 1))
    open_run.refresh_from_db()
    assert open_run.error_code == FetchRun.ErrorCode.STALE and open_run.billed_items == 30
    assert service.month_items_used(timezone.now(), "linkedin_post") == 30


def test_finishing_a_run_the_stale_check_already_closed_never_flips_it_back(world, caplog):
    run = service._start_run(FetchRun.Trigger.MANUAL, "linkedin_post", billed_items=30)
    service.close_stale_runs(timezone.now() + dt.timedelta(minutes=service.RUN_STALE_MINUTES + 1))
    with caplog.at_level(logging.WARNING):
        returned = service._finish(run, ok=True, error_code="", error="", fetched_count=4, new_count=2, billed_items=4)
    fresh = FetchRun.objects.get(pk=run.pk)
    assert fresh.ok is False and fresh.error_code == "stale" and fresh.error == service.STALE_ERROR
    assert (fresh.fetched_count, fresh.new_count, fresh.billed_items) == (4, 2, 4)  # the counters are still useful
    assert returned.error_code == "stale" and "already closed" in caplog.text


def test_the_item_cap_reads_billed_items_not_fetched_count(world, settings):
    settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 100
    seed("linkedin_post", dt.timedelta(minutes=1), ok=False, fetched=0, billed=100)
    assert posts_outcome()["reason"] == "budget" and world["calls"] == []


def test_returned_items_that_were_never_billed_do_not_count_against_the_cap(world, settings):
    settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 100
    seed("linkedin_post", dt.timedelta(minutes=1), ok=True, fetched=100, billed=0)
    assert posts_outcome()["status"] == "ran" and len(world["calls"]) == 1


def test_the_usd_budget_reads_billed_items_too(world, settings):
    settings.APIFY_MONTHLY_BUDGET_USD = 1.0
    seed("linkedin_post", dt.timedelta(minutes=1), ok=False, fetched=0, billed=600)  # 1.2 USD charged, nothing returned
    assert posts_outcome()["reason"] == "budget" and world["calls"] == []


# --- no usable queries ----------------------------------------------------------------------------------------------


def test_saved_queries_that_are_all_invalid_skip_the_source_instead_of_searching_the_defaults(world, prefs):
    prefs.post_queries = ["x" * 600, " AND ".join("w" for _ in range(8))]
    prefs.save()
    outcome = posts_outcome()
    assert outcome["status"] == "skipped" and outcome["reason"] == "no_queries"
    assert world["calls"] == [] and posts_run() is None


def test_no_saved_queries_and_no_usable_keywords_skip_with_no_queries(world, prefs):
    prefs.keywords, prefs.post_queries = ["ia", "c#", "go"], []
    prefs.save()
    outcome = posts_outcome()
    assert outcome["status"] == "skipped" and outcome["reason"] == "no_queries" and world["calls"] == []


# --- time bounds ----------------------------------------------------------------------------------------------------------


def test_the_scheduled_worst_case_stays_under_the_stale_limit(world, settings, monkeypatch):
    """Apify takes its whole budget plus the reserved HTTP timeouts, then every analysis takes the
    longest a call may (the per-phase timeouts allow up to MIN_CALL_SECONDS), as many as the deadline lets."""
    fake = FakeClock()
    settings.APIFY_KEYWORD_TIMEOUT_SECONDS = 120
    settings.APIFY_POSTS_MAX_ANALYSES_PER_RUN = 1000

    def slow_run(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
        fake.advance(timeout_seconds + 3 * apify.HTTP_TIMEOUT_SECONDS)
        return [post(str(i)) for i in range(50)]

    class SlowClient(FakeClient):
        def create(self, **kwargs):
            fake.advance(post_analysis.MIN_CALL_SECONDS)
            return super().create(**kwargs)

    slow = SlowClient()
    monkeypatch.setattr(apify_posts, "run", slow_run)
    monkeypatch.setattr(analysis, "make_client", lambda **kwargs: slow)
    service.fetch_opportunities(FetchRun.Trigger.SCHEDULED, clock=fake)
    assert len(slow.requests) > 5, "the run should have analyzed several posts"
    assert fake.now <= service.POSTS_SCHEDULED_DEADLINE_SECONDS < service.RUN_STALE_MINUTES * 60
    assert posts_run().finished_at is not None and posts_run().error_code != FetchRun.ErrorCode.STALE


# --- a crash while reading the stored posts ----------------------------------------------------


LEAK = f"secret {TOKEN} and ana@acme.com in the message"


def _crash_in_extraction(monkeypatch):
    def boom(*a, **k):
        raise TypeError(LEAK)

    monkeypatch.setattr(post_analysis, "extract", boom)


def test_a_crash_in_the_extraction_still_records_the_real_counters(world, monkeypatch):
    _crash_in_extraction(monkeypatch)
    world["items"] = [post("1"), post("2"), post("3")]
    service.fetch_opportunities()
    run = posts_run()
    assert not run.ok and run.error_code == "unexpected" and run.error == "TypeError"
    assert run.fetched_count == 3 and run.billed_items == 3
    assert run.new_count == 3 and run.filtered_count == 0


def test_posts_left_unextracted_by_a_crash_wait_for_the_backlog_drain(world, monkeypatch):
    _crash_in_extraction(monkeypatch)
    world["items"] = [post("1"), post("2")]
    service.fetch_opportunities()
    rows = list(Opportunity.objects.filter(source="linkedin_post"))
    assert len(rows) == 2 and all(r.status == "new" and r.extracted_at is None and r.dismiss_reason == "" for r in rows)
    assert {o.pk for o in post_analysis.backlog()} == {r.pk for r in rows}


def test_a_crash_is_logged_with_its_class_and_frames_but_never_its_message(world, monkeypatch, caplog):
    _crash_in_extraction(monkeypatch)
    world["items"] = [post("1")]
    with caplog.at_level(logging.DEBUG):
        service.fetch_opportunities()
    assert "TypeError" in caplog.text and "boom" in caplog.text and "File " in caplog.text
    assert TOKEN not in caplog.text and "ana@acme.com" not in caplog.text and LEAK not in caplog.text
    assert TOKEN not in posts_run().error


def test_an_isolated_crash_is_logged_with_frames_only(world, monkeypatch, caplog):
    def boom(*a, **k):
        raise RuntimeError(LEAK)

    monkeypatch.setattr(service, "_fetch_posts", boom)
    with caplog.at_level(logging.DEBUG):
        service.fetch_opportunities()
    assert "RuntimeError" in caplog.text and "boom" in caplog.text and TOKEN not in caplog.text
