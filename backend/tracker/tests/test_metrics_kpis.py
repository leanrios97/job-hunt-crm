"""Conversion KPIs added on top of the funnel: time to response, mature cohort, event-based
responses, step-to-step rates, period-over-period deltas and the extra group_by fields."""

import datetime as dt

import pytest
from django.utils import timezone

from resume.models import CVVariant
from tracker.models import ApplicationEvent, Company

pytestmark = pytest.mark.django_db

URL = "/api/metrics/conversion/"
LOCAL_TODAY = dt.date(2026, 10, 27)
FROZEN_UTC = dt.datetime(2026, 10, 28, 0, 30, tzinfo=dt.timezone.utc)


def days_ago(n):
    return LOCAL_TODAY - dt.timedelta(days=n)


@pytest.fixture
def frozen(monkeypatch, settings):
    settings.TIME_ZONE = "America/Argentina/Cordoba"
    monkeypatch.setattr(timezone, "now", lambda: FROZEN_UTC)


@pytest.fixture
def app(make_application):
    def _make(**kwargs):
        kwargs.setdefault("applied_at", LOCAL_TODAY)
        kwargs.setdefault("source", "linkedin")
        kwargs.setdefault("stage_reached", "none")
        return make_application(**kwargs)

    return _make


@pytest.fixture
def event():
    def _make(application, event_type, date):
        return ApplicationEvent.objects.create(
            application=application, event_type=event_type, date=date
        )

    return _make


def get(api, **params):
    response = api.get(URL, params)
    assert response.status_code == 200, response.content
    return response.json()


def group(body, key):
    return next(g for g in body["groups"] if g["key"] == key)


# --- 1. Time to first response ----------------------------------------------


def test_time_to_response_uses_the_first_response_type_event(frozen, api, app, event):
    a = app(applied_at=days_ago(10))
    event(a, "response_received", days_ago(8))  # 2 days
    b = app(applied_at=days_ago(10))
    event(b, "rejection", days_ago(1))
    event(b, "interview", days_ago(4))  # first response is the interview: 6 days
    c = app(applied_at=days_ago(10))
    event(c, "note", days_ago(9))  # not a response
    event(c, "email", days_ago(9))
    app(applied_at=days_ago(10))  # no events

    body = get(api)
    expected = {"median_days": 4.0, "mean_days": 4.0, "sample_size": 2}
    assert group(body, "linkedin")["time_to_response"] == expected
    assert body["overall"]["time_to_response"] == expected


def test_time_to_response_median_differs_from_mean(frozen, api, app, event):
    for offset in (1, 2, 9):
        event(app(applied_at=days_ago(20)), "offer", days_ago(20 - offset))
    ttr = get(api)["overall"]["time_to_response"]
    assert ttr == {"median_days": 2.0, "mean_days": 4.0, "sample_size": 3}


def test_time_to_response_is_null_without_data(frozen, api, app):
    app()
    body = get(api)
    empty = {"median_days": None, "mean_days": None, "sample_size": 0}
    assert body["overall"]["time_to_response"] == empty
    assert group(body, "linkedin")["time_to_response"] == empty


def test_time_to_response_never_goes_negative(frozen, api, app, event):
    event(app(applied_at=days_ago(3)), "response_received", days_ago(5))
    ttr = get(api)["overall"]["time_to_response"]
    assert (ttr["median_days"], ttr["sample_size"]) == (0.0, 1)


def test_time_to_response_ignores_drafts(frozen, api, app, event):
    event(app(status="draft", applied_at=days_ago(5)), "response_received", days_ago(1))
    assert get(api)["overall"]["time_to_response"]["sample_size"] == 0


# --- 2. Mature cohort --------------------------------------------------------


def test_min_age_days_defaults_to_the_current_behaviour(frozen, api, app):
    app(applied_at=LOCAL_TODAY)
    app(applied_at=days_ago(30))
    body = get(api)
    assert body["min_age_days"] == 0
    assert body["population_total"] == 2
    assert body["matured_total"] == 2
    assert body["overall"]["total"] == 2


def test_min_age_days_keeps_only_applications_old_enough(frozen, api, app):
    app(applied_at=LOCAL_TODAY, stage_reached="hr_interview")
    app(applied_at=days_ago(4), stage_reached="hr_interview")
    app(applied_at=days_ago(5))  # exactly N days old: matured
    app(applied_at=days_ago(30), stage_reached="offer")
    body = get(api, min_age_days=5)
    assert body["min_age_days"] == 5
    assert body["population_total"] == 4
    assert body["matured_total"] == 2
    assert body["overall"]["total"] == 2
    assert body["overall"]["rates"]["responded"] == 0.5
    assert group(body, "linkedin")["total"] == 2


def test_min_age_days_can_leave_nothing(frozen, api, app):
    app()
    body = get(api, min_age_days=30)
    assert body["matured_total"] == 0
    assert body["population_total"] == 1
    assert body["overall"]["rates"]["responded"] is None
    assert body["groups"] == []


@pytest.mark.parametrize("value", ["-1", "abc", "1.5", "", "99999", pytest.param("9" * 5000, id="5000-digits")])
def test_min_age_days_rejects_bad_values(api, catalog, value):
    response = api.get(URL, {"min_age_days": value})
    assert response.status_code == 400
    assert "min_age_days" in response.json()


# --- 3. Responded includes response events -----------------------------------


def test_responded_counts_response_events_without_a_stage(frozen, api, app, event):
    with_event = app()
    event(with_event, "response_received", LOCAL_TODAY)
    both = app(stage_reached="hr_interview")
    event(both, "interview", LOCAL_TODAY)  # counted once
    note_only = app()
    event(note_only, "note", LOCAL_TODAY)
    app()
    row = group(get(api), "linkedin")
    assert row["total"] == 4
    assert row["responded"] == 2
    assert row["rates"]["responded"] == 0.5


@pytest.mark.parametrize("event_type", ["response_received", "interview", "offer", "rejection"])
def test_every_response_type_event_counts(frozen, api, app, event, event_type):
    event(app(), event_type, LOCAL_TODAY)
    assert get(api)["overall"]["responded"] == 1


def test_funnel_levels_ignore_events(frozen, api, app, event):
    event(app(), "interview", LOCAL_TODAY)
    overall = get(api)["overall"]
    assert all(level["count"] == 0 for level in overall["funnel"])


def test_queries_do_not_grow_with_applications_events_or_periods(
    frozen, api, app, event, django_assert_max_num_queries
):
    for _ in range(10):
        event(app(source="indeed", stage_reached="hr_interview"), "interview", LOCAL_TODAY)
        app(source="linkedin")
    with django_assert_max_num_queries(8):
        get(api, period="30", min_age_days=1)


# --- 4. Step-to-step funnel rates and hired -----------------------------------


def test_funnel_step_rate_is_relative_to_the_previous_stage(frozen, api, app):
    for key in ("none", "cv_screening", "hr_interview", "hr_interview", "offer"):
        app(stage_reached=key)
    steps = {lvl["key"]: lvl["step_rate"] for lvl in get(api)["overall"]["funnel"]}
    assert steps == {
        "cv_screening": 4 / 5,  # the first level compares against the total
        "hr_interview": 3 / 4,
        "technical_interview": 1 / 3,
        "technical_test": 1.0,
        "final_interview": 1.0,
        "offer": 1.0,
    }


def test_funnel_step_rate_is_null_on_a_zero_denominator(frozen, api, app):
    app(stage_reached="cv_screening")
    app()
    steps = {lvl["key"]: lvl["step_rate"] for lvl in get(api)["overall"]["funnel"]}
    assert steps["cv_screening"] == 0.5
    assert steps["hr_interview"] == 0.0
    assert steps["technical_interview"] is None


def test_funnel_step_rates_are_null_when_empty(frozen, api, catalog):
    funnel = get(api)["overall"]["funnel"]
    assert all(level["step_rate"] is None for level in funnel)


def test_hired_and_its_rates_are_explicit(frozen, api, app):
    app(status="hired", stage_reached="offer")
    app(status="offer", stage_reached="offer")
    app(status="rejected")
    app()
    overall = get(api)["overall"]
    assert overall["hired"] == 1
    assert overall["rates"]["hired"] == 0.25
    assert overall["hired_rate"] == 0.25
    assert overall["offer_to_hired_rate"] == 0.5


def test_offer_to_hired_rate_is_null_without_offers(frozen, api, app):
    app()
    overall = get(api)["overall"]
    assert overall["hired_rate"] == 0.0
    assert overall["offer_to_hired_rate"] is None


def test_small_sample_flag(frozen, api, app):
    for _ in range(9):
        app()
    assert get(api)["overall"]["small_sample"] is True
    app()
    body = get(api)
    assert body["overall"]["small_sample"] is False
    assert group(body, "linkedin")["small_sample"] is False


# --- 5. Period over period ----------------------------------------------------


def test_previous_window_has_equal_length_and_adjacent_boundaries(frozen, api, app):
    # period 30 covers 2026-09-28..2026-10-27; the previous one 2026-08-29..2026-09-27.
    app(applied_at=dt.date(2026, 9, 28))  # current
    app(applied_at=dt.date(2026, 9, 27))  # previous (last day)
    app(applied_at=dt.date(2026, 8, 29))  # previous (first day)
    app(applied_at=dt.date(2026, 8, 28))  # before both
    body = get(api, period="30")
    previous = body["previous"]
    assert (previous["since"], previous["until"]) == ("2026-08-29", "2026-09-27")
    assert body["overall"]["total"] == 1
    assert previous["overall"]["total"] == 2


def test_deltas_are_absolute_and_in_percentage_points(frozen, api, app):
    app(applied_at=days_ago(1), stage_reached="hr_interview")
    app(applied_at=days_ago(2))
    app(applied_at=days_ago(1), status="draft", stage_reached="hr_interview")  # excluded
    for i in range(4):
        app(applied_at=days_ago(40 + i), stage_reached="hr_interview" if i == 0 else "none")
    body = get(api, period="30")
    assert body["overall"]["rates"]["responded"] == 0.5
    assert body["previous"]["overall"]["rates"]["responded"] == 0.25
    responded = body["deltas"]["responded"]
    assert responded["current"] == 0.5
    assert responded["previous"] == 0.25
    assert responded["absolute"] == pytest.approx(0.25)
    assert responded["pct_points"] == pytest.approx(25.0)
    assert set(body["deltas"]) == {"responded", "offers", "hired"}


def test_deltas_are_null_when_a_side_has_no_data(frozen, api, app):
    app(applied_at=days_ago(1))
    body = get(api, period="30")
    assert body["previous"]["overall"]["total"] == 0
    assert body["deltas"]["responded"]["previous"] is None
    assert body["deltas"]["responded"]["absolute"] is None
    assert body["deltas"]["responded"]["pct_points"] is None


@pytest.mark.parametrize("period", ["90", "365"])
def test_previous_window_for_longer_periods(frozen, api, app, period):
    n = int(period)
    app(applied_at=days_ago(n))  # last day of the previous window
    app(applied_at=days_ago(2 * n - 1))  # first day of the previous window
    app(applied_at=days_ago(2 * n))  # before it
    body = get(api, period=period)
    assert body["previous"]["until"] == days_ago(n).isoformat()
    assert body["previous"]["since"] == days_ago(2 * n - 1).isoformat()
    assert body["previous"]["overall"]["total"] == 2


def test_all_period_has_no_previous_window(frozen, api, app):
    app()
    body = get(api, period="all")
    assert body["previous"] is None
    assert body["deltas"] is None


def test_previous_window_honours_the_mature_cohort(frozen, api, app):
    app(applied_at=days_ago(35))
    app(applied_at=days_ago(31))  # previous window but younger than 33 days
    body = get(api, period="30", min_age_days=33)
    assert body["previous"]["overall"]["total"] == 1


# --- 7. Extra group_by fields -------------------------------------------------


def test_groups_by_work_mode_with_an_unspecified_bucket(frozen, api, app):
    app(work_mode="remote", stage_reached="hr_interview")
    app(work_mode="remote")
    app(work_mode="hybrid")
    app(work_mode="")
    body = get(api, group_by="work_mode")
    assert [(g["key"], g["label"], g["total"]) for g in body["groups"]] == [
        ("remote", "Remote", 2),
        ("hybrid", "Hybrid", 1),
        (None, "unspecified", 1),
    ]
    assert body["group_by"] == "work_mode"
    assert body["overall"]["total"] == 4


def test_groups_by_seniority(frozen, api, app):
    app(seniority="senior")
    app(seniority="")
    body = get(api, group_by="seniority")
    assert [(g["key"], g["label"]) for g in body["groups"]] == [
        ("senior", "Senior"),
        (None, "unspecified"),
    ]


def test_groups_by_company_use_the_name_as_label(frozen, api, app):
    acme = Company.objects.create(name="Acme")
    other = Company.objects.create(name="Other")
    app(company=acme, stage_reached="hr_interview")
    app(company=acme)
    app(company=other)
    body = get(api, group_by="company")
    assert [(g["key"], g["label"], g["total"], g["responded"]) for g in body["groups"]] == [
        (acme.id, "Acme", 2, 1),
        (other.id, "Other", 1, 0),
    ]


def test_group_by_cv_variant_keeps_its_null_bucket_unchanged(frozen, api, app):
    cv = CVVariant.objects.create(name="Backend EN")
    app(cv_variant=cv)
    app(cv_variant=None)
    body = get(api, group_by="cv_variant")
    assert [(g["key"], g["label"]) for g in body["groups"]] == [(cv.id, "Backend EN"), (None, None)]


def test_unknown_group_by_is_a_400(api, catalog):
    response = api.get(URL, {"group_by": "location"})
    assert response.status_code == 400
    assert "group_by" in response.json()
