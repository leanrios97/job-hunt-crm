import pytest
from django.db import IntegrityError, transaction

from content.models import ContentProject, Idea, Piece, Topic

pytestmark = pytest.mark.django_db

BASE = "/api/content"


def ids(response):
    return {row["id"] for row in response.data["results"]}


@pytest.fixture
def topic(project):
    return Topic.objects.create(project=project, name="Invoices")


@pytest.fixture
def other_project(db):
    return ContentProject.objects.create(name="Other")


# --- Topic ---


def test_topic_name_unique_per_project(project, other_project):
    Topic.objects.create(project=project, name="T")
    with pytest.raises(IntegrityError), transaction.atomic():
        Topic.objects.create(project=project, name="T")
    Topic.objects.create(project=other_project, name="T")


def test_topic_crud_filter_and_validation(api, project, other_project, topic):
    Topic.objects.create(project=other_project, name="Foreign")
    assert ids(api.get(f"{BASE}/topics/", {"project": project.id})) == {topic.id}
    created = api.post(f"{BASE}/topics/", {"project": project.id, "name": "New"}, format="json")
    assert created.status_code == 201
    assert api.post(f"{BASE}/topics/", {"project": project.id}, format="json").status_code == 400
    dup = api.post(f"{BASE}/topics/", {"project": project.id, "name": "New"}, format="json")
    assert dup.status_code == 400


def test_deleting_topic_keeps_piece(project, topic):
    piece = Piece.objects.create(project=project, title="P", topic=topic)
    topic.delete()
    piece.refresh_from_db()
    assert piece.topic is None


# --- Piece.topic and production planning ---


def test_piece_accepts_topic_from_same_project(api, project, topic):
    res = api.post(
        f"{BASE}/pieces/", {"project": project.id, "title": "P", "topic": topic.id}, format="json"
    )
    assert res.status_code == 201 and res.data["topic"] == topic.id


def test_piece_rejects_topic_from_other_project(api, project, other_project):
    foreign = Topic.objects.create(project=other_project, name="F")
    res = api.post(
        f"{BASE}/pieces/", {"project": project.id, "title": "P", "topic": foreign.id}, format="json"
    )
    assert res.status_code == 400 and "topic" in res.data


def test_piece_partial_update_validates_topic_against_instance_project(
    api, piece, other_project
):
    foreign = Topic.objects.create(project=other_project, name="F")
    res = api.patch(f"{BASE}/pieces/{piece.id}/", {"topic": foreign.id}, format="json")
    assert res.status_code == 400 and "topic" in res.data


def test_piece_production_fields_default_and_update(api, piece):
    assert piece.production_date is None and piece.production_done is False
    res = api.patch(
        f"{BASE}/pieces/{piece.id}/",
        {"production_date": "2026-03-02", "production_done": True},
        format="json",
    )
    assert res.status_code == 200
    assert res.data["production_date"] == "2026-03-02" and res.data["production_done"] is True


def test_pieces_filter_by_topic(api, project, topic):
    tagged = Piece.objects.create(project=project, title="A", topic=topic)
    Piece.objects.create(project=project, title="B")
    assert ids(api.get(f"{BASE}/pieces/", {"topic": topic.id})) == {tagged.id}


# --- Idea ---


def test_idea_defaults(project):
    idea = Idea.objects.create(project=project, title="I")
    assert idea.status == "proposed" and idea.source == "manual"
    assert idea.converted_piece is None


def test_idea_crud_filters_and_validation(api, project, other_project, topic):
    body = {"project": project.id, "title": "Idea 1", "topic": topic.id}
    created = api.post(f"{BASE}/ideas/", body, format="json")
    assert created.status_code == 201 and created.data["status"] == "proposed"
    assert api.post(f"{BASE}/ideas/", {"project": project.id}, format="json").status_code == 400
    bad_status = api.post(
        f"{BASE}/ideas/", {"project": project.id, "title": "x", "status": "nope"}, format="json"
    )
    assert bad_status.status_code == 400
    discarded = Idea.objects.create(project=project, title="D", status="discarded")
    Idea.objects.create(project=other_project, title="Foreign")
    assert ids(api.get(f"{BASE}/ideas/", {"project": project.id})) == {
        created.data["id"],
        discarded.id,
    }
    assert ids(api.get(f"{BASE}/ideas/", {"status": "discarded"})) == {discarded.id}
    assert ids(api.get(f"{BASE}/ideas/", {"topic": topic.id})) == {created.data["id"]}


def test_idea_rejects_topic_from_other_project(api, project, other_project):
    foreign = Topic.objects.create(project=other_project, name="F")
    res = api.post(
        f"{BASE}/ideas/", {"project": project.id, "title": "I", "topic": foreign.id}, format="json"
    )
    assert res.status_code == 400 and "topic" in res.data


def test_convert_creates_piece_and_marks_idea(api, project, topic):
    idea = Idea.objects.create(project=project, title="Idea", description="Desc", topic=topic)
    res = api.post(f"{BASE}/ideas/{idea.id}/convert/")
    assert res.status_code == 201
    piece = Piece.objects.get(pk=res.data["id"])
    assert (piece.project, piece.title, piece.description, piece.topic) == (
        project,
        "Idea",
        "Desc",
        topic,
    )
    idea.refresh_from_db()
    assert idea.status == "converted" and idea.converted_piece == piece


@pytest.mark.parametrize("status", ["converted", "discarded"])
def test_convert_rejects_converted_or_discarded(api, project, status):
    idea = Idea.objects.create(project=project, title="I", status=status)
    res = api.post(f"{BASE}/ideas/{idea.id}/convert/")
    assert res.status_code == 400
    assert not Piece.objects.exists()


def test_convert_twice_is_400_and_creates_one_piece(api, project):
    idea = Idea.objects.create(project=project, title="I", status="accepted")
    assert api.post(f"{BASE}/ideas/{idea.id}/convert/").status_code == 201
    assert api.post(f"{BASE}/ideas/{idea.id}/convert/").status_code == 400
    assert Piece.objects.count() == 1


def test_deleting_converted_piece_keeps_idea(project):
    piece = Piece.objects.create(project=project, title="P")
    idea = Idea.objects.create(
        project=project, title="I", status="converted", converted_piece=piece
    )
    piece.delete()
    idea.refresh_from_db()
    assert idea.converted_piece is None


def test_convert_unknown_idea_is_404(api, db):
    assert api.post(f"{BASE}/ideas/9999/convert/").status_code == 404


def test_create_idea_as_converted_is_400(api, project):
    res = api.post(
        f"{BASE}/ideas/", {"project": project.id, "title": "I", "status": "converted"}, format="json"
    )
    assert res.status_code == 400 and "status" in res.data
    assert not Idea.objects.exists()


@pytest.mark.parametrize("method", ["patch", "put"])
def test_update_idea_to_converted_is_400(api, project, method):
    idea = Idea.objects.create(project=project, title="I")
    body = {"project": project.id, "title": "I", "status": "converted"}
    res = getattr(api, method)(f"{BASE}/ideas/{idea.id}/", body, format="json")
    assert res.status_code == 400 and "status" in res.data
    idea.refresh_from_db()
    assert idea.status == "proposed"


@pytest.mark.parametrize("method", ["patch", "put"])
def test_converted_idea_status_is_final(api, project, method):
    api_idea = Idea.objects.create(project=project, title="I", status="accepted")
    assert api.post(f"{BASE}/ideas/{api_idea.id}/convert/").status_code == 201
    body = {"project": project.id, "title": "I", "status": "proposed"}
    res = getattr(api, method)(f"{BASE}/ideas/{api_idea.id}/", body, format="json")
    assert res.status_code == 400 and "status" in res.data
    api_idea.refresh_from_db()
    assert api_idea.status == "converted" and api_idea.converted_piece is not None


def test_converted_idea_other_fields_still_editable(api, project):
    idea = Idea.objects.create(project=project, title="I", status="accepted")
    assert api.post(f"{BASE}/ideas/{idea.id}/convert/").status_code == 201
    res = api.patch(f"{BASE}/ideas/{idea.id}/", {"title": "New"}, format="json")
    assert res.status_code == 200
    same = api.patch(f"{BASE}/ideas/{idea.id}/", {"status": "converted"}, format="json")
    assert same.status_code == 200
    idea.refresh_from_db()
    assert idea.title == "New" and idea.status == "converted"
