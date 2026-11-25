"""Serializers of the interview API and of the interviewer's stream events."""

from rest_framework import serializers

from assistant import attachments
from assistant.views import MAX_MESSAGE_LENGTH

from .models import InterviewSession, ProfileProposal


class InterviewSessionSerializer(serializers.ModelSerializer):
    pending_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = InterviewSession
        fields = ["id", "thread_id", "phase", "pending_count", "created_at", "updated_at"]
        read_only_fields = fields


class ProfileProposalSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProfileProposal
        fields = [
            "id", "session", "target", "op", "target_id", "payload", "rationale",
            "inferred", "status", "created_at", "resolved_at",
        ]
        read_only_fields = fields


def proposal_data(proposal):
    """A proposal as plain JSON (UUIDs and datetimes as strings), e.g. for an SSE event."""
    data = dict(ProfileProposalSerializer(proposal).data)
    data["session"] = str(data["session"])
    return data


class InterviewChatSerializer(serializers.Serializer):
    """One interview message; the limits are the assistant chat's."""

    message = serializers.CharField(max_length=MAX_MESSAGE_LENGTH, allow_blank=True)
    attachment_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        max_length=attachments.MAX_PER_MESSAGE,
        required=False,
        default=list,
    )
    # The app's language, a hint for the reply language (the model follows the user's).
    language = serializers.ChoiceField(choices=("es", "en"), default="en")

    def validate(self, attrs):
        if not attrs["message"] and not attrs["attachment_ids"]:
            raise serializers.ValidationError({"message": "Send some text or a file."})
        return attrs
