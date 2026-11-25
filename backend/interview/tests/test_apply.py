"""Applying an approved proposal to the resume models (and rejecting one)."""

import pytest

from interview.apply import (
    InvalidProposal,
    ProposalNotPending,
    TargetMissing,
    apply_proposal,
    reject_proposal,
)
from interview.models import ProfileProposal
from resume.models import Education, Experience, Profile, Project, Skill

from .conftest import SECTION_CASES

pytestmark = pytest.mark.django_db

MODELS = {"experience": Experience, "education": Education, "skill": Skill, "project": Project}


def assert_approved(proposal):
    proposal.refresh_from_db()
    assert proposal.status == ProfileProposal.Status.APPROVED
    assert proposal.resolved_at is not None


def assert_still_pending(proposal):
    proposal.refresh_from_db()
    assert proposal.status == ProfileProposal.Status.PENDING
    assert proposal.resolved_at is None


# --- Profile ----------------------------------------------------------------


def test_profile_update_is_partial(propose, profile):
    profile.email = "keep@example.com"
    profile.save()
    proposal = propose("profile", "update", {"full_name": "Ada Lovelace"})
    apply_proposal(proposal)
    profile = Profile.load()
    assert profile.full_name == "Ada Lovelace"
    assert profile.email == "keep@example.com"
    assert_approved(proposal)


def test_profile_update_with_an_invalid_payload_stays_pending(propose, profile):
    proposal = propose("profile", "update", {"email": "not-an-email"})
    with pytest.raises(InvalidProposal) as exc:
        apply_proposal(proposal)
    assert "email" in exc.value.detail
    assert Profile.load().email == ""
    assert_still_pending(proposal)


@pytest.mark.parametrize("op", ["create", "delete"])
def test_profile_only_supports_update(propose, profile, op):
    proposal = propose("profile", op, {"full_name": "X"})
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal)
    assert_still_pending(proposal)


# --- Sections ---------------------------------------------------------------


@pytest.mark.parametrize("target", SECTION_CASES)
def test_section_create_attaches_to_the_profile(propose, profile, target):
    payload = SECTION_CASES[target][0]
    proposal = propose(target, "create", payload)
    apply_proposal(proposal)
    row = MODELS[target].objects.get()
    assert row.profile == profile
    for field, value in payload.items():
        assert str(getattr(row, field)) == value
    assert_approved(proposal)


@pytest.mark.parametrize("target", SECTION_CASES)
def test_section_update_is_partial(propose, section_rows, target):
    _, change, field = SECTION_CASES[target]
    row = section_rows[target]
    proposal = propose(target, "update", change, target_id=row.pk)
    apply_proposal(proposal)
    row.refresh_from_db()
    assert getattr(row, field) == change[field]
    assert_approved(proposal)


@pytest.mark.parametrize("target", SECTION_CASES)
def test_section_delete(propose, section_rows, target):
    row = section_rows[target]
    proposal = propose(target, "delete", target_id=row.pk)
    apply_proposal(proposal)
    assert not MODELS[target].objects.filter(pk=row.pk).exists()
    assert_approved(proposal)


@pytest.mark.parametrize("target", SECTION_CASES)
def test_section_create_with_missing_fields_stays_pending(propose, profile, target):
    proposal = propose(target, "create", {"order": 1})
    with pytest.raises(InvalidProposal) as exc:
        apply_proposal(proposal)
    assert isinstance(exc.value.detail, dict) and exc.value.detail
    assert not MODELS[target].objects.exists()
    assert_still_pending(proposal)


@pytest.mark.parametrize("op", ["update", "delete"])
@pytest.mark.parametrize("target", SECTION_CASES)
def test_a_proposal_whose_row_is_gone_is_rejected_as_stale(propose, profile, target, op):
    payload = {"order": 2} if op == "update" else {}
    proposal = propose(target, op, payload, target_id=999)
    with pytest.raises(TargetMissing):
        apply_proposal(proposal)
    proposal.refresh_from_db()
    assert proposal.status == ProfileProposal.Status.REJECTED
    assert proposal.resolved_at is not None


def test_a_row_deleted_after_the_proposal_makes_it_stale(propose, experience):
    proposal = propose("experience", "update", {"role": "Lead"}, target_id=experience.pk)
    experience.delete()
    with pytest.raises(TargetMissing):
        apply_proposal(proposal)
    assert ProfileProposal.objects.get(pk=proposal.pk).status == "rejected"


def test_a_delete_with_a_payload_is_invalid(propose, experience):
    proposal = propose("experience", "delete", {"role": "x"}, target_id=experience.pk)
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal)
    assert Experience.objects.filter(pk=experience.pk).exists()
    assert_still_pending(proposal)


def test_a_profile_proposal_with_a_target_id_is_invalid(propose, profile):
    proposal = propose("profile", "update", {"headline": "Dev"}, target_id=1)
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal)
    assert_still_pending(proposal)


def test_a_delete_cannot_be_approved_with_an_edited_payload(propose, experience):
    proposal = propose("experience", "delete", target_id=experience.pk)
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal, payload_override={"role": "x"})
    assert Experience.objects.filter(pk=experience.pk).exists()
    assert_still_pending(proposal)


def test_section_update_without_target_id_is_invalid(propose, experience):
    proposal = propose("experience", "update", {"role": "Lead"})
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal)
    assert_still_pending(proposal)


def test_unknown_fields_are_rejected_instead_of_silently_dropped(propose, experience):
    proposal = propose("experience", "update", {"salary": 10}, target_id=experience.pk)
    with pytest.raises(InvalidProposal) as exc:
        apply_proposal(proposal)
    assert "salary" in exc.value.detail
    assert_still_pending(proposal)


def test_an_invalid_update_leaves_the_row_untouched(propose, experience):
    proposal = propose(
        "experience", "update", {"role": "Lead", "start_date": "nope"}, target_id=experience.pk
    )
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal)
    experience.refresh_from_db()
    assert experience.role == "Dev"


def test_a_project_proposal_links_it_to_an_experience(propose, experience):
    proposal = propose("project", "create", {"name": "Billing", "experience": experience.pk})
    apply_proposal(proposal)
    assert Project.objects.get(name="Billing").experience == experience
    assert_approved(proposal)


def test_a_project_proposal_can_unlink_the_experience(propose, profile, experience):
    project = Project.objects.create(profile=profile, name="Billing", experience=experience)
    proposal = propose("project", "update", {"experience": None}, target_id=project.pk)
    apply_proposal(proposal)
    project.refresh_from_db()
    assert project.experience is None
    assert_approved(proposal)


def test_a_project_proposal_with_an_unknown_experience_stays_pending(propose, profile):
    proposal = propose("project", "create", {"name": "Billing", "experience": 9999})
    with pytest.raises(InvalidProposal) as exc:
        apply_proposal(proposal)
    assert "experience" in exc.value.detail
    assert not Project.objects.exists()
    assert_still_pending(proposal)


# --- Payload override -------------------------------------------------------


def test_an_edited_payload_is_applied_and_stored(propose, profile):
    proposal = propose("skill", "create", {"name": "Pyhton"})
    apply_proposal(proposal, payload_override={"name": "Python"})
    assert Skill.objects.get().name == "Python"
    proposal.refresh_from_db()
    assert proposal.payload == {"name": "Python"}
    assert_approved(proposal)


def test_an_invalid_edited_payload_keeps_the_original(propose, profile):
    proposal = propose("skill", "create", {"name": "Python"})
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal, payload_override={"name": ""})
    proposal.refresh_from_db()
    assert proposal.payload == {"name": "Python"}
    assert not Skill.objects.exists()
    assert_still_pending(proposal)


def test_a_non_object_edited_payload_is_invalid(propose, profile):
    proposal = propose("skill", "create", {"name": "Python"})
    with pytest.raises(InvalidProposal):
        apply_proposal(proposal, payload_override=["Python"])
    assert_still_pending(proposal)


# --- Status -----------------------------------------------------------------


@pytest.mark.parametrize("status", ["approved", "rejected"])
def test_only_pending_proposals_can_be_applied(propose, profile, status):
    proposal = propose("skill", "create", {"name": "Python"}, status=status)
    with pytest.raises(ProposalNotPending):
        apply_proposal(proposal)
    assert not Skill.objects.exists()


def test_a_stale_instance_cannot_apply_twice(propose, profile):
    proposal = propose("skill", "create", {"name": "Python"})
    stale = ProfileProposal.objects.get(pk=proposal.pk)
    apply_proposal(proposal)
    with pytest.raises(ProposalNotPending):
        apply_proposal(stale)
    assert Skill.objects.count() == 1


def test_reject_marks_rejected_without_touching_the_resume(propose, profile):
    proposal = propose("skill", "create", {"name": "Python"})
    reject_proposal(proposal)
    proposal.refresh_from_db()
    assert proposal.status == ProfileProposal.Status.REJECTED
    assert proposal.resolved_at is not None
    assert not Skill.objects.exists()


@pytest.mark.parametrize("status", ["approved", "rejected"])
def test_only_pending_proposals_can_be_rejected(propose, status):
    proposal = propose("skill", "create", {"name": "Python"}, status=status)
    with pytest.raises(ProposalNotPending):
        reject_proposal(proposal)
    proposal.refresh_from_db()
    assert proposal.status == status
