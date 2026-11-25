import pytest

from content.models import (
    Account,
    ContentProject,
    MetricSnapshot,
    Piece,
    PlatformVariant,
    Topic,
)

pytestmark = pytest.mark.django_db

URL = "/api/content/publications/"


def counts():
    return (Piece.objects.count(), PlatformVariant.objects.count(), MetricSnapshot.objects.count())


def published_body(project, account, **extra):
    body = {
        "project": project.id,
        "piece": {"title": "Old reel", "description": "d", "format": "reel"},
        "account": account.id,
        "status": "published",
        "published_at": "2026-10-01T12:00:00Z",
        "url": "https://instagram.com/p/abc",
        "caption": "hello",
        "metrics": {"views": 100, "likes": 10},
    }
    body.update(extra)
    return body


def test_published_record_with_metrics(api, project, account):
    topic = Topic.objects.create(project=project, name="Automation")
    body = published_body(project, account)
    body["piece"]["topic"] = topic.id
    response = api.post(URL, body, format="json")
    assert response.status_code == 201, response.data
    assert response.data["piece"]["title"] == "Old reel"
    assert response.data["piece"]["language"] == "es"
    assert response.data["variant"]["status"] == "published"
    assert response.data["variant"]["piece"] == response.data["piece"]["id"]
    assert response.data["metrics"]["views"] == 100
    assert response.data["metrics"]["date"] == "2026-10-01"
    assert counts() == (1, 1, 1)


def test_metrics_date_can_be_explicit(api, project, account):
    body = published_body(project, account, metrics={"date": "2026-10-05", "views": 5})
    response = api.post(URL, body, format="json")
    assert response.status_code == 201
    assert response.data["metrics"]["date"] == "2026-10-05"


def test_published_without_metrics(api, project, account):
    body = published_body(project, account)
    del body["metrics"]
    response = api.post(URL, body, format="json")
    assert response.status_code == 201
    assert response.data["metrics"] is None
    assert counts() == (1, 1, 0)


def test_planned_record(api, project, account):
    body = {
        "project": project.id,
        "piece": {"title": "Next", "format": "photo"},
        "production_date": "2026-11-10",
        "production_done": False,
        "account": account.id,
        "status": "scheduled",
        "scheduled_at": "2026-11-12T10:00:00Z",
    }
    response = api.post(URL, body, format="json")
    assert response.status_code == 201, response.data
    assert response.data["piece"]["production_date"] == "2026-11-10"
    assert response.data["piece"]["format"] == "photo"
    assert response.data["variant"]["status"] == "scheduled"
    assert response.data["metrics"] is None
    assert counts() == (1, 1, 0)


def test_reuses_existing_piece(api, project, account, piece):
    body = published_body(project, account, piece=piece.id)
    response = api.post(URL, body, format="json")
    assert response.status_code == 201, response.data
    assert response.data["piece"]["id"] == piece.id
    assert counts() == (1, 1, 1)


def test_duplicate_piece_account_is_400_and_creates_nothing(api, project, account, piece):
    PlatformVariant.objects.create(piece=piece, account=account, status="draft")
    before = counts()
    response = api.post(URL, published_body(project, account, piece=piece.id), format="json")
    assert response.status_code == 400
    assert "variant" in response.data
    assert counts() == before


def test_account_from_other_project_is_400(api, project):
    other = ContentProject.objects.create(name="Other")
    foreign = Account.objects.create(project=other, platform="tiktok", handle="@o")
    response = api.post(URL, published_body(project, foreign), format="json")
    assert response.status_code == 400
    assert "account" in response.data["variant"]
    assert counts() == (0, 0, 0)


def test_topic_from_other_project_is_400(api, project, account):
    other = ContentProject.objects.create(name="Other")
    foreign = Topic.objects.create(project=other, name="T")
    body = published_body(project, account)
    body["piece"]["topic"] = foreign.id
    response = api.post(URL, body, format="json")
    assert response.status_code == 400
    assert "topic" in response.data["piece"]
    assert counts() == (0, 0, 0)


def test_existing_piece_of_other_project_is_400(api, project, account):
    other = ContentProject.objects.create(name="Other")
    foreign_piece = Piece.objects.create(project=other, title="x")
    response = api.post(URL, published_body(project, account, piece=foreign_piece.id), format="json")
    assert response.status_code == 400
    assert "piece" in response.data
    assert PlatformVariant.objects.count() == 0


def test_published_requires_published_at(api, project, account):
    body = published_body(project, account)
    del body["published_at"]
    response = api.post(URL, body, format="json")
    assert response.status_code == 400
    assert "published_at" in response.data["variant"]
    assert counts() == (0, 0, 0)


def test_scheduled_requires_scheduled_at(api, project, account):
    body = {"project": project.id, "piece": {"title": "x"}, "account": account.id,
            "status": "scheduled"}
    response = api.post(URL, body, format="json")
    assert response.status_code == 400
    assert "scheduled_at" in response.data["variant"]
    assert counts() == (0, 0, 0)


def test_new_piece_requires_title(api, project, account):
    body = published_body(project, account, piece={"format": "reel"})
    response = api.post(URL, body, format="json")
    assert response.status_code == 400
    assert "title" in response.data["piece"]


def test_metrics_only_when_published(api, project, account):
    body = {"project": project.id, "piece": {"title": "x"}, "account": account.id,
            "status": "draft", "metrics": {"views": 1}}
    response = api.post(URL, body, format="json")
    assert response.status_code == 400
    assert "metrics" in response.data
    assert counts() == (0, 0, 0)


def test_atomic_rollback_when_metrics_invalid(api, project, account):
    body = published_body(project, account, metrics={"views": -5})
    response = api.post(URL, body, format="json")
    assert response.status_code == 400
    assert "views" in response.data["metrics"]
    assert counts() == (0, 0, 0)


def test_rollback_when_metrics_save_fails(api, project, account, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(MetricSnapshot, "save", boom)
    with pytest.raises(RuntimeError):
        api.post(URL, published_body(project, account), format="json")
    assert counts() == (0, 0, 0)


def test_project_and_account_required(api):
    response = api.post(URL, {}, format="json")
    assert response.status_code == 400
    assert "project" in response.data


def test_existing_piece_gets_production_plan(api, project, account, piece):
    body = {
        "project": project.id,
        "piece": piece.id,
        "production_date": "2026-11-20",
        "account": account.id,
        "status": "scheduled",
        "scheduled_at": "2026-11-22T10:00:00Z",
    }
    response = api.post(URL, body, format="json")
    assert response.status_code == 201, response.data
    piece.refresh_from_db()
    assert str(piece.production_date) == "2026-11-20"
    assert response.data["piece"]["production_date"] == "2026-11-20"


def test_existing_piece_plan_rolls_back_with_the_variant(api, project, account, piece):
    body = {"project": project.id, "piece": piece.id, "production_date": "2026-11-20",
            "account": account.id, "status": "scheduled"}
    assert api.post(URL, body, format="json").status_code == 400
    piece.refresh_from_db()
    assert piece.production_date is None
