"""Preference filters and the rule score (pure functions over normalized postings)."""

from decimal import Decimal
from types import SimpleNamespace

import pytest

from opportunities import getonboard, matching
from opportunities.tests.fixtures import job


def prefs(**kwargs):
    base = {"keywords": ["python"], "work_modes": [], "countries": [], "min_salary_usd": None, "seniorities": []}
    return SimpleNamespace(**{**base, **kwargs})


def posting(**kwargs):
    return getonboard.normalize(job(**kwargs))


# --- Filters ----------------------------------------------------------------


def test_no_preferences_keep_everything():
    assert matching.passes_filters(posting(), prefs())


def test_work_mode_filter():
    assert matching.passes_filters(posting(), prefs(work_modes=["remote"]))
    assert not matching.passes_filters(posting(remote_modality="hybrid"), prefs(work_modes=["remote"]))
    # Unknown modality: kept, the user decides.
    assert matching.passes_filters(posting(remote_modality="weird"), prefs(work_modes=["remote"]))


def test_seniority_filter_keeps_postings_without_one():
    assert matching.passes_filters(posting(), prefs(seniorities=["senior"]))
    assert not matching.passes_filters(posting(seniority="junior"), prefs(seniorities=["senior", "semi_senior"]))
    assert matching.passes_filters(posting(seniority=None), prefs(seniorities=["senior"]))


def test_minimum_salary_uses_the_top_of_the_range_and_keeps_unpaid_postings():
    assert matching.passes_filters(posting(min_salary=2000, max_salary=3500), prefs(min_salary_usd=3000))
    assert not matching.passes_filters(posting(min_salary=1500, max_salary=2000), prefs(min_salary_usd=3000))
    assert not matching.passes_filters(posting(min_salary=1500, max_salary=None), prefs(min_salary_usd=3000))
    assert matching.passes_filters(posting(min_salary=None, max_salary=None), prefs(min_salary_usd=3000))


def with_salary(amount, currency="USD", period="monthly"):
    p = posting()
    p.update(salary_min=None, salary_max=Decimal(amount), salary_currency=currency, salary_period=period)
    return p


def test_a_yearly_usd_salary_is_compared_per_month():
    # 30,000 a year is 2,500 a month: below a 3,000 monthly minimum.
    assert not matching.passes_filters(with_salary("30000", period="yearly"), prefs(min_salary_usd=3000))
    assert matching.passes_filters(with_salary("48000", period="yearly"), prefs(min_salary_usd=3000))
    assert matching.top_salary(with_salary("48000", period="yearly")) == Decimal("4000")


@pytest.mark.parametrize(("currency", "period"), [("USD", "hourly"), ("EUR", "monthly"), ("ARS", "yearly"), ("", "")])
def test_hourly_and_non_usd_salaries_are_unknown_and_never_exclude(currency, period):
    p = with_salary("1", currency=currency, period=period)
    assert matching.top_salary(p) is None
    assert matching.passes_filters(p, prefs(min_salary_usd=3000))


def test_a_yearly_salary_that_meets_the_minimum_scores_it():
    reasons = matching.score(with_salary("48000", period="yearly"), prefs(min_salary_usd=3000), skills=[])[1]
    assert "salary_meets_minimum" in {r["code"] for r in reasons}


def test_a_fully_remote_posting_is_open_from_anywhere():
    assert matching.passes_filters(posting(), prefs(countries=["argentina"]))


@pytest.mark.parametrize(
    ("tenants", "regions", "wanted", "kept"),
    [
        (["argentina"], [], ["argentina"], True),
        (["peru"], [], ["argentina"], False),
        (["peru"], [], ["argentina", "latam"], False),
        ([], ["south_america"], ["argentina"], True),
        ([], ["central_america"], ["argentina"], False),
        ([], ["central_america"], ["latam"], True),
        ([], ["europe"], ["latam"], False),
    ],
)
def test_a_remote_posting_limited_to_places(tenants, regions, wanted, kept):
    remote_local = posting(remote_modality="remote_local", tenants=tenants, regions=regions)
    assert matching.passes_filters(remote_local, prefs(countries=wanted)) is kept


def test_an_office_posting_must_be_in_a_wanted_country():
    office = posting(remote_modality="no_remote", cities=[("Santiago", "Chile")])
    assert not matching.passes_filters(office, prefs(countries=["argentina", "latam"]))
    assert matching.passes_filters(office, prefs(countries=["chile"]))


# --- Filter failures: which filter rejected a posting, and with what -----------------


def test_a_posting_that_passes_every_filter_has_no_failures():
    assert matching.filter_failures(posting(), prefs(work_modes=["remote"], countries=["argentina"], min_salary_usd=1000)) == []


def test_the_work_mode_failure_names_what_was_wanted_and_what_was_found():
    assert matching.filter_failures(posting(remote_modality="hybrid"), prefs(work_modes=["remote"])) == [
        {"filter": "work_mode", "expected": ["remote"], "found": "hybrid"},
    ]


def test_the_seniority_failure():
    assert matching.filter_failures(posting(seniority="junior"), prefs(seniorities=["senior", "semi_senior"])) == [
        {"filter": "seniority", "expected": ["senior", "semi_senior"], "found": "junior"},
    ]


def test_the_salary_failure_reports_the_monthly_usd_top_as_a_whole_number():
    assert matching.filter_failures(with_salary("30000", period="yearly"), prefs(min_salary_usd=3000)) == [
        {"filter": "salary", "expected": [3000], "found": 2500},
    ]


def test_the_location_failure_reports_the_places_the_posting_names():
    office = posting(remote_modality="no_remote", cities=[("Santiago", "Chile")])
    failures = matching.filter_failures(office, prefs(countries=["argentina", "latam"]))
    assert failures == [{"filter": "location", "expected": ["argentina", "latam"], "found": "chile"}]


def test_every_failing_filter_is_reported_in_priority_order():
    p = posting(remote_modality="remote_local", tenants=["peru"], seniority="junior", min_salary=1500, max_salary=2000)
    failures = matching.filter_failures(
        p, prefs(work_modes=["hybrid"], seniorities=["senior"], min_salary_usd=3000, countries=["argentina"])
    )
    assert [f["filter"] for f in failures] == ["location", "work_mode", "seniority", "salary"]
    assert [f["filter"] for f in failures] == [f for f in matching.FILTER_PRIORITY if f in {x["filter"] for x in failures}]


@pytest.mark.parametrize(
    "p, pr",
    [
        (posting(), prefs()),
        (posting(remote_modality="hybrid"), prefs(work_modes=["remote"])),
        (posting(seniority=None), prefs(seniorities=["senior"])),
        (posting(min_salary=None, max_salary=None), prefs(min_salary_usd=3000)),
        (posting(remote_modality="no_remote", cities=[("Santiago", "Chile")]), prefs(countries=["chile"])),
    ],
)
def test_passes_filters_is_exactly_having_no_failures(p, pr):
    assert matching.passes_filters(p, pr) is (matching.filter_failures(p, pr) == [])


# --- Score ------------------------------------------------------------------


def codes(reasons):
    return [r["code"] for r in reasons]


def test_a_strong_match_scores_high_with_reasons():
    score, reasons = matching.score(
        posting(), prefs(keywords=["python", "react"], work_modes=["remote"], seniorities=["senior"], min_salary_usd=3000),
        skills=["Python", "Django", "PostgreSQL", "Docker", "Kubernetes"],
    )
    assert codes(reasons) == [
        "keyword_in_title", "keyword_in_tags", "cv_skills", "salary_listed", "salary_meets_minimum", "remote",
        "seniority_match",
    ]
    assert reasons[0]["params"] == {"keywords": ["python"]}
    assert reasons[2]["params"] == {"skills": ["Python", "Django", "PostgreSQL", "Docker"], "count": 4}
    assert score == 100


def test_a_weak_match_scores_low():
    weak = posting(title="Backend Developer", tags=["PHP"], description="<p>PHP y algo de python</p>",
                   min_salary=None, max_salary=None, remote_modality="no_remote", seniority=None)
    score, reasons = matching.score(weak, prefs(keywords=["python"]), skills=["Go"])
    assert codes(reasons) == ["keyword_in_description"]
    assert score == matching.POINTS["keyword_in_description"]


def test_keywords_and_skills_match_whole_words_without_accents_or_case():
    p = posting(title="Ingeniero de IA", tags=["Node.js"], description="<p>Ingeniería de datos</p>")
    score, reasons = matching.score(p, prefs(keywords=["ia", "ingenieria"]), skills=["node.js", "Go"])
    assert reasons[0] == {"code": "keyword_in_title", "params": {"keywords": ["ia"]}}
    assert {"code": "keyword_in_description", "params": {"keywords": ["ingenieria"]}} not in reasons
    assert reasons[1]["code"] == "cv_skills" and reasons[1]["params"]["skills"] == ["node.js"]
    # "Go" must not match inside other words.
    assert matching.score(posting(title="Google Ads"), prefs(keywords=[]), skills=["Go"])[1] == [
        {"code": "salary_listed", "params": {}},
    ]


def test_skill_points_are_capped_and_the_score_never_exceeds_100():
    many = [f"skill{n}" for n in range(20)]
    p = posting(tags=many)
    score, reasons = matching.score(p, prefs(keywords=["python"]), skills=many)
    skills = next(r for r in reasons if r["code"] == "cv_skills")
    assert skills["params"]["count"] == 20 and len(skills["params"]["skills"]) == matching.MAX_LISTED_SKILLS
    assert 0 <= score <= 100


def test_score_is_an_int_from_decimal_salaries():
    p = posting()
    p["salary_max"] = Decimal("4000.50")
    assert isinstance(matching.score(p, prefs(min_salary_usd=4000), skills=[])[0], int)
