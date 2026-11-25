"""Migration 0011 (dismiss_filters), run for real with the MigrationExecutor from 0010 over seeded rows,
and back. The backfill re-derives the failed filters of the rows dismissed as filtered_after_analysis
from what the row stores (the work mode and seniority the model extracted) against the CURRENT
preferences; a row nothing explains any more stays low_match."""

from importlib import import_module

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

FROM = [("opportunities", "0010_dismiss_category")]
TO = [("opportunities", "0011_dismiss_filters")]

migration = import_module("opportunities.migrations.0011_dismiss_filters")


def prefs(**kwargs):
    return {"work_modes": [], "seniorities": [], **kwargs}


@pytest.mark.parametrize(
    ("row", "preferences", "failures"),
    [
        ({"work_mode": "onsite", "seniority": ""}, prefs(work_modes=["remote"]),
         [{"filter": "work_mode", "expected": ["remote"], "found": "onsite"}]),
        ({"work_mode": "", "seniority": "junior"}, prefs(seniorities=["senior", "lead"]),
         [{"filter": "seniority", "expected": ["senior", "lead"], "found": "junior"}]),
        ({"work_mode": "hybrid", "seniority": "junior"}, prefs(work_modes=["remote"], seniorities=["senior"]),
         [{"filter": "work_mode", "expected": ["remote"], "found": "hybrid"},
          {"filter": "seniority", "expected": ["senior"], "found": "junior"}]),
        # Undeterminable: the value is unknown, or the current preferences accept it.
        ({"work_mode": "", "seniority": ""}, prefs(work_modes=["remote"], seniorities=["senior"]), []),
        ({"work_mode": "onsite", "seniority": "senior"}, prefs(), []),
        ({"work_mode": "remote", "seniority": "senior"}, prefs(work_modes=["remote"], seniorities=["senior"]), []),
    ],
)
def test_failures_are_recomputed_from_the_stored_fields(row, preferences, failures):
    assert migration.failures(row["work_mode"], row["seniority"], preferences) == failures


@pytest.mark.parametrize(
    ("failures", "category"),
    [
        ([{"filter": "seniority"}], "seniority"),
        ([{"filter": "seniority"}, {"filter": "work_mode"}], "work_mode"),
        ([], "low_match"),
    ],
)
def test_the_category_is_the_primary_failure_or_low_match(failures, category):
    assert migration.category(failures) == category


def test_it_follows_0010_and_imports_no_app_code():
    assert migration.Migration.dependencies == FROM
    source = open(migration.__file__, encoding="utf-8").read()
    assert "from opportunities" not in source and "from .." not in source


pytestmark_db = pytest.mark.django_db(transaction=True, serialized_rollback=True)


def migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


@pytest.fixture
def at_0010():
    apps = migrate(FROM)
    yield apps
    migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())


def seed(apps, external_id, **fields):
    return apps.get_model("opportunities", "Opportunity").objects.create(
        source="linkedin_post", kind="post", external_id=external_id, url=f"https://x.example/{external_id}",
        title="t", **fields,
    )


def filtered(apps, external_id, **fields):
    return seed(
        apps, external_id, status="dismissed", dismiss_reason="filtered_after_analysis", dismiss_category="low_match",
        **fields,
    )


def save_prefs(apps, **fields):
    apps.get_model("opportunities", "SearchPreferences").objects.create(pk=1, **fields)


@pytestmark_db
def test_the_backfill_rederives_the_filters_and_leaves_the_rest_alone(at_0010):
    apps = at_0010
    save_prefs(apps, work_modes=["remote"], seniorities=["senior"])
    filtered(apps, "mode", work_mode="onsite", seniority="senior")
    filtered(apps, "level", work_mode="remote", seniority="junior")
    filtered(apps, "both", work_mode="hybrid", seniority="junior")
    filtered(apps, "unknown", work_mode="", seniority="")
    filtered(apps, "accepted", work_mode="remote", seniority="senior")
    # A user who picked "low match" by hand, and an automatic reason of another kind: untouched.
    seed(apps, "manual", status="dismissed", dismiss_reason="no me cierra", dismiss_category="low_match", work_mode="onsite")
    seed(apps, "rule", status="dismissed", dismiss_reason="english_required", dismiss_category="english", work_mode="onsite")
    seed(apps, "new", status="new", work_mode="onsite")
    before = dict(apps.get_model("opportunities", "Opportunity").objects.values_list("external_id", "updated_at"))
    apps = migrate(TO)
    Opportunity = apps.get_model("opportunities", "Opportunity")
    rows = {o.external_id: o for o in Opportunity.objects.all()}
    assert {k: o.dismiss_category for k, o in rows.items()} == {
        "mode": "work_mode", "level": "seniority", "both": "work_mode", "unknown": "low_match", "accepted": "low_match",
        "manual": "low_match", "rule": "english", "new": "",
    }
    assert rows["both"].dismiss_filters == [
        {"filter": "work_mode", "expected": ["remote"], "found": "hybrid"},
        {"filter": "seniority", "expected": ["senior"], "found": "junior"},
    ]
    assert all(rows[k].dismiss_filters == [] for k in ("unknown", "accepted", "manual", "rule", "new"))
    # The reason code is kept for compatibility, and updated_at is not touched.
    assert {o.dismiss_reason for k, o in rows.items() if k in ("mode", "level", "both")} == {"filtered_after_analysis"}
    assert {k: o.updated_at for k, o in rows.items()} == before


@pytestmark_db
def test_without_saved_preferences_nothing_can_be_determined(at_0010):
    filtered(at_0010, "mode", work_mode="onsite")
    apps = migrate(TO)
    row = apps.get_model("opportunities", "Opportunity").objects.get()
    assert (row.dismiss_category, row.dismiss_filters) == ("low_match", [])


@pytestmark_db
def test_the_backfill_is_idempotent_and_keeps_filters_already_set(at_0010):
    save_prefs(at_0010, work_modes=["remote"])
    filtered(at_0010, "mode", work_mode="onsite")
    apps = migrate(TO)
    Opportunity = apps.get_model("opportunities", "Opportunity")
    kept = [{"filter": "location", "expected": ["argentina"], "found": "chile"}]
    Opportunity.objects.update(dismiss_category="location", dismiss_filters=kept)
    migration.backfill(apps, None)
    row = Opportunity.objects.get()
    assert (row.dismiss_category, row.dismiss_filters) == ("location", kept)


@pytestmark_db
def test_it_migrates_back_to_low_match(at_0010):
    save_prefs(at_0010, work_modes=["remote"])
    filtered(at_0010, "mode", work_mode="onsite")
    seed(at_0010, "rule", status="dismissed", dismiss_reason="english_required", dismiss_category="english")
    migrate(TO)
    apps = migrate(FROM)
    Opportunity = apps.get_model("opportunities", "Opportunity")
    assert dict(Opportunity.objects.values_list("external_id", "dismiss_category")) == {"mode": "low_match", "rule": "english"}
    with connection.cursor() as cursor:
        names = {c.name for c in connection.introspection.get_table_description(cursor, "opportunities_opportunity")}
    assert "dismiss_filters" not in names
