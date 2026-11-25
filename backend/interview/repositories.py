"""Persistence of the interview app: every ORM query lives here."""

from django.db.models import Count, Q

from .models import InterviewSession, ProfileProposal

Status = ProfileProposal.Status


def session_queryset():
    """Sessions newest first, with their number of pending proposals."""
    return InterviewSession.objects.annotate(
        pending_count=Count("proposals", filter=Q(proposals__status=Status.PENDING))
    ).order_by("-created_at")


def proposal_queryset():
    return ProfileProposal.objects.all()


def session_proposals(session, status=None):
    rows = session.proposals.all()
    return rows if status is None else rows.filter(status=status)


def pending_proposals(session):
    return session.proposals.filter(status=Status.PENDING)


def create_proposal(**fields):
    return ProfileProposal.objects.create(**fields)


def set_payload(proposal_pk, payload):
    ProfileProposal.objects.filter(pk=proposal_pk).update(payload=payload)


def resolve_pending(proposal_pk, status, resolved_at):
    """Move a pending proposal to `status`; True when this call won, False when it was not pending."""
    return bool(
        ProfileProposal.objects.filter(pk=proposal_pk, status=Status.PENDING).update(
            status=status, resolved_at=resolved_at
        )
    )


def set_phase(session, phase):
    session.phase = phase
    session.save(update_fields=["phase", "updated_at"])
