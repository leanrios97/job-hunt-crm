import datetime

import pytest

from content.models import Account, ContentProject, MetricSnapshot, Piece, PlatformVariant

pytestmark = pytest.mark.django_db

BASE = "/api/content"


def ids(response):
    return {row["id"] for row in response.data["results"]}


def test_project_crud(api):
    created = api.post(f"{BASE}/projects/", {"name": "Niche", "description": "d"}, format="json")
    assert created.status_code == 201
    pid = created.data["id"]
    assert api.get(f"{BASE}/projects/{pid}/").data["name"] == "Niche"
    assert api.patch(f"{BASE}/projects/{pid}/", {"name": "N2"}, format="json").data["name"] == "N2"
    assert api.delete(f"{BASE}/projects/{pid}/").status_code == 204


def test_project_name_required_and_unique(api, project):
    assert api.post(f"{BASE}/projects/", {"description": "x"}, format="json").status_code == 400
    dup = api.post(f"{BASE}/projects/", {"name": project.name}, format="json")
    assert dup.status_code == 400


def test_deleting_project_cascades_through_api(api, project, account, piece):
    assert api.delete(f"{BASE}/projects/{project.id}/").status_code == 204
    assert not Account.objects.exists() and not Piece.objects.exists()


def test_account_crud_and_unique_is_400(api, project):
    body = {"project": project.id, "platform": "instagram", "handle": "@a"}
    assert api.post(f"{BASE}/accounts/", body, format="json").status_code == 201
    assert api.post(f"{BASE}/accounts/", body, format="json").status_code == 400


def test_account_rejects_unknown_platform(api, project):
    body = {"project": project.id, "platform": "myspace", "handle": "@a"}
    assert api.post(f"{BASE}/accounts/", body, format="json").status_code == 400


def test_accounts_filter_by_project(api, project, account):
    other = ContentProject.objects.create(name="Other")
    Account.objects.create(project=other, platform="tiktok", handle="@o")
    assert ids(api.get(f"{BASE}/accounts/", {"project": project.id})) == {account.id}


def test_pieces_crud_and_filter(api, project, piece):
    other = ContentProject.objects.create(name="Other")
    Piece.objects.create(project=other, title="Other piece")
    assert ids(api.get(f"{BASE}/pieces/", {"project": project.id})) == {piece.id}
    created = api.post(f"{BASE}/pieces/", {"project": project.id, "title": "New"}, format="json")
    assert created.status_code == 201 and created.data["language"] == "es"
    assert api.post(f"{BASE}/pieces/", {"project": project.id}, format="json").status_code == 400


def test_piece_format_defaults_to_reel_accepts_photo_and_rejects_invalid(api, project):
    created = api.post(f"{BASE}/pieces/", {"project": project.id, "title": "A"}, format="json")
    assert created.status_code == 201 and created.data["format"] == "reel"
    photo = api.post(
        f"{BASE}/pieces/", {"project": project.id, "title": "B", "format": "photo"}, format="json"
    )
    assert photo.status_code == 201 and photo.data["format"] == "photo"
    bad = api.post(
        f"{BASE}/pieces/", {"project": project.id, "title": "C", "format": "story"}, format="json"
    )
    assert bad.status_code == 400 and "format" in bad.data
    patched = api.patch(f"{BASE}/pieces/{photo.data['id']}/", {"format": "reel"}, format="json")
    assert patched.status_code == 200 and patched.data["format"] == "reel"


def test_pieces_filter_by_format(api, project, piece):
    photo = Piece.objects.create(project=project, title="Pic", format="photo")
    assert ids(api.get(f"{BASE}/pieces/", {"format": "photo"})) == {photo.id}
    assert ids(api.get(f"{BASE}/pieces/", {"format": "reel"})) == {piece.id}


def variant_body(piece, account, **extra):
    return {"piece": piece.id, "account": account.id, **extra}


def test_variant_create_defaults_to_draft(api, piece, account):
    res = api.post(f"{BASE}/variants/", variant_body(piece, account), format="json")
    assert res.status_code == 201 and res.data["status"] == "draft"


def test_variant_account_from_other_project_is_400(api, piece):
    other = ContentProject.objects.create(name="Other")
    foreign = Account.objects.create(project=other, platform="tiktok", handle="@o")
    res = api.post(f"{BASE}/variants/", variant_body(piece, foreign), format="json")
    assert res.status_code == 400 and "account" in res.data


def test_variant_published_requires_published_at(api, piece, account):
    res = api.post(
        f"{BASE}/variants/", variant_body(piece, account, status="published"), format="json"
    )
    assert res.status_code == 400 and "published_at" in res.data


def test_variant_scheduled_requires_scheduled_at(api, piece, account):
    res = api.post(
        f"{BASE}/variants/", variant_body(piece, account, status="scheduled"), format="json"
    )
    assert res.status_code == 400 and "scheduled_at" in res.data


def test_variant_valid_published_and_partial_update_validates(api, piece, account):
    res = api.post(
        f"{BASE}/variants/",
        variant_body(piece, account, status="published", published_at="2026-01-01T10:00:00Z"),
        format="json",
    )
    assert res.status_code == 201
    vid = res.data["id"]
    bad = api.patch(f"{BASE}/variants/{vid}/", {"published_at": None}, format="json")
    assert bad.status_code == 400 and "published_at" in bad.data


def test_variant_duplicate_piece_account_is_400(api, piece, account):
    api.post(f"{BASE}/variants/", variant_body(piece, account), format="json")
    res = api.post(f"{BASE}/variants/", variant_body(piece, account), format="json")
    assert res.status_code == 400


def test_variants_filters(api, project, piece, account):
    other_account = Account.objects.create(project=project, platform="tiktok", handle="@t")
    other_piece = Piece.objects.create(project=project, title="P2")
    v1 = PlatformVariant.objects.create(piece=piece, account=account)
    v2 = PlatformVariant.objects.create(
        piece=other_piece,
        account=other_account,
        status="scheduled",
        scheduled_at="2026-02-01T10:00:00Z",
    )
    assert ids(api.get(f"{BASE}/variants/", {"piece": piece.id})) == {v1.id}
    assert ids(api.get(f"{BASE}/variants/", {"account": other_account.id})) == {v2.id}
    assert ids(api.get(f"{BASE}/variants/", {"status": "scheduled"})) == {v2.id}


def test_metrics_crud_filter_and_validation(api, piece, account):
    v1 = PlatformVariant.objects.create(piece=piece, account=account)
    p2 = Piece.objects.create(project=piece.project, title="P2")
    v2 = PlatformVariant.objects.create(piece=p2, account=account)
    body = {"variant": v1.id, "date": "2026-01-01", "views": 5}
    res = api.post(f"{BASE}/metrics/", body, format="json")
    assert res.status_code == 201 and res.data["likes"] == 0
    assert api.post(f"{BASE}/metrics/", body, format="json").status_code == 400
    neg = api.post(f"{BASE}/metrics/", {**body, "date": "2026-01-02", "views": -1}, format="json")
    assert neg.status_code == 400
    MetricSnapshot.objects.create(variant=v2, date=datetime.date(2026, 1, 1))
    assert len(api.get(f"{BASE}/metrics/", {"variant": v1.id}).data["results"]) == 1


def test_published_endpoint_returns_published_with_latest_metric(api, project, piece, account):
    tiktok = Account.objects.create(project=project, platform="tiktok", handle="@t")
    published = PlatformVariant.objects.create(
        piece=piece,
        account=account,
        status="published",
        published_at="2026-01-01T10:00:00Z",
        url="https://example.com/p",
    )
    PlatformVariant.objects.create(piece=piece, account=tiktok)  # draft: excluded
    MetricSnapshot.objects.create(variant=published, date=datetime.date(2026, 1, 2), views=10)
    MetricSnapshot.objects.create(variant=published, date=datetime.date(2026, 1, 9), views=99)

    res = api.get(f"{BASE}/projects/{project.id}/published/")
    assert res.status_code == 200
    assert len(res.data) == 1
    row = res.data[0]
    assert row["id"] == published.id
    assert row["piece_title"] == piece.title
    assert row["format"] == "reel"
    assert row["platform"] == "instagram" and row["handle"] == "@auto"
    assert row["latest_metrics"]["views"] == 99
    assert row["latest_metrics"]["date"] == "2026-01-09"


def test_published_endpoint_without_metrics_and_other_project(api, project, piece, account):
    PlatformVariant.objects.create(
        piece=piece, account=account, status="published", published_at="2026-01-01T10:00:00Z"
    )
    assert api.get(f"{BASE}/projects/{project.id}/published/").data[0]["latest_metrics"] is None
    other = ContentProject.objects.create(name="Other")
    assert api.get(f"{BASE}/projects/{other.id}/published/").data == []
    assert api.get(f"{BASE}/projects/9999/published/").status_code == 404
