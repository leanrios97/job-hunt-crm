"""Inferring a contact's decision-making level from the free-text role."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from tracker.contact_levels import level_from_role
from tracker.models import Contact


@pytest.mark.parametrize(
    ("role", "level"),
    [
        ("Founder", "founder"),
        ("Co-founder", "founder"),
        ("cofounder & CEO", "founder"),
        ("Cofundadora", "founder"),
        ("Fundador", "founder"),
        # Founder wins over C-level.
        ("CTO & Co-founder", "founder"),
        ("CEO", "c_level"),
        ("cto", "c_level"),
        ("COO", "c_level"),
        ("CPO at Acme", "c_level"),
        ("CIO", "c_level"),
        ("Chief Technology Officer", "c_level"),
        ("VP of Engineering", "eng_leader"),
        ("Vice President, Platform", "eng_leader"),
        ("Head of Engineering", "eng_leader"),
        ("Engineering Director", "eng_leader"),
        ("Directora de Tecnología", "eng_leader"),
        ("Tech Lead", "tech_lead"),
        ("Team Lead", "tech_lead"),
        ("Lead Engineer", "tech_lead"),
        ("Líder Técnico", "tech_lead"),
        ("LÍDER TÉCNICO", "tech_lead"),
        ("Technical Recruiter", "recruiter"),
        ("Talent Acquisition", "recruiter"),
        ("HR Business Partner", "recruiter"),
        ("Analista de RRHH", "recruiter"),
        ("People Partner", "recruiter"),
        ("Recruiting Coordinator", "recruiter"),
        ("Reclutadora IT", "recruiter"),
        # Talent and people heads are recruiting contacts, not engineering leaders.
        ("Head of Talent", "recruiter"),
        ("VP People", "recruiter"),
        ("Software Engineer", ""),
        ("", ""),
        (None, ""),
        # Whole words only: these merely contain a keyword's letters.
        ("Socio gerente", ""),
        ("Thread designer", ""),
        ("PeopleSoft consultant", ""),
    ],
)
def test_level_from_role(role, level):
    assert level_from_role(role) == level


def test_inferred_levels_are_valid_choices():
    roles = ["Founder", "CEO", "VP", "Tech Lead", "Recruiter"]
    assert {level_from_role(role) for role in roles} <= set(Contact.Level.values)


def test_contact_level_defaults_to_blank(make_contact):
    assert make_contact().level == ""


BEFORE = [("tracker", "0014_notification_content_kinds")]
AFTER = [("tracker", "0015_contact_level")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


def _latest():
    executor = MigrationExecutor(connection)
    return max(name for app, name in executor.loader.graph.leaf_nodes() if app == "tracker")


@pytest.mark.django_db(transaction=True)
def test_migration_backfills_level_from_role_and_reverses():
    try:
        old_apps = _migrate(BEFORE)
        OldContact = old_apps.get_model("tracker", "Contact")
        roles = {"Ana": "CTO & Co-founder", "Bob": "Head of Engineering", "Cy": "Developer", "Di": ""}
        for name, role in roles.items():
            OldContact.objects.create(full_name=name, role=role)

        new_apps = _migrate(AFTER)
        NewContact = new_apps.get_model("tracker", "Contact")
        assert dict(NewContact.objects.values_list("full_name", "level")) == {
            "Ana": "founder",
            "Bob": "eng_leader",
            "Cy": "",
            "Di": "",
        }

        reverted = _migrate(BEFORE).get_model("tracker", "Contact")
        assert reverted.objects.count() == 4
    finally:
        _migrate([("tracker", _latest())])
