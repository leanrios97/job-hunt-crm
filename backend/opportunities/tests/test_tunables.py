"""The runtime-tunable search parameters: one accessor, null means the env default."""

import datetime as dt

import pytest
from django.utils import timezone

from opportunities import tunables
from opportunities.models import Opportunity, SearchPreferences, max_age_days, recency_cutoff

pytestmark = pytest.mark.django_db

NAMES = ["max_age_days", "jobs_limit_per_keyword", "max_keywords_per_run", "posts_per_query", "posts_max_queries"]


def test_without_overrides_every_value_is_the_env_default(settings):
    settings.OPPORTUNITY_MAX_AGE_DAYS = 9
    settings.APIFY_LINKEDIN_LIMIT = 33
    settings.APIFY_MAX_KEYWORDS_PER_RUN = 4
    settings.APIFY_POSTS_PER_QUERY = 12
    settings.APIFY_POSTS_MAX_QUERIES = 3
    assert [tunables.effective(n) for n in NAMES] == [9, 33, 4, 12, 3]
    assert all(tunables.source_of(n) == "default" for n in NAMES)


def test_an_override_wins_and_is_reported_as_custom(settings):
    prefs = SearchPreferences.load()
    prefs.max_age_days, prefs.posts_per_query = 3, 5
    prefs.save()
    assert tunables.effective("max_age_days") == 3 and tunables.source_of("max_age_days") == "custom"
    assert tunables.effective("posts_per_query") == 5
    assert tunables.source_of("jobs_limit_per_keyword") == "default"


def test_an_override_is_clamped_to_its_range():
    prefs = SearchPreferences.load()
    prefs.max_age_days = 90
    prefs.jobs_limit_per_keyword = 0
    prefs.max_keywords_per_run = 99
    prefs.posts_per_query = 500
    prefs.posts_max_queries = 0
    prefs.save()
    assert tunables.effective("max_age_days") == 31
    assert tunables.effective("jobs_limit_per_keyword") == 1
    assert tunables.effective("max_keywords_per_run") == 8
    assert tunables.effective("posts_per_query") == 30
    assert tunables.effective("posts_max_queries") == 1


def test_the_ranges_are_the_documented_ones():
    assert {n: tunables.TUNABLES[n].range for n in NAMES} == {
        "max_age_days": (1, 31), "jobs_limit_per_keyword": (1, 100), "max_keywords_per_run": (1, 8),
        "posts_per_query": (1, 30), "posts_max_queries": (1, 6),
    }


def test_an_explicit_prefs_object_is_used_without_a_query(django_assert_num_queries):
    prefs = SearchPreferences(max_age_days=2)
    with django_assert_num_queries(0):
        assert tunables.effective("max_age_days", prefs) == 2


def test_the_recency_window_follows_the_override():
    prefs = SearchPreferences.load()
    prefs.max_age_days = 2
    prefs.save()
    assert max_age_days() == 2
    now = timezone.now()
    assert recency_cutoff(now) == now - dt.timedelta(days=2)
    old = Opportunity.objects.create(
        source="getonboard", external_id="old", url="https://x.example/1", title="t", published_at=now - dt.timedelta(days=3)
    )
    fresh = Opportunity.objects.create(
        source="getonboard", external_id="fresh", url="https://x.example/2", title="t", published_at=now - dt.timedelta(days=1)
    )
    assert list(Opportunity.objects.visible(now)) == [fresh]
    assert old.pk not in Opportunity.objects.visible(now).values_list("pk", flat=True)


def test_an_unknown_name_is_an_error():
    with pytest.raises(KeyError):
        tunables.effective("monthly_budget")


def test_reading_a_tunable_without_a_row_never_creates_one():
    assert not SearchPreferences.objects.exists()
    assert tunables.effective("max_age_days") == tunables.default("max_age_days")
    assert not SearchPreferences.objects.exists()
