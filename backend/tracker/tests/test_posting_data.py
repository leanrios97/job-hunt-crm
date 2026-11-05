"""Structured posting data on applications: salary range, work mode, location, seniority."""

from decimal import Decimal

import pytest

pytestmark = pytest.mark.django_db

APPS = "/api/applications/"


def ids(response):
    return sorted(item["id"] for item in response.json()["results"])


def test_posting_data_defaults_to_empty(api, make_application):
    app = make_application()
    data = api.get(f"{APPS}{app.id}/").json()
    assert data["salary_min"] is None
    assert data["salary_max"] is None
    assert data["salary_currency"] == ""
    assert data["salary_period"] == ""
    assert data["work_mode"] == ""
    assert data["location"] == ""
    assert data["seniority"] == ""
    assert data["job_description"] == ""


def test_create_application_with_posting_data(api, make_company, catalog):
    company = make_company()
    res = api.post(
        APPS,
        {
            "company": company.id,
            "position_title": "Backend Engineer",
            "salary_min": "2000",
            "salary_max": "2800.50",
            "salary_currency": "USD",
            "salary_period": "monthly",
            "work_mode": "remote",
            "location": "Buenos Aires",
            "seniority": "semi_senior",
            "job_description": "Line one\nLine two",
            "salary_expectation": "3000 USD",
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    data = res.json()
    assert Decimal(data["salary_min"]) == Decimal("2000")
    assert Decimal(data["salary_max"]) == Decimal("2800.50")
    assert data["salary_currency"] == "USD"
    assert data["salary_period"] == "monthly"
    assert data["work_mode"] == "remote"
    assert data["location"] == "Buenos Aires"
    assert data["seniority"] == "semi_senior"
    assert data["job_description"] == "Line one\nLine two"
    assert data["salary_expectation"] == "3000 USD"


def test_salary_max_below_min_is_rejected(api, make_application):
    app = make_application()
    res = api.patch(
        f"{APPS}{app.id}/",
        {"salary_min": "3000", "salary_max": "2000", "salary_currency": "USD"},
        format="json",
    )
    assert res.status_code == 400
    assert "salary_max" in res.json()


def test_salary_max_below_stored_min_is_rejected(api, make_application):
    app = make_application(salary_min=Decimal("3000"), salary_currency="USD")
    res = api.patch(f"{APPS}{app.id}/", {"salary_max": "2000"}, format="json")
    assert res.status_code == 400
    assert "salary_max" in res.json()


def test_salary_amount_requires_currency(api, make_application):
    app = make_application()
    res = api.patch(f"{APPS}{app.id}/", {"salary_max": "2000"}, format="json")
    assert res.status_code == 400
    assert "salary_currency" in res.json()


def test_clearing_currency_with_stored_amount_is_rejected(api, make_application):
    app = make_application(salary_min=Decimal("1000"), salary_currency="ARS")
    res = api.patch(f"{APPS}{app.id}/", {"salary_currency": ""}, format="json")
    assert res.status_code == 400
    assert "salary_currency" in res.json()


def test_equal_min_and_max_is_valid(api, make_application):
    app = make_application()
    res = api.patch(
        f"{APPS}{app.id}/",
        {"salary_min": "2000", "salary_max": "2000", "salary_currency": "EUR"},
        format="json",
    )
    assert res.status_code == 200, res.json()


def test_negative_salary_is_rejected(api, make_application):
    app = make_application()
    res = api.patch(
        f"{APPS}{app.id}/", {"salary_min": "-1", "salary_currency": "USD"}, format="json"
    )
    assert res.status_code == 400
    assert "salary_min" in res.json()


def test_unknown_work_mode_is_rejected(api, make_application):
    app = make_application()
    res = api.patch(f"{APPS}{app.id}/", {"work_mode": "moon"}, format="json")
    assert res.status_code == 400
    assert "work_mode" in res.json()


def test_filter_by_work_mode_and_seniority(api, make_application):
    remote_senior = make_application(work_mode="remote", seniority="senior")
    make_application(work_mode="onsite", seniority="senior")
    make_application(work_mode="remote", seniority="junior")
    make_application()
    assert ids(api.get(APPS, {"work_mode": "remote", "seniority": "senior"})) == [
        remote_senior.id
    ]


def test_filter_by_currency_and_salary_bounds(api, make_application):
    low = make_application(
        salary_min=Decimal("1000"), salary_max=Decimal("1500"), salary_currency="USD"
    )
    high = make_application(
        salary_min=Decimal("3000"), salary_max=Decimal("4000"), salary_currency="USD"
    )
    ars = make_application(salary_min=Decimal("900000"), salary_currency="ARS")
    make_application()
    assert ids(api.get(APPS, {"salary_currency": "USD"})) == sorted([low.id, high.id])
    assert ids(api.get(APPS, {"salary_currency": "ARS"})) == [ars.id]
    assert ids(api.get(APPS, {"salary_min_gte": "2000"})) == sorted([high.id, ars.id])
    assert ids(api.get(APPS, {"salary_max_lte": "2000"})) == [low.id]


def test_invalid_work_mode_filter_is_a_400(api, make_application):
    make_application()
    assert api.get(APPS, {"work_mode": "moon"}).status_code == 400


def test_choices_expose_posting_choices(api):
    body = api.get("/api/choices/").json()
    assert [c["value"] for c in body["work_mode"]] == ["remote", "hybrid", "onsite"]
    assert [c["value"] for c in body["seniority"]] == [
        "junior", "semi_senior", "senior", "lead",
    ]
    assert [c["value"] for c in body["salary_currency"]] == ["ARS", "USD", "EUR"]
    assert [c["value"] for c in body["salary_period"]] == ["monthly", "yearly", "hourly"]


def test_salary_filters_treat_open_ranges_as_overlap(api, make_application):
    # salary_min_gte=X: the range reaches X; salary_max_lte=Y: the range starts at or below Y.
    min_only = make_application(salary_min=Decimal("2500"), salary_currency="USD")
    max_only = make_application(salary_max=Decimal("1800"), salary_currency="USD")
    wide = make_application(
        salary_min=Decimal("1000"), salary_max=Decimal("3000"), salary_currency="USD"
    )
    make_application()  # no amounts: never matches a salary filter
    assert ids(api.get(APPS, {"salary_min_gte": "2000"})) == sorted([min_only.id, wide.id])
    assert ids(api.get(APPS, {"salary_min_gte": "1800"})) == sorted(
        [min_only.id, max_only.id, wide.id]
    )
    assert ids(api.get(APPS, {"salary_max_lte": "2000"})) == sorted([max_only.id, wide.id])
    assert ids(api.get(APPS, {"salary_max_lte": "2500"})) == sorted(
        [min_only.id, max_only.id, wide.id]
    )
    assert ids(api.get(APPS, {"salary_min_gte": "2000", "salary_max_lte": "2600"})) == sorted(
        [min_only.id, wide.id]
    )


def test_salary_period_without_amounts_is_accepted(api, make_application):
    app = make_application()
    res = api.patch(f"{APPS}{app.id}/", {"salary_period": "yearly"}, format="json")
    assert res.status_code == 200, res.json()
    assert res.json()["salary_period"] == "yearly"
    assert res.json()["salary_currency"] == ""


@pytest.mark.parametrize(
    "column",
    ["job_description", "location", "salary_currency", "salary_period", "seniority", "work_mode"],
)
def test_posting_text_columns_have_an_empty_db_default(column):
    # An older image that does not know these columns must still be able to INSERT.
    from django.db import connection

    with connection.cursor() as cursor:
        cursor.execute("PRAGMA table_info(tracker_jobapplication)")
        defaults = {row[1]: row[4] for row in cursor.fetchall()}
    assert defaults[column] == "''"
