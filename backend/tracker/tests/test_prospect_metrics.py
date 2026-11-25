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


# --- Rates, follow-up effectiveness, comparison -------------------------------


def reply(p, date):
    return ProspectEvent.objects.create(
        prospect=p, event_type=ProspectEvent.EventType.REPLY, date=date
    )


def test_zero_sent_gives_null_rates_and_zero_counts(api, prospect):
    prospect(sent=False)
    overall = get(api)["overall"]
    assert counts(overall) == (0, 0, 0, 0)
    assert overall["reply_rate"] is None
    assert overall["converted_rate"] is None
    assert overall["call_rate"] is None
    assert overall["follow_up_1"] == {"sent": 0, "replied": 0, "rate": None}
    assert overall["follow_up_2"] == {"sent": 0, "replied": 0, "rate": None}


def test_no_prospects_at_all(api, db):
    body = get(api)
    assert body["overall"]["sent"] == 0
    assert all(r["reply_rate"] is None for r in body["by_channel"])


def test_converted_and_call_rates(api, prospect):
    prospect(status=Prospect.Status.CALL)
    prospect(status=Prospect.Status.CLOSED, close_reason=Prospect.CloseReason.CONVERTED)
    prospect()
    prospect()
    overall = get(api)["overall"]
    assert overall["converted_rate"] == pytest.approx(1 / 4)
    assert overall["call_rate"] == pytest.approx(1 / 4)


def test_call_event_counts_as_a_call_even_after_closing(api, prospect):
    p = prospect(status=Prospect.Status.CLOSED, close_reason=Prospect.CloseReason.NOT_NOW)
    ProspectEvent.objects.create(prospect=p, event_type=ProspectEvent.EventType.CALL)
    prospect()
    overall = get(api)["overall"]
    assert overall["call"] == 1
    assert overall["call_rate"] == pytest.approx(1 / 2)


def test_channel_breakdown_has_rates_per_channel(api, prospect):
    prospect(channel="x", status=Prospect.Status.CALL)
    prospect(channel="x")
    prospect(channel="other", status=Prospect.Status.REPLIED)
    by_channel = {r["key"]: r for r in get(api)["by_channel"]}
    assert by_channel["x"]["call_rate"] == pytest.approx(1 / 2)
    assert by_channel["x"]["reply_rate"] == pytest.approx(1 / 2)
    assert by_channel["other"]["reply_rate"] == 1.0
    assert by_channel["email"]["call_rate"] is None
    assert by_channel["email"]["converted_rate"] is None


def test_follow_up_effectiveness_attributes_replies_by_date(api, prospect, today):
    def day(n):
        return today - dt.timedelta(days=n)

    dates = dict(sent_at=day(20), follow_up_1_at=day(13), follow_up_2_at=day(3))
    p1 = prospect(**dates)
    reply(p1, day(10))  # between follow-ups: after follow-up 1
    p2 = prospect(**dates)
    reply(p2, day(3))  # on the follow-up 2 date: after follow-up 2
    p3 = prospect(**dates)
    reply(p3, day(15))  # before any follow-up: answers the first message
    p4 = prospect(sent_at=day(20), follow_up_1_at=day(13))
    reply(p4, day(13))  # on the follow-up 1 date, no second follow-up yet
    prospect(sent_at=day(20))  # no follow-ups at all

    overall = get(api)["overall"]
    assert overall["follow_up_1"] == {"sent": 4, "replied": 2, "rate": 0.5}
    assert overall["follow_up_2"] == {"sent": 3, "replied": 1, "rate": pytest.approx(1 / 3)}
    assert overall["sent"] == 5


def test_follow_up_ignores_note_events(api, prospect, today):
    p = prospect(sent_at=today - dt.timedelta(days=9), follow_up_1_at=today - dt.timedelta(days=5))
    ProspectEvent.objects.create(prospect=p, event_type=ProspectEvent.EventType.NOTE, date=today)
    assert get(api)["overall"]["follow_up_1"] == {"sent": 1, "replied": 0, "rate": 0.0}


def test_small_sample_flag(api, prospect):
    for _ in range(9):
        prospect()
    assert get(api)["overall"]["small_sample"] is True
    prospect()
    body = get(api)
    assert body["overall"]["small_sample"] is False
    assert row(body["by_channel"], "email")["small_sample"] is False
    assert row(body["by_channel"], "x")["small_sample"] is True


def test_previous_window_and_deltas(api, prospect, today):
    def day(n):
        return today - dt.timedelta(days=n)

    # period 30 = today-29..today; previous = today-59..today-30
    prospect(sent_at=day(29), status=Prospect.Status.REPLIED)
    prospect(sent_at=day(0))
    prospect(sent_at=day(30))  # previous, last day
    prospect(sent_at=day(59), status=Prospect.Status.REPLIED)  # previous, first day
    prospect(sent_at=day(60), status=Prospect.Status.REPLIED)  # before both
    body = get(api, period="30")
    assert (body["previous"]["since"], body["previous"]["until"]) == (
        day(59).isoformat(), day(30).isoformat()
    )
    assert body["overall"]["sent"] == 2
    assert body["previous"]["overall"]["sent"] == 2
    assert body["deltas"]["reply_rate"] == {
        "current": 0.5, "previous": 0.5, "absolute": 0.0, "pct_points": 0.0,
    }
    assert set(body["deltas"]) == {"reply_rate", "converted_rate", "call_rate"}


def test_deltas_are_null_when_the_previous_window_is_empty(api, prospect):
    prospect()
    body = get(api, period="30")
    assert body["previous"]["overall"]["sent"] == 0
    assert body["deltas"]["reply_rate"]["absolute"] is None
    assert body["deltas"]["reply_rate"]["pct_points"] is None


def test_all_period_has_no_previous_window(api, prospect):
    prospect()
    body = get(api, period="all")
    assert body["previous"] is None
    assert body["deltas"] is None


def test_prospect_queries_stay_constant(api, prospect, django_assert_max_num_queries):
    for _ in range(10):
        p = prospect()
        reply(p, p.sent_at)
    with django_assert_max_num_queries(8):
        get(api, period="30")

