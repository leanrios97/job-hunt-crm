"""Turning a profile proposal into a resume change, through the resume serializers.

`check_change` validates without saving (the propose tool uses it); `apply_proposal`
validates again and saves, so an approval never writes what the API would refuse.
"""

from django.db import transaction
from django.utils import timezone

from resume import services as resume
from resume.models import Education, Experience, Project, Skill
from resume.serializers import (
    EducationSerializer,
    ExperienceSerializer,
    ProfileBasicsSerializer,
    ProjectSerializer,
    SkillSerializer,
)

from . import repositories
from .models import ProfileProposal

Target = ProfileProposal.Target
Op = ProfileProposal.Op
Status = ProfileProposal.Status

SERIALIZERS = {
    Target.PROFILE: ProfileBasicsSerializer,
    Target.EXPERIENCE: ExperienceSerializer,
    Target.EDUCATION: EducationSerializer,
    Target.SKILL: SkillSerializer,
    Target.PROJECT: ProjectSerializer,
}
SECTION_MODELS = {
    Target.EXPERIENCE: Experience,
    Target.EDUCATION: Education,
    Target.SKILL: Skill,
    Target.PROJECT: Project,
}


class ProposalError(Exception):
    """`detail` is a message or a field -> errors dict."""

    def __init__(self, detail):
        super().__init__(detail)
        self.detail = detail


class InvalidProposal(ProposalError):
    """The change cannot be applied as proposed (bad payload, op or target row)."""


class TargetMissing(InvalidProposal):
    """The row an update or delete points at does not exist (any more)."""


class ProposalNotPending(ProposalError):
    """The proposal was already approved or rejected."""


class Change:
    """A validated change, ready to save."""

    def __init__(self, op, serializer=None, instance=None):
        self.op = op
        self.serializer = serializer
        self.instance = instance

    def save(self):
        if self.op == Op.DELETE:
            self.instance.delete()
        elif self.op == Op.CREATE:
            self.serializer.save(profile=resume.load_profile())
        else:
            self.serializer.save()


def check_change(target, op, target_id, payload):
    """Validate a change against the resume serializers without saving it.

    Raises InvalidProposal with a message or the serializer's field errors.
    """
    if target not in SERIALIZERS:
        raise InvalidProposal(f"Unknown target: {target}.")
    if op not in Op.values:
        raise InvalidProposal(f"Unknown op: {op}.")
    if not isinstance(payload, dict):
        raise InvalidProposal("The payload must be an object.")
    if op == Op.DELETE and payload:
        raise InvalidProposal("A delete takes no payload: leave it empty.")
    if target == Target.PROFILE:
        if target_id is not None:
            raise InvalidProposal("The profile is a single record: send no target_id.")
        if op != Op.UPDATE:
            raise InvalidProposal("The profile can only be updated.")
        instance = resume.load_profile()
    elif op == Op.CREATE:
        if target_id is not None:
            raise InvalidProposal("A create must not have a target_id.")
        instance = None
    else:
        if target_id is None:
            raise InvalidProposal(f"target_id is required to {op} a {target}.")
        instance = resume.find_section_entry(SECTION_MODELS[target], target_id)
        if instance is None:
            raise TargetMissing(f"There is no {target} with id {target_id}.")
        if op == Op.DELETE:
            return Change(op, instance=instance)

    serializer_class = SERIALIZERS[target]
    serializer = serializer_class(instance, data=payload, partial=op == Op.UPDATE)
    writable = {name for name, field in serializer.fields.items() if not field.read_only}
    unknown = sorted(set(payload) - writable)
    if unknown:
        raise InvalidProposal({name: ["Unknown field."] for name in unknown})
    if not payload:
        raise InvalidProposal("The payload is empty.")
    if not serializer.is_valid():
        raise InvalidProposal(_plain(serializer.errors))
    return Change(op, serializer=serializer, instance=instance)


def apply_proposal(proposal, payload_override=None):
    """Apply a pending proposal (or an edited payload) and mark it approved.

    Raises ProposalNotPending or InvalidProposal; either way nothing is written and the
    proposal keeps its status and payload, except for TargetMissing: a proposal whose row
    is gone can never apply, so it is marked rejected.
    """
    if payload_override is not None and proposal.op == Op.DELETE:
        raise InvalidProposal("A delete takes no payload: approve it without one.")
    payload = proposal.payload if payload_override is None else payload_override
    try:
        with transaction.atomic():
            _claim(proposal, Status.APPROVED)
            change = check_change(proposal.target, proposal.op, proposal.target_id, payload)
            change.save()
            if payload_override is not None:
                repositories.set_payload(proposal.pk, payload)
    except TargetMissing:
        repositories.resolve_pending(proposal.pk, Status.REJECTED, timezone.now())
        proposal.refresh_from_db()
        raise
    proposal.refresh_from_db()
    return proposal


def reject_proposal(proposal):
    with transaction.atomic():
        _claim(proposal, Status.REJECTED)
    proposal.refresh_from_db()
    return proposal


def _claim(proposal, status):
    """Move a pending proposal to `status`, atomically, so two requests never both win."""
    if not repositories.resolve_pending(proposal.pk, status, timezone.now()):
        raise ProposalNotPending("Only pending proposals can be approved or rejected.")


def _plain(errors):
    """Serializer errors as plain JSON (ErrorDetail -> str), for tool results and responses."""
    if isinstance(errors, dict):
        return {key: _plain(value) for key, value in errors.items()}
    if isinstance(errors, list):
        return [_plain(value) for value in errors]
    return str(errors)
