"""Outreach metrics per segment and per channel: sent, replied, call, converted, reply rate."""

import datetime as dt

import pytest

from tracker.models import Prospect, ProspectEvent

pytestmark = pytest.mark.django_db

URL = "/api/metrics/prospects/"


@pytest.fixture
def prospect(make_company, today):
    def _make(segment="startup", channel="email", sent=True, **kwargs):
        kwargs.setdefault("company", make_company())
        if sent:
            kwargs.setdefault("sent_at", today)
            kwargs.setdefault("status", Prospect.Status.SENT)
        return Prospect.objects.create(segment=segment, channel=channel, **kwargs)

    return _make


def get(api, **params):
    response = api.get(URL, params)
    assert response.status_code == 200, response.content
    return response.json()


def row(rows, key):
    return next(r for r in rows if r["key"] == key)


def counts(r):
    return (r["sent"], r["replied"], r["call"], r["converted"])


def test_counts_per_segment_and_channel(api, prospect):
    prospect("agency", "linkedin")
    prospect("agency", "linkedin", status=Prospect.Status.REPLIED)
    prospect("agency", "email", status=Prospect.Status.CALL)
    prospect(
        "startup", "email",
        status=Prospect.Status.CLOSED, close_reason=Prospect.CloseReason.CONVERTED,
    )
    prospect("startup", "email", sent=False)  # researched only: not sent

    body = get(api)
    agency = row(body["by_segment"], "agency")
    assert counts(agency) == (3, 2, 1, 0)
    assert agency["reply_rate"] == pytest.approx(2 / 3)
    assert counts(row(body["by_segment"], "startup")) == (1, 1, 0, 1)

    abroad = row(body["by_segment"], "abroad")
    assert counts(abroad) == (0, 0, 0, 0)
    assert abroad["reply_rate"] is None

    assert counts(row(body["by_channel"], "linkedin")) == (2, 1, 0, 0)
    assert counts(row(body["by_channel"], "email")) == (2, 2, 1, 1)
    assert [r["key"] for r in body["by_channel"]] == [c for c, _ in Prospect.Channel.choices]
    assert counts(body["overall"]) == (4, 3, 1, 1)
    assert body["overall"]["reply_rate"] == pytest.approx(3 / 4)


def test_reply_history_survives_a_later_close(api, prospect):
    """Replied, then closed as not interested: it still counts as replied."""
    p = prospect(status=Prospect.Status.CLOSED, close_reason=Prospect.CloseReason.NOT_INTERESTED)
    ProspectEvent.objects.create(prospect=p, event_type=ProspectEvent.EventType.REPLY)
    other = prospect(status=Prospect.Status.CLOSED, close_reason=Prospect.CloseReason.NO_REPLY)
    ProspectEvent.objects.create(prospect=other, event_type=ProspectEvent.EventType.CALL)
    ProspectEvent.objects.create(prospect=other, event_type=ProspectEvent.EventType.REPLY)
    assert counts(get(api)["overall"]) == (2, 2, 1, 0)


def test_period_filters_on_sent_date(api, prospect, today):
    prospect(sent_at=today - dt.timedelta(days=40))
    prospect()
    assert get(api, period="30")["overall"]["sent"] == 1
    assert get(api, period="all")["overall"]["sent"] == 2


def test_unknown_period_is_a_400(api):
    assert api.get(URL, {"period": "7"}).status_code == 400
