"""Due or overdue prospect follow-ups appear in the in-app notifications."""

import datetime as dt

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from tracker.models import Notification, Prospect, sync_stale_notifications

pytestmark = pytest.mark.django_db

NOTIFICATIONS = "/api/notifications/"
KIND = Notification.Kind.PROSPECT_FOLLOW_UP_DUE


def days(today, n):
    return today + dt.timedelta(days=n)


@pytest.fixture
def due_prospect(make_company, today):
    def _make(**kwargs):
        kwargs.setdefault("company", make_company())
        kwargs.setdefault("segment", Prospect.Segment.STARTUP)
        kwargs.setdefault("channel", Prospect.Channel.EMAIL)
        kwargs.setdefault("status", Prospect.Status.SENT)
        kwargs.setdefault("sent_at", days(today, -5))
        kwargs.setdefault("next_action", "Follow up")
        kwargs.setdefault("next_action_due", today)
        return Prospect.objects.create(**kwargs)

    return _make


def listed(api):
    return [
        (n["prospect"]["id"], n["reference_date"])
        for n in api.get(NOTIFICATIONS).json()["results"]
        if n["kind"] == KIND
    ]


def test_sync_creates_one_notification_per_due_prospect(due_prospect, today):
    due = due_prospect()
    overdue = due_prospect(next_action_due=days(today, -3))
    due_prospect(next_action_due=days(today, 1))  # not due yet
    sync_stale_notifications()
    sync_stale_notifications()
    rows = Notification.objects.filter(kind=KIND)
    assert sorted(rows.values_list("prospect_id", flat=True)) == sorted([due.id, overdue.id])
    assert all(n.application_id is None for n in rows)


def test_closed_and_undated_prospects_are_skipped(due_prospect):
    due_prospect(status=Prospect.Status.CLOSED, close_reason=Prospect.CloseReason.NO_REPLY)
    due_prospect(next_action="", next_action_due=None)
    sync_stale_notifications()
    assert not Notification.objects.filter(kind=KIND).exists()


def test_list_serializes_the_prospect_summary(api, due_prospect, make_contact, today):
    contact = make_contact(full_name="Jane")
    prospect = due_prospect(contact=contact, next_action_due=days(today, -1))
    item = api.get(NOTIFICATIONS).json()["results"][0]
    assert item["kind"] == KIND
    assert item["application"] is None
    assert item["prospect"] == {
        "id": prospect.id,
        "company_name": prospect.company.name,
        "contact_name": "Jane",
        "status": "sent",
        "next_action": "Follow up",
        "next_action_due": days(today, -1).isoformat(),
        "next_action_overdue": True,
        "next_action_due_today": False,
    }


def test_application_notifications_carry_a_null_prospect(api, make_application, today):
    make_application(last_contact_at=days(today, -20))
    item = api.get(NOTIFICATIONS).json()["results"][0]
    assert item["kind"] == "stale_application"
    assert item["prospect"] is None
    assert item["application"]["position_title"] == "Backend Engineer"


def test_moving_the_due_date_hides_the_old_and_creates_a_new_one(api, due_prospect, today):
    prospect = due_prospect()
    assert listed(api) == [(prospect.id, today.isoformat())]
    Prospect.objects.filter(pk=prospect.pk).update(next_action_due=days(today, -1))
    assert listed(api) == [(prospect.id, days(today, -1).isoformat())]


def test_closing_hides_the_notification(api, due_prospect):
    prospect = due_prospect()
    assert len(listed(api)) == 1
    api.post(f"/api/prospects/{prospect.id}/close/", {"close_reason": "no_reply"}, format="json")
    assert listed(api) == []


def test_dismissal_is_final_for_that_due_date(api, due_prospect):
    due_prospect()
    notification_id = api.get(NOTIFICATIONS).json()["results"][0]["id"]
    api.post(f"{NOTIFICATIONS}{notification_id}/dismiss/")
    assert listed(api) == []
    assert Notification.objects.filter(kind=KIND).count() == 1


def test_read_all_includes_prospect_notifications(api, due_prospect):
    due_prospect()
    assert api.get(NOTIFICATIONS).json()["unread_count"] == 1
    assert api.post(f"{NOTIFICATIONS}read-all/").json()["marked_read"] == 1


def test_deleting_the_prospect_deletes_its_notifications(api, due_prospect):
    prospect = due_prospect()
    api.get(NOTIFICATIONS)
    prospect.delete()
    assert not Notification.objects.exists()


# --- Constraints ------------------------------------------------------------


def test_exactly_one_target_is_required(due_prospect, make_application, today):
    prospect = due_prospect()
    app = make_application()
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(kind=KIND, reference_date=today)
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(
            kind=KIND, reference_date=today, prospect=prospect, application=app
        )


def test_open_prospect_notifications_are_unique(due_prospect, today):
    prospect = due_prospect()
    Notification.objects.create(kind=KIND, reference_date=today, prospect=prospect)
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(kind=KIND, reference_date=today, prospect=prospect)
    # A dismissed one does not block a new open one.
    Notification.objects.update(dismissed_at=timezone.now())
    Notification.objects.create(kind=KIND, reference_date=today, prospect=prospect)
