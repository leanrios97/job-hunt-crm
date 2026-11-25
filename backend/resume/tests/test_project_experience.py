"""Projects linked to the experience (job or freelance gig) they were built in."""

import datetime as dt

import pytest

from resume.models import CVVariant, Experience, Profile, Project

pytestmark = pytest.mark.django_db


@pytest.fixture
def profile():
    return Profile.load()


@pytest.fixture
def experience(profile):
    return Experience.objects.create(
        profile=profile, company="Acme", role="Engineer", start_date=dt.date(2024, 1, 1)
    )


def test_experience_defaults_to_employee(experience):
    assert experience.employment_type == Experience.EmploymentType.EMPLOYEE


def test_experience_api_accepts_freelance(api, profile):
    res = api.post(
        "/api/profile/experiences/",
        {"company": "Client", "role": "Consultant", "start_date": "2024-02-01", "employment_type": "freelance"},
        format="json",
    )
    assert res.status_code == 201, res.json()
    assert res.json()["employment_type"] == "freelance"
    assert Experience.objects.get(pk=res.json()["id"]).employment_type == "freelance"


def test_experience_api_rejects_unknown_employment_type(api, profile):
    res = api.post(
        "/api/profile/experiences/",
        {"company": "Client", "role": "Consultant", "start_date": "2024-02-01", "employment_type": "intern"},
        format="json",
    )
    assert res.status_code == 400
    assert "employment_type" in res.json()


def test_project_without_experience_is_personal(api, profile):
    res = api.post("/api/profile/projects/", {"name": "Side tool"}, format="json")
    assert res.status_code == 201, res.json()
    assert res.json()["experience"] is None


def test_project_can_be_linked_to_an_experience(api, experience):
    res = api.post(
        "/api/profile/projects/", {"name": "CRM", "experience": experience.id}, format="json"
    )
    assert res.status_code == 201, res.json()
    assert res.json()["experience"] == experience.id
    assert list(experience.projects.values_list("name", flat=True)) == ["CRM"]


def test_project_link_can_be_cleared(api, experience, profile):
    project = Project.objects.create(profile=profile, name="CRM", experience=experience)
    res = api.patch(f"/api/profile/projects/{project.id}/", {"experience": None}, format="json")
    assert res.status_code == 200, res.json()
    project.refresh_from_db()
    assert project.experience is None


def test_project_rejects_unknown_experience(api, profile):
    res = api.post("/api/profile/projects/", {"name": "CRM", "experience": 9999}, format="json")
    assert res.status_code == 400
    assert "experience" in res.json()


def test_deleting_the_experience_keeps_its_projects_as_personal(api, experience, profile):
    project = Project.objects.create(profile=profile, name="CRM", experience=experience)
    assert api.delete(f"/api/profile/experiences/{experience.id}/").status_code == 204
    project.refresh_from_db()
    assert project.experience is None


def test_profile_and_rendered_cv_expose_the_link(api, experience, profile):
    experience.employment_type = Experience.EmploymentType.FREELANCE
    experience.save()
    Project.objects.create(profile=profile, name="CRM", experience=experience)
    body = api.get("/api/profile/").json()
    assert body["experiences"][0]["employment_type"] == "freelance"
    assert body["projects"][0]["experience"] == experience.id

    variant = CVVariant.objects.create(name="All")
    cv = api.get(f"/api/cv-variants/{variant.id}/render/").json()
    assert cv["experiences"][0]["employment_type"] == "freelance"
    assert cv["projects"][0]["experience"] == experience.id
