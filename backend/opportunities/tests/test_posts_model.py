"""The post source's data model: additive fields with safe defaults for existing rows."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from opportunities.models import FetchRun, Opportunity, SearchPreferences, Source

pytestmark = pytest.mark.django_db


def test_existing_style_rows_default_to_a_job_without_contact():
    o = Opportunity.objects.create(source="getonboard", external_id="a", url="https://x.example/a", title="t")
    assert o.kind == "job" and o.contact_channel == "unknown"
    assert (o.author_name, o.author_headline, o.author_url, o.contact_value) == ("", "", "", "")


def test_the_post_source_key_exists_for_opportunities_and_runs():
    assert Source.LINKEDIN_POST == "linkedin_post"
    Opportunity.objects.create(
        source="linkedin_post", external_id="p", url="https://x.example/p", title="t", kind="post",
        author_name="Ana", contact_channel="email", contact_value="a@b.co",
    )
    assert FetchRun.objects.create(source="linkedin_post").source == "linkedin_post"


def test_post_queries_default_to_an_empty_list():
    assert SearchPreferences.load().post_queries == []


def test_the_migration_is_additive_and_old_rows_become_jobs():
    executor = MigrationExecutor(connection)
    migration = executor.loader.disk_migrations[("opportunities", "0007_linkedin_posts")]
    kinds = {type(op).__name__ for op in migration.operations}
    assert kinds <= {"AddField", "AlterField", "AddIndex"}
    added = {op.name for op in migration.operations if type(op).__name__ == "AddField"}
    assert {"kind", "author_name", "author_headline", "author_url", "contact_channel", "contact_value", "post_queries"} <= added
    defaults = {op.name: op.field.default for op in migration.operations if type(op).__name__ == "AddField"}
    assert defaults["kind"] == "job" and defaults["contact_channel"] == "unknown"
