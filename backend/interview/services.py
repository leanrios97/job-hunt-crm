"""Use cases of the interview app: what the API layer calls."""

from . import repositories
from .repositories import proposal_queryset, session_queryset  # noqa: F401  (viewset querysets)
from .models import ProfileProposal


class InvalidStatusFilter(ValueError):
    def __init__(self):
        allowed = ", ".join(ProfileProposal.Status.values)
        super().__init__(f"Must be one of: {allowed}.")


def list_proposals(session, status=None):
    """The session's proposals, oldest first; raises InvalidStatusFilter on an unknown status."""
    if status is not None and status not in ProfileProposal.Status.values:
        raise InvalidStatusFilter
    return repositories.session_proposals(session, status)
