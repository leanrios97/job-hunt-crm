import datetime as dt

import pytest

from tracker.models import ApplicationEvent

pytestmark = pytest.mark.django_db

APPS = "/api/applications/"


def ids(response):
    return sorted(item["id"] for item in response.json()["results"])


# --- Companies & contacts -------------------------------------------------


def test_create_and_list_companies(api):
    res = api.post("/api/companies/", {"name": "Acme", "industry": "Fintech"}, format="json")
    assert res.status_code == 201
    listing = api.get("/api/companies/").json()
    assert listing["count"] == 1
    assert listing["results"][0]["name"] == "Acme"


def test_company_search(api, make_company):
    make_company(name="Globex")
    make_company(name="Initech")
    res = api.get("/api/companies/", {"search": "glob"})
    assert [c["name"] for c in res.json()["results"]] == ["Globex"]


def test_deleting_company_with_applications_returns_conflict(api, make_application):
    app = make_application()
    res = api.delete(f"/api/companies/{app.company_id}/")
    assert res.status_code == 409
    assert "applications" in res.json()["detail"]


def test_contacts_search_by_name_email_and_company(api, make_company, make_contact):
    acme = make_company(name="Acme")
    a = make_contact(full_name="Ana Torres", email="ana@acme.io", company=acme)
    b = make_contact(full_name="Bob Smith", email="bob@other.io")
    assert ids(api.get("/api/contacts/", {"search": "torres"})) == [a.id]
    assert ids(api.get("/api/contacts/", {"search": "other.io"})) == [b.id]
    assert ids(api.get("/api/contacts/", {"search": "acme"})) == [a.id]
    assert ids(api.get("/api/contacts/", {"company": acme.id})) == [a.id]


def test_contact_activity_lists_applications_and_events(
    api, make_contact, make_application, today
):
    contact = make_contact(full_name="Ana Torres")
    app = make_application(contacts=[contact])
    make_application()
    ApplicationEvent.objects.create(
        application=app,
        contact=contact,
        date=today,
        event_type=ApplicationEvent.EventType.CV_SENT,
        description="Sent CV v2",
    )
    res = api.get(f"/api/contacts/{contact.id}/activity/")
    assert res.status_code == 200
    body = res.json()
    assert [a["id"] for a in body["applications"]] == [app.id]
    assert body["events"][0]["description"] == "Sent CV v2"


# --- Applications ---------------------------------------------------------


def test_application_serializer_exposes_computed_fields(api, make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=15))
    data = api.get(f"{APPS}{app.id}/").json()
    assert data["days_since_last_contact"] == 15
    assert data["is_stale"] is True
    assert data["company_name"] == app.company.name


def test_create_application_with_contacts(api, make_company, make_contact):
    company = make_company()
    contact = make_contact()
    res = api.post(
        APPS,
        {
            "company": company.id,
            "position_title": "Python Developer",
            "source": "linkedin",
            "status": "applied",
            "applied_at": "2026-10-01",
            "contacts": [contact.id],
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    assert res.json()["contacts"] == [contact.id]


def test_patch_application_replaces_and_clears_contacts(api, make_application, make_contact):
    old = make_contact(full_name="Old Contact")
    ana = make_contact(full_name="Ana Torres", email="ana@acme.io")
    bob = make_contact(full_name="Bob Smith", email="bob@acme.io")
    app = make_application(contacts=[old])

    res = api.patch(f"{APPS}{app.id}/", {"contacts": [ana.id, bob.id]}, format="json")
    assert res.status_code == 200, res.json()
    assert sorted(res.json()["contacts"]) == sorted([ana.id, bob.id])
    assert {c["full_name"] for c in res.json()["contacts_detail"]} == {"Ana Torres", "Bob Smith"}
    assert set(app.contacts.values_list("id", flat=True)) == {ana.id, bob.id}

    res = api.patch(f"{APPS}{app.id}/", {"contacts": []}, format="json")
    assert res.status_code == 200, res.json()
    assert app.contacts.count() == 0


def test_patch_application_rejects_unknown_contact(api, make_application):
    app = make_application()
    res = api.patch(f"{APPS}{app.id}/", {"contacts": [999999]}, format="json")
    assert res.status_code == 400
    assert "contacts" in res.json()


def test_contact_can_be_created_without_email(api):
    # The application form requires an email in its quick-create dialog, but the model
    # keeps it optional so other flows (e.g. agency recruiters) can omit it.
    res = api.post("/api/contacts/", {"full_name": "No Email"}, format="json")
    assert res.status_code == 201, res.json()
    assert res.json()["email"] == ""


def test_filter_by_multiple_statuses(api, make_application):
    a = make_application(status="applied")
    b = make_application(status="interviewing")
    make_application(status="rejected")
    res = api.get(APPS, {"status": ["applied", "interviewing"]})
    assert ids(res) == sorted([a.id, b.id])


def test_filter_by_comma_separated_statuses(api, make_application):
    a = make_application(status="offer")
    make_application(status="rejected")
    assert ids(api.get(APPS, {"status": "offer,draft"})) == [a.id]


def test_filter_by_stage_source_and_company(api, make_application, make_company):
    acme = make_company(name="Acme")
    a = make_application(company=acme, source="referral", stage_reached="hr_interview")
    make_application(source="linkedin", stage_reached="cv_screening")
    assert ids(api.get(APPS, {"stage_reached": "hr_interview"})) == [a.id]
    assert ids(api.get(APPS, {"source": "referral"})) == [a.id]
    assert ids(api.get(APPS, {"company": acme.id})) == [a.id]


def test_filter_by_contact_id_and_name(api, make_application, make_contact):
    ana = make_contact(full_name="Ana Torres")
    a = make_application(contacts=[ana])
    make_application()
    assert ids(api.get(APPS, {"contact": ana.id})) == [a.id]
    assert ids(api.get(APPS, {"contact_name": "torr"})) == [a.id]


def test_filter_by_date_ranges(api, make_application, today):
    old = make_application(
        applied_at=today - dt.timedelta(days=40), last_contact_at=today - dt.timedelta(days=30)
    )
    new = make_application(applied_at=today - dt.timedelta(days=2), last_contact_at=today)
    after = (today - dt.timedelta(days=10)).isoformat()
    assert ids(api.get(APPS, {"applied_at_after": after})) == [new.id]
    assert ids(api.get(APPS, {"applied_at_before": after})) == [old.id]
    assert ids(api.get(APPS, {"last_contact_after": after})) == [new.id]
    assert ids(api.get(APPS, {"last_contact_before": after})) == [old.id]


def test_filter_is_stale(api, make_application, today):
    stale = make_application(last_contact_at=today - dt.timedelta(days=20))
    fresh = make_application(last_contact_at=today)
    assert ids(api.get(APPS, {"is_stale": "true"})) == [stale.id]
    assert ids(api.get(APPS, {"is_stale": "false"})) == [fresh.id]


def test_free_text_search_across_fields(api, make_application, make_company, make_contact):
    a = make_application(position_title="Django Engineer")
    b = make_application(company=make_company(name="Umbrella Corp"))
    c = make_application(contacts=[make_contact(full_name="Zoe Recruiter")])
    d = make_application(notes="Referred by a former colleague")
    assert ids(api.get(APPS, {"search": "django"})) == [a.id]
    assert ids(api.get(APPS, {"search": "umbrella"})) == [b.id]
    assert ids(api.get(APPS, {"search": "zoe"})) == [c.id]
    assert ids(api.get(APPS, {"search": "colleague"})) == [d.id]


def test_search_does_not_duplicate_rows_with_many_contacts(api, make_application, make_contact):
    app = make_application(
        contacts=[make_contact(full_name="Sam One"), make_contact(full_name="Sam Two")]
    )
    res = api.get(APPS, {"search": "sam"})
    assert res.json()["count"] == 1
    assert ids(res) == [app.id]


def test_ordering_by_applied_at(api, make_application, today):
    older = make_application(applied_at=today - dt.timedelta(days=5))
    newer = make_application(applied_at=today)
    res = api.get(APPS, {"ordering": "-applied_at"})
    assert [r["id"] for r in res.json()["results"]] == [newer.id, older.id]


def test_pagination_page_size_is_25(api, make_application):
    for _ in range(27):
        make_application()
    body = api.get(APPS).json()
    assert body["count"] == 27
    assert len(body["results"]) == 25


def test_page_size_query_param_for_lookup_lists(api, make_company):
    for _ in range(30):
        make_company()
    body = api.get("/api/companies/", {"page_size": 500}).json()
    assert len(body["results"]) == 30


# --- Events ---------------------------------------------------------------


def test_create_event_via_api_updates_application(api, make_application, today):
    app = make_application(last_contact_at=today - dt.timedelta(days=30))
    res = api.post(
        "/api/events/",
        {
            "application": app.id,
            "date": today.isoformat(),
            "event_type": "call",
            "description": "Phone screen",
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    app.refresh_from_db()
    assert app.last_contact_at == today


def test_filter_events(api, make_application, make_contact, today):
    contact = make_contact()
    app = make_application()
    other = make_application()
    e1 = ApplicationEvent.objects.create(
        application=app, contact=contact, date=today, event_type="cv_sent"
    )
    e2 = ApplicationEvent.objects.create(
        application=other, date=today - dt.timedelta(days=10), event_type="note"
    )
    assert ids(api.get("/api/events/", {"application": app.id})) == [e1.id]
    assert ids(api.get("/api/events/", {"contact": contact.id})) == [e1.id]
    assert ids(api.get("/api/events/", {"event_type": "note"})) == [e2.id]
    since = (today - dt.timedelta(days=5)).isoformat()
    assert ids(api.get("/api/events/", {"date_after": since})) == [e1.id]
    assert ids(api.get("/api/events/", {"date_before": since})) == [e2.id]


# --- Dashboard ------------------------------------------------------------


def test_dashboard_summary(api, make_application, today):
    a = make_application(status="applied", last_contact_at=today - dt.timedelta(days=20))
    make_application(status="interviewing", last_contact_at=today)
    make_application(status="rejected", applied_at=today - dt.timedelta(days=100))
    ApplicationEvent.objects.create(application=a, date=today, event_type="follow_up")

    body = api.get("/api/dashboard/").json()

    assert body["status_counts"]["applied"] == 1
    assert body["status_counts"]["interviewing"] == 1
    assert body["status_counts"]["rejected"] == 1
    assert body["status_counts"]["offer"] == 0
    assert body["total"] == 3
    # the follow_up event moved last contact to today, so nothing is stale now
    assert body["stale_count"] == 0
    assert len(body["applications_per_week"]) == 8
    assert sum(w["count"] for w in body["applications_per_week"]) == 2
    assert body["recent_events"][0]["event_type"] == "follow_up"


def test_dashboard_lists_stale_applications(api, make_application, today):
    stale = make_application(last_contact_at=today - dt.timedelta(days=30))
    body = api.get("/api/dashboard/").json()
    assert body["stale_count"] == 1
    assert body["stale_applications"][0]["id"] == stale.id


def test_choices_endpoint(api):
    body = api.get("/api/choices/").json()
    assert any(c["value"] == "applied" for c in body["status"])
    assert any(c["value"] == "computrabajo" for c in body["source"])
    assert any(c["value"] == "data_shared" for c in body["event_type"])


def test_dashboard_counts_every_catalog_status_in_order(api, make_application):
    from tracker.models import ApplicationStatus

    make_application(status="offer")
    counts = api.get("/api/dashboard/").json()["status_counts"]
    assert list(counts) == list(ApplicationStatus.objects.values_list("key", flat=True))
    assert counts["offer"] == 1


# --- Status change audit trail -------------------------------------------


def test_status_change_via_api_records_one_timeline_event(api, make_application, today):
    earlier = today - dt.timedelta(days=3)
    app = make_application(status="applied", last_contact_at=earlier)
    res = api.patch(f"{APPS}{app.id}/", {"status": "interviewing"}, format="json")
    assert res.status_code == 200, res.json()
    assert res.json()["status"] == "interviewing"
    events = list(ApplicationEvent.objects.filter(application=app))
    assert len(events) == 1
    assert events[0].event_type == "note"
    assert events[0].date == today
    assert events[0].description == "Status changed: applied → interviewing"
    # A status move is bookkeeping, not contact with the company.
    app.refresh_from_db()
    assert app.last_contact_at == earlier


def test_same_status_update_records_no_event(api, make_application):
    app = make_application(status="applied")
    res = api.patch(f"{APPS}{app.id}/", {"status": "applied", "notes": "x"}, format="json")
    assert res.status_code == 200
    assert not ApplicationEvent.objects.filter(application=app).exists()


def test_update_without_status_records_no_event(api, make_application):
    app = make_application(status="offer")
    res = api.patch(f"{APPS}{app.id}/", {"notes": "Negotiating"}, format="json")
    assert res.status_code == 200
    assert not ApplicationEvent.objects.filter(application=app).exists()


def test_creating_application_records_no_status_event(api, make_company):
    company = make_company()
    res = api.post(
        APPS,
        {"company": company.id, "position_title": "Dev", "status": "applied"},
        format="json",
    )
    assert res.status_code == 201, res.json()
    assert not ApplicationEvent.objects.exists()


def test_invalid_status_change_records_no_event(api, make_application):
    app = make_application(status="applied")
    res = api.patch(f"{APPS}{app.id}/", {"status": "bogus"}, format="json")
    assert res.status_code == 400
    assert not ApplicationEvent.objects.exists()
