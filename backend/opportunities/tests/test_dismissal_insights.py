"""GET /api/opportunities/dismissals/insights/: why postings get dismissed, by category, source and week."""

import datetime as dt

import pytest
from django.utils import timezone

from opportunities import dismissals, insights
from opportunities.models import Opportunity

pytestmark = pytest.mark.django_db

URL = "/api/opportunities/dismissals/insights/"
LOCAL = timezone.get_default_timezone()


def at(day, hour=12):
    """A local wall-clock time (America/Argentina/Cordoba in the settings) as an aware datetime."""
    return dt.datetime.combine(dt.date.fromisoformat(day), dt.time(hour), tzinfo=LOCAL)


@pytest.fixture
def make():
    counter = {"n": 0}

    def _make(category="other", source="getonboard", when="2026-11-04", reason="", status="dismissed", **extra):
        counter["n"] += 1
        n = counter["n"]
        dismissed_at = at(when) if isinstance(when, str) else when
        fields = {
            "source": source, "external_id": f"x{n}", "url": f"https://x.example/{n}", "title": f"Job {n}",
            "status": status, "dismiss_category": category if status == "dismissed" else "",
            "dismiss_reason": reason, "dismissed_at": dismissed_at if status == "dismissed" else None,
        }
        return Opportunity.objects.create(**{**fields, **extra})

    return _make


def test_with_nothing_dismissed_everything_is_empty(api, make):
    make(status="new")
    body = api.get(URL).json()
    assert body["total"] == 0 and body["auto"] == 0 and body["manual"] == 0
    assert body["by_category"] == [] and body["by_category_source"] == [] and body["weekly"] == []
    assert body["top_category"] is None and body["keywords"] == []
    assert body["min_keyword_docs"] == 5 and body["timezone"] == "America/Argentina/Cordoba"


def test_counts_by_category_sorted_by_count_then_taxonomy_order(api, make):
    for _ in range(3):
        make("english", reason="english_required")
    make("location", reason="solo mexico", source="linkedin")
    make("location", source="linkedin")
    make("low_match", reason="filtered_after_analysis", source="linkedin_post")
    make("salary")
    make("salary")
    make(status="saved")
    body = api.get(URL).json()
    assert body["total"] == 8
    assert [(c["category"], c["count"]) for c in body["by_category"]] == [
        ("english", 3), ("location", 2), ("salary", 2), ("low_match", 1),
    ]
    assert body["by_category"][0]["share"] == pytest.approx(3 / 8, abs=1e-4)
    assert body["top_category"] == "english"
    assert {(r["category"], r["source"], r["count"]) for r in body["by_category_source"]} == {
        ("english", "getonboard", 3), ("location", "linkedin", 2), ("low_match", "linkedin_post", 1), ("salary", "getonboard", 2),
    }
    # Automatic: the row carries one of the codes the pipeline writes; manual: anything the user typed.
    assert (body["auto"], body["manual"]) == (4, 4)


def test_weekly_buckets_start_on_monday_in_local_time_and_fill_gaps(api, make):
    # Monday 2026-11-02 01:00 UTC is still Sunday 2026-11-01 22:00 in Córdoba (UTC-3): previous week.
    make("english", when=dt.datetime(2026, 11, 2, 1, 0, tzinfo=dt.timezone.utc))
    make("english", when="2026-11-02")
    make("location", when="2026-11-08")
    make("salary", when="2026-11-20")
    body = api.get(URL).json()
    assert body["weekly"] == [
        {"week_start": "2026-10-26", "total": 1, "by_category": {"english": 1}},
        {"week_start": "2026-11-02", "total": 2, "by_category": {"english": 1, "location": 1}},
        {"week_start": "2026-11-09", "total": 0, "by_category": {}},
        {"week_start": "2026-11-16", "total": 1, "by_category": {"salary": 1}},
    ]


def test_the_date_range_is_inclusive_local_days(api, make):
    make("english", when=at("2026-11-01", 0))
    make("english", when=at("2026-11-10", 23))
    make("location", when="2026-11-11")
    make("salary", when="2026-10-31")
    body = api.get(URL, {"from": "2026-11-01", "to": "2026-11-10"}).json()
    assert body["total"] == 2 and [c["category"] for c in body["by_category"]] == ["english"]
    assert body["range"] == {"from": "2026-11-01", "to": "2026-11-10"}


def test_the_source_filter_accepts_several_sources(api, make):
    make("english", source="getonboard")
    make("location", source="linkedin")
    make("salary", source="linkedin_post")
    body = api.get(URL, {"source": "linkedin,linkedin_post"}).json()
    assert body["total"] == 2 and {c["category"] for c in body["by_category"]} == {"location", "salary"}


@pytest.mark.parametrize(
    "params",
    [{"from": "yesterday"}, {"to": "2026-13-01"}, {"from": "2026-11-10", "to": "2026-11-01"}, {"source": "indeed"}],
)
def test_bad_filters_are_rejected(api, params):
    assert api.get(URL, params).status_code == 400


def test_keywords_come_per_category_with_the_low_data_guard(api, make):
    for n in range(5):
        make("english", description=f"Inglés avanzado requerido para el cliente número {n}")
    make("english", title="Backend", description="Inglés avanzado y Python")
    for _ in range(2):
        make("location", description="Solo Ciudad de México")
    body = api.get(URL).json()
    by_category = {entry["category"]: entry for entry in body["keywords"]}
    assert by_category["english"]["docs"] == 6 and by_category["english"]["enough_data"] is True
    assert "ingles avanzado" in [t["term"] for t in by_category["english"]["terms"]]
    assert by_category["location"] == {"category": "location", "docs": 2, "enough_data": False, "terms": []}


def test_keywords_are_cached_until_a_dismissal_changes(api, make, monkeypatch):
    calls = {"n": 0}
    real = insights.keywords.extract

    def counting(docs, **kwargs):
        calls["n"] += 1
        return real(docs, **kwargs)

    monkeypatch.setattr(insights.keywords, "extract", counting)
    make("english")
    api.get(URL)
    api.get(URL)
    assert calls["n"] == 1
    make("location")
    api.get(URL)
    assert calls["n"] == 2
    # Another filter is another cache entry.
    api.get(URL, {"source": "getonboard"})
    assert calls["n"] == 3


WORK_MODE = {"filter": "work_mode", "expected": ["remote"], "found": "onsite"}
SENIORITY = {"filter": "seniority", "expected": ["senior"], "found": "junior"}


def test_the_failed_filters_are_counted_and_a_row_counts_in_each_of_its_filters(api, make):
    make("work_mode", reason="filtered_after_analysis", dismiss_filters=[WORK_MODE, SENIORITY])
    make("work_mode", reason="filtered_after_analysis", dismiss_filters=[WORK_MODE])
    make("seniority", reason="filtered_after_analysis", dismiss_filters=[SENIORITY])
    make("work_mode", reason="filtered_after_analysis", dismiss_filters=[WORK_MODE])
    make("low_match", reason="filtered_after_analysis")
    make("english", reason="english_required")
    make(status="new", dismiss_filters=[WORK_MODE])  # not dismissed: never counted
    body = api.get(URL).json()
    assert body["by_filter"] == [
        {"filter": "work_mode", "count": 3, "share": pytest.approx(3 / 6, abs=1e-4)},
        {"filter": "seniority", "count": 2, "share": pytest.approx(2 / 6, abs=1e-4)},
    ]
    assert body["filtered_total"] == 4


def test_equal_filter_counts_follow_the_priority_order(api, make):
    make("seniority", reason="filtered_after_analysis", dismiss_filters=[SENIORITY])
    make("work_mode", reason="filtered_after_analysis", dismiss_filters=[WORK_MODE])
    body = api.get(URL).json()
    assert [f["filter"] for f in body["by_filter"]] == ["work_mode", "seniority"]


def test_a_filter_repeated_in_one_row_counts_once_and_malformed_entries_are_ignored(api, make):
    make("work_mode", reason="filtered_after_analysis", dismiss_filters=[WORK_MODE, WORK_MODE, "junk", {"nope": 1}])
    body = api.get(URL).json()
    assert body["by_filter"] == [{"filter": "work_mode", "count": 1, "share": 1.0}]


def test_with_no_failed_filters_the_breakdown_is_empty(api, make):
    make("english", reason="english_required")
    body = api.get(URL).json()
    assert body["by_filter"] == [] and body["filtered_total"] == 0


def test_the_keywords_cache_changes_when_a_category_changes_without_touching_updated_at(api, make, monkeypatch):
    # A data migration recategorizes rows with update(), which leaves updated_at alone.
    calls = {"n": 0}
    real = insights.keywords.extract

    def counting(docs, **kwargs):
        calls["n"] += 1
        return real(docs, **kwargs)

    monkeypatch.setattr(insights.keywords, "extract", counting)
    row = make("low_match", reason="filtered_after_analysis")
    api.get(URL)
    Opportunity.objects.filter(pk=row.pk).update(dismiss_category="work_mode")
    api.get(URL)
    assert calls["n"] == 2


def test_every_category_value_is_known_to_the_taxonomy():
    assert Opportunity.DismissCategory.values == [
        "english", "location", "seniority", "stack", "work_mode", "salary", "low_match", "not_hiring", "removed", "other",
    ]
    assert dismissals.category_for_reason("english_required") == "english"
    assert dismissals.category_for_reason("whatever") == "other"
