"""Assistant tools of the resume module: the profile, its sections and the CV variants."""

import datetime as dt
import json

import pytest

from assistant import tools
from resume.models import CVVariant, Education, Experience, Profile, Project, Skill

pytestmark = pytest.mark.django_db

SECTIONS = {
    "experience": ("experiences", Experience),
    "education": ("education", Education),
    "skill": ("skills", Skill),
    "project": ("projects", Project),
}

RESUME_TOOLS = {
    "get_resume_profile", "update_resume_profile",
    "list_cv_variants", "get_cv_variant", "create_cv_variant", "update_cv_variant",
    "delete_cv_variant",
}
for _key, (_plural, _model) in SECTIONS.items():
    RESUME_TOOLS |= {
        f"list_profile_{_plural}", f"create_profile_{_key}", f"update_profile_{_key}",
        f"delete_profile_{_key}",
    }


def call(tool_name, /, **arguments):
    outcome = tools.run_tool(tool_name, arguments)
    return outcome, json.loads(outcome.content)


def ok(tool_name, /, **arguments):
    outcome, data = call(tool_name, **arguments)
    assert not outcome.is_error, data
    return data


def error(tool_name, /, **arguments):
    outcome, data = call(tool_name, **arguments)
    assert outcome.is_error, data
    assert not outcome.mutated
    return data


@pytest.fixture
def profile():
    p = Profile.load()
    p.full_name = "Jane Doe"
    p.headline = "Backend Engineer"
    p.summary = "Master summary"
    p.save()
    return p


@pytest.fixture
def experience(profile):
    return Experience.objects.create(
        profile=profile, company="Acme", role="Engineer", start_date=dt.date(2024, 1, 1), order=1
    )


@pytest.fixture
def skill(profile):
    return Skill.objects.create(profile=profile, name="Python", category="Backend", order=1)


# --- Registry ---


MODULE = "resume.integrations.assistant_tools"


def test_the_resume_module_registers_exactly_the_expected_tools():
    registered = {n for n, t in tools.TOOLS.items() if t.handler.__module__ == MODULE}
    assert registered == RESUME_TOOLS


def test_every_resume_tool_has_the_write_flag_its_prefix_implies():
    for name, tool in tools.TOOLS.items():
        if tool.handler.__module__ != MODULE:
            continue
        if name.startswith(("create_", "update_", "delete_")):
            assert tool.writes is True, name
        else:
            assert name.startswith(("list_", "get_")), name
            assert tool.writes is False, name


def test_definitions_stay_sorted_closed_and_unique():
    names = [d["name"] for d in tools.definitions()]
    assert names == sorted(names) and len(names) == len(set(names))
    for definition in tools.definitions():
        if definition["name"] in RESUME_TOOLS:
            assert definition["input_schema"]["additionalProperties"] is False


def test_every_resume_delete_requires_confirm():
    for name in RESUME_TOOLS:
        if name.startswith("delete_"):
            schema = tools.TOOLS[name].input_schema
            assert set(schema["required"]) == {"id", "confirm"}, name
            assert "confirm" in tools.TOOLS[name].description.lower(), name


def test_the_interviewer_registry_does_not_get_the_assistant_resume_tools():
    from interview import tools as interview_tools

    names = set(interview_tools.registry.tools)
    assert not RESUME_TOOLS & names
    # The interviewer only proposes changes; it never writes the resume directly.
    assert not [n for n in names if n.startswith(("update_", "create_", "delete_"))]


def test_the_existing_tools_are_still_there():
    assert {"create_company", "search_applications", "list_content_projects"} <= set(tools.TOOLS)


# --- Profile ---


def test_get_profile_returns_basics_sections_and_variants(profile, experience, skill):
    CVVariant.objects.create(name="Backend CV")
    data = ok("get_resume_profile")
    assert data["full_name"] == "Jane Doe"
    assert [e["company"] for e in data["experiences"]] == ["Acme"]
    assert [s["name"] for s in data["skills"]] == ["Python"]
    assert data["education"] == [] and data["projects"] == []
    assert [v["name"] for v in data["cv_variants"]] == ["Backend CV"]


def test_get_profile_works_before_anything_is_saved():
    assert ok("get_resume_profile")["full_name"] == ""


def test_update_profile_changes_only_the_given_fields(profile):
    outcome, data = call("update_resume_profile", headline="Python & AI Engineer", location="Madrid")
    assert not outcome.is_error and outcome.mutated
    assert data["headline"] == "Python & AI Engineer" and data["full_name"] == "Jane Doe"
    profile.refresh_from_db()
    assert profile.location == "Madrid" and profile.summary == "Master summary"


def test_update_profile_uses_serializer_validation(profile):
    data = error("update_resume_profile", email="not-an-email", linkedin_url="nope")
    assert "email" in data["error"] and "linkedin_url" in data["error"]
    profile.refresh_from_db()
    assert profile.email == ""


def test_update_profile_rejects_unknown_fields(profile):
    assert "Unexpected field" in error("update_resume_profile", id=1)["error"]


# --- Sections ---


def test_create_experience_appends_at_the_end_and_validates(profile, experience):
    outcome, data = call(
        "create_profile_experience", company="Globex", role="Lead", start_date="2025-02-01",
        highlights="Built X\nShipped Y",
    )
    assert not outcome.is_error and outcome.mutated
    assert data["company"] == "Globex" and data["order"] == 2
    assert data["highlight_list"] == ["Built X", "Shipped Y"]
    assert Experience.objects.get(pk=data["id"]).profile_id == profile.pk

    bad = error("create_profile_experience", company="X", role="Y", start_date="31/12/2025")
    assert "start_date" in bad["error"]
    assert "role is required" in error("create_profile_experience", company="X", start_date="2025-01-01")["error"]


def test_create_section_keeps_an_explicit_order_and_the_next_default_follows_it(profile):
    assert ok("create_profile_skill", name="Django", order=7)["order"] == 7
    assert ok("create_profile_skill", name="Flask")["order"] == 8


@pytest.mark.parametrize(
    "key, fields",
    [
        ("experience", {"company": "A", "role": "B", "start_date": "2024-01-01"}),
        ("education", {"institution": "UNI", "degree": "BSc"}),
        ("skill", {"name": "Go"}),
        ("project", {"name": "CRM"}),
    ],
)
def test_default_order_starts_at_zero_and_appends(profile, key, fields):
    assert ok(f"create_profile_{key}", **fields)["order"] == 0
    assert ok(f"create_profile_{key}", **fields)["order"] == 1


def test_negative_order_is_rejected_on_create_and_update(skill):
    # order is a PositiveIntegerField: the serializer rejects negatives, nothing is saved.
    assert "order" in error("create_profile_skill", name="Go", order=-1)["error"]
    assert "order" in error("update_profile_skill", id=skill.id, order=-3)["error"]
    skill.refresh_from_db()
    assert skill.order == 1 and Skill.objects.count() == 1


def test_list_limit_is_clamped(profile):
    from assistant.tools.rows import DEFAULT_LIMIT, MAX_LIMIT

    Skill.objects.bulk_create([Skill(profile=profile, name=f"S{i}", order=i) for i in range(MAX_LIMIT + 5)])
    assert len(ok("list_profile_skills", limit=2)["results"]) == 2
    data = ok("list_profile_skills", limit=1000)
    assert data["count"] == MAX_LIMIT + 5 and len(data["results"]) == MAX_LIMIT
    assert len(ok("list_profile_skills", limit=0)["results"]) == DEFAULT_LIMIT  # 0 means default


@pytest.mark.parametrize(
    "key, fields",
    [
        ("education", {"institution": "UNI", "degree": "BSc"}),
        ("skill", {"name": "Go", "level": "Advanced"}),
        ("project", {"name": "CRM", "url": "https://example.com", "tech": "Django"}),
    ],
)
def test_create_list_update_other_sections(profile, key, fields):
    plural, model = SECTIONS[key]
    created = ok(f"create_profile_{key}", **fields)
    assert model.objects.filter(pk=created["id"]).exists()

    listed = ok(f"list_profile_{plural}")
    assert listed["count"] == 1 and listed["results"][0]["id"] == created["id"]

    updated = ok(f"update_profile_{key}", id=created["id"], order=5)
    assert updated["order"] == 5
    assert model.objects.get(pk=created["id"]).order == 5


def test_list_sections_are_ordered_and_filterable(profile):
    Skill.objects.create(profile=profile, name="React", category="Frontend", order=2)
    Skill.objects.create(profile=profile, name="Python", category="Backend", order=1)
    assert [s["name"] for s in ok("list_profile_skills")["results"]] == ["Python", "React"]
    assert [s["name"] for s in ok("list_profile_skills", text="front")["results"]] == ["React"]


def test_update_section_validates_and_reports_missing_rows(experience):
    assert "not found" in error("update_profile_experience", id=999, role="X")["error"]
    data = error("update_profile_experience", id=experience.id, start_date="nope")
    assert "start_date" in data["error"]
    experience.refresh_from_db()
    assert experience.start_date == dt.date(2024, 1, 1)


def test_update_section_can_clear_a_nullable_date(experience):
    experience.end_date = dt.date(2025, 1, 1)
    experience.save()
    assert ok("update_profile_experience", id=experience.id, end_date=None)["end_date"] is None


# --- Section deletes ---


def test_section_delete_without_confirmation_is_refused(experience):
    assert "confirm" in error("delete_profile_experience", id=experience.id, confirm=False)["error"].lower()
    assert "confirm" in error("delete_profile_experience", id=experience.id)["error"]
    assert Experience.objects.filter(pk=experience.id).exists()


def test_section_delete_reports_the_cv_variants_it_leaves(experience, skill, profile):
    other = Experience.objects.create(profile=profile, company="B", role="Dev", start_date=dt.date(2023, 1, 1))
    only_this = CVVariant.objects.create(name="Only Acme")
    only_this.experiences.set([experience])
    both = CVVariant.objects.create(name="Both")
    both.experiences.set([experience, other])
    CVVariant.objects.create(name="Untouched")

    outcome, data = call("delete_profile_experience", id=experience.id, confirm=True)
    assert not outcome.is_error and outcome.mutated
    assert data["deleted"] is True and data["name"] == "Engineer @ Acme"
    assert {v["name"] for v in data["removed_from_cv_variants"]} == {"Only Acme", "Both"}
    # An empty selection means "include everything", so the user should know.
    assert [v["name"] for v in data["cv_variants_now_including_all"]] == ["Only Acme"]
    assert not Experience.objects.filter(pk=experience.id).exists()
    assert list(both.experiences.all()) == [other]


@pytest.mark.parametrize(
    "key, relation, fields",
    [
        ("skill", "skills", {"name": "Go"}),
        ("project", "projects", {"name": "CRM"}),
    ],
)
def test_skill_and_project_deletes_report_the_cv_variants_they_leave(profile, key, relation, fields):
    _, model = SECTIONS[key]
    doomed = model.objects.create(profile=profile, **fields)
    kept = model.objects.create(profile=profile, **fields)
    only_this = CVVariant.objects.create(name="Only this")
    getattr(only_this, relation).set([doomed])
    both = CVVariant.objects.create(name="Both")
    getattr(both, relation).set([doomed, kept])
    CVVariant.objects.create(name="Untouched")

    data = ok(f"delete_profile_{key}", id=doomed.pk, confirm=True)
    assert {v["name"] for v in data["removed_from_cv_variants"]} == {"Only this", "Both"}
    assert [v["name"] for v in data["cv_variants_now_including_all"]] == ["Only this"]
    assert list(getattr(both, relation).all()) == [kept]


def test_education_delete_has_no_cv_variant_report(profile):
    # Variants always include all education, so there is nothing to report.
    row = Education.objects.create(profile=profile, institution="UNI", degree="BSc")
    data = ok("delete_profile_education", id=row.pk, confirm=True)
    assert "removed_from_cv_variants" not in data


@pytest.mark.parametrize("key", ["education", "skill", "project"])
def test_other_section_deletes(profile, key):
    plural, model = SECTIONS[key]
    defaults = {
        "education": {"institution": "UNI", "degree": "BSc"},
        "skill": {"name": "Go"},
        "project": {"name": "CRM"},
    }[key]
    row = model.objects.create(profile=profile, **defaults)
    assert ok(f"delete_profile_{key}", id=row.pk, confirm=True)["deleted"] is True
    assert not model.objects.filter(pk=row.pk).exists()


def test_deleting_a_missing_section_is_an_error(profile):
    assert "not found" in error("delete_profile_skill", id=9, confirm=True)["error"]


# --- CV variants ---


def test_create_cv_variant_with_a_selection(experience, skill):
    outcome, data = call(
        "create_cv_variant", name="Backend CV", target_role="Backend Engineer", language="es",
        experience_ids=[experience.id], skill_ids=[skill.id], custom_summary="Tailored",
    )
    assert not outcome.is_error and outcome.mutated
    variant = CVVariant.objects.get(pk=data["id"])
    assert variant.language == "es" and list(variant.experiences.all()) == [experience]
    assert data["language_label"] == "Spanish"
    assert data["experience_ids"] == [experience.id] and data["project_ids"] == []


def test_create_cv_variant_validates(profile):
    assert "name is required" in error("create_cv_variant", target_role="X")["error"]
    assert "language" in error("create_cv_variant", name="X", language="fr")["error"]
    assert "experiences" in error("create_cv_variant", name="X", experience_ids=[999])["error"]
    assert not CVVariant.objects.exists()


def test_list_and_get_cv_variants(experience, skill, make_application):
    backend = CVVariant.objects.create(name="Backend CV", target_role="Backend")
    backend.skills.set([skill])
    CVVariant.objects.create(name="Frontend CV", notes="react focus")
    make_application(cv_variant=backend)

    listed = ok("list_cv_variants")
    assert listed["count"] == 2
    row = listed["results"][0]
    assert row["name"] == "Backend CV" and row["application_count"] == 1
    assert [r["name"] for r in ok("list_cv_variants", text="react")["results"]] == ["Frontend CV"]

    data = ok("get_cv_variant", id=backend.id)
    assert data["skill_ids"] == [skill.id]
    # The resolved CV: selected skills only, every experience (empty selection = all).
    assert [s["name"] for s in data["resolved"]["skills"]] == ["Python"]
    assert [e["company"] for e in data["resolved"]["experiences"]] == ["Acme"]
    assert data["resolved"]["summary"] == "Master summary"
    assert "not found" in error("get_cv_variant", id=999)["error"]


def test_update_cv_variant_changes_fields_and_selection(experience, skill):
    variant = CVVariant.objects.create(name="CV")
    variant.skills.set([skill])
    data = ok("update_cv_variant", id=variant.id, name="Renamed", experience_ids=[experience.id])
    assert data["name"] == "Renamed" and data["experience_ids"] == [experience.id]
    # Fields not sent stay as they were.
    assert data["skill_ids"] == [skill.id]
    assert ok("update_cv_variant", id=variant.id, skill_ids=[])["skill_ids"] == []
    assert "name" in error("update_cv_variant", id=variant.id, name="")["error"]


def test_list_cv_variants_filters_by_language(profile):
    CVVariant.objects.create(name="English CV", language="en")
    CVVariant.objects.create(name="Spanish CV", language="es")
    assert [r["name"] for r in ok("list_cv_variants", language="es")["results"]] == ["Spanish CV"]
    assert "language" in error("list_cv_variants", language="fr")["error"]


def test_update_cv_variant_flags_selections_reset_to_all(experience, skill):
    variant = CVVariant.objects.create(name="CV")
    variant.skills.set([skill])

    # Sending [] for a curated selection wipes the curation: the result says so.
    data = ok("update_cv_variant", id=variant.id, skill_ids=[], project_ids=[])
    assert data["selections_reset_to_all"] == ["skills"]  # projects was already "all"
    assert data["skill_ids"] == []

    # Omitting a selection leaves it unchanged and reports nothing.
    variant.experiences.set([experience])
    data = ok("update_cv_variant", id=variant.id, name="Renamed")
    assert "selections_reset_to_all" not in data
    assert data["experience_ids"] == [experience.id]
    assert "omit a selection to leave it unchanged" in tools.TOOLS["update_cv_variant"].description.lower()


def test_cv_variant_delete_needs_confirmation_and_reports_unlinked_applications(make_application):
    variant = CVVariant.objects.create(name="Backend CV")
    app = make_application(cv_variant=variant)

    assert "confirm" in error("delete_cv_variant", id=variant.id, confirm=False)["error"].lower()
    assert CVVariant.objects.filter(pk=variant.id).exists()

    data = ok("delete_cv_variant", id=variant.id, confirm=True)
    assert data["deleted"] is True and data["name"] == "Backend CV"
    assert data["applications_unlinked"] == [
        {"id": app.id, "position_title": app.position_title, "company": app.company.name}
    ]
    app.refresh_from_db()
    assert app.cv_variant_id is None  # the application stays, without a CV


# --- Interplay with pending interview proposals ---


def test_a_proposal_for_a_row_the_assistant_deleted_is_rejected_on_approval(experience):
    from interview.apply import TargetMissing, apply_proposal
    from interview.models import InterviewSession, ProfileProposal

    session = InterviewSession.objects.create()
    proposal = ProfileProposal.objects.create(
        session=session, target="experience", op="update", target_id=experience.id,
        payload={"role": "Staff Engineer"},
    )
    ok("delete_profile_experience", id=experience.id, confirm=True)

    with pytest.raises(TargetMissing):
        apply_proposal(proposal)
    assert proposal.status == ProfileProposal.Status.REJECTED
    assert not Experience.objects.exists()


def test_a_proposal_applies_its_fields_on_top_of_an_assistant_update(experience):
    from interview.apply import apply_proposal
    from interview.models import InterviewSession, ProfileProposal

    session = InterviewSession.objects.create()
    proposal = ProfileProposal.objects.create(
        session=session, target="experience", op="update", target_id=experience.id,
        payload={"role": "Staff Engineer"},
    )
    ok("update_profile_experience", id=experience.id, company="Globex", role="Lead")

    apply_proposal(proposal)
    experience.refresh_from_db()
    # Partial payloads: the proposal only overwrites the field it proposed.
    assert (experience.company, experience.role) == ("Globex", "Staff Engineer")


# --- Prompt ---


def test_system_prompt_covers_profile_tools_and_confirmed_deletes():
    from assistant.prompts import SYSTEM_PROMPT

    text = " ".join(SYSTEM_PROMPT.split())
    assert "delete_profile_*" in text and "delete_cv_variant" in text
    assert "confirm" in text.lower()
    assert "my profile" in text.lower()


def test_projects_can_be_linked_to_a_freelance_experience(profile):
    gig = ok(
        "create_profile_experience",
        company="Client", role="Consultant", start_date="2024-01-01", employment_type="freelance",
    )
    assert gig["employment_type"] == "freelance"
    project = ok("create_profile_project", name="Shop", experience=gig["id"])
    assert Project.objects.get(pk=project["id"]).experience_id == gig["id"]
    unlinked = ok("update_profile_project", id=project["id"], experience=None)
    assert unlinked["experience"] is None
