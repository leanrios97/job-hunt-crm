"""Contacts as a decision-maker database: level, prospect status and their filters."""

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from tracker.models import Prospect

pytestmark = pytest.mark.django_db

CONTACTS = "/api/contacts/"


def ids(response):
    return sorted(item["id"] for item in response.json()["results"])


def names(response):
    return [item["full_name"] for item in response.json()["results"]]


@pytest.fixture
def prospect_for(make_company):
    def _make(contact):
        return Prospect.objects.create(
            company=contact.company or make_company(),
            contact=contact,
            segment=Prospect.Segment.STARTUP,
            channel=Prospect.Channel.EMAIL,
        )

    return _make


def test_create_contact_with_level(api):
    res = api.post(CONTACTS, {"full_name": "Ana", "level": "founder"}, format="json")
    assert res.status_code == 201, res.json()
    assert res.json()["level"] == "founder"
    assert res.json()["has_prospect"] is False


def test_level_defaults_to_blank_and_rejects_unknown_values(api):
    res = api.post(CONTACTS, {"full_name": "Ana"}, format="json")
    assert res.json()["level"] == ""
    res = api.post(CONTACTS, {"full_name": "Bob", "level": "emperor"}, format="json")
    assert res.status_code == 400
    assert "level" in res.json()


def test_has_prospect_reflects_linked_prospects(api, make_contact, prospect_for):
    ana = make_contact(full_name="Ana")
    bob = make_contact(full_name="Bob")
    prospect_for(ana)
    prospect_for(ana)  # Two prospects still mean a single row.
    listing = api.get(CONTACTS).json()["results"]
    assert {c["full_name"]: c["has_prospect"] for c in listing} == {"Ana": True, "Bob": False}
    assert api.get(f"{CONTACTS}{bob.id}/").json()["has_prospect"] is False
    patched = api.patch(f"{CONTACTS}{ana.id}/", {"level": "c_level"}, format="json").json()
    assert patched["has_prospect"] is True


def test_listing_does_not_query_prospects_per_contact(api, make_contact, prospect_for):
    for n in range(5):
        prospect_for(make_contact(full_name=f"Contact {n}"))
    with CaptureQueriesContext(connection) as queries:
        api.get(CONTACTS)
    # Count + page; no per-row prospect lookup.
    assert len(queries) == 2


def test_filter_by_one_or_many_levels(api, make_contact):
    founder = make_contact(full_name="F", level="founder")
    cto = make_contact(full_name="C", level="c_level")
    make_contact(full_name="R", level="recruiter")
    make_contact(full_name="Unset")
    assert ids(api.get(CONTACTS, {"level": "founder"})) == [founder.id]
    assert ids(api.get(CONTACTS, {"level": "founder,c_level"})) == sorted([founder.id, cto.id])
    assert ids(api.get(CONTACTS, {"level": ["founder", "c_level"]})) == sorted(
        [founder.id, cto.id]
    )
    assert api.get(CONTACTS, {"level": ""}).json()["count"] == 4


def test_filter_by_contacted(api, make_contact, prospect_for):
    reached = make_contact(full_name="Reached")
    pending = make_contact(full_name="Pending")
    prospect_for(reached)
    prospect_for(reached)
    assert ids(api.get(CONTACTS, {"contacted": "true"})) == [reached.id]
    assert ids(api.get(CONTACTS, {"contacted": "false"})) == [pending.id]
    assert api.get(CONTACTS).json()["count"] == 2


def test_order_by_level(api, make_contact):
    make_contact(full_name="T", level="tech_lead")
    make_contact(full_name="C", level="c_level")
    make_contact(full_name="F", level="founder")
    assert names(api.get(CONTACTS, {"ordering": "level"})) == ["C", "F", "T"]
    assert names(api.get(CONTACTS, {"ordering": "-level"})) == ["T", "F", "C"]


def test_nested_contact_summaries_include_the_level(api, make_contact, make_application):
    contact = make_contact(full_name="Ana", level="tech_lead")
    app = make_application(contacts=[contact])
    detail = api.get(f"/api/applications/{app.id}/").json()
    assert detail["contacts_detail"][0]["level"] == "tech_lead"
