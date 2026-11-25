"""/api/assistant/conversations/: list, read, rename, link and delete assistant threads.

Rows are created by the chat itself (conversations.record_turn), never through this API.
"""

from rest_framework import mixins, serializers, status, viewsets
from rest_framework.response import Response

from . import errors, history, lifecycle, repositories
from .models import Conversation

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
    queryset = repositories.conversation_queryset()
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
        """Deletes the row and the thread's checkpoints, unless a turn is running on it."""
        try:
            lifecycle.delete_conversation(self.get_object())
        except lifecycle.ConversationBusy:
            return Response({"detail": BUSY_DETAIL, "code": errors.BUSY}, status=status.HTTP_409_CONFLICT)
        return Response(status=status.HTTP_204_NO_CONTENT)
