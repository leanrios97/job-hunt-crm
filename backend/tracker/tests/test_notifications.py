import datetime as dt

import pytest
from django.utils import timezone

from tracker.models import ApplicationEvent, JobApplication, Notification, sync_stale_notifications

pytestmark = pytest.mark.django_db

NOTIFICATIONS = "/api/notifications/"


def days_ago(today, n):
    return today - dt.timedelta(days=n)


@pytest.fixture
def stale_app(make_application, today):
    def _make(**kwargs):
        kwargs.setdefault("last_contact_at", days_ago(today, 20))
        return make_application(**kwargs)

    return _make


def listed_ids(api):
    return [n["application"]["id"] for n in api.get(NOTIFICATIONS).json()["results"]]


# --- Sync -----------------------------------------------------------------


def test_sync_creates_one_notification_per_stale_application(stale_app, today):
    a = stale_app()
    b = stale_app(last_contact_at=None, applied_at=days_ago(today, 14))
    sync_stale_notifications()
    assert sorted(Notification.objects.values_list("application_id", flat=True)) == sorted(
        [a.id, b.id]
    )
    notification = Notification.objects.get(application=a)
    assert notification.kind == Notification.Kind.STALE_APPLICATION
    assert notification.reference_date == days_ago(today, 20)
    assert notification.read_at is None
    assert notification.dismissed_at is None


def test_sync_is_idempotent(stale_app):
    stale_app()
    sync_stale_notifications()
    sync_stale_notifications()
    sync_stale_notifications()
    assert Notification.objects.count() == 1


def test_sync_skips_fresh_applications(make_application, today):
    make_application(last_contact_at=days_ago(today, 13))
    sync_stale_notifications()
    assert not Notification.objects.exists()


@pytest.mark.parametrize(
    "status",
    [
        "draft",
        "rejected",
        "hired",
        "ghosted",
        "withdrawn",
    ],
)
def test_sync_skips_non_active_statuses(stale_app, status):
    stale_app(status=status)
    sync_stale_notifications()
    assert not Notification.objects.exists()


def test_sync_creates_new_notification_when_reference_date_changes(stale_app, today):
    app = stale_app()
    sync_stale_notifications()
    first = Notification.objects.get()

    # Contact was registered later, and the application went silent again.
    JobApplication.objects.filter(pk=app.pk).update(last_contact_at=days_ago(today, 15))
    sync_stale_notifications()

    assert Notification.objects.count() == 2
    latest = Notification.objects.exclude(pk=first.pk).get()
    assert latest.reference_date == days_ago(today, 15)


def test_recently_dismissed_notification_is_not_recreated(stale_app):
    stale_app()
    sync_stale_notifications()
    Notification.objects.update(dismissed_at=timezone.now() - dt.timedelta(days=13))
    sync_stale_notifications()
    assert Notification.objects.count() == 1


def test_dismissed_notification_nags_again_after_stale_period(stale_app):
    stale_app()
    sync_stale_notifications()
    Notification.objects.update(dismissed_at=timezone.now() - dt.timedelta(days=14))
    sync_stale_notifications()
    sync_stale_notifications()
    assert Notification.objects.count() == 2
    assert Notification.objects.filter(dismissed_at__isnull=True).count() == 1


# --- List endpoint ----------------------------------------------------------


def test_list_generates_notifications_lazily(api, stale_app, make_application, today):
    app = stale_app(position_title="Python Developer")
    make_application(last_contact_at=today)
    res = api.get(NOTIFICATIONS)
    assert res.status_code == 200
    body = res.json()
    assert body["count"] == 1
    assert body["unread_count"] == 1
    item = body["results"][0]
    assert item["kind"] == "stale_application"
    assert item["read_at"] is None
    assert item["application"] == {
        "id": app.id,
        "position_title": "Python Developer",
        "company_name": app.company.name,
        "status": "applied",
        "days_since_last_contact": 20,
        "next_action": "",
        "next_action_due": None,
        "next_action_overdue": False,
        "next_action_due_today": False,
    }


def test_list_hides_notification_once_contact_is_registered(api, stale_app, today):
    app = stale_app()
    assert listed_ids(api) == [app.id]
    ApplicationEvent.objects.create(
        application=app, date=today, event_type=ApplicationEvent.EventType.EMAIL
    )
    assert listed_ids(api) == []


def test_list_hides_notification_once_application_is_closed(api, stale_app):
    app = stale_app()
    assert listed_ids(api) == [app.id]
    JobApplication.objects.filter(pk=app.pk).update(status="rejected")
    assert listed_ids(api) == []


def test_list_shows_only_the_current_notification_after_reference_date_changes(
    api, stale_app, today
):
    app = stale_app()
    api.get(NOTIFICATIONS)
    JobApplication.objects.filter(pk=app.pk).update(last_contact_at=days_ago(today, 15))
    body = api.get(NOTIFICATIONS).json()
    assert body["count"] == 1
    assert body["results"][0]["reference_date"] == days_ago(today, 15).isoformat()


def test_dismissed_notification_stays_hidden(api, stale_app):
    stale_app()
    notification_id = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    api.post(f"{NOTIFICATIONS}{notification_id}/dismiss/")
    assert listed_ids(api) == []
    assert listed_ids(api) == []


def test_dismissed_notification_reappears_after_stale_period(api, stale_app):
    app = stale_app()
    api.get(NOTIFICATIONS)
    Notification.objects.update(dismissed_at=timezone.now() - dt.timedelta(days=14))
    body = api.get(NOTIFICATIONS).json()
    assert [n["application"]["id"] for n in body["results"]] == [app.id]
    assert body["unread_count"] == 1


# --- Actions ----------------------------------------------------------------


def test_mark_one_as_read(api, stale_app):
    stale_app()
    stale_app()
    first = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    res = api.post(f"{NOTIFICATIONS}{first}/read/")
    assert res.status_code == 200
    assert res.json()["read_at"] is not None
    body = api.get(NOTIFICATIONS).json()
    assert body["count"] == 2
    assert body["unread_count"] == 1


def test_marking_as_read_twice_keeps_the_first_timestamp(api, stale_app):
    stale_app()
    notification_id = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    first = api.post(f"{NOTIFICATIONS}{notification_id}/read/").json()["read_at"]
    second = api.post(f"{NOTIFICATIONS}{notification_id}/read/").json()["read_at"]
    assert first == second


def test_dismiss(api, stale_app):
    stale_app()
    notification_id = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    res = api.post(f"{NOTIFICATIONS}{notification_id}/dismiss/")
    assert res.status_code == 200
    assert res.json()["dismissed_at"] is not None
    body = api.get(NOTIFICATIONS).json()
    assert body["count"] == 0
    assert body["unread_count"] == 0


def test_read_all(api, stale_app):
    stale_app()
    stale_app()
    assert api.get(NOTIFICATIONS).json()["unread_count"] == 2
    res = api.post(f"{NOTIFICATIONS}read-all/")
    assert res.status_code == 200
    assert res.json() == {"marked_read": 2, "unread_count": 0}
    body = api.get(NOTIFICATIONS).json()
    assert body["count"] == 2
    assert body["unread_count"] == 0


def test_unknown_notification_returns_404(api):
    assert api.post(f"{NOTIFICATIONS}999/read/").status_code == 404
    assert api.post(f"{NOTIFICATIONS}999/dismiss/").status_code == 404


def test_deleting_application_deletes_its_notifications(api, stale_app):
    app = stale_app()
    api.get(NOTIFICATIONS)
    app.delete()
    assert not Notification.objects.exists()
