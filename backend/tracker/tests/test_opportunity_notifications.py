"""The target-less "new opportunities" notification the opportunities inbox raises."""

import datetime as dt

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from tracker.models import Notification, notify_new_opportunities

pytestmark = pytest.mark.django_db

NOTIFICATIONS = "/api/notifications/"


def test_it_creates_one_notification_without_a_target(today):
    notification = notify_new_opportunities(3)
    assert notification.kind == Notification.Kind.NEW_OPPORTUNITIES
    assert notification.application_id is None and notification.prospect_id is None
    assert notification.reference_date == today
    assert notification.count == 3


def test_a_second_run_the_same_day_adds_to_the_open_one():
    notify_new_opportunities(3)
    notify_new_opportunities(2)
    notification = Notification.objects.get()
    assert notification.count == 5


def test_a_run_after_a_dismissal_opens_a_new_one():
    notify_new_opportunities(3).dismiss()
    notify_new_opportunities(1)
    assert Notification.objects.filter(dismissed_at__isnull=True).get().count == 1


def test_a_run_with_nothing_new_creates_nothing():
    assert notify_new_opportunities(0) is None
    assert not Notification.objects.exists()


def test_it_is_listed_with_its_count(api):
    notify_new_opportunities(4)
    body = api.get(NOTIFICATIONS).json()
    assert body["unread_count"] == 1
    [row] = body["results"]
    assert row["kind"] == "new_opportunities"
    assert row["count"] == 4
    assert row["application"] is None and row["prospect"] is None


def test_it_stops_showing_after_a_week(api, today):
    notify_new_opportunities(4)
    Notification.objects.update(reference_date=today - dt.timedelta(days=8))
    assert api.get(NOTIFICATIONS).json()["results"] == []


def test_application_kinds_still_need_a_target(today):
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(kind=Notification.Kind.STALE_APPLICATION, reference_date=today)


def test_new_opportunities_never_carry_a_target(make_application, today):
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(
            kind=Notification.Kind.NEW_OPPORTUNITIES, reference_date=today, application=make_application()
        )


def test_mark_all_read_covers_it(api):
    notify_new_opportunities(2)
    api.post(f"{NOTIFICATIONS}read-all/")
    assert Notification.objects.get().read_at is not None
    assert Notification.objects.get().read_at <= timezone.now()


def test_a_concurrent_create_adds_to_the_row_the_other_run_opened(monkeypatch):
    # Both runs saw no open notification; the other one inserted first.
    import tracker.models as tracker_models

    real = tracker_models._open_opportunities_notification
    calls = {"n": 0}

    def lookup(today):
        calls["n"] += 1
        if calls["n"] == 1:
            Notification.objects.create(kind=Notification.Kind.NEW_OPPORTUNITIES, reference_date=today, count=2)
            return None
        return real(today)

    monkeypatch.setattr(tracker_models, "_open_opportunities_notification", lookup)
    notify_new_opportunities(3)
    assert Notification.objects.get().count == 5
