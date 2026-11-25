"""Dashboard KPIs: active count, 90-day response rate with comparison, ghosting, overdue
actions, DB-grouped weekly applications and the prospects summary block."""

import datetime as dt

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from tracker.models import AppSettings, ApplicationEvent, Prospect

pytestmark = pytest.mark.django_db

URL = "/api/dashboard/"


@pytest.fixture
def ago(today):
    return lambda n: today - dt.timedelta(days=n)


def get(api):
    response = api.get(URL)
    assert response.status_code == 200, response.content
    return response.json()


def respond(app, date):
    ApplicationEvent.objects.create(application=app, event_type="response_received", date=date)


# --- active_count, total, stale ------------------------------------------------


def test_active_count_uses_the_counts_as_active_statuses(api, make_application):
    make_application(status="applied")
    make_application(status="interviewing")
    make_application(status="rejected")
    make_application(status="draft", applied_at=None)
    body = get(api)
    assert body["active_count"] == 2
    assert body["total"] == 4  # deprecated, kept for compatibility


def test_stale_count_covers_more_than_the_listed_page(api, make_application, ago):
    for _ in range(22):
        make_application(last_contact_at=ago(40))
    body = get(api)
    assert body["stale_count"] == 22
    assert len(body["stale_applications"]) == 20


def test_stale_count_matches_the_list_when_short(api, make_application, ago):
    make_application(last_contact_at=ago(40))
    body = get(api)
    assert body["stale_count"] == len(body["stale_applications"]) == 1


# --- applications per week -------------------------------------------------------


def test_applications_per_week_excludes_drafts_and_undated(api, make_application, today):
    make_application(applied_at=today)
    make_application(applied_at=today, status="draft")
    make_application(applied_at=None)
    make_application(applied_at=today - dt.timedelta(weeks=3))
    make_application(applied_at=today - dt.timedelta(weeks=20))  # outside the 8 weeks
    weeks = get(api)["applications_per_week"]
    assert len(weeks) == 8
    assert sum(w["count"] for w in weeks) == 2
    assert weeks[-1]["count"] == 1
    assert weeks[-4]["count"] == 1
    week_starts = [dt.date.fromisoformat(w["week_start"]) for w in weeks]
    assert all(d.weekday() == 0 for d in week_starts)
    assert week_starts[-1] == today - dt.timedelta(days=today.weekday())


def test_dashboard_queries_do_not_grow_with_the_number_of_applications(
    api, make_application, today
):
    def count_queries():
        with CaptureQueriesContext(connection) as context:
            get(api)
        return len(context)

    for i in range(3):
        make_application(applied_at=today - dt.timedelta(days=i), last_contact_at=today)
    get(api)  # warm-up: the first call creates the settings row
    few = count_queries()
    for i in range(30):
        make_application(applied_at=today - dt.timedelta(days=i), last_contact_at=today)
    assert count_queries() == few


# --- response_rate_90d ---------------------------------------------------------------


def test_response_rate_90d_with_previous_comparison(api, make_application, ago):
    # current window: ago(89)..today
    respond(make_application(applied_at=ago(89)), ago(80))  # responded by event
    make_application(applied_at=ago(10), stage_reached="hr_interview")  # by stage
    make_application(applied_at=ago(5))
    make_application(applied_at=ago(1))
    make_application(applied_at=ago(1), status="draft", stage_reached="offer")  # excluded
    # previous window: ago(179)..ago(90)
    make_application(applied_at=ago(90), stage_reached="hr_interview")
    for n in (100, 120, 179):
        make_application(applied_at=ago(n))
    make_application(applied_at=ago(180), stage_reached="hr_interview")  # before both
    block = get(api)["response_rate_90d"]
    assert block["total"] == 4
    assert block["responded"] == 2
    assert block["rate"] == 0.5
    assert block["previous_total"] == 4
    assert block["previous_rate"] == 0.25
    assert block["delta"] == pytest.approx(0.25)
    assert block["delta_pct_points"] == pytest.approx(25.0)


def test_response_rate_90d_is_null_without_data(api, db):
    block = get(api)["response_rate_90d"]
    assert block["rate"] is None
    assert block["previous_rate"] is None
    assert block["delta"] is None
    assert block["delta_pct_points"] is None
    assert block["total"] == 0


def test_response_rate_90d_delta_is_null_without_a_previous_window(api, make_application, ago):
    make_application(applied_at=ago(1))
    block = get(api)["response_rate_90d"]
    assert block["rate"] == 0.0
    assert block["previous_rate"] is None
    assert block["delta"] is None


# --- ghosting and overdue actions ---------------------------------------------------


@pytest.fixture
def stale_days_10(db):
    settings_row = AppSettings.load()
    settings_row.stale_after_days = 10
    settings_row.save()


def test_ghosting_counts_silent_active_applications(api, make_application, ago, stale_days_10):
    make_application(applied_at=ago(10))  # exactly X days old: ghosted
    make_application(applied_at=ago(30))  # ghosted
    make_application(applied_at=ago(9))  # too recent
    respond(make_application(applied_at=ago(30)), ago(20))  # has a response event
    make_application(applied_at=ago(30), stage_reached="cv_screening")  # reached a stage
    make_application(applied_at=ago(30), status="rejected")  # not active
    make_application(applied_at=ago(30), status="draft")  # not sent
    ApplicationEvent.objects.create(
        application=make_application(applied_at=ago(30)), event_type="note", date=ago(5)
    )  # a note is not a response: still ghosted
    body = get(api)
    assert body["ghosting_count"] == 3
    assert body["ghosting_days"] == 10


def test_ghosting_is_zero_when_nothing_is_old_enough(api, make_application, today, stale_days_10):
    make_application(applied_at=today)
    assert get(api)["ghosting_count"] == 0


def test_overdue_actions_count_is_a_headline_field(api, make_application, ago, today):
    make_application(next_action="Call", next_action_due=ago(2))
    make_application(next_action="Call", next_action_due=today)
    make_application(next_action="Call", next_action_due=ago(1), status="rejected")
    body = get(api)
    assert body["overdue_actions_count"] == 1
    assert body["overdue_actions_count"] == body["next_actions"]["overdue_count"]


# --- prospects block ------------------------------------------------------------------


def test_prospects_block_is_empty_but_complete(api, db):
    block = get(api)["prospects"]
    assert block["pipeline"] == {status: 0 for status in Prospect.Status.values}
    assert list(block["pipeline"]) == Prospect.Status.values
    assert block["close_reasons"] == {reason: 0 for reason in Prospect.CloseReason.values}
    assert block["overdue_count"] == 0


def test_prospects_block_counts_pipeline_overdue_and_close_reasons(api, make_company, ago, today):
    def make(**kwargs):
        return Prospect.objects.create(
            company=make_company(), segment="startup", channel="email", **kwargs
        )

    make(status=Prospect.Status.RESEARCHED)
    make(status="sent", sent_at=ago(5), next_action="Follow up", next_action_due=ago(1))
    make(status="sent", sent_at=ago(2), next_action="Follow up", next_action_due=today)
    make(status="replied", sent_at=ago(9))
    make(status="closed", close_reason="no_reply", next_action="Stale", next_action_due=ago(3))
    make(status="closed", close_reason="no_reply")
    make(status="closed", close_reason="converted")
    block = get(api)["prospects"]
    assert block["pipeline"]["researched"] == 1
    assert block["pipeline"]["sent"] == 2
    assert block["pipeline"]["replied"] == 1
    assert block["pipeline"]["closed"] == 3
    assert block["pipeline"]["call"] == 0
    assert block["overdue_count"] == 1  # closed prospects are never overdue
    assert block["close_reasons"] == {
        "no_reply": 2, "not_now": 0, "not_interested": 0, "converted": 1,
    }


# --- ghosted filter shares the dashboard definition ------------------------------------


def test_ghosting_excludes_applications_without_applied_at(api, make_application, stale_days_10):
    make_application(applied_at=None, status="applied")
    assert get(api)["ghosting_count"] == 0


def test_default_stage_with_a_rejection_event_is_not_ghosting(
    api, make_application, ago, stale_days_10
):
    app = make_application(applied_at=ago(30))
    ApplicationEvent.objects.create(application=app, event_type="rejection", date=ago(20))
    assert get(api)["ghosting_count"] == 0  # a rejection is a response: someone answered


def test_ghosted_filter_returns_exactly_the_ghosting_set(
    api, make_application, ago, stale_days_10
):
    # Ghosted but not stale: recent last contact, never answered.
    ghosted_only = make_application(applied_at=ago(30), last_contact_at=ago(1))
    # Stale but not ghosted: an interview happened.
    stale_only = make_application(applied_at=ago(30), last_contact_at=ago(25))
    ApplicationEvent.objects.create(application=stale_only, event_type="interview", date=ago(25))
    make_application(applied_at=None)
    make_application(applied_at=ago(2))
    listed = api.get("/api/applications/", {"ghosted": "true"}).json()["results"]
    assert [a["id"] for a in listed] == [ghosted_only.id]
    assert get(api)["ghosting_count"] == len(listed)


def test_ghosted_false_returns_the_complement(api, make_application, ago, stale_days_10):
    ghosted = make_application(applied_at=ago(30))
    other = make_application(applied_at=ago(2))
    listed = api.get("/api/applications/", {"ghosted": "false"}).json()["results"]
    assert [a["id"] for a in listed] == [other.id]
    assert ghosted.id not in [a["id"] for a in listed]

