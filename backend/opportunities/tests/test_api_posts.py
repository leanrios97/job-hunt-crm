"""The API with hiring posts: kind and source filters, summary parity, apply, preferences and the
"Search now" source selection."""

import datetime as dt

import pytest
from django.utils import timezone

from opportunities import analysis, getonboard, post_analysis, service
from opportunities import apify_linkedin as apify
from opportunities import apify_posts
from opportunities.models import FetchRun, Opportunity, SearchPreferences
from opportunities.tests.fixtures import job, page
from tracker.models import JobApplication

pytestmark = pytest.mark.django_db

BASE = "/api/opportunities/"
TOKEN = "apify_api_DUMMYSECRET123"


@pytest.fixture
def make():
    counter = {"n": 0}

    def _make(**kwargs):
        counter["n"] += 1
        n = counter["n"]
        defaults = {
            "source": "getonboard", "external_id": f"x-{n}", "url": f"https://www.getonbrd.com/jobs/x-{n}",
            "title": f"Item {n}", "published_at": timezone.now() - dt.timedelta(hours=n), "score": 50,
        }
        return Opportunity.objects.create(**{**defaults, **kwargs})

    return _make


def post(make, **kwargs):
    defaults = {"source": "linkedin_post", "kind": "post", "author_name": "Ana", "author_headline": "TA at Acme",
                "author_url": "https://www.linkedin.com/in/ana", "contact_channel": "email", "contact_value": "ana@acme.com"}
    return make(**{**defaults, **kwargs})


def ids(response):
    return {o["id"] for o in response.json()["results"]}


# --- list: fields, kind, source ----------------------------------------------------------


def test_every_row_exposes_source_kind_and_the_post_fields(api, make):
    j = make(source="linkedin")
    p = post(make)
    rows = {o["id"]: o for o in api.get(BASE).json()["results"]}
    assert rows[j.id]["source"] == "linkedin" and rows[j.id]["kind"] == "job" and rows[j.id]["contact_channel"] == "unknown"
    row = rows[p.id]
    assert (row["source"], row["kind"], row["author_name"], row["author_headline"], row["author_url"]) == (
        "linkedin_post", "post", "Ana", "TA at Acme", "https://www.linkedin.com/in/ana")
    assert (row["contact_channel"], row["contact_value"]) == ("email", "ana@acme.com")
    detail = api.get(f"{BASE}{p.id}/").json()
    assert detail["source"] == "linkedin_post" and detail["kind"] == "post"


def test_kind_filter(api, make):
    j, p = make(), post(make)
    assert ids(api.get(BASE, {"kind": "job"})) == {j.id}
    assert ids(api.get(BASE, {"kind": "post"})) == {p.id}
    assert ids(api.get(BASE)) == {j.id, p.id}
    assert api.get(BASE, {"kind": "weird"}).status_code == 400


def test_source_filter_accepts_one_or_several_keys(api, make):
    g, l, p = make(), make(source="linkedin"), post(make)
    assert ids(api.get(BASE, {"source": "linkedin"})) == {l.id}
    assert ids(api.get(BASE, {"source": "linkedin,linkedin_post"})) == {l.id, p.id}
    assert ids(api.get(BASE, {"source": "getonboard, linkedin_post"})) == {g.id, p.id}
    assert api.get(BASE, {"source": "linkedin,nope"}).status_code == 400
    assert api.get(f"{BASE}summary/", {"source": "nope"}).status_code == 400


def test_filters_combine_and_respect_visibility(api, make):
    keep = post(make, status="saved", score=80)
    post(make, status="new", score=80)
    post(make, status="saved", score=10)
    make(source="linkedin", status="saved", score=80)
    post(make, status="saved", score=80, published_at=timezone.now() - dt.timedelta(days=30))  # hidden by recency
    body = api.get(BASE, {"source": "linkedin_post", "kind": "post", "status": "saved", "min_score": 50})
    assert ids(body) == {keep.id}


def test_detail_and_actions_keep_working_for_a_hidden_post(api, make):
    hidden = post(make, published_at=timezone.now() - dt.timedelta(days=30))
    assert api.get(f"{BASE}{hidden.id}/").status_code == 200
    assert api.post(f"{BASE}{hidden.id}/save/").json()["status"] == "saved"


# --- summary: by_kind, by_source, parity ----------------------------------------------------


def statuses(rows):
    return {s: sum(1 for o in rows if o["status"] == s) for s in ("new", "saved", "dismissed", "applied")}


def test_summary_keeps_its_keys_and_adds_by_kind_and_by_source(api, make):
    make(); make(status="saved")
    post(make); post(make, status="dismissed")
    post(make, published_at=timezone.now() - dt.timedelta(days=30))  # hidden
    body = api.get(f"{BASE}summary/").json()
    assert body["counts"] == {"new": 2, "saved": 1, "dismissed": 1, "applied": 0}
    assert body["by_kind"] == {
        "job": {"new": 1, "saved": 1, "dismissed": 0, "applied": 0},
        "post": {"new": 1, "saved": 0, "dismissed": 1, "applied": 0},
    }
    assert body["by_source"] == {"getonboard": 2, "linkedin": 0, "linkedin_post": 2}
    assert body["latest_run"] is None and body["latest_linkedin_run"] is None and body["latest_linkedin_post_run"] is None


def test_summary_and_list_agree_per_kind_and_per_status(api, make):
    for status in ("new", "new", "saved", "dismissed"):
        make(status=status)
        post(make, status=status)
    post(make, published_at=timezone.now() - dt.timedelta(days=30))
    body = api.get(f"{BASE}summary/").json()
    for kind in ("job", "post"):
        rows = api.get(BASE, {"kind": kind}).json()["results"]
        assert body["by_kind"][kind] == statuses(rows)


def test_with_a_source_filter_counts_and_list_stay_in_parity(api, make):
    make(); make(status="saved", source="linkedin"); make(source="linkedin", status="dismissed")
    post(make); post(make, status="saved")
    for source in ("linkedin", "linkedin_post", "linkedin,linkedin_post", "getonboard"):
        rows = api.get(BASE, {"source": source}).json()["results"]
        body = api.get(f"{BASE}summary/", {"source": source}).json()
        assert body["counts"] == statuses(rows), source
        assert sum(sum(v.values()) for v in body["by_kind"].values()) == len(rows)
        # the distribution by source ignores the source filter itself
        assert body["by_source"] == {"getonboard": 1, "linkedin": 2, "linkedin_post": 2}


def test_latest_linkedin_post_run_has_the_run_shape(api):
    FetchRun.objects.create(source="linkedin_post", finished_at=timezone.now(), ok=True, fetched_count=9, new_count=4)
    body = api.get(f"{BASE}summary/").json()
    assert body["latest_linkedin_post_run"]["source"] == "linkedin_post" and body["latest_linkedin_post_run"]["new_count"] == 4
    assert body["latest_run"] is None and body["latest_linkedin_run"] is None


# --- apply ----------------------------------------------------------------------------------------


def test_applying_a_post_creates_a_draft_with_the_deterministic_notes(api, make, catalog):
    p = post(make, title="Backend Developer @ Acme", company_name="Acme", description="Estamos buscando backend.\n" + "x" * 3000,
             url="https://www.linkedin.com/posts/ana-1")
    response = api.post(f"{BASE}{p.id}/apply/")
    assert response.status_code == 201
    application = JobApplication.objects.get(pk=response.json()["application"])
    assert application.source_id == "linkedin" and application.company.name == "Acme"
    assert application.position_title == "Backend Developer @ Acme" and application.job_url == p.url
    assert application.job_description == p.description and application.status_id == "draft"
    lines = application.notes.split("\n")
    assert lines[0] == "LinkedIn post: https://www.linkedin.com/posts/ana-1"
    assert lines[1] == "Author: Ana - TA at Acme"
    assert lines[2] == "Contact: email ana@acme.com"
    assert lines[3] == "" and lines[4].startswith("Estamos buscando backend.")
    assert len(application.notes.split("\n\n", 1)[1]) == 1500


def test_applying_a_dm_post_without_author_details_and_unknown_company(api, make, catalog):
    p = post(make, author_name="", author_headline="", contact_channel="dm", contact_value="", description="Hola")
    application = JobApplication.objects.get(pk=api.post(f"{BASE}{p.id}/apply/").json()["application"])
    assert application.company.name == "Unknown company"
    assert application.notes == f"LinkedIn post: {p.url}\nContact: dm\n\nHola"


def test_applying_a_job_is_unchanged(api, make, catalog):
    j = make(source="linkedin", company_name="Acme")
    application = JobApplication.objects.get(pk=api.post(f"{BASE}{j.id}/apply/").json()["application"])
    assert application.source_id == "linkedin" and application.notes == ""


# --- analyze --------------------------------------------------------------------------------------


def test_analyze_reads_an_unread_post_first(api, make, monkeypatch):
    p = post(make)
    seen = []
    monkeypatch.setattr(post_analysis, "enrich", lambda o: seen.append(o.pk))
    monkeypatch.setattr(analysis, "analyze", lambda o, now=None: o)
    assert api.post(f"{BASE}{p.id}/analyze/").status_code == 200
    assert seen == [p.id]


def test_analyze_does_not_read_a_job_as_a_post(api, make, monkeypatch):
    j = make()
    monkeypatch.setattr(post_analysis, "enrich", lambda o: pytest.fail("a job is not a post"))
    monkeypatch.setattr(analysis, "analyze", lambda o, now=None: o)
    assert api.post(f"{BASE}{j.id}/analyze/").status_code == 200


# --- preferences ----------------------------------------------------------------------------------


def test_post_queries_are_readable_and_writable(api):
    assert api.get(f"{BASE}preferences/").json()["post_queries"] == []
    body = api.patch(f"{BASE}preferences/", {"post_queries": [' "buscamos" python ', '"buscamos" python', "vacante AND ai"]}, format="json")
    assert body.status_code == 200 and body.json()["post_queries"] == ['"buscamos" python', "vacante AND ai"]
    assert SearchPreferences.load().post_queries == ['"buscamos" python', "vacante AND ai"]


@pytest.mark.parametrize(
    "value", ["text", [1, 2], ["x" * 501], [f"q{i}" for i in range(11)], [None], {"a": 1}],
)
def test_invalid_post_queries_are_rejected(api, value):
    assert api.patch(f"{BASE}preferences/", {"post_queries": value}, format="json").status_code == 400


def test_post_queries_edge_limits_are_accepted(api):
    ok = api.patch(f"{BASE}preferences/", {"post_queries": ["x" * 500] + [f"q{i}" for i in range(9)]}, format="json")
    assert ok.status_code == 200 and len(ok.json()["post_queries"]) == 10


# --- "Search now": choose the sources ----------------------------------------------------------------


@pytest.fixture
def world(monkeypatch, settings):
    settings.APIFY_POSTS_ENABLED = True
    monkeypatch.setenv("APIFY_TOKEN", TOKEN)
    prefs = SearchPreferences.load()
    prefs.keywords = ["python"]
    prefs.save()
    state = {"gob": 0, "jobs": [], "posts": []}

    def fetch_page(q, n, remote=None, **kw):
        state["gob"] += 1
        return page([job("a")])

    def jobs(actor_input, token, timeout_seconds, max_items, clock=None):
        state["jobs"].append(timeout_seconds)
        return []

    def posts(actor_input, token, timeout_seconds, max_items, max_charge_usd=None, clock=None):
        state["posts"].append(timeout_seconds)
        return []

    monkeypatch.setattr(getonboard, "fetch_page", fetch_page)
    monkeypatch.setattr(apify, "run_actor", jobs)
    monkeypatch.setattr(apify_posts, "run", posts)
    monkeypatch.setattr(analysis, "make_client", lambda **kwargs: object())  # the AI preflight finds a client
    return state


def outcomes(body):
    return {o["source"]: o for o in body["sources"]}


def test_default_runs_all_three_and_reports_each(api, world):
    body = api.post(f"{BASE}run/").json()
    assert body["ok"] is True and body["trigger"] == "manual" and body["source"] == "getonboard"  # unchanged top level
    assert [o["source"] for o in body["sources"]] == ["getonboard", "linkedin", "linkedin_post"]
    assert all(o["status"] == "ran" and o["reason"] is None for o in body["sources"])
    assert outcomes(body)["getonboard"]["new_count"] == 1
    assert world["gob"] == 1 and len(world["jobs"]) == 1 and len(world["posts"]) == 1


def test_an_empty_or_missing_body_means_all(api, world):
    assert len(api.post(f"{BASE}run/", {}, format="json").json()["sources"]) == 3


def test_only_the_selected_sources_run(api, world):
    body = api.post(f"{BASE}run/", {"sources": ["linkedin_post"]}, format="json").json()
    assert [o["source"] for o in body["sources"]] == ["linkedin_post"]
    assert world["gob"] == 0 and world["jobs"] == [] and len(world["posts"]) == 1
    assert not FetchRun.objects.filter(source__in=["getonboard", "linkedin"]).exists()


def test_getonboard_alone_never_touches_apify(api, world, monkeypatch):
    monkeypatch.setattr(apify, "_http", lambda *a, **k: pytest.fail("no Apify call expected"))
    monkeypatch.setattr(apify, "run_actor", lambda *a, **k: pytest.fail("no Apify call expected"))
    monkeypatch.setattr(apify_posts, "run", lambda *a, **k: pytest.fail("no Apify call expected"))
    body = api.post(f"{BASE}run/", {"sources": ["getonboard"]}, format="json").json()
    assert [o["source"] for o in body["sources"]] == ["getonboard"] and body["ok"] is True


def test_when_getonboard_is_not_selected_the_top_level_is_its_latest_stored_run(api, world):
    FetchRun.objects.create(source="getonboard", ok=True, finished_at=timezone.now(), new_count=7)
    body = api.post(f"{BASE}run/", {"sources": ["linkedin"]}, format="json").json()
    assert body["new_count"] == 7 and body["source"] == "getonboard" and [o["source"] for o in body["sources"]] == ["linkedin"]


@pytest.mark.parametrize(
    "value", [[], "linkedin", ["nope"], ["linkedin", "linkedin"], ["linkedin", 5], None, {"a": 1}, [None]],
)
def test_invalid_sources_are_a_400_under_sources(api, world, value):
    response = api.post(f"{BASE}run/", {"sources": value}, format="json")
    assert response.status_code == 400 and "sources" in response.json()
    assert world["gob"] == 0 and world["jobs"] == [] and world["posts"] == []


def test_no_token_is_reported_as_skipped_no_token(api, world, monkeypatch):
    monkeypatch.delenv("APIFY_TOKEN")
    body = api.post(f"{BASE}run/").json()
    o = outcomes(body)
    assert o["getonboard"]["status"] == "ran"
    for key in ("linkedin", "linkedin_post"):
        assert o[key]["status"] == "skipped" and o[key]["reason"] == "no_token" and o[key]["fetched_count"] == 0


def test_the_cooldown_is_reported_with_the_seconds_left(api, world, settings):
    settings.APIFY_MANUAL_COOLDOWN_MINUTES = 60
    FetchRun.objects.create(source="linkedin_post", ok=True, finished_at=timezone.now(), started_at=timezone.now() - dt.timedelta(minutes=45))
    body = api.post(f"{BASE}run/", {"sources": ["linkedin", "linkedin_post"]}, format="json").json()
    o = outcomes(body)
    assert o["linkedin"]["status"] == "ran"
    assert o["linkedin_post"]["status"] == "skipped" and o["linkedin_post"]["reason"] == "cooldown"
    assert 14 * 60 <= o["linkedin_post"]["retry_after_seconds"] <= 15 * 60 + 2
    assert "retry_after_seconds" not in o["linkedin"] and world["posts"] == []


def test_a_budget_stop_is_reported(api, world, settings):
    settings.APIFY_POSTS_MAX_ITEMS_PER_MONTH = 5
    FetchRun.objects.create(source="linkedin_post", ok=True, finished_at=timezone.now(), fetched_count=5, billed_items=5, started_at=timezone.now() - dt.timedelta(minutes=1))
    o = outcomes(api.post(f"{BASE}run/", {"sources": ["linkedin_post"]}, format="json").json())
    assert o["linkedin_post"]["status"] == "skipped" and o["linkedin_post"]["reason"] == "budget"


def test_a_failed_source_is_reported_failed_with_an_error_reason(api, world, monkeypatch):
    def boom(*a, **k):
        raise apify.ApifyError("HTTP 500")

    monkeypatch.setattr(apify_posts, "run", boom)
    o = outcomes(api.post(f"{BASE}run/").json())
    assert o["linkedin_post"]["status"] == "failed" and o["linkedin_post"]["reason"] == "error"
    assert o["getonboard"]["status"] == "ran" and o["linkedin"]["status"] == "ran"


def test_a_source_that_fetched_before_failing_is_partial(api, world, monkeypatch):
    FetchRun.objects.all().delete()
    run = FetchRun(source="linkedin", ok=False, error_code="time_budget", fetched_count=5, new_count=2)
    assert service._outcome("linkedin", run, {}) == {
        "source": "linkedin", "status": "partial", "reason": "time", "fetched_count": 5, "new_count": 2,
    }
    run.error_code = "source_error"
    assert service._outcome("linkedin", run, {})["reason"] == "error"


def test_the_time_ceiling_is_shared_only_among_the_selected_sources(api, world, settings, monkeypatch):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 240
    settings.APIFY_KEYWORD_TIMEOUT_SECONDS = 300
    # Three sources: Get on Board used 100 s, so a source gets 270 - 100 - 90 = 80 s.
    clock = {"t": 0.0}

    def slow_page(q, n, remote=None, **kw):
        clock["t"] += 100
        return page([job("a")])

    monkeypatch.setattr(getonboard, "fetch_page", slow_page)
    service.search(service.FetchRun.Trigger.MANUAL, clock=lambda: clock["t"])
    assert world["jobs"] == [80]
    world["jobs"].clear()
    clock["t"] = 0.0
    FetchRun.objects.all().delete()
    # Only jobs selected: nothing was used before it, so it gets the whole 270 - 90 = 180 s.
    service.search(service.FetchRun.Trigger.MANUAL, clock=lambda: clock["t"], sources=["linkedin"])
    assert world["jobs"] == [180]


def test_one_selected_source_with_under_thirty_seconds_left_is_skipped_for_time(api, world, settings):
    settings.APIFY_RUN_TIMEOUT_SECONDS = 20  # below the 30 s minimum on its own
    o = outcomes(api.post(f"{BASE}run/", {"sources": ["linkedin"]}, format="json").json())
    assert o["linkedin"]["status"] == "skipped" and o["linkedin"]["reason"] == "time"


def test_getonboard_in_progress_is_still_a_conflict(api, world):
    FetchRun.objects.create(source="getonboard")
    assert api.post(f"{BASE}run/").status_code == 409
    assert api.post(f"{BASE}run/", {"sources": ["linkedin"]}, format="json").status_code == 200


def test_an_apify_run_already_open_is_reported_in_progress(api, world):
    FetchRun.objects.create(source="linkedin_post")
    o = outcomes(api.post(f"{BASE}run/", {"sources": ["linkedin_post"]}, format="json").json())
    assert o["linkedin_post"]["status"] == "skipped" and o["linkedin_post"]["reason"] == "in_progress"


# --- posts waiting for their extraction ---------------------------------------------------------------


def test_the_summary_counts_the_visible_new_posts_still_waiting_for_analysis(api, make):
    post(make)
    post(make)
    post(make, extracted_at=timezone.now())  # read already
    post(make, status="dismissed")
    post(make, status="saved")
    post(make, published_at=timezone.now() - dt.timedelta(days=30))  # hidden by the window
    make()  # a job
    body = api.get(f"{BASE}summary/").json()
    assert body["posts_pending_analysis"] == 2
    # A sibling of latest_linkedin_post_run, so it ignores the inbox's source filter.
    assert api.get(f"{BASE}summary/", {"source": "getonboard"}).json()["posts_pending_analysis"] == 2


def test_the_summary_reports_zero_pending_posts_when_there_are_none(api, make):
    make()
    assert api.get(f"{BASE}summary/").json()["posts_pending_analysis"] == 0


def test_the_stale_runs_are_closed_once_per_summary_request(api, monkeypatch):
    calls = []
    monkeypatch.setattr(service, "close_stale_runs", lambda now=None: calls.append(now) or 0)
    api.get(f"{BASE}summary/")
    assert len(calls) == 1
    calls.clear()
    api.get(f"{BASE}runs/latest/")
    assert len(calls) == 1


def test_a_stale_run_is_still_closed_before_the_summary_reports_it(api):
    old = timezone.now() - dt.timedelta(minutes=service.RUN_STALE_MINUTES + 5)
    FetchRun.objects.create(source="linkedin_post", started_at=old)
    body = api.get(f"{BASE}summary/").json()
    assert body["latest_linkedin_post_run"]["error_code"] == "stale" and body["latest_linkedin_post_run"]["finished_at"]


def test_analyze_reads_a_post_by_extracted_at_not_by_its_summary(api, make, monkeypatch):
    seen = []

    def extract(opportunity, now=None):
        seen.append(opportunity.pk)
        raise analysis.AnalysisFailed("stop", "stop here")

    monkeypatch.setattr(post_analysis, "extract", extract)
    monkeypatch.setattr(analysis, "analyze", lambda o, now=None: o)
    with_summary_only = post(make, ai_summary="fit analysis of an unread post")
    read_but_empty = post(make, extracted_at=timezone.now())
    api.post(f"{BASE}{with_summary_only.id}/analyze/")
    api.post(f"{BASE}{read_but_empty.id}/analyze/")
    assert seen == [with_summary_only.id]


# --- "Search now" bodies ---------------------------------------------------------------------------------


@pytest.mark.parametrize("body", [["linkedin"], "linkedin", 5, [], [{"sources": ["linkedin"]}]])
def test_a_json_body_that_is_not_an_object_is_a_400_under_body(api, world, body):
    response = api.post(f"{BASE}run/", body, format="json")
    assert response.status_code == 400 and "body" in response.json()
    assert world["gob"] == 0 and world["jobs"] == [] and world["posts"] == []


def test_the_new_skip_reasons_are_reported(api, world, monkeypatch):
    prefs = SearchPreferences.load()
    prefs.post_queries = ["x" * 600]
    prefs.save()
    o = outcomes(api.post(f"{BASE}run/", {"sources": ["linkedin_post"]}, format="json").json())
    assert o["linkedin_post"]["status"] == "skipped" and o["linkedin_post"]["reason"] == "no_queries"
    prefs.post_queries = []
    prefs.save()

    def unavailable(**kwargs):
        raise analysis.AnalysisUnavailable("Set ANTHROPIC_API_KEY to enable the assistant.")

    monkeypatch.setattr(analysis, "make_client", unavailable)
    o = outcomes(api.post(f"{BASE}run/", {"sources": ["linkedin_post"]}, format="json").json())
    assert o["linkedin_post"]["status"] == "skipped" and o["linkedin_post"]["reason"] == "no_ai"
    assert world["posts"] == []
