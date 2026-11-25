import pytest

from resume import services
from resume.models import Profile, Skill


@pytest.fixture
def skills(db):
    profile = Profile.load()
    return [Skill.objects.create(profile=profile, name=n, order=i) for i, n in enumerate("abc")]


def test_reorder_section_follows_the_ids(skills):
    a, b, c = skills
    entries = services.reorder_section(Skill, [c.pk, a.pk, b.pk])
    assert [e.pk for e in entries] == [c.pk, a.pk, b.pk]
    assert list(services.section_entries(Skill).order_by("order").values_list("pk", flat=True)) == [c.pk, a.pk, b.pk]


def test_reorder_section_rejects_a_partial_list(skills):
    with pytest.raises(services.ReorderMismatch):
        services.reorder_section(Skill, [skills[0].pk])


def test_next_section_order_goes_after_the_last(skills):
    assert services.next_section_order(Skill, Profile.load()) == 3
    assert services.skill_names() == ["a", "b", "c"]
