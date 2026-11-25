import datetime as dt

import pytest

from resume.models import Education, Experience, Profile, Project, Skill

pytestmark = pytest.mark.django_db


@pytest.fixture
def profile():
    return Profile.load()


def _orders(model):
    return list(model.objects.order_by("order", "id").values_list("id", flat=True))


@pytest.fixture
def experiences(profile):
    return [
        Experience.objects.create(profile=profile, company=c, role="Dev", start_date=dt.date(2024, 1, 1), order=0)
        for c in ("A", "B", "C")
    ]


def test_reorder_sets_order_from_position_in_one_request(api, experiences):
    a, b, c = experiences
    res = api.post("/api/profile/experiences/reorder/", {"ids": [c.id, a.id, b.id]}, format="json")
    assert res.status_code == 200, res.json()
    assert [e["id"] for e in res.json()] == [c.id, a.id, b.id]
    assert [e["order"] for e in res.json()] == [0, 1, 2]
    assert _orders(Experience) == [c.id, a.id, b.id]


@pytest.mark.parametrize(
    ("url", "model", "create"),
    [
        ("/api/profile/education/reorder/", Education, lambda p, i: Education.objects.create(profile=p, institution=f"U{i}", degree="BSc")),
        ("/api/profile/skills/reorder/", Skill, lambda p, i: Skill.objects.create(profile=p, name=f"S{i}")),
        ("/api/profile/projects/reorder/", Project, lambda p, i: Project.objects.create(profile=p, name=f"P{i}")),
    ],
)
def test_every_section_can_be_reordered(api, profile, url, model, create):
    first, second = create(profile, 1), create(profile, 2)
    res = api.post(url, {"ids": [second.id, first.id]}, format="json")
    assert res.status_code == 200, res.json()
    assert _orders(model) == [second.id, first.id]


def test_unknown_id_is_rejected_and_nothing_changes(api, experiences):
    a, b, c = experiences
    Experience.objects.filter(pk=a.pk).update(order=5)
    res = api.post("/api/profile/experiences/reorder/", {"ids": [c.id, b.id, 9999]}, format="json")
    assert res.status_code == 400
    assert "ids" in res.json()
    assert Experience.objects.get(pk=a.pk).order == 5
    assert Experience.objects.get(pk=c.pk).order == 0


def test_ids_from_another_section_are_rejected(api, profile, experiences):
    skill = Skill.objects.create(profile=profile, name="Python", order=3)
    res = api.post("/api/profile/skills/reorder/", {"ids": [e.id for e in experiences]}, format="json")
    assert res.status_code == 400
    assert Skill.objects.get(pk=skill.pk).order == 3


def test_duplicate_ids_are_rejected(api, experiences):
    a, b, _c = experiences
    res = api.post("/api/profile/experiences/reorder/", {"ids": [a.id, a.id, b.id]}, format="json")
    assert res.status_code == 400
    assert "ids" in res.json()


def test_incomplete_list_is_rejected(api, experiences):
    a, b, _c = experiences
    res = api.post("/api/profile/experiences/reorder/", {"ids": [b.id, a.id]}, format="json")
    assert res.status_code == 400
    assert _orders(Experience) == [e.id for e in experiences]


def test_ids_must_be_a_list(api, experiences):
    assert api.post("/api/profile/experiences/reorder/", {}, format="json").status_code == 400
    assert api.post("/api/profile/experiences/reorder/", {"ids": "1,2"}, format="json").status_code == 400
