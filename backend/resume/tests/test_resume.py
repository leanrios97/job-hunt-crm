import datetime as dt

import pytest

from resume.models import CVVariant, Education, Experience, Profile, Project, Skill

pytestmark = pytest.mark.django_db


@pytest.fixture
def profile():
    p = Profile.load()
    p.full_name = "Leandro Rios"
    p.headline = "Python & AI Engineer"
    p.summary = "Master summary"
    p.save()
    return p


@pytest.fixture
def sections(profile):
    return {
        "exp_a": Experience.objects.create(
            profile=profile, company="A", role="Engineer", start_date=dt.date(2025, 1, 1),
            highlights="Built X\nShipped Y\n", order=1,
        ),
        "exp_b": Experience.objects.create(
            profile=profile, company="B", role="Dev", start_date=dt.date(2024, 1, 1), order=2,
        ),
        "skill_py": Skill.objects.create(profile=profile, name="Python", category="Backend", order=1),
        "skill_js": Skill.objects.create(profile=profile, name="React", category="Frontend", order=2),
        "proj": Project.objects.create(profile=profile, name="CRM", tech="Django", order=1),
        "edu": Education.objects.create(profile=profile, institution="UNI", degree="BSc", order=1),
    }


def test_profile_is_singleton():
    first = Profile.load()
    second = Profile.load()
    assert first.pk == second.pk == 1
    assert Profile.objects.count() == 1


def test_get_profile_creates_it_lazily(api):
    res = api.get("/api/profile/")
    assert res.status_code == 200
    assert res.json()["full_name"] == ""


def test_put_profile_updates_singleton(api, profile):
    res = api.put(
        "/api/profile/",
        {"full_name": "L. Rios", "headline": "Engineer", "email": "me@example.com"},
        format="json",
    )
    assert res.status_code == 200, res.json()
    profile.refresh_from_db()
    assert profile.full_name == "L. Rios"
    assert Profile.objects.count() == 1


def test_profile_includes_nested_sections(api, sections):
    body = api.get("/api/profile/").json()
    assert [e["company"] for e in body["experiences"]] == ["A", "B"]
    assert body["experiences"][0]["highlight_list"] == ["Built X", "Shipped Y"]
    assert len(body["skills"]) == 2


def test_experience_crud(api, profile):
    res = api.post(
        "/api/profile/experiences/",
        {"company": "Acme", "role": "Backend", "start_date": "2024-02-01", "order": 1},
        format="json",
    )
    assert res.status_code == 201, res.json()
    exp_id = res.json()["id"]
    assert Experience.objects.get(pk=exp_id).profile_id == profile.pk
    res = api.patch(f"/api/profile/experiences/{exp_id}/", {"role": "Lead"}, format="json")
    assert res.json()["role"] == "Lead"
    assert api.delete(f"/api/profile/experiences/{exp_id}/").status_code == 204


@pytest.mark.parametrize(
    "url,payload",
    [
        ("/api/profile/education/", {"institution": "MIT", "degree": "BSc"}),
        ("/api/profile/skills/", {"name": "Go", "category": "Backend"}),
        ("/api/profile/projects/", {"name": "Tool", "tech": "Rust"}),
    ],
)
def test_other_section_endpoints_create(api, url, payload):
    res = api.post(url, payload, format="json")
    assert res.status_code == 201, res.json()
    assert api.get(url).json()["count"] == 1


def test_cv_variant_crud(api, sections):
    res = api.post(
        "/api/cv-variants/",
        {
            "name": "Backend EN",
            "target_role": "Backend Engineer",
            "language": "en",
            "experiences": [sections["exp_a"].id],
            "skills": [],
            "projects": [],
        },
        format="json",
    )
    assert res.status_code == 201, res.json()
    assert res.json()["experiences"] == [sections["exp_a"].id]


def test_render_with_empty_selection_includes_everything(api, sections):
    variant = CVVariant.objects.create(name="All", target_role="Engineer")
    body = api.get(f"/api/cv-variants/{variant.id}/render/").json()
    assert body["profile"]["full_name"] == "Leandro Rios"
    assert body["summary"] == "Master summary"
    assert [e["company"] for e in body["experiences"]] == ["A", "B"]
    assert len(body["skills"]) == 2
    assert len(body["projects"]) == 1
    assert len(body["education"]) == 1
    assert body["variant"]["target_role"] == "Engineer"


def test_render_filters_selected_sections_and_overrides_summary(api, sections):
    variant = CVVariant.objects.create(
        name="Backend", target_role="Backend", custom_summary="Tailored summary"
    )
    variant.experiences.set([sections["exp_b"]])
    variant.skills.set([sections["skill_py"]])
    body = api.get(f"/api/cv-variants/{variant.id}/render/").json()
    assert body["summary"] == "Tailored summary"
    assert [e["company"] for e in body["experiences"]] == ["B"]
    assert [s["name"] for s in body["skills"]] == ["Python"]
    # projects not selected -> include all
    assert len(body["projects"]) == 1


def test_render_groups_skills_by_category(api, sections):
    variant = CVVariant.objects.create(name="All")
    body = api.get(f"/api/cv-variants/{variant.id}/render/").json()
    groups = {g["category"]: [s["name"] for s in g["skills"]] for g in body["skill_groups"]}
    assert groups == {"Backend": ["Python"], "Frontend": ["React"]}
