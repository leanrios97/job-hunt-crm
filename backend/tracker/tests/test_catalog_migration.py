"""Migrating from the TextChoices columns to the catalog FKs keeps every row's values."""

import datetime as dt

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [("tracker", "0002_notification")]
AFTER = [("tracker", "0005_catalog_foreign_keys")]

ROWS = [
    # (status, source, stage_reached)
    ("draft", "linkedin", "none"),
    ("applied", "indeed", "cv_screening"),
    ("in_review", "computrabajo", "hr_interview"),
    ("interviewing", "referral", "technical_interview"),
    ("technical_test", "company_site", "technical_test"),
    ("offer", "email", "final_interview"),
    ("hired", "other", "offer"),
    ("rejected", "linkedin", "none"),
    ("ghosted", "linkedin", "none"),
    ("withdrawn", "linkedin", "none"),
    # Not a known choice: must survive as an inactive catalog item.
    ("legacy_status", "legacy_source", "legacy_stage"),
    # An empty string cannot be a catalog key: it moves to an inactive "legacy_empty" item.
    ("", "", ""),
]


EMPTY_KEY = "legacy_empty"
EXPECTED = [tuple(v or EMPTY_KEY for v in row) for row in ROWS]


def migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_migration_maps_every_row_and_seeds_flags():
    old_apps = migrate(BEFORE)
    Company = old_apps.get_model("tracker", "Company")
    OldApplication = old_apps.get_model("tracker", "JobApplication")
    company = Company.objects.create(name="Acme")
    for status, source, stage in ROWS:
        OldApplication.objects.create(
            company=company,
            position_title=f"{status} role",
            status=status,
            source=source,
            stage_reached=stage,
            applied_at=dt.date(2026, 10, 1),
        )

    new_apps = migrate(AFTER)
    Application = new_apps.get_model("tracker", "JobApplication")
    Status = new_apps.get_model("tracker", "ApplicationStatus")
    Source = new_apps.get_model("tracker", "ApplicationSource")
    Stage = new_apps.get_model("tracker", "ApplicationStage")

    migrated = sorted(
        Application.objects.values_list("status_id", "source_id", "stage_reached_id")
    )
    assert migrated == sorted(EXPECTED)
    # Every FK resolves to a catalog row.
    assert Application.objects.filter(status__key__isnull=False).count() == len(ROWS)

    legacy = Status.objects.get(key="legacy_status")
    assert (legacy.is_active, legacy.counts_as_active, legacy.label) == (False, False, "legacy_status")
    assert Source.objects.get(key="legacy_source").is_active is False
    assert Stage.objects.get(key="legacy_stage").is_active is False
    for model in (Status, Source, Stage):
        assert not model.objects.filter(key="").exists()
        empty = model.objects.get(key=EMPTY_KEY)
        assert (empty.is_active, empty.label) == (False, "(empty)")

    active = set(Status.objects.filter(counts_as_active=True).values_list("key", flat=True))
    assert active == {"applied", "in_review", "interviewing", "technical_test", "offer"}

    # Reversible: back to plain columns with the same values.
    reverted_apps = migrate(BEFORE)
    Reverted = reverted_apps.get_model("tracker", "JobApplication")
    # (empty values come back as "legacy_empty": the blank was not a meaningful value)
    assert sorted(Reverted.objects.values_list("status", "source", "stage_reached")) == sorted(EXPECTED)

    migrate([("tracker", _latest())])


def _latest():
    executor = MigrationExecutor(connection)
    return max(name for app, name in executor.loader.graph.leaf_nodes() if app == "tracker")
