"""Human-readable dates are day-first (Argentine dd/mm/yyyy); API fields stay ISO."""

import datetime as dt

import pytest
from django.utils import formats, timezone

from tracker.models import ApplicationEvent

pytestmark = pytest.mark.django_db


def test_event_str_uses_day_first_date(make_application):
    app = make_application()
    event = ApplicationEvent.objects.create(application=app, event_type="note", date=dt.date(2026, 10, 7))
    assert str(event).endswith("on 07/10/2026")


def test_admin_dates_are_day_first():
    day = dt.date(2026, 10, 7)
    assert formats.date_format(day) == "07/10/2026"
    assert formats.date_format(day, "SHORT_DATE_FORMAT") == "07/10/2026"


def test_admin_datetimes_are_day_first_24h_in_local_time():
    moment = dt.datetime(2026, 10, 27, 23, 30, tzinfo=dt.timezone.utc)
    local = timezone.localtime(moment, timezone.get_default_timezone())
    assert formats.date_format(local, "DATETIME_FORMAT") == "27/10/2026 20:30"
    assert formats.date_format(local, "SHORT_DATETIME_FORMAT") == "27/10/2026 20:30"


def test_api_date_fields_stay_iso(api, make_application):
    app = make_application(applied_at=dt.date(2026, 10, 7))
    body = api.get(f"/api/applications/{app.id}/").json()
    assert body["applied_at"] == "2026-10-07"
