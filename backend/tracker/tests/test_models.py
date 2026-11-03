import datetime as dt

import pytest
from django.db import IntegrityError

from tracker.models import ApplicationEvent, Company, JobApplication

pytestmark = pytest.mark.django_db


def test_company_name_is_unique(make_company):
    make_company(name="Acme")
    with pytest.raises(IntegrityError):
        Company.objects.create(name="Acme")


def test_days_since_last_contact_uses_last_contact_date(make_application, today):
    app = make_application(
        applied_at=today - dt.timedelta(days=30),
        last_contact_at=today - dt.timedelta(days=3),
    )
    assert app.days_since_last_contact == 3


def test_days_since_last_contact_falls_back_to_applied_at(make_application, today):
    app = make_application(applied_at=today - dt.timedelta(days=9), last_contact_at=None)
    assert app.days_since_last_contact == 9


def test_days_since_last_contact_is_none_without_dates(make_application):
    app = make_application(applied_at=None, status="draft")
    assert app.days_since_last_contact is None


def test_active_application_without_contact_for_14_days_is_stale(make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=14))
    assert app.is_stale is True


def test_active_application_with_recent_contact_is_not_stale(make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=13))
    assert app.is_stale is False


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
def test_closed_or_draft_application_is_never_stale(make_application, today, status):
    app = make_application(status=status, last_contact_at=today - dt.timedelta(days=60))
    assert app.is_stale is False


def test_creating_event_updates_last_contact_when_newer(make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=10))
    ApplicationEvent.objects.create(
        application=app,
        date=today - dt.timedelta(days=2),
        event_type=ApplicationEvent.EventType.EMAIL,
    )
    app.refresh_from_db()
    assert app.last_contact_at == today - dt.timedelta(days=2)


def test_creating_older_event_does_not_move_last_contact_back(make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=1))
    ApplicationEvent.objects.create(
        application=app,
        date=today - dt.timedelta(days=20),
        event_type=ApplicationEvent.EventType.NOTE,
    )
    app.refresh_from_db()
    assert app.last_contact_at == today - dt.timedelta(days=1)


def test_creating_event_sets_last_contact_when_empty(make_application, today):
    app = make_application(last_contact_at=None)
    ApplicationEvent.objects.create(
        application=app, date=today, event_type=ApplicationEvent.EventType.CV_SENT
    )
    app.refresh_from_db()
    assert app.last_contact_at == today


def test_stale_queryset_matches_property(make_application, today):
    stale = make_application(last_contact_at=today - dt.timedelta(days=20))
    make_application(last_contact_at=today)
    make_application(status="rejected", applied_at=today - dt.timedelta(days=90))
    assert list(JobApplication.objects.stale()) == [stale]
    assert JobApplication.objects.not_stale().count() == 2
