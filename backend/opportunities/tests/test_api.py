"""/api/opportunities/: inbox list and actions, preferences, runs and analysis."""

import datetime as dt
from decimal import Decimal

import pytest
from django.utils import timezone

from opportunities import analysis, getonboard, service
from opportunities.models import FetchRun, Opportunity, SearchPreferences
from opportunities.tests.fixtures import job, page
from tracker.models import ApplicationSource, Company, JobApplication

pytestmark = pytest.mark.django_db

BASE = "/api/opportunities/"


@pytest.fixture
def make_opportunity():
    counter = {"n": 0}

    def _make(**kwargs):
        counter["n"] += 1
        n = counter["n"]
        defaults = {
            "source": "getonboard", "external_id": f"job-{n}", "url": f"https://www.getonbrd.com/jobs/job-{n}",
            "title": f"Developer {n}", "company_name": "Acme", "description": "Python y Django.",
            "salary_min": Decimal("3000"), "salary_max": Decimal("4000"), "salary_currency": "USD",
            "salary_period": "monthly", "work_mode": "remote", "location": "", "seniority": "senior",
            "tags": ["Python"], "score": 50, "reasons": [{"code": "remote", "params": {}}],
            "published_at": timezone.now() - dt.timedelta(hours=n),
        }
        return Opportunity.objects.create(**{**defaults, **kwargs})

    return _make


# --- List and detail ----------------------------------------------------------


def test_list_filters_by_status_and_sorts_by_score(api, make_opportunity):
    low = make_opportunity(score=40)
    high = make_opportunity(score=90)
    make_opportunity(status=Opportunity.Status.DISMISSED, score=99)
    body = api.get(BASE, {"status": "new"}).json()
    assert body["count"] == 2
    assert [o["id"] for o in body["results"]] == [high.id, low.id]
    row = body["results"][0]
    assert row["salary_min"] == "3000.00" and row["salary_currency"] == "USD" and row["salary_period"] == "monthly"
    assert row["reasons"] == [{"code": "remote", "params": {}}]
    assert row["application"] is None and row["ai_score"] is None


def test_list_sorts_by_date_and_filters_by_score_and_mode(api, make_opportunity):
    older = make_opportunity(score=90)
    newer = make_opportunity(score=80, published_at=timezone.now())
    make_opportunity(score=10)
    make_opportunity(score=95, work_mode="onsite")
    body = api.get(BASE, {"ordering": "-published_at", "min_score": 50, "work_mode": "remote"}).json()
    assert [o["id"] for o in body["results"]] == [newer.id, older.id]


def test_detail(api, make_opportunity):
    o = make_opportunity()
    assert api.get(f"{BASE}{o.id}/").json()["title"] == o.title


def test_summary_counts_each_status_and_shows_the_last_run(api, make_opportunity):
    make_opportunity()
    make_opportunity()
    make_opportunity(status=Opportunity.Status.SAVED)
    FetchRun.objects.create(finished_at=timezone.now(), ok=True, new_count=2)
    body = api.get(f"{BASE}summary/").json()
    assert body["counts"] == {"new": 2, "saved": 1, "dismissed": 0, "applied": 0}
    assert body["latest_run"]["new_count"] == 2 and body["latest_run"]["ok"] is True
    assert body["ai"]["model"] == "claude-haiku-5-5"
    assert body["ai"]["daily_cap_usd"] == 0.5 and body["ai"]["spent_today_usd"] == 0.0
    # The UI colors scores with the same thresholds the bell uses.
    assert body["score_thresholds"] == {"high": service.HIGH_SCORE, "medium": service.MEDIUM_SCORE} == {"high": 70, "medium": 40}


def test_the_summary_never_shows_an_abandoned_run_as_running(api):
    FetchRun.objects.create()
    FetchRun.objects.update(started_at=timezone.now() - dt.timedelta(minutes=service.RUN_STALE_MINUTES + 1))
    run = api.get(f"{BASE}summary/").json()["latest_run"]
    assert run["finished_at"] is not None and run["error_code"] == "stale" and run["ok"] is False
    assert api.get(f"{BASE}runs/latest/").json()["run"]["error_code"] == "stale"


def test_latest_run(api):
    assert api.get(f"{BASE}runs/latest/").json() == {"run": None}
    FetchRun.objects.create(error_code="source_error", error="python: HTTP 429", finished_at=timezone.now())
    run = api.get(f"{BASE}runs/latest/").json()["run"]
    assert run["error_code"] == "source_error" and run["error"] == "python: HTTP 429"
    assert run["retry_at"] is None


# --- Actions ----------------------------------------------------------------


def test_save_dismiss_and_restore(api, make_opportunity):
    o = make_opportunity()
    assert api.post(f"{BASE}{o.id}/save/").json()["status"] == "saved"
    body = api.post(f"{BASE}{o.id}/dismiss/", {"category": "english", "note": " Pide inglés C2 "}, format="json").json()
    assert (body["status"], body["dismiss_category"], body["dismiss_reason"]) == ("dismissed", "english", "Pide inglés C2")
    assert Opportunity.objects.get(pk=o.id).dismissed_at is not None
    body = api.post(f"{BASE}{o.id}/restore/").json()
    assert (body["status"], body["dismiss_category"], body["dismiss_reason"]) == ("new", "", "")
    assert Opportunity.objects.get(pk=o.id).dismissed_at is None


def test_dismiss_with_a_category_and_no_note(api, make_opportunity):
    o = make_opportunity()
    body = api.post(f"{BASE}{o.id}/dismiss/", {"category": "location"}, format="json").json()
    assert (body["status"], body["dismiss_category"], body["dismiss_reason"]) == ("dismissed", "location", "")


@pytest.mark.parametrize("payload", [{}, {"note": "algo"}, {"category": ""}, {"category": "bogus"}, {"category": 3}])
def test_a_dismiss_needs_a_known_category(api, make_opportunity, payload):
    o = make_opportunity()
    response = api.post(f"{BASE}{o.id}/dismiss/", payload, format="json")
    assert response.status_code == 400 and "category" in response.json()
    assert Opportunity.objects.get(pk=o.id).status == "new"


def test_saving_or_applying_a_dismissed_row_clears_its_category(api, make_opportunity, catalog):
    o = make_opportunity()
    api.post(f"{BASE}{o.id}/dismiss/", {"category": "salary"}, format="json")
    body = api.post(f"{BASE}{o.id}/save/").json()
    assert (body["status"], body["dismiss_category"], body["dismiss_reason"]) == ("saved", "", "")
    api.post(f"{BASE}{o.id}/dismiss/", {"category": "salary", "note": "poco"}, format="json")
    api.post(f"{BASE}{o.id}/restore/")
    api.post(f"{BASE}{o.id}/dismiss/", {"category": "stack"}, format="json")
    assert api.post(f"{BASE}{o.id}/apply/").status_code == 201
    row = Opportunity.objects.get(pk=o.id)
    assert (row.status, row.dismiss_category, row.dismiss_reason, row.dismissed_at) == ("applied", "", "", None)


def test_the_failed_filters_are_exposed_and_cleared_on_restore(api, make_opportunity):
    failure = {"filter": "work_mode", "expected": ["remote"], "found": "onsite"}
    o = make_opportunity(
        status="dismissed", dismiss_reason="filtered_after_analysis", dismiss_category="work_mode", dismiss_filters=[failure]
    )
    assert api.get(f"{BASE}{o.id}/").json()["dismiss_filters"] == [failure]
    assert make_opportunity()  # a row that was never dismissed has none
    assert api.get(BASE, {"status": "new"}).json()["results"][0]["dismiss_filters"] == []
    body = api.post(f"{BASE}{o.id}/restore/").json()
    assert (body["status"], body["dismiss_category"], body["dismiss_filters"]) == ("new", "", [])


def test_invalid_transitions_are_conflicts(api, make_opportunity):
    o = make_opportunity()
    assert api.post(f"{BASE}{o.id}/restore/").status_code == 409
    api.post(f"{BASE}{o.id}/apply/")
    assert api.post(f"{BASE}{o.id}/dismiss/", {"category": "other"}, format="json").status_code == 409
    assert api.post(f"{BASE}{o.id}/apply/").status_code == 409


def test_a_long_dismiss_note_is_rejected(api, make_opportunity):
    o = make_opportunity()
    assert api.post(f"{BASE}{o.id}/dismiss/", {"category": "other", "note": "x" * 301}, format="json").status_code == 400


def test_apply_creates_a_prefilled_draft_application(api, make_opportunity, catalog, make_company):
    make_company(name="ACME")
    o = make_opportunity(location="Argentina", description="Línea 1\nLínea 2")
    response = api.post(f"{BASE}{o.id}/apply/")
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "applied"
    application = JobApplication.objects.get(pk=body["application"])
    assert application.company.name == "ACME"  # existing company, matched ignoring case
    assert application.position_title == o.title and application.job_url == o.url
    assert application.status_id == "draft" and application.applied_at is None
    assert application.source_id == "getonboard"
    assert ApplicationSource.objects.get(key="getonboard").label == "Get on Board"
    assert (application.salary_min, application.salary_max) == (Decimal("3000"), Decimal("4000"))
    assert (application.salary_currency, application.salary_period) == ("USD", "monthly")
    assert (application.work_mode, application.location, application.seniority) == ("remote", "Argentina", "senior")
    assert application.job_description == "Línea 1\nLínea 2"


def test_apply_says_when_it_created_the_application(api, make_opportunity, catalog):
    o = make_opportunity()
    body = api.post(f"{BASE}{o.id}/apply/").json()
    assert body["already_tracked"] is False


def test_apply_links_an_application_already_tracking_the_posting(api, make_opportunity, catalog, make_application):
    o = make_opportunity(url="https://www.getonbrd.com/jobs/job-x")
    existing = make_application(job_url="https://WWW.getonbrd.com/jobs/job-x/?utm_source=linkedin")
    response = api.post(f"{BASE}{o.id}/apply/")
    assert response.status_code == 200
    body = response.json()
    assert (body["status"], body["application"], body["already_tracked"]) == ("applied", existing.id, True)
    assert JobApplication.objects.count() == 1


def test_an_applied_opportunity_whose_application_was_deleted_can_be_restored(api, make_opportunity, catalog):
    o = make_opportunity()
    application_id = api.post(f"{BASE}{o.id}/apply/").json()["application"]
    # While the application exists, restore is not allowed.
    assert api.post(f"{BASE}{o.id}/restore/").status_code == 409
    JobApplication.objects.filter(pk=application_id).delete()
    body = api.post(f"{BASE}{o.id}/restore/").json()
    assert (body["status"], body["application"]) == ("new", None)


def test_an_applied_opportunity_whose_application_was_deleted_can_be_applied_again(api, make_opportunity, catalog):
    o = make_opportunity()
    first = api.post(f"{BASE}{o.id}/apply/").json()["application"]
    JobApplication.objects.filter(pk=first).delete()
    response = api.post(f"{BASE}{o.id}/apply/")
    assert response.status_code == 201
    second = response.json()["application"]
    assert second is not None and second != first and JobApplication.objects.get().pk == second


def test_apply_creates_the_company_when_missing(api, make_opportunity, catalog):
    o = make_opportunity(company_name="Initech")
    application_id = api.post(f"{BASE}{o.id}/apply/").json()["application"]
    assert JobApplication.objects.get(pk=application_id).company.name == "Initech"


# --- Preferences ------------------------------------------------------------


def test_preferences_round_trip(api):
    body = api.get(f"{BASE}preferences/").json()
    assert body["keywords"] == [] and body["enabled"] is True
    assert "latam" in body["geography_options"] and "argentina" in body["geography_options"]
    payload = {
        "keywords": ["python", " Django ", "python", ""],
        "work_modes": ["remote"],
        "countries": ["argentina", "latam"],
        "min_salary_usd": 2500,
        "seniorities": ["senior", "semi_senior"],
        "enabled": False,
    }
    body = api.put(f"{BASE}preferences/", payload, format="json").json()
    assert body["keywords"] == ["python", "Django"]
    prefs = SearchPreferences.load()
    assert prefs.countries == ["argentina", "latam"] and prefs.min_salary_usd == 2500 and not prefs.enabled


@pytest.mark.parametrize(
    "payload",
    [
        {"work_modes": ["anywhere"]},
        {"countries": ["atlantis"]},
        {"seniorities": ["guru"]},
        {"min_salary_usd": -1},
        {"keywords": ["x" * 61]},
        {"keywords": [f"k{n}" for n in range(21)]},
        {"keywords": "python"},
    ],
)
def test_invalid_preferences(api, payload):
    assert api.put(f"{BASE}preferences/", payload, format="json").status_code == 400


# --- Run ----------------------------------------------------------------------


def test_run_now_returns_the_run(api, monkeypatch):
    prefs = SearchPreferences.load()
    prefs.keywords = ["python"]
    prefs.save()
    monkeypatch.setattr(getonboard, "fetch_page", lambda q, n, remote=None, **kw: page([job("a")]))
    body = api.post(f"{BASE}run/").json()
    assert body["ok"] is True and body["new_count"] == 1 and body["trigger"] == "manual"


def test_run_now_while_running_is_a_conflict(api):
    FetchRun.objects.create()
    assert api.post(f"{BASE}run/").status_code == 409


# --- Analysis -----------------------------------------------------------------


def test_analyze_returns_the_analysis(api, make_opportunity, monkeypatch):
    o = make_opportunity()

    def fake(opportunity, now=None):
        Opportunity.objects.filter(pk=opportunity.pk).update(
            ai_score=70, ai_summary="Bien.", ai_strengths=["a"], ai_gaps=["b"], ai_cost_usd=Decimal("0.0002"),
            ai_analyzed_at=timezone.now(),
        )
        opportunity.refresh_from_db()
        return opportunity

    monkeypatch.setattr(analysis, "analyze", fake)
    body = api.post(f"{BASE}{o.id}/analyze/").json()
    assert (body["ai_score"], body["ai_summary"], body["ai_cost_usd"]) == (70, "Bien.", "0.000200")


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (analysis.DailyCapReached(Decimal("0.5"), Decimal("0.51")), 409, "daily_cap_reached"),
        (analysis.AnalysisInProgress(), 409, "analysis_in_progress"),
        (analysis.AnalysisUnavailable("no key"), 503, "not_configured"),
        (analysis.AnalysisFailed("refused", "declined"), 502, "refused"),
    ],
)
def test_analyze_errors(api, make_opportunity, monkeypatch, error, status, code):
    o = make_opportunity()

    def fail(opportunity, now=None):
        raise error

    monkeypatch.setattr(analysis, "analyze", fail)
    response = api.post(f"{BASE}{o.id}/analyze/")
    assert response.status_code == status
    assert response.json()["code"] == code
    if code == "daily_cap_reached":
        assert response.json()["daily_cap_usd"] == 0.5


def test_service_constants_are_sane():
    assert 0 < service.HIGH_SCORE <= 100


def test_apply_cuts_long_texts_to_the_application_fields(api, make_opportunity, catalog):
    from tracker.models import Company

    o = make_opportunity(title="T" * 300, location="L" * 200, company_name="C" * 200)
    application = JobApplication.objects.get(pk=api.post(f"{BASE}{o.id}/apply/").json()["application"])
    assert len(application.position_title) == JobApplication._meta.get_field("position_title").max_length
    assert len(application.location) == JobApplication._meta.get_field("location").max_length
    assert len(application.company.name) == Company._meta.get_field("name").max_length


# --- Recency window (list and summary) --------------------------------------------


def _old(days=8, **kwargs):
    return {"published_at": timezone.now() - dt.timedelta(days=days), **kwargs}


def test_old_rows_are_hidden_from_the_list_in_every_status_but_not_deleted(api, make_opportunity):
    visible = make_opportunity()
    for status in (Opportunity.Status.NEW, Opportunity.Status.SAVED, Opportunity.Status.DISMISSED):
        make_opportunity(status=status, **_old())
    body = api.get(BASE).json()
    assert [o["id"] for o in body["results"]] == [visible.id]
    assert Opportunity.objects.count() == 4


def test_applied_and_application_linked_rows_stay_visible_however_old(api, make_opportunity):
    applied = make_opportunity(status=Opportunity.Status.APPLIED, **_old(days=90))
    application = JobApplication.objects.create(
        company=Company.objects.create(name="Acme"), position_title="Dev", job_url="https://x.example/1"
    )
    linked = make_opportunity(status=Opportunity.Status.SAVED, application=application, **_old(days=90))
    hidden = make_opportunity(**_old(days=90))
    ids = {o["id"] for o in api.get(BASE).json()["results"]}
    assert ids == {applied.id, linked.id} and hidden.id not in ids


def test_a_missing_published_at_falls_back_to_fetched_at(api, make_opportunity):
    recent = make_opportunity(published_at=None)
    stale = make_opportunity(published_at=None, fetched_at=timezone.now() - dt.timedelta(days=8))
    ids = {o["id"] for o in api.get(BASE).json()["results"]}
    assert ids == {recent.id} and stale.id not in ids


def test_the_effective_date_is_published_at_even_when_fetched_at_is_recent(api, make_opportunity):
    make_opportunity(fetched_at=timezone.now(), **_old())
    assert api.get(BASE).json()["count"] == 0


def test_the_visibility_boundary_is_inclusive():
    now = timezone.now()
    edge = Opportunity.objects.create(
        source="getonboard", external_id="edge", url="https://x.example/e", title="Edge",
        published_at=now - dt.timedelta(days=7),
    )
    past = Opportunity.objects.create(
        source="getonboard", external_id="past", url="https://x.example/p", title="Past",
        published_at=now - dt.timedelta(days=7, seconds=1),
    )
    visible = set(Opportunity.objects.visible(now).values_list("pk", flat=True))
    assert edge.pk in visible and past.pk not in visible


def test_summary_counts_exclude_hidden_rows_and_match_the_list(api, make_opportunity):
    make_opportunity()
    make_opportunity(status=Opportunity.Status.SAVED)
    make_opportunity(**_old())
    make_opportunity(status=Opportunity.Status.SAVED, **_old())
    make_opportunity(status=Opportunity.Status.DISMISSED, **_old())
    make_opportunity(status=Opportunity.Status.APPLIED, **_old(days=60))
    application = JobApplication.objects.create(
        company=Company.objects.create(name="Acme"), position_title="Dev", job_url="https://x.example/2"
    )
    make_opportunity(status=Opportunity.Status.SAVED, application=application, **_old(days=60))
    make_opportunity(status=Opportunity.Status.DISMISSED, application=application, **_old(days=60))
    counts = api.get(f"{BASE}summary/").json()["counts"]
    assert counts == {"new": 1, "saved": 2, "dismissed": 1, "applied": 1}
    for status, n in counts.items():
        assert api.get(BASE, {"status": status}).json()["count"] == n


def test_actions_and_detail_still_work_on_a_hidden_row(api, make_opportunity):
    row = make_opportunity(**_old())
    assert api.get(f"{BASE}{row.id}/").status_code == 200
    assert api.post(f"{BASE}{row.id}/save/").status_code == 200


def test_summary_keeps_linkedin_runs_apart_from_the_getonboard_one(api):
    FetchRun.objects.create(source="getonboard", ok=True, finished_at=timezone.now(), new_count=1)
    FetchRun.objects.create(source="linkedin", ok=False, error_code="source_error", finished_at=timezone.now())
    body = api.get(f"{BASE}summary/").json()
    assert body["latest_run"]["source"] == "getonboard" and body["latest_run"]["ok"] is True
    assert body["latest_linkedin_run"]["source"] == "linkedin" and body["latest_linkedin_run"]["ok"] is False
    assert api.get(f"{BASE}runs/latest/").json()["run"]["source"] == "getonboard"


def test_linkedin_opportunities_are_listed_and_serialized(api, make_opportunity):
    row = make_opportunity(source="linkedin", external_id="42", url="https://www.linkedin.com/jobs/view/42")
    data = api.get(f"{BASE}{row.id}/").json()
    assert data["source"] == "linkedin"


def test_applying_to_a_linkedin_posting_uses_the_linkedin_source(api, make_opportunity, catalog):
    o = make_opportunity(source="linkedin", url="https://www.linkedin.com/jobs/view/7", external_id="7")
    body = api.post(f"{BASE}{o.id}/apply/").json()
    assert JobApplication.objects.get(pk=body["application"]).source_id == "linkedin"
