"""/api/interview/: interview sessions, their proposals, and approving or rejecting one.

Proposals are created by the interviewer's tools only, never through this API.
"""

from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response

from assistant import errors, history
from assistant import views as assistant_views
from assistant.llm import LLMNotConfigured
from assistant.service import TurnRejected
from assistant.views import EventStreamRenderer

from . import chat, services
from .apply import InvalidProposal, ProposalNotPending, TargetMissing, apply_proposal, reject_proposal

# `code` of the 409 responses of approve and reject.
NOT_PENDING = "not_pending"  # already approved or rejected
TARGET_MISSING = "target_missing"  # the row to update or delete is gone; the proposal is now rejected
from .serializers import InterviewChatSerializer, InterviewSessionSerializer, ProfileProposalSerializer


class InterviewSessionViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = services.session_queryset()
    serializer_class = InterviewSessionSerializer

    @action(detail=True, methods=["get"])
    def proposals(self, request, pk=None):
        """The session's proposals, oldest first; `?status=` filters by status."""
        session = self.get_object()
        try:
            rows = services.list_proposals(session, request.query_params.get("status"))
        except services.InvalidStatusFilter as exc:
            return Response({"status": [str(exc)]}, status=status.HTTP_400_BAD_REQUEST)
        return Response(ProfileProposalSerializer(rows, many=True).data)

    @action(
        detail=True,
        methods=["post"],
        parser_classes=[JSONParser],
        renderer_classes=[JSONRenderer, EventStreamRenderer],
    )
    def chat(self, request, pk=None):
        """Run one interview turn and stream it as Server-Sent Events.

        Same contract as /api/assistant/chat/ (status, token, error, done, keepalive
        comments; JSON errors with a `code` before the stream starts, and a turn that
        failed before any output answered as JSON with an HTTP status and `mutated`, see
        assistant.views.turn_response), plus `proposal` (a proposal was created) and
        `phase` (the interview moved on), which count as output.
        """
        refused = assistant_views.refuse(request)
        if refused is not None:
            return refused
        session = self.get_object()
        data, invalid = assistant_views.parse(InterviewChatSerializer, request)
        if invalid is not None:
            return invalid
        try:
            interviewer = chat.get_interviewer()
        except LLMNotConfigured as exc:
            return Response(
                {"detail": str(exc), "code": errors.NOT_CONFIGURED}, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        if chat.cap_reached():
            return assistant_views.event_stream(iter([
                {"type": "error", "code": errors.DAILY_CAP, "message": "The interview's daily AI spend cap is reached."},
                {"type": "done", "mutated": False},
            ]))
        references, invalid = assistant_views.resolve_attachments(data["attachment_ids"])
        if invalid is not None:
            return invalid
        try:
            events = interviewer.stream(session, data["message"], data["language"], references)
        except TurnRejected as exc:
            return Response({"detail": str(exc), "code": exc.code}, status=exc.status)
        return assistant_views.turn_response(events)

    @action(detail=True, methods=["get"])
    def messages(self, request, pk=None):
        """The session's conversation as the user saw it: typed messages (with file names)
        and answers; tool calls, thinking and file contents are left out."""
        session = self.get_object()
        with history.checkpointer() as saver:
            rendered = history.transcript(history.messages(saver, session.thread_id))
        return Response(rendered)


class ProfileProposalViewSet(viewsets.GenericViewSet):
    queryset = services.proposal_queryset()
    serializer_class = ProfileProposalSerializer

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        """Apply the proposal, or the edited `payload` sent with the request."""
        proposal = self.get_object()
        payload = request.data.get("payload") if hasattr(request.data, "get") else None
        try:
            apply_proposal(proposal, payload_override=payload)
        except ProposalNotPending as exc:
            return Response({"detail": exc.detail, "code": NOT_PENDING}, status=status.HTTP_409_CONFLICT)
        except TargetMissing as exc:
            # The proposal was marked rejected: it can never apply.
            return Response({"detail": exc.detail, "code": TARGET_MISSING}, status=status.HTTP_409_CONFLICT)
        except InvalidProposal as exc:
            body = exc.detail if isinstance(exc.detail, dict) else {"detail": exc.detail}
            return Response(body, status=status.HTTP_400_BAD_REQUEST)
        return Response(self.get_serializer(proposal).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        proposal = self.get_object()
        try:
            reject_proposal(proposal)
        except ProposalNotPending as exc:
            return Response({"detail": exc.detail, "code": NOT_PENDING}, status=status.HTTP_409_CONFLICT)
        return Response(self.get_serializer(proposal).data)
