"""Status moves of a publication, as the roadmap board sends them (PATCH with partial data)."""

import pytest

from content.models import PlatformVariant

pytestmark = pytest.mark.django_db

BASE = "/api/content"
SCHEDULED_AT = "2026-03-06T15:00:00Z"
PUBLISHED_AT = "2026-03-04T18:30:00Z"


def make(piece, account, **fields):
    return PlatformVariant.objects.create(piece=piece, account=account, **fields)


def patch(api, variant, body):
    return api.patch(f"{BASE}/variants/{variant.id}/", body, format="json")


def test_draft_to_scheduled_with_a_date(api, piece, account):
    variant = make(piece, account)
    res = patch(api, variant, {"status": "scheduled", "scheduled_at": SCHEDULED_AT})
    assert res.status_code == 200, res.data
    variant.refresh_from_db()
    assert variant.status == "scheduled" and variant.scheduled_at.isoformat() == "2026-03-06T15:00:00+00:00"


def test_draft_to_scheduled_without_a_date_is_400(api, piece, account):
    variant = make(piece, account)
    res = patch(api, variant, {"status": "scheduled"})
    assert res.status_code == 400 and "scheduled_at" in res.data
    res = patch(api, variant, {"status": "scheduled", "scheduled_at": None})
    assert res.status_code == 400 and "scheduled_at" in res.data
    variant.refresh_from_db()
    assert variant.status == "draft"


def test_scheduled_to_published_sets_published_at_and_keeps_the_schedule(api, piece, account):
    variant = make(piece, account, status="scheduled", scheduled_at=SCHEDULED_AT)
    res = patch(api, variant, {"status": "published", "published_at": PUBLISHED_AT})
    assert res.status_code == 200, res.data
    variant.refresh_from_db()
    assert variant.status == "published" and variant.published_at is not None
    assert variant.scheduled_at is not None


def test_to_published_without_a_date_is_400(api, piece, account):
    variant = make(piece, account, status="scheduled", scheduled_at=SCHEDULED_AT)
    res = patch(api, variant, {"status": "published"})
    assert res.status_code == 400 and "published_at" in res.data
    variant.refresh_from_db()
    assert variant.status == "scheduled"


def test_draft_to_published_directly(api, piece, account):
    variant = make(piece, account)
    res = patch(api, variant, {"status": "published", "published_at": PUBLISHED_AT})
    assert res.status_code == 200, res.data


@pytest.mark.parametrize(
    "fields",
    [
        {"status": "scheduled", "scheduled_at": SCHEDULED_AT},
        {"status": "published", "published_at": PUBLISHED_AT, "scheduled_at": SCHEDULED_AT},
    ],
)
def test_back_to_draft_needs_no_date_and_keeps_existing_ones(api, piece, account, fields):
    variant = make(piece, account, **fields)
    res = patch(api, variant, {"status": "draft"})
    assert res.status_code == 200, res.data
    variant.refresh_from_db()
    assert variant.status == "draft" and variant.scheduled_at is not None


def test_published_back_to_scheduled_requires_a_schedule(api, piece, account):
    variant = make(piece, account, status="published", published_at=PUBLISHED_AT)
    assert patch(api, variant, {"status": "scheduled"}).status_code == 400
    res = patch(api, variant, {"status": "scheduled", "scheduled_at": SCHEDULED_AT})
    assert res.status_code == 200, res.data


def test_invalid_status_is_400(api, piece, account):
    variant = make(piece, account)
    res = patch(api, variant, {"status": "archived"})
    assert res.status_code == 400 and "status" in res.data


@pytest.mark.parametrize(
    "body",
    [
        {"status": "draft"},
        {"status": "scheduled", "scheduled_at": SCHEDULED_AT},
        # Even when the client still sends the old date along.
        {"status": "draft", "published_at": PUBLISHED_AT},
    ],
)
def test_leaving_published_clears_published_at(api, piece, account, body):
    variant = make(piece, account, status="published", published_at=PUBLISHED_AT, scheduled_at=SCHEDULED_AT)
    res = patch(api, variant, body)
    assert res.status_code == 200, res.data
    assert res.data["published_at"] is None
    variant.refresh_from_db()
    assert variant.published_at is None
    # The schedule is a hint and survives the move.
    assert variant.scheduled_at is not None


def test_staying_published_keeps_published_at(api, piece, account):
    variant = make(piece, account, status="published", published_at=PUBLISHED_AT)
    res = patch(api, variant, {"caption": "New caption"})
    assert res.status_code == 200, res.data
    variant.refresh_from_db()
    assert variant.published_at is not None


def test_a_cleared_publication_leaves_the_published_reports(api, piece, account):
    variant = make(piece, account, status="published", published_at=PUBLISHED_AT)
    assert patch(api, variant, {"status": "draft"}).status_code == 200
    assert api.get(f"{BASE}/projects/{piece.project_id}/export.csv").content.decode().count("\n") == 1
