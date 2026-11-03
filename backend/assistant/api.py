"""/api/assistant/conversations/: list, read, rename, link and delete assistant threads.

Rows are created by the chat itself (conversations.record_turn), never through this API.
"""

import logging
import sqlite3

from django.db import transaction
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.response import Response

from . import errors, history
from .leases import SqliteLeases
from .models import Conversation
from .service import LEASE_SECONDS

logger = logging.getLogger(__name__)

BUSY_DETAIL = "The assistant is answering in this conversation."

class ConversationSerializer(serializers.ModelSerializer):
    application_label = serializers.SerializerMethodField()
    company_name = serializers.CharField(source="company.name", read_only=True, default=None)
    contact_name = serializers.CharField(source="contact.full_name", read_only=True, default=None)

    class Meta:
        model = Conversation
        fields = [
            "id", "thread_id", "title",
            "application", "application_label", "company", "company_name", "contact", "contact_name",
            "created_at", "updated_at", "last_message_at",
        ]
        # The title's max length and non-blank (after trimming) checks come from the model field.
        read_only_fields = ["thread_id", "created_at", "updated_at", "last_message_at"]

    def get_application_label(self, conversation):
        application = conversation.application
        return f"{application.position_title} @ {application.company.name}" if application else None

    def validate(self, attrs):
        """A linked application decides the company: none given takes its company, another is refused.

        Only checked when the request touches a link, so a rename never rewrites links.
        """
        if "application" not in attrs and "company" not in attrs:
            return attrs
        application = attrs["application"] if "application" in attrs else getattr(self.instance, "application", None)
        if application is None:
            return attrs
        company = attrs.get("company")
        if company is None:
            attrs["company"] = application.company
        elif company != application.company:
            raise serializers.ValidationError(
                {"company": f"The linked application is at {application.company.name}; link that company or none."}
            )
        return attrs


class ConversationViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Conversation.objects.select_related("application__company", "company", "contact")
    serializer_class = ConversationSerializer
    lookup_field = "thread_id"
    lookup_value_regex = "[^/]+"
    # Only PATCH: a PUT would have to resend every link.
    http_method_names = ["get", "patch", "delete", "head", "options"]
    filterset_fields = ["application", "company", "contact"]
    search_fields = ["title"]
    ordering_fields = ["last_message_at", "created_at", "title"]

    def retrieve(self, request, *args, **kwargs):
        conversation = self.get_object()
        with history.checkpointer() as saver:
            saved = history.messages(saver, conversation.thread_id)
        # has_history false: the row outlived its checkpoints (see destroy), so there is
        # nothing to continue; the UI says so and offers to delete it.
        return Response(
            {**self.get_serializer(conversation).data, "messages": history.transcript(saved), "has_history": bool(saved)}
        )

    def destroy(self, request, *args, **kwargs):
        """Deletes the row and the thread's checkpoints, unless a turn is running on it.

        Order: the row is deleted inside a transaction, the checkpoints are deleted (in
        their own SQLite transaction) before it commits. A failed checkpoint delete rolls
        the row back, so both stay as they were and the delete can be retried. The other
        order could leave a listed row with an empty history, or checkpoints without a
        row that the startup backfill would bring back. Only a failed commit after the
        checkpoints are gone leaves a row without history; retrieve flags it.

        Files sent in the thread are left alone: attachments.py keeps the bytes of every
        file a conversation received, and only hides them when they are deleted.
        """
        conversation = self.get_object()
        thread_id = conversation.thread_id
        path = history.db_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            leases = SqliteLeases(path, ttl=LEASE_SECONDS)
            token = leases.acquire(thread_id)
        except sqlite3.OperationalError:
            # The lease table is locked for longer than the timeout: a turn is busy writing.
            logger.warning("Lease table busy while deleting thread %s", thread_id, exc_info=True)
            token = None
        if token is None:
            return Response({"detail": BUSY_DETAIL, "code": errors.BUSY}, status=status.HTTP_409_CONFLICT)
        try:
            with transaction.atomic():
                conversation.delete()
                with history.checkpointer() as saver:
                    history.delete(saver, thread_id)
        finally:
            try:
                leases.release(thread_id, token)
            except Exception:
                # The lease expires on its own; the delete itself already happened (or not).
                logger.exception("Could not release the delete lease (thread %s)", thread_id)
        return Response(status=status.HTTP_204_NO_CONTENT)
