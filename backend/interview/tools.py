"""The profile interviewer's tools.

They live in their own Registry, never in the CRM assistant's, and only ever write
proposals: the resume changes when the user approves one (interview/apply.py).
Every handler gets the interview session as context, outside the model input. Writes
attach a stream event ("proposal" or "phase") so the chat UI updates live.
"""

from assistant.tools.registry import Registry, ToolError, WithEvents, boolean, integer, string
from resume import services as resume
from resume.serializers import ProfileSerializer

from .apply import InvalidProposal, check_change
from . import repositories
from .models import InterviewSession, ProfileProposal
from .serializers import proposal_data

# Unreviewed proposals one session may hold: past it the model must wait for the user.
MAX_PENDING_PROPOSALS = 50

registry = Registry()
definitions = registry.definitions


def make_run_tool(session):
    """A `run_tool(name, arguments)` bound to `session`, as build_graph expects."""

    def run_tool(name, arguments):
        return registry.run(name, arguments, session=session)

    return run_tool


@registry.register(
    "get_profile",
    "The user's current resume profile: basics plus experiences, education, skills and "
    "projects, each row with its id (use it as target_id to update or delete it).",
)
def get_profile(arguments, session):
    return ProfileSerializer(resume.load_profile()).data


@registry.register(
    "propose_profile_change",
    "Propose one change to the resume profile. Nothing changes until the user approves it. "
    "target=profile only supports op=update (fields: full_name, headline, email, phone, "
    "location, linkedin_url, github_url, portfolio_url, summary). Sections: experience "
    "(company, role, location, start_date, end_date, description, highlights, "
    "employment_type: employee|freelance, order), "
    "education (institution, degree, start_date, end_date, order), skill (name, category, "
    "level, order), project (name, description, url, tech, experience: the id of the "
    "experience it was built in or null for a personal project, order). Dates are YYYY-MM-DD. "
    "update/delete need target_id from get_profile; update payloads hold only the changed "
    "fields. Invalid payloads return the field errors so you can fix and retry.",
    {
        "target": string("What to change.", enum=ProfileProposal.Target.values),
        "op": string("The operation.", enum=ProfileProposal.Op.values),
        "target_id": integer("The id of the row to update or delete.", nullable=True),
        "payload": {"type": "object", "description": "The fields to set (empty for delete)."},
        "rationale": string("Why: what the user said that supports this change."),
        "inferred": boolean("True when you inferred this instead of the user stating it."),
    },
    required=["target", "op", "rationale"],
    writes=True,
)
def propose_profile_change(arguments, session):
    target, op = arguments["target"], arguments["op"]
    target_id = arguments.get("target_id")
    payload = arguments.get("payload") or {}
    pending = repositories.pending_proposals(session)
    if pending.count() >= MAX_PENDING_PROPOSALS:
        raise ToolError(
            f"This session already has {MAX_PENDING_PROPOSALS} pending proposals. Ask the user to "
            "review them in the proposals panel before proposing more."
        )
    # Compared as dicts: the stored JSON text depends on key order.
    same_row = pending.filter(target=target, op=op, target_id=target_id)
    duplicate = next((p for p in same_row if p.payload == payload), None)
    if duplicate is not None:
        raise ToolError(
            f"This exact change is already proposed and pending (proposal {duplicate.pk}): do not "
            "propose it again."
        )
    try:
        check_change(target, op, target_id, payload)
    except InvalidProposal as exc:
        raise ToolError(exc.detail) from exc
    proposal = repositories.create_proposal(
        session=session,
        target=target,
        op=op,
        target_id=target_id,
        payload=payload,
        rationale=arguments["rationale"],
        inferred=arguments.get("inferred", False),
    )
    return WithEvents(
        {"proposal_id": proposal.pk, "status": proposal.status},
        [{"type": "proposal", "proposal": proposal_data(proposal)}],
    )


@registry.register(
    "set_phase",
    "Move the interview to another phase once the current one is covered.",
    {"phase": string("The phase to move to.", enum=InterviewSession.Phase.values)},
    required=["phase"],
    writes=True,
)
def set_phase(arguments, session):
    repositories.set_phase(session, arguments["phase"])
    return WithEvents({"phase": session.phase}, [{"type": "phase", "phase": session.phase}])
