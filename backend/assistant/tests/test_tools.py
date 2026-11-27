"""CRM tools the assistant can call: schemas, input validation and every handler."""

import datetime as dt
import json
from decimal import Decimal

import pytest

from assistant import tools
from tracker.models import (
    ApplicationEvent,
    ApplicationStatus,
    Company,
    Contact,
    JobApplication,
    Prospect,
    ProspectEvent,
)

pytestmark = pytest.mark.django_db


def call(tool_name, /, **arguments):
    """Run a tool and decode its JSON output."""
    outcome = tools.run_tool(tool_name, arguments)
    return outcome, json.loads(outcome.content)


def ok(tool_name, /, **arguments):
    outcome, data = call(tool_name, **arguments)
    assert not outcome.is_error, data
    return data


def error(tool_name, /, **arguments):
    outcome, data = call(tool_name, **arguments)
    assert outcome.is_error, data
    assert not outcome.mutated
    return data


@pytest.fixture
def make_prospect(make_company):
    def _make(**kwargs):
        kwargs.setdefault("company", make_company())
        kwargs.setdefault("segment", Prospect.Segment.STARTUP)
        kwargs.setdefault("channel", Prospect.Channel.EMAIL)
        return Prospect.objects.create(**kwargs)

    return _make


# --- Definitions ------------------------------------------------------------


def test_definitions_are_sorted_and_closed():
    definitions = tools.definitions()
    names = [d["name"] for d in definitions]
    assert names == sorted(names)
    assert len(names) == len(set(names))

    def closed(schema):
        if schema.get("type") == "object":
            assert schema.get("additionalProperties") is False, schema
            for prop in schema.get("properties", {}).values():
                closed(prop)
        if "items" in schema:
            closed(schema["items"])

    for definition in definitions:
        assert set(definition) == {"name", "description", "input_schema"}
        closed(definition["input_schema"])


def test_no_delete_tools():
    # The content and resume modules have their own confirmed delete tools
    # (content/tests/integrations, resume/tests/test_assistant_tools.py); the CRM core only
    # deletes contacts, also behind a confirmation.
    confirmed = ("delete_content_", "delete_profile_", "delete_cv_variant", "delete_contact")
    assert not [
        name for name in tools.TOOLS
        if ("delete" in name or "remove" in name) and not name.startswith(confirmed)
    ]


def test_every_delete_tool_requires_confirmation():
    for name, tool in tools.TOOLS.items():
        if name.startswith("delete_"):
            assert "confirm" in tool.input_schema["required"], name


def test_write_tools_are_flagged():
    # Content and resume tools are checked in their own modules' tests.
    from resume.integrations import assistant_tools as resume_tools

    resume_names = {n for n, t in tools.TOOLS.items() if t.handler.__module__ == resume_tools.__name__}
    writes = {
        name for name, tool in tools.TOOLS.items()
        if tool.writes and "content" not in name and name not in resume_names
    }
    assert writes == {
        "create_company", "update_company", "create_contact", "update_contact",
        "delete_contact", "create_application", "update_application", "add_application_event",
        "complete_next_action", "create_prospect", "update_prospect", "prospect_transition",
        "attach_to_application",
    }


# --- Input validation -------------------------------------------------------


def test_unknown_tool_is_an_error():
    data = error("drop_database")
    assert "Unknown tool" in data["error"]


def test_missing_required_field():
    data = error("get_application")
    assert "id" in data["error"]


def test_unexpected_field():
    data = error("get_application", id=1, foo="bar")
    assert "foo" in data["error"]


def test_wrong_type_and_enum():
    assert "id" in error("get_application", id="one")["error"]
    assert "id" in error("get_application", id=True)["error"]
    assert "action" in error("prospect_transition", id=1, action="explode")["error"]


def test_nullable_field_accepts_null(make_application):
    app = make_application(next_action="Call", next_action_due=dt.date(2030, 1, 1))
    data = ok("update_application", id=app.pk, next_action="", next_action_due=None)
    assert data["next_action_due"] is None


# --- Read tools -------------------------------------------------------------


def test_search_applications_filters(make_application, make_company, today):
    acme = make_company(name="Acme")
    first = make_application(company=acme, position_title="Python Developer")
    make_application(position_title="Designer", status="rejected")
    stale = make_application(
        position_title="Old one", applied_at=today - dt.timedelta(days=40)
    )

    assert [r["id"] for r in ok("search_applications", text="python")["results"]] == [first.pk]
    assert [r["id"] for r in ok("search_applications", company="acm")["results"]] == [first.pk]
    assert {r["id"] for r in ok("search_applications", status="applied")["results"]} == {
        first.pk, stale.pk,
    }
    assert [r["id"] for r in ok("search_applications", is_stale=True)["results"]] == [stale.pk]

    data = ok("search_applications")
    assert data["count"] == 3
    row = next(r for r in data["results"] if r["id"] == first.pk)
    assert row["company"] == "Acme"
    assert row["status"] == "applied"


def test_search_applications_limit(make_application):
    for _ in range(5):
        make_application()
    data = ok("search_applications", limit=2)
    assert data["count"] == 5
    assert len(data["results"]) == 2


def test_application_rows_carry_human_labels(make_application):
    app = make_application()
    row = ok("search_applications")["results"][0]
    assert row["status_label"] == "Applied"
    assert row["stage_reached_label"] == "None"
    assert ok("get_application", id=app.pk)["source_label"] == "LinkedIn"

    updated = ok("update_application", id=app.pk, status="interviewing")
    assert (updated["status"], updated["status_label"]) == ("interviewing", "Interviewing")


def test_application_rows_use_a_custom_catalog_label(make_application):
    ApplicationStatus.objects.filter(key="applied").update(label="Postulado")
    make_application()
    assert ok("search_applications")["results"][0]["status_label"] == "Postulado"


def test_prospect_rows_carry_human_labels(make_prospect):
    prospect = make_prospect()
    row = ok("get_prospect", id=prospect.pk)
    assert row["status_label"] == "Researched"
    assert row["segment_label"] == prospect.get_segment_display()
    assert row["channel_label"] == prospect.get_channel_display()


def test_get_application_includes_events(make_application, make_contact):
    contact = make_contact(full_name="Ana")
    app = make_application(contacts=[contact])
    ApplicationEvent.objects.create(
        application=app, contact=contact, event_type="call", description="Intro call"
    )
    data = ok("get_application", id=app.pk)
    assert data["position_title"] == "Backend Engineer"
    assert data["contacts"] == [{"id": contact.pk, "full_name": "Ana"}]
    assert data["events"][0]["event_type"] == "call"
    assert data["events"][0]["contact"] == "Ana"


def test_get_missing_application():
    assert "not found" in error("get_application", id=999)["error"]


def test_search_and_get_company(make_company, make_application, make_contact, make_prospect):
    acme = make_company(name="Acme", industry="Fintech")
    make_company(name="Globex")
    make_application(company=acme)
    make_contact(full_name="Bob", company=acme)
    make_prospect(company=acme)

    results = ok("search_companies", text="fin")["results"]
    assert [r["name"] for r in results] == ["Acme"]
    assert results[0]["application_count"] == 1

    data = ok("get_company", id=acme.pk)
    assert data["name"] == "Acme"
    assert len(data["applications"]) == 1
    assert data["contacts"][0]["full_name"] == "Bob"
    assert len(data["prospects"]) == 1


def test_search_and_get_contact(make_company, make_contact, make_application):
    acme = make_company(name="Acme")
    ana = make_contact(full_name="Ana Lopez", company=acme, email="ana@acme.test")
    make_contact(full_name="Zed")
    make_application(contacts=[ana])

    assert [r["full_name"] for r in ok("search_contacts", text="acme")["results"]] == [
        "Ana Lopez"
    ]
    assert [r["full_name"] for r in ok("search_contacts", company_id=acme.pk)["results"]] == [
        "Ana Lopez"
    ]
    data = ok("get_contact", id=ana.pk)
    assert data["company"] == "Acme"
    assert len(data["applications"]) == 1


def test_search_contacts_by_level_and_contacted(make_contact, make_prospect):
    founder = make_contact(full_name="Fia", level="founder")
    cto = make_contact(full_name="Cid", level="c_level")
    make_contact(full_name="Rex", level="recruiter")
    make_prospect(contact=cto)
    make_prospect(contact=cto)

    def found(**arguments):
        return [r["full_name"] for r in ok("search_contacts", **arguments)["results"]]

    assert found(level=["founder", "c_level"]) == ["Cid", "Fia"]
    assert found(level=["founder"]) == ["Fia"]
    assert found(contacted=True) == ["Cid"]
    assert found(contacted=False, level=["founder", "c_level"]) == ["Fia"]
    assert "level" in error("search_contacts", level=["emperor"])["error"]

    row = ok("get_contact", id=cto.pk)
    assert row["level"] == "c_level"
    assert row["level_label"] == "C-level"
    assert row["has_prospect"] is True
    assert [p["id"] for p in row["prospects"]] == sorted(
        cto.prospects.values_list("id", flat=True)
    )
    assert ok("get_contact", id=founder.pk)["has_prospect"] is False


def test_search_and_get_prospect(make_company, make_prospect, today):
    acme = make_company(name="Acme")
    due = make_prospect(
        company=acme, next_action="Follow up", next_action_due=today - dt.timedelta(days=1)
    )
    make_prospect(segment=Prospect.Segment.AGENCY)
    ProspectEvent.objects.create(prospect=due, event_type="note", description="Hi")

    assert [r["id"] for r in ok("search_prospects", text="acme")["results"]] == [due.pk]
    assert [r["id"] for r in ok("search_prospects", overdue=True)["results"]] == [due.pk]
    assert len(ok("search_prospects", segment="agency")["results"]) == 1
    assert len(ok("search_prospects", status="researched")["results"]) == 2

    data = ok("get_prospect", id=due.pk)
    assert data["company"] == "Acme"
    assert data["events"][0]["description"] == "Hi"


def test_dashboard_summary(make_application, today):
    make_application(applied_at=today - dt.timedelta(days=40))
    make_application(next_action="Send portfolio", next_action_due=today)
    data = ok("get_dashboard_summary")
    assert data["total"] == 2
    assert data["status_counts"]["applied"] == 2
    assert data["stale_count"] == 1
    assert data["next_actions_due_count"] == 1
    assert data["next_actions"][0]["next_action"] == "Send portfolio"


def test_list_catalog(catalog):
    data = ok("list_catalog")
    applied = next(s for s in data["statuses"] if s["key"] == "applied")
    assert applied["label"] == "Applied"
    assert {"key": "linkedin", "label": "LinkedIn", "is_active": True} in data["sources"]
    assert any(stage["key"] == "hr_interview" for stage in data["stages"])
    assert "call" in data["event_types"]
    assert "mark_sent" in data["prospect_actions"]


# --- Write tools: companies and contacts -----------------------------------


def test_create_and_update_company():
    outcome, data = call("create_company", name="Initech", industry="Software")
    assert outcome.mutated and not outcome.is_error
    company = Company.objects.get(pk=data["id"])
    assert company.industry == "Software"

    data = ok("update_company", id=company.pk, location="Cordoba")
    company.refresh_from_db()
    assert company.location == "Cordoba"
    assert company.industry == "Software"


def test_create_company_validation_error(make_company):
    make_company(name="Initech")
    data = error("create_company", name="Initech")
    assert "name" in data["error"]


def test_create_and_update_contact(make_company):
    acme = make_company(name="Acme")
    data = ok("create_contact", full_name="Carla", company_id=acme.pk, role="Recruiter")
    contact = Contact.objects.get(pk=data["id"])
    assert contact.company == acme

    ok("update_contact", id=contact.pk, email="carla@acme.test")
    contact.refresh_from_db()
    assert contact.email == "carla@acme.test"
    assert error("update_contact", id=contact.pk, email="not-an-email")["error"]["email"]


def test_create_and_update_contact_level():
    data = ok("create_contact", full_name="Fia", role="CTO & Co-founder", level="founder")
    assert data["level"] == "founder"
    assert data["has_prospect"] is False
    data = ok("update_contact", id=data["id"], level="")
    assert data["level"] == ""
    assert Contact.objects.get(pk=data["id"]).level == ""
    assert "level" in error("create_contact", full_name="X", level="emperor")["error"]


def test_delete_contact_needs_confirmation_and_reports_what_it_unlinks(
    make_contact, make_application, make_prospect
):
    ana = make_contact(full_name="Ana")
    app = make_application(contacts=[ana])
    prospect = make_prospect(contact=ana)
    event = ApplicationEvent.objects.create(application=app, contact=ana, event_type="call")

    assert "confirm" in error("delete_contact", id=ana.pk, confirm=False)["error"].lower()
    assert Contact.objects.filter(pk=ana.pk).exists()
    assert "not found" in error("delete_contact", id=999999, confirm=True)["error"]

    outcome, data = call("delete_contact", id=ana.pk, confirm=True)
    assert outcome.mutated and not outcome.is_error
    assert data["deleted"] is True and data["full_name"] == "Ana"
    assert data["applications_unlinked"] == [
        {"id": app.pk, "position_title": app.position_title, "company": app.company.name}
    ]
    assert data["prospects_unlinked"] == [{"id": prospect.pk, "company": prospect.company.name}]
    assert not Contact.objects.filter(pk=ana.pk).exists()
    # Everything that referenced the contact stays, without it.
    prospect.refresh_from_db()
    event.refresh_from_db()
    assert prospect.contact_id is None and event.contact_id is None
    assert app.contacts.count() == 0


# --- Write tools: applications ---------------------------------------------


def test_create_application(make_company, make_contact, catalog):
    acme = make_company(name="Acme")
    ana = make_contact()
    outcome, data = call(
        "create_application",
        company_id=acme.pk,
        position_title="Data Engineer",
        status="in_review",
        contact_ids=[ana.pk],
    )
    assert outcome.mutated and not outcome.is_error
    app = JobApplication.objects.get(pk=data["id"])
    assert app.status_id == "in_review"
    assert app.source_id == "linkedin"  # catalog default
    assert list(app.contacts.all()) == [ana]


def test_create_application_with_posting_data(make_company, catalog):
    data = ok(
        "create_application",
        company_id=make_company().pk,
        position_title="Data Engineer",
        salary_min=2000,
        salary_max=2800.5,
        salary_currency="USD",
        salary_period="monthly",
        work_mode="hybrid",
        location="Córdoba",
        seniority="senior",
        job_description="Python\nDjango",
    )
    app = JobApplication.objects.get(pk=data["id"])
    assert (app.salary_min, app.salary_max) == (2000, Decimal("2800.50"))
    assert (app.salary_currency, app.salary_period) == ("USD", "monthly")
    assert (app.work_mode, app.location, app.seniority) == ("hybrid", "Córdoba", "senior")
    assert app.job_description == "Python\nDjango"


def test_posting_enums_are_validated_by_the_schema(make_application):
    app = make_application()
    work_mode = error("update_application", id=app.pk, work_mode="moon")["error"]
    assert work_mode == 'work_mode must be one of: "", remote, hybrid, onsite.'
    seniority = error("update_application", id=app.pk, seniority="ceo")["error"]
    assert seniority.startswith("seniority must be one of")
    salary = error("update_application", id=app.pk, salary_min="lots")["error"]
    assert salary.startswith("salary_min must be of type number")
    assert error("update_application", id=app.pk, salary_min=True)["error"].startswith(
        "salary_min must be of type"
    )


def test_update_application_validates_salary_range(make_application):
    app = make_application()
    assert "salary_currency" in error("update_application", id=app.pk, salary_min=100)["error"]
    data = error(
        "update_application", id=app.pk, salary_min=300, salary_max=200, salary_currency="ARS"
    )
    assert "salary_max" in data["error"]


def test_update_application_clears_salary_with_null(make_application):
    app = make_application(salary_min=Decimal("10"), salary_currency="EUR")
    ok("update_application", id=app.pk, salary_min=None, salary_currency="")
    app.refresh_from_db()
    assert (app.salary_min, app.salary_currency) == (None, "")


def test_search_applications_by_work_mode_and_seniority(make_application):
    remote = make_application(work_mode="remote", seniority="senior")
    make_application(work_mode="onsite", seniority="senior")
    make_application(work_mode="remote", seniority="junior")
    found = ok("search_applications", work_mode="remote", seniority="senior")["results"]
    assert [r["id"] for r in found] == [remote.pk]


def test_get_application_returns_posting_data(make_application):
    app = make_application(
        salary_min=Decimal("2000"),
        salary_max=Decimal("2800"),
        salary_currency="USD",
        salary_period="monthly",
        work_mode="remote",
        location="CABA",
        seniority="lead",
        job_description="Build things",
        salary_expectation="3000",
    )
    data = ok("get_application", id=app.pk)
    assert Decimal(data["salary_min"]) == 2000
    assert Decimal(data["salary_max"]) == 2800
    assert data["salary_currency"] == "USD"
    assert data["salary_period"] == "monthly"
    assert data["work_mode"] == "remote"
    assert data["location"] == "CABA"
    assert data["seniority"] == "lead"
    assert data["job_description"] == "Build things"
    assert data["salary_expectation"] == "3000"


def test_create_application_requires_next_action_pair(make_company, catalog):
    data = error(
        "create_application",
        company_id=make_company().pk,
        position_title="X",
        next_action="Call back",
    )
    assert "next_action_due" in data["error"]


def test_update_application_logs_status_change(make_application):
    app = make_application()
    ok("update_application", id=app.pk, status="interviewing")
    app.refresh_from_db()
    assert app.status_id == "interviewing"
    note = app.events.get()
    assert note.description == "Status changed: applied → interviewing"


def test_update_application_rejects_unknown_status(make_application):
    app = make_application()
    assert "status" in error("update_application", id=app.pk, status="nope")["error"]


def test_add_application_event_touches_last_contact(make_application, today):
    app = make_application(applied_at=today - dt.timedelta(days=10))
    outcome, data = call(
        "add_application_event", application_id=app.pk, event_type="email",
        description="Sent follow-up",
    )
    assert outcome.mutated
    app.refresh_from_db()
    assert app.last_contact_at == today
    assert data["event_type"] == "email"


def test_complete_next_action(make_application, today):
    app = make_application(next_action="Send CV", next_action_due=today)
    ok("complete_next_action", application_id=app.pk)
    app.refresh_from_db()
    assert app.next_action == ""
    assert app.events.get().description == "Next step done: Send CV"
    assert "no next step" in error("complete_next_action", application_id=app.pk)["error"]


# --- Write tools: prospects -------------------------------------------------


def test_create_prospect_for_a_contact_and_find_it_by_contact(make_company, make_contact):
    acme = make_company(name="Acme")
    fia = make_contact(full_name="Fia", company=acme, level="founder")
    data = ok(
        "create_prospect", company_id=acme.pk, contact_id=fia.pk, segment="startup",
        channel="linkedin",
    )
    assert data["contact_id"] == fia.pk and data["contact"] == "Fia"
    unlinked = ok(
        "create_prospect", company_id=acme.pk, segment="startup", channel="email"
    )
    assert [r["id"] for r in ok("search_prospects", contact_id=fia.pk)["results"]] == [data["id"]]
    assert unlinked["contact_id"] is None
    assert "contact" in error(
        "create_prospect", company_id=acme.pk, contact_id=999999, segment="startup",
        channel="email",
    )["error"]


def test_create_and_update_prospect(make_company, today):
    acme = make_company()
    data = ok("create_prospect", company_id=acme.pk, segment="startup", channel="linkedin")
    prospect = Prospect.objects.get(pk=data["id"])
    assert prospect.status == "researched"

    ok("update_prospect", id=prospect.pk, hook="Saw your launch")
    prospect.refresh_from_db()
    assert prospect.hook == "Saw your launch"


def test_update_prospect_cannot_change_status(make_prospect):
    prospect = make_prospect()
    assert "status" in error("update_prospect", id=prospect.pk, status="sent")["error"]


def test_prospect_transitions(make_prospect, today):
    prospect = make_prospect()
    data = ok("prospect_transition", id=prospect.pk, action="mark_sent")
    assert data["status"] == "sent"
    data = ok("prospect_transition", id=prospect.pk, action="follow_up")
    assert data["status"] == "follow_up_1"
    data = ok("prospect_transition", id=prospect.pk, action="reply")
    assert data["status"] == "replied"
    data = ok("prospect_transition", id=prospect.pk, action="call")
    assert data["status"] == "call"
    data = ok("prospect_transition", id=prospect.pk, action="close", close_reason="not_now")
    assert data["status"] == "closed"
    assert data["close_reason"] == "not_now"


def test_prospect_transition_errors(make_prospect, today):
    prospect = make_prospect()
    assert "Cannot" in error("prospect_transition", id=prospect.pk, action="reply")["error"]["detail"]
    future = (today + dt.timedelta(days=3)).isoformat()
    data = error("prospect_transition", id=prospect.pk, action="mark_sent", date=future)
    assert "date" in data["error"]
    assert "close_reason" in error("prospect_transition", id=prospect.pk, action="close")["error"]


def test_prospect_convert(make_prospect, catalog):
    prospect = make_prospect()
    data = ok("prospect_transition", id=prospect.pk, action="convert", position_title="Dev")
    prospect.refresh_from_db()
    assert prospect.status == "closed"
    assert data["application_id"] == prospect.application_id
    assert "position_title" in error("prospect_transition", id=prospect.pk, action="convert")[
        "error"
    ]


# --- Outcome flags ----------------------------------------------------------


def test_read_tools_never_mutate(make_application):
    make_application()
    outcome, _ = call("search_applications")
    assert not outcome.mutated


def test_handler_crash_is_logged_and_hidden_from_the_model(monkeypatch, caplog):
    def boom(arguments):
        raise RuntimeError("kaboom secret")

    monkeypatch.setattr(tools.TOOLS["list_catalog"], "handler", boom)
    data = error("list_catalog")
    assert data["error"] == "Internal error while running the tool."
    assert "kaboom" in caplog.text
    assert any(record.exc_info for record in caplog.records)


@pytest.mark.parametrize(
    ("action", "extra"),
    [
        ("mark_sent", {"close_reason": "not_now"}),
        ("follow_up", {"position_title": "Dev"}),
        ("close", {"close_reason": "not_now", "position_title": "Dev"}),
        ("convert", {"position_title": "Dev", "date": "2026-01-01"}),
    ],
)
def test_prospect_transition_rejects_arguments_of_other_actions(make_prospect, catalog, action, extra):
    prospect = make_prospect()
    data = error("prospect_transition", id=prospect.pk, action=action, **extra)
    assert "does not apply" in data["error"]
    prospect.refresh_from_db()
    assert prospect.status == "researched"


def test_registry_is_a_package_with_named_modules():
    from assistant.tools import read, registry, rows, write  # noqa: F401

    assert tools.register_tool is registry.register_tool


def test_float_amounts_are_rounded_to_two_decimals(make_application):
    app = make_application()
    ok(
        "update_application",
        id=app.pk,
        salary_min=0.1 + 0.2,
        salary_max=1000.005,
        salary_currency="USD",
    )
    app.refresh_from_db()
    assert (app.salary_min, app.salary_max) == (Decimal("0.30"), Decimal("1000.01"))


def test_amount_descriptions_mention_two_decimals():
    from assistant.tools.write import APPLICATION_FIELDS

    for field in ("salary_min", "salary_max"):
        assert "up to 2 decimals" in APPLICATION_FIELDS[field]["description"]
