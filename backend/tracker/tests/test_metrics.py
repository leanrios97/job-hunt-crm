"""Conversion metrics: which source / CV variant gets responses, interviews and offers."""

import datetime as dt

import pytest
from django.utils import timezone

from resume.models import CVVariant
from tracker.models import ApplicationSource, ApplicationStage

pytestmark = pytest.mark.django_db

URL = "/api/metrics/conversion/"
# 2026-10-27 21:30 in Córdoba is already the 28th in UTC: "today" must be the local date.
LOCAL_TODAY = dt.date(2026, 10, 27)
FROZEN_UTC = dt.datetime(2026, 10, 28, 0, 30, tzinfo=dt.timezone.utc)


@pytest.fixture
def frozen(monkeypatch, settings):
    settings.TIME_ZONE = "America/Argentina/Cordoba"
    monkeypatch.setattr(timezone, "now", lambda: FROZEN_UTC)


@pytest.fixture
def app(make_application):
    """An application inside every period unless told otherwise."""

    def _make(**kwargs):
        kwargs.setdefault("applied_at", LOCAL_TODAY)
        kwargs.setdefault("source", "linkedin")
        kwargs.setdefault("stage_reached", "none")
        return make_application(**kwargs)

    return _make


def get(api, **params):
    response = api.get(URL, params)
    assert response.status_code == 200, response.content
    return response.json()


def group(body, key):
    return next(g for g in body["groups"] if g["key"] == key)


def funnel(row):
    return {level["key"]: level["count"] for level in row["funnel"]}


# --- Shape and defaults ------------------------------------------------------


def test_defaults_to_all_time_grouped_by_source(frozen, api, app):
    app(source="linkedin", stage_reached="hr_interview")
    body = get(api)
    assert body["period"] == "all"
    assert body["group_by"] == "source"
    assert body["since"] is None
    assert body["today"] == "2026-10-27"


def test_stage_levels_skip_the_default_stage_and_follow_the_catalog_order(frozen, api, app):
    body = get(api)
    assert [s["key"] for s in body["stages"]] == [
        "cv_screening", "hr_interview", "technical_interview",
        "technical_test", "final_interview", "offer",
    ]
    assert body["stages"][0] == {"key": "cv_screening", "label": "", "is_active": True}


def test_rejects_unknown_params(api, catalog):
    assert api.get(URL, {"period": "7"}).status_code == 400
    assert api.get(URL, {"group_by": "company"}).status_code == 400


# --- Cumulative funnel -------------------------------------------------------


def test_stage_counts_are_cumulative_reached_at_least(frozen, api, app):
    app(stage_reached="none")
    app(stage_reached="cv_screening")
    app(stage_reached="technical_interview")
    app(stage_reached="offer")
    row = group(get(api), "linkedin")
    assert row["total"] == 4
    assert row["responded"] == 3
    assert funnel(row) == {
        "cv_screening": 3, "hr_interview": 2, "technical_interview": 2,
        "technical_test": 1, "final_interview": 1, "offer": 1,
    }


def test_funnel_follows_a_reordered_custom_stage_catalog(frozen, api, app):
    # The user's pipeline: test first, then a custom "panel", then HR; the rest unused.
    ApplicationStage.objects.create(key="panel", label="Panel interview", order=0)
    order = ["none", "technical_test", "panel", "hr_interview"]
    for position, key in enumerate(order):
        ApplicationStage.objects.filter(key=key).update(order=position)
    ApplicationStage.objects.exclude(key__in=order).update(order=99, is_active=False)

    app(stage_reached="technical_test")
    app(stage_reached="panel")
    app(stage_reached="hr_interview")

    body = get(api)
    assert [s["key"] for s in body["stages"]] == ["technical_test", "panel", "hr_interview"]
    assert body["stages"][1]["label"] == "Panel interview"
    assert funnel(group(body, "linkedin")) == {"technical_test": 3, "panel": 2, "hr_interview": 1}


def test_inactive_stages_appear_only_when_some_application_reached_them(frozen, api, app):
    ApplicationStage.objects.filter(key__in=["final_interview", "cv_screening"]).update(
        is_active=False
    )
    app(stage_reached="cv_screening")
    keys = [s["key"] for s in get(api)["stages"]]
    assert "cv_screening" in keys
    assert "final_interview" not in keys
    assert next(s for s in get(api)["stages"] if s["key"] == "cv_screening")["is_active"] is False


def test_offers_count_the_offer_stage_or_an_offer_or_hired_status(frozen, api, app):
    app(stage_reached="offer", status="rejected")  # offer stage, later rejected
    app(stage_reached="final_interview", status="offer")  # offer status, stage not updated
    app(stage_reached="hr_interview", status="hired")
    app(stage_reached="final_interview", status="rejected")
    row = group(get(api), "linkedin")
    assert row["offers"] == 3
    assert row["hired"] == 1


def test_offers_use_the_status_only_when_the_catalog_has_no_offer_stage(frozen, api, app):
    ApplicationStage.objects.filter(key="offer").delete()
    app(stage_reached="final_interview", status="offer")
    app(stage_reached="final_interview")
    assert group(get(api), "linkedin")["offers"] == 1


# --- Population --------------------------------------------------------------


def test_drafts_and_undated_applications_are_excluded(frozen, api, app):
    app(status="draft", stage_reached="hr_interview")
    app(applied_at=None)
    app()
    body = get(api)
    assert body["overall"]["total"] == 1
    assert group(body, "linkedin")["total"] == 1


@pytest.mark.parametrize(
    "period, first_included",
    [("30", dt.date(2026, 9, 28)), ("90", dt.date(2026, 7, 30)), ("365", dt.date(2025, 10, 28))],
)
def test_period_covers_the_last_n_local_days_including_today(
    frozen, api, app, period, first_included
):
    app(applied_at=first_included)
    app(applied_at=first_included - dt.timedelta(days=1))
    app(applied_at=LOCAL_TODAY)
    body = get(api, period=period)
    assert body["since"] == first_included.isoformat()
    assert body["overall"]["total"] == 2


def test_all_period_has_no_lower_bound(frozen, api, app):
    app(applied_at=dt.date(2020, 1, 1))
    assert get(api, period="all")["overall"]["total"] == 1


# --- Grouping ----------------------------------------------------------------


def test_groups_by_source_with_stored_labels_sorted_by_total(frozen, api, app):
    ApplicationSource.objects.create(key="meetup", label="Meetup", order=50, is_active=False)
    app(source="meetup")
    app(source="indeed")
    app(source="indeed")
    body = get(api)
    assert [(g["key"], g["label"], g["total"]) for g in body["groups"]] == [
        ("indeed", "", 2),
        ("meetup", "Meetup", 1),
    ]


def test_groups_by_cv_variant_including_no_variant(frozen, api, app):
    backend = CVVariant.objects.create(name="Backend EN")
    data = CVVariant.objects.create(name="Data ES")
    app(cv_variant=backend, stage_reached="hr_interview")
    app(cv_variant=backend)
    app(cv_variant=data)
    app(cv_variant=None, stage_reached="cv_screening")
    body = get(api, group_by="cv_variant")
    assert [(g["key"], g["label"], g["total"], g["responded"]) for g in body["groups"]] == [
        (backend.id, "Backend EN", 2, 1),
        # Ties keep a stable order: by label, the "no variant" bucket last.
        (data.id, "Data ES", 1, 0),
        (None, None, 1, 1),
    ]


def test_overall_row_sums_every_group(frozen, api, app):
    app(source="linkedin", stage_reached="hr_interview")
    app(source="indeed", stage_reached="offer", status="hired")
    overall = get(api)["overall"]
    assert overall["total"] == 2
    assert overall["responded"] == 2
    assert overall["offers"] == 1
    assert overall["hired"] == 1
    assert funnel(overall)["hr_interview"] == 2


# --- Rates -------------------------------------------------------------------


def test_rates_are_fractions_of_the_group_total(frozen, api, app):
    app(stage_reached="hr_interview")
    app(stage_reached="offer", status="hired")
    app()
    app()
    row = group(get(api), "linkedin")
    assert row["rates"] == {"responded": 0.5, "offers": 0.25, "hired": 0.25}
    rates = {level["key"]: level["rate"] for level in row["funnel"]}
    assert rates["cv_screening"] == 0.5
    assert rates["final_interview"] == 0.25


def test_rates_are_null_when_there_is_nothing_in_the_period(frozen, api, app):
    app(applied_at=dt.date(2020, 1, 1))
    body = get(api, period="30")
    assert body["groups"] == []
    overall = body["overall"]
    assert overall["total"] == 0
    assert overall["rates"] == {"responded": None, "offers": None, "hired": None}
    assert all(level["rate"] is None and level["count"] == 0 for level in overall["funnel"])


def test_queries_do_not_grow_with_the_number_of_applications(
    frozen, api, app, django_assert_max_num_queries
):
    for _ in range(10):
        app(source="indeed", stage_reached="hr_interview")
        app(source="linkedin")
    with django_assert_max_num_queries(6):
        get(api)
