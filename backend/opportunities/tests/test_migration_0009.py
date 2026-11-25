"""Migration 0009 (search settings, exclusion rules, english_level, rules_exempt, rule_evidence, rejected_by_rule),
run for real with the MigrationExecutor from 0008 over seeded rows, and back."""

from importlib import import_module

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

FROM = [("opportunities", "0008_billed_items_and_extraction")]
TO = [("opportunities", "0009_search_rules")]

migration = import_module("opportunities.migrations.0009_search_rules")

NEW_COLUMNS = {
    "opportunities_opportunity": {"english_level", "rules_exempt", "rule_evidence"},
    "opportunities_searchpreferences": {
        "max_english_level", "english_unspecified", "blocked_phrases", "blocked_companies", "max_age_days",
        "jobs_limit_per_keyword", "max_keywords_per_run", "posts_per_query", "posts_max_queries",
    },
    "opportunities_fetchrun": {"rejected_by_rule"},
}

pytestmark = pytest.mark.django_db(transaction=True, serialized_rollback=True)


def migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


def columns(table):
    with connection.cursor() as cursor:
        return {c.name for c in connection.introspection.get_table_description(cursor, table)}


@pytest.fixture
def at_0008():
    """The schema as it was before 0009; whatever the test does, the database ends at the latest."""
    apps = migrate(FROM)
    yield apps
    migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())


def seed_opportunity(apps, external_id="a"):
    return apps.get_model("opportunities", "Opportunity").objects.create(
        source="getonboard", external_id=external_id, url=f"https://x.example/{external_id}", title="t",
        description="Inglés avanzado",
    )


def test_it_follows_0008_and_only_adds_fields_and_one_data_step():
    assert migration.Migration.dependencies == FROM
    kinds = [op.__class__.__name__ for op in migration.Migration.operations]
    assert set(kinds) == {"AddField", "RunPython"} and kinds.count("RunPython") == 1


def test_it_imports_no_app_code():
    source = open(migration.__file__, encoding="utf-8").read()
    assert "opportunities.english" not in source and "from opportunities" not in source


def test_an_existing_preferences_row_gets_a2_and_every_default(at_0008):
    old = at_0008.get_model("opportunities", "SearchPreferences")
    old.objects.create(pk=1, keywords=["python"])
    old_row = seed_opportunity(at_0008)
    new_apps = migrate(TO)
    prefs = new_apps.get_model("opportunities", "SearchPreferences").objects.get(pk=1)
    assert prefs.max_english_level == "A2" and prefs.keywords == ["python"]
    assert prefs.english_unspecified == "allow" and prefs.blocked_phrases == [] and prefs.blocked_companies == []
    assert prefs.max_age_days is None and prefs.posts_per_query is None
    row = new_apps.get_model("opportunities", "Opportunity").objects.get(pk=old_row.pk)
    # Not backfilled: the detector is not run by the migration.
    assert row.english_level == "" and row.rules_exempt is False


def test_no_preferences_row_means_nothing_is_created(at_0008):
    new_apps = migrate(TO)
    assert not new_apps.get_model("opportunities", "SearchPreferences").objects.exists()


def test_code_from_before_the_migration_keeps_inserting_rows(at_0008):
    """A code rollback: the old models know none of the new columns, so their INSERTs leave them out.
    The database defaults must satisfy every NOT NULL one."""
    # The models as of 0009 (the current ones know later columns that 0009 does not have yet).
    apps = migrate(TO)
    FetchRun, Opportunity, SearchPreferences = (
        apps.get_model("opportunities", name) for name in ("FetchRun", "Opportunity", "SearchPreferences")
    )

    seed_opportunity(at_0008, "old-code")
    at_0008.get_model("opportunities", "FetchRun").objects.create(source="getonboard")
    at_0008.get_model("opportunities", "SearchPreferences").objects.create(pk=1, keywords=[])
    row = Opportunity.objects.get(external_id="old-code")
    assert (row.english_level, row.rules_exempt, row.rule_evidence) == ("", False, "")
    assert FetchRun.objects.get().rejected_by_rule == {}
    prefs = SearchPreferences.objects.get(pk=1)
    assert (prefs.max_english_level, prefs.english_unspecified, prefs.blocked_phrases, prefs.blocked_companies) == (
        "any", "allow", [], [],
    )


def test_the_migration_is_reversible_and_drops_the_new_columns(at_0008):
    migrate(TO)
    assert all(names <= columns(table) for table, names in NEW_COLUMNS.items())
    migrate(FROM)
    assert all(not (names & columns(table)) for table, names in NEW_COLUMNS.items())
    migrate(TO)
    assert all(names <= columns(table) for table, names in NEW_COLUMNS.items())
