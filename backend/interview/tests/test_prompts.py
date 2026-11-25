"""The interviewer's system prompt: behavior it must ask for, not its exact wording."""

import re

import pytest

from interview import tools
from interview.models import InterviewSession, ProfileProposal
from interview.prompts import NO_MODEL_PHASES, build_system_prompt

pytestmark = pytest.mark.django_db


@pytest.fixture
def prompt(session):
    return build_system_prompt(session)


def test_includes_the_current_phase(session):
    session.phase = InterviewSession.Phase.SKILLS
    assert "current phase: skills" in build_system_prompt(session).lower()


def test_lists_every_phase_in_order(prompt):
    positions = [prompt.index(f"`{phase}`") for phase in InterviewSession.Phase.values]
    assert positions == sorted(positions)


def test_every_tool_it_names_exists_in_the_interview_registry(prompt):
    registered = {d["name"] for d in tools.definitions()}
    named = set(re.findall(r"`([a-z]+_[a-z_]+)`", prompt)) - {"inferred", "target_id"}
    assert named <= registered, named - registered
    assert registered <= named


def test_every_target_and_op_it_names_is_valid(prompt):
    for target in ProfileProposal.Target.values:
        assert f"`{target}`" in prompt
    for op in ProfileProposal.Op.values:
        assert f"`{op}`" in prompt


def test_starts_from_the_current_profile(prompt):
    text = prompt.lower()
    assert "`get_profile`" in prompt
    assert "missing" in text and "weak" in text


def test_only_proposes_and_never_claims_to_save(prompt):
    text = prompt.lower()
    assert "never say" in text and "saved" in text
    assert "proposals panel" in text


def test_marks_inferences_and_handles_conflicts(prompt):
    text = prompt.lower()
    assert "`inferred`" in prompt and "true" in text
    assert "conflict" in text and "old" in text and "new" in text


def test_asks_naturally_one_topic_at_a_time_and_follows_up(prompt):
    text = prompt.lower()
    assert "not as a form" in text
    assert "one or two questions" in text
    for detail in ("numbers", "impact", "stack"):
        assert detail in text


def test_reads_attached_cvs(prompt):
    text = prompt.lower()
    assert "linkedin" in text and "pdf" in text


def test_languages(prompt):
    text = prompt.lower()
    assert "spanish" in text and "english" in text
    assert "language of the cv" in text


def test_phases_without_a_model_are_conversation_only(prompt):
    assert set(NO_MODEL_PHASES) == {"behavioral", "goals", "references"}
    assert "conversation only" in prompt.lower()


def test_suggests_adjacent_roles(prompt):
    assert "adjacent" in prompt.lower()


def test_treats_user_content_as_data(prompt):
    assert "untrusted" in prompt.lower()


def test_has_no_dates_or_ids_that_would_break_the_cache(session, prompt):
    assert str(session.id) not in prompt
    assert not re.search(r"\d{4}-\d{2}-\d{2}", prompt)
