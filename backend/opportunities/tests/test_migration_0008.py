"""Migration 0008: FetchRun.billed_items and Opportunity.extracted_at, with their backfills. The
data functions are called directly on the live app registry (the schema is already migrated)."""

import datetime as dt
from importlib import import_module

import pytest
from django.apps import apps
from django.utils import timezone

from opportunities.models import FetchRun, Opportunity

pytestmark = pytest.mark.django_db

migration = import_module("opportunities.migrations.0008_billed_items_and_extraction")


def run(source, fetched, **extra):
    return FetchRun.objects.create(source=source, fetched_count=fetched, finished_at=timezone.now(), **extra)


def test_the_new_columns_are_additive_with_safe_defaults():
    assert FetchRun().billed_items == 0
    assert Opportunity._meta.get_field("extracted_at").null is True
    assert migration.Migration.dependencies == [("opportunities", "0007_linkedin_posts")]


def test_billed_items_are_backfilled_for_the_apify_sources_only():
    jobs = run("linkedin", 191, ok=False, error_code="source_error")
    posts = run("linkedin_post", 12, ok=True)
    onboard = run("getonboard", 77, ok=True)
    migration.backfill_billed_items(apps, None)
    jobs.refresh_from_db(), posts.refresh_from_db(), onboard.refresh_from_db()
    assert (jobs.billed_items, posts.billed_items, onboard.billed_items) == (191, 12, 0)
    assert (jobs.fetched_count, posts.fetched_count, onboard.fetched_count) == (191, 12, 77)  # untouched


def test_extracted_at_is_backfilled_for_read_posts_only():
    analyzed_at = timezone.now() - dt.timedelta(days=1)
    fetched_at = timezone.now() - dt.timedelta(days=2)
    common = {"url": "https://x.example/1", "title": "t"}
    with_analysis = Opportunity.objects.create(
        source="linkedin_post", external_id="a", kind="post", ai_summary="Resumen", ai_analyzed_at=analyzed_at, fetched_at=fetched_at, **common
    )
    without_analysis_date = Opportunity.objects.create(
        source="linkedin_post", external_id="b", kind="post", ai_summary="Resumen", fetched_at=fetched_at, **common
    )
    unread_post = Opportunity.objects.create(source="linkedin_post", external_id="c", kind="post", **common)
    read_job = Opportunity.objects.create(source="linkedin", external_id="d", kind="job", ai_summary="Resumen", **common)
    migration.backfill_extracted_at(apps, None)
    for row in (with_analysis, without_analysis_date, unread_post, read_job):
        row.refresh_from_db()
    assert with_analysis.extracted_at == analyzed_at and without_analysis_date.extracted_at == fetched_at
    assert unread_post.extracted_at is None and read_job.extracted_at is None


def test_the_data_steps_are_reversible():
    steps = [op for op in migration.Migration.operations if op.__class__.__name__ == "RunPython"]
    assert len(steps) == 2 and all(step.reversible for step in steps)
