"""/api/interview/: sessions, their proposals, and approving or rejecting a proposal."""

import datetime as dt
import uuid

import pytest

from interview.models import InterviewSession, ProfileProposal
from resume.models import Profile, Skill

pytestmark = pytest.mark.django_db

SESSIONS = "/api/interview/sessions/"


def proposals_url(session):
    return f"{SESSIONS}{session.id}/proposals/"


def approve_url(proposal):
    return f"/api/interview/proposals/{proposal.pk}/approve/"


def reject_url(proposal):
    return f"/api/interview/proposals/{proposal.pk}/reject/"


# --- Sessions ---------------------------------------------------------------


def test_create_a_session(api):
    response = api.post(SESSIONS, {}, format="json")
    assert response.status_code == 201
    session = InterviewSession.objects.get()
    assert response.data["id"] == str(session.id)
    assert response.data["thread_id"] == f"interview:{session.id}"
    assert response.data["phase"] == "identity"


def test_create_ignores_client_supplied_thread_and_phase(api):
    response = api.post(SESSIONS, {"thread_id": "evil", "phase": "done"}, format="json")
    assert response.status_code == 201
    session = InterviewSession.objects.get()
    assert session.thread_id.startswith("interview:")
    assert session.phase == "identity"


def test_list_sessions_newest_first(api):
    older = InterviewSession.objects.create()
    newer = InterviewSession.objects.create()
    # Two creates can land in the same clock tick on Windows.
    InterviewSession.objects.filter(pk=older.pk).update(created_at=newer.created_at - dt.timedelta(seconds=1))
    response = api.get(SESSIONS)
    assert response.status_code == 200
    assert [row["id"] for row in response.data["results"]] == [str(newer.id), str(older.id)]


def test_retrieve_a_session_with_its_pending_count(api, session, propose):
    propose("skill", "create", {"name": "Go"})
    propose("skill", "create", {"name": "Rust"}, status="rejected")
    response = api.get(f"{SESSIONS}{session.id}/")
    assert response.status_code == 200
    assert response.data["thread_id"] == session.thread_id
    assert response.data["pending_count"] == 1


def test_retrieve_an_unknown_session_is_404(api):
    assert api.get(f"{SESSIONS}{uuid.uuid4()}/").status_code == 404


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_sessions_cannot_be_edited_or_deleted(api, session, method):
    response = getattr(api, method)(f"{SESSIONS}{session.id}/", {"phase": "done"}, format="json")
    assert response.status_code == 405


# --- Proposals of a session -------------------------------------------------


def test_list_proposals_of_a_session(api, session, propose):
    first = propose("skill", "create", {"name": "Go"}, rationale="Said so.", inferred=True)
    propose("profile", "update", {"headline": "Dev"}, status="approved")
    InterviewSession.objects.create().proposals.create(target="skill", op="create", payload={})

    response = api.get(proposals_url(session))
    assert response.status_code == 200
    assert len(response.data) == 2
    row = response.data[0]
    assert row["id"] == first.pk
    assert str(row["session"]) == str(session.id)
    assert row["target"] == "skill" and row["op"] == "create"
    assert row["payload"] == {"name": "Go"}
    assert row["rationale"] == "Said so." and row["inferred"] is True
    assert row["status"] == "pending" and row["resolved_at"] is None


def test_filter_proposals_by_status(api, session, propose):
    pending = propose("skill", "create", {"name": "Go"})
    propose("skill", "create", {"name": "Rust"}, status="rejected")
    response = api.get(proposals_url(session), {"status": "pending"})
    assert [row["id"] for row in response.data] == [pending.pk]


def test_filter_by_an_unknown_status_is_400(api, session):
    response = api.get(proposals_url(session), {"status": "maybe"})
    assert response.status_code == 400


def test_proposals_of_an_unknown_session_is_404(api):
    assert api.get(f"{SESSIONS}{uuid.uuid4()}/proposals/").status_code == 404


# --- Approve / reject -------------------------------------------------------


def test_approve_applies_the_proposal(api, propose, profile):
    proposal = propose("skill", "create", {"name": "Go"})
    response = api.post(approve_url(proposal), {}, format="json")
    assert response.status_code == 200
    assert response.data["status"] == "approved"
    assert response.data["resolved_at"] is not None
    assert Skill.objects.get().name == "Go"


def test_approve_with_an_edited_payload(api, propose, profile):
    proposal = propose("profile", "update", {"headline": "Dev"})
    response = api.post(approve_url(proposal), {"payload": {"headline": "Backend dev"}}, format="json")
    assert response.status_code == 200
    assert response.data["payload"] == {"headline": "Backend dev"}
    assert Profile.load().headline == "Backend dev"


def test_approve_an_invalid_payload_is_400_and_stays_pending(api, propose, profile):
    proposal = propose("skill", "create", {"name": "Go"})
    response = api.post(approve_url(proposal), {"payload": {"name": ""}}, format="json")
    assert response.status_code == 400
    assert "name" in response.data
    proposal.refresh_from_db()
    assert proposal.status == "pending"
    assert not Skill.objects.exists()


def test_approve_a_non_object_payload_is_400(api, propose, profile):
    proposal = propose("skill", "create", {"name": "Go"})
    response = api.post(approve_url(proposal), {"payload": "Go"}, format="json")
    assert response.status_code == 400
    assert "detail" in response.data


def test_approve_a_proposal_whose_row_is_gone_is_409_and_rejects_it(api, session, propose, profile):
    proposal = propose("skill", "delete", target_id=999)
    response = api.post(approve_url(proposal), {}, format="json")
    assert response.status_code == 409
    assert response.data["code"] == "target_missing"
    proposal.refresh_from_db()
    assert proposal.status == "rejected"
    assert api.get(f"{SESSIONS}{session.id}/").data["pending_count"] == 0


def test_approve_with_a_null_payload_applies_the_original(api, propose, profile):
    proposal = propose("skill", "create", {"name": "Go"})
    response = api.post(approve_url(proposal), {"payload": None}, format="json")
    assert response.status_code == 200
    assert Skill.objects.get().name == "Go"


def test_approve_a_delete_with_an_edited_payload_is_400(api, propose, profile):
    row = profile.skills.create(name="Go")
    proposal = propose("skill", "delete", target_id=row.pk)
    response = api.post(approve_url(proposal), {"payload": {"name": "x"}}, format="json")
    assert response.status_code == 400
    assert Skill.objects.filter(pk=row.pk).exists()


@pytest.mark.parametrize("status", ["approved", "rejected"])
def test_approve_a_resolved_proposal_is_409(api, propose, status):
    proposal = propose("skill", "create", {"name": "Go"}, status=status)
    response = api.post(approve_url(proposal), {}, format="json")
    assert response.status_code == 409
    assert response.data["code"] == "not_pending"
    assert not Skill.objects.exists()


def test_reject(api, propose, profile):
    proposal = propose("skill", "create", {"name": "Go"})
    response = api.post(reject_url(proposal), {}, format="json")
    assert response.status_code == 200
    assert response.data["status"] == "rejected"
    assert not Skill.objects.exists()


@pytest.mark.parametrize("status", ["approved", "rejected"])
def test_reject_a_resolved_proposal_is_409(api, propose, status):
    proposal = propose("skill", "create", {"name": "Go"}, status=status)
    response = api.post(reject_url(proposal), {}, format="json")
    assert response.status_code == 409
    assert response.data["code"] == "not_pending"
    proposal.refresh_from_db()
    assert proposal.status == status


def test_unknown_proposal_is_404(api, db):
    assert api.post("/api/interview/proposals/999/approve/", {}, format="json").status_code == 404
    assert api.post("/api/interview/proposals/999/reject/", {}, format="json").status_code == 404


def test_proposals_cannot_be_created_or_edited_through_the_api(api, propose):
    proposal = propose("skill", "create", {"name": "Go"})
    assert api.post("/api/interview/proposals/", {}, format="json").status_code in (404, 405)
    assert api.patch(f"/api/interview/proposals/{proposal.pk}/", {}, format="json").status_code in (404, 405)
    assert ProfileProposal.objects.count() == 1
