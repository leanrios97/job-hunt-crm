"""The light status counts endpoint behind the app shell's stage strip."""

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

pytestmark = pytest.mark.django_db

URL = "/api/dashboard/counts/"


def test_counts_every_catalog_status_with_zeros(api, make_application):
    make_application(status="applied")
    make_application(status="applied")
    make_application(status="rejected")
    response = api.get(URL)
    assert response.status_code == 200, response.content
    counts = response.json()["status_counts"]
    assert counts["applied"] == 2
    assert counts["rejected"] == 1
    # Statuses without applications are still listed, so the strip can show a zero.
    assert counts["draft"] == 0
    assert set(response.json()) == {"status_counts"}


def test_matches_the_dashboard_counts(api, make_application):
    make_application(status="interviewing")
    make_application(status="ghosted")
    assert api.get(URL).json()["status_counts"] == api.get("/api/dashboard/").json()["status_counts"]


def test_keeps_the_catalog_order(api):
    keys = list(api.get(URL).json()["status_counts"])
    assert keys == list(api.get("/api/dashboard/").json()["status_counts"])


def test_stays_cheap(api, make_application):
    for _ in range(5):
        make_application(status="applied")
    with CaptureQueriesContext(connection) as queries:
        api.get(URL)
    assert len(queries) <= 3


def test_is_read_only(api):
    assert api.post(URL, {}).status_code == 405
