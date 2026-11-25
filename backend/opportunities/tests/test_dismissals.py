"""dismissals.py: the category of an automatic dismissal, from its reason code or from the preference
filters that failed (the primary one by a fixed priority), and what leaving "dismissed" clears."""

import pytest

from opportunities import dismissals, service
from opportunities.models import Opportunity

WORK_MODE = {"filter": "work_mode", "expected": ["remote"], "found": "onsite"}
SENIORITY = {"filter": "seniority", "expected": ["senior"], "found": "junior"}
LOCATION = {"filter": "location", "expected": ["argentina"], "found": "chile"}
SALARY = {"filter": "salary", "expected": [3000], "found": 2000}


def test_the_priority_is_location_work_mode_seniority_salary():
    assert dismissals.FILTER_PRIORITY == ("location", "work_mode", "seniority", "salary")
    # Every filter is also a dismiss category of the same name.
    assert set(dismissals.FILTER_PRIORITY) <= set(Opportunity.DismissCategory.values)


@pytest.mark.parametrize(
    "failures, category",
    [
        ([WORK_MODE], "work_mode"),
        ([SENIORITY], "seniority"),
        ([LOCATION], "location"),
        ([SALARY], "salary"),
        ([SALARY, SENIORITY, WORK_MODE], "work_mode"),
        ([SENIORITY, LOCATION], "location"),
        ([SALARY, SENIORITY], "seniority"),
    ],
)
def test_the_primary_category_is_the_failed_filter_with_the_highest_priority(failures, category):
    assert dismissals.primary_category(failures) == category


def test_no_known_failed_filter_has_no_primary_category():
    assert dismissals.primary_category([]) is None
    assert dismissals.primary_category([{"filter": "bogus", "expected": [], "found": ""}]) is None


def test_a_filtered_dismissal_takes_the_category_of_its_primary_failure_and_stores_every_failure():
    fields = dismissals.dismissed_fields("filtered_after_analysis", filters=[SENIORITY, WORK_MODE])
    assert fields["dismiss_reason"] == "filtered_after_analysis"
    assert fields["dismiss_category"] == "work_mode"
    assert fields["dismiss_filters"] == [SENIORITY, WORK_MODE]


def test_a_filtered_dismissal_with_no_specific_failure_stays_low_match():
    fields = dismissals.dismissed_fields("filtered_after_analysis")
    assert (fields["dismiss_category"], fields["dismiss_filters"]) == ("low_match", [])


def test_other_reasons_keep_their_category_and_store_no_failures():
    fields = dismissals.dismissed_fields("english_required")
    assert (fields["dismiss_category"], fields["dismiss_filters"]) == ("english", [])


def test_mark_dismissed_sets_the_failures_and_dismiss_fields_lists_them():
    row = Opportunity(source="getonboard", external_id="x", url="https://x.example/x", title="t")
    dismissals.mark_dismissed(row, "filtered_after_analysis", filters=[WORK_MODE])
    assert (row.status, row.dismiss_category, row.dismiss_filters) == ("dismissed", "work_mode", [WORK_MODE])
    assert "dismiss_filters" in dismissals.DISMISS_FIELDS


def test_cleared_empties_the_failed_filters():
    assert dismissals.CLEARED["dismiss_filters"] == []


@pytest.fixture
def filtered(db):
    return Opportunity.objects.create(
        source="linkedin_post", kind="post", external_id="p1", url="https://x.example/p1", title="t",
        **dismissals.dismissed_fields("filtered_after_analysis", filters=[WORK_MODE]),
    )


@pytest.mark.parametrize("action", ["restore", "save"])
def test_leaving_dismissed_clears_the_failed_filters(filtered, action):
    row = service.transition(filtered, action)
    row.refresh_from_db()
    assert (row.dismiss_category, row.dismiss_filters, row.dismiss_reason) == ("", [], "")


def test_applying_clears_the_failed_filters(filtered, catalog):
    row, _ = service.apply(filtered)
    row.refresh_from_db()
    assert row.status == "applied" and row.dismiss_filters == []


def test_a_user_dismissal_stores_no_failed_filters(filtered):
    row = service.transition(service.transition(filtered, "restore"), "dismiss", category="stack")
    row.refresh_from_db()
    assert (row.dismiss_category, row.dismiss_filters) == ("stack", [])
