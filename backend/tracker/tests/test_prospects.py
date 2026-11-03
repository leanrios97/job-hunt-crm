"""Prospects: cold outreach to companies that have not published a job posting."""

import datetime as dt

import pytest
from django.db import IntegrityError, transaction

from tracker.models import JobApplication, Prospect, ProspectEvent

pytestmark = pytest.mark.django_db

PROSPECTS = "/api/prospects/"


def days(today, n):
    return today + dt.timedelta(days=n)


def url(prospect, action=""):
    pk = prospect if isinstance(prospect, int) else prospect.pk
    return f"{PROSPECTS}{pk}/{action + '/' if action else ''}"


@pytest.fixture
def make_prospect(db, make_company):
    def _make(**kwargs):
        if "company" not in kwargs:
            kwargs["company"] = make_company()
        kwargs.setdefault("segment", Prospect.Segment.STARTUP)
        kwargs.setdefault("channel", Prospect.Channel.EMAIL)
        return Prospect.objects.create(**kwargs)

    return _make


# --- Model ------------------------------------------------------------------


def test_new_prospect_defaults(make_prospect):
    prospect = make_prospect()
    assert prospect.status == Prospect.Status.RESEARCHED
    assert prospect.language == Prospect.Language.ES
    assert prospect.close_reason == ""
    assert prospect.application is None
    assert prospect.sent_at is None


def test_closed_without_reason_violates_the_db_constraint(make_prospect):
    prospect = make_prospect()
    with pytest.raises(IntegrityError), transaction.atomic():
        Prospect.objects.filter(pk=prospect.pk).update(status=Prospect.Status.CLOSED)


def test_reason_on_an_open_prospect_violates_the_db_constraint(make_prospect):
    prospect = make_prospect()
    with pytest.raises(IntegrityError), transaction.atomic():
        Prospect.objects.filter(pk=prospect.pk).update(close_reason=Prospect.CloseReason.NOT_NOW)


def test_prospect_event_does_not_touch_any_application(make_prospect, make_application, today):
    app = make_application(last_contact_at=None)
    prospect = make_prospect(company=app.company)
    ProspectEvent.objects.create(
        prospect=prospect, date=today, event_type=ProspectEvent.EventType.NOTE
    )
    app.refresh_from_db()
    assert app.last_contact_at is None


def test_one_application_links_to_at_most_one_prospect(make_prospect, make_application):
    app = make_application()
    make_prospect(application=app)
    with pytest.raises(IntegrityError), transaction.atomic():
        make_prospect(application=app)


def test_deleting_the_application_unlinks_the_prospect(make_prospect, make_application):
    app = make_application()
    prospect = make_prospect(application=app)
    app.delete()
    prospect.refresh_from_db()
    assert prospect.application is None


# --- CRUD -------------------------------------------------------------------


def test_create_prospect(api, make_company, make_contact):
    company = make_company(name="Acme")
    contact = make_contact(full_name="Jane", company=company)
    res = api.post(
        PROSPECTS,
        {
            "company": company.id,
            "contact": contact.id,
            "segment": "abroad",
            "channel": "x",
            "language": "en_written",
            "hook": "Their new product launch",
            "message": "Hi Jane",
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    body = res.json()
    assert body["status"] == "researched"
    assert body["company_name"] == "Acme"
    assert body["contact_detail"]["full_name"] == "Jane"
    assert body["close_reason"] == ""
    assert body["application"] is None
    assert body["next_action_overdue"] is False


def test_company_is_required(api):
    res = api.post(PROSPECTS, {"segment": "startup", "channel": "email"}, format="json")
    assert res.status_code == 400
    assert "company" in res.json()


def test_unknown_choice_is_rejected(api, make_company):
    res = api.post(
        PROSPECTS,
        {"company": make_company().id, "segment": "enterprise", "channel": "email"},
        format="json",
    )
    assert res.status_code == 400
    assert "segment" in res.json()


def test_status_is_not_writable_through_crud(api, make_prospect):
    prospect = make_prospect()
    res = api.patch(url(prospect), {"status": "replied", "hook": "New"}, format="json")
    assert res.status_code == 200
    prospect.refresh_from_db()
    assert prospect.status == Prospect.Status.RESEARCHED
    assert prospect.hook == "New"


def test_next_action_and_due_go_together(api, make_prospect, today):
    prospect = make_prospect()
    res = api.patch(url(prospect), {"next_action_due": today.isoformat()}, format="json")
    assert res.status_code == 400
    assert "next_action" in res.json()


def test_filters(api, make_prospect, make_company):
    acme = make_company(name="Acme")
    a = make_prospect(company=acme, segment="agency", channel="linkedin")
    b = make_prospect(segment="startup", channel="email")
    Prospect.objects.filter(pk=b.pk).update(status="sent")

    def ids(query):
        return sorted(p["id"] for p in api.get(f"{PROSPECTS}?{query}").json()["results"])

    assert ids("segment=agency") == [a.id]
    assert ids("channel=email") == [b.id]
    assert ids("status=sent") == [b.id]
    assert ids("status=researched,sent") == sorted([a.id, b.id])
    assert ids(f"company={acme.id}") == [a.id]


def test_search(api, make_prospect, make_company, make_contact):
    company = make_company(name="Globex")
    contact = make_contact(full_name="Hank Scorpio")
    a = make_prospect(company=company)
    b = make_prospect(contact=contact)
    c = make_prospect(hook="Raised a Series A")
    d = make_prospect(notes="Met at a meetup")
    make_prospect()

    def ids(term):
        return [p["id"] for p in api.get(f"{PROSPECTS}?search={term}").json()["results"]]

    assert ids("globex") == [a.id]
    assert ids("scorpio") == [b.id]
    assert ids("series") == [c.id]
    assert ids("meetup") == [d.id]


def test_deleting_a_company_with_prospects_is_refused(api, make_prospect):
    prospect = make_prospect()
    res = api.delete(f"/api/companies/{prospect.company_id}/")
    assert res.status_code == 409


# --- Nested events ----------------------------------------------------------


def test_nested_events_get_and_post(api, make_prospect, make_contact, today):
    prospect = make_prospect()
    other = make_prospect()
    ProspectEvent.objects.create(prospect=other, event_type="note", description="Other")
    contact = make_contact()
    res = api.post(
        url(prospect, "events"),
        {"event_type": "note", "description": "Liked a post", "contact": contact.id},
        format="json",
    )
    assert res.status_code == 201, res.json()
    assert res.json()["date"] == today.isoformat()
    assert res.json()["contact_name"] == contact.full_name

    events = api.get(url(prospect, "events")).json()
    assert [e["description"] for e in events] == ["Liked a post"]


# --- Transitions ------------------------------------------------------------


def test_mark_sent_defaults_to_today(api, make_prospect, today):
    prospect = make_prospect()
    res = api.post(url(prospect, "mark-sent"), {}, format="json")
    assert res.status_code == 200, res.json()
    body = res.json()
    assert body["status"] == "sent"
    assert body["sent_at"] == today.isoformat()
    assert body["next_action_due"] == days(today, 5).isoformat()
    assert body["next_action"] == "Follow up"


def test_mark_sent_accepts_a_past_date(api, make_prospect, today):
    prospect = make_prospect()
    sent = days(today, -10)
    res = api.post(url(prospect, "mark-sent"), {"date": sent.isoformat()}, format="json")
    assert res.status_code == 200, res.json()
    prospect.refresh_from_db()
    assert prospect.sent_at == sent
    assert prospect.next_action_due == days(sent, 5)
    assert prospect.next_action_overdue is True


def test_transition_dates_cannot_be_in_the_future(api, make_prospect, today):
    prospect = make_prospect()
    res = api.post(url(prospect, "mark-sent"), {"date": days(today, 1).isoformat()}, format="json")
    assert res.status_code == 400
    assert "date" in res.json()


def test_mark_sent_logs_an_event(api, make_prospect, today):
    prospect = make_prospect()
    api.post(url(prospect, "mark-sent"), {"date": days(today, -2).isoformat()}, format="json")
    event = prospect.events.get()
    assert event.event_type == ProspectEvent.EventType.SENT
    assert event.date == days(today, -2)


def test_mark_sent_only_from_researched(api, make_prospect):
    prospect = make_prospect()
    api.post(url(prospect, "mark-sent"), {}, format="json")
    res = api.post(url(prospect, "mark-sent"), {}, format="json")
    assert res.status_code == 400
    assert prospect.events.count() == 1


def test_follow_ups(api, make_prospect, today):
    prospect = make_prospect()
    api.post(url(prospect, "mark-sent"), {"date": days(today, -20).isoformat()}, format="json")

    first = days(today, -14)
    res = api.post(url(prospect, "follow-up"), {"date": first.isoformat()}, format="json")
    assert res.status_code == 200, res.json()
    body = res.json()
    assert body["status"] == "follow_up_1"
    assert body["follow_up_1_at"] == first.isoformat()
    assert body["next_action_due"] == days(first, 7).isoformat()

    res = api.post(url(prospect, "follow-up"), {}, format="json")
    body = res.json()
    assert body["status"] == "follow_up_2"
    assert body["follow_up_2_at"] == today.isoformat()
    assert body["next_action_due"] == days(today, 10).isoformat()
    assert body["next_action"] == "Close if no reply"

    assert api.post(url(prospect, "follow-up"), {}, format="json").status_code == 400
    types = sorted(prospect.events.values_list("event_type", flat=True))
    assert types == ["follow_up", "follow_up", "sent"]


def test_follow_up_requires_a_sent_message(api, make_prospect):
    assert api.post(url(make_prospect(), "follow-up"), {}, format="json").status_code == 400


def test_got_reply_then_call(api, make_prospect, today):
    prospect = make_prospect()
    api.post(url(prospect, "mark-sent"), {}, format="json")

    res = api.post(url(prospect, "reply"), {}, format="json")
    assert res.status_code == 200, res.json()
    body = res.json()
    assert body["status"] == "replied"
    assert body["next_action"] == "Answer the reply"
    assert body["next_action_due"] == today.isoformat()

    res = api.post(url(prospect, "call"), {}, format="json")
    body = res.json()
    assert body["status"] == "call"
    assert body["next_action"] == ""
    assert body["next_action_due"] is None
    types = list(prospect.events.order_by("id").values_list("event_type", flat=True))
    assert types == ["sent", "reply", "call"]


def test_reply_requires_a_sent_message(api, make_prospect):
    assert api.post(url(make_prospect(), "reply"), {}, format="json").status_code == 400


def test_close_requires_a_reason_and_clears_the_due_date(api, make_prospect):
    prospect = make_prospect()
    api.post(url(prospect, "mark-sent"), {}, format="json")

    assert api.post(url(prospect, "close"), {}, format="json").status_code == 400
    res = api.post(url(prospect, "close"), {"close_reason": "converted"}, format="json")
    assert res.status_code == 400  # converting goes through /convert/

    res = api.post(url(prospect, "close"), {"close_reason": "no_reply"}, format="json")
    assert res.status_code == 200, res.json()
    body = res.json()
    assert body["status"] == "closed"
    assert body["close_reason"] == "no_reply"
    assert body["next_action"] == ""
    assert body["next_action_due"] is None
    assert prospect.events.filter(event_type="closed").exists()

    assert api.post(url(prospect, "close"), {"close_reason": "not_now"}, format="json").status_code == 400


def test_transition_on_unknown_prospect_is_404(api):
    assert api.post(url(999, "mark-sent"), {}, format="json").status_code == 404


# --- Convert ----------------------------------------------------------------


def test_convert_creates_an_application(api, make_prospect, make_contact, catalog, today):
    contact = make_contact(full_name="Jane")
    prospect = make_prospect(contact=contact)
    res = api.post(url(prospect, "convert"), {"position_title": "Backend Dev"}, format="json")
    assert res.status_code == 201, res.json()
    app = JobApplication.objects.get()
    assert res.json()["id"] == app.id
    assert app.company_id == prospect.company_id
    assert app.position_title == "Backend Dev"
    assert app.source_id == "outreach"
    assert app.status_id == "applied"
    assert app.applied_at == today
    assert list(app.contacts.all()) == [contact]

    prospect.refresh_from_db()
    assert prospect.application == app
    assert prospect.status == Prospect.Status.CLOSED
    assert prospect.close_reason == Prospect.CloseReason.CONVERTED
    assert prospect.next_action_due is None
    assert prospect.events.filter(event_type="converted").exists()


def test_convert_requires_a_position_title(api, make_prospect, catalog):
    prospect = make_prospect()
    res = api.post(url(prospect, "convert"), {"position_title": "  "}, format="json")
    assert res.status_code == 400
    assert "position_title" in res.json()
    assert not JobApplication.objects.exists()


def test_convert_is_idempotent(api, make_prospect, catalog):
    prospect = make_prospect()
    first = api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    second = api.post(url(prospect, "convert"), {"position_title": "Other"}, format="json")
    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]
    assert second.json()["position_title"] == "Dev"
    assert JobApplication.objects.count() == 1
    assert prospect.events.filter(event_type="converted").count() == 1


def test_convert_reuses_an_existing_outreach_source(api, make_prospect, catalog):
    from tracker.models import ApplicationSource

    ApplicationSource.objects.create(key="outreach", label="Cold outreach")
    api.post(url(make_prospect(), "convert"), {"position_title": "Dev"}, format="json")
    assert ApplicationSource.objects.filter(key="outreach").count() == 1
    assert ApplicationSource.objects.get(key="outreach").label == "Cold outreach"


def test_convert_without_contact(api, make_prospect, catalog):
    prospect = make_prospect()
    api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    assert not JobApplication.objects.get().contacts.exists()


# --- End-to-end scenario ----------------------------------------------------


def test_initech_outreach_scenario(api, make_company, make_contact, catalog, today):
    """Initech Labs, Jane Doe (CEO): sent 10 days ago, reminded, converted once."""
    company = make_company(name="Initech Labs")
    contact = make_contact(full_name="Jane Doe", role="CEO", company=company)
    res = api.post(
        PROSPECTS,
        {
            "company": company.id,
            "contact": contact.id,
            "segment": "agency",
            "channel": "linkedin",
            "language": "es",
            "hook": "Nearshore staffing for US clients",
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    prospect_id = res.json()["id"]

    sent = days(today, -10)
    res = api.post(url(prospect_id, "mark-sent"), {"date": sent.isoformat()}, format="json")
    assert res.status_code == 200, res.json()
    assert res.json()["next_action_due"] == days(sent, 5).isoformat()

    notifications = api.get("/api/notifications/").json()
    prospect_notes = [n for n in notifications["results"] if n["kind"] == "prospect_follow_up_due"]
    assert len(prospect_notes) == 1
    assert prospect_notes[0]["application"] is None
    assert prospect_notes[0]["prospect"]["id"] == prospect_id
    assert prospect_notes[0]["prospect"]["company_name"] == "Initech Labs"
    assert prospect_notes[0]["prospect"]["contact_name"] == "Jane Doe"
    assert prospect_notes[0]["reference_date"] == days(sent, 5).isoformat()

    res = api.post(url(prospect_id, "convert"), {"position_title": "Python Developer"}, format="json")
    assert res.status_code == 201, res.json()
    app = JobApplication.objects.get()
    assert (app.source_id, app.status_id, app.company_id) == ("outreach", "applied", company.id)
    assert list(app.contacts.all()) == [contact]

    again = api.post(url(prospect_id, "convert"), {"position_title": "Python Developer"}, format="json")
    assert again.status_code == 200
    assert again.json()["id"] == app.id
    assert JobApplication.objects.count() == 1

    # Closed by the conversion, so the reminder is gone.
    kinds = [n["kind"] for n in api.get("/api/notifications/").json()["results"]]
    assert "prospect_follow_up_due" not in kinds


# --- Convert guards ---------------------------------------------------------


def test_closed_prospect_cannot_convert(api, make_prospect, catalog):
    prospect = make_prospect(status="closed", close_reason="no_reply")
    res = api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    assert res.status_code == 400
    assert "closed" in res.json()["detail"][0]
    assert not JobApplication.objects.exists()


def test_converted_prospect_whose_application_was_deleted_cannot_convert_again(
    api, make_prospect, catalog
):
    prospect = make_prospect()
    api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    JobApplication.objects.get().delete()
    res = api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    assert res.status_code == 400
    assert not JobApplication.objects.exists()


@pytest.mark.parametrize("status", ["sent", "follow_up_2", "replied", "call"])
def test_any_open_status_may_convert(api, make_prospect, catalog, status):
    prospect = make_prospect(status=status)
    res = api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    assert res.status_code == 201


def test_convert_without_the_applied_status_is_a_400(api, make_prospect, catalog):
    from tracker.models import ApplicationStatus

    ApplicationStatus.objects.filter(key="applied").delete()
    prospect = make_prospect()
    res = api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    assert res.status_code == 400
    assert "applied" in res.json()["detail"][0]
    assert not JobApplication.objects.exists()
    prospect.refresh_from_db()
    assert prospect.status == Prospect.Status.RESEARCHED


def test_convert_failing_midway_leaves_no_orphan_application(make_prospect, catalog):
    from unittest import mock

    from tracker import prospects as service

    prospect = make_prospect()
    with mock.patch.object(service, "_apply", side_effect=RuntimeError("boom")):
        with pytest.raises(RuntimeError):
            service.convert(prospect.pk, "Dev")
    assert not JobApplication.objects.exists()
    prospect.refresh_from_db()
    assert (prospect.status, prospect.application_id) == (Prospect.Status.RESEARCHED, None)


# --- Read-only cadence fields -----------------------------------------------


def test_cadence_dates_are_read_only(api, make_prospect, today):
    prospect = make_prospect()
    res = api.patch(
        url(prospect),
        {
            "sent_at": today.isoformat(),
            "follow_up_1_at": today.isoformat(),
            "follow_up_2_at": today.isoformat(),
        },
        format="json",
    )
    assert res.status_code == 200
    prospect.refresh_from_db()
    assert (prospect.sent_at, prospect.follow_up_1_at, prospect.follow_up_2_at) == (None, None, None)


def test_closed_prospect_rejects_a_new_next_step(api, make_prospect, today):
    prospect = make_prospect(status="closed", close_reason="not_now")
    res = api.patch(
        url(prospect),
        {"next_action": "Ping again", "next_action_due": today.isoformat()},
        format="json",
    )
    assert res.status_code == 400
    assert "next_action" in res.json()


def test_closed_prospect_can_still_be_edited_without_a_next_step(api, make_prospect):
    prospect = make_prospect(status="closed", close_reason="not_now")
    res = api.patch(
        url(prospect), {"notes": "Try in Q2", "next_action": "", "next_action_due": None}, format="json"
    )
    assert res.status_code == 200, res.json()


def test_company_is_locked_once_converted(api, make_prospect, make_company, catalog):
    prospect = make_prospect()
    api.post(url(prospect, "convert"), {"position_title": "Dev"}, format="json")
    other = make_company()
    res = api.patch(url(prospect), {"company": other.id}, format="json")
    assert res.status_code == 400
    assert "company" in res.json()
    # Sending the same company back (a full form save) is fine.
    res = api.patch(url(prospect), {"company": prospect.company_id, "notes": "x"}, format="json")
    assert res.status_code == 200, res.json()


def test_company_can_change_before_conversion(api, make_prospect, make_company):
    prospect = make_prospect()
    other = make_company()
    assert api.patch(url(prospect), {"company": other.id}, format="json").status_code == 200


# --- Manual events ----------------------------------------------------------


@pytest.mark.parametrize("event_type", ["sent", "follow_up", "reply", "call", "closed", "converted"])
def test_manual_events_must_be_notes(api, make_prospect, event_type):
    prospect = make_prospect()
    res = api.post(url(prospect, "events"), {"event_type": event_type}, format="json")
    assert res.status_code == 400
    assert "event_type" in res.json()
    assert not prospect.events.exists()


def test_manual_event_date_cannot_be_in_the_future(api, make_prospect, today):
    prospect = make_prospect()
    res = api.post(
        url(prospect, "events"),
        {"event_type": "note", "date": days(today, 1).isoformat()},
        format="json",
    )
    assert res.status_code == 400
    assert "date" in res.json()


# --- Cadence date order -----------------------------------------------------


def _sent(api, prospect, date):
    res = api.post(url(prospect, "mark-sent"), {"date": date.isoformat()}, format="json")
    assert res.status_code == 200, res.json()


def test_follow_up_1_cannot_precede_the_send(api, make_prospect, today):
    prospect = make_prospect()
    _sent(api, prospect, days(today, -5))
    res = api.post(url(prospect, "follow-up"), {"date": days(today, -6).isoformat()}, format="json")
    assert res.status_code == 400
    assert "date" in res.json()
    # Same day is fine.
    res = api.post(url(prospect, "follow-up"), {"date": days(today, -5).isoformat()}, format="json")
    assert res.status_code == 200


def test_follow_up_2_cannot_precede_follow_up_1(api, make_prospect, today):
    prospect = make_prospect()
    _sent(api, prospect, days(today, -10))
    api.post(url(prospect, "follow-up"), {"date": days(today, -4).isoformat()}, format="json")
    res = api.post(url(prospect, "follow-up"), {"date": days(today, -5).isoformat()}, format="json")
    assert res.status_code == 400
    assert "date" in res.json()


@pytest.mark.parametrize("action", ["reply", "call"])
def test_reply_and_call_cannot_precede_the_send(api, make_prospect, today, action):
    prospect = make_prospect()
    _sent(api, prospect, days(today, -3))
    res = api.post(url(prospect, action), {"date": days(today, -4).isoformat()}, format="json")
    assert res.status_code == 400
    assert "date" in res.json()


# --- Time zone ----------------------------------------------------------------


def test_mark_sent_default_date_is_the_cordoba_date(api, make_prospect, settings):
    """01:30 UTC on Oct 28 is still Oct 27 in Córdoba (UTC-3)."""
    from unittest import mock

    from django.utils import timezone

    settings.TIME_ZONE = "America/Argentina/Cordoba"
    prospect = make_prospect()
    frozen = dt.datetime(2026, 10, 28, 1, 30, tzinfo=dt.UTC)
    with mock.patch.object(timezone, "now", return_value=frozen):
        res = api.post(url(prospect, "mark-sent"), {}, format="json")
    assert res.status_code == 200, res.json()
    assert res.json()["sent_at"] == "2026-10-27"
    assert res.json()["next_action_due"] == "2026-11-01"
