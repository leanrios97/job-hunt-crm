"""'Today' is the user's local date (settings.TIME_ZONE), never the server's UTC date.

Frozen at 2026-10-27 21:30 in Córdoba (UTC-3), which is already 2026-10-28 00:30 in UTC:
the evening hours where a UTC-based "today" would be a day ahead.
"""

import datetime as dt

import pytest
from django.utils import timezone

from tracker.models import (
    ApplicationEvent,
    JobApplication,
    Notification,
    local_today,
    sync_stale_notifications,
)

pytestmark = pytest.mark.django_db

APPS = "/api/applications/"
LOCAL_TODAY = dt.date(2026, 10, 27)
FROZEN_UTC = dt.datetime(2026, 10, 28, 0, 30, tzinfo=dt.timezone.utc)


@pytest.fixture
def evening(monkeypatch, settings):
    settings.TIME_ZONE = "America/Argentina/Cordoba"
    # localdate() and auto_now fields both go through timezone.now().
    monkeypatch.setattr(timezone, "now", lambda: FROZEN_UTC)


def test_default_time_zone_is_cordoba():
    from django.conf import settings

    assert settings.TIME_ZONE == "America/Argentina/Cordoba"


def test_local_today_uses_the_configured_time_zone(evening):
    assert local_today() == LOCAL_TODAY


def test_step_due_today_is_not_overdue_in_the_evening(evening, api, make_application):
    app = make_application(next_action="Call", next_action_due=LOCAL_TODAY)
    body = api.get(f"{APPS}{app.id}/").json()
    assert body["next_action_due_today"] is True
    assert body["next_action_overdue"] is False


def test_step_due_yesterday_is_overdue(evening, api, make_application):
    app = make_application(next_action="Call", next_action_due=dt.date(2026, 10, 26))
    body = api.get(f"{APPS}{app.id}/").json()
    assert body["next_action_overdue"] is True
    assert body["next_action_due_today"] is False


def test_no_notification_for_a_step_due_tomorrow_local(evening, make_application):
    make_application(next_action="Call", next_action_due=dt.date(2026, 10, 28),
                     last_contact_at=LOCAL_TODAY)
    sync_stale_notifications()
    assert not Notification.objects.exists()


def test_notification_for_a_step_due_today_local(evening, make_application):
    make_application(next_action="Call", next_action_due=LOCAL_TODAY,
                     last_contact_at=LOCAL_TODAY)
    sync_stale_notifications()
    assert Notification.objects.get().reference_date == LOCAL_TODAY


def test_notification_payload_carries_server_flags(evening, api, make_application):
    make_application(next_action="Call", next_action_due=LOCAL_TODAY,
                     last_contact_at=LOCAL_TODAY)
    item = api.get("/api/notifications/").json()["results"][0]
    assert item["application"]["next_action_due_today"] is True
    assert item["application"]["next_action_overdue"] is False


def test_dashboard_counts_use_the_local_date(evening, api, make_application):
    for due in (dt.date(2026, 10, 26), LOCAL_TODAY, dt.date(2026, 10, 28), dt.date(2026, 11, 3),
                dt.date(2026, 11, 4)):
        make_application(next_action="Step", next_action_due=due, last_contact_at=LOCAL_TODAY)
    section = api.get("/api/dashboard/").json()["next_actions"]
    assert section["overdue_count"] == 1
    assert section["today_count"] == 1
    assert section["next_7_days_count"] == 2  # Oct 28 .. Nov 3
    assert section["total"] == 5


def test_stale_days_use_the_local_date(evening, api, make_application):
    app = make_application(last_contact_at=dt.date(2026, 10, 14))
    body = api.get(f"{APPS}{app.id}/").json()
    assert body["days_since_last_contact"] == 13
    assert body["is_stale"] is False
    assert not JobApplication.objects.stale().exists()


def test_complete_note_is_dated_with_the_local_date(evening, api, make_application):
    app = make_application(next_action="Call", next_action_due=LOCAL_TODAY)
    api.post(f"{APPS}{app.id}/complete-next-action/")
    assert ApplicationEvent.objects.get(application=app).date == LOCAL_TODAY


def test_status_change_note_is_dated_with_the_local_date(evening, api, make_application):
    app = make_application(status="applied")
    api.patch(f"{APPS}{app.id}/", {"status": "interviewing"}, format="json")
    assert ApplicationEvent.objects.get(application=app).date == LOCAL_TODAY


def test_model_date_defaults_use_the_local_date(evening, make_company, catalog):
    app = JobApplication.objects.create(company=make_company(), position_title="Dev")
    assert app.applied_at == LOCAL_TODAY
    event = ApplicationEvent.objects.create(application=app, event_type="note")
    assert event.date == LOCAL_TODAY
