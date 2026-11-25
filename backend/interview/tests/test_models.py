"""Interview sessions and the profile changes they propose."""

import uuid

import pytest

from interview.models import InterviewSession, ProfileProposal

pytestmark = pytest.mark.django_db


def test_a_new_session_starts_at_identity_with_an_interview_thread():
    session = InterviewSession.objects.create()
    assert isinstance(session.id, uuid.UUID)
    assert session.phase == InterviewSession.Phase.IDENTITY
    assert session.thread_id == f"interview:{session.id}"
    assert session.created_at and session.updated_at


def test_phases_follow_the_interview_order():
    assert list(InterviewSession.Phase.values) == [
        "identity", "education", "experience", "skills", "projects",
        "behavioral", "goals", "references", "done",
    ]


def test_thread_ids_are_unique():
    first, second = InterviewSession.objects.create(), InterviewSession.objects.create()
    assert first.thread_id != second.thread_id
    assert InterviewSession._meta.get_field("thread_id").unique


def test_a_proposal_defaults_to_pending_and_stated():
    session = InterviewSession.objects.create()
    proposal = ProfileProposal.objects.create(
        session=session, target="skill", op="create", payload={"name": "Python"}
    )
    assert proposal.status == ProfileProposal.Status.PENDING
    assert proposal.inferred is False
    assert proposal.target_id is None
    assert proposal.rationale == ""
    assert proposal.resolved_at is None
    assert list(session.proposals.all()) == [proposal]


def test_choices():
    assert set(ProfileProposal.Target.values) == {"profile", "experience", "education", "skill", "project"}
    assert set(ProfileProposal.Op.values) == {"create", "update", "delete"}
    assert set(ProfileProposal.Status.values) == {"pending", "approved", "rejected"}


def test_deleting_a_session_deletes_its_proposals():
    session = InterviewSession.objects.create()
    ProfileProposal.objects.create(session=session, target="skill", op="create", payload={})
    session.delete()
    assert not ProfileProposal.objects.exists()
