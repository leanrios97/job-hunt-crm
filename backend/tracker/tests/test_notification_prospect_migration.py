"""Making Notification.application nullable (for prospect notifications) keeps every row."""

import datetime as dt

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor

from tracker.catalog import seed_catalog

BEFORE = [("tracker", "0007_local_date_defaults")]
AFTER = [("tracker", "0009_notification_prospect")]


def migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


def _latest():
    executor = MigrationExecutor(connection)
    return max(name for app, name in executor.loader.graph.leaf_nodes() if app == "tracker")


# No serialized_rollback: restoring the snapshot clashes with the content types that an
# earlier transactional test re-creates on flush, so this test seeds what it needs.
@pytest.mark.django_db(transaction=True)
def test_existing_notifications_survive_and_constraints_hold():
    try:
        old_apps = migrate(BEFORE)
        seed_catalog(
            old_apps.get_model("tracker", "ApplicationStatus"),
            old_apps.get_model("tracker", "ApplicationSource"),
            old_apps.get_model("tracker", "ApplicationStage"),
        )
        Company = old_apps.get_model("tracker", "Company")
        OldApplication = old_apps.get_model("tracker", "JobApplication")
        OldNotification = old_apps.get_model("tracker", "Notification")
        company = Company.objects.create(name="Acme")
        app = OldApplication.objects.create(
            company=company,
            position_title="Dev",
            status_id="applied",
            source_id="linkedin",
            stage_reached_id="none",
            applied_at=dt.date(2026, 9, 1),
        )
        rows = [
            ("stale_application", dt.date(2026, 9, 1), None),
            ("next_action_due", dt.date(2026, 10, 1), None),
            # A dismissed duplicate of an open one: allowed before, must stay allowed.
            ("next_action_due", dt.date(2026, 10, 1), dt.datetime(2026, 10, 2, tzinfo=dt.UTC)),
        ]
        for kind, reference_date, dismissed_at in rows:
            OldNotification.objects.create(
                application=app, kind=kind, reference_date=reference_date, dismissed_at=dismissed_at
            )

        new_apps = migrate(AFTER)
        Notification = new_apps.get_model("tracker", "Notification")
        Prospect = new_apps.get_model("tracker", "Prospect")

        survived = list(
            Notification.objects.order_by("id").values_list(
                "application_id", "prospect_id", "kind", "reference_date", "dismissed_at"
            )
        )
        assert survived == [(app.id, None, *row) for row in rows]

        # Neither target, or both: rejected by the check constraint.
        with pytest.raises(IntegrityError), transaction.atomic():
            Notification.objects.create(kind="stale_application", reference_date=dt.date(2026, 9, 2))
        prospect = Prospect.objects.create(company_id=company.id, segment="startup", channel="email")
        with pytest.raises(IntegrityError), transaction.atomic():
            Notification.objects.create(
                application_id=app.id,
                prospect=prospect,
                kind="prospect_follow_up_due",
                reference_date=dt.date(2026, 9, 2),
            )
        # The old idempotency constraint still holds for applications...
        with pytest.raises(IntegrityError), transaction.atomic():
            Notification.objects.create(
                application_id=app.id, kind="stale_application", reference_date=dt.date(2026, 9, 1)
            )
        # ...and the new one for prospects.
        Notification.objects.create(
            prospect=prospect, kind="prospect_follow_up_due", reference_date=dt.date(2026, 9, 2)
        )
        with pytest.raises(IntegrityError), transaction.atomic():
            Notification.objects.create(
                prospect=prospect, kind="prospect_follow_up_due", reference_date=dt.date(2026, 9, 2)
            )

        # Reversible with a prospect notification present: rolling back drops the
        # prospect-only rows (they cannot exist without an application) and keeps the rest.
        reverted_apps = migrate(BEFORE)
        Reverted = reverted_apps.get_model("tracker", "Notification")
        assert sorted(Reverted.objects.values_list("application_id", "kind", "reference_date")) == sorted(
            (app.id, kind, reference_date) for kind, reference_date, _ in rows
        )
    finally:
        # Later tests need the current schema, even when an assertion above failed.
        migrate([("tracker", _latest())])
