"""Migration 0012 (historical work mode), run for real with the MigrationExecutor from 0011 over seeded
rows, and back. The hybrid postings dismissed while the preferences accepted only remote work stayed
low_match after 0011 (hybrid is accepted now, so nothing failed against the current preferences): they
get the work mode failure they had back, marked historical (it failed under a past preference)."""

from importlib import import_module

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

FROM = [("opportunities", "0011_dismiss_filters")]
TO = [("opportunities", "0012_historical_work_mode")]
HISTORICAL = [{"filter": "work_mode", "expected": ["remote"], "found": "hybrid", "historical": True}]

migration = import_module("opportunities.migrations.0012_historical_work_mode")


def test_it_follows_0011_and_imports_no_app_code():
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
def at_0011():
    apps = migrate(FROM)
    yield apps
    migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())


def seed(apps, external_id, **fields):
    return apps.get_model("opportunities", "Opportunity").objects.create(
        source="linkedin_post", kind="post", external_id=external_id, url=f"https://x.example/{external_id}",
        title="t", **fields,
    )


def filtered(apps, external_id, **fields):
    defaults = {"status": "dismissed", "dismiss_reason": "filtered_after_analysis", "dismiss_category": "low_match"}
    return seed(apps, external_id, **{**defaults, **fields})


def state(apps):
    rows = apps.get_model("opportunities", "Opportunity").objects.all()
    return {o.external_id: (o.dismiss_category, o.dismiss_filters) for o in rows}


SENIORITY = [{"filter": "seniority", "expected": ["senior"], "found": "junior"}]


def seed_mix(apps):
    filtered(apps, "hybrid", work_mode="hybrid", seniority="senior")
    filtered(apps, "hybrid2", work_mode="hybrid", seniority="")
    # Other low_match rows: another work mode, unknown, or already explained.
    filtered(apps, "remote", work_mode="remote", seniority="senior")
    filtered(apps, "unknown", work_mode="", seniority="")
    filtered(apps, "explained", work_mode="hybrid", dismiss_category="seniority", dismiss_filters=SENIORITY)
    filtered(apps, "low_with_filters", work_mode="hybrid", dismiss_filters=SENIORITY)
    # Not filtered_after_analysis: a manual low match and a rule, both hybrid.
    seed(apps, "manual", status="dismissed", dismiss_reason="no me cierra", dismiss_category="low_match", work_mode="hybrid")
    seed(apps, "rule", status="dismissed", dismiss_reason="english_required", dismiss_category="english", work_mode="hybrid")
    seed(apps, "new", status="new", work_mode="hybrid")


UNTOUCHED = {
    "remote": ("low_match", []),
    "unknown": ("low_match", []),
    "explained": ("seniority", SENIORITY),
    "low_with_filters": ("low_match", SENIORITY),
    "manual": ("low_match", []),
    "rule": ("english", []),
    "new": ("", []),
}


@pytestmark_db
def test_hybrid_low_match_rows_get_the_historical_work_mode_failure(at_0011):
    seed_mix(at_0011)
    before = dict(at_0011.get_model("opportunities", "Opportunity").objects.values_list("external_id", "updated_at"))
    apps = migrate(TO)
    assert state(apps) == {"hybrid": ("work_mode", HISTORICAL), "hybrid2": ("work_mode", HISTORICAL), **UNTOUCHED}
    Opportunity = apps.get_model("opportunities", "Opportunity")
    assert dict(Opportunity.objects.values_list("external_id", "updated_at")) == before
    assert set(Opportunity.objects.filter(external_id__startswith="hybrid").values_list("dismiss_reason", flat=True)) == {
        "filtered_after_analysis"
    }


@pytestmark_db
def test_it_is_idempotent(at_0011):
    seed_mix(at_0011)
    apps = migrate(TO)
    first = state(apps)
    migration.backfill(apps, None)
    assert state(apps) == first


@pytestmark_db
def test_it_migrates_back_to_low_match_and_only_those_rows(at_0011):
    seed_mix(at_0011)
    migrate(TO)
    apps = migrate(FROM)
    assert state(apps) == {"hybrid": ("low_match", []), "hybrid2": ("low_match", []), **UNTOUCHED}


@pytestmark_db
def test_the_insights_count_historical_failures_under_work_mode(at_0011, api):
    filtered(at_0011, "hybrid", work_mode="hybrid", dismissed_at="2026-11-04T12:00:00Z")
    migrate(TO)
    body = api.get("/api/opportunities/dismissals/insights/").json()
    assert body["by_filter"] == [{"filter": "work_mode", "count": 1, "share": 1.0}]
    assert body["filtered_total"] == 1
