"""The interviewer's tools: its own registry, bound to one session, writing proposals only."""

import json

import pytest

from assistant import tools as assistant_tools
from interview import tools
from interview.models import InterviewSession, ProfileProposal
from resume.models import Experience, Profile, Skill

pytestmark = pytest.mark.django_db

NAMES = {"get_profile", "propose_profile_change", "set_phase"}


@pytest.fixture
def run(session):
    return tools.make_run_tool(session)


def ok(run, name, **arguments):
    outcome = run(name, arguments)
    assert not outcome.is_error, outcome.content
    return json.loads(outcome.content)


def error(run, name, **arguments):
    outcome = run(name, arguments)
    assert outcome.is_error, outcome.content
    return json.loads(outcome.content)["error"]


# --- Registry ---------------------------------------------------------------


def test_the_interviewer_has_its_own_tools():
    assert {d["name"] for d in tools.definitions()} == NAMES


def test_interview_tools_are_not_in_the_global_assistant_registry():
    global_names = {d["name"] for d in assistant_tools.definitions()}
    assert not NAMES & global_names
    assert not NAMES & set(assistant_tools.TOOLS)


def test_global_assistant_tools_are_not_available_to_the_interviewer(run):
    assert "Unknown tool" in error(run, "list_catalog")


def test_the_session_is_not_part_of_any_tool_schema():
    for definition in tools.definitions():
        assert "session" not in definition["input_schema"]["properties"]


# --- get_profile ------------------------------------------------------------


def test_get_profile_returns_the_profile_with_its_sections(run, profile, experience):
    profile.full_name = "Ada"
    profile.save()
    profile.skills.create(name="Python")
    data = ok(run, "get_profile")
    assert data["full_name"] == "Ada"
    assert data["experiences"][0]["id"] == experience.pk
    assert data["skills"][0]["name"] == "Python"
    assert data["education"] == [] and data["projects"] == []


def test_get_profile_does_not_mutate(run, profile):
    assert not run("get_profile", {}).mutated


# --- propose_profile_change -------------------------------------------------


def test_propose_creates_a_pending_proposal_and_never_touches_the_resume(run, session, profile):
    data = ok(
        run, "propose_profile_change",
        target="skill", op="create", payload={"name": "Python"},
        rationale="The user said they use Python daily.", inferred=False,
    )
    proposal = ProfileProposal.objects.get()
    assert data == {"proposal_id": proposal.pk, "status": "pending"}
    assert proposal.session == session
    assert (proposal.target, proposal.op, proposal.target_id) == ("skill", "create", None)
    assert proposal.payload == {"name": "Python"}
    assert proposal.rationale == "The user said they use Python daily."
    assert proposal.inferred is False
    assert not Skill.objects.exists()


def test_propose_records_inferred_changes(run, profile):
    ok(run, "propose_profile_change", target="profile", op="update",
       payload={"headline": "Backend engineer"}, rationale="Inferred.", inferred=True)
    assert ProfileProposal.objects.get().inferred is True
    assert Profile.load().headline == ""


def test_propose_update_of_an_existing_row(run, experience):
    ok(run, "propose_profile_change", target="experience", op="update",
       target_id=experience.pk, payload={"role": "Lead"}, rationale="Promoted.")
    experience.refresh_from_db()
    assert experience.role == "Dev"
    assert ProfileProposal.objects.get().target_id == experience.pk


def test_propose_delete_of_an_existing_row(run, experience):
    ok(run, "propose_profile_change", target="experience", op="delete",
       target_id=experience.pk, rationale="Duplicate.")
    assert Experience.objects.filter(pk=experience.pk).exists()
    assert ProfileProposal.objects.get().payload == {}


def test_propose_with_an_invalid_payload_returns_field_errors(run, profile):
    detail = error(run, "propose_profile_change", target="experience", op="create",
                   payload={"company": "Acme"}, rationale="x")
    assert {"role", "start_date"} <= set(detail)
    assert not ProfileProposal.objects.exists()


def test_propose_update_validates_partially(run, experience):
    detail = error(run, "propose_profile_change", target="experience", op="update",
                   target_id=experience.pk, payload={"start_date": "yesterday"}, rationale="x")
    assert set(detail) == {"start_date"}


@pytest.mark.parametrize("op", ["update", "delete"])
def test_propose_update_or_delete_needs_an_existing_target_id(run, profile, op):
    payload = {"name": "Go"} if op == "update" else {}
    assert "target_id" in error(run, "propose_profile_change", target="skill", op=op,
                                payload=payload, rationale="x")
    assert "no skill with id 999" in error(run, "propose_profile_change", target="skill", op=op,
                                           target_id=999, payload=payload, rationale="x")
    assert not ProfileProposal.objects.exists()


def test_propose_rejects_unknown_targets_and_ops(run, profile):
    assert "target" in error(run, "propose_profile_change", target="hobby", op="create",
                             payload={}, rationale="x")
    assert "op" in error(run, "propose_profile_change", target="skill", op="merge",
                         payload={}, rationale="x")


def test_propose_rejects_unknown_payload_fields(run, profile):
    detail = error(run, "propose_profile_change", target="skill", op="create",
                   payload={"name": "Go", "years": 3}, rationale="x")
    assert "years" in detail


# --- set_phase --------------------------------------------------------------


def test_set_phase_moves_the_bound_session(run, session):
    other = InterviewSession.objects.create()
    outcome = run("set_phase", {"phase": "education"})
    assert json.loads(outcome.content) == {"phase": "education"}
    session.refresh_from_db()
    other.refresh_from_db()
    assert session.phase == "education"
    assert other.phase == "identity"


def test_set_phase_rejects_an_unknown_phase(run, session):
    assert "phase" in error(run, "set_phase", phase="hobbies")
    session.refresh_from_db()
    assert session.phase == "identity"


# --- Stream events ----------------------------------------------------------


def test_a_successful_proposal_attaches_a_proposal_event(run, profile):
    outcome = run("propose_profile_change", {
        "target": "skill", "op": "create", "payload": {"name": "Go"}, "rationale": "Said so.",
    })
    proposal = ProfileProposal.objects.get()
    (event,) = outcome.events
    assert event["type"] == "proposal"
    assert event["proposal"]["id"] == proposal.pk
    assert event["proposal"]["status"] == "pending"
    assert event["proposal"]["payload"] == {"name": "Go"}
    assert event["proposal"]["session"] == str(proposal.session_id)
    json.dumps(event)  # plain JSON, ready for the SSE stream


def test_a_failed_proposal_attaches_no_event(run, profile):
    outcome = run("propose_profile_change", {"target": "skill", "op": "create", "payload": {}, "rationale": "x"})
    assert outcome.is_error and outcome.events == ()


def test_set_phase_attaches_a_phase_event(run):
    assert run("set_phase", {"phase": "skills"}).events == ({"type": "phase", "phase": "skills"},)


def test_get_profile_attaches_no_event(run, profile):
    assert run("get_profile", {}).events == ()


# --- Tighter validation -----------------------------------------------------


def test_propose_delete_with_a_payload_is_refused(run, experience):
    assert "payload" in json.dumps(error(run, "propose_profile_change", target="experience", op="delete",
                                         target_id=experience.pk, payload={"role": "x"}, rationale="x"))
    assert not ProfileProposal.objects.exists()


def test_propose_a_profile_change_with_a_target_id_is_refused(run, profile):
    assert "target_id" in json.dumps(error(run, "propose_profile_change", target="profile", op="update",
                                           target_id=1, payload={"headline": "x"}, rationale="x"))


def test_an_exact_duplicate_of_a_pending_proposal_is_refused(run, profile):
    first = ok(run, "propose_profile_change", target="skill", op="create", payload={"name": "Go"}, rationale="a")
    detail = error(run, "propose_profile_change", target="skill", op="create", payload={"name": "Go"},
                   rationale="said again")
    assert "already proposed" in detail
    assert str(first["proposal_id"]) in detail
    assert ProfileProposal.objects.count() == 1


def test_a_resolved_proposal_does_not_block_proposing_it_again(run, profile):
    ok(run, "propose_profile_change", target="skill", op="create", payload={"name": "Go"}, rationale="a")
    ProfileProposal.objects.update(status="rejected")
    ok(run, "propose_profile_change", target="skill", op="create", payload={"name": "Go"}, rationale="b")


def test_a_duplicate_in_another_session_is_allowed(run, profile):
    other = InterviewSession.objects.create()
    other.proposals.create(target="skill", op="create", payload={"name": "Go"})
    ok(run, "propose_profile_change", target="skill", op="create", payload={"name": "Go"}, rationale="a")


def test_pending_proposals_per_session_are_capped(run, session, profile):
    from interview.tools import MAX_PENDING_PROPOSALS

    ProfileProposal.objects.bulk_create(
        ProfileProposal(session=session, target="skill", op="create", payload={"name": f"S{i}"})
        for i in range(MAX_PENDING_PROPOSALS)
    )
    detail = error(run, "propose_profile_change", target="skill", op="create", payload={"name": "Go"},
                   rationale="x")
    assert "pending" in detail and "review" in detail
    assert ProfileProposal.objects.count() == MAX_PENDING_PROPOSALS


def test_set_phase_can_move_backwards(run, session):
    session.phase = "goals"
    session.save()
    assert ok(run, "set_phase", phase="identity") == {"phase": "identity"}
    session.refresh_from_db()
    assert session.phase == "identity"


def test_a_duplicate_is_detected_whatever_the_key_order(run, profile):
    ok(run, "propose_profile_change", target="skill", op="create",
       payload={"name": "Go", "category": "Backend"}, rationale="a")
    assert "already proposed" in error(run, "propose_profile_change", target="skill", op="create",
                                       payload={"category": "Backend", "name": "Go"}, rationale="b")
